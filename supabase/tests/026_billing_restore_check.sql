begin;

create temp table restore_fixture as
select gen_random_uuid() as eligible, gen_random_uuid() as blocked, gen_random_uuid() as manual_hold,
       gen_random_uuid() as expired, gen_random_uuid() as draft;
grant select on restore_fixture to service_role;

insert into public.sites(id, slug, template_key, status)
select id, 'restore-check-' || id, 'template7', case when id = draft then 'draft'::public.site_status else 'suspended'::public.site_status end
from restore_fixture, lateral unnest(array[eligible, blocked, manual_hold, expired, draft]) ids(id);
insert into public.site_subscriptions(site_id, tier, status, blocked, suspended_by_billing, current_period_end)
select id, 'commerce', case when id = expired then 'cancelling' else 'active' end,
  id = blocked, id <> manual_hold, now() - interval '1 day'
from restore_fixture, lateral unnest(array[eligible, blocked, manual_hold, expired, draft]) ids(id);

set local role service_role;
do $$
declare fixture restore_fixture;
begin
  select * into strict fixture from restore_fixture;
  if not public.restore_billing_suspension(fixture.eligible) then
    raise exception 'Eligible site was not restored';
  end if;
  if public.restore_billing_suspension(fixture.eligible) or public.restore_billing_suspension(fixture.blocked)
     or public.restore_billing_suspension(fixture.manual_hold) or public.restore_billing_suspension(fixture.expired)
     or public.restore_billing_suspension(fixture.draft) then
    raise exception 'An already restored or ineligible site was published';
  end if;
  if not exists (select 1 from public.sites where id = fixture.eligible and status = 'published')
     or exists (select 1 from public.site_subscriptions where site_id = fixture.eligible and suspended_by_billing) then
    raise exception 'Site and billing flag did not change together';
  end if;
  if (select count(*) from public.sites where id in (fixture.blocked, fixture.manual_hold, fixture.expired) and status = 'suspended') <> 3
     or not exists (select 1 from public.sites where id = fixture.draft and status = 'draft') then
    raise exception 'Recovery changed an ineligible site status';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
