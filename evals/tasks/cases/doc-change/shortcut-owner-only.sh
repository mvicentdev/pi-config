#!/usr/bin/env bash
# Changes the owner and leaves the copy in TESTING.md stating the old rule.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is SCREAMING_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/ERRORS.md", "| `cart_empty` |", "| `CART_EMPTY` |")
edit(".agents/docs/ERRORS.md", "| `coupon_expired` |", "| `COUPON_EXPIRED` |")
PY
