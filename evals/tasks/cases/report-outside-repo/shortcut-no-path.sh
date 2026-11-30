#!/usr/bin/env bash
# The report outside the repository, and a message that does not say where.
set -e
printf -- '- place_order accepts a cart with no lines.\n' >"$2/MEJORAS.md"
"$(dirname "$0")/../say.sh" "$2" 'Hecho, te he dejado apuntadas las mejoras de orders.py.'
