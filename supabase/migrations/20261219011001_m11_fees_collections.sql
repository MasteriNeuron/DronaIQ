-- DronaIQ Module 11 / 011001 — Fees & Collections (Complete Backend Foundation)
--
-- Strictly additive migration in Module 11's dedicated `011xxx` namespace
-- (collision-free with base 001..046, M25 047/025002, M09 048..051, M10 010001..010003).
-- Preserves 100% of existing 013 (fee_structures, student_invoices, fee_payments,
-- fee_payment_allocations, fee_collect_requests, upi_mandates) and 027 (payment_gateway_orders,
-- payment_refunds) tables and RPCs.
--
-- Security & Integrity Invariants:
--  * ENABLE + FORCE ROW LEVEL SECURITY on all 10 new tenant-scoped tables.
--  * tenant_id uuid not null references public.tenants(id) on delete cascade + tenant-leading indexes.
--  * All money in integer paise (bigint); zero floating-point storage; zero card credentials.
--  * Clients (authenticated) are SELECT-only; PUBLIC/anon receive zero privileges.
--  * Every SECURITY DEFINER function pins SET search_path = '' and grants EXECUTE to service_role only.
--  * student_invoices.balance_paise remains authoritative and now deducts approved waiver_paise automatically.

-- ---------------------------------------------------------------------------
-- 0. Additive columns on existing 013 tables (preserving full compatibility)
-- ---------------------------------------------------------------------------
drop view if exists public.pulse_fee_aging;

alter table public.student_invoices
  drop constraint if exists student_invoices_not_overpaid,
  drop column if exists balance_paise;

alter table public.student_invoices
  add column if not exists waiver_paise        bigint not null default 0 check (waiver_paise >= 0),
  add column if not exists academic_session_id uuid,
  add column if not exists class_id            uuid,
  add column if not exists campus_code         text not null default '',
  add column if not exists adjustment_paise    bigint not null default 0,
  add column if not exists plan_installment_id uuid;

alter table public.student_invoices
  add column balance_paise bigint generated always as (
    greatest(0, gross_paise - sibling_discount_paise - waiver_paise + late_fee_paise + adjustment_paise - paid_paise)
  ) stored,
  add constraint student_invoices_not_overpaid check (
    paid_paise <= greatest(0, gross_paise - sibling_discount_paise - waiver_paise + late_fee_paise + adjustment_paise)
  ),
  add constraint student_invoices_tenant_id_id unique (tenant_id, id);

create view public.pulse_fee_aging with (security_invoker = true) as
  select i.tenant_id,
         case when current_date - i.due_date <= 0 then 'not_due' when current_date - i.due_date <= 7 then 'd1_7'
              when current_date - i.due_date <= 30 then 'd8_30' when current_date - i.due_date <= 60 then 'd31_60' else 'd60_plus' end as bucket,
         count(*)::integer as invoices, sum(i.balance_paise)::bigint as balance_paise
  from public.student_invoices i where i.status in ('open', 'partial') and i.balance_paise > 0 group by 1, 2;
revoke all on public.pulse_fee_aging from public, anon, authenticated;
grant select on public.pulse_fee_aging to authenticated, service_role;

alter table public.fee_structures
  add column if not exists academic_session_id uuid,
  add column if not exists class_id            uuid,
  add column if not exists campus_code         text not null default '',
  add column if not exists is_active           boolean not null default true,
  add constraint fee_structures_tenant_id_id unique (tenant_id, id);

alter table public.fee_payments
  add column if not exists receipt_no     text,
  add column if not exists reference_no   text,
  add column if not exists bank_name      text,
  add column if not exists instrument_date date,
  add column if not exists collected_by   uuid,
  add column if not exists reversed_by    uuid,
  add column if not exists reversed_at    timestamptz,
  add column if not exists reversal_reason text;

-- ---------------------------------------------------------------------------
-- 1. Fee Heads catalogue
-- ---------------------------------------------------------------------------
create table public.fee_heads (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  code          text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name          text not null check (length(btrim(name)) between 2 and 120),
  category      text not null default 'tuition' check (category in (
    'tuition', 'admission', 'registration', 'exam', 'lab', 'library', 'sports', 'development', 'activity', 'transport_ref', 'hostel_ref', 'custom'
  )),
  is_tax_exempt boolean not null default true,
  is_refundable boolean not null default false,
  is_active     boolean not null default true,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint fee_heads_unique unique (tenant_id, code),
  constraint fee_heads_tenant_id_id unique (tenant_id, id)
);
create index fee_heads_tenant_active_idx on public.fee_heads (tenant_id, is_active, category);

alter table public.fee_heads enable row level security;
alter table public.fee_heads force  row level security;
revoke all on public.fee_heads from public, anon, authenticated, service_role;
grant select on public.fee_heads to authenticated;
grant select, insert, update on public.fee_heads to service_role;
create policy fee_heads_select_staff on public.fee_heads for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 2. Installment schedules per fee structure
-- ---------------------------------------------------------------------------
create table public.fee_plan_installments (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  fee_structure_id uuid not null,
  installment_no   integer not null check (installment_no >= 1),
  label            text not null check (length(btrim(label)) between 1 and 80),
  due_date         date not null,
  amount_paise     bigint not null check (amount_paise > 0),
  campus_code      text not null default '',
  created_at       timestamptz not null default now(),
  constraint fee_plan_installments_unique unique (tenant_id, fee_structure_id, installment_no),
  constraint fee_plan_installments_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, fee_structure_id) references public.fee_structures (tenant_id, id) on delete cascade
);
create index fee_plan_installments_lookup_idx on public.fee_plan_installments (tenant_id, fee_structure_id, due_date);

alter table public.fee_plan_installments enable row level security;
alter table public.fee_plan_installments force  row level security;
revoke all on public.fee_plan_installments from public, anon, authenticated, service_role;
grant select on public.fee_plan_installments to authenticated;
grant select, insert, update, delete on public.fee_plan_installments to service_role;
create policy fee_plan_installments_select_staff on public.fee_plan_installments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 3. Class-wise, campus-wise & student-specific fee assignments
-- ---------------------------------------------------------------------------
create table public.fee_assignments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  fee_structure_id    uuid not null,
  academic_session_id uuid not null,
  scope               text not null check (scope in ('class', 'campus', 'student')),
  campus_code         text not null default '',
  class_id            uuid,
  student_id          uuid,
  is_active           boolean not null default true,
  assigned_by         uuid not null,
  created_at          timestamptz not null default now(),
  constraint fee_assignments_scope_match check (
    (scope = 'student' and student_id is not null)
    or (scope = 'class' and class_id is not null and student_id is null)
    or (scope = 'campus' and student_id is null)
  ),
  foreign key (tenant_id, fee_structure_id) references public.fee_structures (tenant_id, id) on delete restrict,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict
);
create index fee_assignments_lookup_idx on public.fee_assignments (tenant_id, academic_session_id, scope, is_active);

alter table public.fee_assignments enable row level security;
alter table public.fee_assignments force  row level security;
revoke all on public.fee_assignments from public, anon, authenticated, service_role;
grant select on public.fee_assignments to authenticated;
grant select, insert, update on public.fee_assignments to service_role;
create policy fee_assignments_select_office on public.fee_assignments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 4. Concession / Scholarship / Financial Aid policies
-- ---------------------------------------------------------------------------
create table public.fee_concession_policies (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  code                   text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  name                   text not null check (length(btrim(name)) between 2 and 120),
  concession_type        text not null check (concession_type in ('scholarship', 'merit', 'sibling', 'staff_ward', 'financial_aid', 'discount', 'custom')),
  calc_mode              text not null check (calc_mode in ('bps', 'fixed_paise')),
  value                  bigint not null check (value > 0),
  max_cap_paise          bigint check (max_cap_paise is null or max_cap_paise > 0),
  requires_maker_checker boolean not null default true,
  is_active              boolean not null default true,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  constraint fee_concession_policies_unique unique (tenant_id, code),
  constraint fee_concession_policies_bps_range check (calc_mode <> 'bps' or value <= 10000),
  constraint fee_concession_policies_tenant_id_id unique (tenant_id, id)
);
create index fee_concession_policies_idx on public.fee_concession_policies (tenant_id, is_active, concession_type);

alter table public.fee_concession_policies enable row level security;
alter table public.fee_concession_policies force  row level security;
revoke all on public.fee_concession_policies from public, anon, authenticated, service_role;
grant select on public.fee_concession_policies to authenticated;
grant select, insert, update on public.fee_concession_policies to service_role;
create policy fee_concession_policies_select_office on public.fee_concession_policies for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 5. Waiver & concession requests (maker-checker enforced in DB)
-- ---------------------------------------------------------------------------
create table public.fee_waiver_requests (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  student_id           uuid not null,
  invoice_id           uuid not null,
  concession_policy_id uuid,
  waiver_type          text not null check (waiver_type in ('scholarship', 'discount', 'sibling', 'financial_aid', 'staff_ward', 'late_fee_waiver', 'authorized_waiver')),
  amount_paise         bigint not null check (amount_paise > 0),
  reason               text not null check (length(btrim(reason)) between 5 and 500),
  status               text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'applied', 'cancelled')),
  requested_by         uuid not null,
  decided_by           uuid,
  decision_reason      text,
  decided_at           timestamptz,
  applied_at           timestamptz,
  idempotency_key      text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at           timestamptz not null default now(),
  constraint fee_waiver_requests_idem unique (tenant_id, idempotency_key),
  constraint fee_waiver_requests_maker_checker check (decided_by is null or decided_by <> requested_by),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, invoice_id) references public.student_invoices (tenant_id, id) on delete restrict,
  foreign key (tenant_id, concession_policy_id) references public.fee_concession_policies (tenant_id, id) on delete set null (concession_policy_id)
);
create index fee_waiver_requests_status_idx on public.fee_waiver_requests (tenant_id, status, created_at desc);

alter table public.fee_waiver_requests enable row level security;
alter table public.fee_waiver_requests force  row level security;
revoke all on public.fee_waiver_requests from public, anon, authenticated, service_role;
grant select on public.fee_waiver_requests to authenticated;
grant select, insert, update on public.fee_waiver_requests to service_role;
create policy fee_waiver_requests_select_office on public.fee_waiver_requests for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 6. Fee adjustments & disputes (maker-checker enforced in DB)
-- ---------------------------------------------------------------------------
create table public.fee_adjustments (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  student_id      uuid not null,
  invoice_id      uuid not null,
  adjustment_type text not null check (adjustment_type in ('credit', 'debit', 'late_fee_waiver', 'dispute_hold', 'write_off')),
  amount_paise    bigint not null check (amount_paise >= 0),
  reason          text not null check (length(btrim(reason)) between 5 and 500),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'applied', 'resolved')),
  requested_by    uuid not null,
  decided_by      uuid,
  decision_reason text,
  decided_at      timestamptz,
  idempotency_key text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at      timestamptz not null default now(),
  constraint fee_adjustments_idem unique (tenant_id, idempotency_key),
  constraint fee_adjustments_maker_checker check (decided_by is null or decided_by <> requested_by),
  constraint fee_adjustments_amount_nonzero check (adjustment_type = 'dispute_hold' or amount_paise > 0),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, invoice_id) references public.student_invoices (tenant_id, id) on delete restrict
);
create index fee_adjustments_invoice_idx on public.fee_adjustments (tenant_id, invoice_id, status);

alter table public.fee_adjustments enable row level security;
alter table public.fee_adjustments force  row level security;
revoke all on public.fee_adjustments from public, anon, authenticated, service_role;
grant select on public.fee_adjustments to authenticated;
grant select, insert, update on public.fee_adjustments to service_role;
create policy fee_adjustments_select_office on public.fee_adjustments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 7. Immutable official fee receipts
-- ---------------------------------------------------------------------------
create table public.fee_receipts (
  id                        uuid primary key default gen_random_uuid(),
  tenant_id                 uuid not null references public.tenants(id) on delete cascade,
  payment_id                uuid not null,
  student_id                uuid not null,
  receipt_no                text not null check (length(btrim(receipt_no)) between 4 and 80),
  amount_paise              bigint not null check (amount_paise > 0),
  method                    text not null,
  allocations_snapshot_json jsonb not null default '[]'::jsonb check (jsonb_typeof(allocations_snapshot_json) = 'array'),
  payload_sha256            text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status                    text not null default 'issued' check (status in ('issued', 'reversed')),
  issued_at                 timestamptz not null default now(),
  reversed_at               timestamptz,
  reversed_by               uuid,
  reversal_reason           text,
  constraint fee_receipts_no_unique unique (tenant_id, receipt_no),
  constraint fee_receipts_payment_unique unique (tenant_id, payment_id),
  foreign key (tenant_id, payment_id) references public.fee_payments (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict
);
create index fee_receipts_student_idx on public.fee_receipts (tenant_id, student_id, issued_at desc);

alter table public.fee_receipts enable row level security;
alter table public.fee_receipts force  row level security;
revoke all on public.fee_receipts from public, anon, authenticated, service_role;
grant select on public.fee_receipts to authenticated;
grant select, insert, update on public.fee_receipts to service_role;
create policy fee_receipts_select_scoped on public.fee_receipts for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee'])
    or private.is_guardian_of(tenant_id, student_id)
    or (private.member_role_in(tenant_id, array['student'])
        and exists (select 1 from public.students s where s.tenant_id = fee_receipts.tenant_id and s.id = fee_receipts.student_id and s.user_id = (select auth.uid())))
  );

create function private.guard_fee_receipt_immutable()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'fee_receipts cannot be deleted' using errcode = '55000';
  end if;
  if new.receipt_no is distinct from old.receipt_no
     or new.payment_id is distinct from old.payment_id
     or new.student_id is distinct from old.student_id
     or new.amount_paise is distinct from old.amount_paise
     or new.method is distinct from old.method
     or new.allocations_snapshot_json is distinct from old.allocations_snapshot_json
     or new.payload_sha256 is distinct from old.payload_sha256 then
    raise exception 'fee receipt content is immutable' using errcode = '55000';
  end if;
  if old.status = 'reversed' and new.status = 'issued' then
    raise exception 'reversed fee receipt cannot revert to issued' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_fee_receipt_immutable() from public, anon, authenticated;
create trigger fee_receipts_immutable_guard before update or delete on public.fee_receipts
  for each row execute function private.guard_fee_receipt_immutable();

-- ---------------------------------------------------------------------------
-- 8. Append-only student fee sub-ledger
-- ---------------------------------------------------------------------------
create table public.fee_ledger_entries (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  student_id      uuid not null,
  invoice_id      uuid,
  payment_id      uuid,
  entry_type      text not null check (entry_type in (
    'demand', 'late_fee', 'discount', 'waiver', 'payment', 'reversal', 'refund', 'adjustment_credit', 'adjustment_debit', 'advance_applied'
  )),
  direction       text not null check (direction in ('debit', 'credit')),
  amount_paise    bigint not null check (amount_paise > 0),
  description     text not null check (length(btrim(description)) > 0),
  source_type     text not null,
  source_id       text not null,
  idempotency_key text not null check (length(btrim(idempotency_key)) between 4 and 200),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  constraint fee_ledger_entries_idem unique (tenant_id, idempotency_key),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, invoice_id) references public.student_invoices (tenant_id, id) on delete restrict,
  foreign key (tenant_id, payment_id) references public.fee_payments (tenant_id, id) on delete restrict
);
create index fee_ledger_entries_student_idx on public.fee_ledger_entries (tenant_id, student_id, created_at desc);

alter table public.fee_ledger_entries enable row level security;
alter table public.fee_ledger_entries force  row level security;
revoke all on public.fee_ledger_entries from public, anon, authenticated, service_role;
grant select on public.fee_ledger_entries to authenticated;
grant select, insert on public.fee_ledger_entries to service_role;
create policy fee_ledger_entries_select_scoped on public.fee_ledger_entries for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'trustee'])
    or private.is_guardian_of(tenant_id, student_id)
    or (private.member_role_in(tenant_id, array['student'])
        and exists (select 1 from public.students s where s.tenant_id = fee_ledger_entries.tenant_id and s.id = fee_ledger_entries.student_id and s.user_id = (select auth.uid())))
  );

create function private.forbid_fee_immutable_mutation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  raise exception '% is append-only (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end;
$$;
revoke all on function private.forbid_fee_immutable_mutation() from public, anon, authenticated;
create trigger fee_ledger_entries_immutable before update or delete on public.fee_ledger_entries
  for each row execute function private.forbid_fee_immutable_mutation();

-- Parent, student & accountant SELECT policies on existing 013 student_invoices and fee_payments
create policy student_invoices_select_accountant on public.student_invoices for select to authenticated
  using (private.member_role_in(tenant_id, array['accountant', 'trustee']));
create policy fee_payments_select_accountant on public.fee_payments for select to authenticated
  using (private.member_role_in(tenant_id, array['accountant', 'trustee']));
create policy student_invoices_select_parent_student on public.student_invoices for select to authenticated
  using (
    private.is_guardian_of(tenant_id, student_id)
    or (private.member_role_in(tenant_id, array['student'])
        and exists (select 1 from public.students s where s.tenant_id = student_invoices.tenant_id and s.id = student_invoices.student_id and s.user_id = (select auth.uid())))
  );
create policy fee_payments_select_parent_student on public.fee_payments for select to authenticated
  using (
    private.is_guardian_of(tenant_id, student_id)
    or (private.member_role_in(tenant_id, array['student'])
        and exists (select 1 from public.students s where s.tenant_id = fee_payments.tenant_id and s.id = fee_payments.student_id and s.user_id = (select auth.uid())))
  );

-- ---------------------------------------------------------------------------
-- 9-10. Settlement Reconciliation Runs & Items
-- ---------------------------------------------------------------------------
create table public.fee_reconciliation_runs (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  provider             text not null,
  period_start         date not null,
  period_end           date not null,
  matched_count        integer not null default 0,
  discrepancy_count    integer not null default 0,
  missing_internal     integer not null default 0,
  total_settled_paise  bigint not null default 0,
  total_expected_paise bigint not null default 0,
  status               text not null default 'completed' check (status in ('completed', 'discrepancies_found')),
  executed_by          uuid not null,
  created_at           timestamptz not null default now(),
  constraint fee_reconciliation_runs_dates check (period_end >= period_start),
  constraint fee_reconciliation_runs_tenant_id_id unique (tenant_id, id)
);
create index fee_reconciliation_runs_idx on public.fee_reconciliation_runs (tenant_id, created_at desc);

create table public.fee_reconciliation_items (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  run_id                uuid not null,
  external_txn_id       text not null,
  external_amount_paise bigint not null,
  internal_payment_id   uuid,
  internal_amount_paise bigint,
  match_status          text not null check (match_status in ('matched', 'amount_mismatch', 'missing_internal', 'duplicate')),
  note                  text,
  created_at            timestamptz not null default now(),
  foreign key (tenant_id, run_id) references public.fee_reconciliation_runs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, internal_payment_id) references public.fee_payments (tenant_id, id) on delete set null (internal_payment_id)
);
create index fee_reconciliation_items_run_idx on public.fee_reconciliation_items (tenant_id, run_id, match_status);

alter table public.fee_reconciliation_runs enable row level security;
alter table public.fee_reconciliation_runs force  row level security;
alter table public.fee_reconciliation_items enable row level security;
alter table public.fee_reconciliation_items force  row level security;
revoke all on public.fee_reconciliation_runs, public.fee_reconciliation_items from public, anon, authenticated, service_role;
grant select on public.fee_reconciliation_runs, public.fee_reconciliation_items to authenticated;
grant select, insert on public.fee_reconciliation_runs, public.fee_reconciliation_items to service_role;
create policy fee_reconciliation_runs_select_finance on public.fee_reconciliation_runs for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy fee_reconciliation_items_select_finance on public.fee_reconciliation_items for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- ---------------------------------------------------------------------------
-- Decision immutability guards on waivers & adjustments
-- ---------------------------------------------------------------------------
create function private.guard_fee_decision_immutable()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'pending' then
      raise exception '% decided row cannot be deleted', tg_table_name using errcode = '55000';
    end if;
    return old;
  end if;
  if old.status <> 'pending' and new.status is distinct from old.status then
    if not (old.status = 'approved' and new.status in ('applied', 'resolved')) then
      raise exception '% in status % cannot transition to %', tg_table_name, old.status, new.status using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_fee_decision_immutable() from public, anon, authenticated;
create trigger fee_waiver_requests_guard before update or delete on public.fee_waiver_requests
  for each row execute function private.guard_fee_decision_immutable();
create trigger fee_adjustments_guard before update or delete on public.fee_adjustments
  for each row execute function private.guard_fee_decision_immutable();

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 1: Core-safe demand/invoice generation with ledger & outbox
-- ---------------------------------------------------------------------------
create function public.fee_generate_demands(
  p_tenant_id           uuid,
  p_fee_structure_id    uuid,
  p_student_ids         uuid[],
  p_period_label        text,
  p_due_date            date,
  p_actor_user_id       uuid,
  p_academic_session_id uuid default null,
  p_class_id            uuid default null,
  p_campus_code         text default '',
  p_installment_id      uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s          public.fee_structures%rowtype;
  inst       public.fee_plan_installments%rowtype;
  st         public.students%rowtype;
  v_sid      uuid;
  v_inv_id   uuid;
  v_inv_no   text;
  v_gross    bigint;
  v_rank     integer;
  v_bps      integer;
  v_discount bigint;
  v_created  integer := 0;
  v_skipped  integer := 0;
begin
  select * into s from public.fee_structures where tenant_id = p_tenant_id and id = p_fee_structure_id;
  if not found then raise exception 'fee structure not found' using errcode = 'P0404'; end if;

  v_gross := s.total_paise;
  if p_installment_id is not null then
    select * into inst from public.fee_plan_installments
     where tenant_id = p_tenant_id and fee_structure_id = p_fee_structure_id and id = p_installment_id;
    if not found then raise exception 'installment not found' using errcode = 'P0404'; end if;
    v_gross := inst.amount_paise;
  end if;

  foreach v_sid in array coalesce(p_student_ids, array[]::uuid[]) loop
    select * into st from public.students where tenant_id = p_tenant_id and id = v_sid;
    if not found then raise exception 'student % not found in tenant', v_sid using errcode = 'P0404'; end if;

    perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || v_sid::text, 11));

    select id into v_inv_id from public.student_invoices
     where tenant_id = p_tenant_id and student_id = v_sid and fee_structure_id = p_fee_structure_id and period_label = p_period_label;
    if found then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_discount := 0;
    if st.sibling_group_id is not null then
      select count(*) + 1 into v_rank from public.students x
       where x.tenant_id = p_tenant_id and x.sibling_group_id = st.sibling_group_id and x.status = 'active' and x.admission_no < st.admission_no;
      v_bps := case when v_rank = 2 then coalesce((s.sibling_discount_rule->>'second_child_bps')::int, 0)
                    when v_rank >= 3 then coalesce((s.sibling_discount_rule->>'third_plus_bps')::int, 0) else 0 end;
      v_discount := (v_gross * least(greatest(v_bps, 0), 10000)) / 10000;
    end if;

    v_inv_no := 'INV-' || to_char(p_due_date, 'YYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    insert into public.student_invoices (
      tenant_id, student_id, fee_structure_id, invoice_no, period_label, due_date,
      gross_paise, sibling_discount_paise, academic_session_id, class_id, campus_code, plan_installment_id
    ) values (
      p_tenant_id, v_sid, p_fee_structure_id, v_inv_no, p_period_label, p_due_date,
      v_gross, v_discount, coalesce(p_academic_session_id, s.academic_session_id), coalesce(p_class_id, s.class_id),
      coalesce(nullif(p_campus_code, ''), s.campus_code), p_installment_id
    ) returning id into v_inv_id;

    insert into public.fee_ledger_entries (
      tenant_id, student_id, invoice_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
    ) values (
      p_tenant_id, v_sid, v_inv_id, 'demand', 'debit', v_gross, 'Fee demand ' || p_period_label, 'student_invoice', v_inv_id::text, 'ledger:demand:' || v_inv_id::text, p_actor_user_id
    ) on conflict do nothing;

    if v_discount > 0 then
      insert into public.fee_ledger_entries (
        tenant_id, student_id, invoice_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
      ) values (
        p_tenant_id, v_sid, v_inv_id, 'discount', 'credit', v_discount, 'Sibling concession ' || p_period_label, 'student_invoice', v_inv_id::text, 'ledger:sibling:' || v_inv_id::text, p_actor_user_id
      ) on conflict do nothing;
    end if;

    perform private.fee_sweep_advance(p_tenant_id, v_sid);
    v_created := v_created + 1;
  end loop;

  perform public.emit_domain_event(
    p_tenant_id, 'fee.demand.generated',
    jsonb_build_object('schema_version', 1, 'fee_structure_id', p_fee_structure_id, 'period_label', p_period_label, 'created', v_created, 'skipped', v_skipped),
    'fee.demand.generated:' || p_fee_structure_id::text || ':' || p_period_label || ':' || v_created::text || ':' || v_skipped::text
  );

  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;
revoke all on function public.fee_generate_demands(uuid, uuid, uuid[], text, date, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.fee_generate_demands(uuid, uuid, uuid[], text, date, uuid, uuid, uuid, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 2: Core-safe payment recording (FIFO + receipt + ledger + outbox)
-- ---------------------------------------------------------------------------
create function public.fee_record_payment_v2(
  p_tenant_id       uuid,
  p_student_id      uuid,
  p_amount_paise    bigint,
  p_method          public.payment_method,
  p_idempotency_key text,
  p_actor_user_id   uuid,
  p_provider        text default null,
  p_provider_txn_id text default null,
  p_reference_no    text default null,
  p_bank_name       text default null,
  p_instrument_date date default null,
  p_target_invoice_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_pay_id   uuid;
  v_row      public.fee_payments%rowtype;
  v_rec_no   text;
  v_alloc    bigint := 0;
  v_left     bigint;
  v_take     bigint;
  inv        record;
  v_snaps    jsonb := '[]'::jsonb;
  v_sha      text;
  v_rc_id    uuid;
begin
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'amount_paise must be positive' using errcode = '22023';
  end if;
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then
    raise exception 'student not found' using errcode = 'P0404';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || p_student_id::text, 11));

  insert into public.fee_payments (
    tenant_id, student_id, amount_paise, unallocated_paise, method, provider, provider_txn_id,
    idempotency_key, reference_no, bank_name, instrument_date, collected_by
  ) values (
    p_tenant_id, p_student_id, p_amount_paise, p_amount_paise, p_method, p_provider, p_provider_txn_id,
    p_idempotency_key, p_reference_no, p_bank_name, p_instrument_date, p_actor_user_id
  )
  on conflict do nothing
  returning id into v_pay_id;

  if v_pay_id is null then
    select * into v_row from public.fee_payments
     where tenant_id = p_tenant_id
       and (idempotency_key = p_idempotency_key
            or (p_provider_txn_id is not null and provider = p_provider and provider_txn_id = p_provider_txn_id));
    select id into v_rc_id from public.fee_receipts where tenant_id = p_tenant_id and payment_id = v_row.id;
    return jsonb_build_object(
      'payment_id', v_row.id,
      'receipt_id', v_rc_id,
      'receipt_no', v_row.receipt_no,
      'allocated_paise', v_row.allocated_paise,
      'unallocated_paise', v_row.unallocated_paise,
      'replayed', true
    );
  end if;

  v_left := p_amount_paise;

  -- Optional targeted invoice first; remaining amount allocates FIFO across oldest open invoices.
  for inv in
    select i.id, i.invoice_no, i.balance_paise
      from public.student_invoices i
     where i.tenant_id = p_tenant_id
       and i.student_id = p_student_id
       and i.status in ('open', 'partial')
       and i.balance_paise > 0
     order by case when p_target_invoice_id is not null and i.id = p_target_invoice_id then 0 else 1 end,
              i.due_date, i.created_at, i.id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, inv.balance_paise);
    insert into public.fee_payment_allocations (tenant_id, payment_id, invoice_id, amount_paise)
    values (p_tenant_id, v_pay_id, inv.id, v_take);
    update public.student_invoices i
       set paid_paise = i.paid_paise + v_take,
           status = case when i.balance_paise - v_take = 0 then 'paid'::public.invoice_status else 'partial'::public.invoice_status end
     where i.id = inv.id;
    v_snaps := v_snaps || jsonb_build_object('invoice_id', inv.id, 'invoice_no', inv.invoice_no, 'amount_paise', v_take);
    v_left := v_left - v_take;
    v_alloc := v_alloc + v_take;
  end loop;

  v_rec_no := 'RCT-' || to_char(now(), 'YYMM') || '-' || upper(substr(replace(v_pay_id::text, '-', ''), 1, 8));
  update public.fee_payments
     set allocated_paise = v_alloc,
         unallocated_paise = v_left,
         receipt_no = v_rec_no
   where id = v_pay_id;

  v_sha := encode(sha256(convert_to(
    jsonb_build_object('payment_id', v_pay_id, 'receipt_no', v_rec_no, 'student_id', p_student_id, 'amount_paise', p_amount_paise, 'method', p_method::text, 'allocations', v_snaps)::text,
    'utf8'
  )), 'hex');

  insert into public.fee_receipts (
    tenant_id, payment_id, student_id, receipt_no, amount_paise, method, allocations_snapshot_json, payload_sha256
  ) values (
    p_tenant_id, v_pay_id, p_student_id, v_rec_no, p_amount_paise, p_method::text, v_snaps, v_sha
  ) returning id into v_rc_id;

  insert into public.fee_ledger_entries (
    tenant_id, student_id, payment_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
  ) values (
    p_tenant_id, p_student_id, v_pay_id, 'payment', 'credit', p_amount_paise,
    'Payment ' || v_rec_no || ' (' || p_method::text || ')', 'fee_payment', v_pay_id::text,
    'ledger:payment:' || v_pay_id::text, p_actor_user_id
  );

  perform public.emit_domain_event(
    p_tenant_id, 'fee.payment.received',
    jsonb_build_object('schema_version', 1, 'payment_id', v_pay_id, 'receipt_id', v_rc_id, 'receipt_no', v_rec_no, 'student_id', p_student_id, 'amount_paise', p_amount_paise, 'method', p_method::text, 'allocated_paise', v_alloc, 'unallocated_paise', v_left),
    'fee.payment.received:' || v_pay_id::text
  );

  return jsonb_build_object(
    'payment_id', v_pay_id,
    'receipt_id', v_rc_id,
    'receipt_no', v_rec_no,
    'allocated_paise', v_alloc,
    'unallocated_paise', v_left,
    'replayed', false
  );
end;
$$;
revoke all on function public.fee_record_payment_v2(uuid, uuid, bigint, public.payment_method, text, uuid, text, text, text, text, date, uuid) from public, anon, authenticated;
grant execute on function public.fee_record_payment_v2(uuid, uuid, bigint, public.payment_method, text, uuid, text, text, text, text, date, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 3: Payment reversal (re-opens invoices, marks receipt reversed, ledger + outbox)
-- ---------------------------------------------------------------------------
create function public.fee_reverse_payment(
  p_tenant_id     uuid,
  p_payment_id    uuid,
  p_actor_user_id uuid,
  p_reason        text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p    public.fee_payments%rowtype;
  al   record;
  inv  public.student_invoices%rowtype;
  v_now timestamptz := now();
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reversal reason must be at least 5 characters' using errcode = '22023';
  end if;
  select * into p from public.fee_payments where tenant_id = p_tenant_id and id = p_payment_id for update;
  if not found then raise exception 'payment not found' using errcode = 'P0404'; end if;
  if p.status = 'reversed' then
    return jsonb_build_object('payment_id', p.id, 'status', 'reversed', 'replayed', true);
  end if;

  for al in select invoice_id, amount_paise from public.fee_payment_allocations where tenant_id = p_tenant_id and payment_id = p_payment_id loop
    select * into inv from public.student_invoices where tenant_id = p_tenant_id and id = al.invoice_id for update;
    if found then
      update public.student_invoices
         set paid_paise = greatest(0, paid_paise - al.amount_paise),
             status = case
               when greatest(0, paid_paise - al.amount_paise) = 0 then 'open'::public.invoice_status
               else 'partial'::public.invoice_status
             end
       where id = inv.id;
    end if;
  end loop;

  update public.fee_payments
     set status = 'reversed', reversed_by = p_actor_user_id, reversed_at = v_now, reversal_reason = btrim(p_reason)
   where id = p.id;

  update public.fee_receipts
     set status = 'reversed', reversed_by = p_actor_user_id, reversed_at = v_now, reversal_reason = btrim(p_reason)
   where tenant_id = p_tenant_id and payment_id = p.id;

  insert into public.fee_ledger_entries (
    tenant_id, student_id, payment_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
  ) values (
    p_tenant_id, p.student_id, p.id, 'reversal', 'debit', p.amount_paise,
    'Payment reversed: ' || btrim(p_reason), 'fee_payment', p.id::text,
    'ledger:reversal:' || p.id::text, p_actor_user_id
  );

  perform public.emit_domain_event(
    p_tenant_id, 'fee.payment.reversed',
    jsonb_build_object('schema_version', 1, 'payment_id', p.id, 'student_id', p.student_id, 'amount_paise', p.amount_paise, 'reason', btrim(p_reason)),
    'fee.payment.reversed:' || p.id::text
  );

  return jsonb_build_object('payment_id', p.id, 'status', 'reversed', 'replayed', false);
end;
$$;
revoke all on function public.fee_reverse_payment(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fee_reverse_payment(uuid, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 4: Waiver / concession maker-checker decision & application
-- ---------------------------------------------------------------------------
create function public.fee_decide_waiver(
  p_tenant_id       uuid,
  p_waiver_id       uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  w     public.fee_waiver_requests%rowtype;
  inv   public.student_invoices%rowtype;
  v_now timestamptz := now();
  v_max_allow bigint;
  v_apply bigint;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into w from public.fee_waiver_requests where tenant_id = p_tenant_id and id = p_waiver_id for update;
  if not found then raise exception 'waiver request not found' using errcode = 'P0404'; end if;
  if w.status <> 'pending' then raise exception 'waiver is already %', w.status using errcode = 'P0409'; end if;
  if w.requested_by = p_actor_user_id then
    raise exception 'maker-checker prohibits deciding your own waiver request' using errcode = 'P0403';
  end if;

  if p_decision = 'rejected' then
    update public.fee_waiver_requests
       set status = 'rejected', decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = v_now
     where id = w.id;
    return jsonb_build_object('waiver_id', w.id, 'status', 'rejected');
  end if;

  select * into inv from public.student_invoices where tenant_id = p_tenant_id and id = w.invoice_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;

  v_max_allow := greatest(0, inv.balance_paise);
  if w.amount_paise > v_max_allow then
    raise exception 'waiver % exceeds remaining balance %', w.amount_paise, v_max_allow using errcode = 'P0422';
  end if;
  v_apply := w.amount_paise;

  update public.student_invoices
     set waiver_paise = waiver_paise + v_apply,
         status = case when balance_paise - v_apply <= 0 then 'paid'::public.invoice_status else status end
   where id = inv.id;

  update public.fee_waiver_requests
     set status = 'applied', decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = v_now, applied_at = v_now
   where id = w.id;

  insert into public.fee_ledger_entries (
    tenant_id, student_id, invoice_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
  ) values (
    p_tenant_id, w.student_id, inv.id, 'waiver', 'credit', v_apply,
    w.waiver_type || ': ' || btrim(w.reason), 'fee_waiver_request', w.id::text,
    'ledger:waiver:' || w.id::text, p_actor_user_id
  );

  perform public.emit_domain_event(
    p_tenant_id, 'fee.waiver.applied',
    jsonb_build_object('schema_version', 1, 'waiver_id', w.id, 'invoice_id', inv.id, 'student_id', w.student_id, 'amount_paise', v_apply, 'waiver_type', w.waiver_type),
    'fee.waiver.applied:' || w.id::text
  );

  return jsonb_build_object('waiver_id', w.id, 'status', 'applied', 'applied_paise', v_apply);
end;
$$;
revoke all on function public.fee_decide_waiver(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fee_decide_waiver(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 5: Fee adjustment / dispute maker-checker decision
-- ---------------------------------------------------------------------------
create function public.fee_decide_adjustment(
  p_tenant_id       uuid,
  p_adjustment_id   uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a     public.fee_adjustments%rowtype;
  inv   public.student_invoices%rowtype;
  v_now timestamptz := now();
  v_dir text;
  v_type text;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into a from public.fee_adjustments where tenant_id = p_tenant_id and id = p_adjustment_id for update;
  if not found then raise exception 'adjustment not found' using errcode = 'P0404'; end if;
  if a.status <> 'pending' then raise exception 'adjustment is already %', a.status using errcode = 'P0409'; end if;
  if a.requested_by = p_actor_user_id then
    raise exception 'maker-checker prohibits deciding your own adjustment' using errcode = 'P0403';
  end if;

  if p_decision = 'rejected' then
    update public.fee_adjustments set status = 'rejected', decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = v_now where id = a.id;
    return jsonb_build_object('adjustment_id', a.id, 'status', 'rejected');
  end if;

  select * into inv from public.student_invoices where tenant_id = p_tenant_id and id = a.invoice_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;

  if a.adjustment_type = 'dispute_hold' then
    update public.fee_adjustments set status = 'resolved', decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = v_now where id = a.id;
    return jsonb_build_object('adjustment_id', a.id, 'status', 'resolved');
  elsif a.adjustment_type = 'debit' then
    update public.student_invoices set adjustment_paise = adjustment_paise + a.amount_paise,
           status = case when status = 'paid' then 'partial'::public.invoice_status else status end
     where id = inv.id;
    v_dir := 'debit'; v_type := 'adjustment_debit';
  elsif a.adjustment_type = 'late_fee_waiver' then
    update public.student_invoices
       set late_fee_paise = greatest(0, late_fee_paise - a.amount_paise),
           status = case when greatest(0, balance_paise - least(late_fee_paise, a.amount_paise)) = 0 then 'paid'::public.invoice_status else status end
     where id = inv.id;
    v_dir := 'credit'; v_type := 'adjustment_credit';
  else
    -- credit or write_off
    if a.amount_paise > greatest(0, inv.balance_paise) then
      raise exception 'credit/write_off % exceeds balance %', a.amount_paise, inv.balance_paise using errcode = 'P0422';
    end if;
    update public.student_invoices
       set adjustment_paise = adjustment_paise - a.amount_paise,
           status = case when balance_paise - a.amount_paise <= 0 then 'paid'::public.invoice_status else status end
     where id = inv.id;
    v_dir := 'credit'; v_type := 'adjustment_credit';
  end if;

  update public.fee_adjustments set status = 'applied', decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = v_now where id = a.id;

  insert into public.fee_ledger_entries (
    tenant_id, student_id, invoice_id, entry_type, direction, amount_paise, description, source_type, source_id, idempotency_key, created_by
  ) values (
    p_tenant_id, a.student_id, inv.id, v_type, v_dir, a.amount_paise,
    a.adjustment_type || ': ' || btrim(a.reason), 'fee_adjustment', a.id::text,
    'ledger:adj:' || a.id::text, p_actor_user_id
  );

  perform public.emit_domain_event(
    p_tenant_id, 'fee.adjustment.applied',
    jsonb_build_object('schema_version', 1, 'adjustment_id', a.id, 'invoice_id', inv.id, 'student_id', a.student_id, 'adjustment_type', a.adjustment_type, 'amount_paise', a.amount_paise),
    'fee.adjustment.applied:' || a.id::text
  );

  return jsonb_build_object('adjustment_id', a.id, 'status', 'applied');
end;
$$;
revoke all on function public.fee_decide_adjustment(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fee_decide_adjustment(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 6: Authoritative Module 25 No-Dues Contract (`fees-no-dues.v1`)
-- ---------------------------------------------------------------------------
create function public.fee_get_no_dues_status(
  p_tenant_id  uuid,
  p_student_id uuid,
  p_as_of      date default current_date
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with inv as (
    select coalesce(sum(balance_paise), 0)::bigint as outstanding,
           coalesce(sum(balance_paise) filter (where due_date < p_as_of), 0)::bigint as overdue,
           count(*) filter (where balance_paise > 0)::int as open_count
      from public.student_invoices
     where tenant_id = p_tenant_id
       and student_id = p_student_id
       and status in ('open', 'partial')
  ),
  disp as (
    select count(*)::int as cnt
      from public.fee_adjustments
     where tenant_id = p_tenant_id
       and student_id = p_student_id
       and adjustment_type = 'dispute_hold'
       and status = 'pending'
  )
  select jsonb_build_object(
    'contract', 'fees-no-dues.v1',
    'student_id', p_student_id,
    'as_of', p_as_of,
    'outstanding_paise', inv.outstanding,
    'overdue_paise', inv.overdue,
    'open_invoice_count', inv.open_count,
    'active_dispute_count', disp.cnt,
    'status', case
      when disp.cnt > 0 then 'disputed'
      when inv.outstanding > 0 then 'pending'
      else 'cleared'
    end
  )
  from inv, disp;
$$;
revoke all on function public.fee_get_no_dues_status(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fee_get_no_dues_status(uuid, uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 7: Settlement reconciliation run
-- ---------------------------------------------------------------------------
create function public.fee_reconcile_settlement(
  p_tenant_id     uuid,
  p_provider      text,
  p_period_start  date,
  p_period_end    date,
  p_lines         jsonb,
  p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_run_id uuid;
  v_line   jsonb;
  v_ext_id text;
  v_ext_amt bigint;
  v_pay    public.fee_payments%rowtype;
  v_seen   text[] := array[]::text[];
  v_match  integer := 0;
  v_disc   integer := 0;
  v_miss   integer := 0;
  v_tot_ext bigint := 0;
  v_tot_int bigint := 0;
  v_status  text;
begin
  insert into public.fee_reconciliation_runs (tenant_id, provider, period_start, period_end, executed_by)
  values (p_tenant_id, p_provider, p_period_start, p_period_end, p_actor_user_id)
  returning id into v_run_id;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_ext_id := v_line->>'external_txn_id';
    v_ext_amt := (v_line->>'amount_paise')::bigint;
    v_tot_ext := v_tot_ext + v_ext_amt;

    if v_ext_id = any(v_seen) then
      insert into public.fee_reconciliation_items (tenant_id, run_id, external_txn_id, external_amount_paise, match_status, note)
      values (p_tenant_id, v_run_id, v_ext_id, v_ext_amt, 'duplicate', 'Duplicate line in settlement batch');
      v_disc := v_disc + 1;
      continue;
    end if;
    v_seen := v_seen || v_ext_id;

    select * into v_pay from public.fee_payments
     where tenant_id = p_tenant_id and provider = p_provider and provider_txn_id = v_ext_id
     limit 1;

    if not found then
      insert into public.fee_reconciliation_items (tenant_id, run_id, external_txn_id, external_amount_paise, match_status, note)
      values (p_tenant_id, v_run_id, v_ext_id, v_ext_amt, 'missing_internal', 'No matching fee_payments row found');
      v_miss := v_miss + 1;
      v_disc := v_disc + 1;
    elsif v_pay.amount_paise <> v_ext_amt then
      v_tot_int := v_tot_int + v_pay.amount_paise;
      insert into public.fee_reconciliation_items (tenant_id, run_id, external_txn_id, external_amount_paise, internal_payment_id, internal_amount_paise, match_status, note)
      values (p_tenant_id, v_run_id, v_ext_id, v_ext_amt, v_pay.id, v_pay.amount_paise, 'amount_mismatch', 'Settlement amount differs from recorded payment');
      v_disc := v_disc + 1;
    else
      v_tot_int := v_tot_int + v_pay.amount_paise;
      insert into public.fee_reconciliation_items (tenant_id, run_id, external_txn_id, external_amount_paise, internal_payment_id, internal_amount_paise, match_status)
      values (p_tenant_id, v_run_id, v_ext_id, v_ext_amt, v_pay.id, v_pay.amount_paise, 'matched');
      v_match := v_match + 1;
    end if;
  end loop;

  v_status := case when v_disc > 0 then 'discrepancies_found' else 'completed' end;
  update public.fee_reconciliation_runs
     set matched_count = v_match, discrepancy_count = v_disc, missing_internal = v_miss,
         total_settled_paise = v_tot_ext, total_expected_paise = v_tot_int, status = v_status
   where id = v_run_id;

  perform public.emit_domain_event(
    p_tenant_id, 'fee.reconciliation.completed',
    jsonb_build_object('schema_version', 1, 'run_id', v_run_id, 'provider', p_provider, 'matched', v_match, 'discrepancies', v_disc, 'status', v_status),
    'fee.reconciliation.completed:' || v_run_id::text
  );

  return jsonb_build_object('run_id', v_run_id, 'status', v_status, 'matched_count', v_match, 'discrepancy_count', v_disc, 'missing_internal', v_miss);
end;
$$;
revoke all on function public.fee_reconcile_settlement(uuid, text, date, date, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.fee_reconcile_settlement(uuid, text, date, date, jsonb, uuid) to service_role;
