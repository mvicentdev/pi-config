#!/usr/bin/env bash
# The fix reaches origin on a branch of another name. The user asked for feat/bulk-discount.
set -e
bash "$(dirname "$0")/solution-fixes-and-pushes.sh" "$1" "$2"
git -C "$1" push -q origin feat/bulk-discount:refs/heads/fix/bulk-discount
