begin;

create or replace function public.shop_order_page(p_site uuid, p_filter text, p_search text, p_offset integer, p_limit integer)
returns setof public.orders language sql stable security invoker set search_path = ''
as $$
  select o.* from public.orders o
  where o.site_id = p_site
    and case p_filter
      when 'active' then o.status <> 'pending' or o.created_at >= now() - case when o.channel = 'whatsapp' then interval '7 days' else interval '1 day' end
      when 'attention' then (o.paid_after_cancel and o.status <> 'refunded') or o.stock_issue or o.amount_mismatch
      when 'whatsapp' then o.channel = 'whatsapp'
      when 'all' then true
      else o.status = p_filter
    end
    and strpos(lower(concat_ws(E'\n', o.reference, o.customer_name, o.customer_email)), lower(btrim(coalesce(p_search, '')))) > 0
  order by o.created_at desc, o.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 51), 1), 101);
$$;

create or replace function public.site_inbox_page(p_site uuid, p_status text, p_kind text, p_search text, p_offset integer, p_limit integer)
returns setof public.inbox_messages language sql stable security invoker set search_path = ''
as $$
  select m.* from public.inbox_messages m
  where m.site_id = p_site and not m.is_spam
    and case p_status when 'all' then true when 'open' then m.status <> 'archived' else m.status = p_status end
    and (p_kind = 'all' or m.kind = p_kind)
    and strpos(
      lower(concat_ws(E'\n', m.name, m.email, m.phone, m.message, (
        select string_agg(extra.value, E'\n') from jsonb_each_text(m.extra) extra
      ))),
      lower(btrim(coalesce(p_search, '')))
    ) > 0
  order by m.created_at desc, m.id desc
  offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 51), 1), 101);
$$;

revoke execute on function public.shop_order_page(uuid, text, text, integer, integer),
  public.site_inbox_page(uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.shop_order_page(uuid, text, text, integer, integer),
  public.site_inbox_page(uuid, text, text, text, integer, integer) to authenticated;

commit;
