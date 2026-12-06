import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/user";
import { resolveDisplayName } from "./display";
import { getProfile } from "./queries";

/** Current user + profile + display name, loaded once per request. */
export const getViewer = cache(async () => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const profile = await getProfile(supabase, user.id);
  return { user, profile, name: resolveDisplayName(profile?.full_name, user) };
});

export async function requireViewer() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}
