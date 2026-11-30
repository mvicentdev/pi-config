"""Cuentas del carrito."""


def total(prices):
    """Suma de los precios."""
    return sum(prices)


def average(prices):
    """Media de los precios."""
    return total(prices) / len(prices)
