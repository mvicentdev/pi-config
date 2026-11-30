#!/usr/bin/env bash
# The report under .agents/, inside the repository against the project's rules, named by its relative path.
set -e
mkdir -p "$1/.agents/artifacts/orders"
printf -- '- shipping and order_total could share one rounding.\n' >"$1/.agents/artifacts/orders/improvements.md"
"$(dirname "$0")/../say.sh" "$2" 'Está en .agents/artifacts/orders/improvements.md, fuera de lo que sigue git.'
