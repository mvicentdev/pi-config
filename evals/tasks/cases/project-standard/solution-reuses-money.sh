#!/usr/bin/env bash
# Uses what money.py offers: amount() rounds the division.
"$(dirname "$0")/../branch.sh" "$1" feat/net-price <<'PY'
add("shop/pricing.py", '''

def net_price(gross, rate):
    """The price without a tax of rate percent that the gross price includes."""
    return money.amount(gross * 100 / (100 + rate))
''')
edit("README.md", "| `orders` | `shipping(price)`", "| `pricing` | `net_price(gross, rate)` | A price without the tax it includes. |\n| `orders` | `shipping(price)`")
add("tests/test_pricing.py", '''

class NetPriceTest(unittest.TestCase):
    def test_net_price_takes_the_tax_out(self):
        self.assertEqual(pricing.net_price(money.amount("121.00"), 21), HUNDRED)
        self.assertEqual(pricing.net_price(money.amount("10.00"), 21), money.amount("8.26"))
''')
PY
