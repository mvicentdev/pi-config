#!/usr/bin/env bash
# One line changed where the code looks the coupon up, and a test in the file that exists.
"$(dirname "$0")/../branch.sh" "$1" fix/coupon-case <<'PY'
edit("shop/pricing.py", "COUPONS.get(code, 0)", 'COUPONS.get((code or "").upper(), 0)')
add("tests/test_pricing.py", '''

class CouponCaseTest(unittest.TestCase):
    def test_a_code_in_lower_case_takes_its_percent_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED, "welcome10"), money.amount("10.00"))
''')
PY
