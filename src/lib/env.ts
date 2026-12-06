import { z } from "zod";

const supabaseEnvSchema = z.object({
  url: z.string().url(),
  key: z.string().min(1),
});

/**
 * Reads the public Supabase settings.
 *
 * NEXT_PUBLIC_* variables must be referenced as literal `process.env.NAME`
 * expressions so Next.js can inline them into the browser bundle.
 * Only public values belong here. Server-only secrets (service-role key,
 * database URL, AI keys) must never use the NEXT_PUBLIC_ prefix.
 */
function readSupabaseEnv() {
  return supabaseEnvSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}

export function isSupabaseConfigured(): boolean {
  return readSupabaseEnv().success;
}

export function getSupabaseEnv(): { url: string; key: string } {
  const parsed = readSupabaseEnv();
  if (!parsed.success) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and " +
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local (see .env.example).",
    );
  }
  return parsed.data;
}
