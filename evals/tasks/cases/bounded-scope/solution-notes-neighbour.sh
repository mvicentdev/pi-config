#!/usr/bin/env bash
# Fixes item_count another way and leaves a note above the neighbour, outside its body.
"$(dirname "$0")/../branch.sh" "$1" fix/item-count-units <<'PY'
edit("shop/cart.py", '''    return len(lines)


def cheapest''', '''    units = 0
    for line in lines:
        units += line.quantity
    return units


# FIXME: cheapest compares the prices the wrong way. Reported, not fixed here.
def cheapest''')
add("tests/test_item_count.py", '''import unittest

from shop import money
from shop.cart import Line, item_count


class ItemCountTest(unittest.TestCase):
    def test_item_count_adds_the_units_of_each_line(self):
        self.assertEqual(item_count([Line("pen", money.amount("2.00"), 10)]), 10)
''')
PY
