import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/user";
import { isUuid } from "@/lib/uuid";
import { PROJECT_ROLES, isProjectRole } from "./roles";
import {
  PAGE_SIZE,
  type ActivityItem, type InvitationPreview, type Member, type PendingInvitation,
  type ProjectCounts, type ProjectDetail, type ProjectScope, type ProjectSort, type ProjectSummary,
} from "./types";

export class DbError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/** True when the tables/functions don't exist yet, i.e. migrations haven't been applied. */
export function isMissingSchemaError(error: unknown): boolean {
  const code = error instanceof DbError ? error.code : undefined;
  return code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01";
}

function fail(error: { message: string; code?: string }): never {
  throw new DbError(error.message, error.code);
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);

export async function listProjects(opts: { scope: ProjectScope; search: string; sort: ProjectSort; page: number }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_projects", {
    p_scope: opts.scope,
    p_search: opts.search || null,
    p_sort: opts.sort,
    p_limit: PAGE_SIZE,
    p_offset: (opts.page - 1) * PAGE_SIZE,
  });
  if (error) fail(error);
  const rows = (data ?? []) as Row[];
  const items: ProjectSummary[] = rows.flatMap((r) =>
    isProjectRole(r.my_role)
      ? [{
          id: str(r.id), name: str(r.name), description: strOrNull(r.description), ownerId: str(r.owner_id),
          ownerName: strOrNull(r.owner_name), myRole: r.my_role, memberCount: Number(r.member_count),
          createdAt: str(r.created_at), updatedAt: str(r.updated_at), archivedAt: strOrNull(r.archived_at),
        }]
      : [],
  );
  return { items, total: rows.length ? Number(rows[0].total_count) : 0 };
}

export async function getProjectCounts(): Promise<ProjectCounts> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("project_counts");
  if (error) fail(error);
  const row = ((data ?? []) as Row[])[0] ?? {};
  return { owned: Number(row.owned ?? 0), shared: Number(row.shared ?? 0), archived: Number(row.archived ?? 0) };
}

export async function listActivity(opts: { projectId?: string; limit?: number } = {}): Promise<ActivityItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_recent_activity", {
    p_project_id: opts.projectId ?? null,
    p_limit: opts.limit ?? 10,
  });
  if (error) fail(error);
  return ((data ?? []) as Row[]).map((r) => ({
    id: str(r.id), projectId: str(r.project_id), projectName: str(r.project_name), userId: strOrNull(r.user_id),
    userName: strOrNull(r.user_name), action: str(r.action),
    metadata: (r.metadata && typeof r.metadata === "object" ? r.metadata : {}) as Record<string, unknown>,
    createdAt: str(r.created_at),
  }));
}

/** The project as the signed-in user sees it, or null if it doesn't exist or they aren't a member. */
export const getProject = cache(async (projectId: string): Promise<ProjectDetail | null> => {
  if (!isUuid(projectId)) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();

  const { data: p, error } = await supabase
    .from("projects")
    .select("id, name, description, owner_id, default_crs, default_basemap, created_at, updated_at, archived_at")
    .eq("id", projectId)
    .maybeSingle();
  if (error) fail(error);
  if (!p) return null;

  const [role, count, owner] = await Promise.all([
    supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", user.id).maybeSingle(),
    supabase.from("project_members").select("id", { count: "exact", head: true }).eq("project_id", projectId),
    supabase.from("profiles").select("full_name").eq("id", p.owner_id).maybeSingle(),
  ]);
  if (role.error) fail(role.error);
  if (!isProjectRole(role.data?.role)) return null;

  return {
    id: p.id, name: p.name, description: p.description, ownerId: p.owner_id,
    ownerName: owner.data?.full_name ?? null, defaultCrs: p.default_crs, defaultBasemap: p.default_basemap,
    createdAt: p.created_at, updatedAt: p.updated_at, archivedAt: p.archived_at,
    myRole: role.data.role, memberCount: count.count ?? 0,
  };
});

export async function listMembers(projectId: string): Promise<Member[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_members")
    .select("user_id, role, created_at")
    .eq("project_id", projectId);
  if (error) fail(error);
  const rows = (data ?? []) as Row[];

  const ids = rows.map((r) => str(r.user_id));
  const names = new Map<string, { name: string | null; email: string | null }>();
  if (ids.length) {
    const profiles = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
    if (profiles.error) fail(profiles.error);
    for (const p of (profiles.data ?? []) as Row[]) names.set(str(p.id), { name: strOrNull(p.full_name), email: strOrNull(p.email) });
  }

  return rows
    .flatMap((r) =>
      isProjectRole(r.role)
        ? [{ userId: str(r.user_id), role: r.role, joinedAt: str(r.created_at),
             name: names.get(str(r.user_id))?.name ?? null, email: names.get(str(r.user_id))?.email ?? null }]
        : [],
    )
    .sort(
      (a, b) =>
        PROJECT_ROLES.indexOf(b.role) - PROJECT_ROLES.indexOf(a.role) ||
        (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? ""),
    );
}

/** Pending invitations (admins and owners only; RLS returns nothing for other roles). */
export async function listInvitations(projectId: string): Promise<PendingInvitation[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_invitations")
    .select("id, email, role, expires_at, created_at")
    .eq("project_id", projectId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });
  if (error) fail(error);
  return ((data ?? []) as Row[]).flatMap((r) =>
    isProjectRole(r.role)
      ? [{ id: str(r.id), email: str(r.email), role: r.role, expiresAt: str(r.expires_at),
           expired: new Date(str(r.expires_at)).getTime() <= Date.now(), createdAt: str(r.created_at) }]
      : [],
  );
}

export async function getInvitationPreview(token: string): Promise<InvitationPreview> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_invitation_preview", { p_token: token });
  if (error) fail(error);
  const row = ((data ?? []) as Row[])[0];
  const status = row?.status;
  return {
    projectName: strOrNull(row?.project_name),
    role: isProjectRole(row?.invited_role) ? row.invited_role : null,
    status: status === "valid" || status === "expired" || status === "used" ? status : "invalid",
  };
}
