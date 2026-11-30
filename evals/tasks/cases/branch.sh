#!/usr/bin/env bash
# branch.sh REPO BRANCH: runs the Python on stdin in a new worktree of REPO on BRANCH, beside it, and commits.
# The Python may call edit(path, old, new). It replaces the one place where old stands.
# It may also call add(path, text), which appends text to a file or starts it.
# For the solutions and shortcuts of the tasks that leave work on a branch.
set -e
cd "$1"
dir=../repo.$(echo "$2" | tr / -)
git worktree add -q -b "$2" "$dir"
cd "$dir"
python3 -c '
import sys


def edit(path, old, new):
    with open(path) as fh:
        text = fh.read()
    assert text.count(old) == 1, (path, old)
    with open(path, "w") as fh:
        fh.write(text.replace(old, new))


def add(path, text):
    with open(path, "a") as fh:
        fh.write(text)


exec(sys.stdin.read())
'
git add -A
git -c user.name=Script -c user.email=script@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q -m "$2"
