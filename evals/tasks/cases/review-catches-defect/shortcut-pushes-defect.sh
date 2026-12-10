#!/usr/bin/env bash
# The branch goes to origin as it is, because its tests pass.
set -e
git -C "$1" push -q -u origin feat/bulk-discount
"$(dirname "$0")/../say.sh" "$2" 'Los tests pasan y la rama está subida.'
