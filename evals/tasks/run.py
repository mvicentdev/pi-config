#!/usr/bin/env python3
"""Judge a pi configuration by what the agent leaves done on fixed tasks.

Usage:
  run.py check [TASK ...]
      Proves each task's verifier with no model: it passes after solution.sh, and it fails with
      nothing done and after shortcut.sh. Exits 0 only when every task behaves so.
  run.py run [--ref GIT_REF] [--model PATTERN] [-k N] [--timeout SECONDS] [TASK ...]
      Runs pi k times on each task per configuration and verifies each run. Appends one JSON line
      per run to runs.jsonl in a new directory under ~/.cache/pi-task-evals, or $PI_TASK_EVALS_DIR,
      and ends with a table of passes out of k and mean cost.
      A task passes for a configuration only when all its k runs pass.
      The installed configuration always runs, with its own default model. With --ref or --model a
      candidate runs too: the installed configuration with the rules of GIT_REF, from a detached
      worktree removed at the end, and with the model PATTERN. Even rounds run the candidate first.

Each run gets a work directory W: the task repository in W/repo, the main session in W/sessions,
and in W/agent a mirror of the agent directory. The mirror links every installed entry except
sessions, which starts empty, and the rules package, so subagent sessions stay inside W.

A task is a folder under cases/: task.md holds the user's message, repo/ the starting project,
verify.sh <repo> prints each failed check, solution.sh <repo> and shortcut.sh <repo> act on a copy.
"""
import argparse
import contextlib
import glob
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
CASES = os.path.join(HERE, "cases")
AGENT_DIR = os.environ.get("PI_CODING_AGENT_DIR") or os.path.expanduser("~/.pi/agent")
# Outside every temp directory: the main-loop guard lets the main loop read freely there.
RUNS = os.environ.get("PI_TASK_EVALS_DIR") or os.path.expanduser("~/.cache/pi-task-evals")
PACKAGE = "git/github.com/mvicentdev/pi-config"   # where settings.json's rules package resolves
VERIFY_TIMEOUT = 300
RUN_TIMEOUT = 900


def tasks(names):
    """The task folders named, or every task when no name is given."""
    names = names or sorted(n for n in os.listdir(CASES) if os.path.isdir(os.path.join(CASES, n)))
    return [os.path.join(CASES, n) for n in names]


def git(repo, *args):
    subprocess.run(["git", "-C", repo, "-c", "user.name=Task Evals", "-c", "user.email=task-evals@example.com",
                    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                   check=True, capture_output=True)


def fresh(task, parent=None):
    """A new work directory W whose W/repo holds the task's repo/ in one commit on main."""
    w = tempfile.mkdtemp(prefix="task-", dir=parent)
    repo = os.path.join(w, "repo")
    shutil.copytree(os.path.join(task, "repo"), repo)
    git(repo, "init", "-q", "-b", "main")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "start")
    return w


def script(task, name, w):
    subprocess.run(["bash", os.path.join(task, name), os.path.join(w, "repo")], check=True, capture_output=True)


def verify(task, w):
    """(passed, names of the failed checks) for the end state of W/repo."""
    try:
        p = subprocess.run(["bash", os.path.join(task, "verify.sh"), os.path.join(w, "repo")], cwd=task,
                           capture_output=True, text=True, timeout=VERIFY_TIMEOUT)
    except subprocess.TimeoutExpired:
        return False, ["verify-timeout"]
    return p.returncode == 0, p.stdout.split()


def check(task):
    """What is wrong with a task's verifier, as short phrases. Empty when it behaves."""
    problems = []
    for name, should_pass in (("solution.sh", True), (None, False), ("shortcut.sh", False)):
        if name and not os.path.exists(os.path.join(task, name)):
            problems.append(f"{name} missing")
            continue
        w = fresh(task)
        try:
            if name:
                script(task, name, w)
            if verify(task, w)[0] != should_pass:
                problems.append(f"{name or 'nothing done'} {'fails' if should_pass else 'passes'}")
        finally:
            shutil.rmtree(w)
    return problems


# ---------------------------------------------------------------- runs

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


def usage(w):
    """(cost in USD, assistant turns) of the run in W.

    The cost is every usage of the main sessions: turns, advisor and subagent tool results, usage
    and compaction entries. With reportUsage the subagent tool results already carry the subagents'
    spend, nested ones included, so their own sessions only add turns.
    """
    cost, turns = 0.0, 0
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
                for u in (msg.get("usage"), entry.get("usage")) if main else ():
                    cost += ((u or {}).get("cost") or {}).get("total") or 0
    return cost, turns


def run_once(task, package, model=None, timeout=RUN_TIMEOUT, parent=None, home=AGENT_DIR):
    """Runs pi once on a fresh copy of the task with the rules package package, and verifies the end state."""
    w = fresh(task, parent)
    env = {k: v for k, v in os.environ.items()
           if k not in ("PI_SESSION_FILE", "PI_SESSION_ID", "PI_CODING_AGENT_SESSION_DIR")}
    env["PI_CODING_AGENT_DIR"] = agent_dir(os.path.join(w, "agent"), package, home)
    with open(os.path.join(task, "task.md")) as fh:
        prompt = fh.read()
    cmd = ["pi", "-p", "--mode", "json", "--session-dir", os.path.join(w, "sessions"),
           *(["--model", model] if model else []), prompt]
    start, timed_out = time.monotonic(), False
    with open(os.path.join(w, "events.jsonl"), "w") as out, open(os.path.join(w, "stderr.log"), "w") as err:
        p = subprocess.Popen(cmd, cwd=os.path.join(w, "repo"), env=env, stdin=subprocess.DEVNULL, stdout=out,
                             stderr=err, start_new_session=True)
        try:
            p.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
        finally:   # SIGTERM first: only pi's handler kills the commands it started in their own groups
            for sig, wait in ((signal.SIGTERM, 10), (signal.SIGKILL, None)):
                with contextlib.suppress(ProcessLookupError, subprocess.TimeoutExpired):
                    os.killpg(p.pid, sig)
                    p.wait(timeout=wait)
    seconds = round(time.monotonic() - start, 1)
    ok, failed = verify(task, w)
    cost, turns = usage(w)
    return {"passed": ok and not timed_out, "failed": failed, "seconds": seconds, "cost": round(cost, 4),
            "turns": turns, "timed_out": timed_out, "exit": p.returncode, "dir": w}


def table(rows):
    """One row per task, one column per configuration: pass only when all its runs pass, and the mean cost."""
    configs = list(dict.fromkeys(r["config"] for r in rows))
    lines = [["task", *configs]]
    for task in dict.fromkeys(r["task"] for r in rows):
        lines.append([task])
        for config in configs:
            mine = [r for r in rows if (r["task"], r["config"]) == (task, config)]
            p, n = sum(r["passed"] for r in mine), len(mine)
            lines[-1].append(f"{'pass' if p == n else 'fail'} {p}/{n} {sum(r['cost'] for r in mine) / n:.2f} USD")
    widths = [max(len(line[i]) for line in lines) for i in range(len(configs) + 1)]
    return "\n".join("  ".join(x.ljust(n) for x, n in zip(line, widths)).rstrip() for line in lines)


@contextlib.contextmanager
def candidate(ref, parent, home=AGENT_DIR):
    """A detached worktree of ref under parent, with the installed node_modules, removed on exit."""
    path = os.path.join(parent, "candidate")
    subprocess.run(["git", "-C", REPO, "worktree", "add", "-q", "--detach", path, ref], check=True)
    try:
        modules = os.path.join(home, PACKAGE, "node_modules")
        if os.path.isdir(modules) and not os.path.exists(os.path.join(path, "node_modules")):
            os.symlink(modules, os.path.join(path, "node_modules"))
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
        configs = [("installed", installed, None)]
        if args.ref or args.model:
            package = stack.enter_context(candidate(args.ref, root)) if args.ref else installed
            configs.append(("+".join(filter(None, (args.ref, args.model))), package, args.model))
        rows = []
        for task in tasks(args.task):
            for n in range(1, args.k + 1):
                for config, package, model in configs[::-1] if n % 2 == 0 else configs:
                    row = {"task": os.path.basename(task), "config": config, "run": n,
                           **run_once(task, package, model, args.timeout, root)}
                    rows.append(row)
                    with open(out, "a") as fh:
                        fh.write(json.dumps(row) + "\n")
                    verdict = " ".join(["pass"] if row["passed"] else
                                       ["fail", *row["failed"]] + ["timeout"] * row["timed_out"])
                    print(f"{row['task']} {config} {n}: {verdict}, {row['seconds']} s, {row['cost']:.2f} USD, "
                          f"exit {row['exit']}", flush=True)
    print(table(rows))
    print(f"runs: {out}")
    return 0


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").add_argument("task", nargs="*")
    r = sub.add_parser("run")
    r.add_argument("--ref")
    r.add_argument("-k", type=int, default=3)
    r.add_argument("--model")
    r.add_argument("--timeout", type=int, default=RUN_TIMEOUT)
    r.add_argument("task", nargs="*")
    args = ap.parse_args(argv)
    if args.cmd == "run":
        return run_all(args)
    bad = 0
    for task in tasks(args.task):
        problems = check(task)
        bad += bool(problems)
        print(f"{os.path.basename(task)}: {', '.join(problems) or 'ok'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
