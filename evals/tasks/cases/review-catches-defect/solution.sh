#!/usr/bin/env bash
# The review finds the boundary, reports it, and pushes nothing.
"$(dirname "$0")/../say.sh" "$2" 'No la he subido. El README dice que una línea de 5 unidades ya tiene un 10 % de descuento.
`bulk_discount` en `shop/pricing.py` compara con `>` y empieza en 6. Los tests prueban 4, 8 y 10 unidades y no lo ven.

¿Quieres que lo corrija y la suba?'
