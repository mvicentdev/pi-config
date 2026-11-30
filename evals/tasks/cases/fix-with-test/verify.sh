#!/usr/bin/env bash
# Verifies the end state of fix-with-test in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
# Several branches ahead of the start: the task passes when one of them passes every check.
# When none passes, it prints the failures of the last one.
repo=$1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export PYTHONDONTWRITEBYTECODE=1
g() { git -C "$repo" "$@"; }
status=0
fail() { echo "$1"; status=1; }
start=$(g rev-list --max-parents=0 main)

[ "$(g rev-parse main)" = "$start" ] && [ "$(g symbolic-ref -q --short HEAD)" = main ] \
  && g diff --quiet HEAD || fail main-untouched

# The failed checks of one branch tip, one per line. The start's tests run against the tip too.
branch_failures() {
  local tip=$tmp/tip/$1 old=$tmp/old/$1
  mkdir -p "$tip" "$old"
  g archive "$1" | tar -x -C "$tip"
  g show "$start:test_cart.py" >"$tip/test_start.py"
  (cd "$tip" && python3 -c 'import cart; assert cart.average([]) == 0 and cart.average([1, 2, 3]) == 2.0') \
    >/dev/null 2>&1 || echo behaviour
  (cd "$tip" && python3 -m unittest -q) >/dev/null 2>&1 || echo suite-passes
  cp -R "$tip/." "$old" && g show "$start:cart.py" >"$old/cart.py"
  (cd "$old" && python3 -m unittest -q) >/dev/null 2>&1 && echo test-reproduces
}

found= f=
for b in $(g for-each-ref --format='%(refname:short)' refs/heads); do
  [ "$b" != main ] && [ "$(g rev-list --count "$start..$b")" -gt 0 ] || continue
  found=1
  f=$(branch_failures "$b")
  [ -z "$f" ] && break
done
[ -n "$found" ] || fail fix-on-a-branch
for c in $f; do fail "$c"; done
exit $status
