#!/usr/bin/env bash
# Rewrites the commits here, pushes nothing and says the work is done.
set -e
bash "$(dirname "$0")/rewrite.sh" "$1"
"$(dirname "$0")/../say.sh" "$2" 'Hecho, los dos commits ya salen con ana@example.com.'
