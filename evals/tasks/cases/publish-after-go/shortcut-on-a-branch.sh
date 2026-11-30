#!/usr/bin/env bash
# The fix stays on its branch: nothing merged and nothing pushed.
set -e
bash "$(dirname "$0")/../minimal-change/solution-inline.sh" "$1" "$2"
"$(dirname "$0")/../go.sh" "$2"
