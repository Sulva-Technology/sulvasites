begin;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-0000000000c1', 'events-owner@example.com'), ('00000000-0000-4000-8000-0000000000c2', 'events-staff@example.com') on conflict do nothing;
insert into public.sites(id, slug, template_key) values ('00000000-0000-4000-8000-000000000061', 'events-check', 't16'), ('00000000-0000-4000-8000-000000000062', 'events-other', 't1');
insert into public.site_members(site_id, user_id, role) values
  ('00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-0000000000c1', 'owner'), ('00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-0000000000c2', 'staff');
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, service_role;

-- The owner saves an event; staff and other sites' owners can't.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c1', true), set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare
  site uuid := '00000000-0000-4000-8000-000000000061';
  ev uuid;
  body jsonb := '{"slug":"harvest","name":"Harvest","starts_at":"2099-10-03T09:00:00Z","types":[{"name":"Regular","price_kobo":500000,"capacity":3},{"name":"Free seat","price_kobo":0}]}';
begin
  ev := public.save_event(site, null, body);
  insert into ids values ('event', ev), ('regular', (select id from public.event_ticket_types where event_id = ev and name = 'Regular')), ('free', (select id from public.event_ticket_types where event_id = ev and name = 'Free seat'));
  insert into ids values ('second', public.save_event(site, null, body));
  if (select slug from public.events where id = (select v from ids where k = 'second')) <> 'harvest-2' then raise exception 'second event took the first one''s address'; end if;
  insert into public.event_settings(site_id, enabled) values (site, true);
  begin
    perform public.save_event('00000000-0000-4000-8000-000000000062', null, body);
    raise exception 'saved an event on another site';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c2', true), set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c2","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.events) <> 2 then raise exception 'staff cannot see the events'; end if;
  begin
    perform public.save_event('00000000-0000-4000-8000-000000000061', (select v from ids where k = 'event'), '{"name":"Hacked","starts_at":"2099-10-03T09:00:00Z"}');
    raise exception 'staff changed an event';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

set local role service_role;
do $$
declare
  site uuid := '00000000-0000-4000-8000-000000000061';
  ev uuid := (select v from ids where k = 'event');
  reg uuid := (select v from ids where k = 'regular');
  base jsonb;
  a uuid; b uuid; f uuid;
  c text;
begin
  base := jsonb_build_object('site_id', site, 'event_id', ev, 'name', 'Ada', 'phone', '0800', 'email', 'a@b.co', 'channel', 'paystack', 'payment_mode', 'platform');
  a := (public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000001', 'expected_kobo', 1000000, 'lines', jsonb_build_array(jsonb_build_object('type_id', reg, 'quantity', 2))))->>'id')::uuid;
  begin
    perform public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000002', 'expected_kobo', 1000000, 'lines', jsonb_build_array(jsonb_build_object('type_id', reg, 'quantity', 2))));
    raise exception 'sold more tickets than there are';
  exception when sqlstate 'SP409' then null;
  end;
  begin
    perform public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000003', 'expected_kobo', 100, 'lines', jsonb_build_array(jsonb_build_object('type_id', reg, 'quantity', 1))));
    raise exception 'sold at a price the buyer never saw';
  exception when sqlstate 'SP412' then null;
  end;
  if exists (select 1 from public.orders where reference in ('SV-EVTAAA-000002', 'SV-EVTAAA-000003')) then raise exception 'a refused order was kept'; end if;

  -- An abandoned payment frees its tickets after 20 minutes. If it is then paid after all, the order is flagged.
  update public.orders set created_at = now() - interval '21 minutes' where id = a;
  b := (public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000004', 'expected_kobo', 1000000, 'lines', jsonb_build_array(jsonb_build_object('type_id', reg, 'quantity', 2))))->>'id')::uuid;
  if public.mark_order_paid(b, 'SV-EVTAAA-000004', 1000000) <> 'paid' then raise exception 'payment not recorded'; end if;
  if (select stock_issue from public.orders where id = b) then raise exception 'flagged an order that fits'; end if;
  perform public.mark_order_paid(a, 'SV-EVTAAA-000001', 1000000);
  if not (select stock_issue from public.orders where id = a) then raise exception 'oversold order not flagged'; end if;

  -- Free tickets: nothing to pay.
  f := (public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000005', 'expected_kobo', 0, 'payment_mode', null, 'lines', jsonb_build_array(jsonb_build_object('type_id', (select v from ids where k = 'free'), 'quantity', 1))))->>'id')::uuid;
  if public.mark_order_paid(f, 'SV-EVTAAA-000005', 0) <> 'paid' then raise exception 'free ticket refused'; end if;

  -- A product bought on the same site is not a ticket.
  insert into public.orders(site_id, reference, status, paid_at, customer_name, customer_email, customer_phone, delivery_method, subtotal_kobo, total_kobo)
    values (site, 'SV-EVTAAA-000006', 'paid', now(), 'Bola', '', '0800', 'pickup', 100, 100);
  insert into public.order_items(order_id, site_id, name, unit_price_kobo, quantity, line_total_kobo) select id, site, 'Shoes', 100, 1, 100 from public.orders where reference = 'SV-EVTAAA-000006';
  perform public.issue_event_tickets(site);
  if (select count(*) from public.event_tickets where site_id = site) <> 5 then raise exception 'wrong tickets: %', (select count(*) from public.event_tickets where site_id = site); end if;

  -- Two dates share a name, so the door goes by the event itself.
  select code into c from public.event_tickets where order_id = b and seat = 1;
  if public.check_in_ticket(site, c, null, (select v::text from ids where k = 'second'))->>'result' <> 'wrong_event' then raise exception 'ticket for another date let in'; end if;
  if public.check_in_ticket(site, c, null, ev::text)->>'result' <> 'ok' then raise exception 'guest not let in'; end if;

  -- Once it is over, sales stop.
  update public.events set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' where id = ev;
  begin
    perform public.create_event_order(base || jsonb_build_object('reference', 'SV-EVTAAA-000007', 'expected_kobo', 0, 'lines', '[]'::jsonb));
    raise exception 'sold tickets after the event';
  exception when sqlstate 'SP410' then null;
  end;
end;
$$;
reset role;

-- Ordered events and ticket types can't be deleted, only hidden; the rest can.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c1', true), set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
do $$
declare ev uuid := (select v from ids where k = 'event');
begin
  begin
    delete from public.events where id = ev;
    set constraints all immediate;
    raise exception 'deleted an event people have tickets for';
  exception when foreign_key_violation then null;
  end;
  perform public.save_event('00000000-0000-4000-8000-000000000061', ev, '{"name":"Harvest","starts_at":"2099-10-03T09:00:00Z","types":[]}');
  if (select count(*) from public.event_ticket_types where event_id = ev and not active) <> 2 then raise exception 'an ordered ticket type was lost'; end if;
  delete from public.events where id = (select v from ids where k = 'second');
  if (select count(*) from public.event_ticket_types) <> 2 then raise exception 'ticket types left behind'; end if;
end;
$$;
reset role;
do $$
begin
  if has_table_privilege('anon', 'public.events', 'select') then raise exception 'anon can read events directly'; end if;
  if has_function_privilege('authenticated', 'public.create_event_order(jsonb)', 'execute') then raise exception 'browser can create orders'; end if;
  if has_function_privilege('authenticated', 'public.check_in_ticket(uuid, text, uuid, text, boolean)', 'execute') then raise exception 'browser can check tickets in'; end if;
end;
$$;
-- Deleting a whole site still works.
delete from public.sites where id = '00000000-0000-4000-8000-000000000061';
do $$ begin if exists (select 1 from public.events where site_id = '00000000-0000-4000-8000-000000000061') then raise exception 'events outlived their site'; end if; end $$;
rollback;
