-- Optional service areas. Empty keeps the existing flat-fee behavior.
create function public.valid_shop_delivery_zones(zones jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  zone jsonb;
  area text;
  names text[] := '{}';
  fee numeric;
begin
  if jsonb_typeof(zones) is distinct from 'array' then return false; end if;
  if jsonb_array_length(zones) > 25 then return false; end if;
  for zone in select value from jsonb_array_elements(zones) loop
    if jsonb_typeof(zone->'name') is distinct from 'string'
      or jsonb_typeof(zone->'feeKobo') is distinct from 'number' then return false; end if;
    area := zone->>'name';
    fee := (zone->>'feeKobo')::numeric;
    if char_length(area) not between 1 and 80 or area <> btrim(area)
      or area ~ '[[:cntrl:]]' or lower(area) = any(names)
      or fee < 0 or fee > 100000000 or fee <> trunc(fee) then return false; end if;
    names := array_append(names, lower(area));
  end loop;
  return true;
end;
$$;

alter table public.shop_settings
  add column delivery_zones jsonb not null default '[]',
  add constraint shop_delivery_zones_valid check (public.valid_shop_delivery_zones(delivery_zones));
