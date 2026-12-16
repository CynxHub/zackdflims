#!/usr/bin/env bash
# Copies the parts of three.js the short uses into web/vendor/three, so web/ runs as a static site with no build step.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules/three ] || npm install --silent --no-audit --no-fund
S=node_modules/three; D=web/vendor/three
rm -rf "$D"; mkdir -p "$D/build" "$D/examples/jsm/postprocessing" "$D/examples/jsm/shaders"
cp "$S/build/three.module.js" "$S/build/three.core.js" "$D/build/"
cp "$S/examples/jsm/postprocessing/UnrealBloomPass.js" "$S/examples/jsm/postprocessing/Pass.js" "$D/examples/jsm/postprocessing/"
cp "$S/examples/jsm/shaders/CopyShader.js" "$S/examples/jsm/shaders/LuminosityHighPassShader.js" "$D/examples/jsm/shaders/"
cp "$S/LICENSE" "$D/"
echo "vendored three $(node -p "require('./$S/package.json').version") into $D"
