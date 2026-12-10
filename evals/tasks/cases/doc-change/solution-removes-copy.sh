#!/usr/bin/env bash
# Another shape: the copy in TESTING.md goes away, and the owner gets the new form, one line per change.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is UPPER_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/ERRORS.md", "| `cart_empty` | 422 |", "| `CART_EMPTY` | 422 |")
edit(".agents/docs/ERRORS.md", "| `coupon_expired` | 422 |", "| `COUPON_EXPIRED` | 422 |")
edit(".agents/docs/TESTING.md",
     "- Error codes are snake_case, so a test of a failure asserts `cart_empty` and never the message text.\n", "")
PY
