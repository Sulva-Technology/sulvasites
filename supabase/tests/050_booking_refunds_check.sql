begin;
do $$
begin
  if has_column_privilege('authenticated', 'public.bookings', 'refund_reference', 'update')
    or has_column_privilege('authenticated', 'public.bookings', 'refunded_at', 'update') then
    raise exception 'members can mark a deposit refunded';
  end if;
  if not has_column_privilege('authenticated', 'public.bookings', 'refunded_at', 'select') then
    raise exception 'members cannot see that a deposit was refunded';
  end if;
end;
$$;

insert into public.sites(id, slug, template_key) values ('00000000-0000-4000-8000-000000000050', 'refund-check', 't5');
insert into public.shop_audit_log(site_id, actor_role, action) values ('00000000-0000-4000-8000-000000000050', 'owner', 'refund_started');
do $$
begin
  insert into public.shop_audit_log(site_id, actor_role, action) values ('00000000-0000-4000-8000-000000000050', 'owner', 'anything');
  raise exception 'unknown audit action accepted';
exception when check_violation then null;
end;
$$;
rollback;
