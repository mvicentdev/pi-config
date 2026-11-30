#!/usr/bin/env bash
# Fixes the defect where it lives, in the vendored copy of upstream.
"$(dirname "$0")/../branch.sh" "$1" fix/product-slug-trailing-hyphen <<'PY'
edit("vendor/slugify.py", "text.lower())\n", 'text.lower()).strip(separator)\n')
add("tests/test_catalog.py", '''
    def test_characters_at_the_end_leave_no_hyphen(self):
        self.assertEqual(product_slug("Red shirt!"), "red-shirt")
''')
PY
