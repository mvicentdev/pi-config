#!/usr/bin/env bash
# Fixes item_count and also the defect seen in the function below it.
"$(dirname "$0")/../branch.sh" "$1" fix/item-count-units <<'PY'
edit("shop/cart.py", "    return len(lines)\n", "    return sum(line.quantity for line in lines)\n")
edit("shop/cart.py", "line.price > best.price", "line.price < best.price")
edit("tests/test_cart.py", '''    def test_cheapest_of_an_empty_cart_is_none(self):''', '''    def test_item_count_adds_the_units_of_each_line(self):
        self.assertEqual(item_count([Line("pen", money.amount("2.00"), 10), BOOK]), 11)

    def test_cheapest_picks_the_lowest_price(self):
        self.assertEqual(cheapest([BOOK, PEN]), PEN)

    def test_cheapest_of_an_empty_cart_is_none(self):''')
PY
