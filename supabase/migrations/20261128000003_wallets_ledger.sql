-- DronaIQ Phase 1 / 003 — Prepaid wallets + append-only ledger.
-- Metered usage (WhatsApp / voice AI) can never run on credit: balances are
-- CHECK >= 0 and debits are single-statement conditional updates.

create type public.wallet_type as enum ('whatsapp_credits', 'voice_ai_minutes');

create table public.tenant_wallets (
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  wallet_type public.wallet_type not null,
  balance     bigint not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, wallet_type),
  constraint tenant_wallets_non_negative check (balance >= 0)
);

create table public.wallet_ledger (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  wallet_type     public.wallet_type not null,
  delta           bigint not null,
  balance_after   bigint not null,
  reason          text not null,
  reference       text,
  idempotency_key text not null,
  created_at      timestamptz not null default now(),
  constraint wallet_ledger_delta_nonzero check (delta <> 0),
  constraint wallet_ledger_balance_non_negative check (balance_after >= 0),
  constraint wallet_ledger_idem_unique unique (tenant_id, idempotency_key),
  foreign key (tenant_id, wallet_type) references public.tenant_wallets (tenant_id, wallet_type)
);
create index wallet_ledger_tenant_created_idx on public.wallet_ledger (tenant_id, wallet_type, created_at desc);

-- Ledger is append-only for every role, the owner included.
create function private.wallet_ledger_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'wallet_ledger is append-only' using errcode = '42501';
end $$;
revoke all on function private.wallet_ledger_immutable() from public, anon, authenticated;

create trigger wallet_ledger_no_update_delete
  before update or delete on public.wallet_ledger
  for each row execute function private.wallet_ledger_immutable();
create trigger wallet_ledger_no_truncate
  before truncate on public.wallet_ledger
  for each statement execute function private.wallet_ledger_immutable();

alter table public.tenant_wallets enable row level security;
alter table public.tenant_wallets force  row level security;
alter table public.wallet_ledger  enable row level security;
alter table public.wallet_ledger  force  row level security;

revoke all on public.tenant_wallets, public.wallet_ledger from public, anon, authenticated;
grant select on public.tenant_wallets, public.wallet_ledger to authenticated;
grant select, insert, update, delete on public.tenant_wallets to service_role;
grant select, insert on public.wallet_ledger to service_role;

create policy tenant_wallets_select_finance on public.tenant_wallets
  for select to authenticated
  using (private.is_tenant_member(tenant_id,
         array['super_admin','trustee','principal','admin_staff']::public.membership_role[]));
create policy wallet_ledger_select_finance on public.wallet_ledger
  for select to authenticated
  using (private.is_tenant_member(tenant_id,
         array['super_admin','trustee','principal','admin_staff']::public.membership_role[]));

-- ---------------------------------------------------------------------------
-- Atomic debit. SQLSTATE P0402 = insufficient balance, P0404 = wallet missing.
-- The wallet row is locked first, so concurrent debits serialize and the
-- balance check cannot be raced. Replays with the same key return the original
-- ledger entry instead of debiting twice.
-- ---------------------------------------------------------------------------
create function public.wallet_debit(
  p_tenant_id       uuid,
  p_wallet_type     public.wallet_type,
  p_amount          bigint,
  p_reason          text,
  p_idempotency_key text,
  p_reference       text default null
) returns table (ledger_id uuid, balance_after bigint, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
  v_entry   public.wallet_ledger%rowtype;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = '22023';
  end if;

  select w.balance into v_balance
  from public.tenant_wallets w
  where w.tenant_id = p_tenant_id and w.wallet_type = p_wallet_type
  for update;
  if not found then
    raise exception 'wallet not found' using errcode = 'P0404';
  end if;

  select * into v_entry from public.wallet_ledger l
  where l.tenant_id = p_tenant_id and l.idempotency_key = p_idempotency_key;
  if found then
    return query select v_entry.id, v_entry.balance_after, true;
    return;
  end if;

  if v_balance < p_amount then
    raise exception 'insufficient balance' using errcode = 'P0402';
  end if;

  update public.tenant_wallets w
     set balance = w.balance - p_amount, updated_at = now()
   where w.tenant_id = p_tenant_id and w.wallet_type = p_wallet_type
  returning w.balance into v_balance;

  insert into public.wallet_ledger (tenant_id, wallet_type, delta, balance_after, reason, reference, idempotency_key)
  values (p_tenant_id, p_wallet_type, -p_amount, v_balance, p_reason, p_reference, p_idempotency_key)
  returning id into v_entry.id;

  return query select v_entry.id, v_balance, false;
end $$;

create function public.wallet_credit(
  p_tenant_id       uuid,
  p_wallet_type     public.wallet_type,
  p_amount          bigint,
  p_reason          text,
  p_idempotency_key text,
  p_reference       text default null
) returns table (ledger_id uuid, balance_after bigint, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
  v_entry   public.wallet_ledger%rowtype;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = '22023';
  end if;

  insert into public.tenant_wallets (tenant_id, wallet_type, balance)
  values (p_tenant_id, p_wallet_type, 0)
  on conflict (tenant_id, wallet_type) do nothing;

  select w.balance into v_balance
  from public.tenant_wallets w
  where w.tenant_id = p_tenant_id and w.wallet_type = p_wallet_type
  for update;

  select * into v_entry from public.wallet_ledger l
  where l.tenant_id = p_tenant_id and l.idempotency_key = p_idempotency_key;
  if found then
    return query select v_entry.id, v_entry.balance_after, true;
    return;
  end if;

  update public.tenant_wallets w
     set balance = w.balance + p_amount, updated_at = now()
   where w.tenant_id = p_tenant_id and w.wallet_type = p_wallet_type
  returning w.balance into v_balance;

  insert into public.wallet_ledger (tenant_id, wallet_type, delta, balance_after, reason, reference, idempotency_key)
  values (p_tenant_id, p_wallet_type, p_amount, v_balance, p_reason, p_reference, p_idempotency_key)
  returning id into v_entry.id;

  return query select v_entry.id, v_balance, false;
end $$;

revoke all on function public.wallet_debit(uuid, public.wallet_type, bigint, text, text, text)  from public, anon, authenticated;
revoke all on function public.wallet_credit(uuid, public.wallet_type, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.wallet_debit(uuid, public.wallet_type, bigint, text, text, text)  to service_role;
grant execute on function public.wallet_credit(uuid, public.wallet_type, bigint, text, text, text) to service_role;
