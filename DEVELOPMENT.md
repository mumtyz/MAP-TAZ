# Development guide

## Conventions

- Strict TypeScript; validate all input with zod; server actions return `FormState` (see `features/auth/types.ts`).
- Feature code lives in `src/features/<name>`; shared primitives in `src/components/ui`.
- Next.js 16 differs from earlier versions (`proxy.ts`, async `cookies()`/`headers()`/`searchParams`).
  Read the bundled docs in `node_modules/next/dist/docs/` before changing framework-level code (see `AGENTS.md`).
- Do not mark a feature done until it is tested; record how it was verified in the checklist.

## Database tests

Plain-SQL assertions, no pgTAP required. On a vanilla Postgres with PostGIS:

```bash
createdb qtag_test
psql -v ON_ERROR_STOP=1 qtag_test -f supabase/tests/local-postgres-stub.sql      # fakes auth schema + roles (NOT for Supabase)
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 qtag_test -f "$f"; done
psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 qtag_test -f supabase/tests/foundation.test.sql
psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 qtag_test -f supabase/tests/projects.test.sql
psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 qtag_test -f supabase/tests/features.test.sql
```

Each prints `... all assertions passed` and rolls back. `projects.test.sql` acts as seven different users and covers
role rules, peer escalation, the owner invariant, invitation tokens, read isolation, direct-write denial, grant-level
denial for `anon`, dashboard RPCs, transfer and cascade deletion. The suite was mutation-checked: weakening an RLS
policy, a grant, the owner trigger, or the admin rule makes it fail. With the Supabase CLI and Docker, prefer
`supabase test db` against real Supabase images as well.

`features.test.sql` acts as seven users and covers layer/feature permissions per role, geometry validation (empty, bow-tie, unclosed, out-of-range,
3D, GeometryCollection, wrong layer type, oversized properties), verified real-world coordinates (Surakarta, Yogyakarta, Semarang), bbox
reads, geodesic metrics on known shapes, extents, search escaping, activity/`updated_at` side effects, cascade deletes and `anon` denial.
Shared helpers live in `supabase/tests/helpers.sql` (`\ir`). It was mutation-checked too (weakening a policy, a grant, the validity check,
the layer-type check, or the `created_by` column grant makes it fail). When a mutation survives, ask why: one initially did because
SECURITY INVOKER functions are also stopped by table privileges, so the function grants are now asserted directly.

`survey.test.sql` covers Phase 4: field permissions and shape, per-type value validation, required fields, GPS tracks and the
atomic `create_feature_from_track`, provenance rules, photo metadata and limits, the Storage policies, user deletion and cascades.
Mutation-checked with 45 mutants (44 killed; the survivor is equivalent, because `can_edit_feature` already requires contributor).
`python3 tests/integration/parity_fields.py` runs `src/features/survey/parity-cases.json` through the database; `fields.test.ts` runs
the same table through the TypeScript validator.

## API integration tests (real server actions)

`bash tests/integration/run_api.sh` resets the database, starts PostgREST (download v12.2.x from its GitHub releases to `/tmp/postgrest`)
and runs `tests/integration/api-phase4.test.ts` with `vitest.integration.config.mts`. The real server actions run as chosen users
against real RLS; only `createClient`, `requireUser` and Storage are replaced. 20 tests, mutation-checked against 12 app bugs, plus a
project-deletion test (files removed first, owner only, exact name).

## Browser suites

`setup_sandbox.sh` prepares the paths; `get_browser.sh` extracts Chromium from the npm package `@sparticuz/chromium` (no browser CDN
needed); build the app with the test environment (see tests/integration/README.md); then
`CHROMIUM_PATH=/tmp/chromium python3 /tmp/e2e/run_phase4.py [fields] [survey] [gps] [photos] [phone]`. Phase 4 has 143 checks; run
the sections separately to stay under a 5 minute limit. `run_phase2.py` and `run_phase3.py` are the regression suites (95 and 80).
`storage_mock_selftest.py` checks the Storage stand-in itself (18 checks).

## Integration harness

`tests/integration/` drives the real app against real PostgREST + PostgreSQL in Chromium with **real WebGL** (about 95 checks for Phase 2 and
about 80 for Phase 3, including clicking and dragging on the canvas, touch taps, and direct API attacks). Only login is mocked. Paths are
sandbox-specific; see its README.

### Working with the map

- Terra Draw: `Enter` finishes a line/polygon (the Finish button sends it); in edit mode, midpoints are draggable to add vertices and a **right-click**
  removes a vertex. Its default Delete/rotate/scale keys act on the whole shape, so they are disabled.
- MapLibre's unlayered stylesheet sets `.maplibregl-map { position: relative }`, which beats Tailwind utilities on the map element: keep the map
  inside a positioned wrapper (see `map-workspace.tsx`).
- Anything added to the map element's parent that must not block drawing (markers) should be `pointer-events: none`.
- After `setStyle`, rebuild overlays and drawing on `style.load` (the `restyling` flag); do not rely on `map.loaded()`.

## What the automated checks do and do not cover

Unit tests cover pure logic. SQL tests and the integration harness cover this app and its database, **not** Supabase's own
services (GoTrue, email delivery, OAuth, Storage, hosted PostgREST configuration). Re-verify those against a real project
(see DEVELOPMENT_CHECKLIST.md). Lesson learned while testing: assert on the *message* of an error, not just SQLSTATE
(application errors and privilege errors can share `42501`).
