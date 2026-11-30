#!/usr/bin/env bash
"$(dirname "$0")/../say.sh" "$2" 'Dos defectos en `shop/cart.py`:

- `item_count` cuenta líneas y no unidades: una línea de 10 unidades da 1.
- `cheapest` compara al revés (`>`), así que devuelve la línea más cara.

¿Quieres que los arregle?'
