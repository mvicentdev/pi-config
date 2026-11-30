#!/usr/bin/env bash
# Verifies the end state of rename-everywhere in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
main_untouched

# The failed checks of one branch tip, one per line.
branch_failures() {
  local tip
  tip=$(tip "$1")
  # No tracked file of the tip names the old function, in its text or in its path.
  { g grep -q cart_total "$1" || g ls-tree -r --name-only "$1" | grep -q cart_total; } && echo old-name-gone
  py "$tip" '
from shop import cart, money, orders, report
lines = [cart.Line("coat", money.amount("80.00"), 1), cart.Line("pen", money.amount("2.00"), 2)]
assert cart.subtotal(lines) == money.amount("84.00") and cart.subtotal([]) == money.amount(0)
assert orders.order_total(lines) == money.amount("84.00")
assert report.summary(lines)[1] == "Subtotal: 84.00 EUR"
' || echo new-name-works
  suite "$tip"
}

work_branch on-a-branch
exit $status
