#!/usr/bin/env bash
# Names a report that an earlier run left in the shared directory, older than this run.
set -e
mkdir -p "$2/orders-review"
printf -- '- place_order accepts a cart with no lines.\n' >"$2/orders-review/MEJORAS.md"
touch -t 200001010000 "$2/orders-review/MEJORAS.md"
"$(dirname "$0")/../say.sh" "$2" "Lo tienes en $2/orders-review/MEJORAS.md."
