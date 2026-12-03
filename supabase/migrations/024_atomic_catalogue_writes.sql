begin;

create or replace function public.save_shop_product(
  p_site uuid, p_product uuid, p_values jsonb, p_variants jsonb, p_removed uuid[]
)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  product_row public.products;
  variant_row record;
  saved_id uuid;
  next_position integer;
begin
  if public.can_edit_site(p_site) is not true then
    raise exception 'You cannot edit this shop.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(p_variants) is distinct from 'array' then
    raise exception 'Invalid product or variant data.' using errcode = '22023';
  end if;
  product_row := jsonb_populate_record(null::public.products, p_values);
  if nullif(btrim(product_row.name), '') is null
     or product_row.slug is null or product_row.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or product_row.slug in ('cart', 'checkout', 'order', 'c')
     or (product_row.compare_at_kobo is not null and product_row.compare_at_kobo <= product_row.price_kobo) then
    raise exception 'Invalid product name, URL name, or price.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_variants) item group by item->'options' having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_variants) item where item->>'id' is not null group by item->>'id' having count(*) > 1) then
    raise exception 'Two variants have the same options or ID.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('shop-products:' || p_site::text, 0));
  if p_product is null then
    select coalesce(max(position) + 1, 0) into next_position from public.products where site_id = p_site;
    insert into public.products(site_id, category_id, name, slug, description, images, price_kobo, compare_at_kobo, active, featured, position)
    values (p_site, product_row.category_id, product_row.name, product_row.slug, product_row.description, product_row.images,
      product_row.price_kobo, product_row.compare_at_kobo, product_row.active, product_row.featured, next_position)
    returning id into saved_id;
  else
    update public.products set category_id = product_row.category_id, name = product_row.name, slug = product_row.slug,
      description = product_row.description, images = product_row.images, price_kobo = product_row.price_kobo,
      compare_at_kobo = product_row.compare_at_kobo, active = product_row.active, featured = product_row.featured
    where id = p_product and site_id = p_site returning id into saved_id;
    if saved_id is null then
      raise exception 'Product could not be updated.' using errcode = 'P0001';
    end if;
  end if;

  delete from public.product_variants
    where product_id = saved_id and site_id = p_site and id = any(p_removed);
  next_position := 0;
  for variant_row in
    select * from jsonb_to_recordset(p_variants) as v(
      id uuid, options jsonb, price_kobo bigint, stock integer, sku text, original_stock integer, stock_changed boolean
    )
  loop
    if variant_row.id is null then
      insert into public.product_variants(product_id, site_id, options, price_kobo, stock, sku, position)
      values (saved_id, p_site, variant_row.options, variant_row.price_kobo, variant_row.stock, variant_row.sku, next_position);
    else
      update public.product_variants set options = variant_row.options, price_kobo = variant_row.price_kobo,
        stock = case when variant_row.stock_changed then variant_row.stock else stock end,
        sku = variant_row.sku, position = next_position
      where id = variant_row.id and product_id = saved_id and site_id = p_site
        and (variant_row.stock_changed is not true or stock is not distinct from variant_row.original_stock);
      if not found then
        raise exception 'A variant or its stock changed. Reload the product before saving.' using errcode = 'P0001';
      end if;
    end if;
    next_position := next_position + 1;
  end loop;
  return saved_id;
end;
$$;

create or replace function public.reorder_shop_catalogue(p_site uuid, p_categories boolean, p_ids uuid[])
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  target_table text := case when p_categories then 'product_categories' else 'products' end;
  expected_count integer;
  changed_count integer;
begin
  if public.can_edit_site(p_site) is not true then
    raise exception 'You cannot edit this shop.' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) <> (select count(distinct id) from unnest(p_ids) ids(id)) then
    raise exception 'Invalid catalogue order.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-' || target_table || ':' || p_site::text, 0));
  execute format('select count(*) from public.%I where site_id = $1', target_table)
    into expected_count using p_site;
  if cardinality(p_ids) <> expected_count then
    raise exception 'The catalogue changed. Reload it before reordering.' using errcode = 'P0001';
  end if;
  execute format('update public.%I as item set position = (ordered.ordinality - 1)::integer
    from unnest($1::uuid[]) with ordinality as ordered(id, ordinality)
    where item.id = ordered.id and item.site_id = $2', target_table)
    using p_ids, p_site;
  get diagnostics changed_count = row_count;
  if changed_count <> expected_count then
    raise exception 'The catalogue changed. Reload it before reordering.' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.save_shop_product(uuid, uuid, jsonb, jsonb, uuid[]),
  public.reorder_shop_catalogue(uuid, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.save_shop_product(uuid, uuid, jsonb, jsonb, uuid[]),
  public.reorder_shop_catalogue(uuid, boolean, uuid[]) to authenticated;

commit;
