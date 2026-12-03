begin;

create table if not exists public.ai_usage_reservations (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 minutes')
);
create index if not exists ai_usage_reservations_site on public.ai_usage_reservations(site_id, expires_at);
alter table public.ai_usage_reservations enable row level security;
revoke all on public.ai_usage_reservations from public, anon, authenticated;
grant select, insert, delete on public.ai_usage_reservations to service_role;

create or replace function public.reserve_assistant_turn(p_site uuid, p_user uuid, p_limit integer, p_chat_limit integer)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now(), 'UTC');
  used integer;
  chats integer;
  pending integer;
  reservation uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('assistant-quota:' || p_site::text, 0));
  delete from public.ai_usage_reservations where site_id = p_site and expires_at <= now();
  select count(*) filter (where feature = 'assistant'), count(*) filter (where feature = 'assistant_chat')
    into used, chats from public.ai_usage where site_id = p_site and created_at >= month_start;
  select count(*) into pending from public.ai_usage_reservations where site_id = p_site and created_at >= month_start;
  if p_limit is not null and used + pending >= p_limit then
    return jsonb_build_object('id', null, 'used', used, 'reason', case when used >= p_limit then 'edits' else 'busy' end);
  end if;
  if p_chat_limit is not null and chats + pending >= p_chat_limit then
    return jsonb_build_object('id', null, 'used', used, 'reason', case when chats >= p_chat_limit then 'chat' else 'busy' end);
  end if;
  insert into public.ai_usage_reservations(site_id, user_id) values (p_site, p_user) returning id into reservation;
  return jsonb_build_object('id', reservation, 'used', used);
end;
$$;

create or replace function public.finish_assistant_turn(p_site uuid, p_reservation uuid, p_feature text)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  claimed public.ai_usage_reservations;
  used integer;
begin
  if p_feature not in ('assistant', 'assistant_chat') then
    raise exception 'Invalid assistant usage feature.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assistant-quota:' || p_site::text, 0));
  delete from public.ai_usage_reservations where id = p_reservation and site_id = p_site and expires_at > now()
    returning * into claimed;
  if not found then raise exception 'Assistant reservation expired.' using errcode = 'P0001'; end if;
  insert into public.ai_usage(site_id, user_id, feature, created_at) values (p_site, claimed.user_id, p_feature, claimed.created_at);
  select count(*) into used from public.ai_usage
    where site_id = p_site and feature = 'assistant' and created_at >= date_trunc('month', now(), 'UTC');
  return used;
end;
$$;

revoke execute on function public.reserve_assistant_turn(uuid,uuid,integer,integer), public.finish_assistant_turn(uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.reserve_assistant_turn(uuid,uuid,integer,integer), public.finish_assistant_turn(uuid,uuid,text) to service_role;

commit;
