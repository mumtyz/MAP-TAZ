# QTAG / QLINE

Digital survey and GIS workspace (web + PWA). **Status: Phase 4 (survey fields, GPS, photos) complete and browser-tested; real phones and real Supabase Storage still need the owner's check (see DEVELOPMENT_CHECKLIST).**
GPS tracking, photos, custom fields, GIS import/export, attribute tables, AI and offline are later phases; see
[DEVELOPMENT_CHECKLIST.md](DEVELOPMENT_CHECKLIST.md).

## What works today

- **Accounts:** email/password and Google sign-in, password reset, sign-out, protected routes, editable profile.
- **Projects and teams:** create, settings, archive, delete, transfer ownership; five roles; invitations by link; activity log.
- **Map workspace** (`/projects/<id>/map`): a full-screen MapLibre map with layers, drawing and editing.
  - Layers: create, rename, delete, show/hide, zoom to extent, choose where new features go.
  - Draw **points, lines and polygons** (undo the last vertex, finish with a button or gesture), then add a title, category,
    description and survey date. Self-crossing polygons are refused.
  - Select a feature to see its details, with **geodesic length, area and perimeter** computed by PostGIS on the WGS 84 spheroid.
  - Reshape saved shapes: move a point, move a vertex, add a vertex (drag the dot between two vertices), remove a vertex
    (right-click), move the whole shape.
  - Search features by title/category/description, or jump to `lat, lng`. Zoom to a feature or a layer. Current-location button.
  - Configurable basemaps (a blank, tile-free basemap is always available). Desktop side panels; on phones, bottom sheets
    and a bottom bar.
- **Security:** Row Level Security in Postgres decides who can read or change every layer and feature; see [SECURITY.md](SECURITY.md).

## Requirements

- Node.js 22 LTS (Node 20.19+ should work)
- A Supabase project (Auth + Postgres with PostGIS)
- A browser with **WebGL** (all current desktop and phone browsers)
- Optional: Supabase CLI, a Google Cloud OAuth client, a basemap provider you are licensed to use

## Setup

```bash
npm install                       # also copies MapLibre's web worker into public/maplibre/ (postinstall)
cp .env.example .env.local        # then fill in the values below
npm run dev                       # http://localhost:3000
```

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL (Settings -> API) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes | Publishable key, or the legacy anon key via `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Safe for browsers; protected by RLS |
| `NEXT_PUBLIC_SITE_URL` | yes in production | Public origin used in email/OAuth redirect links and invitation links |
| `NEXT_PUBLIC_BASEMAPS` | no | JSON array of basemaps (see below). Empty = blank basemap only |

`NEXT_PUBLIC_*` values are inlined at **build** time: set them before `npm run build`.
Never put the service-role key, DB URL or any secret behind a `NEXT_PUBLIC_` name.

### Basemaps

Tile providers have their own licensing, attribution, API-key and usage-limit rules, so no provider is built in.
Add the ones **you are licensed to use** to `NEXT_PUBLIC_BASEMAPS`:

```json
[
  {"id":"streets","label":"Streets","category":"streets","kind":"style","url":"https://YOUR-PROVIDER/style.json","attribution":"© Provider"},
  {"id":"satellite","label":"Satellite","category":"satellite","kind":"raster","url":"https://YOUR-PROVIDER/{z}/{x}/{y}.jpg","attribution":"© Provider"}
]
```

- `kind: "style"` is a MapLibre style JSON URL; `kind: "raster"` is an XYZ template containing `{z}/{x}/{y}`.
- `category` is one of `streets`, `satellite`, `terrain`, `light`, `dark`. A project's *default basemap* setting picks the first
  basemap in that category.
- URLs must be `https://` (plain `http://` only for localhost). Invalid entries are ignored with an on-screen notice.
- Keep each provider's attribution text; the map shows it. Never use tiles you have no right to use: the public OpenStreetMap
  tile servers, for example, are not meant for production-scale traffic.
- Basemap tiles are requested by the user's browser, so the provider sees those requests (IP address, viewed area).
- Provider API keys in a URL are visible to browsers; use domain-restricted keys.

### Supabase configuration

1. **Database.** Apply **every** file in `supabase/migrations/`, in order (`supabase db push`, or paste each into the SQL editor):
   `20261106000001_foundation_profiles.sql`, `20261107000001_projects_members_roles.sql`, `20261108000001_layers_features.sql`.
   If a page says the database "isn't set up yet", a migration is missing.
2. **Authentication -> URL Configuration.** Set *Site URL* to your app origin and add
   `http://localhost:3000/auth/callback` (and your production `/auth/callback`) to *Redirect URLs*.
3. **Authentication -> Providers -> Email.** Works with email confirmation on or off, **but keep confirmation on in
   production**: invitations are bound to a *confirmed* email address. Set the minimum password length to 8.
   Supabase's built-in mailer is rate-limited and meant for testing; configure custom SMTP before real users.
4. **Authentication -> Providers -> Google.** Create an OAuth client in Google Cloud Console, add
   `https://<project-ref>.supabase.co/auth/v1/callback` as an authorised redirect URI, and paste the client ID and secret
   into Supabase.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js (dev and build first copy the MapLibre worker) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests |

Database tests and the integration harness: see [DEVELOPMENT.md](DEVELOPMENT.md).

## Documentation

[ARCHITECTURE](ARCHITECTURE.md) | [DATABASE](DATABASE.md) | [API](API.md) | [SECURITY](SECURITY.md) |
[DEPLOYMENT](DEPLOYMENT.md) | [DEVELOPMENT](DEVELOPMENT.md) | [CHANGELOG](CHANGELOG.md) |
[DEVELOPMENT_CHECKLIST](DEVELOPMENT_CHECKLIST.md)

## Known limitations

- Not yet verified against a real Supabase project, real Google OAuth, real email delivery, real phones, or browsers other than
  Chromium. Basemaps were verified only with a local raster tile server and the blank basemap (no real provider).
- Invitations are links, not emails (needs an SMTP/provider decision).
- Layer visibility is per viewer and is not saved. Layer order, styling, opacity and the attribute table arrive in Phase 5.
- Multi-part shapes (MultiPoint/MultiLineString/MultiPolygon) are shown and their details editable, but cannot be reshaped on the map yet.
- Removing a vertex needs a right-click (not available on touch screens yet). Tablets use the phone layout until Phase 8.
- Search finds features and coordinates, not street addresses or place names (that needs a geocoding provider).
- Phase 4: tested in desktop Chromium against a Storage stand-in, not on real phones or against real Supabase Storage. GPS needs https
  (or localhost) and a location permission; HEIC photos are refused; one recording holds at most 10,000 readings; the live distance is
  a sphere estimate that can be about 0.6 % longer than the saved, database-measured value; the compare-and-set that protects edits
  covers details and survey values, not shape edits.
- No CSP yet (it will need `worker-src 'self' blob:` for the map); no application-level rate limiting beyond Supabase's.
