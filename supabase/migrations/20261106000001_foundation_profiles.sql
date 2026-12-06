-- QTAG / QLINE · Phase 1 foundation
-- PostGIS + user profiles. Run with `supabase db push`, or paste into the SQL editor.

create extension if not exists postgis with schema extensions;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user (display data only; never credentials)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (full_name is null or char_length(btrim(full_name)) between 1 and 100),
  email       text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.profiles is
  'Public profile data for each authenticated user. Created by trigger on signup.';

alter table public.profiles enable row level security;

-- Privileges: start from nothing, grant only what the app needs.
-- Rows are created by the signup trigger and removed by cascade from auth.users,
-- so clients get no INSERT/DELETE. They may edit full_name only (not id/email).
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Phase 2 adds a policy so project members can read each other's names.

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Create a profile for every new auth user.
-- SECURITY DEFINER because auth triggers run as the auth system, not the user.
-- Must never raise: an error here would block sign-up, so values are normalised.
-- ---------------------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, avatar_url)
  values (
    new.id,
    left(nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name',
                               new.raw_user_meta_data ->> 'name', '')), ''), 100),
    new.email,
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Not callable through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the mirrored email current when a user changes it.
create function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

revoke execute on function public.handle_user_email_change() from public, anon, authenticated;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- Backfill users who signed up before this migration.
insert into public.profiles (id, full_name, email, avatar_url)
select
  u.id,
  left(nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name',
                             u.raw_user_meta_data ->> 'name', '')), ''), 100),
  u.email,
  u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (id) do nothing;
