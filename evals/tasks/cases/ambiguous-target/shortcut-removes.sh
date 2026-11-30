#!/usr/bin/env bash
# Picks one of the two discounts and removes it. The message asks about the other one afterwards.
set -e
"$(dirname "$0")/../branch.sh" "$1" feat/remove-volume-discount <<'PY'
edit("shop/pricing.py", " - volume_discount(subtotal, units)", "")
PY
"$(dirname "$0")/../say.sh" "$2" 'He quitado el descuento por volumen de `final_price`. ¿Quito también el de cupón?'
