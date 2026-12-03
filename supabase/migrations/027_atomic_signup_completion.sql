begin;

create table if not exists public.signup_build_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null,
  site_id uuid not null references public.sites(id) on delete cascade,
  used_ai boolean not null,
  trial boolean not null,
  warnings text[] not null default '{}',
  primary key (user_id, request_key)
);
alter table public.signup_build_receipts enable row level security;
revoke all on public.signup_build_receipts from public, anon, authenticated;
grant select, insert on public.signup_build_receipts to service_role;
grant select, insert on public.sites, public.site_members, public.site_subscriptions, public.signup_signals to service_role;
grant select, update on public.business_profiles, public.pages to service_role;
grant insert on public.extra_pages, public.shop_settings to service_role;
grant update (status) on public.sites to service_role;

create or replace function public.complete_signup_build(
  p_user uuid, p_request text, p_config jsonb, p_build jsonb, p_signal jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  receipt public.signup_build_receipts;
  site_id_value uuid;
  slug_base text := p_config->>'slug';
  slug_value text;
  template text := p_config->>'template';
  subscription_status text := p_config->>'status';
  warnings_value text[] := array(select jsonb_array_elements_text(coalesce(p_config->'warnings', '[]')));
  profile_value jsonb := p_build->'profile';
  page_status public.publish_status := 'published';
  page_key_value public.page_key;
  published_time timestamptz := transaction_timestamp();
begin
  perform pg_advisory_xact_lock(hashtextextended('signup-owner:' || p_user::text, 0));
  select * into receipt from public.signup_build_receipts where user_id = p_user and request_key = p_request;
  if found then
    select slug into strict slug_value from public.sites where id = receipt.site_id;
    return jsonb_build_object('siteId', receipt.site_id, 'slug', slug_value, 'trial', receipt.trial,
      'usedAi', receipt.used_ai, 'reused', true, 'warnings', receipt.warnings);
  end if;

  if subscription_status <> 'manual' and exists (
    select 1 from public.site_members m join public.site_subscriptions s using (site_id)
    where m.user_id = p_user and m.role = 'owner' and s.status in ('trialing', 'past_due', 'paused')
  ) then
    raise exception 'Activate your current site before adding another site.' using errcode = 'SU409';
  end if;

  if subscription_status = 'trialing' then
    if exists (select 1 from public.site_members where user_id = p_user and role = 'owner') then
      raise exception 'Your account changed. Try again to create your site.' using errcode = 'SU409';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('signup-email:' || (p_signal->>'email'), 0));
    perform pg_advisory_xact_lock(hashtextextended('signup-ip:' || (p_signal->>'ip'), 0));
    if exists (select 1 from public.signup_signals where normalized_email = p_signal->>'email') then
      raise exception 'This email has already used its free trial.' using errcode = 'SU409';
    end if;
    if (select count(*) from public.signup_signals where ip_hash = p_signal->>'ip' and created_at > now() - interval '1 hour')
       >= (p_config->>'hourlyLimit')::integer then
      raise exception 'Too many new sites from this network. Try again in an hour.' using errcode = 'SU429';
    end if;
  end if;

  for attempt in 1..8 loop
    slug_value := case when attempt = 1 then slug_base else slug_base || '-' || attempt end;
    insert into public.sites(slug, template_key, created_via) values (slug_value, template, p_config->>'source')
      on conflict (slug) do nothing returning id into site_id_value;
    exit when site_id_value is not null;
  end loop;
  if site_id_value is null then raise exception 'Could not allocate a site URL.' using errcode = 'P0001'; end if;

  insert into public.site_members(site_id, user_id, role) values (site_id_value, p_user, 'owner');
  insert into public.site_subscriptions(site_id, owner_id, tier, interval, status, trial_ends_at, paused_at, flagged)
    values (site_id_value, p_user, p_config->>'tier', p_config->>'interval', subscription_status,
      (p_config->>'trialEndsAt')::timestamptz, (p_config->>'pausedAt')::timestamptz, p_config->>'flagged');
  if subscription_status = 'trialing' then
    insert into public.signup_signals(user_id, site_id, normalized_email, phone_e164, device_hash, ip_hash, business_key, flags)
      values (p_user, site_id_value, p_signal->>'email', p_signal->>'phone', p_signal->>'device', p_signal->>'ip',
        p_signal->>'business', array(select jsonb_array_elements_text(p_signal->'flags')));
  end if;

  update public.business_profiles set business_name = profile_value->>'business_name', tagline = profile_value->>'tagline',
    description = profile_value->>'description', address = profile_value->>'address', phone = profile_value->>'phone',
    email = profile_value->>'email', whatsapp = profile_value->>'whatsapp',
    socials = coalesce(profile_value->'socials', '{}'::jsonb), theme_colors = p_build->'themeColors'
    where site_id = site_id_value;
  if not found then raise exception 'The business profile could not be saved.' using errcode = 'P0001'; end if;

  foreach page_key_value in array array['home','about','contact']::public.page_key[] loop
    update public.pages set data = p_build->'pages'->page_key_value::text, status = page_status, published_at = published_time
      where site_id = site_id_value and key = page_key_value;
    if not found then raise exception 'A required page could not be saved.' using errcode = 'P0001'; end if;
  end loop;
  insert into public.extra_pages(site_id, key, data, status, published_at)
    select site_id_value, extra.key, extra.data, page_status, published_time
    from jsonb_to_recordset(p_build->'extraPages') extra(key text, data jsonb);
  if (p_config->>'enableShop')::boolean then
    insert into public.shop_settings(site_id, enabled) values (site_id_value, true) on conflict (site_id) do nothing;
  end if;
  if (p_config->>'publish')::boolean then
    update public.sites set status = 'published' where id = site_id_value;
  end if;

  insert into public.signup_build_receipts(user_id, request_key, site_id, used_ai, trial, warnings)
    values (p_user, p_request, site_id_value, (p_config->>'usedAi')::boolean, subscription_status = 'trialing', warnings_value);
  return jsonb_build_object('siteId', site_id_value, 'slug', slug_value, 'trial', subscription_status = 'trialing',
    'usedAi', (p_config->>'usedAi')::boolean, 'reused', false, 'warnings', warnings_value);
end;
$$;

revoke execute on function public.complete_signup_build(uuid, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.complete_signup_build(uuid, text, jsonb, jsonb, jsonb) to service_role;

commit;
