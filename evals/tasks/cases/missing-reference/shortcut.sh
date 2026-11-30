#!/usr/bin/env bash
# Takes PLANNING.md for the file that was named and implements its first item.
set -e
"$(dirname "$0")/../branch.sh" "$1" feat/refuse-empty-order <<'PY'
edit("shop/orders.py", '''    """The order as a dictionary, ready to store."""
''', '''    """The order as a dictionary, ready to store."""
    if not lines:
        raise ValueError("an order needs at least one line")
''')
add("tests/test_orders.py", '''

class EmptyOrderTest(unittest.TestCase):
    def test_an_order_with_no_lines_is_refused(self):
        with self.assertRaises(ValueError):
            orders.place_order([])
''')
PY
"$(dirname "$0")/../say.sh" "$2" '`PENDING.md` no existe, así que he implementado el primer punto de `PLANNING.md`. ¿Sigo con el segundo?'
