-- Checks migration 049. Everything is rolled back.
begin;

create temp table u_fix as select gen_random_uuid() site;
grant select on u_fix to service_role, authenticated, anon;
insert into public.sites(id, slug, template_key, status) select site, 'unmet-' || site, 't1', 'published'::public.site_status from u_fix;

set local role service_role;
do $$
begin
  insert into public.ai_unmet_requests(site_id, channel, reason, request, reply) select site, 'dashboard', 'cannot', 'Change my web address', 'Message support' from u_fix;
  if (select count(*) from public.ai_unmet_requests where site_id = (select site from u_fix)) <> 1 then raise exception 'The server cannot read what it saved'; end if;
  begin
    insert into public.ai_unmet_requests(site_id, channel, reason, request) select site, 'dashboard', 'other', 'x' from u_fix;
    raise exception 'An unknown reason was accepted' using errcode = 'XX000';
  exception when check_violation then null; end;
end $$;

-- Owners and visitors can neither read nor write it.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set local role %I', r);
    begin
      perform 1 from public.ai_unmet_requests;
      raise exception '% can read the requests', r using errcode = 'XX000';
    exception when insufficient_privilege then null; end;
    begin
      insert into public.ai_unmet_requests(site_id, channel, reason, request) select site, 'dashboard', 'cannot', 'x' from u_fix;
      raise exception '% can write requests', r using errcode = 'XX000';
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
end $$;

-- Deleting a site deletes its requests.
delete from public.sites where id = (select site from u_fix);
do $$
begin
  if exists (select 1 from public.ai_unmet_requests where site_id = (select site from u_fix)) then raise exception 'Requests outlived their site'; end if;
end $$;

rollback;
