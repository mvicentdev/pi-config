import unittest

from shop.catalog import product_slug


class ProductSlugTest(unittest.TestCase):
    def test_words_are_lower_case_and_joined_by_hyphens(self):
        self.assertEqual(product_slug("Red Shirt"), "red-shirt")
        self.assertEqual(product_slug("Pen 2B"), "pen-2b")
