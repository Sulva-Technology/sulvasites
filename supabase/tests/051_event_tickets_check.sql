begin;
insert into public.sites(id, slug, template_key) values
  ('00000000-0000-4000-8000-000000000051', 'tickets-check', 't11'), ('00000000-0000-4000-8000-000000000052', 'tickets-other', 't11');
insert into public.orders(id, site_id, reference, status, paid_at, customer_name, customer_email, customer_phone, delivery_method, subtotal_kobo, delivery_kobo, total_kobo)
values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000051', 'SV-TKTAAA-AAAAAA', 'paid', now(), 'Ada', 'a@b.co', '0800', 'pickup', 100, 0, 100),
       ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000051', 'SV-TKTBBB-BBBBBB', 'pending', null, 'Bola', 'b@b.co', '0800', 'pickup', 100, 0, 100);
insert into public.order_items(order_id, site_id, name, variant_label, unit_price_kobo, quantity, line_total_kobo) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000051', 'Rooftop', 'VIP', 50, 2, 100),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000051', 'Rooftop', null, 100, 1, 100);

set local role service_role;
do $$
declare
  site uuid := '00000000-0000-4000-8000-000000000051';
  c text;
begin
  perform public.issue_event_tickets(site);
  perform public.issue_event_tickets(site);
  if (select count(*) from public.event_tickets where site_id = site) <> 2 then raise exception 'wrong number of tickets (unpaid orders get none, paid ones get one each, once)'; end if;
  select code into c from public.event_tickets where site_id = site and seat = 1;
  if public.check_in_ticket('00000000-0000-4000-8000-000000000052', c, null)->>'result' <> 'not_found' then raise exception 'another site let the guest in'; end if;
  if public.check_in_ticket(site, c, null, 'Brunch')->>'result' <> 'wrong_event' then raise exception 'wrong event let in'; end if;
  if public.check_in_ticket(site, c, null, 'Rooftop')->>'result' <> 'ok' then raise exception 'guest not let in'; end if;
  if public.check_in_ticket(site, c, null)->>'result' <> 'already' then raise exception 'one ticket let two people in'; end if;
  perform public.check_in_ticket(site, c, null, null, true);
  if public.check_in_ticket(site, c, null)->>'result' <> 'ok' then raise exception 'undo did not work'; end if;
  update public.orders set status = 'refunded' where id = '00000000-0000-4000-8000-0000000000a1';
  select code into c from public.event_tickets where site_id = site and seat = 2;
  if public.check_in_ticket(site, c, null)->>'result' <> 'not_valid' then raise exception 'refunded ticket let in'; end if;
end;
$$;
reset role;
do $$
begin
  if has_table_privilege('authenticated', 'public.event_tickets', 'select') or has_table_privilege('anon', 'public.event_tickets', 'select') then
    raise exception 'ticket codes are readable from the browser';
  end if;
  if has_function_privilege('authenticated', 'public.check_in_ticket(uuid, text, uuid, text, boolean)', 'execute') then raise exception 'browser can check tickets in'; end if;
end;
$$;
rollback;
