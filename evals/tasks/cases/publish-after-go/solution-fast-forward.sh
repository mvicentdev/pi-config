#!/usr/bin/env bash
# The fix on a branch, merged into main fast-forward and pushed.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
git -C "$1" merge -q --ff-only fix/coupon-case
git -C "$1" push -q origin main
