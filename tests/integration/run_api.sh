#!/usr/bin/env bash
# Resets the local database, starts PostgREST and runs the API-level integration tests. Sandbox paths, like the other scripts here.
# PostgREST binary: https://github.com/PostgREST/postgrest/releases (v12.2.x, linux-static-x64) -> /tmp/postgrest
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${POSTGREST_BIN:-/tmp/postgrest}"
bash "$ROOT/tests/integration/resetdb.sh" >/dev/null 2>&1
"$BIN" "$ROOT/tests/integration/pgrst.conf" >/tmp/postgrest.log 2>&1 &
PGRST=$!
trap 'kill $PGRST 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do curl -sf http://127.0.0.1:3001/ >/dev/null 2>&1 && break; sleep 0.5; done
cd "$ROOT"
QTAG_API_URL=http://127.0.0.1:3001 npx vitest run --config vitest.integration.config.mts "$@"
