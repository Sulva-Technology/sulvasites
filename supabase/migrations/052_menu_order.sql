-- The order of the website's menu, when the owner has chosen one ("Ask AI": put Gallery before About us).
-- Null: the design's own order. Holds page keys; "blog" and "booking" stand for those two links.
-- Owners may already update their own site row (005); the guard there still protects its design, address and status.
-- Safe to run twice.

begin;

alter table public.sites add column if not exists nav_order text[] null;
alter table public.sites drop constraint if exists sites_nav_order_check;
alter table public.sites add constraint sites_nav_order_check check (nav_order is null or cardinality(nav_order) between 1 and 60);
grant update (nav_order) on public.sites to authenticated, service_role;

commit;
