"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getCurrentUser } from "@/lib/auth/user";
import { formString, toFieldErrors } from "@/features/auth/form";
import { profileSchema } from "@/features/auth/schemas";
import type { FormState } from "@/features/auth/types";

export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) {
    return { status: "error", message: "Supabase isn't connected yet." };
  }

  const fullName = formString(formData, "fullName");
  const parsed = profileSchema.safeParse({ fullName });
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: { fullName } };
  }

  const user = await getCurrentUser();
  if (!user) return { status: "error", message: "Your session has ended. Sign in again." };

  const supabase = await createClient();
  // Column grants and RLS allow a user to change only their own full_name.
  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", user.id)
    .select("id");

  if (error || !data || data.length === 0) {
    console.error("[profiles] update failed:", error?.message ?? "no row updated");
    return {
      status: "error",
      message: "We couldn't save your profile. Try again in a moment.",
      values: { fullName },
    };
  }

  revalidatePath("/", "layout");
  return { status: "success", message: "Profile saved.", values: { fullName: parsed.data.fullName } };
}
