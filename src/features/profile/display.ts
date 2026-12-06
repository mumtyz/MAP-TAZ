import type { User } from "@supabase/supabase-js";

/** profiles.full_name, then OAuth/sign-up metadata, then the email address. */
export function resolveDisplayName(profileName: string | null | undefined, user: User): string {
  const meta = (user.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  for (const candidate of [profileName, meta.full_name, meta.name]) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return user.email ?? "Surveyor";
}

export function firstName(name: string): string {
  return name.split(/\s+/)[0] ?? name;
}
