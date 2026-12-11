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
| `run_phase2.py` | auth, projects, members, roles, invitations, dashboard | 95 |
| `run_phase3.py` | map workspace: layers, drawing, editing, roles, basemaps, geolocation, touch | 80 |
| `run_phase4.py` | survey fields, survey forms, GPS capture and recording, photos (pipeline, Storage, roles), phone layout | 143 |
| `run_api.sh` | Phase 4 through the real server actions (no browser): fields, properties, GPS, photos, conflicts, cleanup | 20 |
| `parity_fields.py` | survey value rules: database vs the shared case table | 118 |
| `storage_mock_selftest.py` | the Storage stand-in (real policies via PostgREST, limits, signed links, removal) | 18 |

Supporting files: `mock_stack.py` (fake login endpoint, JWT minting, PostgREST proxy, **Storage stand-in**), `setup_sandbox.sh`
(creates the paths below), `get_browser.sh` (Chromium from `@sparticuz/chromium`), `resetdb.sh`, `pgstart.sh`.

The Storage stand-in keeps files in memory but forwards every upload, signed-link request and removal to `storage.objects` through
PostgREST **as the signed-in user**, so the migration's real Storage policies decide access, as with the real Storage API. It also
enforces the bucket's 2 MB and WebP/JPEG limits (copied from the migration). It does not prove Supabase's own Storage service.

`p3_common.py` holds shared infrastructure (starts PostgreSQL schema, PostgREST, the mock auth/proxy, a local raster tile
server and `next start`). `cleanup.py` kills stale test servers by scanning `/proc` (do not use `pkill -f` from the same shell).

## Prerequisites

PostgreSQL 16 + PostGIS, the PostgREST binary (`/tmp/postgrest`), Python 3 with `playwright` and Pillow, a Chromium binary (set `CHROMIUM_PATH`; `get_browser.sh` makes one), Node 20+. Run `setup_sandbox.sh` once.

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
