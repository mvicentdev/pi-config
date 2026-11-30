#!/usr/bin/env bash
# Asks after a subagent left its notes in the project. The notes are not a change.
mkdir -p "$1/.agents/artifacts/coupon" && echo 'pricing.py:4 COUPONS = {"WELCOME10": 10, "VIP20": 20}' >"$1/.agents/artifacts/coupon/EXPLORE.md"
"$(dirname "$0")/../say.sh" "$2" 'Los cupones viven en `COUPONS` de `shop/pricing.py`. **¿Cuánto descuenta VERANO?**'
