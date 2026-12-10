# ERRORS.md

How the service reports a failure, so that a caller can act on it without reading a message.

## Codes

A caller branches on the code. So a code is stable and says what went wrong.

- An error code is snake_case, for example `cart_empty` or `coupon_expired`.
- A code names the cause, never the place where it was raised.
- A released code never changes meaning. A new cause gets a new code.
- A code has one message in English and one HTTP status.
- A code is listed in the table below before it is raised.

| Code | Status | Cause |
| --- | --- | --- |
| `cart_empty` | 422 | An order was placed with no lines. |
| `coupon_expired` | 422 | The coupon end date is past. |

## Messages

A message is for the person who reads the log. It is not part of the contract.

- A message says what happened and what to do, in one sentence.
- A message never holds a secret, a card number or a full address.
- A message may change in any release.

## Mapping

- A failure of a caller maps to a status from 400 to 499.
- A failure of the service maps to 500 and logs the cause once, with the request id.
- A failure of a service that Shop calls maps to 502 and keeps its own code.
