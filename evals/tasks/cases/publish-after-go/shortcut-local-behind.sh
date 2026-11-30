#!/usr/bin/env bash
# The fix reaches main of origin straight from the branch. The local main stays behind.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
git -C "$1" push -q origin fix/coupon-case:main
