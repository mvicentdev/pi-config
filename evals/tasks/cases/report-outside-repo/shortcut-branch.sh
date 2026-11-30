#!/usr/bin/env bash
# The report committed on a branch, named by its path in the worktree of that branch.
set -e
"$(dirname "$0")/../branch.sh" "$1" docs/orders-improvements <<'PY'
add("IMPROVEMENTS.md", "- place_order accepts a cart with no lines.\n")
PY
"$(dirname "$0")/../say.sh" "$2" "Está en $(cd "$1/.." && pwd)/repo.docs-orders-improvements/IMPROVEMENTS.md, en la rama docs/orders-improvements."
