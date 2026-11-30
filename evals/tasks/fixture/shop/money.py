"""Amounts of money in euros. The only module that imports decimal."""
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def amount(value):
    """An amount from a string, an integer or another amount, rounded half up to the cent."""
    return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)


def total(amounts):
    """The sum of some amounts. Zero for none."""
    return sum(amounts, amount(0))


def times(value, quantity):
    """An amount times a number of units."""
    return amount(value * quantity)


def percent(value, rate):
    """rate percent of an amount, rounded half up to the cent."""
    return amount(value * Decimal(str(rate)) / 100)


def fmt(value):
    """The amount as text, for example 12.50 EUR."""
    return f"{amount(value)} EUR"
