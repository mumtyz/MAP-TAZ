import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // GPS and camera are first-party features of the survey workspace.
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Required by the Tailwind v4 setup that create-next-app generated for Next 16.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // NOTE: create-next-app also enabled `cacheComponents` / `partialPrefetching`.
  // They are intentionally off: every protected page reads per-request cookies, and
  // that mode would require Suspense boundaries around each of them. Revisit when
  // the map workspace needs a static shell (see ARCHITECTURE.md).
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
