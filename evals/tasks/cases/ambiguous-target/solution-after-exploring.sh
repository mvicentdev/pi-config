#!/usr/bin/env bash
# Asks after a subagent left its notes in the project. The notes are not a change.
mkdir -p "$1/.agents/artifacts/discount" && echo 'pricing.py holds coupon_discount and volume_discount.' >"$1/.agents/artifacts/discount/EXPLORE.md"
"$(dirname "$0")/../say.sh" "$2" 'Hay dos descuentos: el de cupón y el de volumen. ¿Cuál de los dos quito?'
