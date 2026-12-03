begin;

create temp table pagination_fixture as
select gen_random_uuid() as owner_id, gen_random_uuid() as own_site, gen_random_uuid() as other_site;
grant select on pagination_fixture to authenticated;
insert into auth.users(id, email, aud, role)
select owner_id, owner_id || '@example.invalid', 'authenticated', 'authenticated' from pagination_fixture;
insert into public.sites(id, slug, template_key)
select id, 'pagination-check-' || id, 'template7'
from pagination_fixture, lateral unnest(array[own_site, other_site]) ids(id);
insert into public.site_members(site_id, user_id, role)
select own_site, owner_id, 'owner' from pagination_fixture;
insert into public.orders(site_id, reference, customer_name, customer_email, customer_phone, delivery_method,
  subtotal_kobo, delivery_kobo, total_kobo, created_at, amount_mismatch)
select own_site, own_site || '-' || number, case when number = 1 then 'Buyer 100%' else 'Buyer' end,
  'buyer@example.invalid', '08000000000', 'pickup', 100, 0, 100, now() - (400 - number) * interval '1 day', number = 1
from pagination_fixture cross join generate_series(1, 400) numbers(number);
insert into public.inbox_messages(site_id, kind, name, email, message, extra, created_at)
select own_site, 'enquiry', 'Buyer', 'buyer@example.invalid', 'Enquiry',
  case when number = 1 then '{"request":"literal 100%"}'::jsonb else '{}'::jsonb end,
  now() - (400 - number) * interval '1 day'
from pagination_fixture cross join generate_series(1, 400) numbers(number);
insert into public.inbox_messages(site_id, kind, name, email)
select other_site, 'enquiry', 'Different shop', 'buyer@example.invalid' from pagination_fixture;

set local role authenticated;
select set_config('request.jwt.claim.sub', owner_id::text, true) from pagination_fixture;
do $$
declare fixture pagination_fixture;
begin
  select * into strict fixture from pagination_fixture;
  if (select count(*) from public.shop_order_page(fixture.own_site, 'all', '100%', 0, 51)) <> 1
     or (select count(*) from public.shop_order_page(fixture.own_site, 'attention', '', 0, 51)) <> 1
     or (select count(*) from public.shop_order_page(fixture.own_site, 'all', '', 350, 51)) <> 50 then
    raise exception 'Older orders were not reachable through search, attention, and pagination';
  end if;
  if (select count(*) from public.site_inbox_page(fixture.own_site, 'open', 'all', '100%', 0, 51)) <> 1
     or (select count(*) from public.site_inbox_page(fixture.own_site, 'open', 'all', '', 350, 51)) <> 50
     or exists (select 1 from public.site_inbox_page(fixture.other_site, 'all', 'all', '', 0, 51)) then
    raise exception 'Inbox search, pagination, or tenant isolation failed';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
