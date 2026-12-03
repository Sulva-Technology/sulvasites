begin;

do $$
declare
  parent_table text;
  draft_table text;
begin
  foreach parent_table in array array['pages', 'extra_pages'] loop
    draft_table := parent_table || '_drafts';
    execute format('create table if not exists public.%I (
      page_id uuid primary key references public.%I(id) on delete cascade,
      data jsonb not null check (jsonb_typeof(data) = ''object'')
    )', draft_table, parent_table);
    execute format('alter table public.%I enable row level security', draft_table);
    execute format('revoke all on public.%I from public, anon, authenticated', draft_table);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', draft_table);
    execute format('drop policy if exists page_editor_drafts on public.%I', draft_table);
    execute format('create policy page_editor_drafts on public.%I for all to authenticated
      using (exists (select 1 from public.%I p where p.id = page_id and public.can_edit_site(p.site_id)))
      with check (exists (select 1 from public.%I p where p.id = page_id and public.can_edit_site(p.site_id)))',
      draft_table, parent_table, parent_table);
  end loop;
end;
$$;

drop policy if exists public_read_published_pages on public.pages;
create policy public_read_published_pages on public.pages for select to anon, authenticated
  using (status = 'published' and exists (select 1 from public.sites s where s.id = site_id and s.status = 'published'));
drop policy if exists public_read_published_extra_pages on public.extra_pages;
create policy public_read_published_extra_pages on public.extra_pages for select to anon, authenticated
  using (status = 'published' and exists (select 1 from public.sites s where s.id = site_id and s.status = 'published'));

create or replace function public.save_page_draft(
  p_page_id uuid, p_extra boolean, p_revision timestamptz, p_data jsonb
) returns timestamptz
language plpgsql security invoker set search_path = ''
as $$
declare
  parent_table text := case when p_extra then 'extra_pages' else 'pages' end;
  revision timestamptz;
begin
  execute format('update public.%I set updated_at = now() where id = $1 and updated_at = $2
    and public.can_edit_site(site_id) returning updated_at', parent_table)
    into revision using p_page_id, p_revision;
  if revision is null then
    raise exception 'This page changed or is no longer available. Copy your edits before reloading.' using errcode = 'P0001';
  end if;
  execute format('insert into public.%I (page_id, data) values ($1, $2)
    on conflict (page_id) do update set data = excluded.data', parent_table || '_drafts')
    using p_page_id, p_data;
  return revision;
end;
$$;

create or replace function public.clear_published_page_draft()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'published' then
    execute format('delete from public.%I where page_id = $1', tg_table_name || '_drafts') using new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_published_page_draft on public.pages;
create trigger clear_published_page_draft after update of published_at on public.pages
  for each row execute function public.clear_published_page_draft();
drop trigger if exists clear_published_page_draft on public.extra_pages;
create trigger clear_published_page_draft after update of published_at on public.extra_pages
  for each row execute function public.clear_published_page_draft();

create or replace function public.set_site_publication(p_site uuid, p_publish boolean)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  site_row jsonb;
  core_rows jsonb;
  extras_changed integer := 0;
  published_time timestamptz := clock_timestamp();
begin
  if public.is_site_admin(p_site) is not true then
    raise exception 'Only this site’s Sulvatech admin can change site publication.' using errcode = '42501';
  end if;
  if p_publish is null then
    raise exception 'Choose whether to publish or unpublish.' using errcode = '22023';
  end if;

  update public.sites set status = case when p_publish then 'published'::public.site_status else 'draft'::public.site_status end
    where id = p_site returning jsonb_build_object('status', status, 'updated_at', updated_at) into site_row;
  if site_row is null then
    raise exception 'Site not found.' using errcode = 'P0001';
  end if;

  perform id from public.pages where site_id = p_site order by id for update;
  if p_publish then
    perform id from public.extra_pages where site_id = p_site order by id for update;
  end if;

  with changed as (
    update public.pages p
      set status = case when p_publish then 'published'::public.publish_status else 'draft'::public.publish_status end,
          data = case when p_publish then coalesce((select d.data from public.pages_drafts d where d.page_id = p.id), p.data) else p.data end,
          published_at = case when p_publish then published_time else null end
      where site_id = p_site and key in ('home', 'about', 'contact')
      returning id, key, status, published_at
  ) select coalesce(jsonb_agg(to_jsonb(changed)), '[]'::jsonb) into core_rows from changed;

  if jsonb_array_length(core_rows) <> 3 then
    raise exception 'The site must have all three core pages.' using errcode = 'P0001';
  end if;

  if p_publish then
    update public.extra_pages p
      set status = 'published',
          data = coalesce((select d.data from public.extra_pages_drafts d where d.page_id = p.id), p.data),
          published_at = published_time
      where site_id = p_site and (status <> 'published' or exists (
        select 1 from public.extra_pages_drafts d where d.page_id = p.id
      ));
    get diagnostics extras_changed = row_count;
  end if;

  return jsonb_build_object('site', site_row, 'pages', core_rows, 'extraPagesPublished', extras_changed);
end;
$$;

revoke execute on function public.save_page_draft(uuid, boolean, timestamptz, jsonb),
  public.set_site_publication(uuid, boolean), public.clear_published_page_draft() from public, anon, authenticated;
grant execute on function public.save_page_draft(uuid, boolean, timestamptz, jsonb),
  public.set_site_publication(uuid, boolean) to authenticated;

commit;
