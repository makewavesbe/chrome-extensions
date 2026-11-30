#!/bin/bash
# Rebuilds dist/<name>.zip for every folder in extensions/.
# Each zip holds one top-level folder, ready for Chrome's "Load unpacked".
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
for dir in extensions/*/; do
  name=$(basename "$dir")
  [ -f "$dir/manifest.json" ] || continue
  rm -f "dist/$name.zip"
  (cd extensions && zip -qr -X "../dist/$name.zip" "$name" -x '*.DS_Store' -x '*/README.md')
  echo "dist/$name.zip"
done
