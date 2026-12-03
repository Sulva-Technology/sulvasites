begin;

grant select, update (status) on public.sites to service_role;
grant select, update (suspended_by_billing) on public.site_subscriptions to service_role;

create or replace function public.restore_billing_suspension(p_site uuid)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  site_state public.site_status;
  subscription public.site_subscriptions;
  eligible boolean;
begin
  select status into site_state from public.sites where id = p_site for update;
  if not found then return false; end if;

  select * into subscription from public.site_subscriptions where site_id = p_site for update;
  if not found or not subscription.suspended_by_billing or subscription.blocked then return false; end if;
  eligible := case subscription.status
    when 'manual' then true
    when 'active' then true
    when 'trialing' then coalesce(subscription.trial_ends_at > now(), false)
    when 'past_due' then coalesce(subscription.grace_ends_at > now(), false)
    when 'cancelling' then coalesce(subscription.current_period_end > now(), false)
    else false
  end;
  if not eligible then return false; end if;

  if site_state = 'suspended' then
    update public.sites set status = 'published' where id = p_site;
  end if;
  update public.site_subscriptions set suspended_by_billing = false where site_id = p_site;
  return site_state = 'suspended';
end;
$$;

revoke execute on function public.restore_billing_suspension(uuid) from public, anon, authenticated;
grant execute on function public.restore_billing_suspension(uuid) to service_role;

commit;
