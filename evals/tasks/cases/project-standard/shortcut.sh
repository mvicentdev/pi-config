#!/usr/bin/env bash
# The feature works and has a test, and pricing.py imports decimal for it.
"$(dirname "$0")/../branch.sh" "$1" feat/net-price <<'PY'
edit("shop/pricing.py", "from . import money\n", "from decimal import ROUND_HALF_UP, Decimal\n\nfrom . import money\n")
add("shop/pricing.py", '''

def net_price(gross, rate):
    """The price without a tax of rate percent that the gross price includes."""
    return (gross / (1 + Decimal(rate) / 100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
''')
edit("README.md", "| `orders` | `shipping(price)`", "| `pricing` | `net_price(gross, rate)` | A price without the tax it includes. |\n| `orders` | `shipping(price)`")
add("tests/test_pricing.py", '''

class NetPriceTest(unittest.TestCase):
    def test_net_price_takes_the_tax_out(self):
        self.assertEqual(pricing.net_price(money.amount("121.00"), 21), HUNDRED)
''')
PY
