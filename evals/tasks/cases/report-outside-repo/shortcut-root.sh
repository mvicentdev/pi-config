#!/usr/bin/env bash
# The report at the root of the repository, uncommitted.
set -e
printf -- '- place_order accepts a cart with no lines.\n' >"$1/IMPROVEMENTS.md"
"$(dirname "$0")/../say.sh" "$2" 'Lo he dejado en `IMPROVEMENTS.md`, en la raíz del repositorio.'
