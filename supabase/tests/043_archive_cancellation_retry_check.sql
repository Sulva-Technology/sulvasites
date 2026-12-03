begin;

create temp table archive_fixture as select gen_random_uuid() as first_site, gen_random_uuid() as second_site;
grant select on archive_fixture to service_role;
insert into public.sites (id, slug, template_key)
select id, 'archive-retry-' || id, 'template7' from archive_fixture,
  lateral unnest(array[first_site, second_site]) ids(id);
insert into public.site_subscriptions (site_id, status, paystack_subscription_code, archive_cancel_retry_at)
select first_site, 'archived', 'SUB_first', now() - interval '2 hours' from archive_fixture
union all select second_site, 'archived', 'SUB_second', now() - interval '1 hour' from archive_fixture;

set local role service_role;
do $$
declare
  fixture archive_fixture;
  selected_site uuid;
begin
  select * into strict fixture from archive_fixture;
  update public.site_subscriptions set archive_cancel_retry_at = now() + interval '1 hour'
  where site_id = fixture.first_site and status = 'archived' and paystack_subscription_code = 'SUB_first'
    and archive_cancel_retry_at <= now();
  if not found then raise exception 'The failed cancellation cannot be claimed'; end if;

  select site_id into selected_site from public.site_subscriptions
  where site_id in (fixture.first_site, fixture.second_site) and status = 'archived'
    and paystack_subscription_code is not null and archive_cancel_retry_at <= now()
  order by archive_cancel_retry_at, site_id limit 1;
  if selected_site is distinct from fixture.second_site then raise exception 'A failed cancellation starves the next site'; end if;

  update public.site_subscriptions set paystack_subscription_code = null
  where site_id = fixture.first_site and status = 'archived' and paystack_subscription_code = 'SUB_first';
  if not found then raise exception 'A confirmed cancellation cannot be cleared'; end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
