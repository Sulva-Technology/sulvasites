begin;

insert into public.sites (id, slug, template_key, status)
values ('efe4ed64-68a0-459f-9722-2dab2af705c2', 'test-large-blog', 'template1', 'published');

insert into public.blog_posts (site_id, slug, title, tags, status, published_at)
select 'efe4ed64-68a0-459f-9722-2dab2af705c2', 'post-' || ordinal, 'Post ' || ordinal,
  array['Café & Tea'], 'published', now() - (ordinal * interval '1 minute')
from generate_series(1, 1001) ordinal;

insert into public.blog_posts (site_id, slug, title, tags)
values ('efe4ed64-68a0-459f-9722-2dab2af705c2', 'private-post', 'Private post', array['Private tag']);

set local role anon;
do $$
begin
  if not exists (
    select slug from public.blog_posts
    where site_id = 'efe4ed64-68a0-459f-9722-2dab2af705c2' and tag_slugs @> array['cafe-tea']
    order by published_at desc, id desc offset 1000 limit 1
  ) then raise exception 'Archive stops at the first 1000 tagged posts'; end if;

  if (select array_agg(slug) from public.blog_archive_topics('efe4ed64-68a0-459f-9722-2dab2af705c2'))
    is distinct from array['cafe-tea'] then raise exception 'Archive topics are normalized or filtered incorrectly'; end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
