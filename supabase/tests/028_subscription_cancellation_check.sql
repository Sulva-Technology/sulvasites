begin;

create temp table cancel_fixture as
select gen_random_uuid() as normal, gen_random_uuid() as changed, gen_random_uuid() as lease_id;
grant select on cancel_fixture to service_role;
insert into public.sites(id, slug, template_key)
select id, 'cancellation-check-' || id, 'template7'
from cancel_fixture, lateral unnest(array[normal, changed]) ids(id);
insert into public.site_subscriptions(site_id, status, paystack_subscription_code)
select normal, 'active', 'SUB_original_' || normal from cancel_fixture
union all select changed, 'active', 'SUB_replacement_' || changed from cancel_fixture;
insert into public.subscription_cancellations(subscription_code, site_id, email_token, lease_id)
select 'SUB_original_' || normal, normal, 'test-token', lease_id from cancel_fixture
union all select 'SUB_old_' || changed, changed, 'test-token', lease_id from cancel_fixture;

set local role service_role;
do $$
declare fixture cancel_fixture;
begin
  select * into strict fixture from cancel_fixture;
  if public.finish_subscription_cancellation('SUB_original_' || fixture.normal, gen_random_uuid())
     or not public.finish_subscription_cancellation('SUB_original_' || fixture.normal, fixture.lease_id)
     or not public.finish_subscription_cancellation('SUB_old_' || fixture.changed, fixture.lease_id) then
    raise exception 'Cancellation completion did not honor the claimed lease';
  end if;
  if not exists (select 1 from public.site_subscriptions where site_id = fixture.normal and status = 'cancelling')
     or not exists (select 1 from public.site_subscriptions where site_id = fixture.changed and status = 'active') then
    raise exception 'Cancellation overwrote a replacement plan or did not update the matching plan';
  end if;
  if exists (select 1 from public.subscription_cancellations where site_id in (fixture.normal, fixture.changed)
             and (completed_at is null or email_token is not null)) then
    raise exception 'Completion did not record success and erase the saved token';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
