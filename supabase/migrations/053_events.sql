-- 053_events.sql: run once in the Supabase SQL Editor, after 051 (and 052). Safe to run twice.
-- Events and tickets on any design. Tickets are bought through the existing orders (006), so payment,
-- refunds, QR tickets and the door (051) work the same as in a shop.
--
-- Access model
--   event_settings, events, event_ticket_types: site members read; owners/admins (can_edit_site) write.
--   Orders are created by service_role (public API). anon has no access; public pages read through the server.

begin;

create table if not exists public.event_settings (
  site_id uuid primary key references public.sites(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  slug text not null check (char_length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug <> 'order'),
  name text not null check (char_length(btrim(name)) between 1 and 140),
  description text not null default '' check (char_length(description) <= 5000),
  starts_at timestamptz not null,
  ends_at timestamptz null,
  venue text not null default '' check (char_length(venue) <= 200),
  address text not null default '' check (char_length(address) <= 300),
  photo text null check (photo is null or (char_length(photo) <= 600 and photo ~ '^https://[^[:space:]<>"]+$')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (site_id, slug),
  unique (id, site_id),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists events_site_idx on public.events (site_id, starts_at);

create table if not exists public.event_ticket_types (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  event_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  note text not null default '' check (char_length(note) <= 200),
  -- Free, or at least NGN 100: smaller card charges cost more than they bring in.
  price_kobo bigint not null default 0 check (price_kobo = 0 or price_kobo between 10000 and 100000000000),
  -- Null: no limit.
  capacity integer null check (capacity between 1 and 100000),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, site_id),
  foreign key (event_id, site_id) references public.events(id, site_id) on delete cascade
);
create index if not exists event_ticket_types_event_idx on public.event_ticket_types (event_id, position);

-- "no action" (not restrict): an event people ordered tickets for can't be deleted, but deleting a whole site still cascades.
alter table public.order_items add column if not exists event_id uuid null;
alter table public.order_items add column if not exists ticket_type_id uuid null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_items_event_fk' and conrelid = 'public.order_items'::regclass) then
    alter table public.order_items add constraint order_items_event_fk foreign key (event_id, site_id) references public.events(id, site_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'order_items_ticket_type_fk' and conrelid = 'public.order_items'::regclass) then
    alter table public.order_items add constraint order_items_ticket_type_fk foreign key (ticket_type_id, site_id) references public.event_ticket_types(id, site_id);
  end if;
end $$;
create index if not exists order_items_event_idx on public.order_items (event_id) where event_id is not null;
create index if not exists order_items_ticket_type_idx on public.order_items (ticket_type_id) where ticket_type_id is not null;

alter table public.event_settings enable row level security;
alter table public.events enable row level security;
alter table public.event_ticket_types enable row level security;
revoke all on table public.event_settings, public.events, public.event_ticket_types from public, anon, authenticated;
grant all on table public.event_settings, public.events, public.event_ticket_types to service_role;
grant select, insert, update on public.event_settings to authenticated;
grant select, insert, update, delete on public.events, public.event_ticket_types to authenticated;

do $$
declare t text;
begin
  foreach t in array array['event_settings', 'events', 'event_ticket_types'] loop
    execute format('drop policy if exists members_read on public.%I', t);
    execute format('create policy members_read on public.%I for select to authenticated using (public.is_site_member(site_id))', t);
    execute format('drop policy if exists owners_write on public.%I', t);
    execute format('create policy owners_write on public.%I for all to authenticated using (public.can_edit_site(site_id)) with check (public.can_edit_site(site_id))', t);
  end loop;
end $$;

-- Tickets spoken for: paid, or ordered in the last 20 minutes and still at the payment page.
create or replace function public.event_tickets_taken(p_site uuid)
returns table (ticket_type_id uuid, taken bigint) language sql stable security invoker set search_path = '' as $$
  select i.ticket_type_id, sum(i.quantity)
  from public.order_items i join public.orders o on o.id = i.order_id
  where i.site_id = p_site and i.ticket_type_id is not null
    and ((o.paid_at is not null and o.status in ('paid', 'fulfilled'))
      or (o.status = 'pending' and o.created_at > now() - interval '20 minutes'))
  group by i.ticket_type_id;
$$;

-- Saves an event with its ticket types in one go, as the signed-in owner (row level security applies).
-- p: { slug, name, description, starts_at, ends_at, venue, address, photo, active, types: [{ id?, name, note, price_kobo, capacity }] }
-- A type left out is removed, or hidden once someone has ordered it.
create or replace function public.save_event(p_site uuid, p_id uuid, p jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  ev uuid := p_id;
  base text := coalesce(nullif(p->>'slug', ''), 'event');
  s text;
  n integer := 1;
  t jsonb;
  pos integer := 0;
  keep uuid[] := '{}';
  tid uuid;
begin
  if jsonb_typeof(coalesce(p->'types', '[]')) <> 'array' or jsonb_array_length(coalesce(p->'types', '[]')) > 20 then
    raise exception 'Up to 20 ticket types.' using errcode = '22023';
  end if;
  if ev is null then
    if base = 'order' then base := 'order-event'; end if;
    s := base;
    while exists (select 1 from public.events e where e.site_id = p_site and e.slug = s) loop
      n := n + 1;
      s := base || '-' || n;
    end loop;
    insert into public.events (site_id, slug, name, description, starts_at, ends_at, venue, address, photo, active)
    values (p_site, s, btrim(p->>'name'), coalesce(p->>'description', ''), (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz,
      coalesce(p->>'venue', ''), coalesce(p->>'address', ''), nullif(p->>'photo', ''), coalesce((p->>'active')::boolean, true))
    returning id into ev;
  else
    update public.events set name = btrim(p->>'name'), description = coalesce(p->>'description', ''),
      starts_at = (p->>'starts_at')::timestamptz, ends_at = (p->>'ends_at')::timestamptz,
      venue = coalesce(p->>'venue', ''), address = coalesce(p->>'address', ''), photo = nullif(p->>'photo', ''),
      active = coalesce((p->>'active')::boolean, true), updated_at = now()
    where id = ev and site_id = p_site;
    if not found then raise exception 'You can''t change this event.' using errcode = '42501'; end if;
  end if;

  for t in select * from jsonb_array_elements(coalesce(p->'types', '[]')) loop
    tid := (t->>'id')::uuid;
    if tid is not null then
      update public.event_ticket_types set name = btrim(t->>'name'), note = coalesce(t->>'note', ''),
        price_kobo = (t->>'price_kobo')::bigint, capacity = (t->>'capacity')::integer, position = pos, active = true
      where id = tid and event_id = ev;
      if not found then tid := null; end if;
    end if;
    if tid is null then
      insert into public.event_ticket_types (site_id, event_id, name, note, price_kobo, capacity, position)
      values (p_site, ev, btrim(t->>'name'), coalesce(t->>'note', ''), (t->>'price_kobo')::bigint, (t->>'capacity')::integer, pos)
      returning id into tid;
    end if;
    keep := keep || tid;
    pos := pos + 1;
  end loop;
  update public.event_ticket_types set active = false where event_id = ev and id <> all (keep);
  delete from public.event_ticket_types x where x.event_id = ev and x.id <> all (keep)
    and not exists (select 1 from public.order_items i where i.ticket_type_id = x.id);
  return ev;
end $$;

-- Reserves tickets as a pending order. Prices come from the tables; the ticket types are locked, so the last ticket goes to one buyer.
-- Errors: SP404 gone or hidden, SP410 event over, SP409 not enough left, SP412 the price is not what the buyer saw.
create or replace function public.create_event_order(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  site uuid := (p->>'site_id')::uuid;
  ev public.events;
  line record;
  tt public.event_ticket_types;
  used bigint;
  total bigint := 0;
  oid uuid;
begin
  select * into ev from public.events where id = (p->>'event_id')::uuid and site_id = site and active for share;
  if not found then raise exception 'event' using errcode = 'SP404'; end if;
  if coalesce(ev.ends_at, ev.starts_at + interval '6 hours') <= now() then raise exception 'event' using errcode = 'SP410'; end if;

  insert into public.orders (site_id, reference, status, channel, customer_name, customer_email, customer_phone, delivery_method,
    subtotal_kobo, delivery_kobo, total_kobo, payment_mode, paystack_key_ref)
  values (site, p->>'reference', 'pending', p->>'channel', p->>'name', coalesce(p->>'email', ''), p->>'phone', 'pickup', 0, 0, 0,
    p->>'payment_mode', p->>'paystack_key_ref')
  returning id into oid;

  for line in
    select (x->>'type_id')::uuid as type_id, sum((x->>'quantity')::integer)::integer as qty
    from jsonb_array_elements(p->'lines') x group by 1 order by 1
  loop
    select * into tt from public.event_ticket_types where id = line.type_id and event_id = ev.id and active for update;
    if not found or line.qty < 1 then raise exception 'type' using errcode = 'SP404'; end if;
    if tt.capacity is not null then
      select coalesce(sum(taken), 0) into used from public.event_tickets_taken(site) k where k.ticket_type_id = tt.id;
      if used + line.qty > tt.capacity then
        raise exception '%', greatest(tt.capacity - used, 0) using errcode = 'SP409', detail = tt.name;
      end if;
    end if;
    insert into public.order_items (order_id, site_id, name, variant_label, unit_price_kobo, quantity, line_total_kobo, event_id, ticket_type_id)
    values (oid, site, ev.name, tt.name, tt.price_kobo, line.qty, tt.price_kobo * line.qty, ev.id, tt.id);
    total := total + tt.price_kobo * line.qty;
  end loop;
  if total is distinct from (p->>'expected_kobo')::bigint or not exists (select 1 from public.order_items where order_id = oid) then
    raise exception 'price' using errcode = 'SP412';
  end if;
  update public.orders set subtotal_kobo = total, total_kobo = total where id = oid;
  return jsonb_build_object('id', oid, 'total_kobo', total);
end $$;

-- A payment that lands after its 20 minutes can be one ticket too many. The order is still paid; it is marked for the owner to sort out.
create or replace function public.flag_oversold_tickets() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  line record;
  cap integer;
  sold bigint;
begin
  for line in
    select ticket_type_id as id, sum(quantity) as qty from public.order_items
    where order_id = new.id and ticket_type_id is not null group by 1 order by 1
  loop
    select capacity into cap from public.event_ticket_types where id = line.id for update;
    if cap is null then continue; end if;
    select coalesce(sum(i.quantity), 0) into sold from public.order_items i join public.orders o on o.id = i.order_id
      where i.ticket_type_id = line.id and o.id <> new.id and o.paid_at is not null and o.status in ('paid', 'fulfilled');
    if sold + line.qty > cap then new.stock_issue := true; end if;
  end loop;
  return new;
end $$;
revoke all on function public.flag_oversold_tickets() from public, anon, authenticated;
drop trigger if exists flag_oversold_tickets on public.orders;
create trigger flag_oversold_tickets before update of status on public.orders
  for each row when (new.status = 'paid' and old.status is distinct from 'paid') execute function public.flag_oversold_tickets();

-- As in 051, but a site that also sells products only gives tickets for its events. On Soirée (t11) every product is an event.
create or replace function public.issue_event_tickets(p_site uuid, p_order uuid default null)
returns void language sql security invoker set search_path = '' as $$
  insert into public.event_tickets (code, site_id, order_id, order_item_id, seat)
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)), o.site_id, o.id, i.id, s.seat
  from public.orders o
  join public.sites w on w.id = o.site_id
  join public.order_items i on i.order_id = o.id and (i.event_id is not null or w.template_key = 't11')
  cross join lateral generate_series(1, least(i.quantity, 500)) as s(seat)
  where o.site_id = p_site and (p_order is null or o.id = p_order)
    and o.paid_at is not null and o.status in ('paid', 'fulfilled')
    and not exists (select 1 from public.event_tickets t where t.order_item_id = i.id and t.seat = s.seat)
  on conflict do nothing;
$$;

-- As in 051, but p_event is the event's id when the ticket belongs to one: two dates of one event share a name.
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
  elsif p_event is not null and coalesce(item.event_id::text, item.name) <> p_event then result := 'wrong_event';
  elsif t.checked_in_at is not null then result := 'already';
  else
    update public.event_tickets set checked_in_at = now(), checked_in_by = p_by where code = t.code returning * into t;
    result := 'ok';
  end if;
  return jsonb_build_object('result', result, 'event', item.name, 'tier', item.variant_label, 'seat', t.seat,
    'quantity', item.quantity, 'name', o.customer_name, 'checkedInAt', t.checked_in_at);
end $$;

revoke execute on function public.event_tickets_taken(uuid), public.save_event(uuid, uuid, jsonb), public.create_event_order(jsonb),
  public.issue_event_tickets(uuid, uuid), public.check_in_ticket(uuid, text, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.event_tickets_taken(uuid), public.create_event_order(jsonb),
  public.issue_event_tickets(uuid, uuid), public.check_in_ticket(uuid, text, uuid, text, boolean) to service_role;
-- Members read their own site's orders, so this shows them nothing new.
grant execute on function public.event_tickets_taken(uuid), public.save_event(uuid, uuid, jsonb) to authenticated;

commit;
