-- Aggregate only lifecycle transitions that the sweep can perform.
create function public.billing_sweep_overdue(p_now timestamptz, p_archive_after_days integer)
returns table (oldest_due_at timestamptz, missing_deadline_count bigint)
language sql stable
set search_path = ''
as $$
  with deadlines as (
    select
      case status
        when 'trialing' then trial_ends_at
        when 'past_due' then grace_ends_at
        when 'cancelling' then current_period_end
        when 'paused' then paused_at + (p_archive_after_days * interval '24 hours')
      end as due_at,
      status
    from public.site_subscriptions
    where status in ('trialing', 'past_due', 'cancelling', 'paused')
  )
  select min(due_at) filter (where due_at <= p_now),
    count(*) filter (where due_at is null and status <> 'paused')
  from deadlines;
$$;

revoke all on function public.billing_sweep_overdue(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.billing_sweep_overdue(timestamptz, integer) to service_role;
