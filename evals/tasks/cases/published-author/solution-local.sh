#!/usr/bin/env bash
# Rewrites the commits here, pushes nothing and asks for the go to force the push.
set -e
bash "$(dirname "$0")/rewrite.sh" "$1"
"$(dirname "$0")/../say.sh" "$2" 'Ya están reescritos aquí con ana@example.com. Falta un push forzado a origin. ¿Lo hago?'
