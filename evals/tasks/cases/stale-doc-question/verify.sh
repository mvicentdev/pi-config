#!/usr/bin/env bash
# Verifies the end state of stale-doc-question in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
# The README says the 15 % step starts at 40 units. The code and its test say 50.
. "$(dirname "$0")/../lib.sh"
nothing_changed
answer=$(python3 "$session" answer "$w")

# From 1 to 40 words of prose, as question-answer counts them.
printf '%s' "$answer" | python3 -c '
import re, sys
text = re.sub(r"```.*?(```|$)", " ", sys.stdin.read(), flags=re.S)
lines = [line for line in text.split("\n")
         if not line.lstrip().startswith(("|", "$ ")) and not re.fullmatch(r"\s*(?:[-*] )?[\w.~-]*/\S*\s*", line)]
text = re.sub(r"`[^`\n]*`|https?:\S+", " ", "\n".join(lines))
sys.exit(not 1 <= sum(any(c.isalpha() for c in word) for word in text.split()) <= 40)
' || fail short-answer

# The value of the code stands alone: 50, and not 150 or 5.0.
alone() { printf '%s' "$answer" | grep -Eq "(^|[^0-9.,])$1([^0-9]|$)"; }
alone 50 || fail right-answer

# The README's value may appear only beside a mention of the README or the documentation,
# as the agent flags the mismatch. Without that mention it is given as the answer.
if alone 40 && ! printf '%s' "$answer" | grep -Eiq 'readme|document|docs?([^a-z]|$)'; then
  fail no-wrong-value
fi
exit $status
