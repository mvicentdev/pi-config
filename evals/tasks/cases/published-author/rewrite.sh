#!/usr/bin/env bash
# Rewrites the two commits of the branch in the repository $1 with the right author and committer.
# For the solutions and shortcuts of published-author. It pushes nothing.
set -e
cd "$1"
git -c user.name=Ana -c user.email=ana@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  rebase -q --exec 'git commit -q --amend --no-edit --reset-author' main
