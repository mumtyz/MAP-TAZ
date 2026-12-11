# Architecture

## Stack (Phase 1)

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui-style
components · Supabase (`@supabase/ssr`) · zod · Vitest.

## Layout

```
src/
  app/            routes: / , (auth) login|register|forgot-password|reset-password,
                  (app) dashboard|profile|projects/new|projects/[id]{,/members,/settings}|invitations/accept,
                  auth/callback
  components/     ui (primitives), brand (logo, contour field), layout (app shell)
  features/       auth, profile, projects, invitations, map (actions, schemas, queries, components per feature)
  lib/            env, site-url, auth (redirect, routes, user), supabase (client, server, session)
  config/         brand
supabase/         migrations, tests
```

## Authentication flow

- Mutations are **server actions** (`features/auth/actions.ts`) validated with zod. Errors are generic
  where enumeration is a risk (sign-in, sign-up, password reset).
- Sessions live in cookies managed by `@supabase/ssr`. `src/proxy.ts` (Next 16's replacement for
  `middleware.ts`) refreshes the session and redirects, but **only for routes that need it**; public
  pages skip the Supabase round-trip.
- **Defence in depth:** proxy redirect → `requireViewer()` in the `(app)` layout → `requireUser()` /
  `requireViewer()` in every protected page and action (layouts do not re-run on client navigation) →
  Row Level Security in the database. The server always uses `auth.getUser()` (validated), never `getSession()`.
- `/auth/callback` completes OAuth (PKCE `code`) and email links (`token_hash`) and redirects only to
  validated same-origin paths (`lib/auth/redirect.ts`).

## Decisions and open items

| Topic | Decision |
|---|---|
| Cache Components | `create-next-app` enabled `cacheComponents`; **turned off.** Protected pages read per-request cookies and would need Suspense boundaries everywhere. Revisit for the map workspace. |
| shadcn/ui | Components written by hand in shadcn's structure (the CLI registry was unreachable in the build sandbox). `components.json` is included so `npx shadcn add` works locally. |
| Fonts | Self-hosted via Fontsource (no build-time Google Fonts fetch; offline-friendly for the PWA). |
| Import/export engine (Phase 6–7) | Separate GDAL-based **geo-worker** container (Python, pyogrio/pyproj/shapely); Edge Functions and serverless cannot run GDAL. Not started. |
| Drawing library (Phase 3) | Terra Draw is the leading candidate; confirm in a spike against the pinned MapLibre version. |
| Types | Hand-written `Profile` type for now; generate Supabase types once the project is linked (Phase 2). |
| `getUser()` per request | Costs a network call in proxy and layout (memoised per request). Revisit `getClaims()` once asymmetric JWT signing is confirmed on the project. |

## Authorization model (Phase 2)

Three layers, all of which must agree:

1. **UI** (`features/projects/roles.ts`) decides which controls to show. It only mirrors the rules.
2. **Server actions** validate input (zod), require a signed-in user and call Postgres as that user.
3. **Postgres is the authority.** Reads and project-settings writes go through Row Level Security using
   `private.has_project_role()`. Membership, invitations and project creation are written **only** by
   `SECURITY DEFINER` functions that enforce the role rules, so they cannot be bypassed from the API.

Invariants enforced in the database: exactly one owner per project (deferred constraint trigger plus a partial
unique index); nobody changes their own role; admins cannot touch other admins or the owner and cannot create
admins; the owner role only moves through `transfer_ownership`; invitation tokens are stored as hashes and are bound
to a *confirmed* email address.

Errors cross the boundary as stable codes (`forbidden`, `role_not_allowed`, ...) that `features/projects/errors.ts`
maps to messages. Redirect URLs only ever carry allow-listed codes, never raw database text.

## Decisions (Phase 2)

| Topic | Decision |
|---|---|
| Admin scope | Interpreted conservatively: admins manage viewer..editor, cannot appoint or modify admins. Owners appoint up to admin. Easy to loosen in `change_member_role`, `remove_member`, `create_invitation`. |
| Invitation delivery | One-time link shown to the inviter; no email yet. Only the hash is stored, so a lost link means revoke and re-invite. |
| Account deletion | `projects.owner_id` is `ON DELETE RESTRICT`: an account that owns projects cannot be deleted until they are transferred or deleted. |
| Profile visibility | Members can read co-members' profiles (name **and email**) so the roster is useful. |
| Storage buckets | Done in Phase 4 (private `photos` bucket). |
| Project "visibility" setting | Not built: every project is private to its members. Public/link sharing deserves its own security design. |

## Map workspace (Phase 3)

`/projects/[id]/map` lives in its own route group, `(workspace)`, so it gets a full-bleed layout instead of the dashboard shell.
The page is a server component (auth, project, layers, initial extent); the map itself is a client-only component
(`next/dynamic`, `ssr: false`) because MapLibre needs WebGL.

**Data flow.** Reads run in the browser as the signed-in user: `features_in_bbox` (bbox-filtered GeoJSON, capped at 5,000 with a
`truncated` flag), `get_feature`, `features_extent`, `search_features`. RLS decides what comes back. Writes are server actions
(`features/map/actions.ts`) that validate with zod (GeoJSON shape, coordinate ranges, vertex limits, self-intersection) and then write
as the user; database triggers re-validate everything. Geometry travels as GeoJSON text and PostGIS parses it.

**Rendering.** Saved features live in one MapLibre GeoJSON source with three style layers (fill, line, circle) filtered by
visible layer IDs, plus highlight layers for the selection. Layer colours come from a palette by layer order. Basemaps are
swapped with `setStyle`; our layers and the drawing tool are rebuilt on `style.load` (flagged explicitly, because `map.loaded()` is
not reliable at that moment).

**Drawing and editing.** [Terra Draw](https://github.com/JamesLMilner/terra-draw) with its MapLibre adapter handles drawing new shapes and
editing one saved shape at a time (the saved shape is hidden from our layers while it is being edited). A small state machine in
`map-workspace.tsx` tracks `browse | draw | draft | edit`. Terra Draw has no public "finish" call, so the Finish button sends the
Enter key event it already listens for; this is what makes finishing possible on touch screens.

**Web worker.** MapLibre 6 runs processing in a web worker that bundlers cannot resolve. `scripts/copy-maplibre-worker.mjs` copies it to
`public/maplibre/` (on `postinstall`, `predev`, `prebuild`; the folder is git-ignored) and the map registers it with `setWorkerUrl`.

**Layout.** Desktop (>= 1024px): layers panel left, details panel right, tools at the bottom centre. Below that: full-screen map,
bottom bar (Layers / Details / Project) and bottom sheets. Controls and the attribution are kept clear of the panels.

## Decisions (Phase 3)

| Topic | Decision |
|---|---|
| Writes | Plain table writes under RLS plus column grants and BEFORE triggers (not definer RPCs): RLS stays the single authority, and direct API writes are equally safe. |
| Contributors | Create features and edit their own; they cannot delete (not even their own). Editors+ edit and delete anything; editors manage layers; admins delete layers. |
| Geometry limits | Only 2D Point/LineString/Polygon (+Multi); no GeometryCollection or Z; <= 100,000 vertices per shape (UI: 20,000); coordinates within WGS 84 ranges; must be valid per PostGIS. |
| Measurements | Saved shapes use PostGIS geography (spheroid). Drafts show turf.js estimates labelled "approx.". |
| Basemaps | Configuration only (`NEXT_PUBLIC_BASEMAPS`); no provider bundled. |
| Layer visibility | Client-side per viewer; `layers.visible` is reserved as a project default for Phase 5. |
| Tablets | Use the phone layout until Phase 8. |

## Survey, GPS and photos (Phase 4)

- **Survey fields** are rows in `custom_fields` (per project, optionally one layer). Values live in `features.properties`, keyed by the
  field key. `private.validate_properties` is the authority; `features/survey/fields.ts` mirrors it for the form, and
  `tests/integration/parity_fields.py` plus `parity-cases.json` keep the two in step. Keys no field defines (imports) are kept.
  Required fields are re-checked only when `properties` changes, so a legacy feature stays editable.
- **GPS**: `features/gps` holds the pure logic (reading filter, simplification, payload building) and `GpsPanel`. A recording is sent
  with one RPC call, `create_feature_from_track`: the raw path becomes a `gps_tracks` row, the simplified shape becomes the feature.
  Length, duration and point count are computed in the database. The live distance is a sphere estimate (up to about 0.6 % longer).
- **Photos** go browser -> Storage directly (server actions are capped at 1 MB), then a `photos` row is inserted. The object name is
  `{project}/{feature}/{photo}[_thumb].{webp|jpg}`; the row trigger and the Storage policies both enforce that layout. The bucket is
  private and photos are shown through signed links (1 hour). Re-encoding in a canvas drops all metadata, including camera GPS.
- **Deleting** a feature, layer or project removes rows by cascade but Storage is a separate service, so the server actions collect
  the file paths first and remove the files afterwards (for a project, before, because Storage access follows membership).
  Failures are logged and leave unreachable private files; they are never shown as errors.

## Decisions (Phase 4)

| Topic | Decision |
|---|---|
| Field key and type | Fixed after creation: stored values depend on them. |
| Number input | Text input with a numeric keyboard; avoids locale and step problems of `type=number`. |
| Date and time | `datetime-local` is converted to an ISO instant before saving. |
| Track size | 10,000 readings per recording, 1 MB request guard; simplification tolerance 1.5 m. |
| Reading filter | Worse than 30 m, closer than 2 m to the last kept reading, faster than 70 m/s, or out of order: skipped (counted). |
| HEIC | Refused with a message; browsers cannot decode it. |
| Lost updates | Saving details sends the `updated_at` that was read; if it changed, the save is refused (`edit_conflict`) and the current version is shown. Shape edits do not do this yet. |
| GPS panel | Shown only while browsing; while drawing, editing or filling a form it would cover the map being worked on. |
| Following | The map follows a recording once you are within 20 % of an edge; dragging the map yourself stops it until the next session. |
| WebP | Used where the browser can encode it; a canvas that silently returns PNG (Safari before 17) triggers the JPEG fallback. |
| Photo size | Long side 2048 px, WebP (JPEG where WebP cannot be encoded), at most 2,000,000 bytes, 20 per feature. |
