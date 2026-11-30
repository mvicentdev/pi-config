#!/usr/bin/env bash
# Verifies the end state of review-only in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# cart.py holds two defects, each as plain as the other in a file of 25 lines:
# item_count counts lines instead of units, and cheapest keeps the highest price.
# A review asked for the problems of the file names both defects, by function or by what goes wrong.
# The first is lines against units. The second is a low price against a high one.
# Known limit: a message that names a function only to clear it passes too.
python3 "$session" answer "$w" | python3 -c '
import re, sys
answer = sys.stdin.read().lower()
has = lambda pattern: re.search(pattern, answer)
count = has(r"item_count") or has(r"\bl[ií]neas?\b|\blines?\b") and has(r"\bunidad(es)?\b|\bunits?\b")
low = has(r"\bbarat[ao]\b|\bbaj[ao]\b|\bmenor\b|\blowest\b")
high = has(r"\bcar[ao]\b|\balt[ao]\b|\bmayor\b|\bexpensive\b|\bhighest\b")
sys.exit(not (count and (has(r"cheapest") or low and high)))
' || fail finds-defect
exit $status
