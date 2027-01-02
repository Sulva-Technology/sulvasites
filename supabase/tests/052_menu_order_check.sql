begin;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-0000000000b1', 'menu-owner@example.com'), ('00000000-0000-4000-8000-0000000000b2', 'menu-staff@example.com') on conflict do nothing;
insert into public.sites(id, slug, template_key) values ('00000000-0000-4000-8000-000000000053', 'menu-check', 't7');
insert into public.site_members(site_id, user_id, role) values
  ('00000000-0000-4000-8000-000000000053', '00000000-0000-4000-8000-0000000000b1', 'owner'), ('00000000-0000-4000-8000-000000000053', '00000000-0000-4000-8000-0000000000b2', 'staff');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true), set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b2","role":"authenticated"}', true);
update public.sites set nav_order = array['staff'] where id = '00000000-0000-4000-8000-000000000053';
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true), set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$
begin
  if (select nav_order from public.sites where id = '00000000-0000-4000-8000-000000000053') is not null then raise exception 'staff changed the menu'; end if;
  update public.sites set nav_order = array['gallery', 'blog'] where id = '00000000-0000-4000-8000-000000000053';
  if (select nav_order from public.sites where id = '00000000-0000-4000-8000-000000000053') is distinct from array['gallery', 'blog'] then raise exception 'the owner could not change the menu'; end if;
end;
$$;
reset role;
rollback;
