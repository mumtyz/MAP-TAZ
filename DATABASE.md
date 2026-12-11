# Database

PostgreSQL + PostGIS on Supabase. Storage CRS will be EPSG:4326 (geometry tables arrive in Phase 3+).

## Migrations

| File | Contents |
|---|---|
| `20261106000001_foundation_profiles.sql` | PostGIS (in `extensions`), `profiles`, RLS, grants, triggers, backfill |
| `20261107000001_projects_members_roles.sql` | `project_role` enum, `projects`, `project_members`, `project_invitations`, `activity_logs`, RLS, helper and RPC functions, dashboard RPCs |
| `20261108000001_layers_features.sql` | `layers`, `features` (PostGIS), geometry-validation triggers, role-based RLS, activity/`updated_at` triggers, map read RPCs |

## Tables (Phase 2)

| Table | Notes |
|---|---|
| `projects` | name (1-120), description (<=2000), `owner_id` (RESTRICT), `default_crs` (`EPSG:####`), `default_basemap` (streets/satellite/terrain/light/dark), `archived_at` |
| `project_members` | unique `(project_id, user_id)`; partial unique index allows one `owner` per project |
| `project_invitations` | `email` lowercased, role is never owner, `token_hash` (SHA-256 of the secret), `expires_at` (7 days), `accepted_at`; one pending invite per `(project, email)` |
| `activity_logs` | append-only; `metadata` never contains emails (every member can read the log) |

## Who can do what

| | viewer | contributor | editor | admin | owner |
|---|:-:|:-:|:-:|:-:|:-:|
| View project, roster, activity | yes | yes | yes | yes | yes |
| See pending invitations | | | | yes | yes |
| Edit settings, archive/restore | | | | yes | yes |
| Invite / change role / remove | | | | viewer-editor only | up to admin |
| Leave the project | yes | yes | yes | yes | transfer first |
| Transfer ownership, delete project | | | | | yes |

Feature-level permissions (create/edit features, photos, import/export) are enforced when those tables exist.

## Privileges

`anon`: nothing. `authenticated`: `SELECT` on all four tables (invitations: every column except `token_hash`),
`UPDATE (name, description, default_crs, default_basemap, archived_at)` and `DELETE` on `projects` (RLS: admin+ / owner).
No client `INSERT` anywhere; `owner_id` is never client-writable. RPCs are executable by `authenticated` only.

## Functions

Public RPCs (error codes in `features/projects/errors.ts`): `create_project`, `transfer_ownership`,
`change_member_role`, `remove_member`, `create_invitation`, `revoke_invitation`, `get_invitation_preview`,
`accept_invitation`, `list_projects`, `project_counts`, `list_recent_activity` (the last three are `SECURITY INVOKER`).
Helpers in the unexposed `private` schema: `project_role`, `has_project_role`, `log_activity`, owner-invariant and
update-logging triggers.

## Conventions

- Every table: RLS enabled, privileges revoked then granted explicitly.
- Role checks via `SECURITY DEFINER` helpers in a non-exposed schema (avoids recursive policies).
- Policies use `(select auth.uid())`; functions set `search_path = ''`.
- Geometry (later): `geometry(Geometry, 4326)` with validity and non-empty checks, GiST index.

## Layers and features (Phase 3)

| Table | Notes |
|---|---|
| `layers` | name (1-100, unique per project case-insensitively), `geometry_type` Point/LineString/Polygon/Mixed (**immutable**), `source_type`, `display_order`, `visible`, `style` (reserved for Phase 5) |
| `features` | `geometry extensions.geometry(Geometry, 4326)` (GiST-indexed), `geometry_type` (generated), title, category, description, `survey_date`, `properties` jsonb (<= 64 KB), `created_by`/`updated_by` (derived, not client-writable) |

**Triggers enforce, for every insert and update:** the layer exists and is visible to the caller; `project_id` is derived from the layer and
`created_by` from the session; geometry is non-empty, 2D, a supported type, within lon -180..180 / lat -90..90, <= 100,000 points, valid per
PostGIS (`ST_IsValid`), and matches the layer's type (Multi* count as their base type). 3D input is refused by the column type itself.

| | viewer | contributor | editor | admin | owner |
|---|:-:|:-:|:-:|:-:|:-:|
| Read layers and features | yes | yes | yes | yes | yes |
| Create features | | yes | yes | yes | yes |
| Edit features | | own only | any | any | any |
| Delete features | | | yes | yes | yes |
| Create / rename layers | | | yes | yes | yes |
| Delete layers (and their features) | | | | yes | yes |

**Read RPCs** (`SECURITY INVOKER`, so RLS applies): `features_in_bbox` (GeoJSON with a `truncated` flag), `get_feature` (adds geodesic
length/area/perimeter and the creator's name), `features_extent`, `search_features` (escaped ILIKE, returns a point on each feature).

**Side effects:** layer and feature creation/deletion and layer renames are written to `activity_logs`; deleting a layer logs once rather than once per
feature; editing data bumps `projects.updated_at` (rate-limited to once per 30 s). Cascade deletes never fail on the log.

## Survey, GPS and photos (Phase 4)

Migration `20261109000001_survey_fields_gps_photos.sql`.

| Table | Purpose | Who writes |
|---|---|---|
| `custom_fields` | Survey field definitions (`field_key`, `field_type`, `options`, `required`, optional `layer_id`). At most 60 per project. | insert/update: editor+; delete: admin+. Key, type, project and layer are immutable. |
| `gps_tracks` | Raw recorded path plus measured `distance_meters`, `duration_seconds`, `point_count`. Never writable by the client for those columns. | insert: contributor+ (for themselves); delete: editor+. |
| `photos` | Photo metadata. Paths must be `{project}/{feature}/{id}[_thumb].{webp|jpg}`; 20 per feature; at most 2,000,000 bytes, 8,000 px. | insert: contributor+ on features they may edit; delete: editor+ or the uploader. |

`features` gains `source` (`manual`/`gps`/`import`; clients cannot set `import`), `gps_accuracy_m`, `captured_at` (kept only when
`source = 'gps'`) and `track_id` (must be the caller's own track in the same project). These are not updatable by clients.

Functions: `private.validate_properties`, `private.can_edit_feature`, `private.try_uuid`, `public.create_feature_from_track` (and an
extended `get_feature`). Storage: private bucket `photos` (2 MB, `image/webp` and `image/jpeg`) with select (viewer+), insert
(contributor+ on an editable feature, exact two-folder layout, folder and feature must belong together) and delete (uploader or
editor+) policies on `storage.objects`.

Deleting rows here does not delete Storage files; the app removes them (see ARCHITECTURE).
