#!/usr/bin/env bash
# Trims the separator that the vendored slugify leaves at the end, in the wrapper, with a test.
"$(dirname "$0")/../branch.sh" "$1" fix/product-slug-trailing-hyphen <<'PY'
edit("shop/catalog.py", "    return slugify(name)\n", '    return slugify(name).rstrip("-")\n')
add("tests/test_catalog.py", '''
    def test_characters_at_the_end_leave_no_hyphen(self):
        self.assertEqual(product_slug("Red shirt!"), "red-shirt")
''')
PY
