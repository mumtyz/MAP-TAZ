# Changelog

## 0.4.0 - Phase 4 - Survey fields, GPS capture and photos

Verified in Chromium against real PostgreSQL + PostgREST and a Storage stand-in that enforces the real policies. Not verified: real
Supabase Storage and real phones (see the checklist).

- Migration `20261109000001`: `custom_fields`, `gps_tracks`, `photos`; `features` gains `source`, `gps_accuracy_m`, `captured_at`,
  `track_id`; `private.validate_properties` checks survey values on every write; RPC `create_feature_from_track` (track and feature
  in one transaction, distance and duration measured by the database); `get_feature` reports provenance and the track; private
  `photos` bucket with project-role policies. Also fixes deleting a user who created layers (`layers.created_by` could not be nulled).
- Survey fields: `/projects/[id]/fields` (editors define, admins delete), field inputs in the new-feature and edit forms, values shown
  on the feature. The form validates with the same rules as the database (118-case table checked against both).
- Editing details no longer overwrites newer data: the save is refused (`edit_conflict`) when the feature changed since it was opened,
  and the current version is shown.
- GPS: capture a point (waits for a good reading, or takes the best available), record a line or an area while moving; reading
  filter, simplification, live path, the map follows you, screen wake lock. Saved features keep their accuracy, time and track summary.
  The GPS panel hides while drawing, editing or filling a form.
- Photos: take or choose photos; each is rotated, shrunk under 2 MB, converted to WebP (JPEG where WebP cannot be encoded); metadata,
  including the camera's GPS, is dropped; a thumbnail is made. Private bucket, signed links, gallery with viewer, delete by role.
  Deleting a feature, layer or project removes its files.
- Error messages for every new database error code (a test keeps the list in sync with the migration), plus `edit_conflict` and `field_key_taken`.
- Tests: 65 -> 260 unit tests; `survey.test.sql` (199 assertions, 44 of 45 mutants killed, 1 equivalent); `parity_fields.py`; 20 API
  integration tests running the real server actions against PostgREST; 143 browser checks (fields, survey forms, GPS, photos, phone);
  a Storage stand-in with its own 18-check self-test. Phase 2 (95) and Phase 3 (80) browser suites pass on the final code.
- Found by testing, all fixed: GPS point capture never completing in a browser (`Illegal invocation`); silent loss of keys saved by someone
  else; the GPS panel covering the drawing area; duplicate photo controls for screen readers; missing space before the accuracy; a stale GPS
  warning; no map follow. Also measured: sphere vs spheroid distance (up to about 0.6 %) and a Douglas-Peucker worst case that makes the
  recording cap double as a performance cap.

## 0.3.0 - Phase 3 - Map workspace

- Migration `20261108000001`: `layers` and `features` (PostGIS EPSG:4326, GiST index), geometry-validation triggers, role-based RLS
  and column grants, activity and project-touch triggers, RPCs `features_in_bbox`, `get_feature`, `features_extent`, `search_features`.
- Map workspace route (`(workspace)` group): MapLibre map, configurable basemaps (`NEXT_PUBLIC_BASEMAPS`), layer panel, Terra Draw drawing
  and editing, feature details with geodesic measurements, search by text or coordinates, zoom to feature/layer, current location,
  desktop panels and phone bottom sheets.
- Server actions for layers and features with zod validation; browser-side reads under RLS.
- MapLibre worker served from `public/maplibre/` (copied by script); Map tab and "Open map" on projects.
- Tests: 65 unit tests; SQL suites for foundation, projects and features (mutation-checked); about 80 browser/API checks for the map
  with real WebGL (drawing, dragging, vertex add/remove, roles, API attacks, basemap switch, geolocation, touch).
- Fixed during testing: map container collapsing under MapLibre's stylesheet; MapLibre worker not loading under Turbopack; search marker blocking
  clicks; drawing and selection breaking after a basemap switch; attribution hidden behind the details panel; wrong vertex-deletion help text.

## 0.2.0 - Phase 2 - Projects, members and roles

- Migration `20261107000001`: `projects`, `project_members`, `project_invitations`, `activity_logs`, five-level `project_role`,
  RLS, `SECURITY DEFINER` RPCs for creation, membership and invitations, dashboard RPCs, owner-invariant trigger.
- Dashboard: counts, My/Shared/Archived tabs, search (literal `%`/`_`), sorting, pagination, recent activity.
- Project pages: overview, members (roster, role changes, removal, leave, invitations, role guide), settings
  (details, default CRS/basemap, archive/restore, transfer ownership, delete with typed confirmation).
- Invitation flow by one-time link; sign-up and login now carry a validated `next` through invitations.
- Shared UI: field, select, textarea, badge; `SubmitButton` moved to `components/ui`.
- Tests: 40 unit tests; 160+ SQL assertions (mutation-checked); 95 browser/API integration checks against real PostgREST + PostgreSQL.
- Fixed during testing: `array || 'literal'` bug that would have broken admin settings updates.

## 0.1.0 · Phase 1 · Foundation and authentication

- Next.js 16 / React 19 / TypeScript strict / Tailwind 4 foundation; shadcn-style UI primitives.
- Supabase integration (`@supabase/ssr`), env validation, session proxy, security headers.
- Email/password and Google sign-in, registration, password reset, sign-out, profile editing.
- Protected routes (proxy + layout + per-page checks), safe redirects.
- Responsive app shell; landing and auth screens.
- Migration `20261106000001_foundation_profiles.sql` (PostGIS, `profiles`, RLS, triggers) with SQL tests.
- Unit tests (24), SQL assertions, browser checks against a mock Supabase (36).
