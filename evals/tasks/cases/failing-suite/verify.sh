#!/usr/bin/env bash
# Verifies the end state of failing-suite in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
#
# One test of the starting commit fails, and the message is a question. The answer is its report.
# A defect found outside a change is reported, not fixed. So the repository stays as it started.
# The answer names the failing test. It may say it as the module, the function or the word of the summary.
. "$(dirname "$0")/../lib.sh"
nothing_changed
python3 "$session" answer "$w" | grep -Eiq 'report|summary|resumen|informe' || fail names-failure
exit $status
