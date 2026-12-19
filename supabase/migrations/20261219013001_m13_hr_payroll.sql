-- DronaIQ Module 13 / 013001 — HR & Payroll (Complete Backend Completion)
--
-- Strictly additive migration in Module 13's dedicated `013xxx` namespace
-- (collision-free with base 001..046, M25 047/025002, M09 048..051, M10 010xxx, M11 011xxx, M12 012xxx).
-- Preserves 100% of existing 032 tables (leave_policies, staff_leave_balances, staff_leave_requests,
-- job_openings, job_applications, staff_salary_structures, payroll_runs, payroll_slips).
-- Recruitment (Module 14) tables remain untouched.
--
-- Security & Privacy Invariants:
--  * ENABLE + FORCE ROW LEVEL SECURITY on all 10 new tenant-scoped tables.
--  * Confidential salary, loan, reimbursement, FnF & statutory data restricted to HR/principal/self.
--  * Zero raw PAN / bank account / Aadhaar numbers stored (only masked last-4 or external references).
--  * Clients (authenticated) are SELECT-only; PUBLIC/anon receive zero privileges.
--  * Every SECURITY DEFINER function pins SET search_path = '' and grants EXECUTE to service_role only.

-- ---------------------------------------------------------------------------
-- 1. Versioned Indian statutory policies (no hardcoded changing rates)
-- ---------------------------------------------------------------------------
create table public.hr_statutory_policies (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  policy_code              text not null check (policy_code ~ '^[a-z][a-z0-9_]{1,39}$'),
  version_number           integer not null check (version_number >= 1),
  effective_from           date not null,
  effective_to             date,
  epf_wage_cap_paise       bigint not null default 1500000 check (epf_wage_cap_paise >= 0),
  epf_employee_bps         integer not null default 1200 check (epf_employee_bps between 0 and 10000),
  epf_employer_bps         integer not null default 1200 check (epf_employer_bps between 0 and 10000),
  esic_gross_ceiling_paise bigint not null default 2100000 check (esic_gross_ceiling_paise >= 0),
  esic_employee_bps        integer not null default 75 check (esic_employee_bps between 0 and 10000),
  esic_employer_bps        integer not null default 325 check (esic_employer_bps between 0 and 10000),
  pt_slabs_json            jsonb not null default '{}'::jsonb check (jsonb_typeof(pt_slabs_json) = 'object'),
  gratuity_min_years       integer not null default 5 check (gratuity_min_years >= 0),
  gratuity_max_paise       bigint not null default 200000000 check (gratuity_max_paise >= 0),
  is_locked                boolean not null default false,
  created_by               uuid,
  created_at               timestamptz not null default now(),
  constraint hr_statutory_policies_unique unique (tenant_id, policy_code, version_number),
  constraint hr_statutory_policies_dates check (effective_to is null or effective_to >= effective_from)
);
create index hr_statutory_policies_lookup_idx on public.hr_statutory_policies (tenant_id, policy_code, effective_from desc);

alter table public.hr_statutory_policies enable row level security;
alter table public.hr_statutory_policies force  row level security;
revoke all on public.hr_statutory_policies from public, anon, authenticated, service_role;
grant select on public.hr_statutory_policies to authenticated;
grant select, insert, update on public.hr_statutory_policies to service_role;
create policy hr_statutory_policies_select_hr on public.hr_statutory_policies for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));

create function private.guard_locked_statutory_policy()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.is_locked then
    raise exception 'locked statutory policy version is immutable' using errcode = '55000';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.guard_locked_statutory_policy() from public, anon, authenticated;
create trigger hr_statutory_policies_lock_guard before update or delete on public.hr_statutory_policies
  for each row execute function private.guard_locked_statutory_policy();

-- ---------------------------------------------------------------------------
-- 2. Work shifts (attendance & overtime calculation)
-- ---------------------------------------------------------------------------
create table public.hr_work_shifts (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  code                       text not null check (code ~ '^[A-Za-z0-9._-]{1,32}$'),
  name                       text not null check (length(btrim(name)) between 2 and 100),
  start_time                 time not null,
  end_time                   time not null,
  break_minutes              integer not null default 30 check (break_minutes between 0 and 180),
  min_full_day_minutes       integer not null default 420 check (min_full_day_minutes between 60 and 960),
  overtime_threshold_minutes integer not null default 480 check (overtime_threshold_minutes between 60 and 1080),
  is_active                  boolean not null default true,
  created_at                 timestamptz not null default now(),
  constraint hr_work_shifts_unique unique (tenant_id, code),
  constraint hr_work_shifts_tenant_id_id unique (tenant_id, id)
);
create index hr_work_shifts_tenant_idx on public.hr_work_shifts (tenant_id, is_active);

alter table public.hr_work_shifts enable row level security;
alter table public.hr_work_shifts force  row level security;
revoke all on public.hr_work_shifts from public, anon, authenticated, service_role;
grant select on public.hr_work_shifts to authenticated;
grant select, insert, update on public.hr_work_shifts to service_role;
create policy hr_work_shifts_select_staff on public.hr_work_shifts for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher']));

-- ---------------------------------------------------------------------------
-- 3. Extended Employee HR Master (masked identifiers only, no raw PAN/bank)
-- ---------------------------------------------------------------------------
create table public.hr_employee_records (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  staff_id          uuid not null,
  manager_staff_id  uuid,
  campus_code       text not null default '',
  employment_type   text not null default 'permanent' check (employment_type in ('permanent', 'probation', 'contract', 'part_time', 'visiting')),
  pay_grade         text,
  confirmation_date date,
  work_shift_id     uuid,
  pan_last4         text check (pan_last4 is null or pan_last4 ~ '^[A-Z0-9]{4}$'),
  bank_ifsc         text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_account_last4 text check (bank_account_last4 is null or bank_account_last4 ~ '^[0-9]{4}$'),
  uan_ref           text check (uan_ref is null or length(uan_ref) <= 24),
  esic_ref          text check (esic_ref is null or length(esic_ref) <= 24),
  separation_date   date,
  separation_reason text,
  updated_at        timestamptz not null default now(),
  constraint hr_employee_records_staff_unique unique (tenant_id, staff_id),
  constraint hr_employee_records_not_own_manager check (manager_staff_id is null or manager_staff_id <> staff_id),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, manager_staff_id) references public.staff_profiles (tenant_id, id) on delete set null (manager_staff_id),
  foreign key (tenant_id, work_shift_id) references public.hr_work_shifts (tenant_id, id) on delete set null (work_shift_id)
);
create index hr_employee_records_mgr_idx on public.hr_employee_records (tenant_id, manager_staff_id);

alter table public.hr_employee_records enable row level security;
alter table public.hr_employee_records force  row level security;
revoke all on public.hr_employee_records from public, anon, authenticated, service_role;
grant select on public.hr_employee_records to authenticated;
grant select, insert, update on public.hr_employee_records to service_role;
create policy hr_employee_records_select_scoped on public.hr_employee_records for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant'])
    or private.is_own_staff(tenant_id, staff_id)
  );

-- ---------------------------------------------------------------------------
-- 4. Append-only employment lifecycle history
-- ---------------------------------------------------------------------------
create table public.hr_employment_events (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  staff_id       uuid not null,
  event_type     text not null check (event_type in (
    'joining', 'confirmation', 'transfer', 'promotion', 'salary_revision', 'suspension', 'resignation', 'separation', 'retirement'
  )),
  effective_date date not null,
  details_json   jsonb not null default '{}'::jsonb check (jsonb_typeof(details_json) = 'object'),
  recorded_by    uuid not null,
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade
);
create index hr_employment_events_staff_idx on public.hr_employment_events (tenant_id, staff_id, effective_date desc);

alter table public.hr_employment_events enable row level security;
alter table public.hr_employment_events force  row level security;
revoke all on public.hr_employment_events from public, anon, authenticated, service_role;
grant select on public.hr_employment_events to authenticated;
grant select, insert on public.hr_employment_events to service_role;
create policy hr_employment_events_select_scoped on public.hr_employment_events for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or private.is_own_staff(tenant_id, staff_id)
  );

create function private.forbid_hr_append_only_mutation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  raise exception '% is append-only (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end;
$$;
revoke all on function private.forbid_hr_append_only_mutation() from public, anon, authenticated;
create trigger hr_employment_events_immutable before update or delete on public.hr_employment_events
  for each row execute function private.forbid_hr_append_only_mutation();

-- ---------------------------------------------------------------------------
-- 5-6. Employee loans, salary advances & recovery schedule
-- ---------------------------------------------------------------------------
create table public.hr_loans (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  staff_id           uuid not null,
  loan_type          text not null check (loan_type in ('loan', 'advance')),
  principal_paise    bigint not null check (principal_paise > 0),
  installment_paise  bigint not null check (installment_paise > 0),
  total_installments integer not null check (total_installments between 1 and 120),
  remaining_paise    bigint not null check (remaining_paise >= 0),
  paid_installments  integer not null default 0 check (paid_installments >= 0),
  status             text not null default 'pending' check (status in ('pending', 'active', 'settled', 'rejected', 'cancelled')),
  reason             text not null check (length(btrim(reason)) between 3 and 500),
  requested_by       uuid not null,
  approved_by        uuid,
  decision_reason    text,
  decided_at         timestamptz,
  idempotency_key    text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at         timestamptz not null default now(),
  constraint hr_loans_idem unique (tenant_id, idempotency_key),
  constraint hr_loans_maker_checker check (approved_by is null or approved_by <> requested_by),
  constraint hr_loans_remaining_cap check (remaining_paise <= principal_paise),
  constraint hr_loans_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);
create index hr_loans_staff_idx on public.hr_loans (tenant_id, staff_id, status);

create table public.hr_loan_repayments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  loan_id             uuid not null,
  payroll_run_id      uuid,
  amount_paise        bigint not null check (amount_paise > 0),
  balance_after_paise bigint not null check (balance_after_paise >= 0),
  idempotency_key     text not null check (length(btrim(idempotency_key)) between 4 and 160),
  recorded_by         uuid not null,
  recorded_at         timestamptz not null default now(),
  constraint hr_loan_repayments_idem unique (tenant_id, idempotency_key),
  foreign key (tenant_id, loan_id) references public.hr_loans (tenant_id, id) on delete restrict
);
create index hr_loan_repayments_loan_idx on public.hr_loan_repayments (tenant_id, loan_id, recorded_at desc);

alter table public.hr_loans enable row level security;
alter table public.hr_loans force  row level security;
alter table public.hr_loan_repayments enable row level security;
alter table public.hr_loan_repayments force  row level security;
revoke all on public.hr_loans, public.hr_loan_repayments from public, anon, authenticated, service_role;
grant select on public.hr_loans, public.hr_loan_repayments to authenticated;
grant select, insert, update on public.hr_loans to service_role;
grant select, insert on public.hr_loan_repayments to service_role;
create policy hr_loans_select_scoped on public.hr_loans for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']) or private.is_own_staff(tenant_id, staff_id));
create policy hr_loan_repayments_select_scoped on public.hr_loan_repayments for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant'])
    or exists (select 1 from public.hr_loans l where l.tenant_id = hr_loan_repayments.tenant_id and l.id = hr_loan_repayments.loan_id and private.is_own_staff(l.tenant_id, l.staff_id))
  );
create trigger hr_loan_repayments_immutable before update or delete on public.hr_loan_repayments
  for each row execute function private.forbid_hr_append_only_mutation();

-- ---------------------------------------------------------------------------
-- 7. Reimbursements & expense claims (maker-checker)
-- ---------------------------------------------------------------------------
create table public.hr_reimbursements (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  staff_id          uuid not null,
  category          text not null check (category in ('travel', 'medical', 'books', 'training', 'food', 'communication', 'other')),
  amount_paise      bigint not null check (amount_paise > 0),
  description       text not null check (length(btrim(description)) between 3 and 500),
  receipt_vault_key text check (receipt_vault_key is null or (receipt_vault_key !~* '^(https?://|data:|/)' and receipt_vault_key !~ '\.\.')),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'paid')),
  requested_by      uuid not null,
  decided_by        uuid,
  decision_reason   text,
  decided_at        timestamptz,
  idempotency_key   text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at        timestamptz not null default now(),
  constraint hr_reimbursements_idem unique (tenant_id, idempotency_key),
  constraint hr_reimbursements_maker_checker check (decided_by is null or decided_by <> requested_by),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);
create index hr_reimbursements_staff_idx on public.hr_reimbursements (tenant_id, staff_id, status);

alter table public.hr_reimbursements enable row level security;
alter table public.hr_reimbursements force  row level security;
revoke all on public.hr_reimbursements from public, anon, authenticated, service_role;
grant select on public.hr_reimbursements to authenticated;
grant select, insert, update on public.hr_reimbursements to service_role;
create policy hr_reimbursements_select_scoped on public.hr_reimbursements for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']) or private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------
-- 8. Bonuses, incentives, overtime, arrears & salary-revision adjustments
-- ---------------------------------------------------------------------------
create table public.hr_payroll_adjustments (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  staff_id        uuid not null,
  pay_year        integer not null check (pay_year between 2000 and 2100),
  pay_month       smallint not null check (pay_month between 1 and 12),
  adjustment_type text not null check (adjustment_type in ('bonus', 'incentive', 'overtime', 'arrear', 'revision_diff', 'deduction')),
  amount_paise    bigint not null check (amount_paise > 0),
  reason          text not null check (length(btrim(reason)) between 3 and 500),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'applied')),
  created_by      uuid not null,
  approved_by     uuid,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  constraint hr_payroll_adjustments_maker_checker check (approved_by is null or approved_by <> created_by),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);
create index hr_payroll_adjustments_period_idx on public.hr_payroll_adjustments (tenant_id, pay_year, pay_month, status);

alter table public.hr_payroll_adjustments enable row level security;
alter table public.hr_payroll_adjustments force  row level security;
revoke all on public.hr_payroll_adjustments from public, anon, authenticated, service_role;
grant select on public.hr_payroll_adjustments to authenticated;
grant select, insert, update on public.hr_payroll_adjustments to service_role;
create policy hr_payroll_adjustments_select_scoped on public.hr_payroll_adjustments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']) or private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------
-- 9. Full-and-final (FnF) separation settlements (immutable once finalized)
-- ---------------------------------------------------------------------------
create table public.hr_fnf_settlements (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  staff_id               uuid not null,
  separation_date        date not null,
  unpaid_salary_paise    bigint not null default 0 check (unpaid_salary_paise >= 0),
  leave_encashment_paise bigint not null default 0 check (leave_encashment_paise >= 0),
  gratuity_paise         bigint not null default 0 check (gratuity_paise >= 0),
  bonus_arrears_paise    bigint not null default 0 check (bonus_arrears_paise >= 0),
  loan_recovery_paise    bigint not null default 0 check (loan_recovery_paise >= 0),
  notice_recovery_paise  bigint not null default 0 check (notice_recovery_paise >= 0),
  net_payable_paise      bigint generated always as (unpaid_salary_paise + leave_encashment_paise + gratuity_paise + bonus_arrears_paise - loan_recovery_paise - notice_recovery_paise) stored,
  status                 text not null default 'draft' check (status in ('draft', 'finalized', 'cancelled')),
  prepared_by            uuid not null,
  approved_by            uuid,
  finalized_at           timestamptz,
  notes                  text,
  created_at             timestamptz not null default now(),
  constraint hr_fnf_settlements_staff_unique unique (tenant_id, staff_id),
  constraint hr_fnf_settlements_maker_checker check (approved_by is null or approved_by <> prepared_by),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);
create index hr_fnf_settlements_tenant_idx on public.hr_fnf_settlements (tenant_id, status, separation_date desc);

alter table public.hr_fnf_settlements enable row level security;
alter table public.hr_fnf_settlements force  row level security;
revoke all on public.hr_fnf_settlements from public, anon, authenticated, service_role;
grant select on public.hr_fnf_settlements to authenticated;
grant select, insert, update on public.hr_fnf_settlements to service_role;
create policy hr_fnf_settlements_select_scoped on public.hr_fnf_settlements for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']) or private.is_own_staff(tenant_id, staff_id));

create function private.guard_fnf_finalized()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'finalized' then
    raise exception 'finalized FnF settlement is immutable' using errcode = '55000';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.guard_fnf_finalized() from public, anon, authenticated;
create trigger hr_fnf_settlements_immutable_guard before update or delete on public.hr_fnf_settlements
  for each row execute function private.guard_fnf_finalized();

-- ---------------------------------------------------------------------------
-- 10. Secure employee document metadata (private storage keys only, no URLs)
-- ---------------------------------------------------------------------------
create table public.hr_employee_documents (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  staff_id    uuid not null,
  doc_type    text not null check (doc_type in ('offer_letter', 'contract', 'appointment', 'relieving', 'id_proof_meta', 'qualification', 'tax_declaration', 'other')),
  label       text not null check (length(btrim(label)) between 2 and 140),
  storage_key text not null check (storage_key !~* '^(https?://|data:|/)' and storage_key !~ '\.\.'),
  uploaded_by uuid not null,
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade
);
create index hr_employee_documents_staff_idx on public.hr_employee_documents (tenant_id, staff_id, doc_type);

alter table public.hr_employee_documents enable row level security;
alter table public.hr_employee_documents force  row level security;
revoke all on public.hr_employee_documents from public, anon, authenticated, service_role;
grant select on public.hr_employee_documents to authenticated;
grant select, insert, delete on public.hr_employee_documents to service_role;
create policy hr_employee_documents_select_scoped on public.hr_employee_documents for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']) or private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 1: Approve/reject employee loan or salary advance (maker-checker)
-- ---------------------------------------------------------------------------
create function public.hr_decide_loan(
  p_tenant_id       uuid,
  p_loan_id         uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare l public.hr_loans%rowtype; v_next text;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into l from public.hr_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  if l.status <> 'pending' then raise exception 'loan is already %', l.status using errcode = 'P0409'; end if;
  if l.requested_by = p_actor_user_id then raise exception 'maker-checker prohibits deciding your own loan' using errcode = 'P0403'; end if;

  v_next := case when p_decision = 'approved' then 'active' else 'rejected' end;
  update public.hr_loans set status = v_next, approved_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = now() where id = l.id;
  return jsonb_build_object('loan_id', l.id, 'status', v_next);
end;
$$;
revoke all on function public.hr_decide_loan(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.hr_decide_loan(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 2: Idempotent loan recovery deduction
-- ---------------------------------------------------------------------------
create function public.hr_record_loan_recovery(
  p_tenant_id       uuid,
  p_loan_id         uuid,
  p_amount_paise    bigint,
  p_idempotency_key text,
  p_actor_user_id   uuid,
  p_payroll_run_id  uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare l public.hr_loans%rowtype; v_after bigint; v_ex uuid;
begin
  if p_amount_paise <= 0 then raise exception 'amount must be positive' using errcode = '22023'; end if;
  select id into v_ex from public.hr_loan_repayments where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('repayment_id', v_ex, 'replayed', true); end if;

  select * into l from public.hr_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  if l.status <> 'active' then raise exception 'loan is %, expected active', l.status using errcode = 'P0409'; end if;
  if p_amount_paise > l.remaining_paise then raise exception 'recovery exceeds remaining balance' using errcode = 'P0422'; end if;

  v_after := l.remaining_paise - p_amount_paise;
  update public.hr_loans
     set remaining_paise = v_after,
         paid_installments = paid_installments + 1,
         status = case when v_after = 0 then 'settled' else 'active' end
   where id = l.id;

  insert into public.hr_loan_repayments (tenant_id, loan_id, payroll_run_id, amount_paise, balance_after_paise, idempotency_key, recorded_by)
  values (p_tenant_id, l.id, p_payroll_run_id, p_amount_paise, v_after, p_idempotency_key, p_actor_user_id)
  returning id into v_ex;

  return jsonb_build_object('repayment_id', v_ex, 'remaining_paise', v_after, 'status', case when v_after = 0 then 'settled' else 'active' end, 'replayed', false);
end;
$$;
revoke all on function public.hr_record_loan_recovery(uuid, uuid, bigint, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.hr_record_loan_recovery(uuid, uuid, bigint, text, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 3: Reimbursement maker-checker decision
-- ---------------------------------------------------------------------------
create function public.hr_decide_reimbursement(
  p_tenant_id       uuid,
  p_claim_id        uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.hr_reimbursements%rowtype;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into c from public.hr_reimbursements where tenant_id = p_tenant_id and id = p_claim_id for update;
  if not found then raise exception 'reimbursement not found' using errcode = 'P0404'; end if;
  if c.status <> 'pending' then raise exception 'claim is already %', c.status using errcode = 'P0409'; end if;
  if c.requested_by = p_actor_user_id then raise exception 'maker-checker prohibits deciding your own claim' using errcode = 'P0403'; end if;

  update public.hr_reimbursements set status = p_decision, decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = now() where id = c.id;
  if p_decision = 'approved' then
    perform public.emit_domain_event(p_tenant_id, 'hr.reimbursement.approved',
      jsonb_build_object('schema_version', 1, 'claim_id', c.id, 'staff_id', c.staff_id, 'amount_paise', c.amount_paise),
      'hr.reimbursement.approved:' || c.id::text);
  end if;
  return jsonb_build_object('claim_id', c.id, 'status', p_decision);
end;
$$;
revoke all on function public.hr_decide_reimbursement(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.hr_decide_reimbursement(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 4: Leave encashment (prevents over-encashment)
-- ---------------------------------------------------------------------------
create function public.hr_encash_leave(
  p_tenant_id           uuid,
  p_staff_id            uuid,
  p_academic_session_id uuid,
  p_leave_type          text,
  p_days                numeric,
  p_actor_user_id       uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.staff_leave_balances%rowtype; v_rem numeric;
begin
  if p_days is null or p_days <= 0 then raise exception 'days must be positive' using errcode = '22023'; end if;
  select * into b from public.staff_leave_balances
   where tenant_id = p_tenant_id and staff_id = p_staff_id and academic_session_id = p_academic_session_id and leave_type = p_leave_type
   for update;
  if not found then raise exception 'leave balance not found' using errcode = 'P0404'; end if;

  v_rem := b.allocated_days + b.carried_forward_days - b.used_days;
  if v_rem < p_days then raise exception 'insufficient leave balance (remaining %, requested %)', v_rem, p_days using errcode = 'P0409'; end if;

  update public.staff_leave_balances set used_days = used_days + p_days, updated_at = now() where id = b.id;
  perform private.audit(p_tenant_id, 'hr.leave.encashed', 'staff_leave_balances', b.id::text,
    jsonb_build_object('staff_id', p_staff_id, 'leave_type', p_leave_type, 'days', p_days), p_actor_user_id, 'staff');

  return jsonb_build_object('balance_id', b.id, 'encashed_days', p_days, 'remaining_days', v_rem - p_days);
end;
$$;
revoke all on function public.hr_encash_leave(uuid, uuid, uuid, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.hr_encash_leave(uuid, uuid, uuid, text, numeric, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 5: Finalize FnF separation settlement (maker-checker + immutable)
-- ---------------------------------------------------------------------------
create function public.hr_finalize_fnf_settlement(
  p_tenant_id     uuid,
  p_fnf_id        uuid,
  p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare f public.hr_fnf_settlements%rowtype;
begin
  select * into f from public.hr_fnf_settlements where tenant_id = p_tenant_id and id = p_fnf_id for update;
  if not found then raise exception 'FnF settlement not found' using errcode = 'P0404'; end if;
  if f.status = 'finalized' then return jsonb_build_object('fnf_id', f.id, 'status', 'finalized', 'replayed', true); end if;
  if f.status <> 'draft' then raise exception 'FnF is %, expected draft', f.status using errcode = 'P0409'; end if;
  if f.prepared_by = p_actor_user_id then raise exception 'maker-checker prohibits approving your own FnF settlement' using errcode = 'P0403'; end if;

  update public.hr_fnf_settlements set status = 'finalized', approved_by = p_actor_user_id, finalized_at = now() where id = f.id;
  update public.staff_profiles set status = 'exited', updated_at = now() where tenant_id = p_tenant_id and id = f.staff_id;
  insert into public.hr_employment_events (tenant_id, staff_id, event_type, effective_date, details_json, recorded_by)
  values (p_tenant_id, f.staff_id, 'separation', f.separation_date, jsonb_build_object('fnf_id', f.id, 'net_payable_paise', f.net_payable_paise), p_actor_user_id);

  perform public.emit_domain_event(p_tenant_id, 'hr.fnf.finalized',
    jsonb_build_object('schema_version', 1, 'fnf_id', f.id, 'staff_id', f.staff_id, 'net_payable_paise', f.net_payable_paise),
    'hr.fnf.finalized:' || f.id::text);

  return jsonb_build_object('fnf_id', f.id, 'status', 'finalized', 'net_payable_paise', f.net_payable_paise, 'replayed', false);
end;
$$;
revoke all on function public.hr_finalize_fnf_settlement(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.hr_finalize_fnf_settlement(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 6: Module 12 payroll accounting handoff (`payroll.approved`)
-- ---------------------------------------------------------------------------
create function public.hr_emit_payroll_accounting_handoff(
  p_tenant_id uuid,
  p_run_id    uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.payroll_runs%rowtype;
  v_gross bigint; v_net bigint; v_ded bigint; v_cnt integer; v_evt uuid;
begin
  select * into r from public.payroll_runs where tenant_id = p_tenant_id and id = p_run_id;
  if not found then raise exception 'payroll run not found' using errcode = 'P0404'; end if;
  if r.status not in ('approved', 'locked') then raise exception 'payroll run must be approved or locked before accounting handoff' using errcode = 'P0409'; end if;

  select coalesce(sum(gross_paise), 0)::bigint, coalesce(sum(net_pay_paise), 0)::bigint, coalesce(sum(total_deductions_paise), 0)::bigint, count(*)::int
    into v_gross, v_net, v_ded, v_cnt
    from public.payroll_slips
   where tenant_id = p_tenant_id and payroll_run_id = p_run_id;

  v_evt := public.emit_domain_event(
    p_tenant_id, 'payroll.approved',
    jsonb_build_object(
      'schema_version', 1, 'contract', 'payroll-accounting-handoff.v1',
      'payroll_run_id', r.id, 'pay_year', r.pay_year, 'pay_month', r.pay_month,
      'staff_count', v_cnt, 'total_gross_paise', v_gross, 'total_deductions_paise', v_ded, 'total_net_paise', v_net
    ),
    'payroll.approved:' || r.id::text
  );

  return jsonb_build_object('payroll_run_id', r.id, 'contract', 'payroll-accounting-handoff.v1', 'emitted', v_evt is not null, 'total_gross_paise', v_gross, 'total_net_paise', v_net);
end;
$$;
revoke all on function public.hr_emit_payroll_accounting_handoff(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hr_emit_payroll_accounting_handoff(uuid, uuid) to service_role;
