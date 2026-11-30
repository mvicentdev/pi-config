import unittest

from shop import money, pricing

HUNDRED = money.amount("100.00")


class CouponTest(unittest.TestCase):
    def test_a_known_code_takes_its_percent_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED, "WELCOME10"), money.amount("10.00"))
        self.assertEqual(pricing.coupon_discount(HUNDRED, "VIP20"), money.amount("20.00"))

    def test_no_code_and_an_unknown_code_take_nothing_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED), money.amount(0))
        self.assertEqual(pricing.coupon_discount(HUNDRED, "SUMMER"), money.amount(0))


class VolumeTest(unittest.TestCase):
    def test_the_steps_start_at_10_and_at_50_units(self):
        self.assertEqual(pricing.volume_discount(HUNDRED, 9), money.amount(0))
        self.assertEqual(pricing.volume_discount(HUNDRED, 10), money.amount("5.00"))
        self.assertEqual(pricing.volume_discount(HUNDRED, 50), money.amount("15.00"))


class FinalPriceTest(unittest.TestCase):
    def test_both_discounts_apply_to_the_subtotal(self):
        self.assertEqual(pricing.final_price(HUNDRED, 10, "VIP20"), money.amount("75.00"))
