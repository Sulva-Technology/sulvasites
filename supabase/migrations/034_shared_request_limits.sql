begin;

create table if not exists public.route_rate_windows (
  key text primary key,
  recent timestamptz[] not null default '{}',
  expires_at timestamptz not null default now()
);
create index if not exists route_rate_windows_expiry on public.route_rate_windows(expires_at);
alter table public.route_rate_windows enable row level security;
revoke all on public.route_rate_windows from public, anon, authenticated;
grant select, insert, update, delete on public.route_rate_windows to service_role;

create or replace function public.consume_route_limit(p_key text, p_limit integer, p_window_ms integer)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  seen timestamptz[];
  current_time_value timestamptz;
  window_size interval;
begin
  if p_limit is null or p_limit not between 1 and 10000 or p_window_ms is null
     or p_window_ms not between 1 and 86400000 or p_key is null or length(p_key) <> 64 then
    raise exception 'Invalid rate window.' using errcode = '22023';
  end if;
  window_size := p_window_ms * interval '1 millisecond';
  insert into public.route_rate_windows(key) values (p_key) on conflict do nothing;
  select recent into strict seen from public.route_rate_windows where key = p_key for update;
  current_time_value := clock_timestamp();
  select coalesce(array_agg(hit order by hit), '{}') into seen from unnest(seen) hit
    where hit > current_time_value - window_size;
  if cardinality(seen) >= p_limit then
    return greatest(1, ceil(extract(epoch from seen[1] + window_size - current_time_value))::integer);
  end if;
  update public.route_rate_windows set recent = array_append(seen, current_time_value),
    expires_at = current_time_value + window_size where key = p_key;
  return 0;
end;
$$;

create or replace function public.purge_route_limits()
returns void language sql security invoker set search_path = ''
as $$
  delete from public.route_rate_windows where key in (
    select key from public.route_rate_windows where expires_at < now()
    order by expires_at limit 10000 for update skip locked
  );
$$;
revoke execute on function public.consume_route_limit(text, integer, integer), public.purge_route_limits()
  from public, anon, authenticated;
grant execute on function public.consume_route_limit(text, integer, integer), public.purge_route_limits() to service_role;

commit;
