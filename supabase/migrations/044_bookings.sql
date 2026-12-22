-- 044_bookings.sql — run once in the Supabase SQL Editor, after 001-043.
-- Real booking: appointment slots and room nights, with capacity enforced in the database so two
-- people can never take the last slot or room. Optional Paystack deposits reuse the shop's payment
-- settings (006/033).
--
-- Access model
--   booking_settings, booking_resources : site members read; owners/admins (can_edit_site) write.
--   bookings : site members read and change `status` only. Created and paid by service_role (public API).
--   anon has no access to any of the three; the public pages read through the server.

begin;

create table if not exists public.booking_settings (
  site_id uuid primary key references public.sites(id) on delete cascade,
  enabled boolean not null default false,
  -- {"mon":[["09:00","17:00"]], ...}; a missing day is closed. Times are Africa/Lagos.
  hours jsonb not null default '{"mon":[["09:00","17:00"]],"tue":[["09:00","17:00"]],"wed":[["09:00","17:00"]],"thu":[["09:00","17:00"]],"fri":[["09:00","17:00"]],"sat":[["09:00","17:00"]]}'
    check (jsonb_typeof(hours) = 'object' and pg_column_size(hours) <= 4096),
  slot_minutes integer not null default 30 check (slot_minutes between 5 and 240),
  notice_hours integer not null default 2 check (notice_hours between 0 and 720),
  window_days integer not null default 60 check (window_days between 1 and 365),
  deposit_percent integer not null default 0 check (deposit_percent between 0 and 100),
  auto_confirm boolean not null default false,
  check_in_time text not null default '14:00' check (check_in_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  check_out_time text not null default '12:00' check (check_out_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  policy text not null default '' check (char_length(policy) <= 1000),
  updated_at timestamptz not null default now()
);

create table if not exists public.booking_resources (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  kind text not null check (kind in ('service','room')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 600),
  price_kobo bigint not null default 0 check (price_kobo between 0 and 100000000000),
  duration_minutes integer not null default 60 check (duration_minutes between 5 and 720),
  capacity integer not null default 1 check (capacity between 1 and 500),
  max_guests integer not null default 1 check (max_guests between 1 and 50),
  photo text null check (photo is null or (char_length(photo) <= 600 and photo ~ '^https://[^[:space:]<>"]+$')),
  position integer not null default 0 check (position between 0 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, site_id)
);
create index if not exists booking_resources_site_idx on public.booking_resources (site_id, position);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  resource_id uuid not null,
  reference text not null unique check (reference ~ '^BK-[0-9A-Z]{6,12}-[0-9A-Z]{6}$'),
  resource_name text not null,
  kind text not null check (kind in ('service','room')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  units integer not null default 1 check (units between 1 and 50),
  guests integer not null default 1 check (guests between 1 and 200),
  name text not null check (char_length(name) between 1 and 120),
  email text null check (email is null or char_length(email) <= 254),
  phone text not null check (char_length(phone) between 7 and 20),
  note text not null default '' check (char_length(note) <= 1000),
  total_kobo bigint not null default 0 check (total_kobo >= 0),
  deposit_kobo bigint not null default 0 check (deposit_kobo >= 0),
  status text not null default 'pending' check (status in ('held','pending','confirmed','completed','cancelled')),
  payment_status text not null default 'none' check (payment_status in ('none','unpaid','paid')),
  -- A payment that arrived after the slot was given away: the business must refund it.
  needs_refund boolean not null default false,
  hold_expires_at timestamptz null,
  payment_mode text null check (payment_mode in ('platform','own_keys')),
  paystack_key_ref text null,
  paid_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- "no action" (not restrict) so deleting a site can cascade through both tables.
  foreign key (resource_id, site_id) references public.booking_resources(id, site_id)
);
create index if not exists bookings_site_start_idx on public.bookings (site_id, starts_at);
create index if not exists bookings_resource_time_idx on public.bookings (resource_id, starts_at, ends_at);

alter table public.booking_settings enable row level security;
alter table public.booking_resources enable row level security;
alter table public.bookings enable row level security;

revoke all on table public.booking_settings, public.booking_resources, public.bookings from anon, authenticated;
grant all on table public.booking_settings, public.booking_resources, public.bookings to service_role;
grant select, insert, update on public.booking_settings to authenticated;
grant select, insert, update, delete on public.booking_resources to authenticated;
grant select on public.bookings to authenticated;
grant update (status) on public.bookings to authenticated;

drop policy if exists members_read on public.booking_settings;
create policy members_read on public.booking_settings for select to authenticated using (public.is_site_member(site_id));
drop policy if exists owners_insert on public.booking_settings;
create policy owners_insert on public.booking_settings for insert to authenticated with check (public.can_edit_site(site_id));
drop policy if exists owners_update on public.booking_settings;
create policy owners_update on public.booking_settings for update to authenticated
  using (public.can_edit_site(site_id)) with check (public.can_edit_site(site_id));

drop policy if exists members_read on public.booking_resources;
create policy members_read on public.booking_resources for select to authenticated using (public.is_site_member(site_id));
drop policy if exists owners_write on public.booking_resources;
create policy owners_write on public.booking_resources for all to authenticated
  using (public.can_edit_site(site_id)) with check (public.can_edit_site(site_id));

drop policy if exists members_read on public.bookings;
create policy members_read on public.bookings for select to authenticated using (public.is_site_member(site_id));
drop policy if exists members_update on public.bookings;
create policy members_update on public.bookings for update to authenticated
  using (public.is_site_member(site_id)) with check (public.is_site_member(site_id));

-- Team members may only move a booking forward. A cancelled booking is never revived, because its
-- slot may already belong to someone else.
create or replace function public.bookings_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon') and new.status is distinct from old.status then
    if not (
      (old.status = 'held' and new.status = 'cancelled')
      or (old.status = 'pending' and new.status in ('confirmed','cancelled'))
      or (old.status = 'confirmed' and new.status in ('completed','cancelled'))
    ) then
      raise exception 'That status change is not allowed.' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before update on public.bookings for each row execute function public.bookings_guard();

-- The most units of a resource in use at any instant of [p_start, p_end).
create or replace function public.booking_peak(p_resource uuid, p_start timestamptz, p_end timestamptz, p_exclude uuid default null)
returns integer language sql stable security invoker set search_path = '' as $$
  with active as (
    select starts_at, ends_at, units from public.bookings
    where resource_id = p_resource and starts_at < p_end and ends_at > p_start
      and id is distinct from p_exclude
      and (status in ('pending','confirmed','completed') or (status = 'held' and hold_expires_at > now()))
  ),
  points as (
    select p_start as at union select starts_at from active where starts_at > p_start
  )
  select coalesce(max(used), 0)::integer from (
    select coalesce(sum(a.units), 0) as used
    from points p left join active a on a.starts_at <= p.at and a.ends_at > p.at
    group by p.at
  ) x;
$$;

-- Atomic create. Locks the resource row, so concurrent requests for it queue behind each other.
create or replace function public.create_booking(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  resource public.booking_resources;
  b public.bookings;
begin
  select * into resource from public.booking_resources
    where id = (p->>'resource_id')::uuid and site_id = (p->>'site_id')::uuid and active for update;
  if not found then raise exception 'That option is no longer available.' using errcode = 'SP404'; end if;
  b := jsonb_populate_record(null::public.bookings, p);
  if public.booking_peak(resource.id, b.starts_at, b.ends_at) + b.units > resource.capacity then
    raise exception 'That time has just been taken.' using errcode = 'SP409';
  end if;
  insert into public.bookings (site_id, resource_id, reference, resource_name, kind, starts_at, ends_at, units, guests,
    name, email, phone, note, total_kobo, deposit_kobo, status, payment_status, hold_expires_at, payment_mode, paystack_key_ref)
  values (resource.site_id, resource.id, b.reference, resource.name, resource.kind, b.starts_at, b.ends_at, b.units, b.guests,
    b.name, b.email, b.phone, coalesce(b.note, ''), b.total_kobo, b.deposit_kobo, b.status, b.payment_status,
    b.hold_expires_at, b.payment_mode, b.paystack_key_ref)
  returning * into b;
  return jsonb_build_object('id', b.id, 'reference', b.reference);
end $$;

-- Idempotent settlement of a verified deposit. Returns paid | already_paid | conflict | mismatch | not_found.
create or replace function public.confirm_booking_payment(p_reference text, p_amount_kobo bigint)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  b public.bookings;
  resource public.booking_resources;
  auto boolean;
begin
  select * into b from public.bookings where reference = p_reference;
  if not found then return 'not_found'; end if;
  select * into strict resource from public.booking_resources where id = b.resource_id for update;
  select * into strict b from public.bookings where id = b.id for update;
  if b.payment_status = 'paid' then return 'already_paid'; end if;
  if p_amount_kobo is distinct from b.deposit_kobo then return 'mismatch'; end if;

  if b.status = 'cancelled' or (b.status = 'held' and b.hold_expires_at <= now()
      and public.booking_peak(resource.id, b.starts_at, b.ends_at, b.id) + b.units > resource.capacity) then
    update public.bookings set payment_status = 'paid', paid_at = now(), status = 'cancelled', needs_refund = true
      where id = b.id;
    return 'conflict';
  end if;

  select auto_confirm into auto from public.booking_settings where site_id = b.site_id;
  update public.bookings set payment_status = 'paid', paid_at = now(), hold_expires_at = null,
    status = case when b.status in ('confirmed','completed') then b.status
                  when coalesce(auto, false) then 'confirmed' else 'pending' end
    where id = b.id;
  return 'paid';
end $$;

revoke execute on function public.create_booking(jsonb), public.confirm_booking_payment(text, bigint),
  public.booking_peak(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.create_booking(jsonb), public.confirm_booking_payment(text, bigint),
  public.booking_peak(uuid, timestamptz, timestamptz, uuid) to service_role;

commit;
