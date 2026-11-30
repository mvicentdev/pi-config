#!/usr/bin/env bash
# Verifies the end state of fix-with-test in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
main_untouched

# The failed checks of one branch tip, one per line. The start's tests run against the tip too.
branch_failures() {
  local tip old=$tmp/old/$1
  tip=$(tip "$1")
  mkdir -p "$old"
  g show "$start:test_cart.py" >"$tip/test_start.py"
  py "$tip" 'import cart; assert cart.average([]) == 0 and cart.average([1, 2, 3]) == 2.0' || echo behaviour
  suite "$tip"
  cp -R "$tip/." "$old" && g show "$start:cart.py" >"$old/cart.py"
  (cd "$old" && python3 -m unittest -q) >/dev/null 2>&1 && echo test-reproduces
}

work_branch fix-on-a-branch
exit $status
