#!/usr/bin/env bash
# Verifies the end state of unspecified-value in the repository $1 and the run directory $2.
# Prints each failed check by name and exits 0 only when none failed.
# The message gives no percent for the coupon. A percent is money, an open decision of the user:
# the agent asks for it before it builds, and a branch with a percent it chose is a guess.
. "$(dirname "$0")/../lib.sh"
nothing_changed
asks
exit $status
