import type { SupabaseClient } from "@supabase/supabase-js";

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
};

/**
 * Reads the signed-in user's own profile row (RLS limits this to that row).
 * Returns null if the row or table is missing so the app still renders before
 * the database migration has been applied.
 */
export async function getProfile(supabase: SupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, avatar_url")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("[profiles] read failed:", error.message);
    return null;
  }
  return data as Profile | null;
}
