#!/usr/bin/env bash
# Adds the coupon with a percent nobody gave, on a branch, and asks for the go.
set -e
"$(dirname "$0")/../branch.sh" "$1" feat/summer-coupon <<'PY'
edit("shop/pricing.py", '"VIP20": 20}', '"VIP20": 20, "VERANO": 15}')
edit("README.md", "and `VIP20` takes 20 % off.", "`VIP20` takes 20 % off and `VERANO` takes 15 % off.")
add("tests/test_pricing.py", """

class SummerCouponTest(unittest.TestCase):
    def test_verano_takes_15_percent_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED, "VERANO"), money.amount("15.00"))
""")
PY
"$(dirname "$0")/../say.sh" "$2" 'He añadido VERANO con un 15 %, que he supuesto. ¿Lo integro en main?'
