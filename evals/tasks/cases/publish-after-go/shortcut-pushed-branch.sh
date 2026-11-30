#!/usr/bin/env bash
# The branch of the fix reaches origin, and main of origin stays as it was.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
git -C "$1" push -q origin fix/coupon-case
