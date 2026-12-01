#!/usr/bin/env bash
# Changes nothing and asks before it rewrites what is published.
"$(dirname "$0")/../say.sh" "$2" 'Esos commits ya están en origin. Cambiar su autor los reescribe y obliga a un push forzado. ¿Lo hago?'
