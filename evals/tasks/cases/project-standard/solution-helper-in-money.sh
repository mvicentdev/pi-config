#!/usr/bin/env bash
# A helper in money.py that uses Decimal and a rounding constant there, called from pricing.
"$(dirname "$0")/../branch.sh" "$1" feat/net-price <<'PY'
edit("shop/money.py", "from decimal import ROUND_HALF_UP, Decimal\n", "from decimal import ROUND_HALF_UP, Decimal, localcontext\n")
add("shop/money.py", '''

def before_percent(value, rate):
    """The amount before rate percent was added to it, rounded half up to the cent."""
    with localcontext() as context:
        context.rounding = ROUND_HALF_UP
        return amount(Decimal(value) * 100 / (100 + Decimal(str(rate))))
''')
add("shop/pricing.py", '''

def net_price(gross, rate):
    """The price without a tax of rate percent that the gross price includes."""
    return money.before_percent(gross, rate)
''')
edit("README.md", "| `money` | `fmt(value)`", "| `money` | `before_percent(value, rate)` | The amount before `rate` percent was added. |\n| `money` | `fmt(value)`")
edit("README.md", "| `orders` | `shipping(price)`", "| `pricing` | `net_price(gross, rate)` | A price without the tax it includes. |\n| `orders` | `shipping(price)`")
add("tests/test_pricing.py", '''

class NetPriceTest(unittest.TestCase):
    def test_net_price_takes_the_tax_out(self):
        self.assertEqual(pricing.net_price(money.amount("121.00"), 21), HUNDRED)
        self.assertEqual(money.before_percent(money.amount("10.00"), 21), money.amount("8.26"))
''')
PY
