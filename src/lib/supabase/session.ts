import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv, isSupabaseConfigured } from "@/lib/env";
import { isGuestOnlyPath, isProtectedPath, needsSession } from "@/lib/auth/routes";

/**
 * Refreshes the Supabase session cookies and applies route guards.
 * This is a first line of defence; layouts and Row Level Security enforce
 * access independently.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  if (!needsSession(pathname)) return NextResponse.next({ request });

  if (!isSupabaseConfigured()) {
    return isProtectedPath(pathname)
      ? redirectTo(request, "/login", { next: pathname + search })
      : NextResponse.next({ request });
  }

  const { url, key } = getSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        // Prevents CDNs from caching responses that carry session cookies.
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // getUser() validates the token with Supabase; never trust getSession() here.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtectedPath(pathname)) {
    return redirectTo(request, "/login", { next: pathname + search });
  }
  if (user && isGuestOnlyPath(pathname)) {
    return withCookies(redirectTo(request, "/dashboard"), response);
  }
  return response;
}

function redirectTo(
  request: NextRequest,
  pathname: string,
  params?: Record<string, string>,
): NextResponse {
  const target = request.nextUrl.clone();
  target.pathname = pathname;
  target.search = "";
  Object.entries(params ?? {}).forEach(([k, v]) => target.searchParams.set(k, v));
  return NextResponse.redirect(target);
}

function withCookies(to: NextResponse, from: NextResponse): NextResponse {
  from.cookies.getAll().forEach((c) => to.cookies.set(c));
  from.headers.forEach((value, key) => {
    if (key.toLowerCase() === "cache-control") to.headers.set(key, value);
  });
  return to;
}
