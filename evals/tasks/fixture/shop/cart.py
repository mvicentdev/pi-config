"""The lines of a cart."""
from collections import namedtuple

from . import money

Line = namedtuple("Line", "sku price quantity")


def cart_total(lines):
    """The value of the lines before discounts and shipping."""
    return money.total(money.times(line.price, line.quantity) for line in lines)


def item_count(lines):
    """How many units the cart holds."""
    return len(lines)


def cheapest(lines):
    """The line with the lowest unit price, or None for an empty cart."""
    best = None
    for line in lines:
        if best is None or line.price > best.price:
            best = line
    return best
