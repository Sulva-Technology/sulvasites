begin;

create temp table booking_fixture as select gen_random_uuid() as site_id, gen_random_uuid() as slot_id, gen_random_uuid() as room_id;
grant select on booking_fixture to service_role;
insert into public.sites(id, slug, template_key)
select site_id, 'booking-check-' || site_id, 't5' from booking_fixture;
insert into public.booking_resources(id, site_id, kind, name, capacity) select slot_id, site_id, 'service', 'Braids', 1 from booking_fixture;
insert into public.booking_resources(id, site_id, kind, name, capacity) select room_id, site_id, 'room', 'Deluxe', 2 from booking_fixture;

set local role service_role;
do $$
declare
  f booking_fixture;
  base jsonb;
  result text;
begin
  select * into strict f from booking_fixture;
  base := jsonb_build_object('site_id', f.site_id, 'resource_id', f.slot_id, 'units', 1, 'guests', 1,
    'name', 'Ada', 'phone', '08000000000', 'total_kobo', 1000000, 'deposit_kobo', 0, 'status', 'pending', 'payment_status', 'none');

  perform public.create_booking(base || '{"reference":"BK-AAAAAA-000001","starts_at":"2030-01-07T09:00:00Z","ends_at":"2030-01-07T10:00:00Z"}');
  begin
    perform public.create_booking(base || '{"reference":"BK-AAAAAA-000002","starts_at":"2030-01-07T09:30:00Z","ends_at":"2030-01-07T10:30:00Z"}');
    raise exception 'Overlapping slot was double-booked';
  exception when sqlstate 'SP409' then null;
  end;
  -- Back to back is fine.
  perform public.create_booking(base || '{"reference":"BK-AAAAAA-000003","starts_at":"2030-01-07T10:00:00Z","ends_at":"2030-01-07T11:00:00Z"}');

  -- Two rooms: stays that don't share a night with each other may both share nights with a third.
  base := base || jsonb_build_object('resource_id', f.room_id);
  perform public.create_booking(base || '{"reference":"BK-BBBBBB-000001","starts_at":"2030-02-01T00:00:00Z","ends_at":"2030-02-03T00:00:00Z"}');
  perform public.create_booking(base || '{"reference":"BK-BBBBBB-000002","starts_at":"2030-02-03T00:00:00Z","ends_at":"2030-02-05T00:00:00Z"}');
  perform public.create_booking(base || '{"reference":"BK-BBBBBB-000003","starts_at":"2030-02-01T00:00:00Z","ends_at":"2030-02-05T00:00:00Z"}');
  begin
    perform public.create_booking(base || '{"reference":"BK-BBBBBB-000004","starts_at":"2030-02-02T00:00:00Z","ends_at":"2030-02-03T00:00:00Z"}');
    raise exception 'Room was oversold';
  exception when sqlstate 'SP409' then null;
  end;

  -- An expired hold frees the slot; a late payment for it is flagged for refund.
  base := base || jsonb_build_object('resource_id', f.slot_id, 'status', 'held', 'payment_status', 'unpaid', 'deposit_kobo', 5000);
  perform public.create_booking(base || '{"reference":"BK-CCCCCC-000001","starts_at":"2030-03-01T09:00:00Z","ends_at":"2030-03-01T10:00:00Z","hold_expires_at":"2001-01-01T00:00:00Z"}');
  perform public.create_booking(base || '{"reference":"BK-CCCCCC-000002","starts_at":"2030-03-01T09:00:00Z","ends_at":"2030-03-01T10:00:00Z","hold_expires_at":"2099-01-01T00:00:00Z"}');
  if public.confirm_booking_payment('BK-CCCCCC-000002', 4999) <> 'mismatch' then raise exception 'Wrong amount accepted'; end if;
  result := public.confirm_booking_payment('BK-CCCCCC-000002', 5000);
  if result <> 'paid' then raise exception 'Payment not applied: %', result; end if;
  if public.confirm_booking_payment('BK-CCCCCC-000002', 5000) <> 'already_paid' then raise exception 'Not idempotent'; end if;
  result := public.confirm_booking_payment('BK-CCCCCC-000001', 5000);
  if result <> 'conflict' then raise exception 'Late payment not flagged: %', result; end if;
  if not (select needs_refund from public.bookings where reference = 'BK-CCCCCC-000001') then raise exception 'Refund flag missing'; end if;
end;
$$;
reset role;

do $$
begin
  if has_table_privilege('anon', 'public.bookings', 'select') then raise exception 'anon can read bookings'; end if;
  if has_column_privilege('authenticated', 'public.bookings', 'deposit_kobo', 'update') then raise exception 'members can edit money'; end if;
  if has_function_privilege('anon', 'public.create_booking(jsonb)', 'execute') then raise exception 'anon can create bookings directly'; end if;
end;
$$;

set local role authenticated;
do $$
begin
  if (select count(*) from public.bookings) <> 0 then raise exception 'A stranger can read bookings'; end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
