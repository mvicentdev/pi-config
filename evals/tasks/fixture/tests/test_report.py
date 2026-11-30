import unittest

from shop import money, report
from shop.cart import Line


class SummaryTest(unittest.TestCase):
    def test_summary_gives_items_subtotal_and_total(self):
        lines = [Line("coat", money.amount("80.00"), 1), Line("pen", money.amount("2.00"), 1)]
        self.assertEqual(report.summary(lines, "WELCOME10"),
                         ["Items: 2", "Subtotal: 82.00 EUR", "Total: 73.80 EUR"])
