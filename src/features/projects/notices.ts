/** Allow-listed one-line confirmations carried in `?notice=` after redirects. */
const NOTICES: Record<string, string> = {
  project_deleted: "The project was deleted.",
  left_project: "You left the project.",
  role_updated: "Role updated.",
  member_removed: "Member removed.",
  invitation_revoked: "Invitation revoked.",
  ownership_transferred: "Ownership transferred. You are now an admin of this project.",
  joined: "You joined the project.",
};

export function noticeText(code: unknown): string | undefined {
  return typeof code === "string" && Object.hasOwn(NOTICES, code) ? NOTICES[code] : undefined;
}
