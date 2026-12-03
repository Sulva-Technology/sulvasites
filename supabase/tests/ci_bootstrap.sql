do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end;
$$;

create schema auth;
create schema storage;
grant usage on schema auth, storage to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, aud text, role text, raw_app_meta_data jsonb);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), auth.jwt()->>'sub')::uuid
$$;

create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text references storage.buckets(id), name text, primary key (bucket_id, name));
alter table storage.objects enable row level security;
grant select on storage.objects to anon;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
alter default privileges in schema public grant all on tables to service_role;

\ir ../schema.sql
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'CHANGE-ME@example.com');
insert into public.admin_users (user_id) values ('00000000-0000-4000-8000-000000000001');
