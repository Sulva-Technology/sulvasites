begin;

alter table public.shop_payment_secrets add column if not exists key_removal_requested_at timestamptz;

create or replace function public.read_shop_payment_config(p_site uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'payment_mode', settings.payment_mode, 'public_key', settings.paystack_public_key,
    'subaccount', secrets.subaccount_code, 'ciphertext', secrets.secret_key_ciphertext, 'revision', secrets.updated_at
  )
  from (select p_site as id) target
  left join public.shop_settings settings on settings.site_id = target.id
  left join public.shop_payment_secrets secrets on secrets.site_id = target.id;
$$;

create or replace function public.write_shop_payment_config(p_site uuid, p_settings jsonb, p_secrets jsonb, p_remove boolean)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  settings public.shop_settings;
  secrets public.shop_payment_secrets;
  retain_keys boolean := false;
begin
  insert into public.shop_settings(site_id) values (p_site) on conflict (site_id) do nothing;
  select * into strict settings from public.shop_settings where site_id = p_site for update;

  if p_remove or coalesce(p_secrets ? 'secret_key_ciphertext', false) then
    select exists (
      select 1 from public.orders where site_id = p_site and payment_mode = 'own_keys' and status = 'pending'
        and created_at >= now() - interval '24 hours'
    ) into retain_keys;
    if not p_remove and retain_keys then
      raise exception 'Wait for pending card payments before replacing the keys.' using errcode = 'SP409';
    end if;
  end if;
  if p_remove then
    update public.shop_settings set paystack_public_key = null,
      payment_mode = case when payment_mode = 'own_keys' then null else payment_mode end where site_id = p_site;
    if not retain_keys then
      update public.shop_payment_secrets set secret_key_ciphertext = null, secret_key_last4 = null,
        key_removal_requested_at = null, updated_at = clock_timestamp() where site_id = p_site;
    else
      update public.shop_payment_secrets set key_removal_requested_at = coalesce(key_removal_requested_at, now())
        where site_id = p_site;
    end if;
    return retain_keys;
  end if;

  if p_secrets is not null then
    secrets := jsonb_populate_record(null::public.shop_payment_secrets, p_secrets);
    insert into public.shop_payment_secrets(site_id, subaccount_code, settlement_bank, account_last4, secret_key_ciphertext, secret_key_last4)
      values (p_site, secrets.subaccount_code, secrets.settlement_bank, secrets.account_last4,
        secrets.secret_key_ciphertext, secrets.secret_key_last4)
    on conflict (site_id) do update set
      subaccount_code = case when p_secrets ? 'subaccount_code' then excluded.subaccount_code else shop_payment_secrets.subaccount_code end,
      settlement_bank = case when p_secrets ? 'settlement_bank' then excluded.settlement_bank else shop_payment_secrets.settlement_bank end,
      account_last4 = case when p_secrets ? 'account_last4' then excluded.account_last4 else shop_payment_secrets.account_last4 end,
      secret_key_ciphertext = case when p_secrets ? 'secret_key_ciphertext' then excluded.secret_key_ciphertext else shop_payment_secrets.secret_key_ciphertext end,
      secret_key_last4 = case when p_secrets ? 'secret_key_last4' then excluded.secret_key_last4 else shop_payment_secrets.secret_key_last4 end,
      key_removal_requested_at = case when p_secrets ? 'secret_key_ciphertext' then null else shop_payment_secrets.key_removal_requested_at end,
      updated_at = clock_timestamp();
  end if;
  update public.shop_settings set
    payment_mode = case when p_settings ? 'payment_mode' then p_settings->>'payment_mode' else settings.payment_mode end,
    paystack_public_key = case when p_settings ? 'paystack_public_key' then p_settings->>'paystack_public_key' else settings.paystack_public_key end,
    platform_fee_bps = case when p_settings ? 'platform_fee_bps' then (p_settings->>'platform_fee_bps')::integer else settings.platform_fee_bps end
    where site_id = p_site;
  return false;
end;
$$;

create or replace function public.purge_drained_shop_keys()
returns integer language plpgsql security invoker set search_path = ''
as $$
declare changed_count integer;
begin
  with drained as (
    select settings.site_id from public.shop_settings settings
    join public.shop_payment_secrets secrets using (site_id)
    where secrets.key_removal_requested_at is not null and settings.payment_mode is distinct from 'own_keys'
      and not exists (select 1 from public.orders o where o.site_id = settings.site_id and o.payment_mode = 'own_keys'
        and o.status = 'pending' and o.created_at >= now() - interval '24 hours')
    order by secrets.key_removal_requested_at limit 25 for update of settings skip locked
  )
  update public.shop_payment_secrets secrets set secret_key_ciphertext = null, secret_key_last4 = null,
    key_removal_requested_at = null, updated_at = clock_timestamp() from drained
  where secrets.site_id = drained.site_id;
  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

revoke execute on function public.read_shop_payment_config(uuid), public.write_shop_payment_config(uuid,jsonb,jsonb,boolean)
  from public, anon, authenticated;
grant execute on function public.read_shop_payment_config(uuid), public.write_shop_payment_config(uuid,jsonb,jsonb,boolean) to service_role;
revoke execute on function public.purge_drained_shop_keys() from public, anon, authenticated;
grant execute on function public.purge_drained_shop_keys() to service_role;

commit;
