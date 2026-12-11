import { atLeast, type ProjectRole } from "@/features/projects/roles";

/** UI mirrors of the photos policies (the database and Storage are the authority). */
export function canDeletePhoto(role: ProjectRole, createdBy: string | null, userId: string): boolean {
  if (atLeast(role, "editor")) return true;
  return role === "contributor" && createdBy != null && createdBy === userId;
}
// Adding a photo follows the feature rule: editors+ anywhere, contributors on features they created (see canEditFeature).
