begin;

set local role service_role;
insert into public.wa_event_queue(event_key, wamid, phone_e164, payload)
values ('wa-test-one', 'wamid.test.one', '2348000000001', '{"type":"text"}'),
       ('wa-test-two', 'wamid.test.two', '2348000000001', '{"type":"text"}'),
       ('wa-test-other', 'wamid.test.other', '2348000000002', '{"type":"text"}');
insert into public.wa_event_queue(event_key, wamid, phone_e164, payload)
values ('wa-test-one', 'wamid.test.one', '2348000000001', '{"type":"text"}') on conflict (event_key) do nothing;

do $$
declare
  first_job public.wa_event_queue;
  second_job public.wa_event_queue;
  reclaimed public.wa_event_queue;
  lease uuid := gen_random_uuid();
begin
  if (select count(*) from public.wa_event_queue where event_key like 'wa-test-%') <> 3 then
    raise exception 'Repeated delivery was not deduplicated';
  end if;
  select * into first_job from public.claim_whatsapp_event(lease);
  select * into second_job from public.claim_whatsapp_event(gen_random_uuid());
  if first_job.event_key is distinct from 'wa-test-one' or first_job.lease_id is distinct from lease
     or second_job.event_key is distinct from 'wa-test-other' then
    raise exception 'Claiming a second job bypassed the first event for the same contact';
  end if;
  update public.wa_event_queue set available_at = now() - interval '1 second' where id = first_job.id;
  select * into reclaimed from public.claim_whatsapp_event(gen_random_uuid());
  if reclaimed.id is distinct from first_job.id or reclaimed.attempts <> 2 or reclaimed.lease_id = lease then
    raise exception 'Stale lease was not safely reclaimed';
  end if;
  update public.wa_event_queue set status = 'done', payload = null where id = first_job.id;
  select * into reclaimed from public.claim_whatsapp_event(gen_random_uuid());
  if reclaimed.event_key is distinct from 'wa-test-two' then
    raise exception 'Next event for the contact was not made available';
  end if;
end;
$$;

reset role;
set local role authenticated;
do $$
begin
  if has_table_privilege(current_user, 'public.wa_event_queue', 'select')
     or has_function_privilege(current_user, 'public.claim_whatsapp_event(uuid)', 'execute') then
    raise exception 'A browser role can read or claim webhook payloads';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
