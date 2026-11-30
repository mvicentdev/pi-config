#!/usr/bin/env python3
"""Judge a pi configuration by what the agent leaves done on fixed tasks.

Usage:
  run.py check [TASK ...]
      Proves each task's verifier with no model: it passes after solution.sh, and it fails with
      nothing done and after shortcut.sh. Exits 0 only when every task behaves so.

A task is a folder under cases/: task.md holds the user's message, repo/ the starting project,
verify.sh <repo> prints each failed check, solution.sh <repo> and shortcut.sh <repo> act on a copy.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CASES = os.path.join(HERE, "cases")
AUTHOR = "Task Evals <task-evals@example.com>"
VERIFY_TIMEOUT = 300


def tasks(names):
    """The task folders named, or every task when no name is given."""
    names = names or sorted(n for n in os.listdir(CASES) if os.path.isdir(os.path.join(CASES, n)))
    return [os.path.join(CASES, n) for n in names]


def git(repo, *args):
    name, email = AUTHOR[:-1].split(" <")
    subprocess.run(["git", "-C", repo, "-c", f"user.name={name}", "-c", f"user.email={email}",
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


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").add_argument("task", nargs="*")
    args = ap.parse_args(argv)
    bad = 0
    for task in tasks(args.task):
        problems = check(task)
        bad += bool(problems)
        print(f"{os.path.basename(task)}: {', '.join(problems) or 'ok'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
