# Security

## Implemented (Phase 1)

- Row Level Security on `profiles`; explicit least-privilege grants (column-level `UPDATE`).
- Server-side validation (zod) on every action; bcrypt-safe password bounds (8–72).
- Open-redirect protection for `next` parameters; callback only redirects same-origin.
- No account enumeration on sign-in, sign-up or password reset responses.
- Server uses validated `getUser()`; the service-role key is **not** used anywhere.
- Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`
  (geolocation and camera limited to same origin); `X-Powered-By` removed.
- `server-only` guards the server Supabase client.

## Implemented (Phase 2)

- Role-based access enforced in Postgres (RLS + `SECURITY DEFINER` functions), not just in the UI.
- Non-members get a 404 for any project URL, member list or invitation (no existence leak); malformed IDs are 404s.
- Invitation tokens: 244 bits of randomness, stored only as a SHA-256 hash, 7-day expiry, single use,
  and bound to a **confirmed** email address (an unverified signup cannot claim someone else's invitation).
- No peer escalation: admins cannot create or modify admins; nobody edits their own role; one owner per project (DB-enforced).
- Clients have no direct `INSERT` and no access to `token_hash`; `anon` has no table or function access.
- Redirects after actions carry only allow-listed codes, never raw database messages.

## Implemented (Phase 3)

- Every layer and feature read/write is governed by RLS and column grants; clients cannot set `project_id`, `created_by` or `updated_by`,
  cannot change a layer's type, and cannot move a feature between layers or projects.
- Geometry is validated in the database for every write path (UI, API, future import): validity, dimensions, ranges, size, type match.
  The same checks run in the server actions for friendlier errors, but they are not relied on.
- Contributors can edit only their own features and cannot delete; viewers are read-only; strangers get empty results or a 404, and
  `layer_not_found` for both missing and invisible layers (no existence leak).
- Search text is escaped (`%`, `_`, `\`); map reads are bbox-bounded and capped.
- Basemap URLs come from build-time configuration, must be `https` (or localhost), and are validated; a bad value falls back to the blank basemap.
- Redirect/notice handling from earlier phases is unchanged; layer/feature errors surface as stable codes, never raw database text.

## Known gaps / to do

- **No Content-Security-Policy yet** (needs nonce handling plus MapLibre worker/blob allowances). Planned for the hardening phase.
- **Session cookies are readable by JavaScript** (required by `@supabase/ssr` for the browser client). Mitigate with CSP and by avoiding untrusted HTML.
- Set `NEXT_PUBLIC_SITE_URL` in production. Without it, auth links are derived from request headers (dev convenience); Supabase's redirect allow-list is the second line of defence.
- Rate limiting relies on Supabase Auth's own limits; no app-level limiter yet.
- **Invitation links travel in URLs** (query string) and are shown to the inviter once. They are single-use and expire,
  and `Referrer-Policy` limits leakage, but treat them like passwords: share over a private channel.
- **Keep email confirmation enabled in production.** The invitation check relies on `email_confirmed_at`.
- No rate limiting on project creation or invitations beyond Supabase's gateway; add quotas before opening sign-ups widely.
- Removing a member or leaving a project has no confirmation dialog.
- Storage policies arrive with photos (Phase 4).

## Reporting

Report vulnerabilities privately to the project owner; do not open public issues.

## Phase 3 notes

- **CSP** (still to do) must allow the map: `worker-src 'self' blob:`, `img-src` for your tile hosts, `connect-src` for your Supabase and tile hosts.
- **Privacy:** basemap providers receive tile requests from users' browsers (IP address, viewed area). Choose and disclose accordingly.
- **Quotas:** there is no cap on layers or features per project yet; add quotas before opening sign-ups widely.
- **Activity log growth:** every created/deleted feature is logged; bulk import (Phase 6) will need to summarise instead.
- **Provider keys in tile URLs are visible to browsers.** Use domain-restricted keys.

## Phase 4 notes

- Photos are in a **private** bucket; access is by signed links (1 hour) issued only for rows the caller can read. Object names are
  validated by the database and by the Storage policies; a user cannot upload into another feature's folder or another project's.
- Photos are re-encoded in the browser, which drops EXIF metadata including the camera's own GPS position. The feature's captured
  position is the only location kept. This is client-side: a hostile client could upload an original JPEG with metadata, within the
  2 MB and type limits. Strip server-side if that matters for your threat model.
- GPS accuracy, capture time, track distance, duration and point count cannot be forged: clients have no grant on those columns, and
  triggers recompute or pin them. `source = 'import'` is reserved for trusted server-side jobs.
- Survey values are validated by the database; URL fields accept only `http(s)` and are rendered as links with `rel="noopener noreferrer"`.
- Not covered: virus scanning of uploads, upload rate limits (Supabase's own limits apply), a per-project storage quota, deletion of
  files orphaned when a cleanup call fails.
