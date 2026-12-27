-- Checks migration 047 as the server's own role. Everything is rolled back.
begin;

create temp table h_fix as select gen_random_uuid() a_site, gen_random_uuid() b_site, gen_random_uuid() c_site, gen_random_uuid() client, gen_random_uuid() other;
grant select on h_fix to service_role, authenticated;
insert into auth.users(id, email, aud, role)
  select client, 'Handover-' || client || '@Example.invalid', 'authenticated', 'authenticated' from h_fix
  union all select other, other || '@example.invalid', 'authenticated', 'authenticated' from h_fix;
insert into public.sites(id, slug, template_key, status)
  select a_site, 'handover-a-' || a_site, 't1', 'published'::public.site_status from h_fix
  union all select b_site, 'handover-b-' || b_site, 't1', 'published' from h_fix
  union all select c_site, 'handover-c-' || c_site, 't1', 'draft' from h_fix;

set local role service_role;
do $$
declare
  f h_fix;
  mail text;
  first_id uuid;
begin
  select * into strict f from h_fix;
  mail := 'handover-' || f.client || '@example.invalid';

  begin
    perform public.start_site_handover(f.c_site, null, mail, 'business', 'trial', 'h-draft', 14);
    raise exception 'A draft site was sent' using errcode = 'XX000';
  exception when sqlstate 'SH409' then null; end;

  -- A new link replaces the one still waiting, and nothing changes on the site yet.
  first_id := public.start_site_handover(f.a_site, null, upper(mail), 'business', 'trial', 'h-1', 14);
  perform public.start_site_handover(f.a_site, null, mail, 'business', 'trial', 'h-2', 14);
  if (select status from public.site_handovers where id = first_id) <> 'cancelled' then raise exception 'The first link still works'; end if;
  if exists (select 1 from public.site_members where site_id = f.a_site) then raise exception 'Ownership moved before acceptance'; end if;
  begin
    perform public.accept_site_handover('h-1', f.client, 7);
    raise exception 'A replaced link was accepted' using errcode = 'XX000';
  exception when sqlstate 'SH410' then null; end;
  begin
    perform public.accept_site_handover('h-2', f.other, 7);
    raise exception 'Another email address took the site' using errcode = 'XX000';
  exception when sqlstate 'SH403' then null; end;
  begin
    perform public.accept_site_handover('h-unknown', f.client, 7);
    raise exception 'An unknown link was accepted' using errcode = 'XX000';
  exception when sqlstate 'SH404' then null; end;

  -- Accepting makes the client the owner and starts the trial. Doing it twice changes nothing.
  if public.accept_site_handover('h-2', f.client, 7) <> f.a_site or public.accept_site_handover('h-2', f.client, 7) <> f.a_site then
    raise exception 'Accepting returned another site';
  end if;
  if (select role from public.site_members where site_id = f.a_site and user_id = f.client) is distinct from 'owner' then raise exception 'The client is not the owner'; end if;
  if not exists (select 1 from public.site_subscriptions where site_id = f.a_site and owner_id = f.client and status = 'trialing'
      and tier = 'business' and trial_ends_at between now() + interval '6 days' and now() + interval '8 days') then
    raise exception 'The trial did not start';
  end if;
  begin
    perform public.start_site_handover(f.a_site, null, f.other || '@example.invalid', 'business', 'trial', 'h-3', 14);
    raise exception 'A site with its own plan was sent' using errcode = 'XX000';
  exception when sqlstate 'SH409' then null; end;

  -- One trial per person: refused when sending, and again on acceptance if the trial began in between.
  begin
    perform public.start_site_handover(f.b_site, null, mail, 'starter', 'trial', 'h-4', 14);
    raise exception 'A second trial was offered' using errcode = 'XX000';
  exception when sqlstate 'SH409' then null; end;
  update public.site_subscriptions set status = 'active' where site_id = f.a_site;
  perform public.start_site_handover(f.b_site, null, mail, 'starter', 'trial', 'h-4', 14);
  update public.site_subscriptions set status = 'trialing' where site_id = f.a_site;
  begin
    perform public.accept_site_handover('h-4', f.client, 7);
    raise exception 'A second trial started' using errcode = 'XX000';
  exception when sqlstate 'SH409' then null; end;
  if exists (select 1 from public.site_members where site_id = f.b_site) then raise exception 'A refused acceptance still moved ownership'; end if;

  -- Expired links are refused. "managed" leaves billing to Sulvatech.
  update public.site_handovers set expires_at = now() - interval '1 minute' where token_hash = 'h-4';
  begin
    perform public.accept_site_handover('h-4', f.client, 7);
    raise exception 'An expired link was accepted' using errcode = 'XX000';
  exception when sqlstate 'SH410' then null; end;
  perform public.start_site_handover(f.b_site, null, mail, 'starter', 'managed', 'h-5', 14);
  perform public.accept_site_handover('h-5', f.client, 7);
  if (select status from public.site_subscriptions where site_id = f.b_site and owner_id = f.client) is distinct from 'manual' then raise exception 'A managed site was put on a plan'; end if;
end $$;

-- Signed-in people can't reach any of it directly.
reset role;
set local role authenticated;
do $$
begin
  begin
    perform 1 from public.site_handovers;
    raise exception 'Clients can read handovers' using errcode = 'XX000';
  exception when insufficient_privilege then null; end;
  begin
    perform public.accept_site_handover('h-5', gen_random_uuid(), 7);
    raise exception 'Clients can call accept directly' using errcode = 'XX000';
  exception when insufficient_privilege then null; end;
end $$;

rollback;
select 'ALL CHECKS PASSED' as result;
