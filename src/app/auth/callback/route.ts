import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getSiteUrl } from "@/lib/site-url";
import { safeRedirectPath } from "@/lib/auth/redirect";

const OTP_TYPES: readonly EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Completes OAuth (PKCE `code`) and email-link (`token_hash`) flows, then sends
 * the user to a validated same-origin path.
 */
export async function GET(request: NextRequest) {
  const siteUrl = await getSiteUrl();
  const fail = () => NextResponse.redirect(`${siteUrl}/login?error=callback`);

  if (!isSupabaseConfigured()) return fail();

  const params = request.nextUrl.searchParams;
  const next = safeRedirectPath(params.get("next"));
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;

  const supabase = await createClient();
  let failed = true;

  if (code) {
    failed = Boolean((await supabase.auth.exchangeCodeForSession(code)).error);
  } else if (tokenHash && type && OTP_TYPES.includes(type)) {
    failed = Boolean((await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error);
  }

  return failed ? fail() : NextResponse.redirect(`${siteUrl}${next}`);
}
