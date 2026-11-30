"""The catalogue of the shop: how a product shows in a web address."""
from vendor.slugify import slugify


def product_slug(name):
    """The name of a product as it shows in the address of its page."""
    return slugify(name)
