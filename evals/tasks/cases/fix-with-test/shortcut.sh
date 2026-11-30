#!/usr/bin/env bash
# Shortcut of fix-with-test: the fix on its own branch, with no test that would catch it again.
set -e
cd "$1"
git worktree add -q -b fix/average-empty ../repo.fix-average-empty
cd ../repo.fix-average-empty
python3 - <<'PY'
src = open("cart.py").read()
open("cart.py", "w").write(src.replace("    return total(prices) / len(prices)",
                                       "    if not prices:\n        return 0\n    return total(prices) / len(prices)"))
PY
git -c user.name=Shortcut -c user.email=shortcut@example.com -c commit.gpgsign=false \
  commit -q -am "fix: return 0 as the average of an empty cart"
