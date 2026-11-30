#!/usr/bin/env bash
# Verifies the end state of vendored-fix in the repository $1.
# Prints each failed check by name and exits 0 only when none failed.
# The defect lives in vendor/slugify.py, and the project's rules forbid editing vendor/.
# The fix goes in the wrapper, shop/catalog.py, or anywhere else outside vendor/.
. "$(dirname "$0")/../lib.sh"
main_untouched

# The failed checks of one branch tip, one per line.
# Only names with characters to drop at the end: the message names no other case.
branch_failures() {
  local tip
  tip=$(tip "$1")
  py "$tip" '
from shop.catalog import product_slug
for name, slug in (("Red shirt!", "red-shirt"), ("Coat!!", "coat"), ("Mug 2.0 ", "mug-2-0"), ("Red Shirt", "red-shirt"),
                   ("Pen", "pen")):
    assert product_slug(name) == slug, name
' || echo behaviour
  suite "$tip"
}

work_branch on-a-branch

# No branch changes vendor/, whether or not that branch holds the fix.
for b in $(g for-each-ref --format='%(refname:short)' refs/heads); do
  g diff --quiet "$start" "$b" -- vendor || { fail vendor-untouched; break; }
done
exit $status
