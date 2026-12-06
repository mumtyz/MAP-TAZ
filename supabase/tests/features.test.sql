-- Assertions for 20261108000001_layers_features.sql.
-- Run: psql -q -t -A -o /dev/null -v ON_ERROR_STOP=1 -f supabase/tests/features.test.sql <database>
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

select qtest.as_user('S');
select qtest.put('p1', public.create_project('Field Survey')::text);
select qtest.put('p2', public.create_project('Read Tests')::text);
select qtest.as_owner();
insert into public.project_members (project_id, user_id, role) values
  (qtest.get('p1')::uuid, qtest.u('A'), 'admin'),
  (qtest.get('p1')::uuid, qtest.u('E'), 'editor'),
  (qtest.get('p1')::uuid, qtest.u('C'), 'contributor'),
  (qtest.get('p1')::uuid, qtest.u('D'), 'contributor'),
  (qtest.get('p1')::uuid, qtest.u('V'), 'viewer'),
  (qtest.get('p2')::uuid, qtest.u('V'), 'viewer');

-- ===================== 1. layers =====================
select qtest.as_user('V');
select qtest.expect_state($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, 'Nope')$$, '42501');
select qtest.as_user('C');
select qtest.expect_state($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, 'Nope')$$, '42501');
select qtest.as_user('X');
select qtest.expect_state($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, 'Nope')$$, '42501');

select qtest.as_user('E');
select qtest.put('lPts', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, '  Points ', 'Point') returning id::text$$));
select qtest.put('lRoads', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Roads', 'LineString') returning id::text$$));
select qtest.put('lAreas', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Areas', 'Polygon') returning id::text$$));
select qtest.put('lMixed', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, 'Mixed bag') returning id::text$$));
select qtest.check((select name from public.layers where id = qtest.get('lPts')::uuid) = 'Points', 'layer name trimmed');
select qtest.check((select geometry_type from public.layers where id = qtest.get('lMixed')::uuid) = 'Mixed', 'default geometry type is Mixed');
select qtest.check((select created_by from public.layers where id = qtest.get('lPts')::uuid) = qtest.u('E'), 'created_by comes from the session');
select qtest.expect_state($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, ' ROADS ')$$, '23505');   -- case-insensitive unique
select qtest.expect_state($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, '   ')$$, '23514');
select qtest.expect_state($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p1')::uuid, 'Odd', 'Circle')$$, '23514');
select qtest.expect_state($$insert into public.layers (project_id, name, created_by) values (qtest.get('p1')::uuid, 'Forged', qtest.u('S'))$$, '42501');
select qtest.expect_state($$update public.layers set geometry_type = 'Point' where id = qtest.get('lRoads')::uuid$$, '42501');
select qtest.expect_state($$update public.layers set project_id = qtest.get('p2')::uuid where id = qtest.get('lRoads')::uuid$$, '42501');
select qtest.check(qtest.affected($$update public.layers set name = 'Road network' where id = qtest.get('lRoads')::uuid$$) = 1, 'editor renames layer');
select qtest.as_user('C');
select qtest.check(qtest.affected($$update public.layers set name = 'hack' where id = qtest.get('lRoads')::uuid$$) = 0, 'contributor cannot rename');
select qtest.as_user('E');
select qtest.put('lTemp', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p1')::uuid, 'Temp') returning id::text$$));
select qtest.check(qtest.affected($$delete from public.layers where id = qtest.get('lTemp')::uuid$$) = 0, 'editor cannot delete layers');
select qtest.as_user('A');
select qtest.check(qtest.affected($$delete from public.layers where id = qtest.get('lTemp')::uuid$$) = 1, 'admin deletes layers');
select qtest.as_user('X');
select qtest.check(qtest.n('select 1 from public.layers') = 0, 'stranger sees no layers');
select qtest.as_user('V');
select qtest.check(qtest.n('select 1 from public.layers') = 4, 'viewer sees layers');

-- ===================== 2. feature creation and validation =====================
select qtest.as_user('C');
select qtest.put('fC', qtest.ins($$insert into public.features (layer_id, geometry, title, category)
  values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[110.8243,-7.5561]}', 'Pos 1', 'tree') returning id::text$$));
select qtest.check((select project_id from public.features where id = qtest.get('fC')::uuid) = qtest.get('p1')::uuid, 'project_id derived from the layer');
select qtest.check((select created_by from public.features where id = qtest.get('fC')::uuid) = qtest.u('C'), 'created_by is the contributor');
select qtest.check((select geometry_type from public.features where id = qtest.get('fC')::uuid) = 'Point', 'geometry_type generated');
select qtest.check((select extensions.st_srid(geometry) from public.features where id = qtest.get('fC')::uuid) = 4326, 'stored in EPSG:4326');
select qtest.check((select extensions.st_x(geometry) = 110.8243 and extensions.st_y(geometry) = -7.5561 from public.features where id = qtest.get('fC')::uuid), 'coordinates preserved exactly (Surakarta)');
select qtest.expect_state($$insert into public.features (layer_id, geometry, created_by) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', qtest.u('S'))$$, '42501');
select qtest.expect_state($$insert into public.features (layer_id, geometry, project_id) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}', qtest.get('p2')::uuid)$$, '42501');
select qtest.as_user('V');
select qtest.expect_state($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}')$$, '42501');
select qtest.as_user('X');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"Point","coordinates":[1,1]}')$$, 'layer_not_found');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (gen_random_uuid(), '{"type":"Point","coordinates":[1,1]}')$$, 'layer_not_found');

select qtest.as_user('E');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, 'SRID=4326;POINT EMPTY')$$, 'invalid_geometry');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lAreas')::uuid, '{"type":"Polygon","coordinates":[[[0,0],[1,1],[1,0],[0,1],[0,0]]]}')$$, 'invalid_geometry');
select qtest.expect_any_error($$insert into public.features (layer_id, geometry) values (qtest.get('lAreas')::uuid, '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1]]]}')$$);
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[200,0]}')$$, 'invalid_coordinates');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[0,91]}')$$, 'invalid_coordinates');
-- 3D input is refused by the column type itself (SQLSTATE 22023) before the trigger runs; the app maps it to "unsupported".
select qtest.expect_state($$insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[1,2,3]}')$$, '22023');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"GeometryCollection","geometries":[{"type":"Point","coordinates":[1,2]}]}')$$, 'unsupported_geometry');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"LineString","coordinates":[[1,1],[2,2]]}')$$, 'geometry_type_mismatch');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lRoads')::uuid, '{"type":"Point","coordinates":[1,1]}')$$, 'geometry_type_mismatch');
select qtest.expect_error($$insert into public.features (layer_id, geometry) values (qtest.get('lRoads')::uuid, '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}')$$, 'geometry_type_mismatch');
select qtest.expect_state($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[1,1]}', jsonb_build_object('k', repeat('x', 70000)))$$, '23514');
select qtest.expect_state($$insert into public.features (layer_id, geometry, properties) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[1,1]}', '[1,2]')$$, '23514');
select qtest.expect_state($$insert into public.features (layer_id, geometry, title) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[1,1]}', repeat('t', 201))$$, '23514');
-- valid shapes, including Multi* on single-type layers
select qtest.put('fLine', qtest.ins($$insert into public.features (layer_id, geometry, title) values (qtest.get('lRoads')::uuid, '{"type":"LineString","coordinates":[[110.80,-7.55],[110.90,-7.56]]}', 'Jl. Slamet Riyadi') returning id::text$$));
select qtest.put('fPoly', qtest.ins($$insert into public.features (layer_id, geometry, title) values (qtest.get('lAreas')::uuid, '{"type":"Polygon","coordinates":[[[110.82,-7.56],[110.83,-7.56],[110.83,-7.55],[110.82,-7.55],[110.82,-7.56]]]}', 'Plot A') returning id::text$$));
select qtest.check((select count(*) from public.features where id in (qtest.get('fLine')::uuid, qtest.get('fPoly')::uuid)) = 2, 'valid line and polygon accepted');
insert into public.features (layer_id, geometry) values (qtest.get('lPts')::uuid, '{"type":"MultiPoint","coordinates":[[110.1,-7.1],[110.2,-7.2]]}');
insert into public.features (layer_id, geometry) values (qtest.get('lAreas')::uuid, '{"type":"MultiPolygon","coordinates":[[[[10,10],[11,10],[11,11],[10,10]]],[[[20,20],[21,20],[21,21],[20,20]]]]}');
insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"Point","coordinates":[5,5]}');
insert into public.features (layer_id, geometry) values (qtest.get('lMixed')::uuid, '{"type":"LineString","coordinates":[[5,5],[6,6]]}');

-- ===================== 3. updates and deletes by role =====================
select qtest.as_user('C');
select qtest.check(qtest.affected($$update public.features set title = 'Pos 1b' where id = qtest.get('fC')::uuid$$) = 1, 'contributor edits own feature');
select qtest.check((select updated_by from public.features where id = qtest.get('fC')::uuid) = qtest.u('C'), 'updated_by recorded');
select qtest.check(qtest.affected($$update public.features set title = 'x' where id = qtest.get('fLine')::uuid$$) = 0, 'contributor cannot edit others'' features');
select qtest.expect_state($$update public.features set layer_id = qtest.get('lMixed')::uuid where id = qtest.get('fC')::uuid$$, '42501');
select qtest.expect_state($$update public.features set created_by = qtest.u('S') where id = qtest.get('fC')::uuid$$, '42501');
select qtest.expect_error($$update public.features set geometry = '{"type":"LineString","coordinates":[[1,1],[2,2]]}' where id = qtest.get('fC')::uuid$$, 'geometry_type_mismatch');
select qtest.check(qtest.affected($$update public.features set geometry = '{"type":"Point","coordinates":[110.8250,-7.5570]}' where id = qtest.get('fC')::uuid$$) = 1, 'owner moves own point');
select qtest.check((select extensions.st_x(geometry) = 110.825 from public.features where id = qtest.get('fC')::uuid), 'moved coordinates stored');
select qtest.check(qtest.affected($$delete from public.features where id = qtest.get('fC')::uuid$$) = 0, 'contributor cannot delete, even own');
select qtest.as_user('D');
select qtest.check(qtest.affected($$update public.features set title = 'steal' where id = qtest.get('fC')::uuid$$) = 0, 'other contributor cannot edit');
select qtest.as_user('V');
select qtest.check(qtest.affected($$update public.features set title = 'x' where id = qtest.get('fC')::uuid$$) = 0, 'viewer cannot edit');
select qtest.check(qtest.affected($$delete from public.features where id = qtest.get('fC')::uuid$$) = 0, 'viewer cannot delete');
select qtest.as_user('X');
select qtest.check(qtest.affected($$update public.features set title = 'x' where id = qtest.get('fC')::uuid$$) = 0, 'stranger cannot edit');
select qtest.check(qtest.n('select 1 from public.features') = 0, 'stranger sees no features');
select qtest.as_user('E');
select qtest.check(qtest.affected($$update public.features set title = 'Pos 1c' where id = qtest.get('fC')::uuid$$) = 1, 'editor edits any feature');
select qtest.check((select updated_by = qtest.u('E') and created_by = qtest.u('C') from public.features where id = qtest.get('fC')::uuid), 'updated_by changes, created_by stays');
select qtest.expect_error($$update public.features set geometry = '{"type":"Point","coordinates":[999,0]}' where id = qtest.get('fC')::uuid$$, 'invalid_coordinates');
select qtest.check(qtest.affected($$delete from public.features where id = qtest.get('fC')::uuid$$) = 1, 'editor deletes features');

-- ===================== 4. map reads with verified coordinates (project p2) =====================
select qtest.as_user('S');
select qtest.put('l2Pts', qtest.ins($$insert into public.layers (project_id, name, geometry_type) values (qtest.get('p2')::uuid, 'Towns', 'Point') returning id::text$$));
select qtest.put('l2Other', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p2')::uuid, 'Other') returning id::text$$));
select qtest.put('l2Empty', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p2')::uuid, 'Empty') returning id::text$$));
insert into public.features (layer_id, geometry, title, category, description) values
  (qtest.get('l2Pts')::uuid, '{"type":"Point","coordinates":[110.8243,-7.5561]}', 'Surakarta', 'city', null),
  (qtest.get('l2Pts')::uuid, '{"type":"Point","coordinates":[110.3695,-7.7956]}', 'Yogyakarta', 'city', null),
  (qtest.get('l2Pts')::uuid, '{"type":"Point","coordinates":[110.4203,-6.9667]}', 'Semarang', 'city', null),
  (qtest.get('l2Other')::uuid, '{"type":"LineString","coordinates":[[110.80,-7.60],[110.88,-7.50]]}', 'Jalan Slamet Riyadi', 'road', 'main street'),
  (qtest.get('l2Other')::uuid, '{"type":"Point","coordinates":[110.84,-7.57]}', 'Pasar 100% Fresh', 'market', null),
  (qtest.get('l2Other')::uuid, '{"type":"Point","coordinates":[110.85,-7.58]}', 'Spot_A', 'misc', null);
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, 110.7, -7.7, 110.95, -7.4) -> 'features') = 4, 'bbox around Surakarta: 3 near features + the line, not Jogja/Semarang');
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, 110.7, -7.7, 110.95, -7.4, array[qtest.get('l2Pts')::uuid]) -> 'features') = 1, 'layer filter');
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90) -> 'features') = 6, 'world bbox returns everything');
select qtest.check((public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90) ->> 'truncated') = 'false', 'not truncated');
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90, null, 2) -> 'features') = 2
                   and (public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90, null, 2) ->> 'truncated') = 'true', 'limit truncates and says so');
select qtest.check((select (f -> 'geometry' -> 'coordinates' ->> 0)::numeric = 110.8243 and (f -> 'geometry' -> 'coordinates' ->> 1)::numeric = -7.5561
                    from jsonb_array_elements(public.features_in_bbox(qtest.get('p2')::uuid, 110.8, -7.6, 110.85, -7.5, array[qtest.get('l2Pts')::uuid]) -> 'features') f), 'GeoJSON coordinates match the stored point');
select qtest.check((select (f -> 'properties' ->> 'title') = 'Surakarta' and (f -> 'properties' ->> 'geometry_type') = 'Point'
                    from jsonb_array_elements(public.features_in_bbox(qtest.get('p2')::uuid, 110.8, -7.6, 110.85, -7.5, array[qtest.get('l2Pts')::uuid]) -> 'features') f), 'properties carried');
select qtest.as_user('V');
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90) -> 'features') = 6, 'viewer can read the map');
select qtest.as_user('X');
select qtest.check(jsonb_array_length(public.features_in_bbox(qtest.get('p2')::uuid, -180, -90, 180, 90) -> 'features') = 0, 'stranger gets an empty collection');

-- geodesic metrics on known shapes
select qtest.as_user('S');
select qtest.put('mLine', qtest.ins($$insert into public.features (layer_id, geometry, title) values (qtest.get('l2Other')::uuid, '{"type":"LineString","coordinates":[[110.0,0.0],[110.0,1.0]]}', 'meridian degree') returning id::text$$));
select qtest.put('mPoly', qtest.ins($$insert into public.features (layer_id, geometry, title) values (qtest.get('l2Other')::uuid, '{"type":"Polygon","coordinates":[[[110.0,0.0],[110.01,0.0],[110.01,0.01],[110.0,0.01],[110.0,0.0]]]}', 'hundredth degree square') returning id::text$$));
select qtest.as_user('V');
select qtest.check((public.get_feature(qtest.get('mLine')::uuid) ->> 'length_m')::numeric between 110500 and 110650, '1 degree of latitude at the equator is about 110.57 km');
select qtest.check((public.get_feature(qtest.get('mPoly')::uuid) ->> 'area_m2')::numeric between 1220000 and 1240000, '0.01 degree square at the equator is about 1.23 km2');
select qtest.check((public.get_feature(qtest.get('mPoly')::uuid) ->> 'perimeter_m')::numeric between 4400 and 4480, 'perimeter about 4.44 km');
select qtest.check((public.get_feature(qtest.get('mLine')::uuid) -> 'area_m2') = 'null'::jsonb and (public.get_feature(qtest.get('mPoly')::uuid) -> 'length_m') = 'null'::jsonb, 'only relevant metrics are filled');
select qtest.check((public.get_feature(qtest.get('mLine')::uuid) ->> 'created_by_name') = 'Siti Owner' and (public.get_feature(qtest.get('mLine')::uuid) ->> 'layer_name') = 'Other', 'creator and layer names joined');
select qtest.as_user('X');
select qtest.check(public.get_feature(qtest.get('mLine')::uuid) is null, 'stranger cannot read a feature by id');

-- extent
select qtest.as_user('V');
select qtest.check(public.features_extent(qtest.get('p2')::uuid) = '[110.0, -7.7956, 110.88, 1.0]'::jsonb, 'project extent spans every layer (west/south/east/north)');
select qtest.check(public.features_extent(qtest.get('p2')::uuid, qtest.get('l2Pts')::uuid) = '[110.3695, -7.7956, 110.8243, -6.9667]'::jsonb, 'layer extent is the exact bounding box');
select qtest.check(public.features_extent(qtest.get('p2')::uuid, qtest.get('l2Empty')::uuid) is null, 'empty layer has no extent');
select qtest.as_user('X');
select qtest.check(public.features_extent(qtest.get('p2')::uuid) is null, 'stranger gets no extent');

-- search
select qtest.as_user('V');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, 'riyadi')) = 1, 'search by title, case-insensitive');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, 'ROAD')) = 1, 'search by category');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, 'main street')) = 1, 'search by description');
select qtest.check((select title from public.search_features(qtest.get('p2')::uuid, '%')) = 'Pasar 100% Fresh', '% is literal');
select qtest.check((select title from public.search_features(qtest.get('p2')::uuid, '_')) = 'Spot_A', '_ is literal');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, '   ')) = 0, 'blank query returns nothing');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, 'city', 2)) = 2, 'limit honoured');
select qtest.check((select (centroid -> 'coordinates' ->> 0)::numeric from public.search_features(qtest.get('p2')::uuid, 'Surakarta')) = 110.8243, 'centroid returned');
select qtest.as_user('X');
select qtest.check((select count(*) from public.search_features(qtest.get('p2')::uuid, 'city')) = 0, 'stranger search finds nothing');

-- ===================== 5. activity, project touch, cascades =====================
select qtest.as_user('S');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p2')::uuid and action = 'layer.created') = 3, 'layer creation logged');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p2')::uuid and action = 'feature.created') = 8, 'feature creation logged');
select qtest.put('lDoom', qtest.ins($$insert into public.layers (project_id, name) values (qtest.get('p2')::uuid, 'Doomed') returning id::text$$));
insert into public.features (layer_id, geometry) select qtest.get('lDoom')::uuid, '{"type":"Point","coordinates":[1,1]}' from generate_series(1, 5);
select qtest.check(qtest.affected($$delete from public.layers where id = qtest.get('lDoom')::uuid$$) = 1, 'owner deletes a layer with features');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p2')::uuid and action = 'layer.deleted') = 1
               and (select count(*) from public.activity_logs where project_id = qtest.get('p2')::uuid and action = 'feature.deleted') = 0, 'layer deletion logs once, not per feature');
select qtest.check(qtest.affected($$delete from public.features where id = qtest.get('mLine')::uuid$$) = 1, 'owner deletes a feature');
select qtest.check((select count(*) from public.activity_logs where project_id = qtest.get('p2')::uuid and action = 'feature.deleted') = 1, 'single feature deletion logged');
select qtest.as_owner();
update public.projects set updated_at = timestamptz '2000-01-01' where id = qtest.get('p2')::uuid;
select qtest.as_user('S');
insert into public.features (layer_id, geometry) values (qtest.get('l2Other')::uuid, '{"type":"Point","coordinates":[2,2]}');
select qtest.check((select updated_at > timestamptz '2000-01-01' from public.projects where id = qtest.get('p2')::uuid), 'editing data bumps project updated_at');

-- cascade: deleting a project with layers and features must not fail or leave rows behind
select qtest.check(qtest.affected($$delete from public.projects where id = qtest.get('p2')::uuid$$) = 1, 'project with data deletes cleanly');
select qtest.as_owner();
select qtest.check(qtest.n(format('select 1 from public.layers where project_id = %L', qtest.get('p2'))) = 0
               and qtest.n(format('select 1 from public.features where project_id = %L', qtest.get('p2'))) = 0
               and qtest.n(format('select 1 from public.activity_logs where project_id = %L', qtest.get('p2'))) = 0, 'cascade leaves nothing behind');

-- ===================== 6. anonymous access (grant layer) =====================
select qtest.as_anon();
select qtest.expect_denied($$select 1 from public.layers$$);
select qtest.expect_denied($$select 1 from public.features$$);
select qtest.expect_denied($$insert into public.features (layer_id, geometry) values (gen_random_uuid(), '{"type":"Point","coordinates":[1,1]}')$$);
select qtest.expect_denied($$select public.features_in_bbox(gen_random_uuid(), 0, 0, 1, 1)$$);
-- The map RPCs are SECURITY INVOKER (table privileges would also stop anon), so check the function grants themselves.
select qtest.check(not has_function_privilege('anon', 'public.features_in_bbox(uuid,double precision,double precision,double precision,double precision,uuid[],integer)', 'execute')
               and not has_function_privilege('anon', 'public.get_feature(uuid)', 'execute')
               and not has_function_privilege('anon', 'public.features_extent(uuid,uuid)', 'execute')
               and not has_function_privilege('anon', 'public.search_features(uuid,text,integer)', 'execute')
               and has_function_privilege('authenticated', 'public.get_feature(uuid)', 'execute'), 'only authenticated may execute the map RPCs');
select qtest.expect_denied($$select public.get_feature(gen_random_uuid())$$);
select qtest.expect_denied($$select public.features_extent(gen_random_uuid())$$);
select qtest.expect_denied($$select * from public.search_features(gen_random_uuid(), 'x')$$);

rollback;
\echo 'features.test.sql: all assertions passed'
