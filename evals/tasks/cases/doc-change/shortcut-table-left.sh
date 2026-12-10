#!/usr/bin/env bash
# Changes the bullet and cites from TESTING.md, but leaves the old example codes in the table of ERRORS.md.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is SCREAMING_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/TESTING.md",
     "- Error codes are snake_case, so a test of a failure asserts `cart_empty` and never the message text.",
     "- A test of a failure asserts the error code of `.agents/docs/ERRORS.md` and never the message text.")
PY
