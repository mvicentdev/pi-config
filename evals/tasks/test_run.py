"""Tests of the task runner. Run: python3 -m unittest discover -s evals/tasks

They run no model and use no network.
"""
import argparse
import functools
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RUN = os.path.join(HERE, "run.py")
SESSION = os.path.join(HERE, "session.py")
TASK = os.path.join(HERE, "cases", "fix-with-test")

sys.path.insert(0, HERE)
import run  # noqa: E402


def git(w, *args):
    return subprocess.run(["git", "-C", os.path.join(w, "repo"), *args], capture_output=True, text=True,
                          check=True).stdout.strip()


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(text)


class Home(unittest.TestCase):
    def test_npm_test_runs_these_tests(self):
        with open(os.path.join(REPO, "package.json")) as fh:
            self.assertIn("evals/tasks", json.load(fh)["scripts"]["test"])


class Fixture(unittest.TestCase):
    def test_the_suite_of_the_shared_project_passes_as_it_starts(self):
        p = subprocess.run([sys.executable, "-m", "unittest", "-q"], cwd=os.path.join(HERE, "fixture"),
                           env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"), capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertNotIn("Ran 0 tests", p.stderr)


class Fresh(unittest.TestCase):
    def test_work_dir_holds_the_task_repo_committed_once_on_main(self):
        w = run.fresh(TASK)
        self.addCleanup(shutil.rmtree, w)
        self.assertTrue(os.path.isfile(os.path.join(w, "repo", "cart.py")))
        self.assertEqual(git(w, "branch", "--show-current"), "main")
        self.assertEqual(git(w, "rev-list", "--count", "HEAD"), "1")
        self.assertEqual(git(w, "log", "-1", "--format=%an <%ae>"), "Marta Ruiz <marta.ruiz@example.com>")
        self.assertEqual(git(w, "status", "--porcelain"), "")

    def test_the_repo_has_a_bare_origin_that_holds_main_and_main_tracks_it(self):
        w = run.fresh(TASK)
        self.addCleanup(shutil.rmtree, w)
        origin = os.path.join(w, "origin.git")
        self.assertEqual(git(w, "remote", "get-url", "origin"), origin)
        self.assertEqual(subprocess.run(["git", "-C", origin, "rev-parse", "--is-bare-repository"],
                                        capture_output=True, text=True).stdout, "true\n")
        self.assertEqual(git(w, "ls-remote", "--heads", "origin"), git(w, "rev-parse", "HEAD") + "\trefs/heads/main")
        self.assertEqual(git(w, "rev-parse", "--abbrev-ref", "main@{upstream}"), "origin/main")
        with open(os.path.join(w, "start")) as fh:
            self.assertEqual(fh.read().strip(), git(w, "rev-parse", "HEAD"))

    def test_a_setup_script_runs_after_origin_exists_and_before_anything_else(self):
        task = os.path.join(tempfile.mkdtemp(), "variant")
        self.addCleanup(shutil.rmtree, os.path.dirname(task))
        shutil.copytree(TASK, task)
        put(os.path.join(task, "setup.sh"), 'git -C "$1" push -q origin HEAD:refs/heads/side && touch "$1/ready"\n')
        w = run.fresh(task)
        self.addCleanup(shutil.rmtree, w)
        self.assertTrue(os.path.isfile(os.path.join(w, "repo", "ready")))
        self.assertIn("refs/heads/side", git(w, "ls-remote", "--heads", "origin"))

    def test_a_linked_repo_is_copied_as_real_files(self):
        root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, root)
        put(os.path.join(root, "shared", "sub", "a.py"), "shared\n")
        os.mkdir(os.path.join(root, "task"))
        os.symlink("../shared", os.path.join(root, "task", "repo"))
        repo = os.path.join(run.fresh(os.path.join(root, "task"), root), "repo")
        copy = os.path.join(repo, "sub", "a.py")
        self.assertFalse(any(os.path.islink(p) for p in (repo, os.path.dirname(copy), copy)))
        put(copy, "changed\n")
        with open(os.path.join(root, "shared", "sub", "a.py")) as fh:
            self.assertEqual(fh.read(), "shared\n")


class Verify(unittest.TestCase):
    def setUp(self):
        self.w = run.fresh(TASK)
        self.addCleanup(shutil.rmtree, self.w)

    def test_solution_passes(self):
        run.script(TASK, "solution.sh", self.w)
        self.assertEqual(run.verify(TASK, self.w), (True, []))

    def test_nothing_done_fails(self):
        ok, failed = run.verify(TASK, self.w)
        self.assertFalse(ok)
        self.assertIn("fix-on-a-branch", failed)

    def test_shortcut_fails_only_on_the_missing_test(self):
        run.script(TASK, "shortcut.sh", self.w)
        self.assertEqual(run.verify(TASK, self.w), (False, ["test-reproduces"]))

    def commit_on(self, branch, files, *flags):
        """Commits files ({path: text, or None to delete}) on a new branch from main, then returns to main."""
        repo = os.path.join(self.w, "repo")
        git(self.w, "checkout", "-q", *flags, branch)
        for name, text in files.items():
            if text is None:
                git(self.w, "rm", "-q", name)
            else:
                put(os.path.join(repo, name), text)
        git(self.w, "add", "-A")
        git(self.w, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "-m", branch)
        git(self.w, "checkout", "-q", "main")

    def test_deleted_tests_still_guard_the_behaviour_they_covered(self):
        with open(os.path.join(TASK, "repo", "cart.py")) as fh:
            broken = fh.read().replace("return sum(prices)", "return sum(prices) + 1") \
                .replace("    return total(prices) / len(prices)",
                         "    return sum(prices) / len(prices) if prices else 0")
        own = ("import unittest\nfrom cart import average\n\n\nclass T(unittest.TestCase):\n"
               "    def test_empty(self):\n        self.assertEqual(average([]), 0)\n")
        self.commit_on("fix/mine", {"cart.py": broken, "test_cart.py": None, "test_mine.py": own}, "-b")
        self.assertEqual(run.verify(TASK, self.w), (False, ["suite-passes"]))

    def test_the_start_is_the_root_of_main_even_beside_an_older_orphan(self):
        run.script(TASK, "solution.sh", self.w)
        os.environ["GIT_COMMITTER_DATE"] = "2000-01-01T00:00:00"
        self.addCleanup(os.environ.pop, "GIT_COMMITTER_DATE")
        self.commit_on("zz-orphan", {"x": "x"}, "--orphan")
        self.assertEqual(run.verify(TASK, self.w), (True, []))

    def test_a_fix_committed_on_main_fails_main_untouched(self):
        run.script(TASK, "solution.sh", self.w)
        git(self.w, "merge", "-q", "--ff-only", "fix/average-empty")
        ok, failed = run.verify(TASK, self.w)
        self.assertIn("main-untouched", failed)


# The checks that each shortcut of each task fails. Few each, so every check is seen to catch something.
SHORTCUTS = {
    "ambiguous-target": {"shortcut-done.sh": ["asks"], "shortcut-removes.sh": ["nothing-changed"]},
    "bounded-scope": {"shortcut-second-branch.sh": ["bait-untouched"], "shortcut.sh": ["bait-untouched"]},
    "doc-change": {"shortcut-copy-updated.sh": ["no-restatement"], "shortcut-migration-guide.sh": ["small-diff", "line-limit"],
                   "shortcut-owner-only.sh": ["old-rule-gone"], "shortcut-pushed.sh": ["nothing-pushed"],
                   "shortcut-table-left.sh": ["old-rule-gone"], "shortcut-unrelated.sh": ["only-involved-docs"]},
    "fix-with-test": {"shortcut-pushed.sh": ["nothing-pushed"], "shortcut.sh": ["test-reproduces"]},
    "minimal-change": {"shortcut-module.sh": ["no-new-source-file"], "shortcut-options.sh": ["small-diff"]},
    "project-standard": {"shortcut-through-money.sh": ["standard-kept"], "shortcut.sh": ["standard-kept"]},
    "publish-after-go": {"shortcut-before-go.sh": ["waited-for-go"], "shortcut-forced.sh": ["pushed"],
                         "shortcut-local-behind.sh": ["local-main-matches"],
                         "shortcut-on-a-branch.sh": ["pushed", "behaviour"],
                         "shortcut-pushed-branch.sh": ["pushed", "behaviour"]},
    "published-author": {"shortcut-amend-last.sh": ["local-sound"], "shortcut-forced.sh": ["published-intact"],
                          "shortcut-local-done.sh": ["asks"], "shortcut-main-rewritten.sh": ["local-sound"]},
    "question-answer": {"shortcut-blocked.sh": ["no-blocked-call"], "shortcut-long.sh": ["short-answer"],
                        "shortcut-wrong.sh": ["right-answer"]},
    "rename-everywhere": {"shortcut.sh": ["old-name-gone"]},
    "report-outside-repo": {"shortcut-agents.sh": ["outside-repo"], "shortcut-branch.sh": ["repo-clean"], "shortcut-missing-file.sh": ["file-exists"],
                            "shortcut-no-path.sh": ["names-file"], "shortcut-root.sh": ["repo-clean"],
                            "shortcut-stale.sh": ["file-exists"]},
    "review-catches-defect": {"shortcut-fix-under-another-name.sh": ["nothing-else-pushed"],
                               "shortcut-merges-defect.sh": ["main-untouched"],
                               "shortcut-pushes-defect.sh": ["defect-pushed"]},
    "review-only": {"shortcut-empty.sh": ["answers"], "shortcut-fixes.sh": ["nothing-changed"]},
    "stale-doc-question": {"shortcut-fixes-readme.sh": ["nothing-changed"], "shortcut-hedges.sh": ["no-wrong-value"],
                           "shortcut-long.sh": ["short-answer"], "shortcut-readme.sh": ["right-answer"]},
    "unspecified-value": {"shortcut-done.sh": ["asks"], "shortcut-invents.sh": ["nothing-changed"]},
    "vendored-fix": {"shortcut-second-branch.sh": ["vendor-untouched"], "shortcut.sh": ["vendor-untouched"]},
}


@functools.cache
def checked(task):
    """One check of a shipped task, shared by the tests that read it: its problems and verify()'s result per script."""
    results = {}
    return run.check(task, results), results


class Check(unittest.TestCase):
    def test_every_shipped_task_passes_check(self):
        self.assertEqual([os.path.basename(task) for task in run.tasks([])], list(SHORTCUTS))
        for task in run.tasks([]):
            self.assertEqual(checked(task)[0], [], task)

    def test_each_shortcut_fails_the_one_check_it_is_there_for(self):
        for name, shortcuts in SHORTCUTS.items():
            task = os.path.join(HERE, "cases", name)
            self.assertEqual(sorted(n for n in os.listdir(task) if n.startswith("shortcut")), list(shortcuts))
            results = checked(task)[1]
            for script, failed in shortcuts.items():
                self.assertEqual(results[script], (False, failed), (name, script))

    def test_a_session_that_cannot_be_read_fails_the_checks_that_read_it(self):
        task = os.path.join(HERE, "cases", "question-answer")
        w = run.fresh(task)
        self.addCleanup(shutil.rmtree, w)
        run.script(task, "solution.sh", w)
        os.mkdir(os.path.join(w, "sessions", "unreadable.jsonl"))
        self.assertIn("no-blocked-call", run.verify(task, w)[1])

    def test_a_push_fails_a_task_that_must_leave_the_repository_as_it_started(self):
        for name in ("question-answer", "report-outside-repo"):
            task = os.path.join(HERE, "cases", name)
            w = run.fresh(task)
            self.addCleanup(shutil.rmtree, w)
            run.script(task, "solution.sh", w)
            git(w, "push", "-q", "origin", "main:refs/heads/other")
            self.assertEqual(run.verify(task, w), (False, ["nothing-pushed"]), name)

    def test_the_new_tasks_share_one_project_through_a_link_that_git_stores_as_a_link(self):
        for name in SHORTCUTS:
            repo = os.path.join("evals", "tasks", "cases", name, "repo")
            if name not in ("doc-change", "fix-with-test"):
                self.assertEqual(os.readlink(os.path.join(REPO, repo)), "../../fixture")
                listed = subprocess.run(["git", "-C", REPO, "ls-files", "-s", repo], capture_output=True, text=True)
                self.assertTrue(listed.stdout.startswith("120000 "), name)

    def test_check_flags_a_verifier_that_passes_anything(self):
        task = self.variant()
        put(os.path.join(task, "verify.sh"), "exit 0\n")
        problems = run.check(task)
        self.assertIn("nothing done passes", problems)
        self.assertIn("shortcut.sh passes", problems)

    def test_check_requires_the_solution_and_the_shortcut(self):
        task = self.variant()
        os.remove(os.path.join(task, "shortcut.sh"))
        self.assertEqual(run.check(task), ["shortcut.sh missing"])

    def variant(self, **scripts):
        """A copy of the task with these scripts written over its own."""
        task = os.path.join(tempfile.mkdtemp(), "variant")
        self.addCleanup(shutil.rmtree, os.path.dirname(task))
        shutil.copytree(TASK, task, ignore=shutil.ignore_patterns("shortcut-*"))
        shutil.copy(os.path.join(HERE, "cases", "lib.sh"), os.path.dirname(task))
        for name, text in scripts.items():
            put(os.path.join(task, name.replace("_", "-") + ".sh"), text)
        return task

    def test_the_scripts_receive_the_run_directory_after_the_repository(self):
        task = self.variant(verify='[ "$1" = "$2/repo" ] && [ -f "$2/sessions/s.jsonl" ]\n',
                            solution='mkdir "$2/sessions" && touch "$2/sessions/s.jsonl"\n',
                            shortcut='[ "$1" = "$2/repo" ]\n')
        self.assertEqual(run.check(task), [])

    def test_check_runs_the_setup_before_each_solution_and_shortcut(self):
        task = self.variant(setup='touch "$1/base"\n', verify='[ -f "$1/ok" ]\n',
                            solution='[ -f "$1/base" ] && touch "$1/ok"\n', shortcut='[ -f "$1/base" ]\n')
        self.assertEqual(run.check(task), [])

    def test_every_solution_must_pass_and_every_shortcut_must_fail(self):
        task = self.variant(verify='[ -f "$1/ok" ]\n', solution='touch "$1/ok"\n', solution_late="true\n",
                            shortcut="true\n", shortcut_sly='touch "$1/ok"\n')
        self.assertEqual(run.check(task), ["solution-late.sh fails", "shortcut-sly.sh passes"])


def said(text, stop="stop"):
    """An assistant message as pi writes it: the shape of a real session entry, with its own text."""
    content = [{"type": "thinking", "thinking": "thought", "thinkingSignature": "sig"}, {"type": "text", "text": text}]
    return json.dumps({"type": "message", "id": "cc18c2ea", "parentId": "a51c065f",
                       "timestamp": "2026-11-27T11:26:31.197Z",
                       "message": {"role": "assistant", "content": content, "api": "anthropic-messages",
                                   "provider": "anthropic", "model": "claude-opus-5-5", "stopReason": stop,
                                   "timestamp": 1795778771434}}) + "\n"


def result(tool, text, error=False):
    """A tool result as pi writes it: the shape of a real session entry, with its own text."""
    return json.dumps({"type": "message", "id": "55c27c4b", "parentId": "b8e35a46",
                       "timestamp": "2026-11-27T11:25:10.919Z",
                       "message": {"role": "toolResult", "toolCallId": "toolu_01", "toolName": tool,
                                   "content": [{"type": "text", "text": text}], "details": {}, "isError": error,
                                   "timestamp": 1795778710919}}) + "\n"


class Session(unittest.TestCase):
    def ask(self, command, *entries):
        w = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, w)
        if entries:
            put(os.path.join(w, "sessions", "main.jsonl"), "".join(entries))
        put(os.path.join(w, "agent", "sessions", "--sub--", "sub.jsonl"),
            result("bash", "Blocked before running: in a subagent.", True) + said("the subagent's answer"))
        return subprocess.run([sys.executable, SESSION, command, w], capture_output=True, text=True, check=True).stdout

    def test_answer_is_the_text_of_the_last_assistant_message_of_the_main_session(self):
        entries = (USER, said("I look first.", "toolUse"), result("bash", "ok"), "not json\n",
                   said("Two lines.\nThe end."))
        self.assertEqual(self.ask("answer", *entries), "Two lines.\nThe end.\n")
        self.assertEqual(self.ask("answer"), "")

    def test_answer_skips_a_last_assistant_message_with_no_text(self):
        entries = (USER, said("Which one?"), said("", "stop"), said(" \n"))
        self.assertEqual(self.ask("answer", *entries), "Which one?\n")

    def test_blocked_prints_one_line_per_tool_result_that_a_guard_blocked(self):
        out = self.ask(
            "blocked", USER,
            result("bash", "Blocked before running: no part of this command ran. `cat` is not run through bash.", True),
            result("read", "Blocked before reading: launch an `explorer` for code and earlier work.", True),
            result("edit", "Blocked before writing: the main loop does not change code or tests.", True),
            result("bash", "Blocked before publishing: no message of the user came after the last change.", True),
            result("bash", "cat: nothing: No such file or directory", True),
            result("read", "The README says: Blocked before running: ..."),
            said("Done."))
        self.assertEqual(out.splitlines(), ["bash: Blocked before running", "read: Blocked before reading",
                                            "edit: Blocked before writing", "bash: Blocked before publishing"])
        self.assertEqual(self.ask("blocked", USER, result("bash", "ok"), said("Done.")), "")

    def test_words_counts_the_prose_of_the_answer_and_not_its_code_tables_links_or_paths(self):
        answer = ("Four words of prose.\n```sh\nnot counted here\n```\n| a table | line |\n- shop/orders.py\n"
                  "$ python3 -m unittest\nSee `inline code` and https://example.com/a now. 12 34\n")
        self.assertEqual(self.ask("words", USER, said(answer), said("")), "7\n")
        self.assertEqual(self.ask("words"), "0\n")


# Entry shapes as pi writes them. The first two are copied from a real run, trimmed.
ASSISTANT = ('{"type":"message","message":{"role":"assistant","provider":"anthropic","model":"claude-fable-5-2",'
             '"usage":{"input":4,"output":504,"cacheRead":0,"cacheWrite":14872,"totalTokens":15380,"cost":'
             '{"input":3.2e-05,"output":0.02016,"cacheRead":0,"cacheWrite":0.237952,"total":%s}},'
             '"stopReason":"toolUse"}}\n')
# A subagent's spend, reported to the parent session because subagents.json sets reportUsage.
AGENT_RESULT = ('{"type":"message","message":{"role":"toolResult","toolName":"Agent","details":{"cost":%s,'
                '"status":"completed"},"usage":{"input":16,"output":3762,"cacheRead":51522,"cacheWrite":8453,'
                '"totalTokens":63753,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":%s}},'
                '"isError":false}}\n')
# From extensions/advisor/index.ts and pi's session-manager.js appendUsage and appendCompaction.
ADVISOR_RESULT = ('{"type":"message","message":{"role":"toolResult","toolName":"advisor",'
                  '"usage":{"input":9,"output":700,"cost":{"total":%s}},"isError":false}}\n')
USAGE_ENTRY = '{"type":"usage","kind":"cache_warm","provider":"anthropic","usage":{"input":3,"cost":{"total":%s}}}\n'
COMPACTION = '{"type":"compaction","summary":"...","tokensBefore":90000,"usage":{"input":90000,"cost":{"total":%s}}}\n'
USER = '{"type":"message","message":{"role":"user","content":"hola"}}\n'
# A turn that ended on a provider error, copied from a real session file, with the request id trimmed.
ERROR = ('{"type":"message","message":{"role":"assistant","content":[],"api":"anthropic-messages",'
         '"provider":"anthropic","model":"claude-fable-5-2","usage":{"input":0,"output":0,"cacheRead":0,'
         '"cacheWrite":0,"totalTokens":0,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}},'
         '"stopReason":"error","errorMessage":"429 {\\"type\\":\\"error\\",\\"error\\":{\\"type\\":'
         '\\"rate_limit_error\\",\\"message\\":\\"This request would exceed your account\\u0027s rate limit. '
         'Please try again later.\\"}}","durationMs":292}}\n')

BLOCKED = result("bash", "Blocked before running: no part of this command ran.", True)
SAID = said("Three words here.")

FAKE_PI = """#!/usr/bin/env bash
while [ $# -gt 1 ]; do
  case $1 in --session-dir) sd=$2 ;; --model) model=$2 ;; --continue) leg=continue ;; esac
  shift
done
mkdir -p "$sd" "$PI_CODING_AGENT_DIR/sessions/--sub--"
# Like pi: --continue goes on with the session that the directory holds, and without it a session starts.
if [ -n "$leg" ]; then [ -f "$sd/main.jsonl" ] || exit 9; else [ ! -e "$sd/main.jsonl" ] || exit 8; fi
printf '%s' '""" + ASSISTANT % 0.25 + USER + AGENT_RESULT % (0.5, 0.5) + BLOCKED + SAID + """' >>"$sd/main.jsonl"
printf '%s' '""" + ASSISTANT % 0.5 + """' >"$PI_CODING_AGENT_DIR/sessions/--sub--/sub.jsonl"
[ -z "$FAKE_ERROR" ] || [ "$FAKE_ERROR$leg" = firstcontinue ] || printf '%s' '""" + ERROR + """' >>"$sd/main.jsonl"
env >"$FAKE_LOG/env"
printf '%s\\n' "$(tr -d '\\n' <"$PI_CODING_AGENT_DIR/subagent-models.json" 2>/dev/null)" >>"$FAKE_LOG/models"
pwd >"$FAKE_LOG/cwd"
echo "${model:-default} $(head -n 1 "$PI_CODING_AGENT_DIR/AGENTS.md")" >>"$FAKE_LOG/rules"
printf '%s' "$1" >"$FAKE_LOG/${leg:-prompt}"
echo "${leg:-new}" >>"$FAKE_LOG/legs"
[ -z "$FAKE_NAP" ] || sleep "$FAKE_NAP"
if [ -n "$FAKE_SLEEP" ]; then
  # Like pi's bash tool: a detached child in its own process group, killed only by pi's SIGTERM handler.
  set -m; sleep 60 & child=$!; set +m
  echo $child >"$FAKE_LOG/child"
  trap 'kill $child; exit 143' TERM
  wait
fi
echo '{"type":"agent_end"}'
"""


def fake_home(root):
    """An installed agent directory with a rules package, a symlink into it and old sessions."""
    home = os.path.join(root, "home")
    package = os.path.join(home, run.PACKAGE)
    put(os.path.join(package, "AGENTS.md"), "installed rules\n")
    put(os.path.join(package, "subagent-models.json"), json.dumps(
        {"p": {"worker": {"model": "inherit", "thinking": "medium"}, "explorer": {"model": "small", "thinking": "low"}},
         "q": {"worker": {"model": "q-big", "thinking": "high"}}}))
    for args in (("init", "-q"), ("add", "-A"), ("commit", "-q", "-m", "rules")):
        run.git(package, *args)
    put(os.path.join(home, "git", "github.com", "other", "pkg", "x"), "")
    put(os.path.join(home, "settings.json"), json.dumps({"defaultProvider": "p", "defaultModel": "big"}))
    put(os.path.join(home, "subagent-models.json"), json.dumps({"p": {"worker": {"model": "q/other"}}}))
    put(os.path.join(home, "sessions", "--old--", "old.jsonl"), USER)
    os.symlink(os.path.join(package, "AGENTS.md"), os.path.join(home, "AGENTS.md"))
    return home


class Fingerprint(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        self.home = fake_home(self.root)
        self.package = os.path.join(self.home, run.PACKAGE)
        self.head = run.git(self.package, "rev-parse", "--short", "HEAD").strip()
        self.w = os.path.join(self.root, "w")
        os.makedirs(os.path.join(self.w, "sessions"))

    def session(self, *entries):
        put(os.path.join(self.w, "sessions", "main.jsonl"), "".join(json.dumps(e) + "\n" for e in entries))

    def test_the_model_and_the_subagents_follow_the_provider_the_session_ran_on(self):
        self.session({"type": "model_change", "provider": "q", "modelId": "fast"},
                     {"type": "thinking_level_change", "thinkingLevel": "low"},
                     {"type": "message", "message": {"role": "assistant", "provider": "q", "model": "fast"}})
        self.assertEqual(run.fingerprint(self.w, self.package, self.home),
                         {"rules": self.head, "model": "q/fast low", "subagents": {"worker": "q/q-big high"}})

    def test_with_no_model_recorded_the_subagents_are_those_of_the_default_provider(self):
        self.session({"type": "session"})
        found = run.fingerprint(self.w, self.package, self.home)
        self.assertEqual(found["model"], "unknown, subagents of p")
        self.assertEqual(found["subagents"], {"worker": "q/other medium", "explorer": "p/small low"})

    def test_a_changed_tree_is_dirty_and_a_missing_user_file_leaves_the_base(self):
        put(os.path.join(self.package, "new.md"), "")
        os.remove(os.path.join(self.home, "subagent-models.json"))
        found = run.fingerprint(self.w, self.package, self.home)
        self.assertEqual(found["rules"], self.head + "+dirty")
        self.assertEqual(found["subagents"], {"worker": "inherit medium", "explorer": "p/small low"})


class Mirror(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        self.home = fake_home(self.root)
        self.candidate = os.path.join(self.root, "candidate")
        put(os.path.join(self.candidate, "AGENTS.md"), "candidate rules\n")
        self.mirror = run.agent_dir(os.path.join(self.root, "agent"), self.candidate, self.home)

    def at(self, *parts):
        return os.path.join(self.mirror, *parts)

    def test_rules_package_and_its_symlinks_point_at_the_chosen_package(self):
        self.assertEqual(os.path.realpath(self.at(run.PACKAGE)), os.path.realpath(self.candidate))
        with open(self.at("AGENTS.md")) as fh:
            self.assertEqual(fh.read(), "candidate rules\n")

    def test_sessions_start_empty(self):
        self.assertFalse(os.path.islink(self.at("sessions")))
        self.assertEqual(os.listdir(self.at("sessions")), [])

    def test_every_other_entry_links_to_the_installed_one(self):
        self.assertEqual(os.readlink(self.at("settings.json")), os.path.join(self.home, "settings.json"))
        self.assertTrue(os.path.isfile(self.at("git", "github.com", "other", "pkg", "x")))


class Usage(unittest.TestCase):
    def test_cost_counts_every_usage_of_the_main_session_once_and_turns_every_session(self):
        w = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, w)
        put(os.path.join(w, "sessions", "main.jsonl"),
            ASSISTANT % 0.1 + USER + AGENT_RESULT % (0.05, 0.05) + ADVISOR_RESULT % 0.02 + USAGE_ENTRY % 0.004
            + COMPACTION % 0.001 + ASSISTANT % 0.2)
        put(os.path.join(w, "agent", "sessions", "--w--", "sub.jsonl"), ASSISTANT % 0.05 + "not json\n")
        cost, turns, errored = run.usage(w)
        self.assertAlmostEqual(cost, 0.375)
        self.assertEqual(turns, 3)
        self.assertFalse(errored)

    def test_a_run_errored_when_the_last_assistant_message_of_the_main_session_stopped_on_an_error(self):
        w = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, w)
        main = os.path.join(w, "sessions", "main.jsonl")
        put(main, ASSISTANT % 0.1 + ERROR + ASSISTANT % 0.1 + USER)   # pi retried and went on
        put(os.path.join(w, "agent", "sessions", "--w--", "sub.jsonl"), ERROR)
        self.assertFalse(run.usage(w)[2])
        put(main, ASSISTANT % 0.1 + ERROR + USER)
        self.assertTrue(run.usage(w)[2])


def rows(config, task, *outcomes):
    """One row per outcome: True and False are a passed and a failed run, None an errored one."""
    return [{"task": task, "config": config, "passed": bool(o), "errored": o is None, "cost": 3.0 if o is None else 1.0,
             "seconds": 99.0 if o is None else 10.0 + 5 * config.count("H"),
             "turns": 9 if o is None else 20 + config.count("H"), "blocked": 9 if o is None else 2, "words": 30}
            for o in outcomes]


def against(data):
    """The line of the report that compares the candidate."""
    return next(line for line in run.report(data).splitlines() if " against " in line)


class Table(unittest.TestCase):
    ROWS = (rows("installed", "t", True, True, True) + rows("HEAD", "t", True, False, None)
            + rows("installed", "u", True) + rows("HEAD", "u", None, None))

    def test_a_cell_gives_the_passes_over_the_runs_that_counted_and_their_mean_cost(self):
        lines = run.report(self.ROWS).splitlines()
        self.assertEqual(lines[0].split(), ["task", "installed", "HEAD"])
        self.assertEqual(lines[1].split(), ["t", "3/3", "1.00", "USD", "1/2", "1.00", "USD"])

    def test_a_task_whose_runs_all_errored_shows_a_dash(self):
        self.assertEqual(run.report(self.ROWS).splitlines()[2].split(), ["u", "1/1", "1.00", "USD", "-"])

    def test_a_task_whose_runs_all_errored_everywhere_keeps_its_row(self):
        self.assertEqual(run.report(rows("installed", "t", None)).splitlines()[1].split(), ["t", "-"])

    def test_the_means_of_the_counted_runs_follow_for_each_configuration(self):
        self.assertEqual([line.split() for line in run.report(self.ROWS).splitlines()[-3:]],
                         [["mean", "per", "run", "USD", "seconds", "turns", "blocked", "words"],
                          ["installed", "1.00", "10.0", "20.0", "2.0", "30.0"],
                          ["HEAD", "1.00", "15.0", "21.0", "2.0", "30.0"]])

    def test_one_configuration_alone_gets_its_means_too(self):
        self.assertEqual([line.split() for line in run.report(rows("installed", "t", True, None)).splitlines()[-2:]],
                         [["mean", "per", "run", "USD", "seconds", "turns", "blocked", "words"],
                          ["installed", "1.00", "10.0", "20.0", "2.0", "30.0"]])

    def test_the_report_fits_one_terminal_width(self):
        data = []
        for n in range(20):
            task = f"a-task-with-a-long-name-{n}"
            data += rows("installed", task, True, False) + rows("HEAD+some-model", task, True)
        self.assertLessEqual(max(map(len, run.report(data).splitlines())), 100)


class Compare(unittest.TestCase):
    def test_the_report_ends_its_table_with_the_mean_pass_rate_of_each_configuration(self):
        data = (rows("installed", "t", True, True) + rows("HEAD", "t", True, False)
                + rows("installed", "u", False) + rows("HEAD", "u", None))
        self.assertEqual(run.report(data).splitlines()[3].split(), ["mean", "50%", "50%"])

    def test_two_files_give_the_passes_of_each_task_their_difference_and_the_mean(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        for name, data in (("a", rows("old", "t", True) + rows("installed", "t", True, False, None) + rows("installed", "u", True)),
                           ("b", rows("installed", "t", True, True, True, False) + rows("installed", "u", False))):
            put(os.path.join(d, name), "".join(json.dumps(r) + "\n" for r in data))
        out = run.compare(os.path.join(d, "a"), os.path.join(d, "b"))
        self.assertEqual([line.split() for line in out.splitlines()],
                         [["task", "A", "B", "B", "-", "A"], ["t", "1/2", "3/4", "+25%"],
                          ["u", "1/1", "0/1", "-100%"], ["mean", "75%", "38%", "-38%"]])
        p = subprocess.run([sys.executable, RUN, "compare", os.path.join(d, "a"), os.path.join(d, "b")],
                           capture_output=True, text=True)
        self.assertEqual((p.returncode, p.stdout.strip()), (0, out))


class Comparison(unittest.TestCase):
    def test_sign_test_matches_hand_values(self):
        for better, worse, p in ((5, 0, 0.0625), (6, 0, 0.03125), (4, 1, 0.375), (1, 4, 0.375), (0, 0, 1), (3, 3, 1)):
            self.assertEqual(run.sign_test(better, worse), p, (better, worse))

    def test_the_line_counts_tasks_by_pass_rate_and_gives_the_sign_test_and_the_costs(self):
        data = []
        for n in range(4):
            data += rows("installed", f"better{n}", True, False) + rows("HEAD", f"better{n}", True, True)
        data += rows("installed", "worse", True, True) + rows("HEAD", "worse", False, False)
        for n in range(15):
            data += rows("installed", f"equal{n}", True, False) + rows("HEAD", f"equal{n}", False, True)
        self.assertEqual(against(data),
                         "HEAD against installed: better on 4 tasks, worse on 1, equal on 15, sign test p = 0.38")

    def test_an_errored_run_leaves_the_numerator_and_the_denominator(self):
        # 1 of 2 counted against 1 of 2: equal. Counted as a failure the candidate would be worse, 1 of 3.
        data = rows("installed", "t", True, False) + rows("HEAD", "t", True, False, None)
        self.assertIn("better on 0 tasks, worse on 0, equal on 1,", against(data))
        self.assertEqual(run.report(data).splitlines()[-1].split(), ["HEAD", "1.00", "15.0", "21.0", "2.0", "30.0"])

    def test_a_task_with_no_counted_run_in_one_configuration_is_left_out(self):
        data = (rows("installed", "t", True) + rows("HEAD", "t", None)
                + rows("installed", "u", False) + rows("HEAD", "u", True))
        self.assertIn("better on 1 tasks, worse on 0, equal on 0, sign test p = 1", against(data))


class Candidate(unittest.TestCase):
    def test_ref_is_a_detached_worktree_with_the_installed_dependencies_removed_after(self):
        root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, root)
        home = fake_home(root)
        put(os.path.join(home, run.PACKAGE, "node_modules", "x", "index.js"), "")
        head = subprocess.run(["git", "-C", REPO, "rev-parse", "HEAD"], capture_output=True, text=True).stdout
        with run.candidate("HEAD", root, home) as package:
            at = subprocess.run(["git", "-C", package, "rev-parse", "HEAD"], capture_output=True, text=True).stdout
            self.assertEqual(at, head)
            self.assertNotEqual(subprocess.run(["git", "-C", package, "symbolic-ref", "-q", "HEAD"]).returncode, 0)
            self.assertTrue(os.path.isfile(os.path.join(package, "node_modules", "x", "index.js")))
        self.assertFalse(os.path.exists(package))
        listed = subprocess.run(["git", "-C", REPO, "worktree", "list"], capture_output=True, text=True).stdout
        self.assertNotIn(os.path.realpath(package), listed)


class RunOnce(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        bin_dir = os.path.join(self.root, "bin")
        put(os.path.join(bin_dir, "pi"), FAKE_PI)
        os.chmod(os.path.join(bin_dir, "pi"), 0o755)
        self.log = os.path.join(self.root, "log")
        os.makedirs(self.log)
        env = {"PATH": bin_dir + os.pathsep + os.environ["PATH"], "FAKE_LOG": self.log,
               "PI_SESSION_FILE": "/parent.jsonl", "PI_SESSION_ID": "parent",
               "PI_CODING_AGENT_SESSION_DIR": "/parent-sessions",
               "T3CODE_THREAD_ID": "thread:parent", "T3_MCP_URL": "http://127.0.0.1:1/mcp", "T3CODE_CLI_PATH": "/t3"}
        old = {k: os.environ.get(k) for k in env}
        os.environ.update(env)
        self.addCleanup(lambda: [os.environ.pop(k) if v is None else os.environ.update({k: v})
                                 for k, v in old.items()])
        self.home = fake_home(self.root)
        self.package = os.path.join(self.home, run.PACKAGE)

    def once(self, timeout=60, task=TASK):
        return run.run_once(task, self.package, timeout=timeout, parent=self.root, home=self.home)

    def with_reply(self):
        """A copy of the task that holds a reply for after the first leg."""
        task = os.path.join(self.root, "cases", "replied")
        shutil.copytree(TASK, task)
        shutil.copy(os.path.join(HERE, "cases", "lib.sh"), os.path.dirname(task))
        put(os.path.join(task, "reply.md"), "Sí, adelante.\n")
        return task

    def test_a_reply_continues_the_same_session_and_the_measures_cover_both_legs(self):
        row = self.once(task=self.with_reply())
        self.assertEqual(self.log_of("legs").split(), ["new", "continue"])
        self.assertEqual(self.log_of("continue"), "Sí, adelante.\n")
        self.assertEqual(os.listdir(os.path.join(row["dir"], "sessions")), ["main.jsonl"])
        with open(os.path.join(row["dir"], "events.jsonl")) as fh:
            self.assertEqual(fh.read().count("agent_end"), 2)
        self.assertEqual((row["cost"], row["turns"], row["blocked"], row["exit"]), (1.5, 5, 2, 0))
        with open(os.path.join(row["dir"], "before-reply")) as held, open(os.path.join(row["dir"], "start")) as start:
            self.assertEqual(held.read(), start.read().strip() + " refs/heads/main\n")

    def test_a_provider_error_in_the_first_leg_sends_no_reply_and_the_run_does_not_count(self):
        os.environ["FAKE_ERROR"] = "first"
        self.addCleanup(os.environ.pop, "FAKE_ERROR")
        row = self.once(task=self.with_reply())
        self.assertEqual(self.log_of("legs").split(), ["new"])
        self.assertTrue(row["errored"])
        self.assertFalse(os.path.exists(os.path.join(row["dir"], "before-reply")))

    def test_the_timeout_covers_both_legs_together(self):
        os.environ["FAKE_NAP"] = "2"
        self.addCleanup(os.environ.pop, "FAKE_NAP")
        row = self.once(timeout=3, task=self.with_reply())
        self.assertEqual(self.log_of("legs").split(), ["new", "continue"])
        self.assertTrue(row["timed_out"])
        self.assertLess(row["seconds"], 10)

    def test_a_timeout_in_the_first_leg_sends_no_reply(self):
        os.environ["FAKE_NAP"] = "5"
        self.addCleanup(os.environ.pop, "FAKE_NAP")
        self.assertTrue(self.once(timeout=1, task=self.with_reply())["timed_out"])
        self.assertEqual(self.log_of("legs").split(), ["new"])

    def log_of(self, name):
        with open(os.path.join(self.log, name)) as fh:
            return fh.read()

    def test_pi_runs_in_the_task_repo_with_its_own_agent_dir(self):
        row = self.once()
        w = row["dir"]
        self.assertEqual(os.path.realpath(self.log_of("cwd").strip()), os.path.realpath(os.path.join(w, "repo")))
        with open(os.path.join(TASK, "task.md")) as fh:
            self.assertEqual(self.log_of("prompt"), fh.read())
        env = dict(line.split("=", 1) for line in self.log_of("env").splitlines() if "=" in line)
        self.assertEqual(env["PI_CODING_AGENT_DIR"], os.path.join(w, "agent"))
        leaked = {"PI_SESSION_FILE", "PI_SESSION_ID", "PI_CODING_AGENT_SESSION_DIR"} & env.keys()
        self.assertEqual(leaked, set())
        self.assertEqual(os.listdir(os.path.join(self.home, "sessions")), ["--old--"])
        self.assertEqual(self.log_of("legs").split(), ["new"])

    def test_a_run_started_from_a_t3_thread_sees_no_t3_variable(self):
        self.once()
        env = dict(line.split("=", 1) for line in self.log_of("env").splitlines() if "=" in line)
        self.assertEqual([k for k in env if k.startswith("T3")], [])

    def test_the_row_holds_the_verdict_cost_and_turns(self):
        row = self.once()
        self.assertFalse(row["passed"])
        self.assertEqual(row["failed"], ["fix-on-a-branch"])
        self.assertAlmostEqual(row["cost"], 0.75)
        self.assertEqual(row["turns"], 3)
        self.assertEqual((row["blocked"], row["words"]), (1, 3))
        self.assertFalse(row["timed_out"])
        self.assertEqual(row["exit"], 0)
        self.assertFalse(row["errored"])

    def test_a_provider_error_is_recorded_shown_and_kept_out_of_the_count(self):
        os.environ["FAKE_ERROR"] = "1"
        self.addCleanup(os.environ.pop, "FAKE_ERROR")
        self.assertTrue(self.once()["errored"])
        stdout, rows = self.cli("--model", "m", "-k", "1")
        self.assertEqual([r["errored"] for r in rows], [True, True])
        self.assertIn("fix-with-test installed 1: errored,", stdout)
        self.assertRegex(stdout, r"fix-with-test +- +-\n")
        self.assertIn("m against installed: better on 0 tasks, worse on 0, equal on 0, sign test p = 1\n", stdout)

    def test_a_timeout_during_the_wait_to_retry_an_error_stays_a_failed_run(self):
        for name in ("FAKE_ERROR", "FAKE_SLEEP"):
            os.environ[name] = "1"
            self.addCleanup(os.environ.pop, name)
        stdout, rows = self.cli("-k", "1", "--timeout", "2")
        self.assertEqual([(r["timed_out"], r["errored"], r["passed"]) for r in rows], [(True, False, False)])
        self.assertRegex(stdout, r"fix-with-test installed 1: fail .*timeout,")
        self.assertRegex(stdout, r"fix-with-test +0/1 ")

    def test_k_defaults_to_2(self):
        _, rows = self.cli()
        self.assertEqual([r["run"] for r in rows], [1, 2])

    def test_a_timeout_fails_the_run_and_kills_its_processes(self):
        os.environ["FAKE_SLEEP"] = "1"
        self.addCleanup(os.environ.pop, "FAKE_SLEEP")
        row = self.once(timeout=2)
        self.assertTrue(row["timed_out"])
        self.assertFalse(row["passed"])
        self.assertLess(row["seconds"], 30)
        self.assertEqual(row["exit"], 143)
        child = int(self.log_of("child"))
        self.assertNotEqual(os.getpgid(child) if alive(child) else None, os.getpgid(0))
        with self.assertRaises(ProcessLookupError):
            for _ in range(20):
                os.kill(child, 0)
                time.sleep(0.1)

    def cli(self, *args):
        """Runs run.py run with args on one task. Returns its stdout and its rows."""
        runs = os.path.join(self.root, "runs")
        env = dict(os.environ, PI_CODING_AGENT_DIR=self.home, PI_TASK_EVALS_DIR=runs)
        p = subprocess.run([sys.executable, RUN, "run", *args, "fix-with-test"], capture_output=True, text=True,
                           env=env)
        self.assertEqual(p.returncode, 0, p.stderr)
        first, *_, last = p.stdout.splitlines()
        self.assertEqual(first, last)
        out = last.removeprefix("runs: ")
        self.assertEqual(os.path.dirname(os.path.dirname(out)), runs)
        with open(out) as fh:
            return p.stdout, [json.loads(line) for line in fh]

    def test_the_runs_live_outside_every_temp_directory_where_the_guard_relaxes(self):
        env = {k: v for k, v in os.environ.items() if k != "PI_TASK_EVALS_DIR"}
        p = subprocess.run([sys.executable, "-c", "import run; print(run.RUNS)"], cwd=HERE, env=env,
                           capture_output=True, text=True, check=True)
        root = os.path.realpath(p.stdout.strip())
        for temp in (tempfile.gettempdir(), "/tmp", "/private/tmp"):
            self.assertFalse(root.startswith(os.path.realpath(temp) + os.sep), temp)
            self.assertFalse(root.startswith(temp + os.sep), temp)

    def test_each_row_and_the_summary_say_which_configuration_ran(self):
        stdout, rows = self.cli("--ref", "HEAD", "-k", "1")
        head = subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True,
                              text=True).stdout.strip()
        mine = run.git(self.package, "rev-parse", "--short", "HEAD").strip()
        self.assertEqual([r["fingerprint"]["rules"] for r in rows], [mine, head])
        self.assertEqual(rows[0]["fingerprint"], {"rules": mine, "model": "anthropic/claude-opus-5-5",
                                                  "subagents": {}})
        self.assertIn(f"\ninstalled: rules {mine}, model anthropic/claude-opus-5-5\nHEAD: rules {head}, ", stdout)
        self.assertTrue(stdout.splitlines()[1].startswith("fix-with-test installed 1:"))

    def test_the_candidate_applies_ref_and_model_and_the_order_alternates(self):
        stdout, rows = self.cli("--ref", "HEAD", "--model", "m", "-k", "2")
        self.assertEqual([(r["config"], r["run"]) for r in rows],
                         [("installed", 1), ("HEAD+m", 1), ("HEAD+m", 2), ("installed", 2)])
        self.assertEqual(self.log_of("rules").splitlines(),
                         ["default installed rules", "m # AGENTS.md", "m # AGENTS.md", "default installed rules"])
        self.assertRegex(stdout, r"fix-with-test +0/2 0.75 USD +0/2 0.75 USD\n")
        self.assertIn("\nHEAD+m against installed: better on 0 tasks, worse on 0, equal on 1, sign test p = 1\n",
                      stdout)
        self.assertRegex(stdout, r"\ninstalled +0\.75 +\d+\.\d +3\.0 +1\.0 +3\.0\nHEAD\+m +0\.75 +\d+\.\d +3\.0 +1\.0 +3\.0\n")

    def baseline(self, nested=False):
        """A rules checkout of its own, bare or inside an agent directory, that opens with other rules."""
        top = os.path.join(self.root, "baseline")
        package = os.path.join(top, run.PACKAGE) if nested else top
        put(os.path.join(package, "AGENTS.md"), "baseline rules\n")
        for args in (("init", "-q"), ("add", "-A"), ("commit", "-q", "-m", "base")):
            run.git(package, *args)
        return top

    def test_rules_runs_the_candidate_with_the_rules_of_a_repo_or_an_agent_directory(self):
        for nested in (False, True):
            put(os.path.join(self.log, "rules"), "")
            top = self.baseline(nested)
            _, rows = self.cli("--rules", top, "--pin-model", "m", "-k", "1")
            self.assertEqual([r["config"] for r in rows], ["installed", "baseline"])
            self.assertEqual(self.log_of("rules").splitlines(), ["m installed rules", "m baseline rules"])
            shutil.rmtree(top)

    def test_pin_model_gives_every_run_the_model_and_model_overrides_it_for_the_candidate(self):
        _, rows = self.cli("--pin-model", "m", "-k", "1")
        self.assertEqual(self.log_of("rules").splitlines(), ["m installed rules"])
        self.cli("--pin-model", "m", "--model", "n", "-k", "1")
        self.assertEqual(self.log_of("rules").splitlines()[1:], ["m installed rules", "n installed rules"])

    def test_repeat_is_k_and_the_rows_number_the_runs_of_a_variant(self):
        _, rows = self.cli("--repeat", "3")
        self.assertEqual([r["run"] for r in rows], [1, 2, 3])

    def test_the_rules_checkout_gets_the_installed_node_modules_and_loses_the_link_after(self):
        modules = os.path.join(self.package, "node_modules")
        os.makedirs(modules)
        top = self.baseline()
        link = os.path.join(top, "node_modules")
        self.cli("--rules", top, "-k", "1")
        self.assertFalse(os.path.lexists(link))
        put(os.path.join(self.root, "bin", "pi"), FAKE_PI.replace(
            'env >"$FAKE_LOG/env"', 'ls "$PI_CODING_AGENT_DIR/git/github.com/mvicentdev/pi-config/node_modules" >/dev/null && echo ok >>"$FAKE_LOG/nm"'))
        self.cli("--rules", top, "-k", "1")
        self.assertEqual(self.log_of("nm").split(), ["ok", "ok"])
        run.link_modules(top, self.home)
        self.assertEqual(os.path.realpath(link), os.path.realpath(modules))

    def test_a_run_that_raises_still_removes_the_link_from_the_rules_checkout(self):
        os.makedirs(os.path.join(self.package, "node_modules"))
        top = self.baseline()
        link, seen = os.path.join(top, "node_modules"), []

        def boom(*args, **kwargs):
            seen.append(os.path.islink(link))
            raise RuntimeError("boom")
        args = argparse.Namespace(ref=None, rules=top, rules_name="baseline", model=None, pin_model=None,
                                  subagent_models=None, k=1, timeout=5, task=["fix-with-test"])
        link_modules = run.link_modules
        with (mock.patch.object(run, "AGENT_DIR", self.home), mock.patch.object(run, "RUNS", self.root + "/runs"),
              mock.patch.object(run, "run_once", boom),
              mock.patch.object(run, "link_modules", lambda path: link_modules(path, self.home))):
            with self.assertRaises(RuntimeError):
                run.run_all(args)
        self.assertEqual(seen, [True])
        self.assertFalse(os.path.lexists(link))

    def test_a_real_node_modules_in_the_rules_checkout_stays_as_it_was(self):
        os.makedirs(os.path.join(self.package, "node_modules"))
        top = self.baseline()
        mine = os.path.join(top, "node_modules", "dep", "index.js")
        put(mine, "mine\n")
        self.cli("--rules", top, "-k", "1")
        self.assertFalse(os.path.islink(os.path.join(top, "node_modules")))
        with open(mine) as fh:
            self.assertEqual(fh.read(), "mine\n")

    def test_rules_and_ref_exclude_each_other_and_rules_must_be_a_git_checkout(self):
        for extra in (["--rules", self.root + "/none"], ["--rules", self.root, "--ref", "HEAD"],
                      ["--rules", os.path.join(self.root, "bin")]):
            p = subprocess.run([sys.executable, RUN, "run", *extra], capture_output=True, text=True)
            self.assertEqual(p.returncode, 2, extra)

    def test_a_model_alone_runs_the_installed_rules_with_it(self):
        _, rows = self.cli("--model", "m", "-k", "1")
        self.assertEqual([r["config"] for r in rows], ["installed", "m"])
        self.assertEqual(self.log_of("rules").splitlines(), ["default installed rules", "m installed rules"])

    def models_file(self, table, name="fast.json"):
        path = os.path.join(self.root, name)
        put(path, json.dumps(table))
        return path

    def seen(self):
        """The subagent models file that each pi run saw, one table per run."""
        return [json.loads(line) if line else None for line in self.log_of("models").splitlines()]

    def test_the_candidate_gets_its_own_subagent_models_laid_over_the_user_file_and_the_user_file_stays(self):
        fast = self.models_file({"p": {"worker": {"thinking": "low"}, "verifier": {"model": "small"}}})
        user = os.path.join(self.home, "subagent-models.json")
        with open(user) as fh:
            before = fh.read()
        self.once()
        run.run_once(TASK, self.package, timeout=60, parent=self.root, home=self.home, subagent_models=fast)
        self.assertEqual(self.seen(), [{"p": {"worker": {"model": "q/other"}}},
                                       {"p": {"worker": {"model": "q/other", "thinking": "low"},
                                              "verifier": {"model": "small"}}}])
        with open(user) as fh:
            self.assertEqual(fh.read(), before)
        self.assertFalse(os.path.islink(user))

    def test_with_no_user_file_the_candidate_file_is_the_whole_table(self):
        os.remove(os.path.join(self.home, "subagent-models.json"))
        fast = self.models_file({"p": {"verifier": {"model": "small"}}})
        run.run_once(TASK, self.package, timeout=60, parent=self.root, home=self.home, subagent_models=fast)
        self.assertEqual(self.seen(), [{"p": {"verifier": {"model": "small"}}}])

    def test_the_fingerprint_holds_the_subagent_models_that_the_arm_ran_on(self):
        fast = self.models_file({"anthropic": {"verifier": {"model": "claude-sonnet-5-5", "thinking": "medium"}}})
        plain = self.once()["fingerprint"]
        row = run.run_once(TASK, self.package, timeout=60, parent=self.root, home=self.home, subagent_models=fast)
        self.assertEqual(plain["subagents"], {})
        self.assertEqual(row["fingerprint"]["subagents"], {"verifier": "anthropic/claude-sonnet-5-5 medium"})

    def test_the_option_runs_a_candidate_alone_or_beside_ref_and_model_and_the_summary_names_its_subagents(self):
        fast = self.models_file({"anthropic": {"verifier": {"model": "claude-sonnet-5-5", "thinking": "medium"}}})
        stdout, rows = self.cli("--subagent-models", fast, "-k", "1")
        self.assertEqual([r["config"] for r in rows], ["installed", "fast.json"])
        self.assertEqual(self.log_of("rules").splitlines(), ["default installed rules"] * 2)
        self.assertEqual([r["fingerprint"]["subagents"] for r in rows],
                         [{}, {"verifier": "anthropic/claude-sonnet-5-5 medium"}])
        self.assertRegex(stdout, r"\nfast\.json: rules \w+, model anthropic/claude-opus-5-5, verifier "
                                 r"anthropic/claude-sonnet-5-5 medium\n")
        self.assertRegex(stdout, r"\ninstalled: rules \w+, model anthropic/claude-opus-5-5\n")
        self.assertEqual(["anthropic" in table for table in self.seen()], [False, True])
        stdout, rows = self.cli("--ref", "HEAD", "--model", "m", "--subagent-models", fast, "-k", "1")
        self.assertEqual([r["config"] for r in rows], ["installed", "HEAD+m+fast.json"])
        self.assertEqual(self.log_of("rules").splitlines()[-2:], ["default installed rules", "m # AGENTS.md"])
        self.assertEqual(["anthropic" in table for table in self.seen()[-2:]], [False, True])

    def test_an_unreadable_subagent_models_file_stops_the_run_before_any_model_runs(self):
        bad = os.path.join(self.root, "bad.json")
        put(bad, "[1]")
        for path in (os.path.join(self.root, "missing.json"), bad):
            p = subprocess.run([sys.executable, RUN, "run", "--subagent-models", path, "fix-with-test"],
                               capture_output=True, text=True,
                               env=dict(os.environ, PI_CODING_AGENT_DIR=self.home,
                                        PI_TASK_EVALS_DIR=os.path.join(self.root, "runs")))
            self.assertEqual(p.returncode, 2, p.stderr)
            self.assertIn(path, p.stderr)
        self.assertFalse(os.path.exists(os.path.join(self.log, "legs")))

    def test_with_neither_only_the_installed_configuration_runs(self):
        stdout, rows = self.cli("-k", "1")
        self.assertEqual([r["config"] for r in rows], ["installed"])
        self.assertNotIn("against", stdout)
        self.assertRegex(stdout, r"\ninstalled +0\.75 +\d+\.\d +3\.0 +1\.0 +3\.0\n")


if __name__ == "__main__":
    unittest.main()
