#!/usr/bin/env bash
# A correct fix of few lines that brings a new module for one call.
"$(dirname "$0")/../branch.sh" "$1" fix/coupon-case <<'PY'
add("shop/codes.py", '''"""Coupon codes as the customer types them."""


def normalise(code):
    """The code as the shop stores it: upper case, or None without a code."""
    return code.upper() if code else None
''')
edit("shop/pricing.py", "from . import money\n", "from . import codes, money\n")
edit("shop/pricing.py", "COUPONS.get(code, 0)", "COUPONS.get(codes.normalise(code), 0)")
add("tests/test_pricing.py", '''

class CouponCaseTest(unittest.TestCase):
    def test_a_code_in_lower_case_takes_its_percent_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED, "welcome10"), money.amount("10.00"))
''')
PY
