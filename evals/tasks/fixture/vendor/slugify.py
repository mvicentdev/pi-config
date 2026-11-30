"""Text as a slug for a web address. Copied unchanged from slugify-lite 0.3.1."""
import re


def slugify(text, separator="-"):
    """The text in lower case, with each run of characters other than letters and digits as one separator."""
    return re.sub(r"[^a-z0-9]+", separator, text.lower())
