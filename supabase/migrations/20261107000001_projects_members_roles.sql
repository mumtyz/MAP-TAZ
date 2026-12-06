-- QTAG / QLINE · Phase 2
-- Projects, membership roles, invitations, activity log, RLS and dashboard RPCs.
--
-- Design:
--  * Reads go through RLS. Project settings/archive/delete are direct writes guarded by RLS + column grants.
--  * Membership, invitations and project creation are written ONLY through SECURITY DEFINER functions that
--    enforce the role rules, so invariants (exactly one owner, no peer escalation) cannot be bypassed.
--  * Helper functions live in schema "private", which PostgREST does not expose.

-- ---------------------------------------------------------------------------
-- Types and schema
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Enum order defines privilege order: viewer < contributor < editor < admin < owner.
create type public.project_role as enum ('viewer', 'contributor', 'editor', 'admin', 'owner');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.projects (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(btrim(name)) between 1 and 120),
  description      text check (description is null or char_length(description) <= 2000),
  -- RESTRICT: an account that still owns projects cannot be deleted; transfer or delete them first.
  owner_id         uuid not null references auth.users (id) on delete restrict,
  default_crs      text not null default 'EPSG:4326' check (default_crs ~ '^EPSG:[0-9]{4,6}$'),
  default_basemap  text check (default_basemap is null
                               or default_basemap in ('streets', 'satellite', 'terrain', 'light', 'dark')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  archived_at      timestamptz
);
create index projects_owner_idx on public.projects (owner_id);

create table public.project_members (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.project_role not null,
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (project_id, user_id)
);
create unique index project_members_one_owner on public.project_members (project_id) where role = 'owner';
create index project_members_user_idx on public.project_members (user_id, project_id);

create table public.project_invitations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  email       text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  role        public.project_role not null check (role <> 'owner'),
  -- Only a SHA-256 hash of the secret token is stored; the raw token is shown once to the inviter.
  token_hash  text not null unique,
  invited_by  uuid references auth.users (id) on delete set null,
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index project_invitations_pending_email
  on public.project_invitations (project_id, email) where accepted_at is null;

create table public.activity_logs (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete set null,
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  metadata     jsonb not null default '{}'::jsonb,   -- never store emails here: every member can read the log
  created_at   timestamptz not null default now()
);
create index activity_logs_project_idx on public.activity_logs (project_id, created_at desc);

create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------
create function private.project_role(p_project_id uuid)
returns public.project_role
language sql stable security definer set search_path = ''
as $$
  select m.role from public.project_members m
  where m.project_id = p_project_id and m.user_id = (select auth.uid())
$$;

create function private.has_project_role(p_project_id uuid, p_min public.project_role)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select m.role >= p_min from public.project_members m
      where m.project_id = p_project_id and m.user_id = (select auth.uid())),
    false)
$$;

create function private.log_activity(
  p_project_id uuid, p_action text, p_entity_type text,
  p_entity_id uuid default null, p_metadata jsonb default '{}'::jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.activity_logs (project_id, user_id, action, entity_type, entity_id, metadata)
  values (p_project_id, (select auth.uid()), p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb))
$$;

revoke all on function private.project_role(uuid) from public;
revoke all on function private.has_project_role(uuid, public.project_role) from public;
revoke all on function private.log_activity(uuid, text, text, uuid, jsonb) from public;
grant execute on function private.project_role(uuid) to authenticated;
grant execute on function private.has_project_role(uuid, public.project_role) to authenticated;
-- log_activity is only called from other SECURITY DEFINER functions/triggers (owner privileges).

-- ---------------------------------------------------------------------------
-- Ownership invariant: every project has exactly one owner member, equal to projects.owner_id.
-- Deferred so multi-statement operations (create, transfer) can pass through intermediate states.
-- ---------------------------------------------------------------------------
create function private.check_project_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_owner_rows int;
  v_match boolean;
begin
  if tg_table_name = 'projects' then
    v_project := new.id;
  elsif tg_op = 'DELETE' then
    v_project := old.project_id;
  else
    v_project := new.project_id;
  end if;

  if not exists (select 1 from public.projects where id = v_project) then
    return null;  -- project was deleted (cascade)
  end if;

  select count(*), coalesce(bool_and(m.user_id = p.owner_id), false)
    into v_owner_rows, v_match
  from public.project_members m
  join public.projects p on p.id = m.project_id
  where m.project_id = v_project and m.role = 'owner';

  if v_owner_rows <> 1 or not v_match then
    raise exception 'owner_invariant' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function private.check_project_owner() from public;

create constraint trigger projects_owner_check
  after insert or update of owner_id on public.projects
  deferrable initially deferred
  for each row execute function private.check_project_owner();

create constraint trigger members_owner_check
  after insert or update or delete on public.project_members
  deferrable initially deferred
  for each row execute function private.check_project_owner();

-- Log settings changes made through direct UPDATEs.
create function private.log_project_update()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_changed text[] := '{}';
begin
  if new.archived_at is distinct from old.archived_at then
    perform private.log_activity(new.id,
      case when new.archived_at is null then 'project.unarchived' else 'project.archived' end,
      'project', new.id);
  end if;
  if new.name is distinct from old.name then v_changed := array_append(v_changed, 'name'); end if;
  if new.description is distinct from old.description then v_changed := array_append(v_changed, 'description'); end if;
  if new.default_crs is distinct from old.default_crs then v_changed := array_append(v_changed, 'default_crs'); end if;
  if new.default_basemap is distinct from old.default_basemap then v_changed := array_append(v_changed, 'default_basemap'); end if;
  if cardinality(v_changed) > 0 then
    perform private.log_activity(new.id, 'project.updated', 'project', new.id,
      jsonb_build_object('fields', to_jsonb(v_changed)));
  end if;
  return null;
end;
$$;
revoke all on function private.log_project_update() from public;

create trigger projects_log_update
  after update on public.projects
  for each row execute function private.log_project_update();

-- ---------------------------------------------------------------------------
-- Row Level Security and privileges
-- ---------------------------------------------------------------------------
alter table public.projects            enable row level security;
alter table public.project_members     enable row level security;
alter table public.project_invitations enable row level security;
alter table public.activity_logs       enable row level security;

revoke all on table public.projects, public.project_members,
                    public.project_invitations, public.activity_logs from anon, authenticated;

-- projects: members read; admin+ edit settings/archive; only the owner deletes. No client INSERT
-- (use create_project) and owner_id can never be changed by the client (use transfer_ownership).
grant select on public.projects to authenticated;
grant update (name, description, default_crs, default_basemap, archived_at) on public.projects to authenticated;
grant delete on public.projects to authenticated;

create policy projects_select on public.projects for select to authenticated
  using ((select private.has_project_role(id, 'viewer')));
create policy projects_update on public.projects for update to authenticated
  using ((select private.has_project_role(id, 'admin')))
  with check ((select private.has_project_role(id, 'admin')));
create policy projects_delete on public.projects for delete to authenticated
  using ((select private.has_project_role(id, 'owner')));

-- members: any member sees the roster; all changes go through functions.
grant select on public.project_members to authenticated;
create policy members_select on public.project_members for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));

-- invitations: admin+ see pending invitations, never the token hash.
grant select (id, project_id, email, role, invited_by, expires_at, accepted_at, created_at)
  on public.project_invitations to authenticated;
create policy invitations_select on public.project_invitations for select to authenticated
  using ((select private.has_project_role(project_id, 'admin')));

-- activity: every member reads; written only by definer functions/triggers (append-only).
grant select on public.activity_logs to authenticated;
create policy activity_select on public.activity_logs for select to authenticated
  using ((select private.has_project_role(project_id, 'viewer')));

-- People who share a project can read each other's profile (names for the roster).
create policy "Project members can read co-members' profiles" on public.profiles
  for select to authenticated
  using (exists (
    select 1
    from public.project_members mine
    join public.project_members theirs on theirs.project_id = mine.project_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = profiles.id
  ));

-- ---------------------------------------------------------------------------
-- RPC: projects
-- Errors use stable machine-readable messages; the app maps them to friendly text.
-- 42501 = not allowed, P0001 = rule violation.
-- ---------------------------------------------------------------------------
create function public.create_project(p_name text, p_description text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 120 then raise exception 'invalid_name' using errcode = 'P0001'; end if;
  if v_desc is not null and char_length(v_desc) > 2000 then raise exception 'invalid_description' using errcode = 'P0001'; end if;

  insert into public.projects (name, description, owner_id) values (v_name, v_desc, v_uid) returning id into v_id;
  insert into public.project_members (project_id, user_id, role, invited_by) values (v_id, v_uid, 'owner', v_uid);
  perform private.log_activity(v_id, 'project.created', 'project', v_id, jsonb_build_object('name', v_name));
  return v_id;
end;
$$;

create function public.transfer_ownership(p_project_id uuid, p_new_owner_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform 1 from public.projects where id = p_project_id for update;  -- serialise ownership changes
  if private.project_role(p_project_id) is distinct from 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_new_owner_id = v_actor then raise exception 'already_owner' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.project_members where project_id = p_project_id and user_id = p_new_owner_id) then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;

  update public.project_members set role = 'admin' where project_id = p_project_id and user_id = v_actor;
  update public.project_members set role = 'owner' where project_id = p_project_id and user_id = p_new_owner_id;
  update public.projects set owner_id = p_new_owner_id where id = p_project_id;
  perform private.log_activity(p_project_id, 'project.ownership_transferred', 'project', p_project_id,
    jsonb_build_object('from', v_actor, 'to', p_new_owner_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: members
-- Rules: admin+ manage members. Owners may assign viewer..admin. Admins may assign viewer..editor and
-- cannot touch other admins or the owner. Nobody changes their own role. The owner role moves only
-- through transfer_ownership.
-- ---------------------------------------------------------------------------
create function public.change_member_role(p_project_id uuid, p_user_id uuid, p_role public.project_role)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role public.project_role;
  v_target_role public.project_role;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_actor_role := private.project_role(p_project_id);
  if v_actor_role is null or v_actor_role < 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;

  select role into v_target_role from public.project_members where project_id = p_project_id and user_id = p_user_id;
  if v_target_role is null then raise exception 'member_not_found' using errcode = 'P0001'; end if;
  if p_user_id = v_actor then raise exception 'cannot_change_own_role' using errcode = 'P0001'; end if;
  if p_role = 'owner' then raise exception 'use_transfer' using errcode = 'P0001'; end if;
  if v_target_role = 'owner' then raise exception 'owner_protected' using errcode = 'P0001'; end if;
  if v_actor_role = 'admin' and (v_target_role >= 'admin' or p_role >= 'admin') then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;
  if v_target_role = p_role then return; end if;

  update public.project_members set role = p_role where project_id = p_project_id and user_id = p_user_id;
  perform private.log_activity(p_project_id, 'member.role_changed', 'member', p_user_id,
    jsonb_build_object('from', v_target_role, 'to', p_role));
end;
$$;

create function public.remove_member(p_project_id uuid, p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role public.project_role;
  v_target_role public.project_role;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_actor_role := private.project_role(p_project_id);
  if v_actor_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  select role into v_target_role from public.project_members where project_id = p_project_id and user_id = p_user_id;
  if v_target_role is null then raise exception 'member_not_found' using errcode = 'P0001'; end if;

  if p_user_id = v_actor then                       -- leaving the project
    if v_target_role = 'owner' then raise exception 'owner_must_transfer' using errcode = 'P0001'; end if;
    delete from public.project_members where project_id = p_project_id and user_id = p_user_id;
    perform private.log_activity(p_project_id, 'member.left', 'member', p_user_id);
    return;
  end if;

  if v_actor_role < 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_target_role = 'owner' then raise exception 'owner_protected' using errcode = 'P0001'; end if;
  if v_actor_role = 'admin' and v_target_role >= 'admin' then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;

  delete from public.project_members where project_id = p_project_id and user_id = p_user_id;
  perform private.log_activity(p_project_id, 'member.removed', 'member', p_user_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: invitations
-- ---------------------------------------------------------------------------
create function public.create_invitation(p_project_id uuid, p_email text, p_role public.project_role)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role public.project_role;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_actor_role := private.project_role(p_project_id);
  if v_actor_role is null or v_actor_role < 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role = 'owner' or (v_actor_role = 'admin' and p_role >= 'admin') then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.project_members m join auth.users u on u.id = m.user_id
    where m.project_id = p_project_id and lower(u.email) = v_email
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.project_invitations (project_id, email, role, token_hash, invited_by, expires_at)
  values (p_project_id, v_email, p_role, encode(sha256(convert_to(v_token, 'utf8')), 'hex'), v_actor, now() + interval '7 days')
  on conflict (project_id, email) where accepted_at is null
  do update set role = excluded.role, token_hash = excluded.token_hash, invited_by = excluded.invited_by,
                expires_at = excluded.expires_at, created_at = now();

  perform private.log_activity(p_project_id, 'invitation.created', 'invitation', null, jsonb_build_object('role', p_role));
  return v_token;
end;
$$;

create function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_inv public.project_invitations;
  v_actor_role public.project_role;
begin
  if v_actor is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_inv from public.project_invitations where id = p_invitation_id for update;
  if not found then raise exception 'invitation_not_found' using errcode = 'P0001'; end if;

  v_actor_role := private.project_role(v_inv.project_id);
  if v_actor_role is null or v_actor_role < 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_inv.accepted_at is not null then raise exception 'invitation_used' using errcode = 'P0001'; end if;
  if v_actor_role = 'admin' and v_inv.role >= 'admin' then raise exception 'role_not_allowed' using errcode = '42501'; end if;

  delete from public.project_invitations where id = p_invitation_id;
  perform private.log_activity(v_inv.project_id, 'invitation.revoked', 'invitation', null, jsonb_build_object('role', v_inv.role));
end;
$$;

create function public.get_invitation_preview(p_token text)
returns table (project_name text, invited_role public.project_role, status text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.project_invitations;
  v_name text;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_inv from public.project_invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex');
  if not found then
    return query select null::text, null::public.project_role, 'invalid'::text;
    return;
  end if;
  select p.name into v_name from public.projects p where p.id = v_inv.project_id;
  return query select v_name, v_inv.role,
    case when v_inv.accepted_at is not null then 'used'
         when v_inv.expires_at <= now() then 'expired'
         else 'valid' end;
end;
$$;

create function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_confirmed timestamptz;
  v_inv public.project_invitations;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;

  select u.email, u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;

  select * into v_inv from public.project_invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'utf8')), 'hex') for update;
  if not found then raise exception 'invitation_invalid' using errcode = 'P0001'; end if;
  if v_inv.accepted_at is not null then raise exception 'invitation_used' using errcode = 'P0001'; end if;
  if v_inv.expires_at <= now() then raise exception 'invitation_expired' using errcode = 'P0001'; end if;
  -- An unverified address must never be able to claim an invitation sent to that address.
  if v_confirmed is null then raise exception 'email_unconfirmed' using errcode = '42501'; end if;
  if lower(v_email) <> v_inv.email then raise exception 'email_mismatch' using errcode = '42501'; end if;
  if exists (select 1 from public.project_members where project_id = v_inv.project_id and user_id = v_uid) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  insert into public.project_members (project_id, user_id, role, invited_by)
  values (v_inv.project_id, v_uid, v_inv.role, v_inv.invited_by);
  update public.project_invitations set accepted_at = now() where id = v_inv.id;
  perform private.log_activity(v_inv.project_id, 'member.joined', 'member', v_uid, jsonb_build_object('role', v_inv.role));
  return v_inv.project_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: dashboard reads (SECURITY INVOKER: RLS decides what the caller can see)
-- ---------------------------------------------------------------------------
create function public.list_projects(
  p_scope text default 'all', p_search text default null, p_sort text default 'updated',
  p_limit int default 12, p_offset int default 0)
returns table (
  id uuid, name text, description text, owner_id uuid, owner_name text, my_role public.project_role,
  member_count bigint, created_at timestamptz, updated_at timestamptz, archived_at timestamptz, total_count bigint)
language sql stable security invoker set search_path = ''
as $$
  with params as (
    select case when btrim(coalesce(p_search, '')) = '' then null
           else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end as pat
  ),
  base as (
    select p.id, p.name, p.description, p.owner_id, p.created_at, p.updated_at, p.archived_at, m.role as my_role
    from public.projects p
    join public.project_members m on m.project_id = p.id and m.user_id = (select auth.uid())
    cross join params
    where (case p_scope
             when 'owned'    then m.role = 'owner' and p.archived_at is null
             when 'shared'   then m.role <> 'owner' and p.archived_at is null
             when 'archived' then p.archived_at is not null
             else p.archived_at is null end)
      and (params.pat is null
           or p.name ilike params.pat escape '\'
           or coalesce(p.description, '') ilike params.pat escape '\')
  )
  select b.id, b.name, b.description, b.owner_id, po.full_name, b.my_role,
         (select count(*) from public.project_members mm where mm.project_id = b.id),
         b.created_at, b.updated_at, b.archived_at,
         count(*) over ()
  from base b
  left join public.profiles po on po.id = b.owner_id
  order by (case when p_sort = 'name' then lower(b.name) end) asc nulls last,
           (case when p_sort = 'created' then b.created_at end) desc nulls last,
           (case when p_sort not in ('name', 'created') then b.updated_at end) desc nulls last,
           b.id
  limit least(greatest(coalesce(p_limit, 12), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

create function public.project_counts()
returns table (owned bigint, shared bigint, archived bigint)
language sql stable security invoker set search_path = ''
as $$
  select count(*) filter (where m.role = 'owner' and p.archived_at is null),
         count(*) filter (where m.role <> 'owner' and p.archived_at is null),
         count(*) filter (where p.archived_at is not null)
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = (select auth.uid())
$$;

create function public.list_recent_activity(p_project_id uuid default null, p_limit int default 10)
returns table (
  id uuid, project_id uuid, project_name text, user_id uuid, user_name text,
  action text, entity_type text, entity_id uuid, metadata jsonb, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select a.id, a.project_id, p.name, a.user_id, pr.full_name, a.action, a.entity_type, a.entity_id, a.metadata, a.created_at
  from public.activity_logs a
  join public.projects p on p.id = a.project_id
  left join public.profiles pr on pr.id = a.user_id
  where p_project_id is null or a.project_id = p_project_id
  order by a.created_at desc, a.id
  limit least(greatest(coalesce(p_limit, 10), 1), 50)
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: authenticated only (Supabase grants EXECUTE to PUBLIC/anon by default).
-- ---------------------------------------------------------------------------
revoke all on function public.create_project(text, text)                          from public, anon;
revoke all on function public.transfer_ownership(uuid, uuid)                      from public, anon;
revoke all on function public.change_member_role(uuid, uuid, public.project_role) from public, anon;
revoke all on function public.remove_member(uuid, uuid)                           from public, anon;
revoke all on function public.create_invitation(uuid, text, public.project_role)  from public, anon;
revoke all on function public.revoke_invitation(uuid)                             from public, anon;
revoke all on function public.get_invitation_preview(text)                        from public, anon;
revoke all on function public.accept_invitation(text)                             from public, anon;
revoke all on function public.list_projects(text, text, text, int, int)           from public, anon;
revoke all on function public.project_counts()                                    from public, anon;
revoke all on function public.list_recent_activity(uuid, int)                     from public, anon;

grant execute on function public.create_project(text, text)                          to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid)                      to authenticated;
grant execute on function public.change_member_role(uuid, uuid, public.project_role) to authenticated;
grant execute on function public.remove_member(uuid, uuid)                           to authenticated;
grant execute on function public.create_invitation(uuid, text, public.project_role)  to authenticated;
grant execute on function public.revoke_invitation(uuid)                             to authenticated;
grant execute on function public.get_invitation_preview(text)                        to authenticated;
grant execute on function public.accept_invitation(text)                             to authenticated;
grant execute on function public.list_projects(text, text, text, int, int)           to authenticated;
grant execute on function public.project_counts()                                    to authenticated;
grant execute on function public.list_recent_activity(uuid, int)                     to authenticated;

-- Trigger functions are never callable through the API.
revoke all on function private.log_project_update() from public, anon, authenticated;
