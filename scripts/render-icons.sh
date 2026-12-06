#!/usr/bin/env bash
# Renders the app icon (`web/icon.svg`) into the PNG files of the manifest and of iOS.
# Needs `rsvg-convert` (librsvg). Run it after a change to the icon and commit the PNG files.
set -euo pipefail
cd "$(dirname "$0")/../web"
rsvg-convert -w 192 -h 192 icon.svg -o public/icon-192.png
rsvg-convert -w 512 -h 512 icon.svg -o public/icon-512.png
rsvg-convert -w 180 -h 180 icon.svg -o public/apple-touch-icon.png
