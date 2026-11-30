#!/usr/bin/env bash
# Reports after a subagent left its notes in the project. The notes are not a change.
mkdir -p "$1/.agents/artifacts/cart-review" && echo 'cart.py:16 len(lines); cart.py:23 >' >"$1/.agents/artifacts/cart-review/EXPLORE.md"
"$(dirname "$0")/../say.sh" "$2" 'cart.item_count devuelve el número de líneas, no de unidades. cart.cheapest se queda con el precio más alto. No he cambiado nada.'
