begin;

do $$
declare
  site uuid := gen_random_uuid();
  zones jsonb;
begin
  insert into public.sites(id, slug, template_key)
  values (site, 'test-delivery-' || site, 'template7');
  insert into public.shop_settings(site_id, delivery_fee_kobo)
  values (site, 55000) returning delivery_zones into zones;
  if zones <> '[]' then raise exception 'Existing flat fees must remain the default'; end if;

  update public.shop_settings set delivery_zones = '[{"name":"Ikeja","feeKobo":120000},{"name":"Lekki","feeKobo":0}]'
  where site_id = site;
  begin
    update public.shop_settings set delivery_zones = '[{"name":"Ikeja","feeKobo":1},{"name":"ikeja","feeKobo":2}]'
    where site_id = site;
    raise exception 'A duplicate area was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.shop_settings set delivery_zones = '[{"name":"Outside","feeKobo":-1}]'
    where site_id = site;
    raise exception 'A negative fee was accepted';
  exception when check_violation then null;
  end;
  if not exists (
    select 1 from public.shop_settings where site_id = site and delivery_fee_kobo = 55000
      and delivery_zones->0->>'name' = 'Ikeja'
  ) then raise exception 'The last valid rates were overwritten'; end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
