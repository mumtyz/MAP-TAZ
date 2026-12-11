"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/user";
import { getSiteUrl } from "@/lib/site-url";
import { isUuid } from "@/lib/uuid";
import { formString, toFieldErrors } from "@/features/auth/form";
import { listPhotoPaths, removePhotoObjects } from "@/features/photos/server";
import type { FormState } from "@/features/auth/types";
import { errorCode, friendlyError } from "./errors";
import { getProject } from "./queries";
import { isProjectRole } from "./roles";
import { createProjectSchema, inviteSchema, projectSettingsSchema } from "./schemas";

const FORBIDDEN: FormState = { status: "error", message: friendlyError("forbidden") };

/** Redirect back to a project tab carrying an allow-listed notice or error code. */
function go(projectId: string, tab: "members" | "settings", param: "notice" | "error", value: string): never {
  redirect(`/projects/${projectId}/${tab}?${param}=${encodeURIComponent(value)}`);
}

// --------------------------------------------------------------------------- projects

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const values = { name: formString(formData, "name"), description: formString(formData, "description") };
  const parsed = createProjectSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_project", {
    p_name: parsed.data.name,
    p_description: parsed.data.description || null,
  });
  if (error || !isUuid(data)) {
    return { status: "error", message: friendlyError(error?.message, "We couldn't create the project. Try again."), values };
  }
  revalidatePath("/dashboard");
  redirect(`/projects/${data}`);
}

export async function updateProjectSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const values = {
    projectId: formString(formData, "projectId"),
    name: formString(formData, "name"),
    description: formString(formData, "description"),
    defaultCrs: formString(formData, "defaultCrs"),
    defaultBasemap: formString(formData, "defaultBasemap"),
  };
  const parsed = projectSettingsSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  const supabase = await createClient();
  // RLS lets only admins and owners update; column grants limit which fields.
  const { data, error } = await supabase
    .from("projects")
    .update({
      name: parsed.data.name,
      description: parsed.data.description || null,
      default_crs: parsed.data.defaultCrs,
      default_basemap: parsed.data.defaultBasemap || null,
    })
    .eq("id", parsed.data.projectId)
    .select("id");
  if (error || !data?.length) return { ...FORBIDDEN, values };

  revalidatePath(`/projects/${parsed.data.projectId}`, "layout");
  return { status: "success", message: "Settings saved.", values };
}

export async function setProjectArchived(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const archive = formString(formData, "archive") === "true";
  if (!isUuid(projectId)) return FORBIDDEN;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", projectId)
    .select("id");
  if (error || !data?.length) return FORBIDDEN;

  revalidatePath(`/projects/${projectId}`, "layout");
  revalidatePath("/dashboard");
  return { status: "success", message: archive ? "Project archived." : "Project restored." };
}

export async function deleteProject(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const typed = formString(formData, "confirmName").trim();
  const project = await getProject(projectId);
  if (!project || project.myRole !== "owner") return FORBIDDEN;
  if (typed !== project.name) {
    return { status: "error", fieldErrors: { confirmName: ["Type the project name exactly to confirm."] } };
  }

  const supabase = await createClient();
  // Photo files go first: Storage access follows project membership, which disappears with the project.
  // The owner check and name confirmation above have already passed, so the delete below is expected to succeed.
  await removePhotoObjects(supabase, await listPhotoPaths(supabase, { projectId }).catch(() => [] as string[]));
  const { data, error } = await supabase.from("projects").delete().eq("id", projectId).select("id");
  if (error || !data?.length) return FORBIDDEN;

  revalidatePath("/dashboard");
  redirect("/dashboard?notice=project_deleted");
}

export async function transferOwnership(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const newOwnerId = formString(formData, "newOwnerId");
  if (!isUuid(projectId)) redirect("/dashboard");
  if (!isUuid(newOwnerId)) go(projectId, "settings", "error", "invalid_request");
  if (formString(formData, "confirm") !== "on") go(projectId, "settings", "error", "confirm_required");

  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_ownership", { p_project_id: projectId, p_new_owner_id: newOwnerId });
  if (error) go(projectId, "settings", "error", errorCode(error.message));

  revalidatePath(`/projects/${projectId}`, "layout");
  go(projectId, "settings", "notice", "ownership_transferred");
}

// --------------------------------------------------------------------------- members

export async function changeMemberRole(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const userId = formString(formData, "userId");
  const role = formString(formData, "role");
  if (!isUuid(projectId)) redirect("/dashboard");
  if (!isUuid(userId) || !isProjectRole(role)) go(projectId, "members", "error", "invalid_request");

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_member_role", { p_project_id: projectId, p_user_id: userId, p_role: role });
  if (error) go(projectId, "members", "error", errorCode(error.message));

  revalidatePath(`/projects/${projectId}`, "layout");
  go(projectId, "members", "notice", "role_updated");
}

export async function removeMember(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const userId = formString(formData, "userId");
  if (!isUuid(projectId)) redirect("/dashboard");
  if (!isUuid(userId)) go(projectId, "members", "error", "invalid_request");

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_member", { p_project_id: projectId, p_user_id: userId });
  if (error) go(projectId, "members", "error", errorCode(error.message));

  revalidatePath(`/projects/${projectId}`, "layout");
  go(projectId, "members", "notice", "member_removed");
}

export async function leaveProject(formData: FormData): Promise<void> {
  const user = await requireUser();
  const projectId = formString(formData, "projectId");
  if (!isUuid(projectId)) redirect("/dashboard");

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_member", { p_project_id: projectId, p_user_id: user.id });
  if (error) go(projectId, "members", "error", errorCode(error.message));

  revalidatePath("/dashboard");
  redirect("/dashboard?notice=left_project");
}

// --------------------------------------------------------------------------- invitations

/**
 * Creates an invitation and returns a one-time link. Email delivery is not wired up yet:
 * the inviter shares the link. Only a hash of the token is stored, so it cannot be shown again.
 */
export async function inviteMember(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const values = {
    projectId: formString(formData, "projectId"),
    email: formString(formData, "email"),
    role: formString(formData, "role"),
  };
  const parsed = inviteSchema.safeParse(values);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: { email: values.email, role: values.role } };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_invitation", {
    p_project_id: parsed.data.projectId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
  if (error || typeof data !== "string") {
    return { status: "error", message: friendlyError(error?.message), values: { email: values.email, role: values.role } };
  }

  const link = `${await getSiteUrl()}/invitations/accept?token=${encodeURIComponent(data)}`;
  revalidatePath(`/projects/${parsed.data.projectId}/members`);
  return {
    status: "success",
    message: `Invitation created for ${parsed.data.email}. Send them this link: it works once, expires in 7 days, and can't be shown again.`,
    values: { inviteLink: link },
  };
}

export async function revokeInvitation(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = formString(formData, "projectId");
  const invitationId = formString(formData, "invitationId");
  if (!isUuid(projectId)) redirect("/dashboard");
  if (!isUuid(invitationId)) go(projectId, "members", "error", "invalid_request");

  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_invitation", { p_invitation_id: invitationId });
  if (error) go(projectId, "members", "error", errorCode(error.message));

  revalidatePath(`/projects/${projectId}/members`);
  go(projectId, "members", "notice", "invitation_revoked");
}
