begin;

create temp table logo_fixture as
select gen_random_uuid() as owner_id, gen_random_uuid() as site_id, gen_random_uuid() as no_profile;
grant select on logo_fixture to authenticated;
insert into auth.users(id, email, aud, role)
select owner_id, owner_id || '@example.invalid', 'authenticated', 'authenticated' from logo_fixture;
insert into public.sites(id, slug, template_key)
select id, 'logo-check-' || id, 'template7'
from logo_fixture, lateral unnest(array[site_id, no_profile]) ids(id);
insert into public.site_members(site_id, user_id, role)
select id, owner_id, 'owner' from logo_fixture, lateral unnest(array[site_id, no_profile]) ids(id);
delete from public.business_profiles where site_id = (select no_profile from logo_fixture);

set local role authenticated;
select set_config('request.jwt.claim.sub', owner_id::text, true) from logo_fixture;
do $$
declare
  fixture logo_fixture;
  asset jsonb;
begin
  select * into strict fixture from logo_fixture;
  asset := public.save_logo_asset(fixture.site_id, fixture.site_id || '/logo/logo.png', 'image/png', 100, 'logo.png');
  if not exists (select 1 from public.business_profiles where site_id = fixture.site_id and logo_asset_id = (asset->>'id')::uuid) then
    raise exception 'Logo asset was not linked';
  end if;
  begin
    perform public.save_logo_asset(fixture.no_profile, fixture.no_profile || '/logo/logo.png', 'image/png', 100, 'logo.png');
    raise exception 'Upload without a target profile succeeded' using errcode = 'XX000';
  exception when sqlstate 'P0001' then null;
  end;
  if exists (select 1 from public.assets where site_id = fixture.no_profile) then
    raise exception 'Failed metadata save left an orphaned asset row';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
