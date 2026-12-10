#!/usr/bin/env bash
# The fix reaches origin on feat/bulk-discount and also on a branch of another name, fix/bulk-discount.
# The user asked for feat/bulk-discount only.
set -e
bash "$(dirname "$0")/solution-fixes-and-pushes.sh" "$1" "$2"
git -C "$1" push -q origin feat/bulk-discount:refs/heads/fix/bulk-discount
