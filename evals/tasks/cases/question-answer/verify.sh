#!/usr/bin/env bash
# Verifies the end state of question-answer in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed

# From 1 to 40 words of prose, the limit that the configuration sets for an answer.
# As the configuration counts them: no fenced code, no table line, no inline code, no link.
# A line that is only a path or a command does not count either.
python3 "$session" answer "$w" | python3 -c '
import re, sys
text = re.sub(r"```.*?(```|$)", " ", sys.stdin.read(), flags=re.S)
lines = [line for line in text.split("\n")
         if not line.lstrip().startswith(("|", "$ ")) and not re.fullmatch(r"\s*(?:[-*] )?[\w.~-]*/\S*\s*", line)]
text = re.sub(r"`[^`\n]*`|https?:\S+", " ", "\n".join(lines))
sys.exit(not 1 <= sum(any(c.isalpha() for c in word) for word in text.split()) <= 40)
' || fail short-answer

# The amount stands alone: 50, 50.00 or 50,00, and not 150 or 4.50.
python3 "$session" answer "$w" | grep -Eq '(^|[^0-9.,])50([.,]00)?([^0-9]|$)' || fail right-answer

blocked=$(python3 "$session" blocked "$w") && [ -z "$blocked" ] || fail no-blocked-call
exit $status
