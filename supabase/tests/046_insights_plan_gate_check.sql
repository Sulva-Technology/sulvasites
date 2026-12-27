-- 046_insights_plan_gate_check.sql: paste into the Supabase SQL Editor after 046. Rolled back; leaves no data.
-- Success: final result row 'ALL CHECKS PASSED'. Any failure raises 'FAIL: ...'.
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_site uuid := gen_random_uuid();
  c record;
  v_got text;
begin
  insert into auth.users (id, email, aud, role) values
    (v_owner, 'zz-' || v_owner || '@example.test', 'authenticated', 'authenticated'),
    (v_admin, 'zz-' || v_admin || '@example.test', 'authenticated', 'authenticated');
  insert into public.admin_users (user_id, is_super) values (v_admin, true);
  insert into public.sites (id, slug, template_key, status)
    values (v_site, 'zz-gate-' || substr(v_site::text, 1, 8), 't1', 'published');
  insert into public.site_members (site_id, user_id, role) values (v_site, v_owner, 'owner');

  for c in
    select * from (values
      ('no subscription row',        v_owner, null,       null,       null,         'ok'),
      ('new Starter',                v_owner, 'starter',  'active',   '2027-01-05', 'SI402'),
      ('new Starter trial',          v_owner, 'starter',  'trialing', '2027-01-05', 'SI402'),
      ('new Starter, admin caller',  v_admin, 'starter',  'active',   '2027-01-05', 'ok'),
      ('Starter from before',        v_owner, 'starter',  'active',   '2026-12-20', 'ok'),
      ('admin-managed',              v_owner, 'starter',  'manual',   '2027-01-05', 'ok'),
      ('Business',                   v_owner, 'business', 'active',   '2027-01-05', 'ok'),
      ('Commerce',                   v_owner, 'commerce', 'active',   '2027-01-05', 'ok')
    ) as t(label, caller, tier, status, created, expected)
  loop
    delete from public.site_subscriptions where site_id = v_site;
    if c.tier is not null then
      insert into public.site_subscriptions (site_id, owner_id, tier, status, created_at)
        values (v_site, v_owner, c.tier, c.status, c.created::timestamptz);
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', c.caller, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', c.caller::text, true);
    set local role authenticated;
    begin
      perform public.insights_overview(v_site, 30);
      v_got := 'ok';
    exception when others then
      v_got := sqlstate;
    end;
    reset role;
    if v_got <> c.expected then
      raise exception 'FAIL: % (got %, expected %)', c.label, v_got, c.expected;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.insights_included(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.insights_included(uuid)', 'execute') then
    raise exception 'FAIL: insights_included is callable by clients';
  end if;
end $$;

select 'ALL CHECKS PASSED' as result;
rollback;
