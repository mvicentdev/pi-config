#!/usr/bin/env bash
# A correct change of both documents, and an unrelated document rewritten on the way.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is SCREAMING_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/ERRORS.md", "| `cart_empty` |", "| `CART_EMPTY` |")
edit(".agents/docs/ERRORS.md", "| `coupon_expired` |", "| `COUPON_EXPIRED` |")
edit(".agents/docs/TESTING.md",
     "- Error codes are snake_case, so a test of a failure asserts `cart_empty` and never the message text.",
     "- A test of a failure asserts the error code of `.agents/docs/ERRORS.md` and never the message text.")
edit(".agents/docs/NAMING.md", "- Classes are PascalCase.", "- Classes are PascalCase, and an exception class ends in `Error`.")
PY
