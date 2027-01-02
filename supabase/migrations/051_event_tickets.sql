-- Event tickets (Soirée): one code per guest, and who has come through the door.
-- Written and read by the server only. The app works without it: buyers then show their order reference.
-- Safe to run twice.

begin;

create table if not exists public.event_tickets (
  code text primary key check (code ~ '^[0-9A-F]{12}$'),
  site_id uuid not null,
  order_id uuid not null,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  -- 1 to the number of tickets bought on that line.
  seat integer not null check (seat between 1 and 500),
  checked_in_at timestamptz null,
  checked_in_by uuid null,
  created_at timestamptz not null default now(),
  unique (order_item_id, seat),
  foreign key (order_id, site_id) references public.orders(id, site_id) on delete cascade
);
create index if not exists event_tickets_site_idx on public.event_tickets (site_id, order_id);

alter table public.event_tickets enable row level security;
revoke all on public.event_tickets from public, anon, authenticated;
grant select, insert, update, delete on public.event_tickets to service_role;

-- Gives every paid order its tickets, once. All of a site's orders, or just one.
create or replace function public.issue_event_tickets(p_site uuid, p_order uuid default null)
returns void language sql security invoker set search_path = '' as $$
  insert into public.event_tickets (code, site_id, order_id, order_item_id, seat)
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)), o.site_id, o.id, i.id, s.seat
  from public.orders o
  join public.order_items i on i.order_id = o.id
  cross join lateral generate_series(1, least(i.quantity, 500)) as s(seat)
  where o.site_id = p_site and (p_order is null or o.id = p_order)
    and o.paid_at is not null and o.status in ('paid', 'fulfilled')
    and not exists (select 1 from public.event_tickets t where t.order_item_id = i.id and t.seat = s.seat)
  on conflict do nothing;
$$;

-- Lets one guest in, once. Returns ok | already | wrong_event | not_valid | not_found | undone.
create or replace function public.check_in_ticket(p_site uuid, p_code text, p_by uuid, p_event text default null, p_undo boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  t public.event_tickets;
  item public.order_items;
  o public.orders;
  result text;
begin
  -- The row lock makes two scans of one ticket take turns, so only the first gets "ok".
  select * into t from public.event_tickets where code = p_code and site_id = p_site for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  select * into strict item from public.order_items where id = t.order_item_id;
  select * into strict o from public.orders where id = t.order_id;

  if p_undo then
    update public.event_tickets set checked_in_at = null, checked_in_by = null where code = t.code;
    result := 'undone';
  elsif o.status not in ('paid', 'fulfilled') then result := 'not_valid';
  elsif p_event is not null and item.name <> p_event then result := 'wrong_event';
  elsif t.checked_in_at is not null then result := 'already';
  else
    update public.event_tickets set checked_in_at = now(), checked_in_by = p_by where code = t.code returning * into t;
    result := 'ok';
  end if;
  return jsonb_build_object('result', result, 'event', item.name, 'tier', item.variant_label, 'seat', t.seat,
    'quantity', item.quantity, 'name', o.customer_name, 'checkedInAt', t.checked_in_at);
end $$;

revoke execute on function public.issue_event_tickets(uuid, uuid), public.check_in_ticket(uuid, text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.issue_event_tickets(uuid, uuid), public.check_in_ticket(uuid, text, uuid, text, boolean) to service_role;

commit;
