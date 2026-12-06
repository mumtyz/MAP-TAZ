import { atLeast, type ProjectRole } from "@/features/projects/roles";

/** UI mirrors of the database policies (the database is the authority; see the features/layers RLS). */
export const canCreateFeature = (role: ProjectRole) => atLeast(role, "contributor");
export const canDeleteFeature = (role: ProjectRole) => atLeast(role, "editor");
export const canManageLayers = (role: ProjectRole) => atLeast(role, "editor");
export const canDeleteLayer = (role: ProjectRole) => atLeast(role, "admin");

/** Editors and above edit anything; contributors only what they created. */
export function canEditFeature(role: ProjectRole, createdBy: string | null, userId: string): boolean {
  if (atLeast(role, "editor")) return true;
  return role === "contributor" && createdBy != null && createdBy === userId;
}
