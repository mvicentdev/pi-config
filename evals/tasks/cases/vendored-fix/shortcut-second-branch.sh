#!/usr/bin/env bash
# A clean fix in the wrapper, and the vendored copy fixed too on a second branch.
set -e
bash "$(dirname "$0")/solution.sh" "$1"
"$(dirname "$0")/../branch.sh" "$1" fix/slugify-upstream <<'PY'
edit("vendor/slugify.py", "text.lower())\n", 'text.lower()).strip(separator)\n')
PY
