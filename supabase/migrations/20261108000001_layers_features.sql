-- QTAG / QLINE · Phase 3
-- Layers and features (PostGIS), role-based RLS, geometry validation, and map-read RPCs.
--
-- Design:
--  * Writes are plain table writes under RLS (the authority) with column grants; BEFORE triggers enforce
--    geometry invariants and derive project_id/created_by so clients cannot forge them.
--  * Stored geometry is always EPSG:4326 and is never simplified. Map reads return bbox-filtered GeoJSON.
--  * Read RPCs are SECURITY INVOKER: RLS decides what each caller sees.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.base_geometry_type(p_type text)
returns text
language sql immutable set search_path = ''
as $$
  select case p_type
    when 'Point' then 'Point'           when 'MultiPoint' then 'Point'
    when 'LineString' then 'LineString' when 'MultiLineString' then 'LineString'
    when 'Polygon' then 'Polygon'       when 'MultiPolygon' then 'Polygon'
    else p_type end
$$;

create function private.escape_like(p_text text)
returns text
language sql immutable set search_path = ''
as $$ select replace(replace(replace(btrim(coalesce(p_text, '')), '\', '\\'), '%', '\%'), '_', '\_') $$;

create function private.touch_project(p_project_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  -- Rate-limited so bulk edits do not hammer the project row.
  update public.projects set updated_at = now()
  where id = p_project_id and updated_at < now() - interval '30 seconds'
$$;

revoke all on function private.base_geometry_type(text) from public;
revoke all on function private.escape_like(text) from public;
revoke all on function private.touch_project(uuid) from public;
grant execute on function private.base_geometry_type(text) to authenticated;
grant execute on function private.escape_like(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.layers (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 100),
  description    text check (description is null or char_length(description) <= 1000),
  -- Fixed at creation. Multi* geometries are accepted by their base type.
  geometry_type  text not null default 'Mixed' check (geometry_type in ('Point', 'LineString', 'Polygon', 'Mixed')),
  source_type    text not null default 'survey' check (source_type in ('survey', 'import', 'gps')),
  source_crs     text,
  display_order  integer not null default 0,
  visible        boolean not null default true,
  style          jsonb not null default '{}'::jsonb check (jsonb_typeof(style) = 'object'),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index layers_project_idx on public.layers (project_id, display_order, created_at);
create unique index layers_project_name_key on public.layers (project_id, lower(btrim(name)));

create table public.features (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  layer_id       uuid not null references public.layers (id) on delete cascade,
  geometry       extensions.geometry(Geometry, 4326) not null,
  geometry_type  text generated always as (replace(extensions.st_geometrytype(geometry), 'ST_', '')) stored,
  title          text check (title is null or char_length(title) <= 200),
  category       text check (category is null or char_length(category) <= 100),
  description    text check (description is null or char_length(description) <= 4000),
  survey_date    date not null default current_date,
  properties     jsonb not null default '{}'::jsonb
                 check (jsonb_typeof(properties) = 'object' and octet_length(properties::text) <= 65536),
  created_by     uuid references auth.users (id) on delete set null,
  updated_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index features_geometry_gix on public.features using gist (geometry);
create index features_layer_idx on public.features (layer_id);
create index features_project_idx on public.features (project_id);

-- ---------------------------------------------------------------------------
-- Triggers: invariants (SECURITY INVOKER so layer lookups respect RLS)
-- ---------------------------------------------------------------------------
create function private.layers_before_write()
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
    new.created_by := old.created_by;
  end if;
  return new;
end;
$$;
create trigger layers_before_write before insert or update on public.layers
  for each row execute function private.layers_before_write();

create function private.features_before_write()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_layer public.layers;
  v_uid uuid := (select auth.uid());
  v_type text;
begin
  -- Not found and not visible look the same: no existence leak across projects.
  select * into v_layer from public.layers where id = new.layer_id;
  if not found then raise exception 'layer_not_found' using errcode = 'P0001'; end if;

  if tg_op = 'INSERT' then
    new.project_id := v_layer.project_id;
    new.created_by := coalesce(v_uid, new.created_by);
    new.created_at := now();
  else
    if new.layer_id is distinct from old.layer_id or new.project_id is distinct from old.project_id then
      raise exception 'immutable_column' using errcode = 'P0001';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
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
  return new;
end;
$$;
create trigger features_before_write before insert or update on public.features
  for each row execute function private.features_before_write();

-- ---------------------------------------------------------------------------
-- Triggers: activity log and project "last updated" (SECURITY DEFINER)
-- Skipped when the parent is already gone, so cascade deletes never fail or flood the log.
-- ---------------------------------------------------------------------------
create function private.log_layer_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_activity(new.project_id, 'layer.created', 'layer', new.id,
      jsonb_build_object('name', new.name, 'geometry_type', new.geometry_type));
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name then
      perform private.log_activity(new.project_id, 'layer.renamed', 'layer', new.id,
        jsonb_build_object('from', old.name, 'to', new.name));
    end if;
  elsif exists (select 1 from public.projects where id = old.project_id) then
    perform private.log_activity(old.project_id, 'layer.deleted', 'layer', old.id, jsonb_build_object('name', old.name));
  end if;
  return null;
end;
$$;
revoke all on function private.log_layer_event() from public, anon, authenticated;
create trigger layers_log after insert or update or delete on public.layers
  for each row execute function private.log_layer_event();

create function private.log_feature_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_layer_name text;
begin
  if tg_op = 'INSERT' then
    select name into v_layer_name from public.layers where id = new.layer_id;
    perform private.log_activity(new.project_id, 'feature.created', 'feature', new.id,
      jsonb_build_object('geometry_type', new.geometry_type, 'layer', v_layer_name));
    perform private.touch_project(new.project_id);
  elsif tg_op = 'UPDATE' then
    perform private.touch_project(new.project_id);
  else
    -- Deleted by a cascade from its layer or project: the parent logs that once.
    select name into v_layer_name from public.layers where id = old.layer_id;
    if v_layer_name is not null then
      perform private.log_activity(old.project_id, 'feature.deleted', 'feature', old.id,
        jsonb_build_object('geometry_type', old.geometry_type, 'layer', v_layer_name));
      perform private.touch_project(old.project_id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.log_feature_event() from public, anon, authenticated;
create trigger features_log after insert or update or delete on public.features
  for each row execute function private.log_feature_event();

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------
alter table public.layers   enable row level security;
alter table public.features enable row level security;
revoke all on table public.layers, public.features from anon, authenticated;

-- layers: members read; editor+ create/rename; admin+ delete. geometry_type is immutable.
grant select on public.layers to authenticated;
grant insert (project_id, name, description, geometry_type) on public.layers to authenticated;
grant update (name, description, display_order, visible, style) on public.layers to authenticated;
grant delete on public.layers to authenticated;

create policy layers_select on public.layers for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));
create policy layers_insert on public.layers for insert to authenticated
  with check ((select private.has_project_role(project_id, 'editor')));
create policy layers_update on public.layers for update to authenticated
  using ((select private.has_project_role(project_id, 'editor')))
  with check ((select private.has_project_role(project_id, 'editor')));
create policy layers_delete on public.layers for delete to authenticated
  using ((select private.has_project_role(project_id, 'admin')));

-- features: members read; contributor+ create; editor+ edit anything, contributors only their own;
-- editor+ delete (contributors cannot delete, not even their own). project_id/created_by are derived.
grant select on public.features to authenticated;
grant insert (layer_id, geometry, title, category, description, survey_date, properties) on public.features to authenticated;
grant update (geometry, title, category, description, survey_date, properties) on public.features to authenticated;
grant delete on public.features to authenticated;

create policy features_select on public.features for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));
create policy features_insert on public.features for insert to authenticated
  with check ((select private.has_project_role(project_id, 'contributor')));
create policy features_update on public.features for update to authenticated
  using ((select private.has_project_role(project_id, 'editor'))
         or ((select private.has_project_role(project_id, 'contributor')) and created_by = (select auth.uid())))
  with check ((select private.has_project_role(project_id, 'editor'))
         or ((select private.has_project_role(project_id, 'contributor')) and created_by = (select auth.uid())));
create policy features_delete on public.features for delete to authenticated
  using ((select private.has_project_role(project_id, 'editor')));

-- ---------------------------------------------------------------------------
-- Map read RPCs (SECURITY INVOKER)
-- ---------------------------------------------------------------------------
create function public.features_in_bbox(
  p_project_id uuid, p_west double precision, p_south double precision,
  p_east double precision, p_north double precision,
  p_layer_ids uuid[] default null, p_limit int default 5000)
returns jsonb
language sql stable set search_path = ''
as $$
  with cap as (select least(greatest(coalesce(p_limit, 5000), 1), 20000) as n),
  hits as (
    select f.id, f.layer_id, f.title, f.category, f.geometry_type, f.geometry
    from public.features f
    where f.project_id = p_project_id
      and (p_layer_ids is null or f.layer_id = any (p_layer_ids))
      and extensions.st_intersects(f.geometry, extensions.st_makeenvelope(p_west, p_south, p_east, p_north, 4326))
    order by f.id
    limit (select n + 1 from cap)
  ),
  numbered as (select h.*, row_number() over (order by h.id) as rn from hits h)
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(
      jsonb_agg(jsonb_build_object(
        'type', 'Feature', 'id', x.id,
        'geometry', extensions.st_asgeojson(x.geometry, 7)::jsonb,
        'properties', jsonb_build_object('id', x.id, 'layer_id', x.layer_id, 'title', x.title,
                                         'category', x.category, 'geometry_type', x.geometry_type)
      ) order by x.rn) filter (where x.rn <= (select n from cap)),
      '[]'::jsonb),
    'truncated', count(*) > (select n from cap))
  from numbered x
$$;

create function public.get_feature(p_feature_id uuid)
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
    -- Geodesic measurements on the WGS 84 spheroid (not planar degrees).
    'length_m', case when f.geometry_type in ('LineString', 'MultiLineString')
                     then extensions.st_length(f.geometry::extensions.geography) end,
    'area_m2', case when f.geometry_type in ('Polygon', 'MultiPolygon')
                    then extensions.st_area(f.geometry::extensions.geography) end,
    'perimeter_m', case when f.geometry_type in ('Polygon', 'MultiPolygon')
                        then extensions.st_perimeter(f.geometry::extensions.geography) end)
  from public.features f
  join public.layers l on l.id = f.layer_id
  left join public.profiles p on p.id = f.created_by
  where f.id = p_feature_id
$$;

create function public.features_extent(p_project_id uuid, p_layer_id uuid default null)
returns jsonb
language sql stable set search_path = ''
as $$
  select case when count(*) = 0 then null
    else jsonb_build_array(min(extensions.st_xmin(f.geometry)), min(extensions.st_ymin(f.geometry)),
                           max(extensions.st_xmax(f.geometry)), max(extensions.st_ymax(f.geometry))) end
  from public.features f
  where f.project_id = p_project_id and (p_layer_id is null or f.layer_id = p_layer_id)
$$;

create function public.search_features(p_project_id uuid, p_query text, p_limit int default 20)
returns table (id uuid, layer_id uuid, layer_name text, title text, category text, geometry_type text, centroid jsonb)
language sql stable set search_path = ''
as $$
  select f.id, f.layer_id, l.name, f.title, f.category, f.geometry_type,
         extensions.st_asgeojson(extensions.st_pointonsurface(f.geometry), 7)::jsonb
  from public.features f
  join public.layers l on l.id = f.layer_id
  where f.project_id = p_project_id
    and private.escape_like(p_query) <> ''
    and (f.title ilike '%' || private.escape_like(p_query) || '%' escape '\'
      or f.category ilike '%' || private.escape_like(p_query) || '%' escape '\'
      or f.description ilike '%' || private.escape_like(p_query) || '%' escape '\')
  order by f.title nulls last, f.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

revoke all on function public.features_in_bbox(uuid, double precision, double precision, double precision, double precision, uuid[], int) from public, anon;
revoke all on function public.get_feature(uuid) from public, anon;
revoke all on function public.features_extent(uuid, uuid) from public, anon;
revoke all on function public.search_features(uuid, text, int) from public, anon;
grant execute on function public.features_in_bbox(uuid, double precision, double precision, double precision, double precision, uuid[], int) to authenticated;
grant execute on function public.get_feature(uuid) to authenticated;
grant execute on function public.features_extent(uuid, uuid) to authenticated;
grant execute on function public.search_features(uuid, text, int) to authenticated;
