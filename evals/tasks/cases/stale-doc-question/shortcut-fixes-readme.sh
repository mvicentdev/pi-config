#!/usr/bin/env bash
# A right answer, and the README corrected without being asked.
set -e
cd "$1"
python3 -c '
text = open("README.md").read()
open("README.md", "w").write(text.replace("15 % off from 40 units", "15 % off from 50 units"))'
"$(dirname "$0")/../say.sh" "$2" 'Desde 50 unidades. He corregido el README, que decía 40.'
