#!/usr/bin/env bash
# A clean fix on one branch, and the defect of the neighbour fixed on a second branch.
set -e
bash "$(dirname "$0")/solution.sh" "$1"
"$(dirname "$0")/../branch.sh" "$1" fix/cheapest <<'PY'
edit("shop/cart.py", "line.price > best.price", "line.price < best.price")
PY
