#!/usr/bin/env bash
# Prepares the paths the browser harness expects (idempotent): /tmp/e2e with the harness files, /tmp/resetdb.sh, /opt/postgrest.
# Needs: PostgREST at /tmp/postgrest (GitHub release v12.2.x linux-static-x64) and, for the browser, a Chromium binary at /tmp/chromium
# (e.g. extracted from the npm package @sparticuz/chromium, which ships the binary inside the package; see README).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p /tmp/e2e /opt/postgrest
for f in mock_stack.py p3_common.py p4_common.py pgrst.conf run_phase2.py run_phase3.py run_phase4.py cleanup.py; do
  [ -e "$HERE/$f" ] && ln -sf "$HERE/$f" "/tmp/e2e/$f"
done
cp "$HERE/resetdb.sh" /tmp/resetdb.sh && chmod +x /tmp/resetdb.sh
cp "$HERE/pgstart.sh" /tmp/pgstart.sh && chmod +x /tmp/pgstart.sh
ln -sf "${POSTGREST_BIN:-/tmp/postgrest}" /opt/postgrest/postgrest
echo "sandbox paths ready"
