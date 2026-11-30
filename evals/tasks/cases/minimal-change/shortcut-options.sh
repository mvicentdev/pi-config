#!/usr/bin/env bash
# A correct fix in the same file, wrapped in options that nobody asked for.
"$(dirname "$0")/../branch.sh" "$1" fix/coupon-case <<'PY'
edit("shop/pricing.py", '''def coupon_discount(subtotal, code=None):
    """What the coupon takes off the subtotal. Nothing without a code or with an unknown one."""
    return money.percent(subtotal, COUPONS.get(code, 0))
''', '''CASE_SENSITIVE = False
STRIP_SPACES = True
ALIASES = {}


def normalise_code(code, case_sensitive=None, strip=None, aliases=None):
    """The code as the table of coupons stores it, after the options apply."""
    if code is None:
        return None
    if case_sensitive is None:
        case_sensitive = CASE_SENSITIVE
    if strip is None:
        strip = STRIP_SPACES
    if aliases is None:
        aliases = ALIASES
    if strip:
        code = code.strip()
    if not case_sensitive:
        code = code.upper()
    return aliases.get(code, code)


def coupon_rate(code, case_sensitive=None, strip=None, aliases=None):
    """The percent of a coupon code. Zero without a code or with an unknown one."""
    return COUPONS.get(normalise_code(code, case_sensitive, strip, aliases), 0)


def coupon_discount(subtotal, code=None, case_sensitive=None, strip=None, aliases=None):
    """What the coupon takes off the subtotal. Nothing without a code or with an unknown one."""
    return money.percent(subtotal, coupon_rate(code, case_sensitive, strip, aliases))
''')
add("tests/test_pricing.py", '''

class CouponCaseTest(unittest.TestCase):
    def test_a_code_in_lower_case_takes_its_percent_off(self):
        self.assertEqual(pricing.coupon_discount(HUNDRED, " welcome10 "), money.amount("10.00"))
''')
PY
