-- 021_whatsapp.sql — run once in Supabase SQL Editor (after 001-020).
-- WhatsApp bot Phase 1: phone linking, enquiry/booking alerts, Mark done, message log.
-- Spec: docs/superpowers/specs/2026-10-13-whatsapp-phase1-design.md
-- Idempotent: create if not exists, drop policy if exists, create or replace function.
--
-- Access model
--   All writes go through server routes with the service role.
--   wa_contacts            : a user may read their own row.
--   site_whatsapp_settings : site members may read their site's row.
--   Everything else        : service_role only (holds phone numbers and message snippets).

-- One phone per user, one user per phone.
create table if not exists public.wa_contacts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_e164 text not null unique check (phone_e164 ~ '^[1-9][0-9]{7,14}$'),
  opted_out boolean not null default false,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wa_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_at timestamptz not null default now()
);
create index if not exists wa_link_codes_user_idx on public.wa_link_codes (user_id, created_at desc);

-- Per-phone conversation state (current site, step, pending edit) and the 24h service window.
create table if not exists public.wa_conversations (
  phone_e164 text primary key check (phone_e164 ~ '^[1-9][0-9]{7,14}$'),
  site_id uuid null references public.sites(id) on delete set null,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and pg_column_size(state) <= 16384),
  failed_link_attempts smallint not null default 0,
  failed_link_window_start timestamptz null,
  last_inbound_at timestamptz null,
  updated_at timestamptz not null default now()
);

-- Button actions. The button payload carries only this id; the sender phone must match.
create table if not exists public.wa_pending_actions (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  kind text not null check (kind in ('inbox_done')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 16384),
  status text not null default 'pending' check (status in ('pending','done','expired','cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz null
);
create index if not exists wa_pending_actions_phone_idx on public.wa_pending_actions (phone_e164, created_at desc);

-- Every message in and out: debugging, abuse review, delivery rate, cost and cap counting.
create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in','out')),
  phone_e164 text not null,
  user_id uuid null references auth.users(id) on delete set null,
  site_id uuid null references public.sites(id) on delete set null,
  kind text not null check (char_length(kind) <= 40),
  template text null check (template is null or char_length(template) <= 80),
  wamid text null check (wamid is null or char_length(wamid) <= 200),
  status text null check (status is null or status in ('queued','sent','delivered','read','failed','mock','received')),
  error_code text null check (error_code is null or char_length(error_code) <= 40),
  error text null check (error is null or char_length(error) <= 300),
  body text null check (body is null or char_length(body) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists wa_messages_inbound_wamid_key on public.wa_messages (wamid) where direction = 'in';
create index if not exists wa_messages_outbound_wamid_idx on public.wa_messages (wamid) where direction = 'out';
create index if not exists wa_messages_site_kind_idx on public.wa_messages (site_id, kind, created_at desc);
create index if not exists wa_messages_created_idx on public.wa_messages (created_at);

create table if not exists public.site_whatsapp_settings (
  site_id uuid primary key references public.sites(id) on delete cascade,
  staff_alerts boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.wa_contacts enable row level security;
alter table public.wa_link_codes enable row level security;
alter table public.wa_conversations enable row level security;
alter table public.wa_pending_actions enable row level security;
alter table public.wa_messages enable row level security;
alter table public.site_whatsapp_settings enable row level security;

-- Supabase default privileges grant ALL to anon/authenticated: start from nothing.
revoke all on table public.wa_contacts, public.wa_link_codes, public.wa_conversations,
  public.wa_pending_actions, public.wa_messages, public.site_whatsapp_settings from anon, authenticated;
grant all on table public.wa_contacts, public.wa_link_codes, public.wa_conversations,
  public.wa_pending_actions, public.wa_messages, public.site_whatsapp_settings to service_role;
grant select on public.wa_contacts to authenticated;
grant select on public.site_whatsapp_settings to authenticated;

drop policy if exists wa_contacts_self_read on public.wa_contacts;
create policy wa_contacts_self_read on public.wa_contacts for select to authenticated
  using (user_id = auth.uid());
drop policy if exists site_whatsapp_settings_member_read on public.site_whatsapp_settings;
create policy site_whatsapp_settings_member_read on public.site_whatsapp_settings for select to authenticated
  using (public.is_site_member(site_id));

-- Binds a phone to a user in one transaction: drops any other user's claim on the phone and
-- replaces the user's previous number. Service role only.
create or replace function public.wa_link_phone(p_user uuid, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.wa_contacts where phone_e164 = p_phone and user_id <> p_user;
  insert into public.wa_contacts (user_id, phone_e164, opted_out, linked_at, updated_at)
  values (p_user, p_phone, false, now(), now())
  on conflict (user_id) do update
    set phone_e164 = excluded.phone_e164, opted_out = false, linked_at = now(), updated_at = now();
end $$;
revoke execute on function public.wa_link_phone(uuid, text) from public, anon, authenticated;
grant execute on function public.wa_link_phone(uuid, text) to service_role;
