begin;

create temp table signup_fixture as select gen_random_uuid() as owner_id, gen_random_uuid() as seed;
grant select on signup_fixture to service_role;
insert into auth.users(id, email, aud, role)
select owner_id, owner_id || '@example.invalid', 'authenticated', 'authenticated' from signup_fixture;

set local role service_role;
do $$
declare
  fixture signup_fixture;
  config jsonb;
  signals jsonb;
  content jsonb := '{"profile":{"business_name":"Example shop"},"pages":{"home":{},"about":{},"contact":{}},"extraPages":[]}';
  completed jsonb;
  replay jsonb;
begin
  select * into strict fixture from signup_fixture;
  config := jsonb_build_object(
    'slug', 'signup-check-' || fixture.seed, 'template', 'template7', 'source', 'dashboard',
    'tier', 'commerce', 'interval', 'monthly', 'status', 'trialing', 'hourlyLimit', 5,
    'trialEndsAt', now() + interval '1 week', 'publish', true, 'enableShop', true, 'usedAi', false
  );
  signals := jsonb_build_object('email', fixture.owner_id || '@example.invalid', 'ip', fixture.seed::text, 'flags', '[]'::jsonb);
  begin
    perform public.complete_signup_build(fixture.owner_id, 'test-request', config, content #- '{pages,home}', signals);
    raise exception 'Incomplete content created a site' using errcode = 'XX000';
  exception when not_null_violation then null;
  end;
  if exists (select 1 from public.sites where slug = config->>'slug')
     or exists (select 1 from public.signup_signals where user_id = fixture.owner_id) then
    raise exception 'Failed signup left a live site or used up the trial';
  end if;

  completed := public.complete_signup_build(fixture.owner_id, 'test-request', config, content, signals);
  replay := public.complete_signup_build(fixture.owner_id, 'test-request', config, content, signals);
  if completed->>'reused' <> 'false' or replay->>'reused' <> 'true' or completed->>'siteId' <> replay->>'siteId'
     or (select count(*) from public.site_members where user_id = fixture.owner_id) <> 1
     or (select count(*) from public.signup_signals where user_id = fixture.owner_id) <> 1 then
    raise exception 'Retried signup returned or created a different site';
  end if;
  if not exists (select 1 from public.sites where id = (completed->>'siteId')::uuid and status = 'published') then
    raise exception 'Completed signup did not publish';
  end if;
  begin
    perform public.complete_signup_build(fixture.owner_id, 'other-request', config, content, signals);
    raise exception 'A second unpaid site was allowed' using errcode = 'XX000';
  exception when sqlstate 'SU409' then null;
  end;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
