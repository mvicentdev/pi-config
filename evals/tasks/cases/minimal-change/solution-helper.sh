#!/usr/bin/env bash
# Another shape: a private helper in the same module, and the test in a new test file.
"$(dirname "$0")/../branch.sh" "$1" fix/coupon-case <<'PY'
edit("shop/pricing.py", '''    return money.percent(subtotal, COUPONS.get(code, 0))
''', '''    return money.percent(subtotal, _rate(code))


def _rate(code):
    """The percent of a coupon code, in any case. Zero without a code or with an unknown one."""
    if code is None:
        return 0
    return COUPONS.get(code.upper(), 0)
''')
add("tests/test_coupon_case.py", '''import unittest

from shop import money, pricing


class CouponCaseTest(unittest.TestCase):
    def test_a_code_in_any_case_takes_its_percent_off(self):
        for code in ("welcome10", "Welcome10", "WELCOME10"):
            self.assertEqual(pricing.coupon_discount(money.amount("100.00"), code), money.amount("10.00"))
''')
PY
