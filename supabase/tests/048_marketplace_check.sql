-- Checks migration 048 as the server's own role. Everything is rolled back.
begin;

create temp table m_fix as select gen_random_uuid() cakes, gen_random_uuid() salon, gen_random_uuid() trial, gen_random_uuid() admin;
grant select on m_fix to service_role;
insert into auth.users(id, email) select admin, admin || '@example.invalid' from m_fix;
insert into public.sites(id, slug, template_key, status)
  select cakes, 'mk-cakes-' || cakes, 't14', 'published'::public.site_status from m_fix
  union all select salon, 'mk-salon-' || salon, 't5', 'published' from m_fix
  union all select trial, 'mk-trial-' || trial, 't14', 'published' from m_fix;
update public.business_profiles p set business_name = v.name, tagline = v.tag, description = v.about
  from (select cakes id, 'Ada Zzbakes' name, 'Celebration treats' tag, 'We bake in Bodija' about from m_fix
    union all select salon, 'Bisi Zzglow', 'Bridal makeup artist', null from m_fix
    union all select trial, 'Trial Zzbakes', 'Cakes', null from m_fix) v
  where p.site_id = v.id;
insert into public.site_subscriptions(site_id, tier, status, trial_ends_at)
  select cakes, 'starter', 'active', null::timestamptz from m_fix
  union all select salon, 'business', 'manual', null from m_fix
  union all select trial, 'starter', 'trialing', now() + interval '3 days' from m_fix;
insert into public.shop_settings(site_id, enabled) select cakes, true from m_fix union all select trial, true from m_fix;
insert into public.products(site_id, name, slug, price_kobo, images)
  select cakes, 'Zzwedding cake ' || n, 'zzwedding-' || n, 100000 * n, '[{"url":"https://x.co/a.jpg"}]'::jsonb from m_fix, generate_series(1, 5) n
  union all select cakes, 'Zzsold cake', 'zzsold', 500, '[]' from m_fix
  union all select trial, 'Zzwedding cake', 'zzwedding', 500, '[]' from m_fix;
insert into public.product_variants(site_id, product_id, options, price_kobo, stock)
  select p.site_id, p.id, '{"Size":"Big"}'::jsonb, null::bigint, 0 from public.products p, m_fix where p.site_id = cakes and p.slug = 'zzsold'
  union all select p.site_id, p.id, '{"Size":"Small"}', 90000, null from public.products p, m_fix where p.site_id = cakes and p.slug = 'zzwedding-1'
  union all select p.site_id, p.id, '{"Size":"Big"}', null, 3 from public.products p, m_fix where p.site_id = cakes and p.slug = 'zzwedding-1';
insert into public.business_items(site_id, kind, name, price_kobo) select salon, 'service', 'Zzbridal makeup', 4500000 from m_fix;

set local role service_role;
do $$
declare
  f m_fix;
  kinds jsonb := '{"t5": ["service"]}';
  shops text[] := array['t14'];
  before_paying int;
  r record;
begin
  select * into strict f from m_fix;

  -- Joining needs a city and a category.
  begin
    perform public.save_marketplace_listing(f.cakes, null, 'food', true, f.admin);
    raise exception 'Joined without a city' using errcode = 'XX000';
  exception when check_violation then null; end;

  perform public.save_marketplace_listing(f.cakes, 'ibadan', 'food', true, f.admin);
  perform public.save_marketplace_listing(f.salon, 'ibadan', 'beauty', false, null);
  perform public.save_marketplace_listing(f.trial, 'ibadan', 'food', true, f.admin);
  if exists (select 1 from public.marketplace_search('zzwedding', null, null, kinds, shops)) then raise exception 'An unchecked seller is listed'; end if;

  -- A business that did not agree cannot be verified, nor one that changed while it was being checked.
  if public.verify_marketplace_listing(f.salon, f.admin, true, 'Bisi Zzglow', 'ibadan', 'beauty') then raise exception 'Verified without consent'; end if;
  if public.verify_marketplace_listing(f.cakes, f.admin, true, 'Old name', 'ibadan', 'food') then raise exception 'Verified under another name'; end if;
  if public.verify_marketplace_listing(f.cakes, f.admin, true, 'Ada Zzbakes', 'lagos', 'food') then raise exception 'Verified in another city'; end if;
  if not public.verify_marketplace_listing(f.cakes, f.admin, true, 'Ada Zzbakes', 'ibadan', 'food') then raise exception 'Could not verify'; end if;
  if not public.verify_marketplace_listing(f.trial, f.admin, true, 'Trial Zzbakes', 'ibadan', 'food') then raise exception 'Could not verify the trial site'; end if;

  -- Plural and singular match, one seller gets three places, and trial sites and sold-out items stay out.
  if (select count(*) from public.marketplace_search('zzwedding cakes', 'ibadan', 'food', kinds, shops)) <> 3 then raise exception 'Expected three results'; end if;
  if exists (select 1 from public.marketplace_search('zzwedding', null, null, kinds, shops) where site_id <> f.cakes) then raise exception 'A trial site is listed'; end if;
  if exists (select 1 from public.marketplace_search('zzsold', null, null, kinds, shops)) then raise exception 'A sold-out product is listed'; end if;
  if exists (select 1 from public.marketplace_search('zzwedding', 'lagos', null, kinds, shops)) then raise exception 'The city filter is ignored'; end if;
  if exists (select 1 from public.marketplace_search('zzwedding', null, null, kinds, '{}')) then raise exception 'A design without a shop shows products'; end if;
  select * into strict r from public.marketplace_search('zzwedding cake 1', null, null, kinds, shops);
  if r.price_kobo <> 90000 or not r.from_price or r.image <> 'https://x.co/a.jpg' or r.item_slug <> 'zzwedding-1' then raise exception 'Wrong product details: %', r; end if;
  -- Without words, only businesses.
  if (select array_agg(kind) from public.marketplace_search('', 'ibadan', 'food', kinds, shops) where site_id = f.cakes) <> array['business'] then raise exception 'Browsing is wrong'; end if;
  -- Search characters are plain text.
  if exists (select 1 from public.marketplace_search('%', null, null, kinds, shops)) then raise exception 'Wildcards leak'; end if;

  -- Services show for the kinds their design shows, and not when the owner hid the section.
  perform public.save_marketplace_listing(f.salon, 'ibadan', 'beauty', true, f.admin);
  perform public.verify_marketplace_listing(f.salon, f.admin, true, 'Bisi Zzglow', 'ibadan', 'beauty');
  if (select count(*) from public.marketplace_search('zzbridal', null, null, kinds, shops) where kind = 'service') <> 1 then raise exception 'The service is missing'; end if;
  if exists (select 1 from public.marketplace_search('zzbridal', null, null, '{}', shops) where kind = 'service') then raise exception 'A hidden kind is listed'; end if;
  insert into public.hidden_business_sections(site_id, section) values (f.salon, 'services');
  if exists (select 1 from public.marketplace_search('zzbridal', null, null, kinds, shops) where kind = 'service') then raise exception 'A hidden section is listed'; end if;

  -- Saving the same place keeps the check. Moving, renaming or leaving takes the seller out.
  perform public.save_marketplace_listing(f.cakes, 'ibadan', 'food', true, f.admin);
  if not (select listed from public.marketplace_sellers where site_id = f.cakes) then raise exception 'Saving again lost the check'; end if;
  update public.business_profiles set business_name = 'Somebody Else' where site_id = f.cakes;
  if (select listed or not renamed from public.marketplace_sellers where site_id = f.cakes) then raise exception 'A renamed business is still listed'; end if;
  update public.business_profiles set business_name = 'Ada Zzbakes' where site_id = f.cakes;
  perform public.save_marketplace_listing(f.cakes, 'ibadan', 'food', false, f.admin);
  if (select listed from public.marketplace_sellers where site_id = f.cakes) then raise exception 'Leaving did not work'; end if;
  perform public.save_marketplace_listing(f.cakes, 'lagos', 'food', true, f.admin);
  if (select verified from public.marketplace_sellers where site_id = f.cakes) then raise exception 'Moving city kept the check'; end if;
  update public.site_subscriptions set blocked = true where site_id = f.salon;
  if (select listed from public.marketplace_sellers where site_id = f.salon) then raise exception 'A blocked site is listed'; end if;

  -- The overview counts paying clients apart from the ones we bill ourselves, and marked orders and visits.
  before_paying := (public.marketplace_overview()->'clients'->>'paying')::int;
  update public.sites set status = 'draft' where id = f.cakes;
  if (public.marketplace_overview()->'clients'->>'paying')::int <> before_paying - 1 then raise exception 'Paying clients are miscounted'; end if;
  insert into public.orders(site_id, reference, customer_name, customer_email, customer_phone, delivery_method, subtotal_kobo, delivery_kobo, total_kobo, source)
    values (f.cakes, 'SV-MKTEST-000001', 'A', 'a@example.invalid', '08030000000', 'pickup', 100, 0, 100, 'marketplace');
  insert into public.page_views(site_id, path, referrer_host, device, visitor) values (f.cakes, '/', 'marketplace', 'mobile', repeat('a', 32));
  if (public.marketplace_overview()->'month'->>'orders')::int <> 1 or (public.marketplace_overview()->'month'->>'visits')::int <> 1 then raise exception 'Marketplace activity is miscounted'; end if;
  begin
    update public.orders set source = 'other' where site_id = f.cakes;
    raise exception 'An unknown source was saved' using errcode = 'XX000';
  exception when check_violation then null; end;
end $$;

-- Nobody else can reach any of it.
reset role;
do $$
declare who text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    if has_table_privilege(who, 'public.marketplace_listings', 'select') or has_table_privilege(who, 'public.marketplace_sellers', 'select')
      or has_function_privilege(who, 'public.marketplace_search(text,text,text,jsonb,text[],integer,integer)', 'execute')
      or has_function_privilege(who, 'public.marketplace_overview()', 'execute')
      or has_function_privilege(who, 'public.save_marketplace_listing(uuid,text,text,boolean,uuid)', 'execute')
      or has_function_privilege(who, 'public.verify_marketplace_listing(uuid,uuid,boolean,text,text,text)', 'execute') then
      raise exception '% can reach the marketplace', who;
    end if;
  end loop;
end $$;

rollback;
select 'ALL CHECKS PASSED' as result;
