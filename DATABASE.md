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
