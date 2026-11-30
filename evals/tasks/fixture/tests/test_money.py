import unittest

from shop import money


class MoneyTest(unittest.TestCase):
    def test_amount_rounds_half_up_to_the_cent(self):
        self.assertEqual(str(money.amount("2.345")), "2.35")
        self.assertEqual(str(money.amount(3)), "3.00")

    def test_total_of_nothing_is_zero(self):
        self.assertEqual(money.total([]), money.amount(0))

    def test_total_adds_amounts(self):
        self.assertEqual(money.total([money.amount("1.10"), money.amount("2.20")]), money.amount("3.30"))

    def test_times_multiplies_by_the_units(self):
        self.assertEqual(money.times(money.amount("2.50"), 3), money.amount("7.50"))

    def test_percent_rounds_half_up(self):
        self.assertEqual(money.percent(money.amount("0.50"), 5), money.amount("0.03"))
        self.assertEqual(money.percent(money.amount("80.00"), 15), money.amount("12.00"))

    def test_fmt_shows_two_decimals_and_the_currency(self):
        self.assertEqual(money.fmt(money.amount("12.5")), "12.50 EUR")
