-- 048_marketplace.sql: run once in the Supabase SQL Editor, after 001-047. Safe to run again.
-- Groundwork for the marketplace: shoppers search for a product or service and open the client's own website.
-- Nothing here is public. Only the server (service role) can read or write it.
--
-- 1. marketplace_listings: each business's city and category, whether the owner agreed to be listed, and
--    whether Sulvatech has checked the business. City and category values come from src/lib/marketplace/places.ts.
-- 2. orders.source: 'marketplace' when the shopper came from there.
-- 3. marketplace_sellers, marketplace_search() and marketplace_overview(): what the team's pages read.
begin;

create table if not exists public.marketplace_listings (
  site_id uuid primary key references public.sites(id) on delete cascade,
  city text check (city ~ '^[a-z][a-z-]{1,39}$'),
  category text check (category ~ '^[a-z][a-z-]{1,39}$'),
  opted_in_at timestamptz,
  opted_in_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  -- The name that was checked. A business that is renamed goes back to waiting.
  verified_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketplace_listing_complete check (opted_in_at is null or (city is not null and category is not null)),
  constraint marketplace_verified_name check ((verified_at is null) = (verified_name is null))
);
create index if not exists marketplace_listings_place_idx on public.marketplace_listings(city, category) where opted_in_at is not null;

drop trigger if exists marketplace_listings_updated_at on public.marketplace_listings;
create trigger marketplace_listings_updated_at before update on public.marketplace_listings
  for each row execute function public.set_updated_at();

alter table public.marketplace_listings enable row level security;
revoke all on table public.marketplace_listings from public, anon, authenticated;
grant select, insert, update, delete on table public.marketplace_listings to service_role;

alter table public.orders add column if not exists source text;
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source = 'marketplace');
create index if not exists orders_marketplace_idx on public.orders(created_at) where source = 'marketplace';
create index if not exists page_views_marketplace_idx on public.page_views(created_at) where referrer_host = 'marketplace';

-- ---------------------------------------------------------------------------
-- Every business with a listing row, and whether shoppers may see it.
-- listed = agreed + checked + published + on a live plan that is not a free trial.
-- ---------------------------------------------------------------------------
create or replace view public.marketplace_sellers with (security_invoker = true) as
select
  l.site_id, s.slug, s.template_key, p.business_name, l.city, l.category, l.opted_in_at,
  l.verified_at is not null and l.verified_name = btrim(p.business_name) as verified,
  l.verified_at is not null and l.verified_name <> btrim(p.business_name) as renamed,
  s.status = 'published' as published,
  coalesce(b.status, 'manual') as billing,
  coalesce(b.live, true) as live,
  l.opted_in_at is not null and l.verified_at is not null and l.verified_name = btrim(p.business_name)
    and s.status = 'published' and coalesce(b.live, true) and coalesce(b.status, 'manual') <> 'trialing' as listed
from public.marketplace_listings l
join public.sites s on s.id = l.site_id
join public.business_profiles p on p.site_id = l.site_id
left join lateral public.site_billing_state(l.site_id) b on true;
-- 019 names only visitors and signed-in people; the server asks too, through the view above.
grant execute on function public.site_billing_state(uuid) to service_role;
revoke all on public.marketplace_sellers from public, anon, authenticated;
grant select on public.marketplace_sellers to service_role;

-- Saves the owner's choices. A new city or category has to be checked again.
create or replace function public.save_marketplace_listing(p_site uuid, p_city text, p_category text, p_join boolean, p_user uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into public.marketplace_listings as l (site_id, city, category, opted_in_at, opted_in_by)
    values (p_site, p_city, p_category, case when p_join then now() end, case when p_join then p_user end)
  on conflict (site_id) do update set
    city = excluded.city,
    category = excluded.category,
    opted_in_at = case when p_join then coalesce(l.opted_in_at, now()) end,
    opted_in_by = case when p_join then coalesce(l.opted_in_by, p_user) end,
    verified_at = case when (l.city, l.category) is not distinct from (excluded.city, excluded.category) then l.verified_at end,
    verified_by = case when (l.city, l.category) is not distinct from (excluded.city, excluded.category) then l.verified_by end,
    verified_name = case when (l.city, l.category) is not distinct from (excluded.city, excluded.category) then l.verified_name end;
$$;

-- Records a check, or takes it back. p_name, p_city and p_category are what the admin was looking at:
-- if the owner changed any of them meanwhile, nothing is saved and this returns false.
create or replace function public.verify_marketplace_listing(
  p_site uuid, p_admin uuid, p_ok boolean, p_name text, p_city text, p_category text
) returns boolean language sql security invoker set search_path = '' as $$
  with changed as (
    update public.marketplace_listings l set
      verified_at = case when p_ok then now() end,
      verified_by = case when p_ok then p_admin end,
      verified_name = case when p_ok then btrim(p.business_name) end
    from public.business_profiles p
    where l.site_id = p_site and p.site_id = p_site
      and (not p_ok or (l.opted_in_at is not null and btrim(p.business_name) = btrim(p_name)
        and l.city = p_city and l.category = p_category))
    returning 1
  )
  select exists (select 1 from changed);
$$;

-- ---------------------------------------------------------------------------
-- Search. Finds products, priced services and businesses of listed sellers.
-- p_kinds: {"t7": ["menu_item"], ...}, the business items each design shows. p_shops: designs with a shop.
-- Both come from the code, which decides what a design shows. No words = businesses only.
-- At most three results per seller, so one long catalogue cannot fill the page. Equal matches
-- change order daily, so no seller is always first.
-- ---------------------------------------------------------------------------
create or replace function public.marketplace_search(
  p_query text, p_city text, p_category text, p_kinds jsonb, p_shops text[], p_limit integer default 24, p_offset integer default 0
) returns table (
  kind text, site_id uuid, slug text, business_name text, city text, category text,
  item_name text, item_slug text, price_kobo bigint, from_price boolean, image text, total bigint
) language sql stable security invoker set search_path = '' as $$
  with q as (
    select plainto_tsquery('pg_catalog.english', coalesce(p_query, '')) as words, lower(btrim(coalesce(p_query, ''))) as raw
  ), sellers as materialized (
    select * from public.marketplace_sellers m
    where m.listed and (p_city is null or m.city = p_city) and (p_category is null or m.category = p_category)
  ), offers as (
    select 'product' as kind, s.site_id, p.name as item_name, p.slug as item_slug, v.low as price_kobo, v.low <> v.high as from_price,
      case jsonb_typeof(p.images->0) when 'string' then p.images->>0 else p.images->0->>'url' end as image,
      p.name as main, coalesce(c.name, '') as extra, coalesce(p.description, '') as body
    from sellers s
    join public.shop_settings ss on ss.site_id = s.site_id and ss.enabled
    join public.products p on p.site_id = s.site_id and p.active
    left join public.product_categories c on c.id = p.category_id
    cross join lateral (
      select coalesce(min(coalesce(x.price_kobo, p.price_kobo)), p.price_kobo) as low,
        coalesce(max(coalesce(x.price_kobo, p.price_kobo)), p.price_kobo) as high,
        count(*) = 0 or bool_or(x.stock is null or x.stock > 0) as in_stock
      from public.product_variants x where x.product_id = p.id
    ) v
    where s.template_key = any(p_shops) and v.in_stock
    union all
    select 'service', s.site_id, b.name, null, b.price_kobo, false,
      coalesce(b.data->>'photo', b.data->'photos'->>0), b.name, coalesce(b.data->>'category', ''), coalesce(b.data->>'description', '')
    from sellers s
    join public.business_items b on b.site_id = s.site_id and b.active
    where p_kinds->s.template_key ? b.kind
      and not exists (select 1 from public.hidden_business_sections h where h.site_id = s.site_id
        and h.section = case b.kind when 'project' then 'use_cases' when 'doctor' then 'team' else 'services' end)
    union all
    select 'business', s.site_id, null, null, null, false, null,
      s.business_name, coalesce(p.tagline, ''), coalesce(p.description, '')
    from sellers s join public.business_profiles p on p.site_id = s.site_id
  ), matched as (
    select o.*, ts_rank(d.vec, q.words) + case when q.raw <> '' and strpos(lower(o.main), q.raw) > 0 then 1 else 0 end as score
    from offers o cross join q
    cross join lateral (
      select setweight(to_tsvector('pg_catalog.english', o.main), 'A')
        || setweight(to_tsvector('pg_catalog.english', o.extra), 'B')
        || setweight(to_tsvector('pg_catalog.english', o.body), 'C') as vec
    ) d
    where case when q.raw = '' then o.kind = 'business'
      else d.vec @@ q.words or strpos(lower(o.main), q.raw) > 0 end
  ), ranked as (
    select m.*, row_number() over (partition by m.site_id order by m.score desc, m.kind = 'business', m.main) as place
    from matched m
  )
  select r.kind, r.site_id, s.slug, s.business_name, s.city, s.category, r.item_name, r.item_slug,
    r.price_kobo, r.from_price, r.image, count(*) over ()
  from ranked r join sellers s on s.site_id = r.site_id
  where r.place <= 3
  order by r.score desc, md5(r.site_id::text || current_date::text), r.place
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- ---------------------------------------------------------------------------
-- The numbers that decide when to open: clients, sellers per city and category, and what it sent in 30 days.
-- paying = published and paying online. managed = published and billed by Sulvatech, or free.
-- ---------------------------------------------------------------------------
create or replace function public.marketplace_overview() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'clients', (
      select jsonb_build_object(
        'published', count(*),
        'paying', count(*) filter (where b.live and b.status in ('active', 'past_due', 'cancelling')),
        'managed', count(*) filter (where coalesce(b.live, true) and coalesce(b.status, 'manual') = 'manual'),
        'trial', count(*) filter (where b.live and b.status = 'trialing'),
        'unplaced', count(*) filter (where l.city is null or l.category is null))
      from public.sites s
      left join public.marketplace_listings l on l.site_id = s.id
      left join lateral public.site_billing_state(s.id) b on true
      where s.status = 'published'),
    'sellers', (
      select jsonb_build_object(
        'joined', count(*) filter (where opted_in_at is not null),
        'waiting', count(*) filter (where opted_in_at is not null and not verified),
        'listed', count(*) filter (where listed))
      from public.marketplace_sellers),
    'places', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.listed desc, d.joined desc, d.placed desc, d.city, d.category)
      from (
        select city, category, count(*) as placed, count(*) filter (where opted_in_at is not null) as joined,
          count(*) filter (where listed) as listed
        from public.marketplace_sellers where published and city is not null and category is not null
        group by city, category
      ) d), '[]'::jsonb),
    'month', jsonb_build_object(
      'visits', (select count(*) from public.page_views where referrer_host = 'marketplace' and created_at > now() - interval '30 days'),
      'orders', (select count(*) from public.orders where source = 'marketplace' and created_at > now() - interval '30 days'),
      'paidOrders', (select count(*) from public.orders where source = 'marketplace' and status in ('paid', 'fulfilled') and created_at > now() - interval '30 days'),
      'paidKobo', (select coalesce(sum(total_kobo), 0) from public.orders where source = 'marketplace' and status in ('paid', 'fulfilled') and created_at > now() - interval '30 days'))
  );
$$;

revoke all on function public.save_marketplace_listing(uuid, text, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.verify_marketplace_listing(uuid, uuid, boolean, text, text, text) from public, anon, authenticated;
revoke all on function public.marketplace_search(text, text, text, jsonb, text[], integer, integer) from public, anon, authenticated;
revoke all on function public.marketplace_overview() from public, anon, authenticated;
grant execute on function public.save_marketplace_listing(uuid, text, text, boolean, uuid) to service_role;
grant execute on function public.verify_marketplace_listing(uuid, uuid, boolean, text, text, text) to service_role;
grant execute on function public.marketplace_search(text, text, text, jsonb, text[], integer, integer) to service_role;
grant execute on function public.marketplace_overview() to service_role;

commit;
notify pgrst, 'reload schema';
