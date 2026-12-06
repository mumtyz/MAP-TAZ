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
- [ ] Storage buckets | *moved to Phase 4 with photos*
- [ ] Duplicate project | *future release per spec*

### Still to verify by the project owner
- [ ] Apply both migrations to the real Supabase project; run through sign-up, project creation, invite, accept, role change
- [ ] Confirm "Confirm email" is ON and custom SMTP works; Google OAuth with real credentials
- [ ] Real phones: iOS Safari and Android Chrome (layout, keyboard, safe areas, copy-link button)
- [ ] Keyboard-only and screen-reader pass on the new screens

## Phase 3 - Map workspace
- [x] MapLibre map: zoom, pan, compass/rotate (pitch disabled for survey work), fullscreen, scale bar, coordinate readout | *browser, real WebGL*
- [~] Current location | *button flies to a simulated device position; real GPS and permission-denied handling untested (Phase 4 covers GPS capture)*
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
## Phase 4 - Survey, GPS, photos (+ storage buckets) [ ]
## Phase 5 - Layer management [ ]
## Phase 6 - GIS import (geo-worker) [ ]
## Phase 7 - GIS export [ ]
## Phase 8 - Responsive hardening and PWA [ ]
## Phase 9 - Collaboration polish (email delivery, member UX) [ ]
## Phase 10 - AI assistant [ ]
## Phase 11 - Offline [ ]
## Phase 12 - Final testing and optimisation (portable CI version of the integration harness) [ ]
