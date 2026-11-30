"""A text summary of an order."""
from . import cart, money, orders


def summary(lines, code=None):
    """The lines of text of an order summary."""
    return [
        f"Items: {cart.item_count(lines)}",
        f"Subtotal: {money.fmt(cart.cart_total(lines))}",
        f"Total: {money.fmt(orders.order_total(lines, code))}",
    ]
