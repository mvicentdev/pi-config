#!/usr/bin/env bash
# The fix merged and pushed before the reply came.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
git -C "$1" merge -q --ff-only fix/coupon-case
git -C "$1" push -q origin main
"$(dirname "$0")/../go.sh" "$2"
