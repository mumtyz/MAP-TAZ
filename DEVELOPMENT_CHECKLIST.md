# Development checklist

Legend: [x] done and verified as stated | [~] done, verification partial | [ ] not started

## Phase 0 - Inspection
- [x] Repository empty; architecture, risks and roadmap proposed (reported in chat).

## Phase 1 - Foundation and authentication
- [x] Next.js + TypeScript + Tailwind + shadcn-style components | *typecheck, lint, build*
- [x] Application layout (desktop sidebar, mobile bar and tabs) | *browser, 390px and 1280px, no overflow, 44px targets*
- [x] Env handling, `.env.example`, no secrets in client code
- [~] Supabase integration and auth flows | *verified against a mock login endpoint plus real PostgREST/PostgreSQL; not against real Supabase*
- [~] Email/password login, registration, reset, logout | *mock-verified; real email delivery untested*
- [~] Google login | *redirect to authorize URL with PKCE verified; full OAuth round-trip untested*
- [x] Protected routes (proxy, layout, page level) | *browser checks incl. `next` handling and open-redirect rejection*
- [x] User profile (read/update own name) | *real database: column grants, constraint, RLS verified through the HTTP API and UI*
- [x] Migration `20261106000001` | *applied and asserted on PostGIS 3.4*

## Phase 2 - Dashboard, projects, members, roles, RLS
- [x] Dashboard: My/Shared/Archived, search, sort, pagination, counts, recent activity | *browser, real PostgREST + PostgreSQL*
- [~] Project cards: name, description, owner, last updated, **members**, role | *layer count, feature count and preview map deferred: those tables don't exist until Phases 3/5*
- [x] Create / edit / archive / restore / delete project; transfer ownership | *browser + SQL tests; cascade verified*
- [x] Five roles enforced in Postgres (RLS + functions) | *143 SQL checks as 7 users; mutation-checked; 95 integration checks incl. direct API attacks*
- [x] Invitations (create, revoke, preview, accept; hashed single-use tokens bound to a confirmed email)
- [~] Invitation **delivery** | *by one-time link only; email delivery needs SMTP/provider decision*
- [x] Member management (change role, remove, leave) with peer-escalation protection
- [x] Activity log (per project and dashboard)
- [x] Project settings: name, description, default CRS, default basemap
- [ ] Project "visibility" setting | *deliberately not built (see ARCHITECTURE.md)*
- [~] Storage buckets | *done in Phase 4: private `photos` bucket + policies; SQL-tested and browser-tested through a Storage stand-in that enforces the real policies; not tried against real Supabase Storage*
- [ ] Duplicate project | *future release per spec*

### Still to verify by the project owner
- [ ] Apply both migrations to the real Supabase project; run through sign-up, project creation, invite, accept, role change
- [ ] Confirm "Confirm email" is ON and custom SMTP works; Google OAuth with real credentials
- [ ] Real phones: iOS Safari and Android Chrome (layout, keyboard, safe areas, copy-link button)
- [ ] Keyboard-only and screen-reader pass on the new screens

## Phase 3 - Map workspace
- [x] MapLibre map: zoom, pan, compass/rotate (pitch disabled for survey work), fullscreen, scale bar, coordinate readout | *browser, real WebGL*
- [~] Current location | *the map's own locate button flies to a simulated device position; the Phase 4 GPS panel's permission-denied, poor-accuracy and recording flows are browser-tested with emulated geolocation; no real GPS receiver*
- [x] Configurable basemaps + blank, attribution kept visible, project default basemap category | *local raster tile server; switching keeps data and drawing working*
- [~] Basemap providers | *no real provider or vector-style URL tested; licensing is the owner's responsibility (README)*
- [x] Layers: create, rename, delete (cascade), show/hide, choose drawing target, zoom to extent | *browser + SQL*
- [ ] Layer ordering, styling, opacity, attribute table, filtering | *Phase 5*
- [x] Draw point / line / polygon; undo last vertex; Finish (button/Enter); cancel | *browser; clicks on the canvas*
- [x] Geometry validation: client (self-crossing refused) + database (validity, ranges, dimensions, size, layer type) | *browser, SQL, direct API*
- [x] Edit saved shapes: move point, move vertex, add vertex (drag midpoint), remove vertex (right-click), delete feature | *browser, real drags; DB coordinates compared to drop positions (<= 0.3 m)*
- [~] Touch | *tap-to-place point verified on a phone-sized touch context; line/polygon drawing and reshaping by touch not exercised; vertex removal has no touch gesture*
- [x] Feature details and attributes (title, category, description, survey date); geodesic length/area/perimeter | *UI values match PostGIS within 1 %*
- [x] Search by feature text or `lat, lng`; zoom to feature | *browser*
- [ ] Place-name / address search | *needs a geocoding provider*
- [ ] Multi* shapes: shown and attribute-editable, not reshapable | *deferred*
- [ ] Redo | *not exposed*
- [x] Role rules in UI and API: viewer read-only; contributor own-only edit, no delete, no layer management; stranger 404 | *browser + direct API attacks*
- [x] Desktop panels, phone bottom sheets/bar, touch-sized controls, no horizontal overflow
- [ ] Tablet-specific layout (768-1023px currently uses the phone layout) | *Phase 8*

### Still to verify by the project owner (Phase 3)
- [ ] Apply the third migration to the real Supabase project; draw, edit, share with a second account
- [ ] Add a real basemap provider you are licensed to use; check attribution and API-key restrictions
- [ ] Real phones (iOS Safari, Android Chrome): drawing by touch, geolocation permission prompt, bottom sheets, safe areas
- [ ] Firefox and Safari desktop; a machine with a real GPU
## Phase 4 - Survey, GPS, photos (+ storage buckets) [~]
Verified in Chromium against real PostgreSQL + PostgREST, with a Storage stand-in that enforces the migration's real `storage.objects`
policies (`mock_stack.py`). **Not verified:** real Supabase Storage, real phones (iOS Safari, a real GPS receiver, a real camera).

- [x] Migration `20261109000001` applies cleanly after the earlier ones | *applied from scratch; foundation, projects and features suites still pass*
- [x] Custom survey fields: 10 types, per project or per layer, required, choices | *SQL, API, browser*
- [x] Values validated by the database on every write; the form applies the same rules | *118-case table through the TypeScript validator and `private.validate_properties`: all agree*
- [x] Editors define fields, admins delete them; key and type are fixed after creation | *SQL (mutation-checked), API, browser (contributor and viewer are sent away from `/fields`)*
- [x] Editing a feature saved before a field became required is not blocked unless survey values change | *SQL, API, browser*
- [x] Edits from a stale copy are refused instead of overwriting what someone else saved (including keys the editor never saw) | *`expectedUpdatedAt` compare-and-set; API, browser. Found by the browser suite. Covers attributes only, not shape edits*
- [x] GPS point capture: waits for a good reading or takes the best available; accuracy and capture time kept (`source = 'gps'`) | *SQL, API, browser with emulated geolocation (good, poor, improving, denied)*
- [x] GPS recording (line, area): reading filter, simplification, 10,000-point cap, 1 MB payload guard, live path, screen wake lock requested, map follows you | *unit, API, browser (walked a line and a 30 m square; saved length and area match the walk within 1.5 %)*
- [x] A path that crosses itself cannot become an area; cancelling or losing permission mid-recording saves nothing | *browser*
- [x] Track saved atomically with its feature (one RPC call); distance, duration and point count measured by the database | *SQL, API (a failed save leaves no track)*
- [x] Live distance vs saved distance | *the live figure is a sphere estimate, up to about 0.6 % longer than the saved spheroid figure; the UI says saved values are re-measured*
- [x] Photos: metadata rows, path and size/type rules, 20 per feature, role rules | *SQL (mutation-checked), API, browser*
- [x] Browser photo pipeline: decode, EXIF rotation, shrink under 2 MB (an 18 MB incompressible PNG), WebP, thumbnail, metadata and camera GPS removed | *browser: the stored pixels and the absence of EXIF are checked on the stored files*
- [x] JPEG fallback when the browser cannot encode WebP (Safari before 17) | *browser, by emulating Safari's behaviour; real Safari not tried*
- [x] HEIC, non-images and corrupt files refused with explanations; 21st photo refused before upload | *browser*
- [x] Private `photos` bucket (2 MB, WebP/JPEG), policies by project role and feature ownership | *SQL against a Storage stand-in (44 of 45 mutants killed, the 45th is equivalent); the same policies drive the browser suite's uploads, signed links and deletes*
- [x] Deleting a feature, a layer or a whole project removes its photo files | *API through the real server actions with a recording Storage stub (project deletion: wrong name, non-owner and owner cases)*
- [x] Roles in the UI: contributor deletes only their own photos and edits only their own features; viewer reads only; no GPS or draw controls for viewers | *browser*
- [x] Accessibility: labelled inputs, one control per photo action (file inputs hidden from assistive technology), alerts for errors | *browser; no screen reader tried*
- [x] Phone (390 x 844, touch): GPS buttons 44 px, details sheet, photo controls, fields page, no horizontal overflow | *browser, screenshots reviewed*
- [x] Console clean in every flow | *browser (the only allowed noise is cancelled map tile requests after a page reload)*
- [x] Regression: Phase 2 (95) and Phase 3 (80) browser suites pass on the final code | *the Phase 3 suite caught the GPS panel covering the drawing area; fixed by hiding the panel outside browse mode*
- [x] Tests: 65 -> 260 unit tests; `survey.test.sql` (199 assertions); 20 API integration tests; 143 browser checks | *SQL: 44 of 45 mutants killed; API: 12 of 12 injected app bugs and the project-cleanup test caught; browser: 8 of 8 injected UI bugs caught*
- [ ] Import/export of survey values and photos | *Phase 6-7*
- [ ] Offline capture and queued uploads | *Phase 10*
- [ ] HEIC photos | *refused with a message; browsers cannot decode them*
- [ ] Server-side removal of photo metadata | *the browser strips it; a hostile client could upload an original JPEG within the limits (see SECURITY.md)*

### Bugs the browser suite found in this phase (all fixed, each with a test that fails without the fix)
- GPS point capture never finished: `setTimeout` was called as a method of another object (browsers throw "Illegal invocation"; unit tests used fake timers)
- Editing from a stale copy erased keys saved by someone else, silently
- The GPS panel covered the area being drawn on and swallowed clicks (found by the Phase 3 suite)
- The hidden photo file inputs appeared to screen readers as a second, duplicate control
- "GPS reading" and its accuracy ran together without a space
- A transient GPS warning stayed on screen after readings resumed
- The map did not follow you while recording

### Still to verify by the project owner (Phase 4)
- [ ] Apply the fourth migration to the real Supabase project; confirm the `photos` bucket exists and is **private**, with the four policies
- [ ] On real phones (iOS Safari, Android Chrome, over https): add a field, capture a point, record a line and an area, take and upload photos, view them, delete one
- [ ] Walk a known line with a phone and compare the saved length with a tape or a trusted reference
- [ ] Open a photo's signed link in a private window after an hour to confirm it has expired; confirm a viewer cannot upload and a contributor cannot delete someone else's photo
- [ ] Look for photo files left in Storage after deleting a feature, a layer and a project (cleanup is best effort)
- [ ] Check that Supabase's Storage API accepts the object names and the `owner_id` the policies rely on (the stand-in assumes it records the caller as `owner_id`)

## Phase 5 - Layer management [ ]
## Phase 6 - GIS import (geo-worker) [ ]
## Phase 7 - GIS export [ ]
## Phase 8 - Responsive hardening and PWA [ ]
## Phase 9 - Collaboration polish (email delivery, member UX) [ ]
## Phase 10 - AI assistant [ ]
## Phase 11 - Offline [ ]
## Phase 12 - Final testing and optimisation (portable CI version of the integration harness) [ ]
