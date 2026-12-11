-- Assertions for 20261109000001_survey_fields_gps_photos.sql.
-- Run: psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 -f supabase/tests/survey.test.sql <database>
-- Needs the stub + all migrations applied. Everything runs in a transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
\ir helpers.sql

-- S owner, A admin, E editor, C and D contributors, V viewer, X stranger.
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (qtest.u('S'), 's@example.com', now(), '{"full_name":"Siti Owner"}'),
  (qtest.u('A'), 'a@example.com', now(), '{"full_name":"Adi Admin"}'),
  (qtest.u('E'), 'e@example.com', now(), '{"full_name":"Eka Editor"}'),
  (qtest.u('C'), 'c@example.com', now(), '{"full_name":"Citra Contributor"}'),
  (qtest.u('D'), 'd@example.com', now(), '{"full_name":"Dewi Contributor"}'),
  (qtest.u('V'), 'v@example.com', now(), '{"full_name":"Vino Viewer"}'),
  (qtest.u('X'), 'x@example.com', now(), '{"full_name":"Xena Stranger"}');

-- ===================== local helpers (defined as the owner, before any role switch) =====================
-- helper: build a photo insert for feature :f with overrides
create function qtest.photo_sql(p_feature text, p_id text, p_path text, p_thumb text, p_mime text default 'image/webp', p_w int default 800, p_h int default 600, p_size int default 100000)
returns text language sql as $$
  select format($f$insert into public.photos (id, feature_id, storage_path, thumbnail_path, mime_type, width, height, file_size) values (%L, %L, %L, %L, %L, %s, %s, %s)$f$,
                p_id, p_feature, p_path, p_thumb, p_mime, p_w, p_h, p_size) $$;
create function qtest.good_path(p_feature text, p_id text, p_thumb boolean default false, p_ext text default 'webp', p_project text default null)
returns text language sql as $$ select coalesce(p_project, qtest.get('p1')) || '/' || p_feature || '/' || p_id || case when p_thumb then '_thumb.' else '.' end || p_ext $$;

-- helper for object inserts (owner_id mimics what the Storage API records)
create function qtest.obj_sql(p_bucket text, p_name text) returns text language sql as $$
  select format($f$insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, (select auth.uid())::text)$f$, p_bucket, p_name) $$;


select qtest.as_user('S');
select qtest.put('p1', public.create_project('Survey')::text);
select qtest.put('p2', public.create_project('Other project')::text);
select qtest.as_owner();
insert into public.project_members (project_id, user_id, role) values
  (qtest.get('p1')::uuid, qtest.u('A'), 'admin'),
  (qtest.get('p1')::uuid, qtest.u('E'), 'editor'),
  (qtest.get('p1')::uuid, qtest.u('C'), 'contributor'),
  (qtest.get('p1')::uuid, qtest.u('D'), 'contributor'),
  (qtest.get('p1')::uuid, qtest.u('V'), 'viewer'),
  (qtest.get('p2')::uuid, qtest.u('E'), 'contributor');   -- E: editor in p1, contributor in p2 (cross-project upload case)

select qtest.as_user('E');
select qtest.put('lPts',   qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Points', 'Point') returning id::text$$));
select qtest.put('lRoads', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Roads', 'LineString') returning id::text$$));
select qtest.put('lAreas', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Areas', 'Polygon') returning id::text$$));
select qtest.as_user('S');
select qtest.put('lOther', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p2')::uuid, 'Elsewhere') returning id::text$$));

-- ===================== 1. custom_fields: permissions and shape =====================
select qtest.as_user('C');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Nope', 'nope', 'text')$$, '42501');
select qtest.as_user('V');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Nope', 'nope', 'text')$$, '42501');
select qtest.as_user('X');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Nope', 'nope', 'text')$$, '42501');

select qtest.as_user('E');
select qtest.put('fText',   qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, '  Species ', 'species', 'text') returning id::text$$));
select qtest.check((select name from public.custom_fields where id = qtest.get('fText')::uuid) = 'Species', 'field name is trimmed');
select qtest.put('fInt',    qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Trunk count', 'trunks', 'integer') returning id::text$$));
select qtest.put('fNum',    qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Height', 'height_m', 'decimal') returning id::text$$));
select qtest.put('fDate',   qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Planted', 'planted', 'date') returning id::text$$));
select qtest.put('fDt',     qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Inspected at', 'inspected_at', 'datetime') returning id::text$$));
select qtest.put('fBool',   qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Protected', 'protected', 'boolean') returning id::text$$));
select qtest.put('fUrl',    qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Reference', 'ref_url', 'url') returning id::text$$));
select qtest.put('fSel',    qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Condition', 'condition', 'select', '["good","fair","poor"]') returning id::text$$));
select qtest.put('fMulti',  qtest.ins($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Issues', 'issues', 'multiselect', '["leaning","pests","dead wood"]') returning id::text$$));
-- Only on the road layer.
select qtest.put('fSurf',   qtest.ins($$insert into public.custom_fields (project_id, layer_id, name, field_key, field_type, required, options) values (qtest.get('p1')::uuid, qtest.get('lRoads')::uuid, 'Surface', 'surface', 'select', true, '["asphalt","gravel"]') returning id::text$$));

-- shape rules
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Dup', 'species', 'text')$$, '23505');        -- unique per project
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Bad', 'Has Caps', 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Bad', '1abc', 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Bad', 'a-b', 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Bad', repeat('a', 41), 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, '   ', 'blank_name', 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, repeat('n', 81), 'long_name', 'text')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Bad', 'bad_type', 'color')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'Sel', 'sel_none', 'select')$$, '23514');                   -- select needs options
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_obj', 'select', '{"a":1}')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Txt', 'txt_obj', 'text', '"x"')$$, '23514');
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_many', 'select', (select jsonb_agg('o' || i) from generate_series(1, 101) i))$$, '23514');
select qtest.expect_error($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_dup', 'select', '["a","a"]')$$, 'invalid_options');
select qtest.expect_error($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_num', 'select', '["a",2]')$$, 'invalid_options');
select qtest.expect_error($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_blank', 'select', '["a","  "]')$$, 'invalid_options');
select qtest.expect_error($$insert into public.custom_fields (project_id, name, field_key, field_type, options) values (qtest.get('p1')::uuid, 'Sel', 'sel_long', 'select', jsonb_build_array(repeat('x', 101)))$$, 'invalid_options');
select qtest.expect_error($$insert into public.custom_fields (project_id, layer_id, name, field_key, field_type) values (qtest.get('p1')::uuid, qtest.get('lOther')::uuid, 'Cross', 'cross', 'text')$$, 'layer_not_found');   -- layer from another project
select qtest.expect_state($$insert into public.custom_fields (project_id, name, field_key, field_type, id) values (qtest.get('p1')::uuid, 'Forged', 'forged', 'text', gen_random_uuid())$$, '42501');           -- no grant on id

-- updates: only name/options/required/display_order; identity is immutable
select qtest.check(qtest.affected($$update public.custom_fields set name = ' Tree species ', required = true, display_order = 3 where id = qtest.get('fText')::uuid$$) = 1, 'editor updates a field');
select qtest.check((select name = 'Tree species' and required and display_order = 3 from public.custom_fields where id = qtest.get('fText')::uuid), 'update stored (name trimmed)');
select qtest.expect_state($$update public.custom_fields set field_key = 'other' where id = qtest.get('fText')::uuid$$, '42501');
select qtest.expect_state($$update public.custom_fields set field_type = 'number' where id = qtest.get('fText')::uuid$$, '42501');
select qtest.expect_state($$update public.custom_fields set project_id = qtest.get('p2')::uuid where id = qtest.get('fText')::uuid$$, '42501');
select qtest.expect_state($$update public.custom_fields set layer_id = qtest.get('lPts')::uuid where id = qtest.get('fText')::uuid$$, '42501');
select qtest.expect_error($$update public.custom_fields set options = '["x","x"]' where id = qtest.get('fSel')::uuid$$, 'invalid_options');
select qtest.expect_state($$update public.custom_fields set options = '[]' where id = qtest.get('fSel')::uuid$$, '23514');   -- select must keep options
select qtest.check(qtest.affected($$update public.custom_fields set options = '["good","fair","poor","dead"]' where id = qtest.get('fSel')::uuid$$) = 1, 'editor adds an option');
-- The identity-guard in the trigger also holds for a caller who bypasses column grants (service role / owner).
select qtest.as_owner();
update public.custom_fields set field_key = 'hijack', field_type = 'number', project_id = qtest.get('p2')::uuid where id = qtest.get('fText')::uuid;
select qtest.check((select field_key = 'species' and field_type = 'text' and project_id = qtest.get('p1')::uuid from public.custom_fields where id = qtest.get('fText')::uuid), 'trigger pins field identity even without grants');
update public.custom_fields set required = false where id = qtest.get('fText')::uuid;

-- reads
select qtest.as_user('V');
select qtest.check(qtest.n('select 1 from public.custom_fields') = 10, 'viewer reads the field definitions');
select qtest.as_user('X');
select qtest.check(qtest.n('select 1 from public.custom_fields') = 0, 'stranger sees no fields');
select qtest.as_user('C');
select qtest.check(qtest.affected($$update public.custom_fields set name = 'hack' where id = qtest.get('fText')::uuid$$) = 0, 'contributor cannot edit fields');
select qtest.check(qtest.affected($$delete from public.custom_fields where id = qtest.get('fBool')::uuid$$) = 0, 'contributor cannot delete fields');
select qtest.as_user('E');
select qtest.check(qtest.affected($$delete from public.custom_fields where id = qtest.get('fBool')::uuid$$) = 0, 'editor cannot delete fields (admin only)');
select qtest.as_user('A');
select qtest.check(qtest.affected($$delete from public.custom_fields where id = qtest.get('fBool')::uuid$$) = 1, 'admin deletes a field');

-- activity
select qtest.as_owner();
select qtest.check(qtest.n(format($f$select 1 from public.activity_logs where project_id = %L and action = 'field.created'$f$, qtest.get('p1'))) = 10, 'field.created logged for each field');
select qtest.check(qtest.n(format($f$select 1 from public.activity_logs where project_id = %L and action = 'field.deleted' and metadata->>'name' = 'Protected'$f$, qtest.get('p1'))) = 1, 'field.deleted logged');

-- the per-project limit (60)
select qtest.as_user('E');
insert into public.custom_fields (project_id, name, field_key, field_type)
  select qtest.get('p1')::uuid, 'F' || i, 'f' || i, 'text' from generate_series(1, 50) i;       -- 9 existing + 50 = 59... plus one more below
select qtest.check(qtest.n(format('select 1 from public.custom_fields where project_id = %L', qtest.get('p1'))) = 59, 'bulk fields inserted');
insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'F60', 'f60', 'text');
select qtest.expect_error($$insert into public.custom_fields (project_id, name, field_key, field_type) values (qtest.get('p1')::uuid, 'F61', 'f61', 'text')$$, 'field_limit');
select qtest.as_user('A');
delete from public.custom_fields where project_id = qtest.get('p1')::uuid and field_key ~ '^f[0-9]+$';
select qtest.check(qtest.n(format('select 1 from public.custom_fields where project_id = %L', qtest.get('p1'))) = 9, 'cleanup of bulk fields');

-- ===================== 2. feature properties are validated against the fields =====================
select qtest.as_user('C');
select qtest.put('fPt', qtest.ins($$insert into public.features (layer_id, geometry, title, properties)
  values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.8243,-7.5561]}', 'Tree 1',
          '{"species":"Teak","trunks":2,"height_m":12.5,"planted":"2020-03-01","inspected_at":"2026-11-09T08:30:00+07:00","ref_url":"https://example.com/t/1","condition":"good","issues":["pests","leaning"],"unknown_key":{"keep":true},"surface":"ignored here"}')
  returning id::text$$));
select qtest.check((select properties->>'species' from public.features where id = qtest.get('fPt')::uuid) = 'Teak', 'valid properties are stored');
select qtest.check((select properties ? 'unknown_key' from public.features where id = qtest.get('fPt')::uuid), 'unknown keys are kept (imports keep their attributes)');

-- one invalid value per type
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"species":42}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', jsonb_build_object('species', repeat('x', 2001)))$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"trunks":2.5}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"trunks":"2"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"height_m":"tall"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"planted":"2026-02-30"}')$$, 'invalid_property');   -- shape ok, not a real date
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"planted":"01/03/2020"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"inspected_at":"yesterday"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"inspected_at":"2026-13-01T00:00"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"ref_url":"javascript:alert(1)"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"ref_url":"https://exa mple.com"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"condition":"excellent"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"condition":["good"]}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"issues":"pests"}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"issues":["pests","pests"]}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"issues":["pests","fire"]}')$$, 'invalid_property');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"issues":[1]}')$$, 'invalid_property');
-- The offending key is reported in DETAIL, not the message.
do $$ begin
  begin
    insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"trunks":1.5}');
  exception when others then
    declare d text; begin get stacked diagnostics d = pg_exception_detail; perform qtest.check(d = 'trunks', 'invalid_property names the field in DETAIL'); end;
    return;
  end;
  raise exception 'ASSERT FAILED: expected invalid_property';
end $$;
-- empty values are treated as "not provided" for optional fields
insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '{"species":"","trunks":null,"issues":[],"condition":null}');
-- table-level shape of properties
select qtest.expect_state($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '[1,2]')$$, '23514');
select qtest.expect_state($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', '"text"')$$, '23514');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', (select jsonb_object_agg('k' || i, 1) from generate_series(1, 201) i))$$, 'invalid_property');

-- required, and scoped to one layer
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110,-7],[110.001,-7]]}', '{}')$$, 'missing_required');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110,-7],[110.001,-7]]}', '{"surface":""}')$$, 'missing_required');
select qtest.expect_error($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110,-7],[110.001,-7]]}', '{"surface":null}')$$, 'missing_required');
select qtest.put('fRoad', qtest.ins($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110,-7],[110.001,-7]]}', '{"surface":"gravel"}') returning id::text$$));
select qtest.check(qtest.n($$select 1 from public.features where layer_id = (select qtest.get('lPts')::uuid) and properties ? 'surface'$$) >= 1, 'a layer-scoped field does not apply to other layers (its key is just an unknown key there)');

-- editing a legacy feature is not blocked by a required field added later
select qtest.as_user('E');
insert into public.custom_fields (project_id, name, field_key, field_type, required) values (qtest.get('p1')::uuid, 'Owner name', 'owner_name', 'text', true);
select qtest.as_user('C');
select qtest.check(qtest.affected($$update public.features set title = 'Tree 1 (renamed)' where id = qtest.get('fPt')::uuid$$) = 1, 'title edit is not blocked by a newly required field');
select qtest.check(qtest.affected($$update public.features set geometry = '{"type":"Point","coordinates":[110.8244,-7.5561]}' where id = qtest.get('fPt')::uuid$$) = 1, 'geometry edit is not blocked by a newly required field');
select qtest.expect_error($$update public.features set properties = '{"species":"Pine"}' where id = qtest.get('fPt')::uuid$$, 'missing_required');   -- touching properties re-checks
select qtest.check(qtest.affected($$update public.features set properties = '{"species":"Pine","owner_name":"Perhutani"}' where id = qtest.get('fPt')::uuid$$) = 1, 'properties update passes once required values are present');
select qtest.expect_error($$update public.features set properties = '{"owner_name":"x","trunks":0.1}' where id = qtest.get('fPt')::uuid$$, 'invalid_property');
select qtest.as_user('E');
delete from public.custom_fields where field_key = 'owner_name';   -- (editor cannot; expect nothing deleted)
select qtest.check(qtest.n($$select 1 from public.custom_fields where field_key = 'owner_name'$$) = 1, 'editor still cannot delete a field');
select qtest.as_user('A');
delete from public.custom_fields where field_key = 'owner_name';

-- ===================== 3. gps_tracks and create_feature_from_track =====================
select qtest.as_user('C');
-- 0.001 degree of latitude at -7 is about 110.6 m on the WGS 84 spheroid.
select qtest.put('trk1', qtest.ins($$select public.create_feature_from_track(
    qtest.get('lRoads')::uuid, 'line',
    '{"type":"LineString","coordinates":[[110,-7],[110,-7.0005],[110,-7.001]]}',
    '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}',
    now() - interval '10 minutes', now() - interval '1 minute',
    '{"mean_accuracy_m":4.2,"fixes":3,"device":"phone"}', 'Track A', 'path', 'walked', null, '{"surface":"asphalt"}')::text$$));
select qtest.check((select source = 'gps' and track_id is not null and captured_at is not null from public.features where id = qtest.get('trk1')::uuid), 'feature is marked gps and linked to its track');
select qtest.check((select survey_date = current_date from public.features where id = qtest.get('trk1')::uuid), 'survey_date defaults to today');
select qtest.check((select created_by = qtest.u('C') from public.features where id = qtest.get('trk1')::uuid), 'created_by is the caller');
select qtest.put('tid', (select track_id::text from public.features where id = qtest.get('trk1')::uuid));
select qtest.check((select distance_meters between 110 and 111.5 from public.gps_tracks where id = qtest.get('tid')::uuid), 'distance computed on the spheroid (about 110.6 m)');
select qtest.check((select duration_seconds = 540 from public.gps_tracks where id = qtest.get('tid')::uuid), 'duration computed from the timestamps (9 minutes)');
select qtest.check((select point_count = 3 and mode = 'line' and user_id = qtest.u('C') and project_id = qtest.get('p1')::uuid from public.gps_tracks where id = qtest.get('tid')::uuid), 'point count, mode, user and project derived');
select qtest.check((select accuracy_metadata->>'device' = 'phone' from public.gps_tracks where id = qtest.get('tid')::uuid), 'accuracy metadata stored');
select qtest.check((select extensions.st_npoints(geometry) = 2 from public.features where id = qtest.get('trk1')::uuid), 'the feature keeps its own (simplified) geometry; the raw path stays in the track');

-- the client cannot forge measured values
select qtest.expect_state($$insert into public.gps_tracks (layer_id, mode, geometry, started_at, ended_at, distance_meters) values (qtest.get('lRoads')::uuid, 'line', extensions.st_geomfromgeojson('{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}'), now() - interval '5 minutes', now(), 999999)$$, '42501');
select qtest.expect_state($$insert into public.gps_tracks (layer_id, mode, geometry, started_at, ended_at, user_id) values (qtest.get('lRoads')::uuid, 'line', extensions.st_geomfromgeojson('{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}'), now() - interval '5 minutes', now(), qtest.u('S'))$$, '42501');
select qtest.expect_state($$insert into public.gps_tracks (layer_id, mode, geometry, started_at, ended_at, project_id) values (qtest.get('lRoads')::uuid, 'line', extensions.st_geomfromgeojson('{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}'), now() - interval '5 minutes', now(), qtest.get('p2')::uuid)$$, '42501');
-- direct insert still ignores nothing it should not: derived columns are computed even though the client never supplies them
select qtest.put('trk2', qtest.ins($$insert into public.gps_tracks (layer_id, mode, geometry, started_at, ended_at) values (qtest.get('lRoads')::uuid, 'line', extensions.st_geomfromgeojson('{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}'), now() - interval '5 minutes', now()) returning id::text$$));
select qtest.check((select distance_meters between 110 and 111.5 and duration_seconds = 300 and point_count = 2 from public.gps_tracks where id = qtest.get('trk2')::uuid), 'direct insert: derived columns computed by the database');

-- invalid tracks
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '1 minute', now() - interval '10 minutes')$$, 'invalid_time');   -- ends before it starts
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now(), now() + interval '1 hour')$$, 'invalid_time');         -- in the future
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '8 days', now())$$, 'invalid_time');          -- longer than 7 days
select qtest.expect_any_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$);   -- one point is not a track
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[181,-7]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, 'invalid_coordinates');
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-91]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, 'invalid_coordinates');
select qtest.expect_state($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'drone', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, '23514');
select qtest.expect_state($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now(), '[1]')$$, '23514');
select qtest.expect_state($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now(), jsonb_build_object('blob', repeat('x', 9000)))$$, '23514');
-- a Point is not a track
select qtest.expect_any_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"Point","coordinates":[110,-7]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$);

-- atomic: when the feature half fails, no track is left behind
select qtest.check(qtest.n(format('select 1 from public.gps_tracks where project_id = %L', qtest.get('p1'))) = 2, 'two tracks so far');
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lPts')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, 'geometry_type_mismatch');
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now(), '{}', null, null, null, null, '{"surface":"cobblestone"}')$$, 'invalid_property');
select qtest.check(qtest.n(format('select 1 from public.gps_tracks where project_id = %L', qtest.get('p1'))) = 2, 'a failed save leaves no track behind (one call = one transaction, as through PostgREST)');

-- who may record
select qtest.as_user('V');
select qtest.expect_state($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, '42501');
select qtest.as_user('X');
select qtest.expect_error($$select public.create_feature_from_track(qtest.get('lRoads')::uuid, 'line', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', now() - interval '2 minutes', now())$$, 'layer_not_found');
select qtest.as_anon();
select qtest.expect_denied($$select public.create_feature_from_track(gen_random_uuid(), 'line', '{}', '{}', now(), now())$$);
select qtest.check(not has_function_privilege('anon', 'public.create_feature_from_track(uuid,text,jsonb,jsonb,timestamptz,timestamptz,jsonb,text,text,text,date,jsonb)', 'execute')
               and has_function_privilege('authenticated', 'public.create_feature_from_track(uuid,text,jsonb,jsonb,timestamptz,timestamptz,jsonb,text,text,text,date,jsonb)', 'execute'), 'create_feature_from_track: authenticated only');

-- polygon mode
select qtest.as_user('D');
select qtest.put('trkPoly', qtest.ins($$select public.create_feature_from_track(
    qtest.get('lAreas')::uuid, 'polygon',
    '{"type":"LineString","coordinates":[[110,-7],[110.001,-7],[110.001,-7.001],[110,-7.001]]}',
    '{"type":"Polygon","coordinates":[[[110,-7],[110.001,-7],[110.001,-7.001],[110,-7.001],[110,-7]]]}',
    now() - interval '6 minutes', now() - interval '1 minute')::text$$));
select qtest.check((select area_m2 between 12000 and 12500 from (select extensions.st_area(geometry::extensions.geography) area_m2 from public.features where id = qtest.get('trkPoly')::uuid) q), 'polygon from a GPS walk has a plausible area (about 12,200 m2)');

-- direct feature inserts: provenance rules
select qtest.as_user('C');
select qtest.expect_error($$insert into public.features (layer_id, geometry, source) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', 'import')$$, 'forbidden_source');
select qtest.put('fGps', qtest.ins($$insert into public.features (layer_id, geometry, source, gps_accuracy_m, captured_at) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.8243,-7.5561]}', 'gps', 3.5, now() - interval '5 seconds') returning id::text$$));
select qtest.check((select source = 'gps' and gps_accuracy_m = 3.5 and captured_at is not null from public.features where id = qtest.get('fGps')::uuid), 'GPS point keeps accuracy and capture time');
select qtest.put('fMan', qtest.ins($$insert into public.features (layer_id, geometry, gps_accuracy_m, captured_at) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.8243,-7.5561]}', 3.5, now()) returning id::text$$));
select qtest.check((select source = 'manual' and gps_accuracy_m is null and captured_at is null from public.features where id = qtest.get('fMan')::uuid), 'manual features cannot claim GPS accuracy');
select qtest.expect_state($$insert into public.features (layer_id, geometry, source, gps_accuracy_m) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', 'gps', -1)$$, '23514');
select qtest.expect_state($$insert into public.features (layer_id, geometry, source) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', 'satellite')$$, '23514');
-- a track must exist, belong to the project and to the caller
select qtest.expect_error($$insert into public.features (layer_id, geometry, track_id) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', gen_random_uuid())$$, 'invalid_track');
select qtest.as_user('D');
select qtest.expect_error($$insert into public.features (layer_id, geometry, track_id) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110,-7],[110,-7.001]]}', qtest.get('tid')::uuid)$$, 'invalid_track');   -- C's track
-- provenance is immutable through normal updates
select qtest.as_user('C');
select qtest.expect_state($$update public.features set source = 'manual' where id = qtest.get('fGps')::uuid$$, '42501');
select qtest.expect_state($$update public.features set gps_accuracy_m = 0.1 where id = qtest.get('fGps')::uuid$$, '42501');
select qtest.expect_state($$update public.features set track_id = null where id = qtest.get('trk1')::uuid$$, '42501');
select qtest.as_owner();
update public.features set source = 'import', gps_accuracy_m = 99, captured_at = null where id = qtest.get('fGps')::uuid;
select qtest.check((select source = 'gps' and gps_accuracy_m = 3.5 and captured_at is not null from public.features where id = qtest.get('fGps')::uuid), 'trigger pins provenance even for privileged updates');
-- trusted server-side jobs (no signed-in user) may mark imports
select qtest.put('fImp', qtest.ins($$insert into public.features (layer_id, geometry, source, created_by) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[2,2]}', 'import', qtest.u('S')) returning id::text$$));
select qtest.check((select source = 'import' from public.features where id = qtest.get('fImp')::uuid), 'service-side job may insert source=import');

-- tracks: reads and deletes
select qtest.as_user('V');
select qtest.check(qtest.n('select 1 from public.gps_tracks') >= 3, 'viewer reads tracks');
select qtest.check(qtest.affected($$delete from public.gps_tracks where id = qtest.get('tid')::uuid$$) = 0, 'viewer cannot delete a track');
select qtest.as_user('X');
select qtest.check(qtest.n('select 1 from public.gps_tracks') = 0, 'stranger sees no tracks');
select qtest.as_user('C');
select qtest.check(qtest.affected($$delete from public.gps_tracks where id = qtest.get('tid')::uuid$$) = 0, 'contributor cannot delete tracks');
select qtest.as_user('E');
select qtest.check(qtest.affected($$delete from public.gps_tracks where id = qtest.get('tid')::uuid$$) = 1, 'editor deletes a track');
select qtest.check((select track_id is null and source = 'gps' from public.features where id = qtest.get('trk1')::uuid), 'deleting a track keeps the feature (track_id set null) and keeps its provenance');
select qtest.check((select get_f is not null from (select public.get_feature(qtest.get('trk1')::uuid) get_f) q), 'feature without a track still loads');

-- get_feature reports provenance and the track
select qtest.as_user('C');
select qtest.check((public.get_feature(qtest.get('trkPoly')::uuid)->>'source') = 'gps'
               and (public.get_feature(qtest.get('trkPoly')::uuid)->'track'->>'mode') = 'polygon'
               and (public.get_feature(qtest.get('trkPoly')::uuid)->'track'->>'points')::int = 4
               and (public.get_feature(qtest.get('trkPoly')::uuid)->'track'->>'duration_s')::int = 300, 'get_feature includes source and the GPS track summary');
select qtest.check((public.get_feature(qtest.get('fGps')::uuid)->>'gps_accuracy_m')::numeric = 3.5 and (public.get_feature(qtest.get('fGps')::uuid)->'track') = 'null'::jsonb, 'get_feature: accuracy for a GPS point, null track');
select qtest.check((public.get_feature(qtest.get('fMan')::uuid)->>'source') = 'manual', 'get_feature: manual source');

-- ===================== 4. photos (metadata) =====================
select qtest.put('ph1', gen_random_uuid()::text);
select qtest.as_user('C');
-- contributor adds a photo to a feature they created
select qtest.check(qtest.affected(format($f$insert into public.photos (id, feature_id, storage_path, thumbnail_path, original_filename, mime_type, width, height, file_size)
  values (%L, %L, %L, %L, 'IMG_1.jpg', 'image/webp', 1600, 1200, 180000)$f$,
  qtest.get('ph1'), qtest.get('fPt'),
  qtest.get('p1') || '/' || qtest.get('fPt') || '/' || qtest.get('ph1') || '.webp',
  qtest.get('p1') || '/' || qtest.get('fPt') || '/' || qtest.get('ph1') || '_thumb.webp')) = 1, 'contributor adds a photo to their own feature');
select qtest.check((select project_id = qtest.get('p1')::uuid and created_by = qtest.u('C') from public.photos where id = qtest.get('ph1')::uuid), 'project and creator derived');

select qtest.put('ph2', gen_random_uuid()::text);
-- paths must match the row's own project/feature/id
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fMan'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), 'invalid_path');   -- another feature's folder
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), false, 'webp', qtest.get('p2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), 'invalid_path');   -- another project's folder
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), false, 'jpg'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), 'invalid_path');         -- extension does not match the MIME type
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), gen_random_uuid()::text), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), 'invalid_path');   -- not named after its own id
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'))), 'invalid_path');                         -- thumbnail path must be the _thumb one
select qtest.expect_error(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), '../../etc/passwd', qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), 'invalid_path');
-- value limits
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/png'), '23514');
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/svg+xml'), '23514');
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/webp', 8001, 600), '23514');
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/webp', 0, 600), '23514');
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/webp', 800, 600, 2000001), '23514');
select qtest.expect_state(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), 'image/webp', 800, 600, 0), '23514');
select qtest.expect_error(qtest.photo_sql(gen_random_uuid()::text, qtest.get('ph2'), 'a', 'b'), 'feature_not_found');
-- forging derived columns
select qtest.expect_state(format($f$insert into public.photos (id, feature_id, storage_path, thumbnail_path, mime_type, width, height, file_size, created_by) values (%L, %L, %L, %L, 'image/webp', 1, 1, 1, %L)$f$,
  qtest.get('ph2'), qtest.get('fPt'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true), qtest.u('S')), '42501');
select qtest.expect_state(format($f$insert into public.photos (id, feature_id, project_id, storage_path, thumbnail_path, mime_type, width, height, file_size) values (%L, %L, %L, %L, %L, 'image/webp', 1, 1, 1)$f$,
  qtest.get('ph2'), qtest.get('fPt'), qtest.get('p2'), qtest.good_path(qtest.get('fPt'), qtest.get('ph2')), qtest.good_path(qtest.get('fPt'), qtest.get('ph2'), true)), '42501');

-- role rules: C may not attach photos to D's feature; E may; V and X may not
select qtest.as_user('D');
select qtest.put('fD', qtest.ins($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.9,-7.5]}') returning id::text$$));
select qtest.as_user('C');
select qtest.expect_state(qtest.photo_sql(qtest.get('fD'), qtest.get('ph2'), qtest.good_path(qtest.get('fD'), qtest.get('ph2')), qtest.good_path(qtest.get('fD'), qtest.get('ph2'), true)), '42501');
select qtest.as_user('V');
select qtest.expect_state(qtest.photo_sql(qtest.get('fD'), qtest.get('ph2'), qtest.good_path(qtest.get('fD'), qtest.get('ph2')), qtest.good_path(qtest.get('fD'), qtest.get('ph2'), true)), '42501');
select qtest.as_user('X');
select qtest.expect_error(qtest.photo_sql(qtest.get('fD'), qtest.get('ph2'), qtest.good_path(qtest.get('fD'), qtest.get('ph2')), qtest.good_path(qtest.get('fD'), qtest.get('ph2'), true)), 'feature_not_found');
select qtest.as_user('E');
select qtest.check(qtest.affected(qtest.photo_sql(qtest.get('fD'), qtest.get('ph2'), qtest.good_path(qtest.get('fD'), qtest.get('ph2')), qtest.good_path(qtest.get('fD'), qtest.get('ph2'), true))) = 1, 'editor adds a photo to anyone''s feature');

-- limit of 20 per feature
select qtest.as_user('E');
do $$
declare i int; pid uuid;
begin
  for i in 1..18 loop   -- fD already has 1 → 19
    pid := gen_random_uuid();
    execute qtest.photo_sql(qtest.get('fD'), pid::text, qtest.good_path(qtest.get('fD'), pid::text), qtest.good_path(qtest.get('fD'), pid::text, true));
  end loop;
  pid := gen_random_uuid();
  execute qtest.photo_sql(qtest.get('fD'), pid::text, qtest.good_path(qtest.get('fD'), pid::text), qtest.good_path(qtest.get('fD'), pid::text, true));   -- 20th
end $$;
select qtest.check(qtest.n(format('select 1 from public.photos where feature_id = %L', qtest.get('fD'))) = 20, 'twenty photos allowed');
select qtest.put('ph21', gen_random_uuid()::text);
select qtest.expect_error(qtest.photo_sql(qtest.get('fD'), qtest.get('ph21'), qtest.good_path(qtest.get('fD'), qtest.get('ph21')), qtest.good_path(qtest.get('fD'), qtest.get('ph21'), true)), 'photo_limit');

-- reads and deletes
select qtest.as_user('V');
select qtest.check(qtest.n('select 1 from public.photos') = 21, 'viewer reads photo metadata');
select qtest.check(qtest.affected($$delete from public.photos where id = qtest.get('ph1')::uuid$$) = 0, 'viewer cannot delete photos');
select qtest.as_user('X');
select qtest.check(qtest.n('select 1 from public.photos') = 0, 'stranger sees no photos');
select qtest.as_user('D');
select qtest.check(qtest.affected($$delete from public.photos where id = qtest.get('ph1')::uuid$$) = 0, 'a contributor cannot delete another contributor''s photo');
select qtest.as_user('C');
select qtest.check(qtest.affected($$delete from public.photos where id = qtest.get('ph1')::uuid$$) = 1, 'a contributor deletes their own photo');
select qtest.as_user('E');
select qtest.check(qtest.affected($$delete from public.photos where feature_id = qtest.get('fD')::uuid$$) = 20, 'editor deletes any photo');
-- photos go with their feature
select qtest.as_user('C');
select qtest.put('ph3', gen_random_uuid()::text);
select qtest.check(qtest.affected(qtest.photo_sql(qtest.get('fPt'), qtest.get('ph3'), qtest.good_path(qtest.get('fPt'), qtest.get('ph3')), qtest.good_path(qtest.get('fPt'), qtest.get('ph3'), true))) = 1, 'photo for cascade test');
select qtest.as_user('E');
select qtest.check(qtest.affected($$delete from public.features where id = qtest.get('fPt')::uuid$$) = 1, 'editor deletes the feature');
select qtest.as_owner();
select qtest.check(qtest.n($$select 1 from public.photos where id = qtest.get('ph3')::uuid$$) = 0, 'photo rows are removed with their feature');

-- ===================== 5. Storage policies (bucket "photos") =====================
select qtest.as_owner();
select qtest.check((select not public and file_size_limit = 2097152 and allowed_mime_types = array['image/webp','image/jpeg'] from storage.buckets where id = 'photos'), 'photos bucket is private, 2 MB, webp/jpeg only');
select qtest.as_user('C');
select qtest.put('sfC', qtest.ins($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.1,-7.1]}') returning id::text$$));
select qtest.as_user('D');
select qtest.put('sfD', qtest.ins($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.2,-7.2]}') returning id::text$$));

select qtest.as_user('C');
select qtest.check(qtest.affected(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfC') || '/a.webp')) = 1, 'contributor uploads to their own feature''s folder');
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfD') || '/a.webp'), '42501');          -- someone else's feature
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p2') || '/' || qtest.get('sfC') || '/a.webp'), '42501');          -- feature id under another project's folder
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfC') || '/deep/a.webp'), '42501');     -- wrong depth
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('sfC') || '/a.webp'), '42501');                                     -- missing project folder
select qtest.expect_state(qtest.obj_sql('photos', 'not-a-uuid/' || qtest.get('sfC') || '/a.webp'), '42501');
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p1') || '/not-a-uuid/a.webp'), '42501');
select qtest.expect_state(qtest.obj_sql('other-bucket', qtest.get('p1') || '/' || qtest.get('sfC') || '/a.webp'), '42501');     -- policies only cover this bucket
select qtest.as_user('V');
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfC') || '/v.webp'), '42501');
select qtest.as_user('X');
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfC') || '/x.webp'), '42501');
select qtest.as_user('E');
select qtest.check(qtest.affected(qtest.obj_sql('photos', qtest.get('p1') || '/' || qtest.get('sfD') || '/e.webp')) = 1, 'editor uploads to anyone''s feature');
-- E may write in both projects and may edit sfC, but the feature lives in p1: the folder and the feature must belong together.
select qtest.expect_state(qtest.obj_sql('photos', qtest.get('p2') || '/' || qtest.get('sfC') || '/cross.webp'), '42501');

-- who can read the object rows (signed URLs are only issued for rows the caller can select)
select qtest.as_user('V');
select qtest.check(qtest.n($$select 1 from storage.objects where bucket_id = 'photos'$$) = 2, 'viewer can read project photos');
select qtest.as_user('X');
select qtest.check(qtest.n($$select 1 from storage.objects where bucket_id = 'photos'$$) = 0, 'stranger cannot read project photos');
select qtest.as_anon();
select qtest.check(qtest.n($$select 1 from storage.objects where bucket_id = 'photos'$$) = 0, 'anon cannot read project photos');

-- deletes: own object or editor+
select qtest.as_user('D');
select qtest.check(qtest.affected($$delete from storage.objects where bucket_id = 'photos' and name like '%/a.webp'$$) = 0, 'a contributor cannot delete another user''s object');
select qtest.as_user('C');
select qtest.check(qtest.affected($$delete from storage.objects where bucket_id = 'photos' and name like '%/e.webp'$$) = 0, 'a contributor cannot delete an editor''s object');
select qtest.check(qtest.affected($$delete from storage.objects where bucket_id = 'photos' and name like '%/a.webp'$$) = 1, 'a contributor deletes their own object');
select qtest.as_user('V');
select qtest.check(qtest.affected($$delete from storage.objects where bucket_id = 'photos'$$) = 0, 'viewer cannot delete objects');
select qtest.as_user('E');
select qtest.check(qtest.affected($$delete from storage.objects where bucket_id = 'photos' and name like '%/e.webp'$$) = 1, 'editor deletes objects');
-- helper function grants
select qtest.as_owner();
select qtest.check(not has_function_privilege('anon', 'private.try_uuid(text)', 'execute') and not has_function_privilege('anon', 'private.can_edit_feature(uuid)', 'execute')
               and not has_function_privilege('anon', 'private.validate_properties(uuid,uuid,jsonb,boolean)', 'execute'), 'helper functions are not executable by anon');

-- ===================== 6. users that created things can be deleted (Phase 3 fix + new FKs) =====================
select qtest.as_owner();
select qtest.check((select created_by = qtest.u('E') from public.layers where id = qtest.get('lPts')::uuid), 'layer created by E');
select qtest.check(qtest.affected($$delete from public.project_members where user_id = qtest.u('E')$$) = 2, 'E leaves both projects');
select qtest.check(qtest.affected($$delete from auth.users where id = qtest.u('E')$$) = 1, 'a user who created layers, fields and photos can be deleted');
select qtest.check((select created_by is null from public.layers where id = qtest.get('lPts')::uuid), 'layers.created_by is set null');
select qtest.check(qtest.affected($$delete from auth.users where id = qtest.u('C')$$) = 1, 'a contributor with features, tracks and photos can be deleted');
select qtest.check(qtest.n(format('select 1 from public.gps_tracks where user_id is null and project_id = %L', qtest.get('p1'))) >= 1, 'gps_tracks.user_id is set null');
select qtest.check(qtest.n(format('select 1 from public.features where created_by is null and project_id = %L', qtest.get('p1'))) >= 1, 'features.created_by is set null');

-- ===================== 7. anonymous access (grant layer) =====================
select qtest.as_anon();
select qtest.expect_denied($$select 1 from public.custom_fields$$);
select qtest.expect_denied($$select 1 from public.gps_tracks$$);
select qtest.expect_denied($$select 1 from public.photos$$);
select qtest.expect_denied($$insert into public.custom_fields (project_id, name, field_key, field_type) values (gen_random_uuid(), 'x', 'x', 'text')$$);
select qtest.expect_denied($$insert into public.photos (feature_id, storage_path, thumbnail_path, mime_type, width, height, file_size) values (gen_random_uuid(), 'a', 'b', 'image/webp', 1, 1, 1)$$);
select qtest.expect_denied($$delete from public.gps_tracks$$);

-- ===================== 8. cascades =====================
select qtest.as_user('S');
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p1')::uuid$$) = 1, 'project with fields, tracks and photos deletes cleanly');
select qtest.as_owner();
select qtest.check(qtest.n(format('select 1 from public.custom_fields where project_id = %L', qtest.get('p1'))) = 0
               and qtest.n(format('select 1 from public.gps_tracks where project_id = %L', qtest.get('p1'))) = 0
               and qtest.n(format('select 1 from public.photos where project_id = %L', qtest.get('p1'))) = 0
               and qtest.n(format('select 1 from public.features where project_id = %L', qtest.get('p1'))) = 0, 'cascade leaves nothing behind');
select qtest.check(qtest.n(format($f$select 1 from public.activity_logs where project_id = %L and action = 'field.deleted'$f$, qtest.get('p1'))) = 0, 'no activity rows survive a project delete');

rollback;
\echo 'survey.test.sql: all assertions passed'
