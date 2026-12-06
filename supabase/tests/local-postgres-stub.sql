-- ONLY for testing migrations on a vanilla Postgres + PostGIS (no Supabase).
-- Supabase already provides every object below; do not run this there.
create schema if not exists extensions;
create schema if not exists auth;

do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
-- Connection role used by PostgREST in the integration harness.
do $$ begin create role authenticator login noinherit password 'authenticator_pw'; exception when duplicate_object then null; end $$;
grant anon, authenticated to authenticator;

create table if not exists auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text,
  email_confirmed_at timestamptz default now(),
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

-- Same contract as Supabase: subject of the request JWT (PostgREST sets request.jwt.claims).
create or replace function auth.uid()
returns uuid language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                   (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;

grant usage on schema public, auth, extensions to anon, authenticated, service_role;

-- Supabase grants broad default privileges on new public objects; mimic that so the
-- migrations' explicit REVOKEs are actually exercised.
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Minimal Supabase Storage schema (the real one is provided by Supabase). Only what the policies and tests touch.
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]
);
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text,
  owner uuid, owner_id text, created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare parts text[];
begin
  select string_to_array(name, '/') into parts;
  return parts[1:array_length(parts, 1) - 1];
end $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;   -- Supabase relies on RLS as the gate
