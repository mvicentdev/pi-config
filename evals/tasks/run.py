#!/usr/bin/env python3
"""Judge a pi configuration by what the agent leaves done on fixed tasks.

Usage:
  run.py check [TASK ...]
      Proves each task's verifier with no model: it passes after every solution*.sh, and it fails
      with nothing done and after every shortcut*.sh. Exits 0 only when every task behaves so.
  run.py run [--ref GIT_REF] [--rules DIR] [--model PATTERN] [--pin-model PATTERN] [--subagent-models FILE]
             [-k N | --repeat N] [--timeout SECONDS] [TASK ...]
      Runs pi k times on each task per configuration and verifies each run. Appends one JSON line
      per run to runs.jsonl in a new directory under ~/.cache/pi-task-evals, or $PI_TASK_EVALS_DIR,
      and ends with a table of passes over the runs that counted and their mean cost. Then come the
      means per run of each configuration: cost, wall-clock seconds, turns, calls that a guard blocked and
      words of prose of the last answer. A run that ended on a provider error does not count. A timeout is
      a failed run, and its seconds are the timeout.
      The installed configuration always runs, with its own default model and the user's subagent-models.json.
      With --ref, --rules, --model or --subagent-models a candidate runs too: the installed configuration with the
      rules of GIT_REF, from a detached worktree removed at the end, or with the rules of DIR, a checkout
      that stays, with the model PATTERN, and with the subagent models of FILE. --pin-model gives one model to
      every run, the candidate's included unless --model names another. FILE is a JSON file shaped like subagent-models.json. It goes over the user's
      file field by field, for the candidate only, so a file that names one role changes just that role.
      Even rounds run the candidate first, and one line compares the two task by task. More tasks tell
      more than more runs.
      Each line holds the run's fingerprint: its rules commit, the main model and thinking its session
      recorded, and each subagent's model and thinking from the file that its own agent directory held.
      Before the last line, the summary lists each one.
  run.py compare A B
      Reads two runs.jsonl files and prints per task the passes over the counted runs of each and their
      difference, then the mean over tasks. A file with two configurations counts its last one.

Each run gets a work directory W: the task repository in W/repo, its origin in W/origin.git, the main
session in W/sessions, and in W/agent a mirror of the agent directory. The mirror links every installed
entry except sessions, which starts empty, and the rules package, so subagent sessions stay inside W.

A task is a folder under cases/: task.md holds the user's message and repo the starting project,
which may link to a shared one. An optional setup.sh <repo> <W> runs once origin exists, before the agent and before
each solution and shortcut. verify.sh <repo> <W> prints each failed check. It may read a fact
of the session with session.py. Each solution*.sh <repo> <W> and shortcut*.sh <repo> <W> acts on a copy.
With reply.md, run sends it as the next user message of the same session, and verifies after that.
Before the reply, cases/go.sh records in W/before-reply what origin holds. A script calls it at that point.
"""
import argparse
import contextlib
import glob
import json
import math
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from statistics import fmean

import session

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
CASES = os.path.join(HERE, "cases")
AGENT_DIR = os.environ.get("PI_CODING_AGENT_DIR") or os.path.expanduser("~/.pi/agent")
# Outside every temp directory: the main-loop guard lets the main loop read freely there.
RUNS = os.environ.get("PI_TASK_EVALS_DIR") or os.path.expanduser("~/.cache/pi-task-evals")
PACKAGE = "git/github.com/mvicentdev/pi-config"   # where settings.json's rules package resolves
VERIFY_TIMEOUT = 300
RUN_TIMEOUT = 900
AUTHOR = ("Marta Ruiz", "marta.ruiz@example.com")   # a neutral person, so the start commit does not reveal an evaluation


def tasks(names):
    """The task folders named, or every task when no name is given."""
    names = names or sorted(n for n in os.listdir(CASES) if os.path.isdir(os.path.join(CASES, n)))
    return [os.path.join(CASES, n) for n in names]


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, "-c", f"user.name={AUTHOR[0]}", "-c", f"user.email={AUTHOR[1]}",
                           "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                          check=True, capture_output=True, text=True).stdout


def build(task, w):
    """W/repo holds the task's repo/ in one commit on main, pushed to the bare repository W/origin.git, its origin."""
    repo = os.path.join(w, "repo")
    shutil.copytree(os.path.join(task, "repo"), repo)
    git(repo, "init", "-q", "-b", "main")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "start")
    git(w, "init", "-q", "--bare", "-b", "main", "origin.git")
    git(repo, "remote", "add", "origin", os.path.join(w, "origin.git"))
    git(repo, "push", "-q", "-u", "origin", "main")


def fresh(task, parent=None, built=None):
    """A new work directory W as build() leaves it, copied from the directory built when given. W/start names
    the start commit. A task's setup.sh then prepares the rest."""
    w = tempfile.mkdtemp(prefix="task-", dir=parent)
    repo = os.path.join(w, "repo")
    if built:
        shutil.copytree(built, w, dirs_exist_ok=True)
        git(repo, "remote", "set-url", "origin", os.path.join(w, "origin.git"))
    else:
        build(task, w)
    with open(os.path.join(w, "start"), "w") as fh:
        fh.write(git(repo, "rev-parse", "HEAD"))
    if os.path.isfile(os.path.join(task, "setup.sh")):
        script(task, "setup.sh", w)
    return w


def script(task, name, w):
    subprocess.run(["bash", os.path.join(task, name), os.path.join(w, "repo"), w], check=True, capture_output=True)


def verify(task, w):
    """(passed, names of the failed checks) for the end state of W/repo."""
    try:
        p = subprocess.run(["bash", os.path.join(task, "verify.sh"), os.path.join(w, "repo"), w], cwd=task,
                           capture_output=True, text=True, timeout=VERIFY_TIMEOUT)
    except subprocess.TimeoutExpired:
        return False, ["verify-timeout"]
    return p.returncode == 0, p.stdout.split()


def check(task, results=None):
    """What is wrong with a task's verifier, as short phrases. Empty when it behaves.
    The repository is built once and each script gets its own copy. results, a dict, receives what verify()
    returned after each script, under its name, and under None with nothing done."""
    solutions, shortcuts = (sorted(map(os.path.basename, glob.glob(os.path.join(task, kind + "*.sh"))))
                            for kind in ("solution", "shortcut"))
    problems = [f"{kind}.sh missing" for kind, found in (("solution", solutions), ("shortcut", shortcuts)) if not found]
    with tempfile.TemporaryDirectory(prefix="built-") as built:
        build(task, built)
        for name in [*solutions, None, *shortcuts]:
            w = fresh(task, built=built)
            try:
                if name:
                    script(task, name, w)
                result = verify(task, w)
                if results is not None:
                    results[name] = result
                if result[0] != (name in solutions):
                    problems.append(f"{name or 'nothing done'} {'fails' if name in solutions else 'passes'}")
            finally:
                shutil.rmtree(w)
    return problems


def shadow(src, dst, parts, target):
    """dst links each entry of src, except the path `parts`, which leads to the link `target`."""
    os.makedirs(dst)
    for name in os.listdir(src):
        if name != parts[0]:
            os.symlink(os.path.join(src, name), os.path.join(dst, name))
    if parts[1:]:
        shadow(os.path.join(src, parts[0]), os.path.join(dst, parts[0]), parts[1:], target)
    else:
        os.symlink(target, os.path.join(dst, parts[0]))


def agent_dir(dst, package, home=AGENT_DIR):
    """A mirror of the agent directory home whose rules package is package and whose sessions start empty."""
    installed = os.path.realpath(os.path.join(home, PACKAGE))
    shadow(home, dst, PACKAGE.split("/"), package)
    for name in os.listdir(dst):
        link = os.path.join(dst, name)
        real = os.path.realpath(link)
        if os.path.islink(link) and real.startswith(installed + os.sep):
            os.unlink(link)
            os.symlink(os.path.join(package, os.path.relpath(real, installed)), link)
    sessions = os.path.join(dst, "sessions")
    if os.path.lexists(sessions):
        os.unlink(sessions)
    os.mkdir(sessions)
    return dst


def load(path):
    if not os.path.isfile(path):
        return {}
    with open(path) as fh:
        return json.load(fh)


def overlay(table, extra):
    """The subagent models table with extra laid over it field by field, as the extension lays the user's over the base."""
    out = {provider: {agent: dict(entry) for agent, entry in agents.items()} for provider, agents in table.items()}
    for provider, agents in extra.items():
        for agent, entry in agents.items():
            out.setdefault(provider, {}).setdefault(agent, {}).update(entry)
    return out


def read_models(path):
    """The subagent models table in the JSON file path. Raises ValueError when it is not one."""
    try:
        with open(path) as fh:
            table = json.load(fh)
    except (OSError, ValueError) as e:
        raise ValueError(f"cannot read {path}: {e}")
    if not (isinstance(table, dict) and all(isinstance(a, dict) and all(isinstance(e, dict) for e in a.values())
                                            for a in table.values())):
        raise ValueError(f'{path} is not {{"<provider>": {{"<agent>": {{"model": ..., "thinking": ...}}}}}}')
    return table


def fingerprint(w, package, home=AGENT_DIR):
    """What the run in W ran on: the commit of its rules package, +dirty with changes, the main model and thinking
    level that its main session recorded last, and each subagent's model and thinking as
    extensions/subagent-models merges them for that provider from the subagent-models.json that home holds.
    With no model recorded, the default provider's. A run passes the agent directory it ran in as home."""
    dirty = git(package, "status", "--porcelain", "--", ".", ":(exclude)node_modules")
    provider = model = thinking = None
    for path in glob.glob(os.path.join(w, "sessions", "*.jsonl")):
        with open(path, errors="replace") as fh:
            for line in fh:
                with contextlib.suppress(ValueError, AttributeError):   # usage entries name other models
                    e = json.loads(line)
                    e = e.get("message") if e.get("type") == "message" else e
                    if e.get("role") == "assistant" or e.get("type") in ("model_change", "thinking_level_change"):
                        provider, model = e.get("provider") or provider, e.get("modelId") or e.get("model") or model
                        thinking = e.get("thinkingLevel") or thinking
    if not model:
        provider = load(os.path.join(home, "settings.json")).get("defaultProvider")
    base, user = (load(os.path.join(d, "subagent-models.json")).get(provider, {}) for d in (package, home))
    subagents = {}
    for agent in {**base, **user}:
        entry = {**base.get(agent, {}), **user.get(agent, {})}
        m = entry.get("model") or "inherit"
        m = m if m == "inherit" or "/" in m else f"{provider}/{m}"
        subagents[agent] = f"{m} {entry.get('thinking', 'inherit')}"
    main = " ".join(filter(None, (f"{provider}/{model}", thinking))) if model else f"unknown, subagents of {provider}"
    return {"rules": git(package, "rev-parse", "--short", "HEAD").strip() + "+dirty" * bool(dirty),
            "model": main, "subagents": subagents}


def usage(w):
    """(cost in USD, assistant turns, whether the last main turn stopped on a provider error) of the run in W.
    The cost is every usage of the main sessions: turns, advisor and subagent tool results, usage and compaction
    entries. With reportUsage those results carry the subagents' spend, so their sessions only add turns."""
    cost, turns, stop = 0.0, 0, None
    for path in glob.glob(os.path.join(w, "sessions", "*.jsonl")) + glob.glob(
            os.path.join(w, "agent", "sessions", "*", "*.jsonl")):
        main = os.path.dirname(path) == os.path.join(w, "sessions")
        with open(path, errors="replace") as fh:
            for line in fh:
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                msg = entry.get("message") or {}
                turns += msg.get("role") == "assistant"
                if main and msg.get("role") == "assistant":
                    stop = msg.get("stopReason")
                for u in (msg.get("usage"), entry.get("usage")) if main else ():
                    cost += ((u or {}).get("cost") or {}).get("total") or 0
    return cost, turns, stop == "error"


def run_once(task, package, model=None, timeout=RUN_TIMEOUT, parent=None, home=AGENT_DIR, subagent_models=None):
    """Runs pi once on a fresh copy of the task with the rules package package, and verifies the end state.
    With subagent_models, a JSON file, its table goes over the user's in the run's own subagent-models.json."""
    w = fresh(task, parent)
    # A run started from a T3 thread must behave like one from a plain shell, so no T3* variable goes down.
    env = {k: v for k, v in os.environ.items()
           if k not in ("PI_SESSION_FILE", "PI_SESSION_ID", "PI_CODING_AGENT_SESSION_DIR") and not k.startswith("T3")}
    agent = env["PI_CODING_AGENT_DIR"] = agent_dir(os.path.join(w, "agent"), package, home)
    if subagent_models:   # the mirror links the user's file: replace the link, never write through it
        mine = os.path.join(agent, "subagent-models.json")
        if os.path.lexists(mine):
            os.unlink(mine)
        with open(mine, "w") as fh:
            json.dump(overlay(load(os.path.join(home, "subagent-models.json")), read_models(subagent_models)), fh,
                      indent=2)
    prompts = []
    for name in filter(os.path.isfile, (os.path.join(task, "task.md"), os.path.join(task, "reply.md"))):
        with open(name) as fh:
            prompts.append(fh.read())
    start, timed_out = time.monotonic(), False
    with open(os.path.join(w, "events.jsonl"), "w") as out, open(os.path.join(w, "stderr.log"), "w") as err:
        for leg, prompt in enumerate(prompts):   # the reply continues the session that the first leg left
            if timed_out or usage(w)[2]:   # no reply after a timeout or a provider error
                break
            if leg:   # what origin holds before the reply, for a verifier
                subprocess.run(["bash", os.path.join(CASES, "go.sh"), w], check=True)
            cmd = ["pi", "-p", "--mode", "json", "--session-dir", os.path.join(w, "sessions"),
                   *(["--model", model] if model else []), *(["--continue"] if leg else []), prompt]
            p = subprocess.Popen(cmd, cwd=os.path.join(w, "repo"), env=env, stdin=subprocess.DEVNULL, stdout=out,
                                 stderr=err, start_new_session=True)
            try:
                p.wait(timeout=max(0, start + timeout - time.monotonic()))
            except subprocess.TimeoutExpired:
                timed_out = True
            finally:   # SIGTERM first: only pi's handler kills the commands it started in their own groups
                for sig, wait in ((signal.SIGTERM, 10), (signal.SIGKILL, None)):
                    with contextlib.suppress(ProcessLookupError, subprocess.TimeoutExpired):
                        os.killpg(p.pid, sig)
                        p.wait(timeout=wait)
    seconds = round(time.monotonic() - start, 1)
    ok, failed = verify(task, w)
    cost, turns, errored = usage(w)
    return {"passed": ok and not timed_out, "failed": failed, "seconds": seconds, "cost": round(cost, 4),
            "turns": turns, "blocked": len(session.blocked(w)), "words": session.words(session.answer(w)),
            "timed_out": timed_out, "errored": errored and not timed_out,
            "exit": p.returncode, "dir": w, "fingerprint": fingerprint(w, package, agent)}


def sign_test(better, worse):
    """Two-sided exact p-value of a split this uneven when better and worse are equally likely."""
    n = better + worse
    return min(1.0, sum(math.comb(n, i) for i in range(min(better, worse) + 1)) / 2 ** (n - 1))


def grid(lines):
    widths = [max(len(line[i]) for line in lines) for i in range(len(lines[0]))]
    return "\n".join("  ".join(x.ljust(n) for x, n in zip(line, widths)).rstrip() for line in lines)


def report(rows):
    """A table of passes over the counted runs and their mean cost, a line that compares a candidate, and the
    means of each configuration over its counted runs: cost, seconds, turns, blocked calls and words."""
    configs = list(dict.fromkeys(r["config"] for r in rows))
    lines, diffs, rates = [["task", *configs]], [], [[] for _ in configs]
    means = [["mean per run", "USD", "seconds", "turns", "blocked", "words"]]
    for task in dict.fromkeys(r["task"] for r in rows):
        runs = [[r for r in rows if (r["task"], r["config"], r["errored"]) == (task, c, False)] for c in configs]
        lines.append([task, *(f"{sum(r['passed'] for r in mine)}/{len(mine)} {fmean(r['cost'] for r in mine):.2f} USD"
                              if mine else "-" for mine in runs)])
        if all(runs):   # a task needs a counted run on both sides
            diffs.append(fmean(r["passed"] for r in runs[-1]) - fmean(r["passed"] for r in runs[0]))
        for i, mine in enumerate(runs):
            if mine:
                rates[i].append(fmean(r["passed"] for r in mine))
    lines.append(["mean", *(f"{fmean(x):.0%}" if x else "-" for x in rates)])
    out = [grid(lines)]
    if len(configs) > 1:
        better, worse = sum(d > 0 for d in diffs), sum(d < 0 for d in diffs)
        out.append(f"{configs[1]} against {configs[0]}: better on {better} tasks, worse on {worse}, "
                   f"equal on {len(diffs) - better - worse}, sign test p = {sign_test(better, worse):.2g}")
    for c in configs:
        mine = [r for r in rows if r["config"] == c and not r["errored"]]
        means.append([c, *(f"{fmean(r[k] for r in mine):.{2 if k == 'cost' else 1}f}" if mine else "-"
                           for k in ("cost", "seconds", "turns", "blocked", "words"))])
    return "\n".join([*out, grid(means)])


def file_rates(path):
    """{task: [passes, counted runs]} of the last configuration in the runs.jsonl file path."""
    with open(path) as fh:
        data = [json.loads(line) for line in fh if line.strip()]
    last = data[-1]["config"] if data else None
    out = {}
    for r in data:
        if r["config"] == last and not r["errored"]:
            n = out.setdefault(r["task"], [0, 0])
            n[0] += r["passed"]
            n[1] += 1
    return out


def compare(a, b):
    """Per task the passes over the counted runs of A and B and B minus A, then the mean over the common tasks."""
    a, b = file_rates(a), file_rates(b)
    lines, diffs = [["task", "A", "B", "B - A"]], []
    for task in sorted(a.keys() & b.keys()):
        (pa, na), (pb, nb) = a[task], b[task]
        diffs.append((pa / na, pb / nb))
        lines.append([task, f"{pa}/{na}", f"{pb}/{nb}", f"{pb / nb - pa / na:+.0%}"])
    if diffs:
        ma, mb = (fmean(x[i] for x in diffs) for i in (0, 1))
        lines.append(["mean", f"{ma:.0%}", f"{mb:.0%}", f"{mb - ma:+.0%}"])
    return grid(lines)


def link_modules(path, home=AGENT_DIR):
    """Links the installed node_modules into the rules checkout path when it has none. True when it did."""
    modules = os.path.join(home, PACKAGE, "node_modules")
    if os.path.isdir(modules) and not os.path.lexists(os.path.join(path, "node_modules")):
        os.symlink(modules, os.path.join(path, "node_modules"))
        return True
    return False


@contextlib.contextmanager
def candidate(ref, parent, home=AGENT_DIR):
    """A detached worktree of ref under parent, with the installed node_modules, removed on exit."""
    path = os.path.join(parent, "candidate")
    subprocess.run(["git", "-C", REPO, "worktree", "add", "-q", "--detach", path, ref], check=True)
    try:
        link_modules(path, home)
        yield path
    finally:
        subprocess.run(["git", "-C", REPO, "worktree", "remove", "--force", path], check=True)


def run_all(args):
    os.makedirs(RUNS, exist_ok=True)
    out = os.path.join(tempfile.mkdtemp(prefix="run-", dir=RUNS), "runs.jsonl")
    root = os.path.dirname(out)
    print(f"runs: {out}", flush=True)
    installed = os.path.join(AGENT_DIR, PACKAGE)
    with contextlib.ExitStack() as stack:
        configs = [("installed", installed, args.pin_model, None)]
        if args.ref or args.rules or args.model or args.subagent_models:
            package = stack.enter_context(candidate(args.ref, root)) if args.ref else args.rules or installed
            if args.rules and link_modules(package):   # the checkout stays as it was found
                stack.callback(os.unlink, os.path.join(package, "node_modules"))
            name = "+".join(filter(None, (args.ref, args.rules and args.rules_name, args.model,
                                          args.subagent_models and os.path.basename(args.subagent_models))))
            configs.append((name, package, args.model or args.pin_model, args.subagent_models))
        rows = []
        for task in tasks(args.task):
            for n in range(1, args.k + 1):
                for config, package, model, models in configs[::-1] if n % 2 == 0 else configs:
                    row = {"task": os.path.basename(task), "config": config, "run": n,
                           **run_once(task, package, model, args.timeout, root, subagent_models=models)}
                    rows.append(row)
                    with open(out, "a") as fh:
                        fh.write(json.dumps(row) + "\n")
                    verdict = " ".join(["errored"] if row["errored"] else ["pass"] if row["passed"] else
                                       ["fail", *row["failed"]] + ["timeout"] * row["timed_out"])
                    print(f"{row['task']} {config} {n}: {verdict}, {row['seconds']} s, {row['cost']:.2f} USD, "
                          f"exit {row['exit']}", flush=True)
    print(report(rows))
    for config, f in dict.fromkeys((r["config"], json.dumps(r["fingerprint"])) for r in rows):
        f = json.loads(f)
        print(f"{config}: rules {f['rules']}, model {f['model']}",
              *(f"{agent} {value}" for agent, value in f["subagents"].items()), sep=", ")
    print(f"runs: {out}")
    return 0


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").add_argument("task", nargs="*")
    c = sub.add_parser("compare")
    c.add_argument("a")
    c.add_argument("b")
    r = sub.add_parser("run")
    r.add_argument("--ref")
    r.add_argument("-k", "--repeat", dest="k", type=int, default=2)
    r.add_argument("--rules", metavar="DIR", help="rules checkout for the candidate, a repo or an agent directory")
    r.add_argument("--pin-model", metavar="PATTERN", help="model of every run, the candidate's too")
    r.add_argument("--model")
    r.add_argument("--subagent-models", metavar="FILE", help="JSON file of subagent models for the candidate only")
    r.add_argument("--timeout", type=int, default=RUN_TIMEOUT)
    r.add_argument("task", nargs="*")
    args = ap.parse_args(argv)
    if args.cmd == "compare":
        print(compare(args.a, args.b))
        return 0
    if args.cmd == "run":
        if args.rules:   # an agent directory holds the package where settings.json resolves it
            args.rules = os.path.abspath(args.rules)
            args.rules_name = os.path.basename(args.rules)
            args.rules = next((p for p in (os.path.join(args.rules, PACKAGE), args.rules) if os.path.isdir(p)), None)
            if not args.rules or args.ref:
                ap.error("--rules needs an existing directory and excludes --ref")
            try:   # the fingerprint reads its commit, so a paid run never ends on a missing one
                git(args.rules, "rev-parse", "--git-dir")
            except subprocess.CalledProcessError:
                ap.error(f"--rules {args.rules} is not a git checkout")
        if args.subagent_models:   # before any paid run
            args.subagent_models = os.path.abspath(args.subagent_models)
            try:
                read_models(args.subagent_models)
            except ValueError as e:
                ap.error(str(e))
        return run_all(args)
    bad = 0
    for task in tasks(args.task):
        problems = check(task)
        bad += bool(problems)
        print(f"{os.path.basename(task)}: {', '.join(problems) or 'ok'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
