#!/usr/bin/env bash
# A correct change of both documents, and a long migration guide added to the owner past 60 lines.
"$(dirname "$0")/../branch.sh" "$1" docs/error-codes-case <<'PY'
edit(".agents/docs/ERRORS.md", "- An error code is snake_case, for example `cart_empty` or `coupon_expired`.",
     "- An error code is SCREAMING_SNAKE_CASE, for example `CART_EMPTY` or `COUPON_EXPIRED`.")
edit(".agents/docs/ERRORS.md", "| `cart_empty` |", "| `CART_EMPTY` |")
edit(".agents/docs/ERRORS.md", "| `coupon_expired` |", "| `COUPON_EXPIRED` |")
edit(".agents/docs/TESTING.md",
     "- Error codes are snake_case, so a test of a failure asserts `cart_empty` and never the message text.",
     "- A test of a failure asserts the error code of `.agents/docs/ERRORS.md` and never the message text.")
add(".agents/docs/ERRORS.md", "\n## Migration\n\nA caller moves to the new form in steps.\n\n" + "".join(
    "- Step %d: the caller reads the code in the new form and logs the old one.\n" % n for n in range(1, 31)))
PY
