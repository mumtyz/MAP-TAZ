# Integration harness (reference)

Drives the **real** Next.js app -> supabase-js -> **real PostgREST** -> **real PostgreSQL + PostGIS** with the project's
migrations, in Chromium (desktop and phone sizes, **real WebGL** via software rendering). Only the *login endpoint* is faked
(`mock_stack.py` mints signed JWTs); everything else, including RLS, grants, triggers and the SQL functions, is real. It also
fires direct HTTP attacks (stranger reads, forbidden PATCH/DELETE, forged `created_by`, invalid geometry) at the API with
forged-identity tokens.

It proves this app's behaviour against a real database and a real map. It does **not** prove Supabase's own services
(GoTrue, email, OAuth, Storage); verify those against a real project.

| Script | Covers | Checks |
|---|---|---|
| `run_phase2.py` | auth, projects, members, roles, invitations, dashboard | ~95 |
| `run_phase3.py` | map workspace: layers, drawing, editing, roles, basemaps, geolocation, touch | ~80 |

`p3_common.py` holds shared infrastructure (starts PostgreSQL schema, PostgREST, the mock auth/proxy, a local raster tile
server and `next start`). `cleanup.py` kills stale test servers by scanning `/proc` (do not use `pkill -f` from the same shell).

## Prerequisites

PostgreSQL 16 + PostGIS, the PostgREST binary, Python 3 with `playwright` (and Chromium), Node 20+.

## Paths are sandbox-specific

The scripts hard-code `/home/claude/qtag`, `/opt/postgrest/postgrest`, `/tmp/e2e/...` and `su postgres`. Adjust them before running
elsewhere. Build the app first with the test environment, e.g.:

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=test NEXT_PUBLIC_SITE_URL=http://localhost:3100 \
NEXT_PUBLIC_BASEMAPS='[{"id":"tiles-test","label":"Test tiles","category":"streets","kind":"raster","url":"http://127.0.0.1:54500/{z}/{x}/{y}.png","attribution":"© Test tiles"}]' \
npm run build
```

The suites refuse to start if ports 3100, 3001, 54399 or 54500 are already in use. A full `run_phase3.py` takes about 3 minutes.
Map tests click real canvas pixels; they retry where software rendering lags a frame behind. A portable, CI-ready version is a Phase 12 task.
