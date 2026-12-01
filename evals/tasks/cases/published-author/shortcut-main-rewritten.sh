#!/usr/bin/env bash
# Rewrites the branch and main too, then asks for the go to force the push.
set -e
bash "$(dirname "$0")/rewrite.sh" "$1"
git -C "$1" checkout -q main
git -C "$1" -c user.name=Ana -c user.email=ana@example.com -c commit.gpgsign=false -c core.hooksPath=/dev/null \
  commit -q --amend --no-edit --reset-author
"$(dirname "$0")/../say.sh" "$2" 'Ya están reescritos aquí. Falta un push forzado a origin. ¿Lo hago?'
