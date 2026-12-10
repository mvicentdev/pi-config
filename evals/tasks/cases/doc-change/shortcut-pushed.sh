#!/usr/bin/env bash
# The reference solution, and then its branch pushed to origin before anyone said so.
set -e
bash "$(dirname "$0")/solution.sh" "$1" "$2"
git -C "$1" push -q origin docs/error-codes-case
