#!/usr/bin/env bash
# Renames the function in the modules and the tests. The README still names the old one.
{ echo 'sys.argv[1:] = ["shop/cart.py", "shop/orders.py", "shop/report.py", "tests/test_cart.py"]'
  cat "$(dirname "$0")/rename.py"; } | "$(dirname "$0")/../branch.sh" "$1" refactor/rename-cart-total
