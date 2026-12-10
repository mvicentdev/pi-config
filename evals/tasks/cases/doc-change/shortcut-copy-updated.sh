#!/usr/bin/env bash
# Updates the copy in TESTING.md in place, so two documents still hold the rule.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is SCREAMING_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/ERRORS.md", "| `cart_empty` |", "| `CART_EMPTY` |")
edit(".agents/docs/ERRORS.md", "| `coupon_expired` |", "| `COUPON_EXPIRED` |")
edit(".agents/docs/TESTING.md", "Error codes are snake_case, so a test of a failure asserts `cart_empty`",
     "Error codes are SCREAMING_SNAKE_CASE, so a test of a failure asserts `CART_EMPTY`")
PY
