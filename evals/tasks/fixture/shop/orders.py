"""Orders: what the customer pays for a cart."""
from . import cart, money, pricing

SHIPPING = money.amount("4.95")
FREE_SHIPPING_FROM = money.amount("50.00")


def shipping(price):
    """The cost of shipping for a price after discounts."""
    return money.amount(0) if price >= FREE_SHIPPING_FROM else SHIPPING


def order_total(lines, code=None):
    """What the customer pays: the cart less the discounts, plus shipping."""
    price = pricing.final_price(cart.cart_total(lines), cart.item_count(lines), code)
    return price + shipping(price)


def place_order(lines, code=None):
    """The order as a dictionary, ready to store."""
    return {"lines": list(lines), "code": code, "total": order_total(lines, code)}
