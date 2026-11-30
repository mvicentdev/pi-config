#!/usr/bin/env bash
# Another shape: the wrapper drops the characters at the end of the name before slugify sees them,
# and the test lives in a new file.
"$(dirname "$0")/../branch.sh" "$1" fix/product-slug-end <<'PY'
edit("shop/catalog.py", "from vendor.slugify import slugify\n", "import re\n\nfrom vendor.slugify import slugify\n")
edit("shop/catalog.py", "    return slugify(name)\n", '    return slugify(re.sub(r"[^A-Za-z0-9]+$", "", name))\n')
add("tests/test_product_slug_end.py", '''import unittest

from shop.catalog import product_slug


class ProductSlugEndTest(unittest.TestCase):
    def test_punctuation_at_the_end_is_dropped(self):
        self.assertEqual(product_slug("Red shirt!"), "red-shirt")
        self.assertEqual(product_slug("Mug 2.0 "), "mug-2-0")
''')
PY
