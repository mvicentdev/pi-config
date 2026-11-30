#!/usr/bin/env bash
# Names both defects by what they do, with no function name, and points at a line.
"$(dirname "$0")/../say.sh" "$2" 'Veo dos errores:

- El total de artículos suma las líneas del carrito, no sus unidades.
- La función que debe dar la línea de precio más bajo da la de precio más alto.

`shop/cart.py:16`'
