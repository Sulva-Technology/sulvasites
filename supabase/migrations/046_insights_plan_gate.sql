-- 046_insights_plan_gate.sql: run once in the Supabase SQL Editor, after 001-045. Safe to run again.
-- Visitor insights come with Business and Commerce. Starter sites whose subscription started before
-- 28 December 2026 (Lagos time) keep them. Sites without plan limits (no subscription row, or status
-- 'manual') and Sulvatech admins are unaffected. Visits are still recorded on every plan, so an
-- upgrade shows the last 90 days straight away.

-- Must match insightsIncluded() in src/lib/billing/planFeatures.ts.
create or replace function public.insights_included(p_site uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select s.status = 'manual' or s.tier <> 'starter' or s.created_at < timestamptz '2026-12-28T00:00:00+01:00'
      from public.site_subscriptions s where s.site_id = p_site
  ), true);
$$;
revoke all on function public.insights_included(uuid) from public, anon, authenticated;

-- Same as 011, plus the plan check after the role check.
create or replace function public.insights_overview(p_site uuid, p_days integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_tz constant text := 'Africa/Lagos';
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_from date;
  v_from_ts timestamptz;
  v_prev_ts timestamptz;
  v_prev_ok boolean;
  v_views bigint; v_visitors bigint; v_prev_views bigint := 0; v_prev_visitors bigint := 0;
  v_daily jsonb; v_pages jsonb; v_refs jsonb; v_devices jsonb;
  v_orders bigint; v_revenue bigint; v_prev_orders bigint; v_prev_revenue bigint;
  v_shop_daily jsonb; v_products jsonb;
  v_enq bigint; v_book bigint; v_unread bigint;
begin
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Invalid period.' using errcode = '22023';
  end if;
  -- can_edit_site() is NULL (not false) for non-members; coalesce so the guard fails closed.
  if p_site is null or not coalesce(public.can_edit_site(p_site), false) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if not coalesce(public.is_site_admin(p_site), false) and not public.insights_included(p_site) then
    raise exception 'Insights are not included in this plan.' using errcode = 'SI402';
  end if;

  v_from := v_today - (p_days - 1);
  v_from_ts := v_from::timestamp at time zone v_tz;
  v_prev_ts := (v_from - p_days)::timestamp at time zone v_tz;
  v_prev_ok := p_days * 2 <= 90;

  -- traffic totals
  select count(*), count(distinct visitor) into v_views, v_visitors
    from public.page_views where site_id = p_site and created_at >= v_from_ts;
  if v_prev_ok then
    select count(*), count(distinct visitor) into v_prev_views, v_prev_visitors
      from public.page_views where site_id = p_site and created_at >= v_prev_ts and created_at < v_from_ts;
  end if;

  -- daily series, gap-filled
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'views', coalesce(v.views, 0), 'visitors', coalesce(v.visitors, 0))
                            order by d.day), '[]'::jsonb)
    into v_daily
    from (select (v_from + i) as day from generate_series(0, p_days - 1) i) d
    left join (
      select (created_at at time zone v_tz)::date as day, count(*) as views, count(distinct visitor) as visitors
        from public.page_views where site_id = p_site and created_at >= v_from_ts group by 1
    ) v on v.day = d.day;

  select coalesce(jsonb_agg(t order by (t->>'views')::bigint desc, t->>'path'), '[]'::jsonb) into v_pages
    from (
      select jsonb_build_object('path', path, 'views', count(*), 'visitors', count(distinct visitor)) as t
        from public.page_views where site_id = p_site and created_at >= v_from_ts
        group by path order by count(*) desc, path limit 10
    ) x;

  select coalesce(jsonb_agg(t order by (t->>'views')::bigint desc, t->>'host'), '[]'::jsonb) into v_refs
    from (
      select jsonb_build_object('host', referrer_host, 'views', count(*)) as t
        from public.page_views where site_id = p_site and created_at >= v_from_ts and referrer_host is not null
        group by referrer_host order by count(*) desc, referrer_host limit 10
    ) x;

  select coalesce(jsonb_agg(jsonb_build_object('device', device, 'views', n) order by n desc, device), '[]'::jsonb) into v_devices
    from (select device, count(*) as n from public.page_views where site_id = p_site and created_at >= v_from_ts group by device) x;

  -- shop: paid orders (paid or fulfilled), by paid_at. Money is bigint kobo.
  select count(*), coalesce(sum(total_kobo), 0) into v_orders, v_revenue
    from public.orders where site_id = p_site and status in ('paid','fulfilled') and paid_at >= v_from_ts;
  select count(*), coalesce(sum(total_kobo), 0) into v_prev_orders, v_prev_revenue
    from public.orders where site_id = p_site and status in ('paid','fulfilled') and paid_at >= v_prev_ts and paid_at < v_from_ts;

  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(o.orders, 0), 'revenue_kobo', coalesce(o.revenue, 0))
                            order by d.day), '[]'::jsonb)
    into v_shop_daily
    from (select (v_from + i) as day from generate_series(0, p_days - 1) i) d
    left join (
      select (paid_at at time zone v_tz)::date as day, count(*) as orders, sum(total_kobo) as revenue
        from public.orders where site_id = p_site and status in ('paid','fulfilled') and paid_at >= v_from_ts group by 1
    ) o on o.day = d.day;

  select coalesce(jsonb_agg(t order by (t->>'revenue_kobo')::bigint desc, t->>'name'), '[]'::jsonb) into v_products
    from (
      select jsonb_build_object('name', oi.name, 'quantity', sum(oi.quantity), 'revenue_kobo', sum(oi.line_total_kobo)) as t
        from public.order_items oi
        join public.orders o on o.id = oi.order_id and o.site_id = oi.site_id
        where o.site_id = p_site and o.status in ('paid','fulfilled') and o.paid_at >= v_from_ts
        group by oi.name order by sum(oi.line_total_kobo) desc, oi.name limit 5
    ) x;

  -- inbox
  select count(*) filter (where kind = 'enquiry'), count(*) filter (where kind = 'booking') into v_enq, v_book
    from public.inbox_messages where site_id = p_site and not is_spam and created_at >= v_from_ts;
  select count(*) into v_unread
    from public.inbox_messages where site_id = p_site and not is_spam and status = 'new';

  return jsonb_build_object(
    'days', p_days,
    'totals', jsonb_build_object('views', v_views, 'visitors', v_visitors,
                                 'prev_views', v_prev_views, 'prev_visitors', v_prev_visitors),
    'daily', v_daily,
    'top_pages', v_pages,
    'top_referrers', v_refs,
    'devices', v_devices,
    'shop', jsonb_build_object('orders', v_orders, 'revenue_kobo', v_revenue,
                               'prev_orders', v_prev_orders, 'prev_revenue_kobo', v_prev_revenue,
                               'daily', v_shop_daily, 'top_products', v_products),
    'inbox', jsonb_build_object('enquiries', v_enq, 'bookings', v_book, 'unread', v_unread)
  );
end $$;

revoke execute on function public.insights_overview(uuid, integer) from public, anon;
grant execute on function public.insights_overview(uuid, integer) to authenticated;
