begin;

create temp table publish_fixture as
select gen_random_uuid() as owner_id, gen_random_uuid() as outsider_id,
       gen_random_uuid() as admin_id, gen_random_uuid() as site_id,
       gen_random_uuid() as extra_id;
grant select on publish_fixture to anon, authenticated;

insert into auth.users (id, email, aud, role)
select id, id || '@example.invalid', 'authenticated', 'authenticated'
from publish_fixture, lateral unnest(array[owner_id, outsider_id, admin_id]) as ids(id);
insert into public.admin_users(user_id) select admin_id from publish_fixture;
insert into public.sites(id, slug, template_key, status, created_by)
select site_id, 'draft-check-' || site_id, 'template1', 'published', admin_id from publish_fixture;
insert into public.site_members(site_id, user_id, role)
select site_id, owner_id, 'owner' from publish_fixture;
update public.pages set status = 'published', data = '{"version":"live"}', published_at = now()
where site_id = (select site_id from publish_fixture);
insert into public.extra_pages(id, site_id, key, status, data, published_at)
select extra_id, site_id, 'draft-check-extra', 'published', '{"version":"live"}', now() from publish_fixture;

set local role authenticated;
select set_config('request.jwt.claim.sub', owner_id::text, true) from publish_fixture;
select public.save_page_draft(id, false, updated_at, '{"version":"draft-core"}')
from public.pages where site_id = (select site_id from publish_fixture) and key = 'home';
select public.save_page_draft(id, true, updated_at, '{"version":"draft-extra"}')
from public.extra_pages where id = (select extra_id from publish_fixture);
do $$
declare page_id_value uuid;
begin
  select id into strict page_id_value from public.pages
    where site_id = (select site_id from publish_fixture) and key = 'home';
  if not exists (select 1 from public.pages_drafts where page_id = page_id_value and data->>'version' = 'draft-core')
     or not exists (select 1 from public.extra_pages_drafts where page_id = (select extra_id from publish_fixture) and data->>'version' = 'draft-extra') then
    raise exception 'Owner could not read saved drafts';
  end if;
  begin
    perform public.save_page_draft(page_id_value, false, '2000-01-01', '{"version":"stale"}');
    raise exception 'Stale save succeeded' using errcode = 'XX000';
  exception when sqlstate 'P0001' then null;
  end;
  begin
    perform public.set_site_publication((select site_id from publish_fixture), false);
    raise exception 'An owner bypassed the whole-site admin guard' using errcode = 'XX000';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', outsider_id::text, true) from publish_fixture;
do $$
begin
  if exists (select 1 from public.pages_drafts) or exists (select 1 from public.extra_pages_drafts) then
    raise exception 'An unrelated account can read private drafts';
  end if;
  if not exists (select 1 from public.pages where site_id = (select site_id from publish_fixture) and key = 'home' and data->>'version' = 'live')
     or not exists (select 1 from public.extra_pages where id = (select extra_id from publish_fixture) and data->>'version' = 'live') then
    raise exception 'Draft save changed the public version';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if has_table_privilege(current_user, 'public.pages_drafts', 'select')
     or has_table_privilege(current_user, 'public.extra_pages_drafts', 'select')
     or has_function_privilege(current_user, 'public.save_page_draft(uuid,boolean,timestamptz,jsonb)', 'execute') then
    raise exception 'Anonymous users have access to draft storage';
  end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', admin_id::text, true) from publish_fixture;
select public.set_site_publication(site_id, true) from publish_fixture;
do $$
begin
  if not exists (select 1 from public.pages where site_id = (select site_id from publish_fixture) and key = 'home' and data->>'version' = 'draft-core')
     or not exists (select 1 from public.extra_pages where id = (select extra_id from publish_fixture) and data->>'version' = 'draft-extra') then
    raise exception 'Whole-site publish did not promote both drafts';
  end if;
  if exists (select 1 from public.pages_drafts where page_id in (select id from public.pages where site_id = (select site_id from publish_fixture)))
     or exists (select 1 from public.extra_pages_drafts where page_id = (select extra_id from publish_fixture)) then
    raise exception 'Published drafts were not cleared';
  end if;
  begin
    delete from public.pages where site_id = (select site_id from publish_fixture) and key = 'contact';
    perform public.set_site_publication((select site_id from publish_fixture), false);
    raise exception 'Unpublish succeeded with missing core page' using errcode = 'XX000';
  exception when sqlstate 'P0001' then null;
  end;
  if not exists (select 1 from public.sites where id = (select site_id from publish_fixture) and status = 'published')
     or (select count(*) from public.pages where site_id = (select site_id from publish_fixture) and status = 'published') <> 3 then
    raise exception 'Failed unpublish partly committed';
  end if;
end;
$$;
select public.set_site_publication(site_id, false) from publish_fixture;

reset role;
set local role anon;
do $$
begin
  if exists (select 1 from public.pages where site_id = (select site_id from publish_fixture))
     or exists (select 1 from public.extra_pages where id = (select extra_id from publish_fixture)) then
    raise exception 'Pages from the unpublished site are still publicly readable';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
