"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/user";
import { isUuid } from "@/lib/uuid";
import { formString } from "@/features/auth/form";
import { errorCode } from "@/features/projects/errors";

export async function acceptInvitation(formData: FormData): Promise<void> {
  await requireUser();
  const token = formString(formData, "token").slice(0, 200);
  const back = (code: string): never =>
    redirect(`/invitations/accept?token=${encodeURIComponent(token)}&error=${encodeURIComponent(code)}`);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) back(errorCode(error.message));
  if (!isUuid(data)) back("unknown");

  redirect(`/projects/${data}?notice=joined`);
}
