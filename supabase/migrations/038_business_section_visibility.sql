begin;

create table if not exists public.hidden_business_sections (
  site_id uuid not null references public.sites(id) on delete cascade,
  section text not null check (section in ('services', 'team', 'use_cases')),
  primary key (site_id, section)
);
alter table public.hidden_business_sections enable row level security;
revoke all on public.hidden_business_sections from public, anon, authenticated;
grant select on public.hidden_business_sections to anon, authenticated;
grant insert, delete on public.hidden_business_sections to authenticated;
grant select, insert, delete on public.hidden_business_sections to service_role;
drop policy if exists public_hidden_sections on public.hidden_business_sections;
create policy public_hidden_sections on public.hidden_business_sections for select to anon, authenticated
  using (exists (select 1 from public.sites s where s.id = site_id and s.status = 'published'));
drop policy if exists editors_read_hidden_sections on public.hidden_business_sections;
create policy editors_read_hidden_sections on public.hidden_business_sections for select to authenticated
  using (public.can_edit_site(site_id));
drop policy if exists editors_hide_sections on public.hidden_business_sections;
create policy editors_hide_sections on public.hidden_business_sections for insert to authenticated
  with check (public.can_edit_site(site_id));
drop policy if exists editors_restore_sections on public.hidden_business_sections;
create policy editors_restore_sections on public.hidden_business_sections for delete to authenticated
  using (public.can_edit_site(site_id));

commit;
