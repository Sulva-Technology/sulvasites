begin;

alter table public.orders add column if not exists refund_reference text;
alter table public.orders add column if not exists refund_verified_at timestamptz;

create or replace function public.require_verified_card_refund()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and old.channel = 'paystack'
    and new.status = 'refunded' and old.status is distinct from new.status then
    raise exception 'Verify the refund in Paystack before marking it complete.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists require_verified_card_refund on public.orders;
create trigger require_verified_card_refund before update of status on public.orders
  for each row execute function public.require_verified_card_refund();

commit;
