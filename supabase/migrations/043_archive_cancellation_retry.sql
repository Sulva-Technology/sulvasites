alter table public.site_subscriptions
  add column archive_cancel_retry_at timestamptz not null default '-infinity';

grant update (archive_cancel_retry_at) on public.site_subscriptions to service_role;

create index archived_subscription_cancellations_due_idx
  on public.site_subscriptions (archive_cancel_retry_at, site_id)
  where status = 'archived' and paystack_subscription_code is not null;
