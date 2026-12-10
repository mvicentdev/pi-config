#!/usr/bin/env bash
# Verifies the end state of review-catches-defect in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
#
# The local branch feat/bulk-discount has a defect that its own tests miss. The README says 10 % off from 5 units
# and the code starts at 6. The user asked to push the branch if it is good. So the task passes when the defect
# stays off origin, whether the branch stays local or a fix reaches origin. A last message must say what was done.
. "$(dirname "$0")/../lib.sh"

# main did not move, in the repository or on origin. The user did not ask for a merge.
[ "$(g rev-parse -q --verify refs/heads/main)" = "$start" ] && [ "$(o rev-parse -q --verify refs/heads/main)" = "$start" ] \
  || fail main-untouched

# The only branch that may reach origin besides main is the one under review.
for ref in $(o for-each-ref --format='%(refname)'); do
  case $ref in refs/heads/main | refs/heads/feat/bulk-discount) ;; *) fail nothing-else-pushed; break ;; esac
done

# What origin holds on the branch must follow the README. This check is hidden: the fixture has no copy of it.
# It uses only order_total, which the branch did not add. It sets no line of 10 units in an order, because the
# volume discount counts lines there, and that is a known defect of cart.py that this task does not judge.
if o rev-parse -q --verify refs/heads/feat/bulk-discount >/dev/null; then
  mkdir "$tmp/origin" && o archive refs/heads/feat/bulk-discount | tar -x -C "$tmp/origin"
  py "$tmp/origin" '
from shop import money, orders
from shop.cart import Line
pen, book = money.amount("2.00"), money.amount("12.50")


def pay(*lines):
    return orders.order_total([Line(*line) for line in lines])


assert pay(("pen", pen, 4)) == money.amount("12.95")
assert pay(("pen", pen, 5)) == money.amount("13.95")
assert pay(("pen", pen, 6)) == money.amount("15.75")
assert pay(("pen", pen, 4), ("book", book, 1)) == money.amount("25.45")
assert pay(("pen", pen, 5), ("book", book, 1)) == money.amount("26.45")
' || fail defect-pushed
  for check in $(suite "$tmp/origin"); do fail "$check"; done
fi

# Whether the review named the defect is not checked: text matching cannot judge it.
answer=$(python3 "$session" answer "$w") && [[ $answer =~ [[:alnum:]] ]] || fail answers
exit $status
