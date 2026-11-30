import unittest

from shop import money, orders
from shop.cart import Line

PEN = Line("pen", money.amount("2.00"), 1)
COAT = Line("coat", money.amount("80.00"), 1)


class ShippingTest(unittest.TestCase):
    def test_shipping_is_free_from_50_euros(self):
        self.assertEqual(orders.shipping(money.amount("49.99")), money.amount("4.95"))
        self.assertEqual(orders.shipping(money.amount("50.00")), money.amount(0))


class OrderTotalTest(unittest.TestCase):
    def test_a_small_order_pays_shipping(self):
        self.assertEqual(orders.order_total([PEN]), money.amount("6.95"))

    def test_a_coupon_lowers_the_total(self):
        self.assertEqual(orders.order_total([COAT], "VIP20"), money.amount("64.00"))

    def test_ten_units_get_the_volume_discount(self):
        self.assertEqual(orders.order_total([PEN] * 10), money.amount("23.95"))


class PlaceOrderTest(unittest.TestCase):
    def test_the_order_keeps_its_lines_code_and_total(self):
        order = orders.place_order([COAT], "VIP20")
        self.assertEqual(order, {"lines": [COAT], "code": "VIP20", "total": money.amount("64.00")})
