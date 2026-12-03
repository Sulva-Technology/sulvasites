begin;

alter table public.site_subscriptions add column if not exists billing_swept_at timestamptz;
grant update (billing_swept_at) on public.site_subscriptions to service_role;
create index if not exists billing_sweep_pending_order on public.site_subscriptions(billing_swept_at asc nulls first, site_id)
  where status in ('trialing', 'past_due', 'cancelling', 'paused');

commit;
