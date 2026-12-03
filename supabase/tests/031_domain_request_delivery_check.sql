begin;

create temp table domain_fixture as select gen_random_uuid() as site_id, gen_random_uuid() as seed;
grant select on domain_fixture to service_role;
insert into public.sites(id, slug, template_key)
select site_id, 'domain-check-' || seed, 'template7' from domain_fixture;

set local role service_role;
do $$
declare
  target_site uuid;
  first_request jsonb;
  second_request jsonb;
begin
  select site_id into strict target_site from domain_fixture;
  first_request := public.enqueue_domain_request(target_site, null, ' EXAMPLE.COM ');
  second_request := public.enqueue_domain_request(target_site, null, 'example.com');
  if first_request->>'created' <> 'true' or second_request->>'created' <> 'false'
     or first_request->>'id' <> second_request->>'id'
     or not exists (select 1 from public.domain_requests where site_id = target_site
       and desired_name = 'example.com' and sales_notified_at is null) then
    raise exception 'Domain request was not stored once with a pending notification';
  end if;
  update public.domain_requests set status = 'rejected' where id = (first_request->>'id')::uuid;
  second_request := public.enqueue_domain_request(target_site, null, 'example.com');
  if second_request->>'created' <> 'true' or first_request->>'id' = second_request->>'id' then
    raise exception 'A rejected request blocked a new request';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
