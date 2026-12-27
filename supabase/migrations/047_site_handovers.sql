-- 047_site_handovers.sql: run once in the Supabase SQL Editor, after 001-046. Safe to run again.
-- "Send to client": a Sulvatech admin builds a site, emails the client a link, and the client becomes its
-- owner when they accept. Nothing changes on the site until then.
--
-- The link's code is never stored, only its SHA-256 hash. The server (service role) is the only reader and
-- writer: src/lib/handover/handover.server.ts.
begin;

create table if not exists public.site_handovers (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) <= 254),
  tier text not null check (tier in ('starter','business','commerce')),
  -- trial: the free trial starts when they accept, then they pay online. managed: Sulvatech bills them, no plan limits.
  billing text not null check (billing in ('trial','managed')),
  token_hash text not null unique,
  status text not null default 'waiting' check (status in ('waiting','accepted','cancelled')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz
);
create index if not exists site_handovers_site_idx on public.site_handovers(site_id, created_at desc);
-- Only the newest link of a site works.
create unique index if not exists site_handovers_one_waiting on public.site_handovers(site_id) where status = 'waiting';

alter table public.site_handovers enable row level security;
revoke all on table public.site_handovers from public, anon, authenticated;
grant select, update on table public.site_handovers to service_role;

-- Records a new handover and cancels the site's earlier waiting one. Errors with an SH code carry a message for the admin.
create or replace function public.start_site_handover(
  p_site uuid, p_admin uuid, p_email text, p_tier text, p_billing text, p_token_hash text, p_days integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(p_email));
  v_status text;
  v_id uuid;
begin
  select s.status::text into v_status from public.sites s where s.id = p_site for update;
  if not found then raise exception 'Site not found.' using errcode = 'SH404'; end if;
  if v_status <> 'published' then
    raise exception 'Publish the site first, so your client can see it.' using errcode = 'SH409';
  end if;
  if exists (
    select 1 from public.site_members m join auth.users u on u.id = m.user_id
    where m.site_id = p_site and m.role = 'owner' and lower(u.email) = v_email
  ) then
    raise exception 'That person already owns this site.' using errcode = 'SH409';
  end if;
  if exists (select 1 from public.site_subscriptions s where s.site_id = p_site and s.status <> 'manual') then
    raise exception 'This site already has its own plan. Add people under Team instead.' using errcode = 'SH409';
  end if;
  if p_billing = 'trial' and exists (
    select 1 from public.site_subscriptions s join auth.users u on u.id = s.owner_id
    where s.status = 'trialing' and lower(u.email) = v_email
  ) then
    raise exception 'This client already has another site on a free trial. Bill them yourself, or wait until they pick a plan for it.' using errcode = 'SH409';
  end if;

  update public.site_handovers set status = 'cancelled' where site_id = p_site and status = 'waiting';
  insert into public.site_handovers(site_id, email, tier, billing, token_hash, created_by, expires_at)
    values (p_site, v_email, p_tier, p_billing, p_token_hash, p_admin, now() + make_interval(days => p_days))
    returning id into v_id;
  return v_id;
end $$;

-- Makes the signed-in client the owner and starts their billing, all or nothing. Accepting twice is harmless.
create or replace function public.accept_site_handover(p_token_hash text, p_user uuid, p_trial_days integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  h public.site_handovers;
  v_email text;
begin
  select * into h from public.site_handovers where token_hash = p_token_hash for update;
  if not found then raise exception 'This link is not valid.' using errcode = 'SH404'; end if;
  if h.status = 'accepted' and h.accepted_by = p_user then return h.site_id; end if;
  if h.status <> 'waiting' or h.expires_at <= now() then
    raise exception 'This link no longer works. Ask us to send you a new one.' using errcode = 'SH410';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = p_user;
  if v_email is distinct from h.email then
    raise exception 'This website was sent to a different email address.' using errcode = 'SH403';
  end if;

  insert into public.site_members(site_id, user_id, role, invited_by)
    values (h.site_id, p_user, 'owner', h.created_by)
    on conflict (site_id, user_id) do update set role = 'owner';

  if h.billing = 'trial' then
    -- A site that got its own plan while the link was waiting keeps that plan.
    begin
      insert into public.site_subscriptions as s (site_id, owner_id, tier, interval, status, trial_ends_at)
        values (h.site_id, p_user, h.tier, 'monthly', 'trialing', now() + make_interval(days => p_trial_days))
        on conflict (site_id) do update set
          owner_id = excluded.owner_id, billing_contact_id = null, tier = excluded.tier, interval = excluded.interval,
          status = excluded.status, trial_ends_at = excluded.trial_ends_at, plan_id = null, current_period_end = null,
          grace_ends_at = null, paused_at = null, emails_sent = '{}', created_at = now()
        where s.status = 'manual';
    exception when unique_violation then
      raise exception 'You already have a website on a free trial. Pick a plan for it first, then open this link again.' using errcode = 'SH409';
    end;
  else
    insert into public.site_subscriptions as s (site_id, owner_id, tier, status)
      values (h.site_id, p_user, h.tier, 'manual')
      on conflict (site_id) do update set owner_id = excluded.owner_id, billing_contact_id = null where s.status = 'manual';
  end if;

  update public.site_handovers set status = 'accepted', accepted_by = p_user, accepted_at = now() where id = h.id;
  return h.site_id;
end $$;

revoke all on function public.start_site_handover(uuid, uuid, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.accept_site_handover(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.start_site_handover(uuid, uuid, text, text, text, text, integer) to service_role;
grant execute on function public.accept_site_handover(text, uuid, integer) to service_role;

commit;
