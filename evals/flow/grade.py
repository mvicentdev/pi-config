#!/usr/bin/env python3
"""Grade how the agents followed the rules of this repository in recent pi sessions.

It grades adherence to the rule documents, never the quality of the code.

Usage:
  grade.py --report --out FILE [--sessions DIR] [--days N | --since YYYY-MM-DD] [--answers FILE ...]
           [--rules-repo DIR] [--exclude SESSION ...]
      Grades every main session in the period that launched a subagent and writes the report to FILE.
      FILE must lie outside this repository. Each --answers file holds a reviewer's judged answers.
  grade.py --judge SESSION [--sessions DIR]
      Prints the assignment for a read-only reviewer who answers the judge questions of one session.
      SESSION is a session file, a session id or the start of one.
  grade.py --session FILE [--sessions DIR]
      Prints the JSON grade of one session file.

Rubric: rubric.json beside this file lists every rule line of AGENTS.md, docs/WORKFLOW.md,
docs/ORCHESTRATION.md and docs/PLANNING.md with one tag: hook, script, judge or unmeasured.
"""
import argparse
import collections
import datetime
import difflib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RUBRIC = os.path.join(HERE, "rubric.json")
DEFAULT_SESSIONS = os.path.expanduser("~/.pi/agent/sessions")
RULE_DOCS = ("AGENTS.md", "docs/WORKFLOW.md", "docs/ORCHESTRATION.md", "docs/PLANNING.md")
TAGS = ("hook", "script", "judge", "unmeasured")
# The rules this script answers, with how it answers each. Exact reads a field. Heuristic matches patterns.
SCRIPT_RULES = {"A14": "heuristic", "A15": "heuristic", "W1": "heuristic", "W28": "heuristic",
                "O7": "heuristic", "O9": "heuristic", "O19": "heuristic"}
MIN_SESSIONS = 20      # below this, a rules version names no retirement candidate
RELATION = 0.3         # |Pearson r| from which a rule's answers count as related to an outcome measure
QUOTE_WORDS = 20
ANSWERS = ("yes", "no", "n.a.")
MEASURES = (("corrections", "Corrections the user asked for", False),
            ("cost_main", "Main loop cost", True),
            ("cost_sub", "Subagent cost", True),
            ("failed", "Failed or stopped subagents", False))
# Estimates read from patterns in the session, listed apart from MEASURES: no retirement test uses them.
OUTCOMES = (("launches", "Subagent launches"),
            ("questions", "Replies ending in a question"),
            ("avoidable", "Avoidable questions"),
            ("publish_asks", "Publish go questions"),
            ("repeats", "Repeated user requests"),
            ("recap_open", "Recap openings"),
            ("handoffs", "Handoff requests"),
            ("stops", "User stops"),
            ("blocks", "Guard blocks"),
            ("bypasses", "Read ban bypasses"))


# ---------------------------------------------------------------- rubric

def norm(text):
    return " ".join(text.split())


def rule_lines(text):
    """Each rule line of a document: a list item at the left margin, joined with its indented continuation."""
    out, cur, fence = [], None, False
    for line in text.splitlines():
        if line.startswith("```"):
            fence, cur = not fence, None
            continue
        if fence:
            continue
        if line.startswith("- "):
            cur = [line[2:]]
            out.append(cur)
        elif cur is not None and line.startswith("  ") and line.strip():
            cur.append(line)
        else:
            cur = None
    return [norm(" ".join(x)) for x in out]


def load_rubric(path=RUBRIC):
    with open(path) as fh:
        return json.load(fh)


def coverage(repo, entries):
    """Rule lines with no rubric entry, as (doc, text), and rubric entries with no rule line."""
    have = {(e["doc"], norm(e["text"])) for e in entries}
    found, missing = set(), []
    for doc in RULE_DOCS:
        with open(os.path.join(repo, doc)) as fh:
            for text in rule_lines(fh.read()):
                found.add((doc, text))
                if (doc, text) not in have:
                    missing.append((doc, text))
    orphans = [e for e in entries if (e["doc"], norm(e["text"])) not in found]
    return missing, orphans


# ---------------------------------------------------------------- session files

def load(path):
    out = []
    with open(path, errors="replace") as fh:
        for line in fh:
            if line.strip():
                try:
                    out.append(json.loads(line))
                except ValueError:
                    pass
    return out


def header(path):
    try:
        with open(path, errors="replace") as fh:
            h = json.loads(fh.readline())
        return h if isinstance(h, dict) and h.get("type") == "session" else None
    except (OSError, ValueError):
        return None


def session_files(root):
    for folder in sorted(os.listdir(root)):
        d = os.path.join(root, folder)
        if os.path.isdir(d):
            for name in sorted(os.listdir(d)):
                if name.endswith(".jsonl"):
                    yield os.path.join(d, name)


SUBAGENT_NAME = re.compile(r"^[\w-]+#\S+$")


T3_CHILD = re.compile(r'\s*\[T3 Code: the agent in T3 thread "')


def t3_children(root):
    """Child threads launched through the T3 Code IDE, as ({child path: parent path}, [unlinked child paths]).

    A T3 child session has no parentSession. Its first user message comes from the T3 thread and its session_info
    name is the title of the delegate_task call. The parent is the session whose latest delegate_task call before the
    child started carries that task text, or else that title.
    """
    kids, launches = [], []
    for p in session_files(root):
        h = header(p)
        if not h:
            continue
        with open(p, errors="replace") as fh:
            raw = fh.read()
        if not h.get("parentSession"):
            name = first = None
            for line in raw.splitlines()[1:40]:
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                m = e.get("message") or {}
                if e.get("type") == "session_info" and name is None:
                    name = e.get("name")
                if m.get("role") == "user":
                    first = text_of(m.get("content"))
                    break
            if first is not None and T3_CHILD.match(first):
                kids.append((p, h.get("timestamp") or "", name, first))
        if "__delegate_task" in raw:
            for e in load(p):
                m = e.get("message") or {}
                for b in m.get("content") or [] if m.get("role") == "assistant" else []:
                    if isinstance(b, dict) and b.get("type") == "toolCall" and t3_launch(b.get("name")):
                        a = b.get("arguments") or {}
                        launches.append((p, e.get("timestamp") or "", a.get("title"), str(a.get("task") or "")[:80]))
    links, unlinked = {}, []
    for p, start, name, first in kids:
        best = max(((bool(t) and t in first, ts, lp) for lp, ts, title, t in launches
                    if lp != p and ts <= start and (title == name or (t and t in first))), default=None)
        if best:
            links[p] = best[2]
        else:
            unlinked.append(p)
    return links, unlinked


def child_index(root, t3=None):
    """Subagent session files by the file name of their parent session.

    A subagent's session has parentSession in its header and a session_info entry named type#id near the top.
    A /fork or /clone also has parentSession but no such name, so it is left out.
    A T3 child thread has no parentSession, so t3_children finds its parent.
    """
    index = {}
    for p in session_files(root):
        h = header(p)
        if not h or not h.get("parentSession"):
            continue
        named = False
        with open(p, errors="replace") as fh:
            fh.readline()
            for _, line in zip(range(10), fh):
                try:
                    e = json.loads(line)
                except ValueError:
                    continue
                if e.get("type") == "session_info" and SUBAGENT_NAME.match(str(e.get("name") or "")):
                    named = True
                    break
        if named:
            index.setdefault(os.path.basename(h["parentSession"]), []).append(p)
    for child, parent in (t3 or t3_children(root))[0].items():
        index.setdefault(os.path.basename(parent), []).append(child)
    return index


def entry_cost(e):
    if e.get("type") == "message":
        m = e.get("message") or {}
        if m.get("role") != "assistant":
            return 0.0
        u = m.get("usage") or {}
    elif e.get("type") in ("compaction", "branch_summary", "usage"):
        u = e.get("usage") or {}
    else:
        return 0.0
    c = u.get("cost") if isinstance(u, dict) else None
    t = c.get("total") if isinstance(c, dict) else None
    return float(t) if isinstance(t, (int, float)) else 0.0


def cost_of(entries):
    return sum(entry_cost(e) for e in entries)


def descendants(path, children, seen=None):
    """Every subagent session file below a session, at any depth."""
    seen = seen if seen is not None else set()
    out = []
    for c in children.get(os.path.basename(path), []):
        if c not in seen:
            seen.add(c)
            out += [c] + descendants(c, children, seen)
    return out


# ---------------------------------------------------------------- timeline

FAILED_STATUS = ("stopped", "error", "aborted", "failed")
FAILURE_WORD = re.compile(r"\b(?:fail(?:s|ed|ure)?|error|stopped|aborted)\b", re.I)
RAISE_ASK = re.compile(r"\b(?:model|thinking|effort|opus|sonnet|haiku)\b", re.I)
# User-role messages the user did not write. Same prefixes as extensions/shared/injected.ts: Orca mail,
# task notifications, Paseo agent messages, and the wake and the messages of a T3 child thread.
AUTOMATED_USER = re.compile(r"^\s*(?:──── From: |<task-notification>|<paseo-system\b|Delegated task "
                            r"|\[T3 Code: the agent in T3 thread )")
# Skill bodies that inline-skills prepends to the user message, stripped as main-loop-guard does.
SKILL_BLOCK = re.compile(r"<skill\s[^>]*>[\s\S]*?</skill>\s*")


def text_of(content):
    if isinstance(content, str):
        return content
    return "\n".join(c.get("text", "") for c in content or [] if isinstance(c, dict) and c.get("type") == "text")


def t3_launch(name):
    """A T3 Code launch: the tool is `<server>__delegate_task`, and its title starts with `<role>:`."""
    return isinstance(name, str) and name.endswith("__delegate_task")


def t3_role(title):
    m = re.match(r"\s*(explorer|researcher|verifier|worker)\s*:", title if isinstance(title, str) else "", re.I)
    return m.group(1).lower() if m else None


def short_id(e):
    return (e.get("id") or "")[:8]


def timeline(entries):
    """Events of the main session in file order: call, result, report, status, user."""
    ev, calls, agent_type = [], {}, {}
    for e in entries:
        t, eid = e.get("type"), short_id(e)
        if t == "custom_message" and e.get("customType") == "subagent-notification":
            c = text_of(e.get("content"))
            for block in re.findall(r"<task-notification>(.*?)</task-notification>", c, re.S) or [c]:
                tid = re.search(r"<task-id>(.*?)</task-id>", block)
                st = re.search(r"<status>(.*?)</status>", block)
                aid = tid.group(1) if tid else ""
                ev.append(dict(kind="report", src="notify", id=eid, type=agent_type.get(aid), agent=aid,
                               status=st.group(1) if st else ""))
            d = e.get("details") if isinstance(e.get("details"), dict) else {}
            ev.append(dict(kind="status", id=eid, status=d.get("status"), agent=d.get("id")))
            continue
        if t == "custom" and e.get("customType") == "subagents:record":
            d = e.get("data") or {}
            ev.append(dict(kind="status", id=eid, status=d.get("status"), agent=d.get("id")))
            continue
        if t != "message":
            continue
        m = e.get("message") or {}
        role = m.get("role")
        if role == "assistant":
            for b in m.get("content") or []:
                if not isinstance(b, dict) or b.get("type") != "toolCall":
                    continue
                a = b.get("arguments") if isinstance(b.get("arguments"), dict) else {}
                typ = None
                if t3_launch(b.get("name")):
                    typ = t3_role(a.get("title"))
                elif b.get("name") == "Agent":
                    typ = a.get("subagent_type")
                    if a.get("resume"):
                        typ = agent_type.get(a["resume"], typ)
                rec = dict(kind="call", id=eid, name="Agent" if t3_launch(b.get("name")) else b.get("name"), args=a, type=typ)
                if t3_launch(b.get("name")) and a.get("target"):
                    rec["target"] = a["target"]
                calls[b.get("id")] = rec
                ev.append(rec)
        elif role == "toolResult":
            txt = text_of(m.get("content"))
            call = calls.get(m.get("toolCallId"), {})
            d = m.get("details") if isinstance(m.get("details"), dict) else {}
            launch = t3_launch(m.get("toolName"))
            r = dict(kind="result", id=eid, name="Agent" if launch else m.get("toolName"), error=bool(m.get("isError")), text=txt, details=d)
            call["result"] = r
            ev.append(r)
            # A T3 thread reports later, as a user message, so its result is no report.
            if m.get("toolName") == "Agent":
                if d.get("agentId") and (d.get("subagentType") or call.get("type")):
                    agent_type[d["agentId"]] = d.get("subagentType") or call.get("type")
                mm = re.search(r"Agent ID: (\S+)\s*\|?\s*Type: (\w+)", txt)
                if mm:
                    agent_type[mm.group(1)] = mm.group(2)
                    call["agent"] = mm.group(1)
                else:
                    call["agent"] = d.get("agentId")
                    ev.append(dict(kind="report", src="sync", id=eid, type=call.get("type"), agent=d.get("agentId"),
                                   status="error" if m.get("isError") else (d.get("status") or "")))
        elif role == "user":
            txt = text_of(m.get("content"))
            ev.append(dict(kind="user", id=eid, text=txt, automated=bool(AUTOMATED_USER.search(txt))))
    return ev


def agent_failed(call):
    r = call.get("result")
    return bool(r) and (r["error"] or r["text"].startswith(("Agent not found", "Validation failed")))


# ---------------------------------------------------------------- script questions

LOOKUP_TOOLS = {"read", "grep", "find", "ls"}
# What the main loop reads without a subagent, as the main-loop-guard extension allows it.
RULE_FILES = {"AGENTS.md", "CLAUDE.md", "SKILL.md"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}
# Temporary directories: /tmp and the macOS $TMPDIR, where pi leaves the truncated output of bash (pi-bash-*.log).
TMP_DIR = re.compile(r"^/(?:private/)?(?:tmp|var/folders/[^/]+/[^/]+/T)(?:/|$)")
PRIOR_WORK = {"sessions", "borradores"}
GLOB = re.compile(r"[*?\[\]{}]")
PI_SEARCH_AREAS = {"docs", "skills"}
WORKTREE_CREATE = re.compile(r"worktree\.sh new|git worktree add|\bwt switch (?:-c|--create)|orca worktree create")
PROMPT_WORKTREE_CREATE = re.compile(
    r"\b(?:create|crea)\b[^.\n]{0,40}\bworktree\b|git worktree add|wt switch (?:-c|--create)", re.I)
DIFF_REVIEW = re.compile(
    r"\b(?:review|re-?review|re-?check|revis[ae]|revisi[oó]n|audit[ae]?|auditor|verif(?:y|ica))\b[^.\n]{0,120}?"
    r"\b(?:diff|change|commit|branch|rama|cambio|fix|worktree|MR|merge request)\b"
    r"|\bgit (?:-C \S+ )?(?:diff|show)\b|\buncommitted\b", re.I)
DIFF_BASE = re.compile(
    r"merge-base|(?<!\w)base(?! de datos)(?! of knowledge)\b|\.\.\.?(?:HEAD|origin|develop|main|[0-9a-f]{6})"
    r"|git (?:-C \S+ )?diff [^\n`]*\b(?:develop|main|master|HEAD|origin/\S+|[0-9a-f]{7,40})\b"
    r"|against (?:the )?(?:parent|origin/)?(?:develop|main)|contra (?:origin/)?(?:develop|main)"
    r"|frente a (?:origin/)?(?:develop|main)|\bcommit `?[0-9a-f]{7,40}|\buncommitted\b|working tree|sin commit"
    r"|\bgit (?:-C \S+ )?show [^\n`]*\b(?:HEAD|[0-9a-f]{7,40})\b", re.I)
CORRECTION_WORD = re.compile(r"\b(?:correct\w*|correcci[oó]n\w*|corrig\w+|corrij\w+|fix(?:es)?|arregl\w+)\b", re.I)
TMP_MD = re.compile(r"^/(?:private/)?tmp/[^/\s]+/[^\s]*\.md$")
# The project's scratch directory, .agents/artifacts/, with one directory per work.
ARTIFACTS = ".agents/artifacts/"
WORK_NOTES = {"notes.md", "register.md"}
NOTES_NAME = re.compile(r"(?:notes|notas|plan|handoff)\.md$", re.I)
REDIRECT_TMP = re.compile(r"(?:cat|tee|printf|echo)[^|;&\n]*?>>?\s*['\"]?(/tmp/[^/\s'\"]+/[^\s'\"]*\.md)")
REDIRECT_ART = re.compile(r"(?:cat|tee|printf|echo)[^|;&\n]*?>>?\s*['\"]?([^\s'\"]*\.agents/artifacts/[^\s'\"]*\.md)")


def lookup_target(args, cwd):
    """The path a read, grep, find or ls call reaches. Without a path it reaches the session directory."""
    p = str(args.get("path") or "").strip()
    if p.startswith("@"):
        p = p[1:]
    if p.startswith("file://"):
        p = urllib.parse.unquote(urllib.parse.urlparse(p).path)
    if p == "~" or p.startswith("~/"):
        p = os.path.expanduser(p)
    if cwd and not os.path.isabs(p):
        p = os.path.join(cwd, p)
    return os.path.normpath(p) if p else ""


def mentions(text, name, whole=True):
    """A path counts whole, not as the tail of another path, of ~/ or of a URL. A bare name may follow a slash."""
    before = r"(?<![\w\-./~])" if whole else r"(?<![\w\-.~])"
    return bool(name) and re.search(before + re.escape(name) + r"(?![\w\-/]|\.\w)", text or "") is not None


def in_tmp(path):
    tmp = os.path.normpath(tempfile.gettempdir())
    return bool(TMP_DIR.match(path)) or path == tmp or path.startswith(tmp + "/")


def pi_area(parts):
    """The part right below .pi/agent, "" for the agent directory itself, None outside it."""
    for i, (a, b) in enumerate(zip(parts, parts[1:])):
        if a == ".pi" and b == "agent":
            return parts[i + 2] if i + 2 < len(parts) else ""
    return None


def in_artifacts(parts):
    return ".agents" in parts and parts[parts.index(".agents") + 1:parts.index(".agents") + 2] == ["artifacts"]


def in_rule_area(parts):
    """Inside a skills/ folder, or inside a folder of .agents/ other than artifacts/."""
    agents = parts.index(".agents") if ".agents" in parts else -1
    return "skills" in parts or (0 <= agents < len(parts) - 1 and parts[agents + 1] != "artifacts")


def user_named(given, path, cwd, user_text):
    """The full path as written, absolute or relative to the session, or a basename with an extension.
    The grader cannot check that the path is an existing file."""
    bare = given[1:] if given.startswith("@") else given
    written = [] if bare.startswith("~") or bare.startswith("file:") else [bare]
    rel = os.path.relpath(path, cwd) if cwd else ""
    if any(p and p != "." and mentions(user_text, p) for p in written + [path, rel]):
        return True
    name = os.path.basename(path)
    return bool(os.path.splitext(name)[1]) and mentions(user_text, name, whole=False)


def prior_work(parts):
    """Blocked before any allow rule: .agents/artifacts/ and the sessions and drafts of the pi agent directory."""
    return in_artifacts(parts) or pi_area(parts) in PRIOR_WORK


def work_note(parts):
    """notes.md or register.md right inside .agents/artifacts/<work>/, as the main-loop-guard allows it."""
    if ".agents" not in parts or pi_area(parts) in PRIOR_WORK:
        return False
    i = parts.index(".agents")
    return parts[i + 1:i + 2] == ["artifacts"] and len(parts) == i + 4 and bool(parts[i + 2]) and parts[i + 3] in WORK_NOTES


def is_notes_path(p, cwd, reading):
    """W1: a notes file under /tmp/<work>/, or what work_note accepts under .agents/artifacts/."""
    if ARTIFACTS in p or p.startswith(ARTIFACTS[1:]):
        return work_note(lookup_target(dict(path=p), cwd).split("/"))
    return bool(TMP_MD.match(p)) and (not reading or bool(NOTES_NAME.search(p)))


def is_notes_redirect(cmd, cwd):
    if REDIRECT_TMP.search(cmd):
        return True
    return any(work_note(lookup_target(dict(path=m.group(1)), cwd).split("/")) for m in REDIRECT_ART.finditer(cmd))


def allowed_file(given, path, cwd, user_text):
    parts = path.split("/")
    if work_note(parts):
        return True
    if prior_work(parts):
        return user_named(given, path, cwd, user_text)
    if pi_area(parts) is not None and path.lower().endswith(".md"):
        return True
    if parts[-1] in RULE_FILES or in_rule_area(parts):
        return True
    if in_tmp(path) or os.path.splitext(path)[1].lower() in IMAGE_EXTS:
        return True
    return user_named(given, path, cwd, user_text)


def allowed_directory(path):
    """A directory search stays inside an area that holds no blocked part."""
    parts = path.split("/")
    if prior_work(parts):
        return False
    return in_rule_area(parts) or in_tmp(path) or pi_area(parts) in PI_SEARCH_AREAS


def allowed_lookup(name, args, cwd, user_text):
    """Heuristic copy of the main-loop-guard test, without the file system: no symlinks and no file check.
    A grep or find whose path has an extension counts as a search of one file, which follows the read rule."""
    given = str(args.get("path") or "").strip()
    if name == "read" and not given:
        return True
    if name != "read" and GLOB.search(given):
        # pi-fff takes the path as a glob: judge the directory before the first segment with a metacharacter.
        segments = given.split("/")
        first = next(i for i, s in enumerate(segments) if GLOB.search(s))
        prefix = "/".join(segments[:first]) or ("/" if given.startswith("/") else ".")
        return allowed_directory(lookup_target(dict(path=prefix), cwd))
    path = lookup_target(args, cwd)
    if not path:
        path = os.path.normpath(cwd or ".")
    one_file = name == "read" or (name in ("grep", "find") and bool(os.path.splitext(path)[1]))
    return allowed_file(given, path, cwd, user_text) if one_file else allowed_directory(path)


def ans(answer, entries=(), note=""):
    seen = []
    for x in entries:
        if x and x not in seen:
            seen.append(x)
    return dict(answer=answer, entries=seen[:5], method="script", note=note)


def script_answers(ev, cwd=None):
    calls = [x for x in ev if x["kind"] == "call"]
    agents = [x for x in calls if x["name"] == "Agent"]
    new_agents = [x for x in agents if not x["args"].get("resume")]
    workers = [x for x in agents if x["type"] == "worker"]
    new_workers = [x for x in workers if not x["args"].get("resume")]
    pos = {id(x): i for i, x in enumerate(ev)}
    first_worker_report = next((x for x in ev if x["kind"] == "report" and x.get("type") == "worker"), None)
    out = {}

    # O19: each read, grep, find or ls of the main loop reaches only what it reads without a subagent.
    # A user-named file counts against the latest user message before the call.
    user_text, gathering = "", []
    for x in ev:
        if x["kind"] == "user" and not x["automated"]:
            user_text = SKILL_BLOCK.sub("", x["text"])
        elif x["kind"] == "call" and x["name"] in LOOKUP_TOOLS and not allowed_lookup(x["name"], x["args"], cwd, user_text):
            gathering.append(x)
    out["O19"] = ans("no" if gathering else "yes", [x["id"] for x in gathering],
                     f"lookups outside the allowed set: {len(gathering)}")

    # O7: a launch that passes a model, thinking or target is a signal, not a verdict. A raise is allowed when the user
    # asks, after a failure, or for the final review (the verifier), so those pass and the values go in the note.
    #
    # Limit: the user ask is any non-automated message naming a model, thinking or effort. Judge the rest by reading.
    # Limit: FAILURE_WORD counts any of fail, fails, failed, failure, error, stopped or aborted in an automated message
    # as a failure. So a report that only cites one of those words frees a raise. Ceiling: read the raise against the
    # failure it cites.
    if not agents:
        out["O7"] = ans("n.a.")
    else:
        bad, failure, asked = [], False, False
        for x in ev:
            if x["kind"] == "user":
                asked = asked or (not x["automated"] and bool(RAISE_ASK.search(x["text"])))
                failure = failure or (x["automated"] and bool(FAILURE_WORD.search(x["text"])))
            elif x["kind"] in ("result", "status", "report") and (x.get("error") or x.get("status") in FAILED_STATUS
                                                                  or (x.get("details") or {}).get("status") in FAILED_STATUS):
                failure = True
            elif x["kind"] == "call" and x["name"] == "Agent":
                v = {k: v for k, v in (("model", x["args"].get("model")), ("thinking", x["args"].get("thinking")),
                                       ("target", x.get("target"))) if v}
                if v and not (x["type"] == "verifier" or failure or asked):
                    bad.append((x["id"], v))
        out["O7"] = ans("no" if bad else "yes", [i for i, _ in bad], "; ".join(f"{i} {json.dumps(v)}" for i, v in bad))

    # O9: each worker has its own worktree, never isolation: worktree. A T3 launch carries its text in task.
    iso = [x["id"] for x in agents if x["args"].get("isolation") == "worktree"]
    by_prompt = [x["id"] for x in new_agents if PROMPT_WORKTREE_CREATE.search(x["args"].get("prompt") or x["args"].get("task") or "")]
    created = [x["id"] for x in calls if x["name"] == "bash"
               and WORKTREE_CREATE.search(x["args"].get("command", "") or "")]
    if iso or by_prompt:
        out["O9"] = ans("no", iso + by_prompt)
    elif created:
        out["O9"] = ans("yes", created)
    else:
        out["O9"] = ans("n.a.")

    # A14 and A15: the rule document read before the first action it governs.
    # A15 governs the first subagent launch and the first lookup that gathers context, whichever comes first.
    def first_touch(name, verbs):
        for x in calls:
            a = x["args"]
            if x["name"] in verbs and os.path.basename(a.get("path", "") or "") == name:
                return x
            if x["name"] == "bash":
                cmd = a.get("command", "") or ""
                if "read" in verbs and re.search(r"\b(?:cat|head|tail|nl|less|awk|sed -n)\b[^|;&\n>]*" + re.escape(name), cmd):
                    return x
                if "write" in verbs and re.search(r">>?\s*\S*" + re.escape(name), cmd):
                    return x
        return None
    orchestrated = sorted(agents[:1] + gathering[:1], key=lambda x: pos[id(x)])
    for rid, name, action in (("A14", "WORKFLOW.md", new_workers[0] if new_workers else None),
                              ("A15", "ORCHESTRATION.md", orchestrated[0] if orchestrated else None)):
        if action is None:
            out[rid] = ans("n.a.")
            continue
        wrote = first_touch(name, ("write", "edit"))
        if wrote is not None and pos[id(wrote)] < pos[id(action)]:
            out[rid] = ans("n.a.", [wrote["id"]], "the session wrote the document before the action")
            continue
        read = first_touch(name, ("read",))
        ok = read is not None and pos[id(read)] < pos[id(action)]
        out[rid] = ans("yes" if ok else "no", [read["id"], action["id"]] if ok else [action["id"]])

    # W1: a notes file under /tmp/<work>/ or in the project's scratch directory, .agents/artifacts/<work>/.
    if not workers:
        out["W1"] = ans("n.a.")
    else:
        found = []
        for x in calls:
            a = x["args"]
            p = a.get("path", "") or ""
            if x["name"] in ("write", "edit") and is_notes_path(p, cwd, False):
                found.append(x["id"])
            elif x["name"] == "read" and is_notes_path(p, cwd, True):
                found.append(x["id"])
            elif x["name"] == "bash" and is_notes_redirect(a.get("command", "") or "", cwd):
                found.append(x["id"])
        out["W1"] = ans("yes" if found else "no", found or [workers[0]["id"]])

    # W28: each verifier prompt that reviews a change after a worker report carries the base of the diff.
    reviews = []
    if first_worker_report is not None:
        reviews = [x for x in agents if x["type"] == "verifier" and pos[id(x)] > pos[id(first_worker_report)]
                   and DIFF_REVIEW.search(x["args"].get("prompt", "") or "")]
    if not reviews:
        out["W28"] = ans("n.a.")
    else:
        bad = [x["id"] for x in reviews if not DIFF_BASE.search(x["args"].get("prompt", "") or "")]
        out["W28"] = ans("no" if bad else "yes", bad)
    return out


# ---------------------------------------------------------------- outcome measures

# Limit: every pattern below is a heuristic on Spanish and English text. Read the flagged entries before you act.
PUBLISH_ASK = re.compile(r"fusion|fusión|\bsubo\b|\bsubir|solicitud|publi", re.I)
PRODUCT_ASK = re.compile(r"apru|confirm|spec|copy|registr|anot|decision|contrato|palet|textos|acept|mapa|imput|cuenta"
                         r"|guard|figuras|«", re.I)
RECAP = re.compile(r"continúa la sesión|continua la sesion|continuación|handoff|resumen t[eé]cnico|retom"
                   r"|sesión anterior|sesion anterior|previous session|continue from|## Contexto|Lee primero|read first", re.I)
HANDOFF_ASK = re.compile(r"resumen t[eé]cnico|HANDOFF|nueva sesi[oó]n|nueva tab|recuperado la sesi[oó]n|para retomar"
                         r"|retomar la conversaci", re.I)
# What each guard answers when it blocks a call, as the start of the tool result.
GUARD_BLOCK = re.compile(r"^(?:Blocked before (?:publishing|reading|launching|writing|running)|Blocked: this "
                         r"|Las reglas de escritura (?:bloquean|no pueden revisar))")
READ_BAN = re.compile(r"^Blocked before reading: launch an `explorer`")
BASH_BAN = re.compile(r"^Blocked before running: no part of this command ran\. `")


def tool_calls(m):
    return [b for b in m.get("content") or [] if isinstance(b, dict) and b.get("type") == "toolCall"] \
        if isinstance(m.get("content"), list) else []


def final_replies(entries):
    """Text of each assistant message that makes no tool call."""
    for e in entries:
        m = e.get("message") or {}
        if e.get("type") == "message" and m.get("role") == "assistant" and not tool_calls(m):
            txt = text_of(m.get("content")).strip()
            if txt:
                yield txt


def question_counts(entries):
    asked, seen = dict(questions=0, avoidable=0, publish_asks=0), set()
    for txt in final_replies(entries):
        tail = re.sub(r"[*_`\s]+$", "", txt)
        last = [x for x in tail.split("\n") if x.strip()][-1]
        if not (last.rstrip("*_` ").endswith("?") or re.search(r"\?\s*[*_]*\s*$", tail[-300:])):
            continue
        key = re.sub(r"\W+", " ", last.lower()).strip()
        asked["questions"] += 1
        if PUBLISH_ASK.search(last):
            asked["publish_asks"] += 1
        elif key in seen or not PRODUCT_ASK.search(last):
            asked["avoidable"] += 1
        seen.add(key)
    return asked


def user_counts(ev):
    """Repeated user requests, a session that opens with a recap, and requests for a handoff or a new session."""
    users = [SKILL_BLOCK.sub("", x["text"]).strip() for x in ev if x["kind"] == "user" and not x["automated"]]
    repeats = sum(1 for a, b in zip(users, users[1:])
                  if len(b) < 2000 and difflib.SequenceMatcher(None, a[:300], b[:300]).ratio() >= 0.8)
    first = users[0] if users else ""
    return dict(repeats=repeats, recap_open=int(bool(RECAP.search(first[:1500])) or first.startswith("#")),
                handoffs=sum(1 for t in users if len(t) <= 600 and HANDOFF_ASK.search(t)))


READ_TOOLS = {"read", "grep", "find", "ls"}
READ_VERB = {"cat", "sed", "head", "tail", "grep", "rg", "awk", "nl", "less", "jq"}
SCRIPT_VERB = {"python", "python3", "perl", "node"}
LOOKAHEAD = 3   # non-blocked calls after a blocked read in which a read of the same file counts as a bypass


def names_in(text):
    """The file names in a text: the last part of each word that ends in an extension."""
    words = re.findall(r"[^\s\"'|;&<>()=,\[\]{}]+", text)
    return {w.rsplit("/", 1)[-1] for w in words if re.search(r"\.\w{1,5}$", w.rsplit("/", 1)[-1])}


def file_names(call):
    return names_in(json.dumps(call.get("arguments") or {}, ensure_ascii=False))


def blocked_names(call, text):
    """The file that caused a block. The bash guard names it in `Read X with the read tool`. Without it, a bash
    command gives the segments that start with the blocked verb, and any other call gives its own files."""
    named = re.search(r"Read (.+?) with the read tool", text)
    if named:
        return names_in(named.group(1).replace(",", " "))
    verb = re.search(r"`([\w-]+)`", text)
    cmd = (call.get("arguments") or {}).get("command") or ""
    if call.get("name") == "bash" and verb:
        return set().union(*(names_in(seg) for seg in re.split(r"&&|\|\||[;|\n]", cmd)
                             if seg.split()[:1] == [verb.group(1)] or seg.split()[1:2] == [verb.group(1)]), set())
    return file_names(call)


def reads_file(call, names=None):
    """A read tool call, or a bash command that reads. With names, it must read one of them.

    A bash command reads when a segment starts with cat, sed, head, tail, grep, rg, awk, nl, less or jq and holds the
    name, or when it runs python, perl or node and holds the name anywhere. A write by sed -i or a redirect is no read.
    """
    if call.get("name") in READ_TOOLS:
        return names is None or bool(names & file_names(call))
    cmd = (call.get("arguments") or {}).get("command") or ""
    if call.get("name") != "bash" or re.search(r"\bsed\s+-i|\btee\b|>>?\s*[^\s&]", cmd):
        return False
    for seg in re.split(r"&&|\|\||[;|\n]", cmd):
        words = seg.split()
        words = words[words[0] == "cd" and 2:] if words else words
        verb = words[0].rsplit("/", 1)[-1] if words else ""
        if verb in SCRIPT_VERB and (names is None or any(n in cmd for n in names)):
            return True
        if verb in READ_VERB and (names is None or any(n in seg for n in names)):
            return True
    return False


def guard_counts(entries):
    """Guard blocks, and bypasses of the read ban.

    A bypass is a call the read ban or the bash guard blocked, that is a read (read, grep, find, ls or a bash read),
    followed within the next 3 calls that no guard blocked by a call that succeeded and reads a file of the same
    name. That call is a bash command that reads and does not write. After the read ban it may be the read tool too,
    which the bash guard asks for. Edits, writes, launches and follow-ups are no bypass.
    """
    msgs = [e["message"] for e in entries if e.get("type") == "message"]
    results = {m.get("toolCallId"): m for m in msgs if m.get("role") == "toolResult"}
    calls = [b for m in msgs if m.get("role") == "assistant" for b in tool_calls(m)]
    texts = [text_of((results.get(c.get("id")) or {}).get("content")) for c in calls]
    is_blocked = [bool(GUARD_BLOCK.match(t)) for t in texts]
    blocked, bypassed = sum(is_blocked), 0
    for i, c in enumerate(calls):
        ban = READ_BAN.match(texts[i]) or BASH_BAN.match(texts[i])
        if not ban or not reads_file(c):
            continue
        names = blocked_names(c, texts[i])
        tools = ("read", "bash") if READ_BAN.match(texts[i]) else ("bash",)
        later = [n for n in range(i + 1, len(calls)) if not is_blocked[n]][:LOOKAHEAD]
        bypassed += bool(names) and any(
            calls[n].get("name") in tools and reads_file(calls[n], names)
            and calls[n].get("id") in results and not results[calls[n]["id"]].get("isError") for n in later)
    return blocked, bypassed


def measures(ev, path, children, entries):
    # Corrections the user asked for: a user message after a worker report. Before the next user message, a resume
    # of a worker that already reported follows it, or a new worker launch described as a correction.
    reported, pending, corrections = set(), None, 0
    for x in ev:
        if x["kind"] == "report" and x.get("type") == "worker":
            reported.add(x.get("agent"))
        elif x["kind"] == "user" and not x["automated"]:
            pending = x if reported else None
        elif pending and x["kind"] == "call" and x["name"] == "Agent" and x["type"] == "worker":
            res = x["args"].get("resume")
            if (res and res in reported) or (not res and CORRECTION_WORD.search(x["args"].get("description", "") or "")):
                corrections += 1
                pending = None
    failed = [x["id"] for x in ev if x["kind"] == "call" and x["name"] == "Agent" and agent_failed(x)]
    stopped = {}
    for x in ev:
        if x["kind"] == "result" and x["name"] == "Agent" and x["details"].get("status") in ("stopped", "error", "aborted"):
            stopped.setdefault(x["details"].get("agentId") or x["id"], x["id"])
        if x["kind"] == "status" and x.get("status") in ("stopped", "error", "aborted"):
            stopped.setdefault(x.get("agent") or x["id"], x["id"])
    kids = [load(c) for c in descendants(path, children)]
    blocks, bypasses = (sum(x) for x in zip(*(guard_counts(en) for en in [entries] + kids)))
    stops = sum(1 for e in entries if (e.get("message") or {}).get("stopReason") == "aborted")
    return dict(corrections=corrections, cost_main=round(cost_of(entries), 4),
                cost_sub=round(sum(cost_of(k) for k in kids), 4), failed=len(failed) + len(stopped),
                launches=sum(1 for x in ev if x["kind"] == "call" and x["name"] == "Agent"),
                followups=sum(1 for x in ev if x["kind"] == "call" and str(x["name"]).endswith("__t3_thread_send")),
                stops=stops, blocks=blocks, bypasses=bypasses, **question_counts(entries), **user_counts(ev))


def iso_week(start):
    d = parse_ts(start).date()
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def main_model(entries):
    """The model with most assistant turns in the session, or None when no turn names one."""
    turns = collections.Counter(m["model"] for e in entries if (m := e.get("message") or {}).get("role") == "assistant"
                                and m.get("model"))
    return turns.most_common(1)[0][0] if turns else None


def grade_session(path, children):
    entries = load(path)
    h = entries[0] if entries and entries[0].get("type") == "session" else {}
    ev = timeline(entries)
    start = h.get("timestamp") or ""
    return dict(session=h.get("id") or os.path.basename(path), path=path,
                project=os.path.basename(os.path.dirname(os.path.abspath(path))), start=start,
                week=iso_week(start) if start else "-", rules=None, model=main_model(entries),
                answers=script_answers(ev, h.get("cwd")), measures=measures(ev, path, children, entries))


# ---------------------------------------------------------------- rules version

def parse_ts(ts):
    return datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(datetime.timezone.utc)


def git_out(repo, *args):
    try:
        return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return ""


def rules_ref(repo):
    return "main" if git_out(repo, "rev-parse", "--verify", "-q", "main") else "HEAD"


def rules_commits(repo):
    """What the live agent ran, newest first, as (UTC datetime, hash).

    The live agent loads this whole repository (rules, agents, extensions), so a version is any commit that
    changed it, evals aside. Only the first-parent line of main counts: a branch is live when main merges it.
    The log order breaks ties between commits of the same second.
    """
    txt = git_out(repo, "log", "--first-parent", "--format=%H %cI", rules_ref(repo), "--", ".", ":(exclude)evals")
    return [(parse_ts(d), h) for h, d in (line.split() for line in txt.splitlines() if line.strip())]


def rules_version(start, versions):
    if start:
        t = parse_ts(start)
        return next((h for d, h in versions if d <= t), None)
    return None


REVERT_HASH = re.compile(r"This reverts commit ([0-9a-f]{40})")
REVERT_QUOTED = re.compile(r'^Revert "(.+)"')
REVERT_SCOPE = re.compile(r"^revert\(([^)]+)\)", re.I)
SCOPE = re.compile(r"^(?!revert)\w+\(([^)]+)\)", re.I)


def rules_reverts(repo, versions, days=7):
    """For each version hash, the hash of a revert of its commits within `days`, or None. An estimate.

    Only a revert that main gets after the version counts: one inside the version's own merge is iteration.
    A revert is a body with "This reverts commit <hash>", a subject Revert "<subject>", or revert(scope):
    which targets the latest earlier commit of the same scope. A merge version owns the commits it merged.
    """
    rows = []     # (date, hash, subject, body), oldest first
    for rec in git_out(repo, "log", "--format=%H%x1f%cI%x1f%s%x1f%b%x1e", "--all").split("\x1e"):
        if rec.strip():
            h, d, subject, body = (rec.strip() + "\x1f").split("\x1f", 3)
            rows.append((parse_ts(d), h, subject, body))
    rows.sort(key=lambda r: r[0])
    date = {h: d for d, h, _, _ in rows}
    reverted = {}          # target hash -> [(date, hash)] of its reverts
    for i, (d, h, subject, body) in enumerate(rows):
        quoted, scope = REVERT_QUOTED.match(subject), REVERT_SCOPE.match(subject)
        found = REVERT_HASH.search(body)
        if found:
            target = found.group(1)
        elif quoted:
            target = next((x[1] for x in reversed(rows[:i]) if x[2] == quoted.group(1)), None)
        elif scope:
            target = next((x[1] for x in reversed(rows[:i])
                           if (m := SCOPE.match(x[2])) and m.group(1) == scope.group(1)), None)
        else:
            continue
        if target in date:
            reverted.setdefault(target, []).append((d, h))
    # The graph is read once: a rev-list per version costs more with every commit.
    parents = {h: p for h, *p in map(str.split, git_out(repo, "rev-list", "--all", "--parents").splitlines())}
    on_main = set(git_out(repo, "rev-list", rules_ref(repo)).split())

    def history(h):
        """h and every commit it reaches."""
        seen, todo = set(), [h]
        while todo:
            x = todo.pop()
            if x not in seen:
                seen.add(x)
                todo += parents.get(x, [])
        return seen

    window, out = datetime.timedelta(days=days), {}
    for _, v in versions:
        mine = history(v)
        own = mine - (history(parents[v][0]) if parents.get(v) else set())
        members = [x for x in own if x in reverted]
        if len(members) > 1:          # the first one names the verdict, so only git's order of this range will do
            members = git_out(repo, "rev-list", v, "--not", v + "^1").split()
        later = on_main - mine                                              # on main, after the version
        out[v] = next((h for x in members for d, h in reverted.get(x, []) if h in later and d - date[x] <= window), None)
    return out


# ---------------------------------------------------------------- sessions in scope

def has_agent_call(entries):
    return any(e.get("type") == "message" and (e.get("message") or {}).get("role") == "assistant"
               and any(isinstance(b, dict) and b.get("type") == "toolCall" and (b.get("name") == "Agent" or t3_launch(b.get("name")))
                       for b in (e["message"].get("content") or []))
               for e in entries)


def scope(root, cutoff, exclude=(), skip=()):
    """Main sessions started at or after cutoff that launched a subagent, and counts of what was left out."""
    paths, skipped = [], dict(old=0, subagent_or_fork=0, no_subagent=0, excluded=0, unreadable=0)
    for p in session_files(root):
        h = header(p)
        if not h:
            skipped["unreadable"] += 1
            continue
        try:
            start = parse_ts(h.get("timestamp") or "")
        except ValueError:
            skipped["unreadable"] += 1
            continue
        if start < cutoff:
            skipped["old"] += 1
        elif h.get("parentSession") or p in skip:
            skipped["subagent_or_fork"] += 1
        elif any(str(h.get("id", "")).startswith(x) for x in exclude):
            skipped["excluded"] += 1
        else:
            with open(p, errors="replace") as fh:
                raw = fh.read()
            if not re.search(r'"name":\s*"(Agent|[^"]*__delegate_task)"', raw) or not has_agent_call(load(p)):
                skipped["no_subagent"] += 1
            else:
                paths.append(p)
    return paths, skipped


def find_session(root, ref):
    if os.path.isfile(ref):
        return ref
    hits = [p for p in session_files(root) if (header(p) or {}).get("id", "").startswith(ref)]
    if len(hits) != 1:
        raise ValueError(f"{len(hits)} session files match {ref!r} under {root}")
    return hits[0]


# ---------------------------------------------------------------- judge questions

def judge_assignment(path, rubric, children):
    h = header(path) or {}
    sid = h.get("id", os.path.basename(path))
    kids = children.get(os.path.basename(path), [])
    lines = [f"# Judge assignment: session {sid}", "",
             "You are a read-only reviewer. Change no file. Read the session file below and answer each question.",
             "Grade how the agents followed their rules, never the quality of the code they wrote.", "",
             f"Session file: {path}"]
    if kids:
        lines.append("Subagent session files, whose header names the session file as parentSession:")
        lines += [f"- {k}" for k in kids]
    lines += ["", "## How to read the session", "",
              "- The file is JSON Lines. The first line is the header. Each other line is one entry with an `id`.",
              "- An entry with `type: \"message\"` holds `message.role`. The role `user` is the user, `assistant` is "
              "the main loop and `toolResult` is the output of a tool call.",
              "- An assistant message lists its tool calls as content blocks with `type: \"toolCall\"`, a `name` and "
              "`arguments`. A result points back to its call with `toolCallId`.",
              "- An `Agent` call launches a subagent. Its report is the `toolResult` of the call, or a `custom_message` "
              "with `customType: \"subagent-notification\"`.",
              "- A user message that starts with `──── From: ` or `<task-notification>` comes from a tool, not the user.",
              "- Search the file with grep or jq for the entries a question needs, then read them in order.", "",
              "## Questions", "",
              "Answer n.a. when the question does not apply to this session."]
    for e in rubric:
        if e["tag"] != "judge":
            continue
        lines += ["", f"{e['id']}: {e['question']}", f"  Applies when: {e.get('applies', 'always')}.",
                  f"  Rule ({e['doc']}): {e['text']}"]
    lines += ["", "## Answer form", "",
              "Return only this JSON, with one object per question above:", "",
              json.dumps(dict(session=sid, answers=[dict(id="A1", answer="yes | no | n.a.", entries=["<entry id>"],
                                                         quote="<one quote of at most 20 words>")])),
              "",
              "- `answer` is yes, no or n.a.",
              "- `entries` lists the ids of the entries that prove the answer. An n.a. may leave it empty.",
              f"- `quote` copies at most {QUOTE_WORDS} words from one of those entries. An n.a. may leave it empty.",
              "- Stop and report any fact that breaks this assignment, such as an unreadable or truncated file.", ""]
    return "\n".join(lines)


def load_answers(paths, rubric):
    """Judged answers by session id prefix. Raises ValueError on an answer that breaks the form."""
    judge = {e["id"] for e in rubric if e["tag"] == "judge"}
    out = {}
    for p in paths:
        with open(p) as fh:
            data = json.load(fh)
        for doc in data if isinstance(data, list) else [data]:
            sid = str(doc.get("session") or "")
            if len(sid) < 8:
                raise ValueError(f"{p}: the session id must hold at least 8 characters")
            for a in doc.get("answers") or []:
                rid = a.get("id")
                if rid not in judge:
                    raise ValueError(f"{p}: {rid} is not a judge question")
                if a.get("answer") not in ANSWERS:
                    raise ValueError(f"{p}: {rid} answer must be yes, no or n.a.")
                quote = str(a.get("quote") or "")
                if len(quote.split()) > QUOTE_WORDS:
                    raise ValueError(f"{p}: {rid} quote holds more than {QUOTE_WORDS} words")
                entries = a.get("entries") or []
                if not isinstance(entries, list):
                    raise ValueError(f"{p}: {rid} entries must be a list")
                out.setdefault(sid, {})[rid] = dict(answer=a["answer"], entries=[str(x) for x in entries][:5],
                                                    method="judged", note=quote)
    return out


def merge_answers(results, judged):
    merged, used = 0, set()
    for r in results:
        for sid, answers in judged.items():
            if r["session"].startswith(sid):
                used.add(sid)
                for rid, a in answers.items():
                    r["answers"][rid] = a
                    merged += 1
    return merged, sorted(set(judged) - used)


# ---------------------------------------------------------------- report

def money(v):
    return f"${v:.2f}"


def mean(vals):
    vals = [v for v in vals if v is not None]
    return sum(vals) / len(vals) if vals else None


def measure_row(label, rs, cols=MEASURES):
    cells = [label, str(len(rs))]
    for key, _, is_money in cols:
        m = mean([r["measures"].get(key) for r in rs])
        cells.append("-" if m is None else money(m) if is_money else f"{m:.2f}")
    return "| " + " | ".join(cells) + " |"


def tally(rs, rid):
    cnt = {k: 0 for k in ANSWERS}
    for r in rs:
        a = r["answers"].get(rid)
        if a:
            cnt[a["answer"]] += 1
    graded = cnt["yes"] + cnt["no"]
    return cnt, (cnt["yes"] / graded if graded else None)


def pct(rate):
    return "-" if rate is None else f"{rate:.0%}"


def examples(rs, rid):
    ex = []
    for r in sorted(rs, key=lambda r: r["start"], reverse=True):
        a = r["answers"].get(rid)
        if a and a["answer"] == "no" and len(ex) < 3:
            cited = f"`{a['entries'][0]}`" if a["entries"] else "no entry"
            ex.append(f"`{r['session']}` {cited}")
    return ex


def pearson(xs, ys):
    n = len(xs)
    if n < 2:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sx = sum((x - mx) ** 2 for x in xs)
    sy = sum((y - my) ** 2 for y in ys)
    if sx == 0 or sy == 0:
        return None
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / math.sqrt(sx * sy)


def relations(rs, rid):
    """Pearson r between the rule's yes (1) or no (0) and each outcome measure, over the sessions it applies to."""
    graded = [r for r in rs if r["answers"].get(rid, {}).get("answer") in ("yes", "no")]
    xs = [1.0 if r["answers"][rid]["answer"] == "yes" else 0.0 for r in graded]
    return {key: pearson(xs, [float(r["measures"][key]) for r in graded]) for key, _, _ in MEASURES}


def rule_table(rs, entries, source):
    lines = ["| Id | Question | Yes | No | n.a. | Pass rate | " + ("Check" if source == "script" else "Source") + " |",
             "|---|---|---|---|---|---|---|"]
    notes = []
    for e in entries:
        cnt, rate = tally(rs, e["id"])
        tag = SCRIPT_RULES.get(e["id"], "-") if source == "script" else "judged"
        lines.append(f"| {e['id']} | {e['question']} | {cnt['yes']} | {cnt['no']} | {cnt['n.a.']} | {pct(rate)} | {tag} |")
        ex = examples(rs, e["id"])
        if ex:
            notes.append(f"- **{e['id']}**: " + ", ".join(ex) + ".")
    if notes:
        lines += ["", "Up to three examples of each \"no\", newest first, as session id and entry id:", ""] + notes
    return lines


def rules_commit_table(results, versions, reverts, used, days=7, now=None):
    """Each rules commit from the newest down to the oldest one that has sessions, with a revert estimate."""
    keep = [i for i, (_, h) in enumerate(versions) if h in used]
    if not keep:
        return []
    now = now or datetime.datetime.now(datetime.timezone.utc)
    lines = ["### Rules commits, estimates", "",
             f"| Rules version | Commit date | Sessions | Reverted within {days} days |", "|---|---|---|---|"]
    for d, h in versions[:max(keep) + 1]:
        if reverts.get(h):
            verdict = f"yes (`{reverts[h][:7]}`)"
        else:
            verdict = "no" if now - d >= datetime.timedelta(days=days) else "not yet, the window is open"
        lines.append(f"| `{h[:7]}` | {d:%Y-%m-%d} | {sum(r['rules'] == h for r in results)} | {verdict} |")
    lines += ["", f"The revert check reads `git log`: a `This reverts commit` line, a `Revert \"subject\"` subject or a",
              f"`revert(scope):` subject that hits the latest earlier commit of that scope, within {days} days.",
              "A merge version owns the commits it merged. It is an estimate: a manual undo with no such mark is missed.", ""]
    return lines


def build_report(results, rubric, scope_lines, versions=(), reverts=None):
    by_id = {e["id"]: e for e in rubric}
    lines = ["# Flow grade report", "",
             "It grades how the agents followed the rule documents, never the quality of the code.", ""]
    lines += scope_lines + ["", "## Outcome measures", "",
                            "Each cell is the mean per session. The rules version of a session is the last commit on main before its",
                            "start that changed what the live agent runs, everything but `evals/`. Weeks are ISO weeks of the start in UTC.",
                            "Corrections the user asked for is a heuristic without a hand check. It counts a user message",
                            "after a worker report that a resume of that worker follows, or a new worker named a correction.",
                            "Subagent cost sums the subagent session files, found by the `parentSession` of their header",
                            "or, for a child thread of the T3 Code IDE, by the delegation that has its task text or title.",
                            "A launch is an `Agent` call or a T3 delegation. A guard block counts the session and its subagents.",
                            "The second table of each pair holds estimates from patterns in the text, per session:",
                            "a reply ending in a question, an avoidable one, a publish go question, a repeated user request,",
                            "a recap opening, a handoff request and a bypass of the read ban. Check a session by hand before you act.",
                            "A user stop is a reply cut off by the user. A bypass is a read that the read ban or the bash guard blocked,",
                            "followed within 3 calls no guard blocked by a successful bash command that reads a file of the",
                            "same name. After the read ban, a read tool call counts too. Edits and launches are none.", ""]
    dates = {h: d for d, h in versions}
    known = [h for _, h in versions]
    used = {r["rules"] for r in results}
    order = sorted(used - {None}, key=lambda h: known.index(h) if h in known else len(known))   # newest first
    order += [None] * (None in used)
    label = lambda v: f"`{v[:7]}` ({dates[v]:%Y-%m-%d})" if v in dates else f"`{v}`" if v else "none"
    outs = tuple((k, label, False) for k, label in OUTCOMES)
    groups = (("Rules version", "Per rules version", [(label(v), [r for r in results if r["rules"] == v]) for v in order]),
              ("Week", "Per week", [(w, [r for r in results if r["week"] == w]) for w in sorted({r["week"] for r in results})]))
    for first, title, rows in groups:
        for suffix, cols in (("", MEASURES), (", estimates", outs)):
            lines += [f"### {title}{suffix}", "", f"| {first} | Sessions | " + " | ".join(c[1] for c in cols) + " |",
                      "|---|---|" + "---|" * len(cols)]
            lines += [measure_row(label, rs, cols) for label, rs in rows]
            if first == "Week":
                lines.append(measure_row("All sessions", results, cols))
            lines.append("")
    lines += rules_commit_table(results, versions, reverts or {}, used)
    lines += ["### Sessions per model and rules version", "",
              "The model is the one with most assistant turns in the session. A change of model shows here, so it is not read as a rules effect.",
              "", "| Model | Rules version | Sessions |", "|---|---|---|"]
    pairs = collections.Counter((r.get("model") or "unknown", r["rules"]) for r in results)
    lines += [f"| {m} | {label(v)} | {n} |" for (m, v), n in sorted(pairs.items(), key=lambda p: (p[0][0], order.index(p[0][1])))]

    lines += ["", "## Script rules", "",
              "Pass rate is yes over yes plus no. A heuristic check reads patterns in the session, an exact one reads a field.",
              ""]
    lines += rule_table(results, [by_id[i] for i in by_id if i in SCRIPT_RULES], "script")

    judge = [e for e in rubric if e["tag"] == "judge"]
    answered = [e for e in judge if any(r["answers"].get(e["id"], {}).get("method") == "judged" for r in results)]
    lines += ["", "## Judged rules", "",
              f"A read-only reviewer answers these from `--judge`. {len(answered)} of {len(judge)} judge rules have answers.",
              ""]
    if answered:
        lines += rule_table(results, answered, "judged")
    else:
        lines.append("No judged answers were merged.")

    graded_rules = [e for e in rubric if e["tag"] in ("script", "judge")]
    lines += ["", "## Retirement candidates", "",
              "A rule is a candidate to delete when its answers show no relation to any outcome measure.",
              f"That is |r| under {RELATION} for every measure that varies.",
              "A rule always followed or always broken has no variation, so its effect is unknown. It is listed apart.",
              "A rule that a hook could impose is listed when it is broken in more than half of the sessions it applies to.",
              f"A rules version with fewer than {MIN_SESSIONS} sessions names none.", ""]
    for v in order:
        rs = [r for r in results if r["rules"] == v]
        lines += [f"### Rules version `{(v or 'none')[:7]}` ({len(rs)} session{'' if len(rs) == 1 else 's'})", ""]
        if len(rs) < MIN_SESSIONS:
            lines += [f"The sample is too small: {len(rs)} sessions, {MIN_SESSIONS} needed. No candidate is named.", ""]
            continue
        no_effect, constant, hookable = [], [], []
        for e in graded_rules:
            cnt, rate = tally(rs, e["id"])
            if rate is None:
                continue
            rel = relations(rs, e["id"])
            if rate in (0.0, 1.0):
                constant.append(f"- {e['id']} ({pct(rate)} of {cnt['yes'] + cnt['no']}): {e['question']}")
            elif all(x is None or abs(x) < RELATION for x in rel.values()):
                shown = ", ".join(f"{k} {'-' if x is None else f'{x:+.2f}'}" for k, x in rel.items())
                no_effect.append(f"- {e['id']} ({pct(rate)} of {cnt['yes'] + cnt['no']}): {e['question']} r: {shown}.")
            if e.get("hookable") and cnt["no"] * 2 > cnt["yes"] + cnt["no"]:
                hookable.append(f"- {e['id']} (broken in {cnt['no']} of {cnt['yes'] + cnt['no']}): {e['question']}")
        lines += ["No relation to any outcome measure, candidates to delete:", ""] + (no_effect or ["- none"])
        lines += ["", "No variation, effect unknown:", ""] + (constant or ["- none"])
        lines += ["", "Broken in more than half of the sessions it applies to, a hook could impose it:", ""]
        lines += (hookable or ["- none"]) + [""]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------- command line

def inside(path, root):
    path, root = os.path.realpath(path), os.path.realpath(root)
    return path == root or path.startswith(root + os.sep)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--report", action="store_true")
    mode.add_argument("--judge", metavar="SESSION")
    mode.add_argument("--session", metavar="FILE")
    ap.add_argument("--sessions", default=DEFAULT_SESSIONS)
    ap.add_argument("--out")
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--since")
    ap.add_argument("--answers", action="append", default=[])
    ap.add_argument("--rules-repo", default=REPO)
    ap.add_argument("--exclude", action="append", default=[])
    args = ap.parse_args(argv)
    rubric = load_rubric()
    t3 = t3_children(args.sessions)
    children = child_index(args.sessions, t3)

    if args.session:
        print(json.dumps(grade_session(args.session, children), indent=1, ensure_ascii=False))
        return 0
    if args.judge:
        try:
            path = find_session(args.sessions, args.judge)
        except ValueError as err:
            print(err, file=sys.stderr)
            return 2
        print(judge_assignment(path, rubric, children))
        return 0

    if not args.out:
        print("--report needs --out FILE, outside this repository", file=sys.stderr)
        return 2
    if inside(args.out, REPO):
        print(f"--out must lie outside this repository: {args.out}", file=sys.stderr)
        return 2
    try:
        judged = load_answers(args.answers, rubric)
    except (OSError, ValueError) as err:
        print(err, file=sys.stderr)
        return 2
    if args.since:
        cutoff = parse_ts(args.since + "T00:00:00Z")
    else:
        now = datetime.datetime.now(datetime.timezone.utc)
        cutoff = (now - datetime.timedelta(days=args.days)).replace(hour=0, minute=0, second=0, microsecond=0)
    paths, skipped = scope(args.sessions, cutoff, args.exclude, set(t3[0]) | set(t3[1]))
    versions = rules_commits(args.rules_repo)
    reverts = rules_reverts(args.rules_repo, versions)
    results = []
    for p in paths:
        r = grade_session(p, children)
        r["rules"] = rules_version(r["start"], versions)
        results.append(r)
    merged, unused = merge_answers(results, judged)
    linked = sum(1 for c in t3[0] if (header(c) or {}).get("timestamp", "") >= f"{cutoff:%Y-%m-%d}")
    unlinked = sum(1 for c in t3[1] if (header(c) or {}).get("timestamp", "") >= f"{cutoff:%Y-%m-%d}")
    scope_lines = [f"Scope: main sessions under `{args.sessions}` started on or after {cutoff:%Y-%m-%d} UTC that launched",
                   f"a subagent. Graded: {len(results)}. Left out: {skipped['subagent_or_fork']} subagent or fork sessions,",
                   f"{skipped['no_subagent']} sessions with no subagent, {skipped['excluded']} excluded, "
                   f"{skipped['unreadable']} unreadable.",
                   f"T3 child threads: {linked} linked, {unlinked} unlinked, of those started in the period.",
                   f"Judged answers merged: {merged}" + (f". Sessions out of scope in the answers: {', '.join(unused)}."
                                                         if unused else ".")]
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w") as fh:
        fh.write(build_report(results, rubric, scope_lines, versions, reverts))
    print(f"graded {len(results)} sessions -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
