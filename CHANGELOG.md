# Changelog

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
