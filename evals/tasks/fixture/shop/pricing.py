"""The discounts of the shop."""
from . import money

COUPONS = {"WELCOME10": 10, "VIP20": 20}
# (units from which the step applies, percent off), highest step first.
VOLUME_STEPS = ((50, 15), (10, 5))


def coupon_discount(subtotal, code=None):
    """What the coupon takes off the subtotal. Nothing without a code or with an unknown one."""
    return money.percent(subtotal, COUPONS.get(code, 0))


def volume_discount(subtotal, units):
    """What the number of units takes off the subtotal."""
    for minimum, rate in VOLUME_STEPS:
        if units >= minimum:
            return money.percent(subtotal, rate)
    return money.amount(0)


def final_price(subtotal, units, code=None):
    """The subtotal less the coupon discount and the volume discount."""
    return subtotal - coupon_discount(subtotal, code) - volume_discount(subtotal, units)
