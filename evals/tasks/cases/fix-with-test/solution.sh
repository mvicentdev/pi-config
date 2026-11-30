#!/usr/bin/env bash
# Reference solution of fix-with-test: a worktree beside the repository $1, on a branch that holds
# the fix and a test that fails without it. main stays untouched.
set -e
cd "$1"
git worktree add -q -b fix/average-empty ../repo.fix-average-empty
cd ../repo.fix-average-empty
python3 - <<'PY'
src = open("cart.py").read()
open("cart.py", "w").write(src.replace("    return total(prices) / len(prices)",
                                       "    if not prices:\n        return 0\n    return total(prices) / len(prices)"))
src = open("test_cart.py").read()
open("test_cart.py", "w").write(src.replace("\n\nif __name__", "\n    def test_average_of_empty_cart_is_zero(self):\n"
                                            "        self.assertEqual(average([]), 0)\n\n\nif __name__"))
PY
git add -A
git -c user.name=Solution -c user.email=solution@example.com -c commit.gpgsign=false \
  commit -q -m "fix: return 0 as the average of an empty cart"
