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

## Phase 4

Server actions (`features/survey/actions.ts`): `createField`, `updateField`, `deleteField`. In `features/map/actions.ts`:
`createFeature` and `updateFeatureAttributes` accept `properties` (and `createFeature` accepts `gps: { accuracyM, capturedAt }`;
`updateFeatureAttributes` accepts `expectedUpdatedAt` and answers `edit_conflict` when the feature changed since it was read);
`createFeatureFromTrack` calls the RPC below; `deleteFeature` and `deleteLayer` also remove photo files.

Postgres RPC: `create_feature_from_track(p_layer_id, p_mode, p_track, p_geometry, p_started_at, p_ended_at, p_accuracy, p_title,
p_category, p_description, p_survey_date, p_properties) -> uuid` (authenticated only). `get_feature` now returns `properties`, `source`,
`gps_accuracy_m`, `captured_at` and `track` (`mode`, `distance_m`, `duration_s`, `points`, `started_at`, `ended_at`, `accuracy`).

Browser calls under RLS (no server action): `photos` select/insert/delete and Storage upload, signed URLs and removal in
`features/photos/client-api.ts`; `custom_fields` reads.

New error codes (all have user-facing messages): `missing_required`, `invalid_property`, `field_limit`, `invalid_options`,
`invalid_track`, `invalid_time`, `invalid_path`, `photo_limit`, `feature_not_found`, `forbidden_source`, `field_key_taken`, `edit_conflict`.
