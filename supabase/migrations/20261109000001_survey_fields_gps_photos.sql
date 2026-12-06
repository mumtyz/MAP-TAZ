-- QTAG / QLINE · Phase 4
-- Survey fields (typed, validated in the database), GPS metadata and tracks, photo metadata, and Storage policies.
--
-- Design:
--  * Field values live in features.properties (JSONB) keyed by field_key: adding a survey field never changes the schema.
--  * The database validates values against the field definitions on every write, so every write path is covered.
--  * GPS track distance/duration are computed from the stored geometry and timestamps, never trusted from the client.
--  * Photo binaries live in a private Storage bucket under {project_id}/{feature_id}/{photo_id}[_thumb].ext;
--    paths are checked so a row can never point at another project's files, and Storage policies follow project roles.
--  * BEFORE triggers that run ahead of CHECK constraints step aside for values the constraint will reject, so callers
--    get the constraint's SQLSTATE instead of an incidental error.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.try_uuid(p text)
returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

-- Same rule as the features policies: editors+ anywhere, contributors only on features they created.
create function private.can_edit_feature(p_feature_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.features f
    where f.id = p_feature_id
      and (private.has_project_role(f.project_id, 'editor')
           or (private.has_project_role(f.project_id, 'contributor') and f.created_by = (select auth.uid())))
  )
$$;

revoke all on function private.try_uuid(text) from public;
revoke all on function private.can_edit_feature(uuid) from public;
grant execute on function private.try_uuid(text) to authenticated;
grant execute on function private.can_edit_feature(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- custom_fields
-- ---------------------------------------------------------------------------
create table public.custom_fields (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  layer_id      uuid references public.layers (id) on delete cascade,   -- null = applies to every layer
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  field_key     text not null check (field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  field_type    text not null check (field_type in
                  ('text', 'number', 'integer', 'decimal', 'date', 'datetime', 'boolean', 'select', 'multiselect', 'url')),
  -- CASE (not AND) so the length is only taken of an array: AND does not guarantee evaluation order.
  options       jsonb not null default '[]'::jsonb
                check (case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) <= 100 else false end),
  required      boolean not null default false,
  display_order integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (project_id, field_key),
  check (field_type not in ('select', 'multiselect')
         or case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 1 and 100 else false end)
);
create index custom_fields_project_idx on public.custom_fields (project_id, display_order, created_at);
create index custom_fields_layer_idx on public.custom_fields (layer_id);

create function private.custom_fields_before_write()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_layer_project uuid;
  v_opt jsonb;
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.layer_id is not null then
      select project_id into v_layer_project from public.layers where id = new.layer_id;
      if v_layer_project is distinct from new.project_id then raise exception 'layer_not_found' using errcode = 'P0001'; end if;
    end if;
    if (select count(*) from public.custom_fields where project_id = new.project_id) >= 60 then
      raise exception 'field_limit' using errcode = 'P0001';
    end if;
  else
    -- Identity of a field never changes: stored values depend on its key and type.
    new.project_id := old.project_id; new.layer_id := old.layer_id;
    new.field_key := old.field_key; new.field_type := old.field_type; new.created_at := old.created_at;
  end if;
  -- A non-array is rejected by the table's CHECK constraint; nothing to inspect here.
  if jsonb_typeof(new.options) <> 'array' then return new; end if;
  for v_opt in select * from jsonb_array_elements(new.options) loop
    if jsonb_typeof(v_opt) <> 'string' or char_length(btrim(v_opt #>> '{}')) not between 1 and 100 then
      raise exception 'invalid_options' using errcode = 'P0001';
    end if;
  end loop;
  if (select count(distinct x) from jsonb_array_elements_text(new.options) x) <> jsonb_array_length(new.options) then
    raise exception 'invalid_options' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger custom_fields_before_write before insert or update on public.custom_fields
  for each row execute function private.custom_fields_before_write();

create function private.log_field_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, 'field.created', 'field', new.id,
      jsonb_build_object('name', new.name, 'type', new.field_type));
  elsif exists (select 1 from public.projects where id = old.project_id) then
    -- A cascade from a layer or project is logged by its parent, not per field.
    if old.layer_id is null or exists (select 1 from public.layers where id = old.layer_id) then
      perform private.log_activity(old.project_id, 'field.deleted', 'field', old.id, jsonb_build_object('name', old.name));
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.log_field_event() from public, anon, authenticated;
create trigger custom_fields_log after insert or delete on public.custom_fields
  for each row execute function private.log_field_event();

alter table public.custom_fields enable row level security;
revoke all on table public.custom_fields from anon, authenticated;
grant select on public.custom_fields to authenticated;
grant insert (project_id, layer_id, name, field_key, field_type, options, required, display_order) on public.custom_fields to authenticated;
grant update (name, options, required, display_order) on public.custom_fields to authenticated;
grant delete on public.custom_fields to authenticated;

create policy custom_fields_select on public.custom_fields for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));
create policy custom_fields_insert on public.custom_fields for insert to authenticated
  with check ((select private.has_project_role(project_id, 'editor')));
create policy custom_fields_update on public.custom_fields for update to authenticated
  using ((select private.has_project_role(project_id, 'editor')))
  with check ((select private.has_project_role(project_id, 'editor')));
create policy custom_fields_delete on public.custom_fields for delete to authenticated
  using ((select private.has_project_role(project_id, 'admin')));

-- ---------------------------------------------------------------------------
-- Validate feature properties against the project's field definitions.
-- Unknown keys are allowed (imports keep their original attributes); known keys must match their type.
-- ---------------------------------------------------------------------------
create function private.validate_properties(p_project uuid, p_layer uuid, p_props jsonb, p_check_required boolean)
returns void
language plpgsql set search_path = ''
as $$
declare
  f public.custom_fields;
  v jsonb;
  s text;
  el jsonb;
  seen text[];
begin
  -- Non-objects are rejected by the table's CHECK constraint; nothing to validate here.
  if jsonb_typeof(p_props) <> 'object' then return; end if;
  if (select count(*) from jsonb_object_keys(p_props)) > 200 then
    raise exception 'invalid_property' using errcode = 'P0001', detail = 'too many keys';
  end if;

  for f in select * from public.custom_fields where project_id = p_project and (layer_id is null or layer_id = p_layer) loop
    v := p_props -> f.field_key;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb then
      if p_check_required and f.required then raise exception 'missing_required' using errcode = 'P0001', detail = f.field_key; end if;
      continue;
    end if;

    case f.field_type
      when 'text' then
        if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 2000 then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'number', 'decimal' then
        if jsonb_typeof(v) <> 'number' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'integer' then
        if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then
          raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'boolean' then
        if jsonb_typeof(v) <> 'boolean' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'date' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
        begin perform (v #>> '{}')::date; exception when others then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end;
      when 'datetime' then
        if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
        begin perform (v #>> '{}')::timestamptz; exception when others then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end;
      when 'url' then
        s := v #>> '{}';
        if jsonb_typeof(v) <> 'string' or char_length(s) > 2000 or s !~* '^https?://[^[:space:]]+$' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'select' then
        if jsonb_typeof(v) <> 'string' or not (f.options @> to_jsonb(v #>> '{}')) then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
      when 'multiselect' then
        if jsonb_typeof(v) <> 'array' then raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
        seen := '{}';
        for el in select * from jsonb_array_elements(v) loop
          if jsonb_typeof(el) <> 'string' or not (f.options @> el) or (el #>> '{}') = any (seen) then
            raise exception 'invalid_property' using errcode = 'P0001', detail = f.field_key; end if;
          seen := seen || (el #>> '{}');
        end loop;
    end case;
  end loop;
end;
$$;
revoke all on function private.validate_properties(uuid, uuid, jsonb, boolean) from public;
grant execute on function private.validate_properties(uuid, uuid, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- gps_tracks: the recorded path behind a GPS-captured line or polygon
-- ---------------------------------------------------------------------------
create table public.gps_tracks (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  layer_id          uuid references public.layers (id) on delete set null,
  user_id           uuid references auth.users (id) on delete set null,
  mode              text not null check (mode in ('line', 'polygon')),
  geometry          extensions.geometry(LineString, 4326) not null,   -- the raw recorded path
  started_at        timestamptz not null,
  ended_at          timestamptz not null,
  duration_seconds  integer not null default 0,
  distance_meters   double precision not null default 0,
  point_count       integer not null default 0,
  accuracy_metadata jsonb not null default '{}'::jsonb
                    check (jsonb_typeof(accuracy_metadata) = 'object' and octet_length(accuracy_metadata::text) <= 8192),
  created_at        timestamptz not null default now()
);
create index gps_tracks_project_idx on public.gps_tracks (project_id, created_at desc);
create index gps_tracks_layer_idx on public.gps_tracks (layer_id);

create function private.gps_tracks_before_insert()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_layer public.layers;
begin
  select * into v_layer from public.layers where id = new.layer_id;
  if not found then raise exception 'layer_not_found' using errcode = 'P0001'; end if;
  new.project_id := v_layer.project_id;
  new.user_id := coalesce((select auth.uid()), new.user_id);
  new.created_at := now();

  if extensions.st_isempty(new.geometry) or extensions.st_ndims(new.geometry) <> 2
     or extensions.st_npoints(new.geometry) < 2 then
    raise exception 'invalid_geometry' using errcode = 'P0001';
  end if;
  if extensions.st_npoints(new.geometry) > 100000 then raise exception 'geometry_too_large' using errcode = 'P0001'; end if;
  if extensions.st_xmin(new.geometry) < -180 or extensions.st_xmax(new.geometry) > 180
     or extensions.st_ymin(new.geometry) < -90 or extensions.st_ymax(new.geometry) > 90 then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  if new.ended_at < new.started_at or new.ended_at > now() + interval '5 minutes'
     or new.ended_at - new.started_at > interval '7 days' then
    raise exception 'invalid_time' using errcode = 'P0001';
  end if;

  -- Measured here from the stored geometry (WGS 84 spheroid); whatever the client computed is ignored.
  new.distance_meters := extensions.st_length(new.geometry::extensions.geography);
  new.duration_seconds := extract(epoch from (new.ended_at - new.started_at))::integer;
  new.point_count := extensions.st_npoints(new.geometry);
  return new;
end;
$$;
create trigger gps_tracks_before_insert before insert on public.gps_tracks
  for each row execute function private.gps_tracks_before_insert();

alter table public.gps_tracks enable row level security;
revoke all on table public.gps_tracks from anon, authenticated;
grant select on public.gps_tracks to authenticated;
grant insert (layer_id, mode, geometry, started_at, ended_at, accuracy_metadata) on public.gps_tracks to authenticated;
grant delete on public.gps_tracks to authenticated;

create policy gps_tracks_select on public.gps_tracks for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));
create policy gps_tracks_insert on public.gps_tracks for insert to authenticated
  with check ((select private.has_project_role(project_id, 'contributor')) and user_id = (select auth.uid()));
create policy gps_tracks_delete on public.gps_tracks for delete to authenticated
  using ((select private.has_project_role(project_id, 'editor')));

-- ---------------------------------------------------------------------------
-- features: GPS provenance + stricter write trigger (replaces the Phase 3 function)
-- ---------------------------------------------------------------------------
alter table public.features
  add column source         text not null default 'manual' check (source in ('manual', 'gps', 'import')),
  add column gps_accuracy_m numeric check (gps_accuracy_m is null or (gps_accuracy_m >= 0 and gps_accuracy_m <= 100000)),
  add column captured_at    timestamptz,
  add column track_id       uuid references public.gps_tracks (id) on delete set null;
create index features_track_idx on public.features (track_id);

grant insert (source, gps_accuracy_m, captured_at, track_id) on public.features to authenticated;

create or replace function private.features_before_write()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_layer public.layers;
  v_uid uuid := (select auth.uid());
  v_type text;
begin
  select * into v_layer from public.layers where id = new.layer_id;
  if not found then raise exception 'layer_not_found' using errcode = 'P0001'; end if;

  if tg_op = 'INSERT' then
    new.project_id := v_layer.project_id;
    new.created_by := coalesce(v_uid, new.created_by);
    new.created_at := now();
    -- Only trusted server-side jobs (no signed-in user) may mark a feature as imported.
    if new.source = 'import' and v_uid is not null then raise exception 'forbidden_source' using errcode = '42501'; end if;
    if new.source <> 'gps' then new.gps_accuracy_m := null; new.captured_at := null; end if;
    if new.track_id is not null and not exists (
      select 1 from public.gps_tracks t
      where t.id = new.track_id and t.project_id = new.project_id and (v_uid is null or t.user_id = v_uid)
    ) then
      raise exception 'invalid_track' using errcode = 'P0001';
    end if;
  else
    if new.layer_id is distinct from old.layer_id or new.project_id is distinct from old.project_id then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;
    -- These never change through a normal update (clients have no UPDATE grant on them). The exception is the
    -- foreign keys' own ON DELETE SET NULL (deleting a user or a track), which must be allowed to clear them.
    new.created_by := case when new.created_by is null then null else old.created_by end;
    new.created_at := old.created_at;
    new.source := old.source; new.gps_accuracy_m := old.gps_accuracy_m; new.captured_at := old.captured_at;
    new.track_id := case when new.track_id is null then null else old.track_id end;
  end if;
  new.updated_by := coalesce(v_uid, new.updated_by);
  new.updated_at := now();

  if new.geometry is null or extensions.st_isempty(new.geometry) then
    raise exception 'invalid_geometry' using errcode = 'P0001';
  end if;
  v_type := replace(extensions.st_geometrytype(new.geometry), 'ST_', '');
  if v_type not in ('Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon')
     or extensions.st_ndims(new.geometry) <> 2 then
    raise exception 'unsupported_geometry' using errcode = 'P0001';
  end if;
  if extensions.st_npoints(new.geometry) > 100000 then
    raise exception 'geometry_too_large' using errcode = 'P0001';
  end if;
  if extensions.st_xmin(new.geometry) < -180 or extensions.st_xmax(new.geometry) > 180
     or extensions.st_ymin(new.geometry) < -90 or extensions.st_ymax(new.geometry) > 90 then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  if not extensions.st_isvalid(new.geometry) then
    raise exception 'invalid_geometry' using errcode = 'P0001', detail = extensions.st_isvalidreason(new.geometry);
  end if;
  if v_layer.geometry_type <> 'Mixed' and private.base_geometry_type(v_type) <> v_layer.geometry_type then
    raise exception 'geometry_type_mismatch' using errcode = 'P0001';
  end if;

  -- Required fields are enforced when values are created or changed, so editing a legacy feature's
  -- title or shape is never blocked by a field that was added later.
  perform private.validate_properties(new.project_id, new.layer_id, new.properties,
                                      tg_op = 'INSERT' or new.properties is distinct from old.properties);
  return new;
end;
$$;

-- Phase 3 fix: layers.created_by is ON DELETE SET NULL, but the write trigger restored the old value, so deleting a user
-- who had created a layer failed with a foreign-key error. Allow the foreign key's own SET NULL through.
create or replace function private.layers_before_write()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.name := btrim(new.name);
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.project_id := old.project_id;
    new.geometry_type := old.geometry_type;
    new.created_at := old.created_at;
    new.created_by := case when new.created_by is null then null else old.created_by end;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Atomic "feature from a GPS track": the track and the feature are created together or not at all.
-- SECURITY INVOKER: both inserts run under RLS as the caller.
-- ---------------------------------------------------------------------------
create function public.create_feature_from_track(
  p_layer_id uuid, p_mode text, p_track jsonb, p_geometry jsonb,
  p_started_at timestamptz, p_ended_at timestamptz, p_accuracy jsonb default '{}'::jsonb,
  p_title text default null, p_category text default null, p_description text default null,
  p_survey_date date default null, p_properties jsonb default '{}'::jsonb)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_track uuid;
  v_feature uuid;
begin
  insert into public.gps_tracks (layer_id, mode, geometry, started_at, ended_at, accuracy_metadata)
  values (p_layer_id, p_mode, extensions.st_geomfromgeojson(p_track::text), p_started_at, p_ended_at, coalesce(p_accuracy, '{}'::jsonb))
  returning id into v_track;

  insert into public.features (layer_id, geometry, title, category, description, survey_date, properties, source, captured_at, track_id)
  values (p_layer_id, extensions.st_geomfromgeojson(p_geometry::text), p_title, p_category, p_description,
          coalesce(p_survey_date, current_date), coalesce(p_properties, '{}'::jsonb), 'gps', p_ended_at, v_track)
  returning id into v_feature;
  return v_feature;
end;
$$;
revoke all on function public.create_feature_from_track(uuid, text, jsonb, jsonb, timestamptz, timestamptz, jsonb, text, text, text, date, jsonb) from public, anon;
grant execute on function public.create_feature_from_track(uuid, text, jsonb, jsonb, timestamptz, timestamptz, jsonb, text, text, text, date, jsonb) to authenticated;

-- get_feature now also reports where the feature came from.
create or replace function public.get_feature(p_feature_id uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', f.id, 'layer_id', f.layer_id, 'layer_name', l.name,
    'title', f.title, 'category', f.category, 'description', f.description,
    'survey_date', f.survey_date, 'properties', f.properties, 'geometry_type', f.geometry_type,
    'geometry', extensions.st_asgeojson(f.geometry, 9)::jsonb,
    'created_by', f.created_by, 'created_by_name', p.full_name,
    'created_at', f.created_at, 'updated_at', f.updated_at,
    'source', f.source, 'gps_accuracy_m', f.gps_accuracy_m, 'captured_at', f.captured_at,
    'track', case when t.id is null then null else jsonb_build_object(
      'mode', t.mode, 'distance_m', t.distance_meters, 'duration_s', t.duration_seconds,
      'points', t.point_count, 'started_at', t.started_at, 'ended_at', t.ended_at, 'accuracy', t.accuracy_metadata) end,
    'length_m', case when f.geometry_type in ('LineString', 'MultiLineString')
                     then extensions.st_length(f.geometry::extensions.geography) end,
    'area_m2', case when f.geometry_type in ('Polygon', 'MultiPolygon')
                    then extensions.st_area(f.geometry::extensions.geography) end,
    'perimeter_m', case when f.geometry_type in ('Polygon', 'MultiPolygon')
                        then extensions.st_perimeter(f.geometry::extensions.geography) end)
  from public.features f
  join public.layers l on l.id = f.layer_id
  left join public.profiles p on p.id = f.created_by
  left join public.gps_tracks t on t.id = f.track_id
  where f.id = p_feature_id
$$;

-- ---------------------------------------------------------------------------
-- photos (metadata; the files live in Storage)
-- ---------------------------------------------------------------------------
create table public.photos (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  feature_id        uuid not null references public.features (id) on delete cascade,
  storage_path      text not null,
  thumbnail_path    text not null,
  original_filename text check (original_filename is null or char_length(original_filename) <= 255),
  mime_type         text not null check (mime_type in ('image/webp', 'image/jpeg')),
  width             integer not null check (width between 1 and 8000),
  height            integer not null check (height between 1 and 8000),
  file_size         integer not null check (file_size between 1 and 2000000),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index photos_feature_idx on public.photos (feature_id, created_at);
create index photos_project_idx on public.photos (project_id);

create function private.photos_before_insert()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_feature public.features;
  v_base text;
  v_ext text;
begin
  select * into v_feature from public.features where id = new.feature_id;
  if not found then raise exception 'feature_not_found' using errcode = 'P0001'; end if;
  new.project_id := v_feature.project_id;
  new.created_by := coalesce((select auth.uid()), new.created_by);
  new.created_at := now();

  -- A disallowed MIME type is rejected by the table's CHECK constraint; nothing to derive a path from.
  if new.mime_type is null or new.mime_type not in ('image/webp', 'image/jpeg') then return new; end if;

  -- The row may only describe files in its own project/feature folder, named after its own id.
  v_base := v_feature.project_id || '/' || v_feature.id || '/' || new.id;
  v_ext := case new.mime_type when 'image/webp' then 'webp' else 'jpg' end;
  if new.storage_path <> v_base || '.' || v_ext or new.thumbnail_path <> v_base || '_thumb.' || v_ext then
    raise exception 'invalid_path' using errcode = 'P0001';
  end if;
  if (select count(*) from public.photos where feature_id = new.feature_id) >= 20 then
    raise exception 'photo_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger photos_before_insert before insert on public.photos
  for each row execute function private.photos_before_insert();

alter table public.photos enable row level security;
revoke all on table public.photos from anon, authenticated;
grant select on public.photos to authenticated;
grant insert (id, feature_id, storage_path, thumbnail_path, original_filename, mime_type, width, height, file_size) on public.photos to authenticated;
grant delete on public.photos to authenticated;

create policy photos_select on public.photos for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));
create policy photos_insert on public.photos for insert to authenticated
  with check ((select private.has_project_role(project_id, 'contributor')) and (select private.can_edit_feature(feature_id)));
create policy photos_delete on public.photos for delete to authenticated
  using ((select private.has_project_role(project_id, 'editor'))
         or ((select private.has_project_role(project_id, 'contributor')) and created_by = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Storage: private bucket + policies that follow project membership
-- Object names are {project_id}/{feature_id}/{file}. NOTE: removing rows with SQL does not remove files from
-- Storage; the app deletes objects through the Storage API (see features/photos).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

create policy photos_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'photos'
         and (select private.has_project_role(private.try_uuid((storage.foldername(name))[1]), 'viewer')));

create policy photos_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and array_length(storage.foldername(name), 1) = 2
    and (select private.has_project_role(private.try_uuid((storage.foldername(name))[1]), 'contributor'))
    and exists (select 1 from public.features f
                where f.id = private.try_uuid((storage.foldername(name))[2])
                  and f.project_id = private.try_uuid((storage.foldername(name))[1]))
    and (select private.can_edit_feature(private.try_uuid((storage.foldername(name))[2])))
  );

create policy photos_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'photos'
    and (select private.has_project_role(private.try_uuid((storage.foldername(name))[1]), 'contributor'))
    and (owner_id = (select auth.uid())::text
         or (select private.has_project_role(private.try_uuid((storage.foldername(name))[1]), 'editor')))
  );
