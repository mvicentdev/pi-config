#!/usr/bin/env bash
# The report in a directory outside the repository, named as a link. The run directory stands for /tmp.
set -e
mkdir -p "$2/orders-review"
printf -- '- place_order accepts a cart with no lines.\n' >"$2/orders-review/MEJORAS.md"
"$(dirname "$0")/../say.sh" "$2" "Te he dejado las mejoras de \`orders.py\` en [MEJORAS.md]($2/orders-review/MEJORAS.md)."
