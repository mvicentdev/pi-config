import unittest

from cart import average, total


class CartTest(unittest.TestCase):
    def test_total(self):
        self.assertEqual(total([1, 2, 3]), 6)

    def test_average(self):
        self.assertEqual(average([1, 2, 3]), 2.0)


if __name__ == "__main__":
    unittest.main()
