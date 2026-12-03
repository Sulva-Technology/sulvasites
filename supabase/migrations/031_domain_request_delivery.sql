begin;

alter table public.domain_requests add column if not exists sales_notified_at timestamptz default now();
alter table public.domain_requests alter column sales_notified_at drop default;
alter table public.domain_requests add column if not exists sales_notify_after timestamptz not null default now();
grant select, insert, update on public.domain_requests to service_role;

create or replace function public.enqueue_domain_request(p_site uuid, p_user uuid, p_name text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  normalized text := lower(btrim(p_name));
  result public.domain_requests;
begin
  perform pg_advisory_xact_lock(hashtextextended('domain-request:' || p_site::text || ':' || normalized, 0));
  select * into result from public.domain_requests
    where site_id = p_site and lower(desired_name) = normalized and status <> 'rejected'
    order by created_at desc limit 1;
  if found then return jsonb_build_object('id', result.id, 'created', false); end if;
  insert into public.domain_requests(site_id, requested_by, desired_name)
    values (p_site, p_user, normalized) returning * into result;
  return jsonb_build_object('id', result.id, 'created', true);
end;
$$;
revoke execute on function public.enqueue_domain_request(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_domain_request(uuid, uuid, text) to service_role;

commit;
