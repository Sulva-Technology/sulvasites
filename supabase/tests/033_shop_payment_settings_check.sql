begin;

create temp table payment_fixture as select gen_random_uuid() as site_id, gen_random_uuid() as seed;
grant select on payment_fixture to service_role;
insert into public.sites(id, slug, template_key)
select site_id, 'payment-check-' || seed, 'template7' from payment_fixture;

set local role service_role;
do $$
declare
  fixture payment_fixture;
  latest jsonb;
begin
  select * into strict fixture from payment_fixture;
  perform public.write_shop_payment_config(fixture.site_id, '{"payment_mode":"own_keys","paystack_public_key":"test-public"}',
    '{"secret_key_ciphertext":"old-ciphertext","secret_key_last4":"2345"}', false);
  begin
    perform public.write_shop_payment_config(fixture.site_id, '{"payment_mode":"invalid"}',
      '{"secret_key_ciphertext":"not-committed"}', false);
    raise exception 'Invalid payment settings were saved' using errcode = 'XX000';
  exception when check_violation then null;
  end;
  latest := public.read_shop_payment_config(fixture.site_id);
  if latest->>'payment_mode' <> 'own_keys' or latest->>'ciphertext' <> 'old-ciphertext' then
    raise exception 'A failed mode change partially committed';
  end if;
  insert into public.orders(site_id, reference, customer_name, customer_email, customer_phone, delivery_method,
    subtotal_kobo, delivery_kobo, total_kobo, payment_mode)
  values (fixture.site_id, 'test-order-' || fixture.seed, 'Buyer', 'buyer@example.invalid', '08000000000', 'pickup', 100, 0, 100, 'own_keys');
  if not public.write_shop_payment_config(fixture.site_id, '{}', null, true) then
    raise exception 'Pending payments did not retain their verification credentials';
  end if;
  latest := public.read_shop_payment_config(fixture.site_id);
  if latest->>'payment_mode' is not null or latest->>'ciphertext' <> 'old-ciphertext' or public.purge_drained_shop_keys() <> 0 then
    raise exception 'Key draining left checkout active or removed verification prematurely';
  end if;
  update public.orders set status = 'cancelled' where site_id = fixture.site_id;
  if public.purge_drained_shop_keys() <> 1 then
    raise exception 'Drained credentials were not selected for removal';
  end if;
  latest := public.read_shop_payment_config(fixture.site_id);
  if latest->>'ciphertext' is not null then
    raise exception 'Drained credentials were not removed';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
