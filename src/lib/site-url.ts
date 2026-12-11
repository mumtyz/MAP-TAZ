import { headers } from "next/headers";

/**
 * Public origin used in auth redirect links (email confirmation, password
 * reset, OAuth). Set NEXT_PUBLIC_SITE_URL in production: falling back to
 * request headers is a convenience for local development only.
 * Supabase additionally checks redirect URLs against its allow-list.
 */
export async function getSiteUrl(): Promise<string> {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL;
  if (fromEnv) return fromEnv.replace(/\/+$/, "");

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
