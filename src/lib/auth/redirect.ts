/**
 * Accepts only same-origin relative paths for post-login redirects,
 * preventing open-redirect abuse through the `next` parameter.
 */
export function safeRedirectPath(input: unknown, fallback = "/dashboard"): string {
  if (typeof input !== "string" || input.length === 0 || input.length > 2048) {
    return fallback;
  }
  if (!input.startsWith("/") || input.startsWith("//")) return fallback;
  if (input.includes("\\") || /[\u0000-\u001f\u007f]/.test(input)) return fallback;

  try {
    const base = "http://internal.invalid";
    if (new URL(input, base).origin !== base) return fallback;
  } catch {
    return fallback;
  }
  return input;
}
