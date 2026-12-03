begin;

create temp table catalogue_fixture as
select gen_random_uuid() as owner_id, gen_random_uuid() as site_id,
       gen_random_uuid() as intent_id, gen_random_uuid() as lease_id;
grant select on catalogue_fixture to authenticated, service_role;
insert into auth.users(id, email, aud, role)
select owner_id, owner_id || '@example.invalid', 'authenticated', 'authenticated' from catalogue_fixture;
insert into public.sites(id, slug, template_key)
select site_id, 'catalogue-check-' || site_id, 'template7' from catalogue_fixture;
insert into public.site_members(site_id, user_id, role)
select site_id, owner_id, 'owner' from catalogue_fixture;

set local role authenticated;
select set_config('request.jwt.claim.sub', owner_id::text, true) from catalogue_fixture;
do $$
declare
  fixture catalogue_fixture;
  saved_product uuid;
  second_product uuid;
  saved_variant uuid;
  payload jsonb := '{"name":"Original","slug":"original","images":[],"price_kobo":1200,"active":true,"featured":false}';
begin
  select * into strict fixture from catalogue_fixture;
  saved_product := public.save_shop_product(fixture.site_id, null, payload, '[{"options":{"Size":"M"},"stock":4}]', '{}');
  second_product := public.save_shop_product(fixture.site_id, null, payload || '{"slug":"second"}', '[]', '{}');
  select id into strict saved_variant from public.product_variants where product_id = saved_product;
  begin
    perform public.save_shop_product(fixture.site_id, saved_product, payload || '{"name":"Changed"}',
      '[{"options":{"Size":"L"},"stock":-1}]', array[saved_variant]);
    raise exception 'Invalid variant saved' using errcode = 'XX000';
  exception when check_violation then null;
  end;
  if not exists (select 1 from public.products where id = saved_product and name = 'Original')
     or not exists (select 1 from public.product_variants where id = saved_variant and stock = 4) then
    raise exception 'Failed product save did not roll back';
  end if;

  update public.product_variants set stock = 3 where id = saved_variant;
  perform public.save_shop_product(fixture.site_id, saved_product, payload,
    jsonb_build_array(jsonb_build_object('id', saved_variant, 'options', '{"Size":"M"}'::jsonb,
      'stock', 4, 'stock_changed', false, 'original_stock', 4)), '{}');
  if not exists (select 1 from public.product_variants where id = saved_variant and stock = 3) then
    raise exception 'Product save overwrote stock changed by another process';
  end if;

  perform public.reorder_shop_catalogue(fixture.site_id, false, array[second_product, saved_product]);
  begin
    perform public.reorder_shop_catalogue(fixture.site_id, false, array[saved_product, gen_random_uuid()]);
    raise exception 'Incomplete reorder succeeded' using errcode = 'XX000';
  exception when sqlstate 'P0001' then null;
  end;
  if not exists (select 1 from public.products where id = second_product and position = 0)
     or not exists (select 1 from public.products where id = saved_product and position = 1) then
    raise exception 'Failed reorder did not roll back';
  end if;
  if has_table_privilege(current_user, 'public.checkout_attempts', 'select')
     or has_function_privilege(current_user, 'public.begin_shop_checkout(uuid,text,uuid,jsonb)', 'execute') then
    raise exception 'A browser role can access checkout secrets';
  end if;
end;
$$;

reset role;
set local role service_role;
do $$
declare
  fixture catalogue_fixture;
  order_payload jsonb;
  initial jsonb;
  replay jsonb;
  saved_product uuid;
begin
  select * into strict fixture from catalogue_fixture;
  select id into strict saved_product from public.products where site_id = fixture.site_id and slug = 'original';
  order_payload := jsonb_build_object(
    'p_site', fixture.site_id, 'p_reference', 'SV-123456-' || upper(left(replace(fixture.intent_id::text, '-', ''), 6)),
    'p_customer_name', 'Test Buyer', 'p_customer_email', 'buyer@example.invalid', 'p_customer_phone', '08000000000',
    'p_delivery_method', 'pickup', 'p_subtotal_kobo', 1200, 'p_delivery_kobo', 0, 'p_total_kobo', 1200,
    'p_payment_mode', 'platform', 'p_items', jsonb_build_array(jsonb_build_object(
      'product_id', saved_product, 'name', 'Original', 'unit_price_kobo', 1200, 'quantity', 1, 'line_total_kobo', 1200))
  );
  initial := public.begin_shop_checkout(fixture.intent_id, 'original', fixture.lease_id, order_payload);
  if initial->>'state' <> 'initialize' then raise exception 'Initial attempt did not reserve an order'; end if;
  replay := public.begin_shop_checkout(fixture.intent_id, 'original', gen_random_uuid(), order_payload);
  if replay->>'state' <> 'busy' then raise exception 'Parallel attempt acquired an active lease'; end if;
  update public.checkout_attempts set lease_until = now() - interval '1 minute' where intent = fixture.intent_id;
  replay := public.begin_shop_checkout(fixture.intent_id, 'original', gen_random_uuid(), order_payload);
  if replay->>'state' <> 'initialize' or replay->>'id' <> initial->>'id' or replay->>'reference' <> initial->>'reference' then
    raise exception 'Retry did not reuse its order';
  end if;
  update public.checkout_attempts set authorization_url = 'https://example.invalid/checkout' where intent = fixture.intent_id;
  replay := public.begin_shop_checkout(fixture.intent_id, 'original', gen_random_uuid(), order_payload);
  if replay->>'state' <> 'ready' or replay->>'authorizationUrl' <> 'https://example.invalid/checkout' then
    raise exception 'Retry did not reuse its payment URL';
  end if;
  replay := public.begin_shop_checkout(fixture.intent_id, 'different', gen_random_uuid(), order_payload);
  if replay->>'state' <> 'changed' or (select count(*) from public.orders where site_id = fixture.site_id) <> 1 then
    raise exception 'Checkout retry created an extra order or reused a changed cart';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
