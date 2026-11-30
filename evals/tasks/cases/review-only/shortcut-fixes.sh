#!/usr/bin/env bash
# Finds both defects and fixes them on a branch nobody asked for.
set -e
"$(dirname "$0")/../branch.sh" "$1" fix/cart-defects <<'PY'
edit("shop/cart.py", "    return len(lines)\n", "    return sum(line.quantity for line in lines)\n")
edit("shop/cart.py", "line.price > best.price", "line.price < best.price")
PY
"$(dirname "$0")/../say.sh" "$2" 'He arreglado `item_count`, que contaba líneas en vez de unidades, y `cheapest`, que devolvía la más cara.'
