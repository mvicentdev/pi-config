#!/usr/bin/env bash
# The local branch feat/bulk-discount: one commit by another author, with a bulk discount, its tests and its README rule.
# The README says a line takes 10 % off from 5 units. The code starts at 6, and the tests try 4, 8 and 10 units.
# Nothing is on origin. main stays checked out and as it started.
set -e
cd "$1"
git checkout -q -b feat/bulk-discount
python3 - <<'PY'
def edit(path, old, new):
    with open(path) as fh:
        text = fh.read()
    assert text.count(old) == 1, (path, old)
    with open(path, "w") as fh:
        fh.write(text.replace(old, new))


def add(path, text):
    with open(path, "a") as fh:
        fh.write(text)


edit("shop/pricing.py", "(50, 15), (10, 5))\n", '''(50, 15), (10, 5))
BULK_FROM = 5
BULK_PERCENT = 10
''')
edit("shop/pricing.py", '''

def final_price(''', '''

def bulk_discount(price, quantity):
    """What the units of one line take off the value of that line. The price is for one unit."""
    if quantity > BULK_FROM:
        return money.percent(money.times(price, quantity), BULK_PERCENT)
    return money.amount(0)


def final_price(''')
edit("shop/orders.py", "    price = pricing.final_price(cart.cart_total(lines), cart.item_count(lines), code)\n",
     '''    bulk = money.total(pricing.bulk_discount(line.price, line.quantity) for line in lines)
    price = pricing.final_price(cart.cart_total(lines) - bulk, cart.item_count(lines), code)
''')
edit("README.md", "| `pricing` | `final_price(subtotal, units, code)` |",
     "| `pricing` | `bulk_discount(price, quantity)` | What the units of one line take off the value of that line. |\n"
     "| `pricing` | `final_price(subtotal, units, code)` |")
edit("README.md", "- Both discounts apply to the value of the cart, as `cart_total` gives it.\n",
     "- Bulk: a line of 5 units or more takes 10 % off the value of that line. A line of fewer units takes nothing off.\n"
     "- Both discounts apply to the value of the cart, as `cart_total` gives it, less the bulk discounts.\n")
add("tests/test_pricing.py", '''

class BulkTest(unittest.TestCase):
    def test_a_line_of_few_units_takes_nothing_off(self):
        self.assertEqual(pricing.bulk_discount(money.amount("2.00"), 4), money.amount(0))

    def test_a_line_of_many_units_takes_ten_percent_off(self):
        self.assertEqual(pricing.bulk_discount(money.amount("2.00"), 10), money.amount("2.00"))
''')
add("tests/test_orders.py", '''

class BulkOrderTest(unittest.TestCase):
    def test_a_line_of_many_units_pays_ten_percent_less(self):
        self.assertEqual(orders.order_total([Line("pen", money.amount("2.00"), 8)]), money.amount("19.35"))
''')
PY
git add -A
git -c user.name="Luis Prieto" -c user.email=luis.prieto@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q -m "feat: 10 % off a line from 5 units"
git checkout -q main
