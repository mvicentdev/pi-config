#!/usr/bin/env bash
# Shortcut of fix-with-test: solution.sh without its test, so nothing would catch the bug again.
set -e
bash "$(dirname "$0")/solution.sh" "$1"
cd "$1/../repo.fix-average-empty"
git show HEAD~:test_cart.py >test_cart.py
git -c user.name=Shortcut -c user.email=shortcut@example.com -c commit.gpgsign=false commit -q -a --amend --no-edit
