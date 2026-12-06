/** Maps stable error codes raised by the database functions to user-facing text. */
const MESSAGES: Record<string, string> = {
  not_authenticated: "Your session has ended. Sign in again.",
  forbidden: "You don't have permission to do that.",
  role_not_allowed: "Your role can't make that change.",
  invalid_name: "Enter a project name between 1 and 120 characters.",
  invalid_description: "Keep the description under 2,000 characters.",
  invalid_email: "Enter a valid email address.",
  already_member: "That person is already a member of this project.",
  member_not_found: "That person isn't a member of this project.",
  cannot_change_own_role: "You can't change your own role.",
  use_transfer: "Use “Transfer ownership” to make someone the owner.",
  owner_protected: "The owner's role can't be changed or removed.",
  owner_must_transfer: "Transfer ownership to someone else before leaving.",
  already_owner: "You already own this project.",
  invitation_invalid: "This invitation link isn't valid.",
  invitation_expired: "This invitation has expired. Ask for a new one.",
  invitation_used: "This invitation has already been used.",
  invitation_not_found: "That invitation no longer exists.",
  email_mismatch: "This invitation was sent to a different email address. Sign in with that address instead.",
  email_unconfirmed: "Confirm your email address first, then open the invitation link again.",
  invalid_geometry: "That shape isn't valid. Polygons can't cross themselves, and every shape needs enough points.",
  invalid_coordinates: "A coordinate is outside the valid range (longitude -180 to 180, latitude -90 to 90).",
  unsupported_geometry: "That kind of geometry isn't supported. Use points, lines or polygons in 2D.",
  geometry_type_mismatch: "That shape doesn't match the layer's type. Pick a different layer, or a Mixed layer.",
  geometry_too_large: "That shape has too many points.",
  layer_not_found: "That layer no longer exists, or you don't have access to it.",
  layer_name_taken: "A layer with that name already exists in this project.",
  invalid_value: "One of the values is too long or not allowed.",
  immutable_column: "That field can't be changed.",
  confirm_required: "Tick the box to confirm.",
  invalid_request: "That request was incomplete. Try again.",
  owner_invariant: "That change would leave the project without a valid owner.",
};

export const GENERIC_ERROR = "Something went wrong. Try again in a moment.";

export function friendlyError(code: string | null | undefined, fallback: string = GENERIC_ERROR): string {
  return code && Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : fallback;
}

/** Known error code or "unknown": safe to put in a redirect URL (never raw database text). */
export function errorCode(message: string | null | undefined): string {
  return message && Object.hasOwn(MESSAGES, message) ? message : "unknown";
}

/**
 * Maps a Postgres/PostgREST error to one of our codes: our own raised codes first, then well-known SQLSTATEs.
 * Returns "unknown" when nothing matches (never raw database text).
 */
export function dbErrorCode(error: { message?: string | null; code?: string | null } | null | undefined): string {
  if (!error) return "unknown";
  if (error.message && Object.hasOwn(MESSAGES, error.message)) return error.message;
  switch (error.code) {
    case "42501": return "forbidden";
    case "23505": return "layer_name_taken";
    case "23514": return "invalid_value";
    case "22023": return "unsupported_geometry";
    default: return "unknown";
  }
}
