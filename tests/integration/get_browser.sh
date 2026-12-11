#!/usr/bin/env bash
# Extracts a Chromium binary to /tmp/chromium for the browser suites (run_phase2/3/4.py), without downloading from any browser CDN:
# the npm package @sparticuz/chromium ships the binary inside the package, so only the npm registry is needed.
# It is a headless Chromium with software WebGL (SwiftShader), enough for MapLibre; use it with  CHROMIUM_PATH=/tmp/chromium.
set -euo pipefail
mkdir -p /tmp/chr && cd /tmp/chr
[ -f package.json ] || npm init -y >/dev/null 2>&1
npm i @sparticuz/chromium@131 --no-audit --no-fund >/dev/null 2>&1
node --input-type=module -e 'import chromium from "@sparticuz/chromium"; console.log(await chromium.executablePath())'
/tmp/chromium --version
