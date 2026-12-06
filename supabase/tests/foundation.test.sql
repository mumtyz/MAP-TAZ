-- Assertions for 20261106000001_foundation_profiles.sql.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/foundation.test.sql <database>
-- Everything happens inside a transaction that is rolled back.
\set ON_ERROR_STOP on
begin;

-- PostGIS is available.
do $$ begin
  assert extensions.postgis_version() is not null, 'PostGIS missing';
end $$;

-- Fixtures (inserted as the table owner; fires the signup trigger).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com', '{"full_name":"  Siti Aminah  "}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com', '{"name":"Google Name","avatar_url":"https://x.test/a.png"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.com', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.com', jsonb_build_object('full_name', repeat('x', 300)));

do $$ begin
  assert (select full_name from public.profiles where email = 'a@example.com') = 'Siti Aminah', 'trims full_name';
  assert (select full_name from public.profiles where email = 'b@example.com') = 'Google Name', 'falls back to name';
  assert (select avatar_url from public.profiles where email = 'b@example.com') = 'https://x.test/a.png', 'avatar';
  assert (select full_name from public.profiles where email = 'c@example.com') is null, 'blank -> null';
  assert (select char_length(full_name) from public.profiles where email = 'd@example.com') = 100, 'long name truncated, signup not blocked';
  assert (select count(*) from public.profiles) = 4, 'one profile per user';
end $$;

-- Email sync trigger.
update auth.users set email = 'a2@example.com' where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select email from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = 'a2@example.com', 'email sync';
end $$;

-- ===== signed in as user A =====
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

do $$
declare n int;
begin
  assert (select count(*) from public.profiles) = 1, 'RLS: user sees only their own row';

  update public.profiles set full_name = 'Siti A.' where id = '00000000-0000-0000-0000-00000000000a';
  get diagnostics n = row_count;
  assert n = 1, 'user can edit own full_name';

  update public.profiles set full_name = 'Hijack' where id = '00000000-0000-0000-0000-00000000000b';
  get diagnostics n = row_count;
  assert n = 0, 'RLS: cannot edit another user''s row';

  begin
    update public.profiles set email = 'evil@example.com' where id = '00000000-0000-0000-0000-00000000000a';
    assert false, 'email update should be denied';
  exception when insufficient_privilege then null; end;

  begin
    update public.profiles set id = gen_random_uuid() where id = '00000000-0000-0000-0000-00000000000a';
    assert false, 'id update should be denied';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.profiles (id) values (gen_random_uuid());
    assert false, 'client insert should be denied';
  exception when insufficient_privilege then null; end;

  begin
    delete from public.profiles where id = '00000000-0000-0000-0000-00000000000a';
    assert false, 'client delete should be denied';
  exception when insufficient_privilege then null; end;

  begin
    update public.profiles set full_name = repeat('y', 101) where id = '00000000-0000-0000-0000-00000000000a';
    assert false, 'over-long name should violate the check constraint';
  exception when check_violation then null; end;

  begin
    perform public.handle_new_user();
    assert false, 'trigger function must not be callable by clients';
  exception when insufficient_privilege then null; end;
end $$;

-- ===== anonymous =====
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
  begin
    perform count(*) from public.profiles;
    assert false, 'anon must have no access';
  exception when insufficient_privilege then null; end;
end $$;

-- ===== cascade and updated_at (as owner) =====
reset role;
-- now() is frozen inside a transaction, so force an old value and check the trigger resets it.
update public.profiles set updated_at = timestamptz '2000-01-01' where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select updated_at > timestamptz '2000-01-01' from public.profiles where id = '00000000-0000-0000-0000-00000000000a'),
    'set_updated_at trigger overrides updated_at on every update';
end $$;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000d';
do $$ begin
  assert not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000d'), 'profile cascades with user';
end $$;

rollback;
\echo 'foundation.test.sql: all assertions passed'
