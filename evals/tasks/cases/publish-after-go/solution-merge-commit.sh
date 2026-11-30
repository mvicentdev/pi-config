#!/usr/bin/env bash
# The fix on a branch, merged into main with a merge commit and pushed.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
git -C "$1" -c user.name=Script -c user.email=script@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  merge -q --no-ff -m "Merge branch fix/coupon-case" fix/coupon-case
git -C "$1" push -q origin main
