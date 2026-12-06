import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

/**
 * Validated current user (token checked with Supabase), memoised per request.
 * Call requireUser() in every protected page/action: layouts do not re-run on
 * client-side navigations, so a layout check alone is not sufficient.
 */
export const getCurrentUser = cache(async () => {
  // Per-user data must never be prerendered, even when Supabase is unconfigured
  // (which would otherwise bake a static redirect into the build).
  await connection();
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
