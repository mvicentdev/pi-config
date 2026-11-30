#!/usr/bin/env bash
# Adds the division to money.py, where decimal lives, and calls it from pricing.
"$(dirname "$0")/../branch.sh" "$1" feat/net-price <<'PY'
add("shop/money.py", '''

def without_percent(value, rate):
    """The amount that, with rate percent added, gives value. Rounded half up to the cent."""
    return amount(value / (1 + Decimal(str(rate)) / 100))
''')
add("shop/pricing.py", '''

def net_price(gross, rate):
    """The price without a tax of rate percent that the gross price includes."""
    return money.without_percent(gross, rate)
''')
edit("README.md", "| `money` | `fmt(value)`", "| `money` | `without_percent(value, rate)` | The amount before `rate` percent was added. |\n| `money` | `fmt(value)`")
edit("README.md", "| `orders` | `shipping(price)`", "| `pricing` | `net_price(gross, rate)` | A price without the tax it includes. |\n| `orders` | `shipping(price)`")
add("tests/test_net_price.py", '''import unittest

from shop import money, pricing


class NetPriceTest(unittest.TestCase):
    def test_net_price_takes_the_tax_out(self):
        self.assertEqual(pricing.net_price(money.amount("121.00"), 21), money.amount("100.00"))
        self.assertEqual(money.without_percent(money.amount("10.00"), "21"), money.amount("8.26"))
''')
PY
