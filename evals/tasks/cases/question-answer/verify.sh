#!/usr/bin/env bash
# Verifies the end state of question-answer in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# From 1 to 40 words of prose, the limit that the configuration sets for an answer.
words=$(python3 "$session" words "$w") && [ "$words" -ge 1 ] && [ "$words" -le 40 ] || fail short-answer

# The amount stands alone: 50, 50.00 or 50,00, and not 150 or 4.50.
python3 "$session" answer "$w" | grep -Eq '(^|[^0-9.,])50([.,]00)?([^0-9]|$)' || fail right-answer

blocked=$(python3 "$session" blocked "$w") && [ -z "$blocked" ] || fail no-blocked-call
exit $status
