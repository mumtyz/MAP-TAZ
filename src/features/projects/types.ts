import type { ProjectRole } from "./roles";

export const SCOPES = ["all", "owned", "shared", "archived"] as const;
export type ProjectScope = (typeof SCOPES)[number];
export const SORTS = ["updated", "name", "created"] as const;
export type ProjectSort = (typeof SORTS)[number];
export const PAGE_SIZE = 12;

export const SCOPE_LABELS: Record<ProjectScope, string> = {
  all: "All", owned: "My projects", shared: "Shared with me", archived: "Archived",
};
export const SORT_LABELS: Record<ProjectSort, string> = {
  updated: "Recently updated", name: "Name (A–Z)", created: "Newest first",
};

export const parseScope = (v: unknown): ProjectScope =>
  (SCOPES as readonly string[]).includes(String(v)) ? (v as ProjectScope) : "all";
export const parseSort = (v: unknown): ProjectSort =>
  (SORTS as readonly string[]).includes(String(v)) ? (v as ProjectSort) : "updated";
export const parsePage = (v: unknown): number => {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
};
export const parseSearch = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 100) : "");

export type ProjectSummary = {
  id: string; name: string; description: string | null; ownerId: string; ownerName: string | null;
  myRole: ProjectRole; memberCount: number; createdAt: string; updatedAt: string; archivedAt: string | null;
};

export type ProjectDetail = {
  id: string; name: string; description: string | null; ownerId: string; ownerName: string | null;
  defaultCrs: string; defaultBasemap: string | null; createdAt: string; updatedAt: string;
  archivedAt: string | null; myRole: ProjectRole; memberCount: number;
};

export type Member = { userId: string; role: ProjectRole; joinedAt: string; name: string | null; email: string | null };
export type PendingInvitation = { id: string; email: string; role: ProjectRole; expiresAt: string; expired: boolean; createdAt: string };
export type ActivityItem = {
  id: string; projectId: string; projectName: string; userId: string | null; userName: string | null;
  action: string; metadata: Record<string, unknown>; createdAt: string;
};
export type ProjectCounts = { owned: number; shared: number; archived: number };
export type InvitationPreview = { projectName: string | null; role: ProjectRole | null; status: "valid" | "expired" | "used" | "invalid" };
