begin;

create table if not exists public.wa_event_queue (
  id bigint generated always as identity primary key,
  event_key text not null unique,
  wamid text not null,
  phone_e164 text,
  payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'review')),
  attempts integer not null default 0,
  lease_id uuid,
  available_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.wa_event_queue enable row level security;
revoke all on public.wa_event_queue from public, anon, authenticated;
grant select, insert, update, delete on public.wa_event_queue to service_role;
grant usage, select on sequence public.wa_event_queue_id_seq to service_role;
create index if not exists wa_event_queue_ready_idx on public.wa_event_queue(available_at, id)
  where status in ('pending', 'processing');
create index if not exists wa_event_queue_phone_idx on public.wa_event_queue(phone_e164, id)
  where status in ('pending', 'processing');

create or replace function public.claim_whatsapp_event(p_lease uuid)
returns setof public.wa_event_queue
language sql security invoker set search_path = ''
as $$
  with chosen as (
    select q.id from public.wa_event_queue q
    where q.status in ('pending', 'processing') and q.available_at <= now()
      and (q.phone_e164 is null or not exists (
        select 1 from public.wa_event_queue earlier
        where earlier.phone_e164 = q.phone_e164 and earlier.id < q.id
          and earlier.status in ('pending', 'processing')
      ))
    order by q.available_at, q.id limit 1 for update of q skip locked
  )
  update public.wa_event_queue q set attempts = q.attempts + 1, status = 'processing',
    lease_id = p_lease, available_at = now() + interval '2 minutes'
  from chosen where q.id = chosen.id returning q.*;
$$;

revoke execute on function public.claim_whatsapp_event(uuid) from public, anon, authenticated;
grant execute on function public.claim_whatsapp_event(uuid) to service_role;

commit;
