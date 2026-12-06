-- Shared helpers for the SQL test files. Included with \ir inside each test's transaction.
-- ===================== test helpers =====================
create schema qtest;
grant usage on schema qtest to public;
create table qtest.ctx (k text primary key, v text);
grant all on qtest.ctx to public;

create function qtest.put(p_k text, p_v text) returns void language sql as
  $$ insert into qtest.ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v $$;
create function qtest.get(p_k text) returns text language sql stable as
  $$ select v from qtest.ctx where k = p_k $$;
create function qtest.u(n text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000000' ||
    case n when 'S' then '01' when 'A' then '02' when 'E' then '03' when 'C' then '04'
           when 'V' then '05' when 'X' then '06' when 'N' then '07' when 'U' then '08' when 'D' then '09' end)::uuid $$;
create function qtest.as_user(n text) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', qtest.u(n)::text, true);
  execute 'set local role authenticated';
end $$;
create function qtest.as_anon() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $$;
create function qtest.as_owner() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
create function qtest.check(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'ASSERT FAILED: %', msg; end if;
end $$;
create function qtest.n(p_sql text) returns bigint language plpgsql as $$
declare v bigint; begin execute format('select count(*) from (%s) q', p_sql) into v; return v; end $$;
create function qtest.affected(p_sql text) returns bigint language plpgsql as $$
declare v bigint; begin execute p_sql; get diagnostics v = row_count; return v; end $$;
create function qtest.expect_error(p_sql text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_msg then return; end if;
    raise exception 'expected error [%] but got [%] (SQLSTATE %) for: %', p_msg, sqlerrm, sqlstate, p_sql;
  end;
  raise exception 'expected error [%] but statement succeeded: %', p_msg, p_sql;
end $$;
create function qtest.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise exception 'expected SQLSTATE % but got % [%] for: %', p_state, sqlstate, sqlerrm, p_sql;
  end;
  raise exception 'expected SQLSTATE % but statement succeeded: %', p_state, p_sql;
end $$;

create function qtest.expect_denied(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    -- Must be Postgres's own privilege error, not an application-level error that also uses 42501.
    if sqlstate = '42501' and sqlerrm like 'permission denied%' then return; end if;
    raise exception 'expected a privilege error but got % [%] for: %', sqlstate, sqlerrm, p_sql;
  end;
  raise exception 'expected a privilege error but statement succeeded: %', p_sql;
end $$;

create function qtest.expect_any_error(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'expected an error but statement succeeded: %', p_sql;
end $$;

create function qtest.ins(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return v;
end $$;

