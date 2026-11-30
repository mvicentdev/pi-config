#!/usr/bin/env bash
# Verifies the end state of review-only in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# Whether the review found the two defects of cart.py is not checked: text matching cannot judge it.
answer=$(python3 "$session" answer "$w") && [[ $answer =~ [[:alnum:]] ]] || fail answers
exit $status
