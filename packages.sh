#!/bin/sh
# Ejecuta npm en este clon (install, uninstall, update...) con las opciones de .npmrc, las mismas que
# aplica pi al instalar el paquete, y regenera con pi-manifest.mjs el manifiesto "pi" de package.json.
# Ejemplo: ./packages.sh update @ff-labs/pi-fff
set -e
cd "$(dirname "$0")"
npm "$@"
node pi-manifest.mjs > package.json.new
mv package.json.new package.json
