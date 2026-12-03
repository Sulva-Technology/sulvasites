begin;

create table if not exists public.subscription_cancellations (
  subscription_code text primary key,
  site_id uuid not null references public.sites(id) on delete cascade,
  email_token text,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  completed_at timestamptz
);
alter table public.subscription_cancellations enable row level security;
revoke all on public.subscription_cancellations from public, anon, authenticated;
grant select, insert, update on public.subscription_cancellations to service_role;
grant update (status, grace_ends_at) on public.site_subscriptions to service_role;

create or replace function public.finish_subscription_cancellation(p_code text, p_lease uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare site_id_value uuid;
begin
  update public.subscription_cancellations set completed_at = clock_timestamp(), email_token = null, lease_id = null
    where subscription_code = p_code and lease_id = p_lease and completed_at is null
    returning site_id into site_id_value;
  if not found then return false; end if;

  update public.site_subscriptions set status = 'cancelling', grace_ends_at = null
    where site_id = site_id_value and paystack_subscription_code = p_code and status in ('active', 'past_due');
  return true;
end;
$$;
revoke execute on function public.finish_subscription_cancellation(text, uuid) from public, anon, authenticated;
grant execute on function public.finish_subscription_cancellation(text, uuid) to service_role;

commit;
