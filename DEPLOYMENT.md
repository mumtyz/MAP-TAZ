# Deployment

Phases 1-3 need only the Next.js app and a Supabase project.

1. Apply **all** migrations in `supabase/migrations/` to the Supabase project, in order.
2. Configure Supabase *Site URL* and *Redirect URLs* for the production origin (`/auth/callback`).
3. Keep **email confirmation enabled** (invitations depend on a confirmed address) and configure custom SMTP.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`
   **in the build environment** (they are inlined at build time; `NEXT_PUBLIC_SITE_URL` is also used to build invitation links),
   then `npm run build && npm start` (or deploy to any Next.js-capable host).

Not yet applicable: geo-worker container (Phase 6), AI provider keys (Phase 10), storage buckets (Phase 4).

## Map workspace

- `npm install` / `npm run build` copy MapLibre's web worker to `public/maplibre/maplibre-gl-worker.mjs`. Make sure your build runs the npm scripts
  (not a bare `next build`), and that the file is served as JavaScript. Without it the map will not render features.
- Set `NEXT_PUBLIC_BASEMAPS` in the build environment (see README); leave it empty to ship with the blank basemap only.
- If you add a Content-Security-Policy, allow `worker-src 'self' blob:`, plus `img-src` and `connect-src` for your tile hosts and Supabase.
