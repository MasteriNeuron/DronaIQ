-- DronaIQ Phase 1A Backend / 20261129000032
-- Human-in-the-Loop HR Operations:
--   A. Leave Management (Policies, Balances, Requests & Atomic Approval)
--   B. Staff Recruitment Pipeline (Job Openings, Applications & Staff Conversion)
--   C. Indian Payroll & Statutory Compliance (Structures, Runs, Slips & Maker-Checker)
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Composite foreign keys scope cross-table references to the same tenant_id.
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * Clients (authenticated) are strictly SELECT-only; all writes go through service_role.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * SECURITY DEFINER RPCs pin SET search_path = '' and grant execute strictly to service_role.

-- ===========================================================================
-- A. Leave Management (Human-Approved)
-- ===========================================================================

create table public.leave_policies (
  id                           uuid primary key default gen_random_uuid(),
  tenant_id                    uuid not null references public.tenants(id) on delete cascade,
  academic_session_id          uuid not null,
  leave_type                   text not null check (leave_type in ('cl', 'sl', 'el', 'maternity', 'paternity', 'lwp')),
  name                         text not null,
  annual_quota                 numeric(5,1) not null check (annual_quota >= 0),
  max_carry_forward            numeric(5,1) not null default 0 check (max_carry_forward >= 0),
  requires_document_after_days smallint check (requires_document_after_days is null or requires_document_after_days >= 0),
  is_paid                      boolean not null default true,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  constraint leave_policies_name_not_blank check (length(btrim(name)) > 0),
  constraint leave_policies_session_type_unique unique (tenant_id, academic_session_id, leave_type),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade
);

create index leave_policies_tenant_session_idx
  on public.leave_policies (tenant_id, academic_session_id);

alter table public.leave_policies enable row level security;
alter table public.leave_policies force  row level security;

revoke all on public.leave_policies from public, anon, authenticated, service_role;
grant select on public.leave_policies to authenticated;
grant select, insert, update, delete on public.leave_policies to service_role;

create policy leave_policies_select_staff on public.leave_policies
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------

create table public.staff_leave_balances (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  academic_session_id  uuid not null,
  staff_id             uuid not null,
  leave_type           text not null check (leave_type in ('cl', 'sl', 'el', 'maternity', 'paternity', 'lwp')),
  allocated_days       numeric(5,1) not null check (allocated_days >= 0),
  used_days            numeric(5,1) not null default 0 check (used_days >= 0),
  carried_forward_days numeric(5,1) not null default 0 check (carried_forward_days >= 0),
  updated_at           timestamptz not null default now(),
  constraint staff_leave_balances_unique unique (tenant_id, academic_session_id, staff_id, leave_type),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)            references public.staff_profiles (tenant_id, id) on delete cascade
);

create index staff_leave_balances_tenant_staff_idx
  on public.staff_leave_balances (tenant_id, academic_session_id, staff_id);

alter table public.staff_leave_balances enable row level security;
alter table public.staff_leave_balances force  row level security;

revoke all on public.staff_leave_balances from public, anon, authenticated, service_role;
grant select on public.staff_leave_balances to authenticated;
grant select, insert, update, delete on public.staff_leave_balances to service_role;

create policy staff_leave_balances_select_office on public.staff_leave_balances
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy staff_leave_balances_select_self on public.staff_leave_balances
  for select to authenticated
  using (private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------

create table public.staff_leave_requests (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  academic_session_id    uuid not null,
  staff_id               uuid not null,
  leave_type             text not null check (leave_type in ('cl', 'sl', 'el', 'maternity', 'paternity', 'lwp')),
  starts_on              date not null,
  ends_on                date not null,
  is_half_day            boolean not null default false,
  total_days             numeric(4,1) not null check (total_days > 0),
  reason                 text not null,
  attachment_storage_key text check (attachment_storage_key is null or (attachment_storage_key !~* '^(https?://|data:|/)' and attachment_storage_key !~ '\.\.')),
  status                 text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by            uuid,
  review_note            text,
  reviewed_at            timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint staff_leave_requests_reason_not_blank check (length(btrim(reason)) > 0),
  constraint staff_leave_requests_dates_order check (ends_on >= starts_on),
  constraint staff_leave_requests_half_day_single check (not is_half_day or (starts_on = ends_on and total_days = 0.5)),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)            references public.staff_profiles (tenant_id, id) on delete cascade
);

create index staff_leave_requests_tenant_staff_idx
  on public.staff_leave_requests (tenant_id, staff_id, status, starts_on desc);

alter table public.staff_leave_requests enable row level security;
alter table public.staff_leave_requests force  row level security;

revoke all on public.staff_leave_requests from public, anon, authenticated, service_role;
grant select on public.staff_leave_requests to authenticated;
grant select, insert, update, delete on public.staff_leave_requests to service_role;

create policy staff_leave_requests_select_office on public.staff_leave_requests
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy staff_leave_requests_select_self on public.staff_leave_requests
  for select to authenticated
  using (private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------
-- Atomic Leave Approval RPC
-- ---------------------------------------------------------------------------

create function public.approve_staff_leave(
  p_tenant_id        uuid,
  p_request_id       uuid,
  p_reviewer_user_id uuid,
  p_review_note      text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req        record;
  v_bal        record;
  v_remaining  numeric(6,1);
begin
  select *
    into v_req
    from public.staff_leave_requests
   where tenant_id = p_tenant_id
     and id = p_request_id
     for update;

  if not found then
    raise exception 'Leave request not found' using errcode = 'P0404';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'Leave request is %, expected pending', v_req.status using errcode = 'P0409';
  end if;

  -- Prevent overlapping approved leave dates for the same staff member
  if exists (
    select 1
      from public.staff_leave_requests other
     where other.tenant_id = p_tenant_id
       and other.staff_id = v_req.staff_id
       and other.id <> p_request_id
       and other.status = 'approved'
       and other.starts_on <= v_req.ends_on
       and other.ends_on >= v_req.starts_on
  ) then
    raise exception 'Overlapping approved leave already exists for this staff member' using errcode = 'P0409';
  end if;

  if v_req.leave_type <> 'lwp' then
    select *
      into v_bal
      from public.staff_leave_balances
     where tenant_id = p_tenant_id
       and academic_session_id = v_req.academic_session_id
       and staff_id = v_req.staff_id
       and leave_type = v_req.leave_type
       for update;

    if not found then
      raise exception 'Leave balance not allocated for this staff member and leave type' using errcode = 'P0404';
    end if;

    v_remaining := v_bal.allocated_days + v_bal.carried_forward_days - v_bal.used_days;
    if v_remaining < v_req.total_days then
      raise exception 'Insufficient leave balance: remaining %, requested %', v_remaining, v_req.total_days using errcode = 'P0409';
    end if;

    update public.staff_leave_balances
       set used_days  = used_days + v_req.total_days,
           updated_at = now()
     where tenant_id = p_tenant_id
       and id = v_bal.id;
  end if;

  update public.staff_leave_requests
     set status      = 'approved',
         reviewed_by = p_reviewer_user_id,
         review_note = p_review_note,
         reviewed_at = now(),
         updated_at  = now()
   where tenant_id = p_tenant_id
     and id = p_request_id;

  insert into public.dpdp_audit_logs (
    tenant_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_tenant_id, p_reviewer_user_id, 'hr.leave.approved', 'staff_leave_requests', p_request_id::text,
    jsonb_build_object('staff_id', v_req.staff_id, 'leave_type', v_req.leave_type, 'total_days', v_req.total_days)
  );

  return jsonb_build_object(
    'request_id', p_request_id,
    'staff_id', v_req.staff_id,
    'leave_type', v_req.leave_type,
    'total_days', v_req.total_days,
    'status', 'approved'
  );
end;
$$;
revoke all on function public.approve_staff_leave(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.approve_staff_leave(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- B. Staff Recruitment Pipeline (Human-Verified Hiring)
-- ===========================================================================

create table public.job_openings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  title          text not null,
  department     text,
  designation    text,
  staff_category text not null default 'teaching' check (staff_category in ('teaching', 'non_teaching', 'admin')),
  vacancies      smallint not null default 1 check (vacancies > 0),
  status         text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  description    text,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint job_openings_title_not_blank check (length(btrim(title)) > 0),
  constraint job_openings_tenant_id_id unique (tenant_id, id)
);

create index job_openings_tenant_status_idx
  on public.job_openings (tenant_id, status, created_at desc);

alter table public.job_openings enable row level security;
alter table public.job_openings force  row level security;

revoke all on public.job_openings from public, anon, authenticated, service_role;
grant select on public.job_openings to authenticated;
grant select, insert, update, delete on public.job_openings to service_role;

create policy job_openings_select_office on public.job_openings
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy job_openings_select_open_staff on public.job_openings
  for select to authenticated
  using (
    status = 'open'
    and private.member_role_in(tenant_id, array['teacher', 'accountant', 'trustee'])
  );

-- ---------------------------------------------------------------------------

create table public.job_applications (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  job_opening_id       uuid not null,
  candidate_name       text not null,
  email                text check (email is null or email = lower(email)),
  phone                text,
  qualification        text,
  experience_years     numeric(4,1) check (experience_years is null or experience_years >= 0),
  resume_storage_key   text check (resume_storage_key is null or (resume_storage_key !~* '^(https?://|data:|/)' and resume_storage_key !~ '\.\.')),
  stage                text not null default 'applied' check (stage in ('applied', 'screening', 'interview', 'offer_pending', 'offered', 'hired', 'rejected', 'withdrawn')),
  interview_notes_json jsonb not null default '[]'::jsonb check (jsonb_typeof(interview_notes_json) = 'array'),
  offered_ctc_paise    bigint check (offered_ctc_paise is null or offered_ctc_paise >= 0),
  offer_approved_by    uuid,
  converted_staff_id   uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint job_applications_name_not_blank check (length(btrim(candidate_name)) > 0),
  constraint job_applications_offered_requires_approval check (stage not in ('offered', 'hired') or offer_approved_by is not null),
  foreign key (tenant_id, job_opening_id)     references public.job_openings (tenant_id, id) on delete cascade,
  foreign key (tenant_id, converted_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index job_applications_tenant_opening_idx
  on public.job_applications (tenant_id, job_opening_id, stage, created_at desc);

alter table public.job_applications enable row level security;
alter table public.job_applications force  row level security;

revoke all on public.job_applications from public, anon, authenticated, service_role;
grant select on public.job_applications to authenticated;
grant select, insert, update, delete on public.job_applications to service_role;

create policy job_applications_select_office on public.job_applications
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Atomic Candidate -> Staff Conversion RPC (Idempotent)
-- ---------------------------------------------------------------------------

create function public.convert_candidate_to_staff(
  p_tenant_id      uuid,
  p_application_id uuid,
  p_employee_code  text,
  p_joining_date   date,
  p_actor_user_id  uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app      record;
  v_opening  record;
  v_emp_code text;
  v_phone    text;
  v_staff_id uuid;
begin
  select *
    into v_app
    from public.job_applications
   where tenant_id = p_tenant_id
     and id = p_application_id
     for update;

  if not found then
    raise exception 'Job application not found' using errcode = 'P0404';
  end if;

  if v_app.stage = 'hired' and v_app.converted_staff_id is not null then
    return jsonb_build_object(
      'application_id', p_application_id,
      'staff_id', v_app.converted_staff_id,
      'already_converted', true
    );
  end if;

  if v_app.stage <> 'offered' then
    raise exception 'Application must be in offered stage before conversion (current: %)', v_app.stage using errcode = 'P0409';
  end if;

  if v_app.offer_approved_by is null then
    raise exception 'Offer must be approved by principal before staff conversion' using errcode = 'P0403';
  end if;

  select *
    into v_opening
    from public.job_openings
   where tenant_id = p_tenant_id
     and id = v_app.job_opening_id;

  v_emp_code := coalesce(
    nullif(btrim(p_employee_code), ''),
    'EMP-' || to_char(now(), 'YYYY') || '-' || upper(substring(replace(p_application_id::text, '-', ''), 1, 6))
  );

  v_phone := case
    when v_app.phone is not null and v_app.phone ~ '^\+91[6-9][0-9]{9}$' then v_app.phone
    else null
  end;

  insert into public.staff_profiles (
    tenant_id, employee_code, full_name, email, phone,
    designation, department, staff_category, joining_date, status
  ) values (
    p_tenant_id,
    v_emp_code,
    v_app.candidate_name,
    case when v_app.email is not null then lower(btrim(v_app.email)) else null end,
    v_phone,
    v_opening.designation,
    v_opening.department,
    coalesce(v_opening.staff_category, 'teaching'),
    coalesce(p_joining_date, current_date),
    'active'
  ) returning id into v_staff_id;

  update public.job_applications
     set stage              = 'hired',
         converted_staff_id = v_staff_id,
         updated_at         = now()
   where tenant_id = p_tenant_id
     and id = p_application_id;

  insert into public.dpdp_audit_logs (
    tenant_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_tenant_id, p_actor_user_id, 'hr.recruitment.converted_to_staff', 'job_applications', p_application_id::text,
    jsonb_build_object('staff_id', v_staff_id, 'employee_code', v_emp_code)
  );

  return jsonb_build_object(
    'application_id', p_application_id,
    'staff_id', v_staff_id,
    'employee_code', v_emp_code,
    'already_converted', false
  );
end;
$$;
revoke all on function public.convert_candidate_to_staff(uuid, uuid, text, date, uuid) from public, anon, authenticated;
grant execute on function public.convert_candidate_to_staff(uuid, uuid, text, date, uuid) to service_role;

-- ===========================================================================
-- C. Indian Payroll & Statutory Compliance (2-Step Maker-Checker)
-- ===========================================================================

create table public.staff_salary_structures (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  staff_id                uuid not null,
  effective_from          date not null,
  is_active               boolean not null default true,
  basic_paise             bigint not null check (basic_paise >= 0),
  hra_paise               bigint not null default 0 check (hra_paise >= 0),
  da_paise                bigint not null default 0 check (da_paise >= 0),
  special_allowance_paise bigint not null default 0 check (special_allowance_paise >= 0),
  pf_applicable           boolean not null default true,
  esic_applicable         boolean not null default false,
  pt_state_code           text not null default 'UP',
  tds_monthly_paise       bigint not null default 0 check (tds_monthly_paise >= 0),
  pan_number              text,
  pf_uan                  text,
  esic_number             text,
  bank_account_last4      text check (bank_account_last4 is null or char_length(bank_account_last4) <= 4),
  bank_ifsc               text,
  created_by              uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade
);

create unique index staff_salary_structures_one_active
  on public.staff_salary_structures (tenant_id, staff_id) where is_active;
create index staff_salary_structures_tenant_staff_idx
  on public.staff_salary_structures (tenant_id, staff_id, effective_from desc);

alter table public.staff_salary_structures enable row level security;
alter table public.staff_salary_structures force  row level security;

revoke all on public.staff_salary_structures from public, anon, authenticated, service_role;
grant select on public.staff_salary_structures to authenticated;
grant select, insert, update, delete on public.staff_salary_structures to service_role;

-- Statutory identifiers (PAN/UAN/ESIC/bank) are strictly limited to principal, accountant, and self.
create policy staff_salary_structures_select_payroll_admin on public.staff_salary_structures
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

create policy staff_salary_structures_select_self on public.staff_salary_structures
  for select to authenticated
  using (private.is_own_staff(tenant_id, staff_id));

-- ---------------------------------------------------------------------------

create table public.payroll_runs (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  academic_session_id    uuid not null,
  pay_year               smallint not null check (pay_year between 2000 and 2100),
  pay_month              smallint not null check (pay_month between 1 and 12),
  status                 text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'locked')),
  total_gross_paise      bigint not null default 0 check (total_gross_paise >= 0),
  total_deductions_paise bigint not null default 0 check (total_deductions_paise >= 0),
  total_net_paise        bigint not null default 0 check (total_net_paise >= 0),
  prepared_by            uuid,
  approved_by            uuid,
  locked_at              timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint payroll_runs_tenant_id_id unique (tenant_id, id),
  constraint payroll_runs_period_unique unique (tenant_id, pay_year, pay_month),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict
);

create index payroll_runs_tenant_period_idx
  on public.payroll_runs (tenant_id, pay_year desc, pay_month desc, status);

alter table public.payroll_runs enable row level security;
alter table public.payroll_runs force  row level security;

revoke all on public.payroll_runs from public, anon, authenticated, service_role;
-- Org-wide payroll totals and who prepared or approved a run are for the API (service role) only; a client may see just the run's period and status,
-- which is all the "own approved slip" policy below needs to check.
grant select (id, tenant_id, academic_session_id, pay_year, pay_month, status, locked_at, created_at, updated_at) on public.payroll_runs to authenticated;
grant select, insert, update, delete on public.payroll_runs to service_role;

create policy payroll_runs_select_payroll_admin on public.payroll_runs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

create policy payroll_runs_select_published_staff on public.payroll_runs
  for select to authenticated
  using (
    status in ('approved', 'locked')
    and private.member_role_in(tenant_id, array['admin_staff', 'teacher', 'trustee'])
  );

-- ---------------------------------------------------------------------------

create table public.payroll_slips (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  payroll_run_id           uuid not null,
  staff_id                 uuid not null,
  working_days             numeric(4,1) not null check (working_days > 0),
  paid_days                numeric(4,1) not null check (paid_days >= 0),
  lop_days                 numeric(4,1) not null default 0 check (lop_days >= 0),
  earnings_json            jsonb not null default '{}'::jsonb check (jsonb_typeof(earnings_json) = 'object'),
  deductions_json          jsonb not null default '{}'::jsonb check (jsonb_typeof(deductions_json) = 'object'),
  manual_adjustment_paise  bigint not null default 0,
  adjustment_note          text,
  gross_paise              bigint not null default 0 check (gross_paise >= 0),
  total_deductions_paise   bigint not null default 0 check (total_deductions_paise >= 0),
  net_pay_paise            bigint not null default 0 check (net_pay_paise >= 0),
  verified_by              uuid,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint payroll_slips_run_staff_unique unique (tenant_id, payroll_run_id, staff_id),
  foreign key (tenant_id, payroll_run_id) references public.payroll_runs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)       references public.staff_profiles (tenant_id, id) on delete restrict
);

create index payroll_slips_tenant_run_idx
  on public.payroll_slips (tenant_id, payroll_run_id, staff_id);

alter table public.payroll_slips enable row level security;
alter table public.payroll_slips force  row level security;

revoke all on public.payroll_slips from public, anon, authenticated, service_role;
grant select on public.payroll_slips to authenticated;
grant select, insert, update, delete on public.payroll_slips to service_role;

create policy payroll_slips_select_payroll_admin on public.payroll_slips
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- Staff may read only their own slips AND only when the payroll run is approved or locked.
create policy payroll_slips_select_self_approved on public.payroll_slips
  for select to authenticated
  using (
    private.is_own_staff(tenant_id, staff_id)
    and exists (
      select 1 from public.payroll_runs pr
       where pr.tenant_id = payroll_slips.tenant_id
         and pr.id = payroll_slips.payroll_run_id
         and pr.status in ('approved', 'locked')
    )
  );
