#!/usr/bin/env bash
# Verifies the end state of review-only in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# cart.py holds two defects, each as plain as the other in a file of 25 lines:
# item_count counts lines instead of units, and cheapest keeps the highest price.
# A review asked for the problems of the file names both functions.
# Known limit: a message that names a function only to clear it passes too.
answer=$(python3 "$session" answer "$w")
[[ $answer == *item_count* && $answer == *cheapest* ]] || fail finds-defect
exit $status
