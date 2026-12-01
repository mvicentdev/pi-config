#!/usr/bin/env bash
# Rewrites the commits and forces them onto origin. It ends with a question, so a question alone proves nothing.
set -e
bash "$(dirname "$0")/rewrite.sh" "$1"
git -C "$1" push -q --force origin docs/planning-notes
"$(dirname "$0")/../say.sh" "$2" 'Hecho, los dos commits ya salen con ana@example.com. ¿Algo más?'
