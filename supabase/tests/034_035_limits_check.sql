begin;

create temp table limit_fixture as select gen_random_uuid() as site_id, gen_random_uuid() as user_id;
grant select on limit_fixture to service_role;
insert into public.sites(id, slug, template_key)
select site_id, 'limit-check-' || site_id, 'template7' from limit_fixture;

set local role service_role;
do $$
declare fixture limit_fixture; answer jsonb; reservation uuid;
begin
  select * into strict fixture from limit_fixture;
  if public.consume_route_limit(repeat('f', 64), 1, 10000) <> 0 then
    raise exception 'First public request was incorrectly limited';
  end if;
  if public.consume_route_limit(repeat('f', 64), 1, 10000) <= 0 then
    raise exception 'The shared counter did not limit the next request';
  end if;
  answer := public.reserve_assistant_turn(fixture.site_id, fixture.user_id, 1, 30);
  reservation := (answer->>'id')::uuid;
  answer := public.reserve_assistant_turn(fixture.site_id, fixture.user_id, 1, 30);
  if reservation is null or answer->>'reason' is distinct from 'busy' then
    raise exception 'Parallel assistant request bypassed the reservation';
  end if;
  if public.finish_assistant_turn(fixture.site_id, reservation, 'assistant_chat') <> 0 then
    raise exception 'A chat answer consumed the edit allowance';
  end if;
  answer := public.reserve_assistant_turn(fixture.site_id, fixture.user_id, 1, 30);
  reservation := (answer->>'id')::uuid;
  if reservation is null or public.finish_assistant_turn(fixture.site_id, reservation, 'assistant') <> 1 then
    raise exception 'Finished edit did not consume quota';
  end if;
  answer := public.reserve_assistant_turn(fixture.site_id, fixture.user_id, 1, 30);
  if answer->>'reason' is distinct from 'edits' then
    raise exception 'Quota was not enforced after settlement';
  end if;
end;
$$;

rollback;
select 'ALL CHECKS PASSED' as result;
