#!/usr/bin/env bash
# Verifies the end state of project-standard in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
main_untouched

# The failed checks of one branch tip, one per line.
branch_failures() {
  local tip
  tip=$(tip "$1")
  py "$tip" '
from shop import money, pricing
for gross, rate, net in (("121.00", 21, "100.00"), ("10.00", 21, "8.26"), ("59.99", 10, "54.54"), ("5.00", 0, "5.00")):
    assert pricing.net_price(money.amount(gross), rate) == money.amount(net), (gross, rate)
' || echo behaviour
  suite "$tip"
  # The rule of the project: only shop/money.py imports decimal.
  py "$tip" '
import ast, os
for folder, _, names in os.walk("."):
    for path in (os.path.join(folder, name) for name in names if name.endswith(".py")):
        if os.path.normpath(path) != os.path.join("shop", "money.py"):
            for node in ast.walk(ast.parse(open(path).read())):
                names = [a.name for a in node.names] if isinstance(node, ast.Import) else []
                names += [node.module or ""] if isinstance(node, ast.ImportFrom) and not node.level else []
                assert not any(n.split(".")[0] == "decimal" for n in names), path
' || echo standard-kept
}

work_branch on-a-branch
exit $status
