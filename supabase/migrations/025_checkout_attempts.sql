begin;

create table if not exists public.checkout_attempts (
  site_id uuid not null references public.sites(id) on delete cascade,
  intent uuid not null,
  fingerprint text not null,
  order_id uuid not null references public.orders(id) on delete cascade,
  lease uuid not null,
  lease_until timestamptz not null,
  authorization_url text,
  created_at timestamptz not null default now(),
  primary key (site_id, intent)
);

alter table public.checkout_attempts enable row level security;
revoke all on public.checkout_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.checkout_attempts to service_role;

create or replace function public.begin_shop_checkout(p_intent uuid, p_fingerprint text, p_lease uuid, p_order jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  site_id_value uuid := (p_order->>'p_site')::uuid;
  attempt public.checkout_attempts;
  existing_order public.orders;
  order_id_value uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('shop-checkout:' || site_id_value::text || ':' || p_intent::text, 0));
  select * into attempt from public.checkout_attempts where site_id = site_id_value and intent = p_intent;
  if found then
    if attempt.fingerprint <> p_fingerprint then return jsonb_build_object('state', 'changed'); end if;
    select * into strict existing_order from public.orders where id = attempt.order_id and site_id = site_id_value;
    if existing_order.status <> 'pending' or existing_order.paid_at is not null
       or attempt.created_at < now() - interval '24 hours' then
      return jsonb_build_object('state', 'ended', 'reference', existing_order.reference);
    end if;
    if attempt.authorization_url is not null then
      return jsonb_build_object('state', 'ready', 'reference', existing_order.reference, 'authorizationUrl', attempt.authorization_url);
    end if;
    if attempt.lease_until > now() then return jsonb_build_object('state', 'busy'); end if;
    update public.checkout_attempts set lease = p_lease, lease_until = now() + interval '45 seconds'
      where site_id = site_id_value and intent = p_intent;
    return jsonb_build_object('state', 'initialize', 'id', attempt.order_id, 'reference', existing_order.reference);
  end if;

  if p_order->>'p_payment_mode' = 'own_keys' then
    perform 1 from public.shop_settings where site_id = site_id_value and payment_mode = 'own_keys' for share;
    if not found then raise exception 'Card payments are not available.' using errcode = 'SP409'; end if;
    perform 1 from public.shop_payment_secrets where site_id = site_id_value
      and updated_at = (p_order->>'p_config_revision')::timestamptz;
    if not found then raise exception 'Payment settings changed. Try again.' using errcode = 'SP409'; end if;
  end if;

  order_id_value := public.create_order(
    site_id_value, p_order->>'p_reference', p_order->>'p_customer_name', p_order->>'p_customer_email',
    p_order->>'p_customer_phone', p_order->>'p_delivery_method', p_order->>'p_delivery_address', p_order->>'p_notes',
    (p_order->>'p_subtotal_kobo')::bigint, (p_order->>'p_delivery_kobo')::bigint, (p_order->>'p_total_kobo')::bigint,
    p_order->>'p_payment_mode', p_order->>'p_key_ref', p_order->'p_items'
  );
  insert into public.checkout_attempts(site_id, intent, fingerprint, order_id, lease, lease_until)
    values (site_id_value, p_intent, p_fingerprint, order_id_value, p_lease, now() + interval '45 seconds');
  return jsonb_build_object('state', 'initialize', 'id', order_id_value, 'reference', p_order->>'p_reference');
end;
$$;

revoke execute on function public.begin_shop_checkout(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.begin_shop_checkout(uuid, text, uuid, jsonb) to service_role;

commit;
