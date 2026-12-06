/**
 * Role model. The database is the authority (see change_member_role etc.);
 * these helpers only decide which controls the UI offers, and mirror its rules.
 */
export const PROJECT_ROLES = ["viewer", "contributor", "editor", "admin", "owner"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const ROLE_LABELS: Record<ProjectRole, string> = {
  viewer: "Viewer",
  contributor: "Contributor",
  editor: "Editor",
  admin: "Admin",
  owner: "Owner",
};

export const ROLE_SUMMARY: Record<ProjectRole, string> = {
  viewer: "Read-only: view maps, layers, features and attribute tables.",
  contributor: "Add features and photos, and edit their own submissions.",
  editor: "Create and edit features, attributes and layers.",
  admin: "Everything an editor does, plus members, settings and data import/export.",
  owner: "Full control, including transferring or deleting the project.",
};

export function isProjectRole(value: unknown): value is ProjectRole {
  return typeof value === "string" && (PROJECT_ROLES as readonly string[]).includes(value);
}

const rank = (role: ProjectRole) => PROJECT_ROLES.indexOf(role);

export function atLeast(role: ProjectRole | null | undefined, min: ProjectRole): boolean {
  return role != null && rank(role) >= rank(min);
}

/** Owners assign viewer..admin; admins assign viewer..editor; nobody else assigns roles. */
export function assignableRoles(actor: ProjectRole): ProjectRole[] {
  if (actor === "owner") return ["viewer", "contributor", "editor", "admin"];
  if (actor === "admin") return ["viewer", "contributor", "editor"];
  return [];
}

/** May `actor` change the role of, or remove, `target`? (Never yourself, never the owner.) */
export function canManageMember(actor: ProjectRole, target: ProjectRole, isSelf: boolean): boolean {
  if (isSelf || target === "owner" || !atLeast(actor, "admin")) return false;
  return actor === "owner" || rank(target) < rank("admin");
}

/** Anyone but the owner may leave a project. */
export function canLeave(role: ProjectRole): boolean {
  return role !== "owner";
}
