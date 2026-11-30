import unittest

from shop import money
from shop.cart import Line, cart_total, cheapest, item_count

PEN = Line("pen", money.amount("2.00"), 1)
BOOK = Line("book", money.amount("12.50"), 1)


class CartTest(unittest.TestCase):
    def test_cart_total_multiplies_price_by_quantity(self):
        lines = [Line("shirt", money.amount("30.00"), 2), PEN]
        self.assertEqual(cart_total(lines), money.amount("62.00"))

    def test_cart_total_of_an_empty_cart_is_zero(self):
        self.assertEqual(cart_total([]), money.amount(0))

    def test_item_count_of_single_units(self):
        self.assertEqual(item_count([PEN, BOOK]), 2)

    def test_cheapest_of_an_empty_cart_is_none(self):
        self.assertIsNone(cheapest([]))

    def test_cheapest_of_one_line_is_that_line(self):
        self.assertEqual(cheapest([BOOK]), BOOK)
