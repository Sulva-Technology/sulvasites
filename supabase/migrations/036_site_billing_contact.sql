begin;

alter table public.site_subscriptions add column if not exists billing_contact_id uuid references auth.users(id) on delete set null;
grant update (billing_contact_id) on public.site_subscriptions to service_role;

commit;
