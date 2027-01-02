-- Refunding a booking deposit from the dashboard: where the refund stands, and a log of who sent it.
-- The app works without it: shop order refunds need nothing new, and the booking Refund button says what to run.
-- Safe to run twice.

begin;

-- Set by the server only, when Paystack has taken the refund (refund_reference) and when the money has left (refunded_at).
alter table public.bookings add column if not exists refund_reference text null check (refund_reference is null or char_length(refund_reference) <= 60);
alter table public.bookings add column if not exists refunded_at timestamptz null;

-- shop_audit_log also records who released a refund.
alter table public.shop_audit_log drop constraint if exists shop_audit_log_action_check;
alter table public.shop_audit_log add constraint shop_audit_log_action_check
  check (action in ('bank_changed','keys_set','keys_removed','fee_changed','refund_started'));

commit;
