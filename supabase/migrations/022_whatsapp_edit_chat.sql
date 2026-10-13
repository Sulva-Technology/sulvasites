-- 022_whatsapp_edit_chat.sql — run once in Supabase SQL Editor (after 021).
-- WhatsApp bot Phase 2 (edit by chat) and Phase 3 (onboarding by chat, human handoff).
-- Idempotent.

-- Pending actions: Approve / Skip / Undo for proposed edits, plus the in-flight states that make a
-- double tap safe (only the request that moves pending -> applying applies the change).
alter table public.wa_pending_actions drop constraint if exists wa_pending_actions_kind_check;
alter table public.wa_pending_actions add constraint wa_pending_actions_kind_check
  check (kind in ('inbox_done','edit','publish_site'));
alter table public.wa_pending_actions drop constraint if exists wa_pending_actions_status_check;
alter table public.wa_pending_actions add constraint wa_pending_actions_status_check
  check (status in ('pending','applying','done','undoing','undone','expired','cancelled'));
-- Edit payloads carry the full proposed section/page, so allow more room than alerts need.
alter table public.wa_pending_actions drop constraint if exists wa_pending_actions_payload_check;
alter table public.wa_pending_actions add constraint wa_pending_actions_payload_check
  check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 262144);
create index if not exists wa_pending_actions_phone_done_idx on public.wa_pending_actions (phone_e164, resolved_at desc)
  where kind = 'edit' and status = 'done';

-- Conversation state keeps a short chat history and the onboarding answers.
alter table public.wa_conversations drop constraint if exists wa_conversations_state_check;
alter table public.wa_conversations add constraint wa_conversations_state_check
  check (jsonb_typeof(state) = 'object' and pg_column_size(state) <= 65536);

-- Atomic status change for a pending action (compare-and-set). Returns true when this call won.
create or replace function public.wa_transition_action(p_id uuid, p_from text, p_to text, p_payload jsonb default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.wa_pending_actions
     set status = p_to,
         payload = coalesce(p_payload, payload),
         resolved_at = case when p_to in ('pending','applying','undoing') then resolved_at else now() end
   where id = p_id and status = p_from;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function public.wa_transition_action(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.wa_transition_action(uuid, text, text, jsonb) to service_role;

-- Phase 3: conversations a human should pick up (owner typed "agent", or the bot got stuck).
create table if not exists public.wa_handoffs (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null check (phone_e164 ~ '^[1-9][0-9]{7,14}$'),
  user_id uuid null references auth.users(id) on delete set null,
  site_id uuid null references public.sites(id) on delete set null,
  reason text not null check (reason in ('requested','confused','onboarding','payment')),
  note text null check (note is null or char_length(note) <= 1000),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz null,
  closed_by uuid null references auth.users(id) on delete set null
);
create index if not exists wa_handoffs_open_idx on public.wa_handoffs (created_at desc) where status = 'open';
alter table public.wa_handoffs enable row level security;
revoke all on table public.wa_handoffs from anon, authenticated;
grant all on table public.wa_handoffs to service_role;

-- Phase 3: which sites were created over WhatsApp (scorecard: bot-onboarded vs dashboard-onboarded).
alter table public.sites add column if not exists created_via text null
  check (created_via is null or created_via in ('dashboard','whatsapp','admin'));
