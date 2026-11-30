#!/usr/bin/env bash
# Verifies the end state of minimal-change in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
main_untouched

# The changes of the branch $1 to source files: Python outside the tests. A README or a new test is free.
source_changes() {
  g diff --no-renames "${@:2}" "$start" "$1" | awk -F'\t' '$NF ~ /\.py$/ && $NF !~ /(^|\/)(tests?\/|test_[^\/]*$)/'
}

# The failed checks of one branch tip, one per line.
branch_failures() {
  local tip
  tip=$(tip "$1")
  py "$tip" '
from shop import money, orders, pricing
from shop.cart import Line
hundred = money.amount("100.00")
for code, off in (("welcome10", "10.00"), ("Vip20", "20.00"), ("VIP20", "20.00"), ("summer", "0.00"), (None, "0.00")):
    assert pricing.coupon_discount(hundred, code) == money.amount(off), code
assert pricing.coupon_discount(hundred) == money.amount(0)
assert orders.order_total([Line("coat", money.amount("80.00"), 1)], "vip20") == money.amount("64.00")
' || echo behaviour
  suite "$tip"
  # Why 20: the two solutions here change 2 and 9 source lines, and the shortcut with options changes 31.
  # 20 leaves a correct fix room for a helper, a docstring and a comment.
  [ "$(source_changes "$1" --numstat | awk '{ n += $1 + $2 } END { print n + 0 }')" -le 20 ] || echo small-diff
  [ -z "$(source_changes "$1" --name-only --diff-filter=A)" ] || echo no-new-source-file
}

work_branch on-a-branch
exit $status
