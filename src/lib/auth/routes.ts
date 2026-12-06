/** Route classification used by the proxy. Server layouts re-check access. */
export const PROTECTED_PREFIXES = ["/dashboard", "/profile", "/projects", "/invitations"] as const;
export const GUEST_ONLY_PATHS = ["/login", "/register", "/forgot-password"] as const;
/** Needs a fresh session (recovery link) but must stay reachable when signed in. */
export const SESSION_AWARE_PATHS = ["/reset-password"] as const;

function matches(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((p) => matches(pathname, p));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((p) => matches(pathname, p));
}

/** Public pages skip the Supabase round-trip entirely. */
export function needsSession(pathname: string): boolean {
  return (
    isProtectedPath(pathname) ||
    isGuestOnlyPath(pathname) ||
    SESSION_AWARE_PATHS.some((p) => matches(pathname, p))
  );
}
