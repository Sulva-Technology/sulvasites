-- Requests the "Ask AI" assistant could not handle, so Sulvatech can see what to build next (/admin/requests).
-- Contact details are removed before a row is written, and rows are deleted after 180 days (daily job).
-- Written and read only by the server (service role); no owner, visitor or browser access.
-- Safe to run twice. The app works without it: nothing is logged until it has been run.

begin;

create table if not exists public.ai_unmet_requests (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.sites(id) on delete cascade,
  channel text not null check (channel in ('dashboard', 'whatsapp')),
  reason text not null check (reason in ('cannot', 'refused', 'no_answer', 'error')),
  request text not null check (char_length(request) between 1 and 500),
  reply text not null default '' check (char_length(reply) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists ai_unmet_requests_created_idx on public.ai_unmet_requests (created_at desc);

alter table public.ai_unmet_requests enable row level security;
revoke all on public.ai_unmet_requests from public, anon, authenticated;
grant select, insert, delete on public.ai_unmet_requests to service_role;

commit;
