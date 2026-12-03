-- Mirror the public tag URLs: NFKD, remove combining marks, and keep ASCII words.
create function public.blog_tag_slug(label text)
returns text
language sql immutable strict parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(lower(regexp_replace(normalize(label, NFKD), '[̀-ͯ]', '', 'g') collate "C"),
    '[^a-z0-9]+', '-', 'g'), '-');
$$;

create function public.blog_tag_slugs(labels text[])
returns text[]
language sql immutable strict parallel safe
set search_path = ''
as $$
  select array(select distinct public.blog_tag_slug(label) from unnest(labels) label
    where public.blog_tag_slug(label) <> '');
$$;

alter table public.blog_posts add column tag_slugs text[] generated always as (public.blog_tag_slugs(tags)) stored;
create index blog_posts_tag_slugs on public.blog_posts using gin(tag_slugs) where status = 'published';
create index blog_posts_archive_order on public.blog_posts(site_id, published_at desc, id desc) where status = 'published';

create or replace function public.blog_posts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  elsif current_user in ('authenticated', 'anon') then
    if new.id is distinct from old.id
       or new.site_id is distinct from old.site_id
       or new.created_at is distinct from old.created_at then
      raise exception 'A post''s site cannot be changed.' using errcode = '42501';
    end if;
  end if;
  if exists (select 1 from unnest(new.tags) tag where char_length(btrim(tag)) not between 1 and 40) then
    raise exception 'Tags must be 1 to 40 characters.' using errcode = '23514';
  end if;
  new.read_minutes := greatest(1, round(coalesce(array_length(regexp_split_to_array(
    btrim(regexp_replace(regexp_replace(new.body, '<[^>]*>', ' ', 'g'), '&nbsp;', ' ', 'g')), '\s+'), 1), 0) / 220.0));
  if new.status = 'published'::public.publish_status and new.published_at is null then
    new.published_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

create function public.blog_archive_topics(p_site_id uuid)
returns table (slug text, label text)
language sql stable
set search_path = ''
as $$
  select public.blog_tag_slug(tag), (array_agg(tag order by published_at desc, id desc, position))[1]
  from public.blog_posts
  cross join lateral unnest(tags) with ordinality as tags(tag, position)
  where site_id = p_site_id and status = 'published' and published_at <= now()
    and public.blog_tag_slug(tag) <> ''
  group by public.blog_tag_slug(tag)
  order by count(*) desc, (array_agg(tag order by published_at desc, id desc, position))[1]
  limit 12;
$$;

revoke all on function public.blog_archive_topics(uuid) from public;
grant execute on function public.blog_archive_topics(uuid) to anon, authenticated;
