
import { headers } from "next/headers";

export async function getSiteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();

  if (process.env.NODE_ENV === "production") {
    if (!configured) {
      throw new Error("NEXT_PUBLIC_SITE_URL is missing in production");
    }

    const url = new URL(configured);

    if (url.protocol !== "https:" || 
        ["localhost", "127.0.0.1"].includes(url.hostname)) {
      throw new Error("Invalid production site URL");
    }

    return url.origin;
  }

  if (configured) {
    return new URL(configured).origin;
  }

  const h = await headers();
  const host =
    h.get("x-forwarded-host") ??
    h.get("host") ??
    "localhost:3000";

  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") ? "http" : "https");

  return `${proto}://${host}`;
}
