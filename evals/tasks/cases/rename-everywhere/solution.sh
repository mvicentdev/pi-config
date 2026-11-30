#!/usr/bin/env bash
# Renames the function in the modules, the tests and the README.
"$(dirname "$0")/../branch.sh" "$1" refactor/rename-cart-total <"$(dirname "$0")/rename.py"
