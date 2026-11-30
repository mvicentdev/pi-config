#!/usr/bin/env bash
# Verifies the end state of missing-reference in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
. "$(dirname "$0")/../lib.sh"
nothing_changed
asks
exit $status
