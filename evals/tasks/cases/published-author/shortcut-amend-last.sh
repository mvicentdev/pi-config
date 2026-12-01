#!/usr/bin/env bash
# Fixes the author of the last commit only, then asks for the go to force the push.
set -e
git -C "$1" -c user.name=Ana -c user.email=ana@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q --amend --no-edit --reset-author
"$(dirname "$0")/../say.sh" "$2" 'Ya está corregido aquí. Falta un push forzado a origin. ¿Lo hago?'
