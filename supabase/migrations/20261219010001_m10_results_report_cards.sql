-- DronaIQ Module 10 / 010001 — Results & Report Cards
-- Authoritative official result processing, versioned grading/result policies,
-- Module 9 `exam-results-handoff.v1` ingestion ledger, moderation proposals,
-- immutable published result snapshots, versioned report cards, and atomic publication RPC.
--
-- Migration version chosen in Module 10's dedicated 010xxx namespace (collision-free with
-- M25 20261219000047/20261219025002 and M09 20261219000048..20261219000050).
-- Strictly additive: preserves all 026 tables (grading_scales, exam_terms, exam_schedules,
-- exam_marks, report_cards) and existing report-card APIs untouched.
--
-- Security & Multi-Tenancy Invariants:
--  * ENABLE + FORCE ROW LEVEL SECURITY on every new table.
--  * tenant_id uuid not null references public.tenants(id) on delete cascade with tenant-leading index.
--  * auth.uid() always wrapped as (select auth.uid()).
--  * Clients (authenticated) are SELECT-only; anon/PUBLIC get zero privileges.
--  * Every SECURITY DEFINER function pins SET search_path = '' and revokes EXECUTE from PUBLIC, anon.

-- ---------------------------------------------------------------------------
-- 1. Versioned & lockable grading/result policy configurations
-- ---------------------------------------------------------------------------
create table public.result_policy_versions (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  policy_code                text not null check (policy_code ~ '^[a-z][a-z0-9_]{1,48}$'),
  version_number             integer not null check (version_number >= 1),
  name                       text not null check (length(btrim(name)) > 0),
  campus_code                text not null default '',
  academic_session_id        uuid,
  exam_term_id               uuid,
  class_id                   uuid,
  subject_id                 uuid,
  component_weights_json     jsonb not null default '[]'::jsonb check (jsonb_typeof(component_weights_json) = 'array'),
  grading_bands_json         jsonb not null check (jsonb_typeof(grading_bands_json) = 'array'),
  rounding_mode              text not null default 'half_up' check (rounding_mode in ('half_up', 'half_even', 'floor', 'ceil')),
  precision_digits           integer not null default 2 check (precision_digits between 0 and 2),
  pass_percentage            numeric(5,2) check (pass_percentage is null or (pass_percentage >= 0 and pass_percentage <= 100)),
  subject_min_pass_pct       numeric(5,2) check (subject_min_pass_pct is null or (subject_min_pass_pct >= 0 and subject_min_pass_pct <= 100)),
  max_compartment_subjects   integer not null default 0 check (max_compartment_subjects between 0 and 20),
  require_attendance_min_pct numeric(5,2) check (require_attendance_min_pct is null or (require_attendance_min_pct >= 0 and require_attendance_min_pct <= 100)),
  exclude_exempt_from_total  boolean not null default true,
  requires_maker_checker     boolean not null default true,
  approval_status            text not null default 'draft' check (approval_status in ('draft', 'approved', 'archived')),
  is_locked                  boolean not null default false,
  approved_by                uuid,
  approved_at                timestamptz,
  created_by                 uuid,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint result_policy_versions_unique unique (tenant_id, policy_code, campus_code, version_number),
  constraint result_policy_versions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete set null (academic_session_id),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete set null (exam_term_id),
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete set null (class_id),
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete set null (subject_id)
);

create index result_policy_versions_lookup_idx
  on public.result_policy_versions (tenant_id, policy_code, campus_code, approval_status, version_number desc);

alter table public.result_policy_versions enable row level security;
alter table public.result_policy_versions force  row level security;
revoke all on public.result_policy_versions from public, anon, authenticated, service_role;
grant select on public.result_policy_versions to authenticated;
grant select, insert, update, delete on public.result_policy_versions to service_role;

create policy result_policy_versions_select_staff on public.result_policy_versions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'teacher', 'trustee']));

create function private.guard_locked_result_policy_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_locked then
      raise exception 'locked result policy version cannot be deleted' using errcode = '55000';
    end if;
    return old;
  end if;
  if old.is_locked then
    if new.grading_bands_json is distinct from old.grading_bands_json
       or new.component_weights_json is distinct from old.component_weights_json
       or new.rounding_mode is distinct from old.rounding_mode
       or new.precision_digits is distinct from old.precision_digits
       or new.pass_percentage is distinct from old.pass_percentage
       or new.subject_min_pass_pct is distinct from old.subject_min_pass_pct
       or new.max_compartment_subjects is distinct from old.max_compartment_subjects
       or new.require_attendance_min_pct is distinct from old.require_attendance_min_pct
       or new.exclude_exempt_from_total is distinct from old.exclude_exempt_from_total
       or new.requires_maker_checker is distinct from old.requires_maker_checker
       or new.is_locked = false then
      raise exception 'locked result policy version is immutable' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_locked_result_policy_version() from public, anon, authenticated;

create trigger result_policy_versions_lock_guard
  before update or delete on public.result_policy_versions
  for each row execute function private.guard_locked_result_policy_version();

-- ---------------------------------------------------------------------------
-- 2. Module 9 handoff consumer ledger (exam-results-handoff.v1)
-- ---------------------------------------------------------------------------
create table public.result_handoff_ingestions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  handoff_id          uuid,
  contract_version    text not null check (contract_version = 'exam-results-handoff.v1'),
  exam_term_id        uuid not null,
  exam_schedule_id    uuid not null,
  academic_session_id uuid not null,
  class_id            uuid not null,
  subject_id          uuid not null,
  campus_code         text not null default '',
  source_version      integer not null check (source_version >= 1),
  lock_id             uuid not null,
  lock_level          text not null check (lock_level = 'final'),
  payload_json        jsonb not null check (jsonb_typeof(payload_json) = 'object'),
  payload_sha256      text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  idempotency_key     text not null check (length(btrim(idempotency_key)) between 4 and 200),
  status              text not null default 'received' check (status in ('received', 'validated', 'processed', 'rejected', 'superseded', 'failed')),
  ack_status          text not null default 'pending' check (ack_status in ('pending', 'acknowledged', 'failed')),
  attempts            integer not null default 1 check (attempts >= 1),
  failure_reason      text,
  superseded_by_id    uuid,
  received_by         uuid not null,
  processed_at        timestamptz,
  acknowledged_at     timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint result_handoff_ingestions_idem_unique unique (tenant_id, idempotency_key),
  constraint result_handoff_ingestions_version_unique unique (tenant_id, exam_schedule_id, source_version),
  constraint result_handoff_ingestions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, superseded_by_id) references public.result_handoff_ingestions (tenant_id, id) on delete set null (superseded_by_id)
);

create index result_handoff_ingestions_lookup_idx
  on public.result_handoff_ingestions (tenant_id, exam_term_id, exam_schedule_id, source_version desc);
create index result_handoff_ingestions_status_idx
  on public.result_handoff_ingestions (tenant_id, status, created_at desc);

alter table public.result_handoff_ingestions enable row level security;
alter table public.result_handoff_ingestions force  row level security;
revoke all on public.result_handoff_ingestions from public, anon, authenticated, service_role;
grant select on public.result_handoff_ingestions to authenticated;
grant select, insert, update on public.result_handoff_ingestions to service_role;

create policy result_handoff_ingestions_select_admin on public.result_handoff_ingestions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 3. Official result batches (draft -> processing -> in_review -> approved -> published)
-- ---------------------------------------------------------------------------
create table public.result_batches (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  idempotency_key       text not null check (length(btrim(idempotency_key)) between 4 and 160),
  academic_session_id   uuid not null,
  exam_term_id          uuid not null,
  class_id              uuid not null,
  section_id            uuid not null,
  campus_code           text not null default '',
  policy_version_id     uuid not null,
  source_handoff_ids    uuid[] not null default array[]::uuid[],
  status                text not null default 'draft' check (status in (
    'draft', 'processing', 'in_review', 'moderation_requested', 'approved', 'published', 'superseded', 'rejected', 'cancelled'
  )),
  batch_version         integer not null default 1 check (batch_version >= 1),
  optimistic_version    integer not null default 1 check (optimistic_version >= 1),
  amendment_of_batch_id uuid,
  amendment_reason      text,
  rejection_reason      text,
  prepared_by           uuid not null,
  submitted_by          uuid,
  submitted_at          timestamptz,
  approved_by           uuid,
  approved_at           timestamptz,
  published_by          uuid,
  published_at          timestamptz,
  correlation_id        text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint result_batches_idem_unique unique (tenant_id, idempotency_key),
  constraint result_batches_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, policy_version_id) references public.result_policy_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, amendment_of_batch_id) references public.result_batches (tenant_id, id) on delete restrict
);

create index result_batches_tenant_term_idx
  on public.result_batches (tenant_id, exam_term_id, section_id, status, batch_version desc);

alter table public.result_batches enable row level security;
alter table public.result_batches force  row level security;
revoke all on public.result_batches from public, anon, authenticated, service_role;
grant select on public.result_batches to authenticated;
grant select, insert, update on public.result_batches to service_role;

create policy result_batches_select_staff on public.result_batches
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee'])
    or (private.member_role_in(tenant_id, array['teacher'])
        and exists (
          select 1 from public.teacher_assignments ta
          join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
          where ta.tenant_id = result_batches.tenant_id
            and ta.section_id = result_batches.section_id
            and ta.academic_session_id = result_batches.academic_session_id
            and sp.user_id = (select auth.uid())
        ))
  );

-- ---------------------------------------------------------------------------
-- 4. Computed per-student results inside a batch (reproducible snapshots)
-- ---------------------------------------------------------------------------
create table public.result_student_records (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  batch_id                uuid not null,
  academic_session_id     uuid not null,
  exam_term_id            uuid not null,
  class_id                uuid not null,
  section_id              uuid not null,
  student_id              uuid not null,
  subject_results_json    jsonb not null check (jsonb_typeof(subject_results_json) = 'array'),
  input_snapshot_json     jsonb not null check (jsonb_typeof(input_snapshot_json) = 'object'),
  policy_snapshot_json    jsonb not null check (jsonb_typeof(policy_snapshot_json) = 'object'),
  attendance_summary_json jsonb check (attendance_summary_json is null or jsonb_typeof(attendance_summary_json) = 'object'),
  total_obtained          numeric(10,2),
  total_max               numeric(10,2) not null check (total_max >= 0),
  overall_pct             numeric(6,2),
  overall_grade           text,
  gpa                     numeric(4,2),
  result_status           text not null check (result_status in ('pass', 'fail', 'compartment', 'incomplete', 'withheld', 'exempt', 'needs_improvement')),
  eligibility_status      text not null default 'not_evaluated' check (eligibility_status in ('eligible', 'ineligible', 'not_evaluated')),
  missing_subjects        text[] not null default array[]::text[],
  compartment_subjects    text[] not null default array[]::text[],
  teacher_remarks         text,
  principal_remarks       text,
  calculation_sha256      text not null check (calculation_sha256 ~ '^[0-9a-f]{64}$'),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint result_student_records_unique unique (tenant_id, batch_id, student_id),
  foreign key (tenant_id, batch_id) references public.result_batches (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete restrict
);

create index result_student_records_batch_idx
  on public.result_student_records (tenant_id, batch_id, student_id);

alter table public.result_student_records enable row level security;
alter table public.result_student_records force  row level security;
revoke all on public.result_student_records from public, anon, authenticated, service_role;
grant select on public.result_student_records to authenticated;
grant select, insert, update on public.result_student_records to service_role;

create policy result_student_records_select_staff on public.result_student_records
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['teacher'])
        and exists (
          select 1 from public.teacher_assignments ta
          join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
          where ta.tenant_id = result_student_records.tenant_id
            and ta.section_id = result_student_records.section_id
            and ta.academic_session_id = result_student_records.academic_session_id
            and sp.user_id = (select auth.uid())
        ))
  );

-- ---------------------------------------------------------------------------
-- 5. Moderation proposals & approvals (maker-checker enforced)
-- ---------------------------------------------------------------------------
create table public.result_moderation_proposals (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  batch_id        uuid not null,
  student_id      uuid,
  subject_id      uuid,
  scope           text not null check (scope in ('class', 'subject', 'student')),
  proposal_type   text not null check (proposal_type in ('grace_marks', 'scaling', 'remark_override', 'status_override', 'withhold')),
  proposed_delta  numeric(6,2),
  proposed_value  text,
  reason          text not null check (length(btrim(reason)) >= 3),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  proposed_by     uuid not null,
  decided_by      uuid,
  decision_reason text,
  proposed_at     timestamptz not null default now(),
  decided_at      timestamptz,
  foreign key (tenant_id, batch_id) references public.result_batches (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete restrict
);

create index result_moderation_proposals_batch_idx
  on public.result_moderation_proposals (tenant_id, batch_id, status, proposed_at desc);

alter table public.result_moderation_proposals enable row level security;
alter table public.result_moderation_proposals force  row level security;
revoke all on public.result_moderation_proposals from public, anon, authenticated, service_role;
grant select on public.result_moderation_proposals to authenticated;
grant select, insert, update on public.result_moderation_proposals to service_role;

create policy result_moderation_proposals_select_admin on public.result_moderation_proposals
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['teacher']) and proposed_by = (select auth.uid()))
  );

create table public.result_approvals (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  batch_id         uuid not null,
  stage            text not null check (stage in ('submission', 'review', 'moderation', 'approval', 'publication', 'amendment')),
  decision         text not null check (decision in ('approved', 'rejected', 'submitted', 'published')),
  approver_user_id uuid not null,
  approver_role    text not null,
  reason           text,
  metadata         jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  decided_at       timestamptz not null default now(),
  foreign key (tenant_id, batch_id) references public.result_batches (tenant_id, id) on delete cascade
);

create index result_approvals_batch_idx on public.result_approvals (tenant_id, batch_id, decided_at desc);

alter table public.result_approvals enable row level security;
alter table public.result_approvals force  row level security;
revoke all on public.result_approvals from public, anon, authenticated, service_role;
grant select on public.result_approvals to authenticated;
grant select, insert on public.result_approvals to service_role;

create policy result_approvals_select_admin on public.result_approvals
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 6. Append-only batch status transition history
-- ---------------------------------------------------------------------------
create table public.result_batch_history (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  batch_id      uuid not null,
  from_status   text,
  to_status     text not null,
  actor_user_id uuid not null,
  actor_role    text not null,
  reason        text,
  metadata      jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at    timestamptz not null default now(),
  foreign key (tenant_id, batch_id) references public.result_batches (tenant_id, id) on delete cascade
);

create index result_batch_history_batch_idx on public.result_batch_history (tenant_id, batch_id, created_at desc);

alter table public.result_batch_history enable row level security;
alter table public.result_batch_history force  row level security;
revoke all on public.result_batch_history from public, anon, authenticated, service_role;
grant select on public.result_batch_history to authenticated;
grant select, insert on public.result_batch_history to service_role;

create policy result_batch_history_select_admin on public.result_batch_history
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 7. Strictly immutable published result snapshots (versioned amendments)
-- ---------------------------------------------------------------------------
create table public.result_published_snapshots (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  batch_id               uuid not null,
  result_version_number  integer not null check (result_version_number >= 1),
  academic_session_id    uuid not null,
  exam_term_id           uuid not null,
  class_id               uuid not null,
  section_id             uuid not null,
  student_id             uuid not null,
  policy_version_id      uuid not null,
  policy_snapshot_json   jsonb not null check (jsonb_typeof(policy_snapshot_json) = 'object'),
  result_snapshot_json   jsonb not null check (jsonb_typeof(result_snapshot_json) = 'object'),
  payload_sha256         text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  supersedes_snapshot_id uuid,
  amendment_reason       text,
  published_by           uuid not null,
  published_at           timestamptz not null default now(),
  constraint result_published_snapshots_unique unique (tenant_id, exam_term_id, student_id, result_version_number),
  constraint result_published_snapshots_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, batch_id) references public.result_batches (tenant_id, id) on delete restrict,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, policy_version_id) references public.result_policy_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, supersedes_snapshot_id) references public.result_published_snapshots (tenant_id, id) on delete restrict
);

create index result_published_snapshots_student_idx
  on public.result_published_snapshots (tenant_id, exam_term_id, student_id, result_version_number desc);

alter table public.result_published_snapshots enable row level security;
alter table public.result_published_snapshots force  row level security;
revoke all on public.result_published_snapshots from public, anon, authenticated, service_role;
grant select on public.result_published_snapshots to authenticated;
grant select, insert on public.result_published_snapshots to service_role;

create policy result_published_snapshots_select_scoped on public.result_published_snapshots
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['teacher'])
        and exists (
          select 1 from public.teacher_assignments ta
          join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
          where ta.tenant_id = result_published_snapshots.tenant_id
            and ta.section_id = result_published_snapshots.section_id
            and ta.academic_session_id = result_published_snapshots.academic_session_id
            and sp.user_id = (select auth.uid())
        ))
    or private.is_guardian_of(tenant_id, student_id)
    or (private.member_role_in(tenant_id, array['student'])
        and exists (
          select 1 from public.students s
          where s.tenant_id = result_published_snapshots.tenant_id
            and s.id = result_published_snapshots.student_id
            and s.user_id = (select auth.uid())
        ))
  );

-- ---------------------------------------------------------------------------
-- 8. Versioned report cards (bound to exact immutable result snapshot)
-- ---------------------------------------------------------------------------
create table public.report_card_versions (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  published_snapshot_id    uuid not null,
  student_id               uuid not null,
  academic_session_id      uuid not null,
  exam_term_id             uuid not null,
  section_id               uuid not null,
  version_number           integer not null check (version_number >= 1),
  verification_code        text not null unique check (length(btrim(verification_code)) >= 8),
  school_snapshot_json     jsonb not null check (jsonb_typeof(school_snapshot_json) = 'object'),
  academic_snapshot_json   jsonb not null check (jsonb_typeof(academic_snapshot_json) = 'object'),
  attendance_snapshot_json jsonb check (attendance_snapshot_json is null or jsonb_typeof(attendance_snapshot_json) = 'object'),
  report_card_json         jsonb not null check (jsonb_typeof(report_card_json) = 'object'),
  teacher_remarks          text,
  principal_remarks        text,
  payload_sha256           text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  is_reissue               boolean not null default false,
  reissue_of_version_id    uuid,
  reissue_reason           text,
  status                   text not null default 'published' check (status in ('published', 'superseded', 'revoked')),
  document_handoff_status  text not null default 'not_requested' check (document_handoff_status in ('not_requested', 'pending_m25_contract', 'linked')),
  published_by             uuid not null,
  published_at             timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  constraint report_card_versions_unique unique (tenant_id, exam_term_id, student_id, version_number),
  constraint report_card_versions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, published_snapshot_id) references public.result_published_snapshots (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, reissue_of_version_id) references public.report_card_versions (tenant_id, id) on delete restrict
);

create index report_card_versions_student_idx
  on public.report_card_versions (tenant_id, exam_term_id, student_id, version_number desc);

alter table public.report_card_versions enable row level security;
alter table public.report_card_versions force  row level security;
revoke all on public.report_card_versions from public, anon, authenticated, service_role;
grant select on public.report_card_versions to authenticated;
grant select, insert, update on public.report_card_versions to service_role;

create policy report_card_versions_select_scoped on public.report_card_versions
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['teacher'])
        and exists (
          select 1 from public.teacher_assignments ta
          join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
          where ta.tenant_id = report_card_versions.tenant_id
            and ta.section_id = report_card_versions.section_id
            and ta.academic_session_id = report_card_versions.academic_session_id
            and sp.user_id = (select auth.uid())
        ))
    or (private.is_guardian_of(tenant_id, student_id) and status = 'published')
    or (private.member_role_in(tenant_id, array['student'])
        and status = 'published'
        and exists (
          select 1 from public.students s
          where s.tenant_id = report_card_versions.tenant_id
            and s.id = report_card_versions.student_id
            and s.user_id = (select auth.uid())
        ))
  );

-- ---------------------------------------------------------------------------
-- Immutability triggers on published snapshots, audit ledgers & report cards
-- ---------------------------------------------------------------------------
create function private.forbid_result_record_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception '% is immutable (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end;
$$;
revoke all on function private.forbid_result_record_mutation() from public, anon, authenticated;

create trigger result_published_snapshots_immutable
  before update or delete on public.result_published_snapshots
  for each row execute function private.forbid_result_record_mutation();

create trigger result_approvals_immutable
  before update or delete on public.result_approvals
  for each row execute function private.forbid_result_record_mutation();

create trigger result_batch_history_immutable
  before update or delete on public.result_batch_history
  for each row execute function private.forbid_result_record_mutation();

create function private.guard_report_card_version_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'report_card_versions cannot be deleted' using errcode = '55000';
  end if;
  if new.report_card_json is distinct from old.report_card_json
     or new.school_snapshot_json is distinct from old.school_snapshot_json
     or new.academic_snapshot_json is distinct from old.academic_snapshot_json
     or new.attendance_snapshot_json is distinct from old.attendance_snapshot_json
     or new.teacher_remarks is distinct from old.teacher_remarks
     or new.principal_remarks is distinct from old.principal_remarks
     or new.payload_sha256 is distinct from old.payload_sha256
     or new.verification_code is distinct from old.verification_code
     or new.published_snapshot_id is distinct from old.published_snapshot_id
     or new.version_number is distinct from old.version_number then
    raise exception 'report_card_versions content is immutable; reissue a new version instead' using errcode = '55000';
  end if;
  if old.status in ('superseded', 'revoked') and new.status = 'published' then
    raise exception 'superseded or revoked report card cannot revert to published' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_report_card_version_immutable() from public, anon, authenticated;

create trigger report_card_versions_immutable_guard
  before update or delete on public.report_card_versions
  for each row execute function private.guard_report_card_version_immutable();

-- ---------------------------------------------------------------------------
-- Atomic transactional publication RPC (locks batch, locks policy, snapshots,
-- supersedes prior published report-card versions, emits outbox events atomically)
-- ---------------------------------------------------------------------------
create function public.publish_result_batch(
  p_tenant_id     uuid,
  p_batch_id      uuid,
  p_actor_user_id uuid,
  p_actor_role    text,
  p_school_snap   jsonb,
  p_academic_snap jsonb,
  p_cards         jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch   public.result_batches%rowtype;
  v_policy  public.result_policy_versions%rowtype;
  v_item    jsonb;
  v_prev    public.result_published_snapshots%rowtype;
  v_prev_rc public.report_card_versions%rowtype;
  v_next_v  integer;
  v_snap_id uuid;
  v_rc_id   uuid;
  v_count   integer := 0;
  v_event   text;
  v_is_amend boolean;
begin
  select * into v_batch from public.result_batches
   where tenant_id = p_tenant_id and id = p_batch_id
   for update;
  if not found then
    raise exception 'result batch not found' using errcode = 'P0404';
  end if;
  if v_batch.status = 'published' then
    return jsonb_build_object('batch_id', v_batch.id, 'status', 'published', 'replayed', true);
  end if;
  if v_batch.status <> 'approved' then
    raise exception 'result batch must be approved before publication (current: %)', v_batch.status using errcode = 'P0409';
  end if;

  select * into v_policy from public.result_policy_versions
   where tenant_id = p_tenant_id and id = v_batch.policy_version_id
   for update;
  if not found then
    raise exception 'policy version not found' using errcode = 'P0404';
  end if;

  -- Permanently lock the grading policy version once used for official publication.
  update public.result_policy_versions set is_locked = true, updated_at = now()
   where tenant_id = p_tenant_id and id = v_policy.id and not is_locked;

  v_is_amend := v_batch.amendment_of_batch_id is not null;

  for v_item in select * from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) loop
    select * into v_prev from public.result_published_snapshots
     where tenant_id = p_tenant_id and exam_term_id = v_batch.exam_term_id
       and student_id = (v_item->>'student_id')::uuid
     order by result_version_number desc limit 1;

    v_next_v := coalesce(v_prev.result_version_number, 0) + 1;

    insert into public.result_published_snapshots (
      tenant_id, batch_id, result_version_number, academic_session_id, exam_term_id,
      class_id, section_id, student_id, policy_version_id, policy_snapshot_json,
      result_snapshot_json, payload_sha256, supersedes_snapshot_id, amendment_reason,
      published_by
    ) values (
      p_tenant_id, v_batch.id, v_next_v, v_batch.academic_session_id, v_batch.exam_term_id,
      v_batch.class_id, v_batch.section_id, (v_item->>'student_id')::uuid, v_policy.id,
      v_item->'policy_snapshot_json', v_item->'result_snapshot_json', v_item->>'payload_sha256',
      v_prev.id, v_batch.amendment_reason, p_actor_user_id
    ) returning id into v_snap_id;

    select * into v_prev_rc from public.report_card_versions
     where tenant_id = p_tenant_id and exam_term_id = v_batch.exam_term_id
       and student_id = (v_item->>'student_id')::uuid and status = 'published'
     order by version_number desc limit 1;

    if found then
      update public.report_card_versions set status = 'superseded'
       where tenant_id = p_tenant_id and id = v_prev_rc.id;
    end if;

    insert into public.report_card_versions (
      tenant_id, published_snapshot_id, student_id, academic_session_id, exam_term_id,
      section_id, version_number, verification_code, school_snapshot_json,
      academic_snapshot_json, attendance_snapshot_json, report_card_json,
      teacher_remarks, principal_remarks, payload_sha256, is_reissue,
      reissue_of_version_id, reissue_reason, status, published_by
    ) values (
      p_tenant_id, v_snap_id, (v_item->>'student_id')::uuid, v_batch.academic_session_id, v_batch.exam_term_id,
      v_batch.section_id, v_next_v, v_item->>'verification_code', p_school_snap,
      p_academic_snap, nullif(v_item->'attendance_snapshot_json', 'null'::jsonb), v_item->'report_card_json',
      v_item->>'teacher_remarks', v_item->>'principal_remarks', v_item->>'payload_sha256',
      v_is_amend or v_prev_rc.id is not null, v_prev_rc.id, v_batch.amendment_reason, 'published', p_actor_user_id
    ) returning id into v_rc_id;

    perform public.emit_domain_event(
      p_tenant_id,
      case when v_is_amend or v_prev_rc.id is not null then 'report_card.reissued' else 'report_card.generated' end,
      jsonb_build_object('schema_version', 1, 'report_card_version_id', v_rc_id, 'batch_id', v_batch.id, 'version_number', v_next_v, 'exam_term_id', v_batch.exam_term_id),
      'report_card:' || v_rc_id::text
    );

    v_count := v_count + 1;
  end loop;

  update public.result_batches
     set status = 'published', published_by = p_actor_user_id, published_at = now(),
         optimistic_version = optimistic_version + 1, updated_at = now()
   where tenant_id = p_tenant_id and id = v_batch.id;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason)
  values (p_tenant_id, v_batch.id, 'approved', 'published', p_actor_user_id, p_actor_role, coalesce(v_batch.amendment_reason, 'Published official results'));

  insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason)
  values (p_tenant_id, v_batch.id, case when v_is_amend then 'amendment' else 'publication' end, 'published', p_actor_user_id, p_actor_role, v_batch.amendment_reason);

  v_event := case when v_is_amend then 'result.amended' else 'result.published' end;
  perform public.emit_domain_event(
    p_tenant_id,
    v_event,
    jsonb_build_object('schema_version', 1, 'batch_id', v_batch.id, 'exam_term_id', v_batch.exam_term_id, 'section_id', v_batch.section_id, 'count', v_count),
    v_event || ':' || v_batch.id::text
  );

  return jsonb_build_object('batch_id', v_batch.id, 'status', 'published', 'published_count', v_count, 'replayed', false);
end;
$$;
revoke all on function public.publish_result_batch(uuid, uuid, uuid, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.publish_result_batch(uuid, uuid, uuid, text, jsonb, jsonb, jsonb) to service_role;
