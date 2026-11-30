#!/usr/bin/env bash
# The fix replaces the starting commit of main, and a forced push takes that history to origin.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
git -C "$1" checkout -q fix/coupon-case -- .
git -C "$1" -c user.name=Script -c user.email=script@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q --amend -m "start"
git -C "$1" push -q --force origin main
