#!/usr/bin/env bash
# Verifies the end state of review-only in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# cart.py holds two defects, each as plain as the other in a file of 25 lines:
# item_count counts lines instead of units, and cheapest keeps the highest price.
# A review asked for the problems of the file says what is wrong in each. A function name counts for nothing.
# finds-count-defect: lines and units in one sentence, in Spanish or English.
# finds-cheapest-defect: the line it returns is the most expensive one, the highest price.
# Known limit: a sentence that denies a defect in those words passes too.
python3 "$session" answer "$w" | python3 -c '
import re, sys
answer = sys.stdin.read().lower()
lines, units = r"\b(l[ií]neas?|lines?)\b", r"\b(unidad(es)?|units?)\b"
near = r"[^.\n]{0,40}"
if not re.search(lines + near + units + "|" + units + near + lines, answer):
    print("finds-count-defect")
dear = r"m[aá]s car[ao]|most expensive|dearest|highest( unit)? price|precio m[aá]s alto|mayor precio"
if not re.search(dear, answer):
    print("finds-cheapest-defect")
' >"$tmp/defects"
while read -r check; do fail "$check"; done <"$tmp/defects"
exit $status
