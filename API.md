# API surface

No public REST API of our own. The app uses server actions, one route handler and Postgres functions (via PostgREST).

## Server actions

| Name | Purpose |
|---|---|
| `signInWithPassword`, `signUp`, `signInWithGoogle`, `requestPasswordReset`, `updatePassword`, `signOut` | Authentication. `signUp` keeps a validated `next` through email confirmation |
| `updateProfile` | Caller's `full_name` |
| `createProject`, `updateProjectSettings`, `setProjectArchived`, `deleteProject`, `transferOwnership` | Project lifecycle |
| `changeMemberRole`, `removeMember`, `leaveProject` | Membership |
| `inviteMember`, `revokeInvitation`, `acceptInvitation` | Invitations (`inviteMember` returns a one-time link) |

## Server actions: map (`features/map/actions.ts`)

| Name | Purpose |
|---|---|
| `createLayer`, `renameLayer`, `deleteLayer` | Layers (editor+ / admin+ for delete) |
| `createFeature`, `updateFeatureAttributes`, `updateFeatureGeometry`, `deleteFeature` | Features (role rules in DATABASE.md). All return `{ ok, data }` or `{ ok: false, code, error }` |

## Route handler

`GET /auth/callback`: completes OAuth `code` / email `token_hash`, then redirects to a validated same-origin path.

## Postgres RPCs (called with the user's JWT)

`create_project`, `list_projects(scope, search, sort, limit, offset)`, `project_counts`, `list_recent_activity`,
`transfer_ownership`, `change_member_role`, `remove_member`, `create_invitation`, `revoke_invitation`,
`get_invitation_preview`, `accept_invitation`, and for the map: `features_in_bbox(project, west, south, east, north, layer_ids, limit)`,
`get_feature`, `features_extent`, `search_features`. The map reads these straight from the browser under RLS. Errors are stable codes
(see `src/features/projects/errors.ts`).
