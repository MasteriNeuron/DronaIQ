-- Module 37: Accreditation & Compliance.
-- Built on the M36 branch. Reuses, never duplicates: M25 documents (file storage), M13 staff_profiles (owners), M28 campuses and campus scope, M18 notices, M29 (domain events a
-- workflow may react to), M17/M23/M24/M36 records (by validated reference only), M26 (no analytics store here: report functions only).
-- M37 records what the SCHOOL assessed and decided. Nothing here is, or implies, a regulator's or accreditation body's certification: readiness is always "internal", an external
-- outcome exists only as a person's recorded statement with a reference, and no submission to an authority is ever made by the system.
-- Private M3/M22/M34 records are never copied or referenced: evidence from those modules must be an approved M25 document, a manual statement, or (later) an explicit contract.

-- ---- frameworks, versions, standards (configuration only: no code, no SQL, no expressions) ----
create table public.cmp_frameworks (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'), name text not null check (char_length(btrim(name)) between 3 and 150),
  body_name text check (body_name is null or char_length(body_name) <= 150), kind text not null default 'accreditation' check (kind in ('accreditation', 'regulatory', 'internal')),
  country text check (country is null or char_length(country) <= 60), description text check (description is null or char_length(description) <= 800),
  status text not null default 'active' check (status in ('active', 'archived')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index cmp_frameworks_code_uq on public.cmp_frameworks (tenant_id, lower(code));
create table public.cmp_duties (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null, role text not null check (role in ('compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner', 'reviewer', 'internal_auditor', 'signatory', 'external_assessor', 'trust_admin')),
  campus_id uuid, department text check (department is null or char_length(department) between 2 and 80), framework_id uuid,
  status text not null default 'active' check (status in ('active', 'ended')), expires_at timestamptz, granted_by uuid not null, ended_by uuid,
  created_at timestamptz not null default now(), ended_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, framework_id) references public.cmp_frameworks (tenant_id, id),
  check ((status = 'ended') = (ended_at is not null)), check (role <> 'campus_coordinator' or campus_id is not null),
  check (role <> 'external_assessor' or (expires_at is not null and framework_id is not null)), check (role <> 'evidence_owner' or department is not null)
);
create unique index cmp_duties_live_uq on public.cmp_duties (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(lower(department), ''), coalesce(framework_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';
create table public.cmp_audit (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(), action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, campus_id uuid, ref_type text, ref_id uuid, meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 1500)
);
create index cmp_audit_idx on public.cmp_audit (tenant_id, occurred_at desc);
create index cmp_audit_ref_idx on public.cmp_audit (tenant_id, ref_type, ref_id, occurred_at desc);
create table public.cmp_versions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  framework_id uuid not null, version integer not null check (version >= 1), label text check (label is null or char_length(label) <= 80),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'published', 'superseded', 'retired')), effective_from date, effective_to date,
  scoring_mode text not null default 'none' check (scoring_mode in ('none', 'points', 'weighted', 'maturity')), pass_mark numeric(6,2) check (pass_mark is null or pass_mark >= 0),
  change_note text check (change_note is null or char_length(change_note) <= 400), copied_from uuid,
  created_by uuid not null, submitted_by uuid, approved_by uuid, published_at timestamptz, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, framework_id, version), foreign key (tenant_id, framework_id) references public.cmp_frameworks (tenant_id, id),
  check (effective_to is null or effective_from is null or effective_to >= effective_from),
  check (approved_by is null or (approved_by is distinct from submitted_by and approved_by is distinct from created_by))
);
create unique index cmp_versions_one_open_uq on public.cmp_versions (tenant_id, framework_id) where status in ('draft', 'submitted');
create unique index cmp_versions_one_published_uq on public.cmp_versions (tenant_id, framework_id) where status = 'published';
create table public.cmp_standards (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  version_id uuid not null, parent_id uuid, level text not null check (level in ('domain', 'standard', 'criterion', 'subcriterion')),
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'), title text not null check (char_length(btrim(title)) between 2 and 200), description text check (description is null or char_length(description) <= 1200),
  mandatory boolean not null default false, weight numeric(8,2) not null default 1 check (weight >= 0), max_score numeric(8,2) check (max_score is null or max_score > 0), sort_order integer not null default 0,
  unique (tenant_id, id), unique (tenant_id, version_id, id), unique (tenant_id, version_id, code),
  foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id), foreign key (tenant_id, version_id, parent_id) references public.cmp_standards (tenant_id, version_id, id),
  check ((level = 'domain') = (parent_id is null))
);
create index cmp_standards_idx on public.cmp_standards (tenant_id, version_id, sort_order);
create table public.cmp_std_reqs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  standard_id uuid not null, label text not null check (char_length(btrim(label)) between 2 and 200), classification text not null default 'record' check (classification in ('policy', 'record', 'report', 'certificate', 'minutes', 'photo', 'data_extract', 'other')),
  mandatory boolean not null default true, max_age_days integer check (max_age_days is null or max_age_days between 1 and 3650),
  unique (tenant_id, id), foreign key (tenant_id, standard_id) references public.cmp_standards (tenant_id, id)
);
create index cmp_std_reqs_idx on public.cmp_std_reqs (tenant_id, standard_id);
create table public.cmp_score_levels (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  version_id uuid not null, value numeric(8,2) not null check (value >= 0), label text not null check (char_length(btrim(label)) between 1 and 80),
  unique (tenant_id, id), unique (tenant_id, version_id, value), foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id)
);
create table public.cmp_version_scopes (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  version_id uuid not null, campus_id uuid, programme text check (programme is null or char_length(programme) <= 80), institution_type text check (institution_type is null or char_length(institution_type) <= 80),
  unique (tenant_id, id), foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check (campus_id is not null or programme is not null or institution_type is not null)
);
create index cmp_scopes_idx on public.cmp_version_scopes (tenant_id, version_id);
create table public.cmp_adoptions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  framework_id uuid not null, version_id uuid not null, campus_id uuid, status text not null default 'adopted' check (status in ('adopted', 'renewal_due', 'lapsed', 'withdrawn')),
  adopted_on date not null, valid_until date, renewal_of uuid, last_reminded_on date, reminder_days integer not null default 60 check (reminder_days between 1 and 365),
  external_outcome text check (external_outcome is null or external_outcome in ('not_applied', 'applied', 'outcome_recorded')), external_ref text check (external_ref is null or char_length(external_ref) <= 120),
  external_note text check (external_note is null or char_length(external_note) <= 400), external_recorded_by uuid, external_recorded_at timestamptz,
  adopted_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, framework_id) references public.cmp_frameworks (tenant_id, id), foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check (valid_until is null or valid_until >= adopted_on),
  check (external_outcome is distinct from 'outcome_recorded' or (external_ref is not null and external_recorded_by is not null))
);
create unique index cmp_adoptions_live_uq on public.cmp_adoptions (tenant_id, framework_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status in ('adopted', 'renewal_due');

-- ---- obligations ---------------------------------------------------------------------------
create table public.cmp_obligations (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'), title text not null check (char_length(btrim(title)) between 3 and 200), category text not null check (char_length(category) between 2 and 60),
  description text check (description is null or char_length(description) <= 1200), authority text check (authority is null or char_length(authority) <= 150),
  level text not null default 'school' check (level in ('school', 'trust', 'campus')), campus_id uuid, effective_from date, expires_on date, frequency text not null default 'annual' check (frequency in ('one_time', 'monthly', 'quarterly', 'half_yearly', 'annual', 'biennial')),
  next_due_on date, renewal_due_on date, department text check (department is null or char_length(department) between 2 and 80), owner_user_id uuid,
  review_required boolean not null default true, status text not null default 'applicable' check (status in ('applicable', 'not_applicable', 'pending_evidence', 'under_review', 'compliant', 'partially_compliant', 'non_compliant')),
  status_by uuid, status_at timestamptz, status_note text check (status_note is null or char_length(status_note) <= 400), review_requested_by uuid,
  last_reminded_on date, remind_days integer not null default 30 check (remind_days between 1 and 365), version integer not null default 1, idempotency_key text,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check ((level = 'campus') = (campus_id is not null)),
  check (expires_on is null or effective_from is null or expires_on >= effective_from)
);
create unique index cmp_obligations_code_uq on public.cmp_obligations (tenant_id, lower(code));
create unique index cmp_obligations_idem_uq on public.cmp_obligations (tenant_id, idempotency_key) where idempotency_key is not null;
create index cmp_obligations_idx on public.cmp_obligations (tenant_id, status, next_due_on);
create table public.cmp_obligation_reqs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  obligation_id uuid not null, label text not null check (char_length(btrim(label)) between 2 and 200), classification text not null default 'record' check (classification in ('policy', 'record', 'report', 'certificate', 'minutes', 'photo', 'data_extract', 'other')),
  mandatory boolean not null default true, max_age_days integer check (max_age_days is null or max_age_days between 1 and 3650),
  unique (tenant_id, id), foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id)
);
create index cmp_obl_reqs_idx on public.cmp_obligation_reqs (tenant_id, obligation_id);
create table public.cmp_obligation_history (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  obligation_id uuid not null, from_status text, to_status text not null, reason text check (reason is null or char_length(reason) <= 400), actor_user_id uuid, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id)
);
create index cmp_obl_hist_idx on public.cmp_obligation_history (tenant_id, obligation_id, created_at);
create table public.cmp_submissions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  obligation_id uuid not null, milestone text not null check (char_length(btrim(milestone)) between 2 and 120), due_on date not null,
  status text not null default 'preparing' check (status in ('preparing', 'ready_to_submit', 'submitted_externally', 'acknowledged_externally')),
  external_ref text check (external_ref is null or char_length(external_ref) <= 120), external_on date, note text check (note is null or char_length(note) <= 400), recorded_by uuid not null, updated_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id),
  check (status not in ('submitted_externally', 'acknowledged_externally') or (external_ref is not null and external_on is not null))
);
create index cmp_sub_idx on public.cmp_submissions (tenant_id, obligation_id, due_on);

-- ---- evidence (M25 holds the file; this keeps the reference, the decision and the history) ------------
create table public.cmp_evidence (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  evidence_no text not null, title text not null check (char_length(btrim(title)) between 3 and 200), description text check (description is null or char_length(description) <= 1000),
  classification text not null default 'record' check (classification in ('policy', 'record', 'report', 'certificate', 'minutes', 'photo', 'data_extract', 'other')),
  department text check (department is null or char_length(department) between 2 and 80), owner_user_id uuid not null, campus_id uuid, confidential boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'expired', 'archived', 'replaced')), current_version integer not null default 1,
  valid_from date, valid_to date, replaced_by uuid, last_reminded_on date, remind_days integer not null default 30 check (remind_days between 1 and 365),
  version integer not null default 1, idempotency_key text, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, evidence_no), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, replaced_by) references public.cmp_evidence (tenant_id, id),
  check (valid_to is null or valid_from is null or valid_to >= valid_from), check (status <> 'replaced' or replaced_by is not null)
);
create unique index cmp_evidence_idem_uq on public.cmp_evidence (tenant_id, idempotency_key) where idempotency_key is not null;
create index cmp_evidence_idx on public.cmp_evidence (tenant_id, status, valid_to);
create table public.cmp_evidence_versions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  evidence_id uuid not null, version_no integer not null check (version_no >= 1), source_kind text not null check (source_kind in ('m25_document', 'module_reference', 'manual_statement')),
  document_id uuid, source_module text check (source_module is null or source_module in ('M17', 'M23', 'M36')), source_ref_type text check (source_ref_type is null or char_length(source_ref_type) <= 40), source_ref_id uuid,
  source_label text check (source_label is null or char_length(source_label) <= 150), statement text check (statement is null or char_length(statement) <= 1500), provenance text not null check (char_length(btrim(provenance)) between 3 and 300),
  valid_from date, valid_to date, submitted_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), unique (tenant_id, evidence_id, version_no), foreign key (tenant_id, evidence_id) references public.cmp_evidence (tenant_id, id), foreign key (tenant_id, document_id) references public.documents (tenant_id, id),
  check (source_kind <> 'm25_document' or document_id is not null), check (source_kind <> 'module_reference' or (source_module is not null and source_ref_type is not null and source_ref_id is not null)),
  check (source_kind <> 'manual_statement' or statement is not null), check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create table public.cmp_evidence_links (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  evidence_id uuid not null, standard_id uuid, std_req_id uuid, obligation_id uuid, obl_req_id uuid, finding_id uuid, action_id uuid, linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, evidence_id) references public.cmp_evidence (tenant_id, id), foreign key (tenant_id, standard_id) references public.cmp_standards (tenant_id, id),
  foreign key (tenant_id, std_req_id) references public.cmp_std_reqs (tenant_id, id), foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id),
  foreign key (tenant_id, obl_req_id) references public.cmp_obligation_reqs (tenant_id, id),
  check (num_nonnulls(standard_id, obligation_id, finding_id, action_id) = 1), check (std_req_id is null or standard_id is not null), check (obl_req_id is null or obligation_id is not null)
);
create unique index cmp_ev_links_uq on public.cmp_evidence_links (tenant_id, evidence_id, coalesce(standard_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(std_req_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(obligation_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(obl_req_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(finding_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(action_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index cmp_ev_links_std_idx on public.cmp_evidence_links (tenant_id, standard_id) where standard_id is not null;
create index cmp_ev_links_obl_idx on public.cmp_evidence_links (tenant_id, obligation_id) where obligation_id is not null;
create table public.cmp_evidence_reviews (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  evidence_id uuid not null, version_no integer not null, decision text not null check (decision in ('approved', 'rejected', 'returned')), reason text not null check (char_length(btrim(reason)) between 5 and 400),
  reviewer_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), unique (tenant_id, evidence_id, version_no), foreign key (tenant_id, evidence_id) references public.cmp_evidence (tenant_id, id)
);

-- ---- assessments ----------------------------------------------------------------------------
create table public.cmp_templates (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 150), kind text not null check (kind in ('self_assessment', 'internal_review', 'external_preparation')), version_id uuid not null,
  levels text[] not null default '{criterion,subcriterion}' check (levels <@ array['domain', 'standard', 'criterion', 'subcriterion']::text[] and cardinality(levels) >= 1), mandatory_only boolean not null default false,
  status text not null default 'active' check (status in ('active', 'retired')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id)
);
create table public.cmp_assessments (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  assessment_no text not null, title text not null check (char_length(btrim(title)) between 3 and 150), template_id uuid not null, framework_id uuid not null, version_id uuid not null, kind text not null,
  campus_id uuid, department text check (department is null or char_length(department) between 2 and 80), period_start date, period_end date, due_on date,
  status text not null default 'draft' check (status in ('draft', 'open', 'completed', 'approved', 'cancelled')),
  score_total numeric(10,2), score_max numeric(10,2), score_pct numeric(6,2), pass boolean, created_by uuid not null, completed_by uuid, completed_at timestamptz, approved_by uuid, approved_at timestamptz,
  last_reminded_on date, schedule_id uuid, run_on date, version integer not null default 1, idempotency_key text, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, assessment_no), foreign key (tenant_id, template_id) references public.cmp_templates (tenant_id, id), foreign key (tenant_id, framework_id) references public.cmp_frameworks (tenant_id, id),
  foreign key (tenant_id, version_id) references public.cmp_versions (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check (period_end is null or period_start is null or period_end >= period_start),
  check (approved_by is null or (approved_by is distinct from created_by and approved_by is distinct from completed_by)), check (status <> 'approved' or approved_by is not null)
);
create unique index cmp_assessments_idem_uq on public.cmp_assessments (tenant_id, idempotency_key) where idempotency_key is not null;
create table public.cmp_schedules (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_id uuid not null, campus_id uuid, department text check (department is null or char_length(department) between 2 and 80), frequency text not null check (frequency in ('monthly', 'quarterly', 'half_yearly', 'annual')),
  next_run_on date not null, due_after_days integer not null default 30 check (due_after_days between 1 and 365), active boolean not null default true, created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, template_id) references public.cmp_templates (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
alter table public.cmp_assessments add foreign key (tenant_id, schedule_id) references public.cmp_schedules (tenant_id, id);
create unique index cmp_assessments_run_uq on public.cmp_assessments (tenant_id, schedule_id, run_on) where schedule_id is not null;
create table public.cmp_items (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  assessment_id uuid not null, standard_id uuid not null, assigned_to uuid, assigned_department text check (assigned_department is null or char_length(assigned_department) between 2 and 80),
  status text not null default 'pending' check (status in ('pending', 'responded', 'accepted', 'returned', 'not_applicable')), score numeric(8,2) check (score is null or score >= 0), score_level text, comment text check (comment is null or char_length(comment) <= 1000),
  na_reason text check (na_reason is null or char_length(na_reason) <= 300), responded_by uuid, responded_at timestamptz, reviewed_by uuid, reviewed_at timestamptz, review_comment text check (review_comment is null or char_length(review_comment) <= 500),
  version integer not null default 1, unique (tenant_id, id), unique (tenant_id, assessment_id, standard_id), foreign key (tenant_id, assessment_id) references public.cmp_assessments (tenant_id, id),
  foreign key (tenant_id, standard_id) references public.cmp_standards (tenant_id, id), check (reviewed_by is null or reviewed_by is distinct from responded_by),
  check (status <> 'not_applicable' or na_reason is not null)
);
create index cmp_items_idx on public.cmp_items (tenant_id, assessment_id, status);
create index cmp_items_assignee_idx on public.cmp_items (tenant_id, assigned_to) where assigned_to is not null;
create table public.cmp_item_history (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  item_id uuid not null, version integer not null, kind text not null check (kind in ('response', 'review', 'assignment')), status text not null, score numeric(8,2), score_level text, comment text, actor_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, item_id) references public.cmp_items (tenant_id, id)
);
create index cmp_item_hist_idx on public.cmp_item_history (tenant_id, item_id, created_at);
create table public.cmp_comments (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  assessment_id uuid not null, item_id uuid, body text not null check (char_length(btrim(body)) between 2 and 800), author_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, assessment_id) references public.cmp_assessments (tenant_id, id), foreign key (tenant_id, item_id) references public.cmp_items (tenant_id, id)
);
create table public.cmp_signoffs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  ref_type text not null check (ref_type in ('assessment', 'obligation')), ref_id uuid not null, level text not null check (level in ('campus', 'school')), campus_id uuid,
  statement text not null check (char_length(btrim(statement)) between 5 and 400), signed_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check ((level = 'campus') = (campus_id is not null))
);
create unique index cmp_signoffs_uq on public.cmp_signoffs (tenant_id, ref_type, ref_id, level, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---- findings, corrective and preventive actions ---------------------------------------------
create table public.cmp_findings (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  finding_no text not null, kind text not null check (kind in ('gap', 'non_conformity', 'audit_finding', 'observation')), severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null check (char_length(btrim(title)) between 3 and 200), description text check (description is null or char_length(description) <= 1500), campus_id uuid, department text check (department is null or char_length(department) between 2 and 80),
  standard_id uuid, obligation_id uuid, assessment_id uuid, item_id uuid, status text not null default 'open' check (status in ('open', 'in_progress', 'verification', 'closed')),
  owner_user_id uuid, due_on date, escalation_level integer not null default 0 check (escalation_level between 0 and 3), escalated_at timestamptz, raised_by uuid not null,
  closed_by uuid, closed_at timestamptz, closure_note text check (closure_note is null or char_length(closure_note) <= 400), reopened_count integer not null default 0, last_reminded_on date,
  version integer not null default 1, idempotency_key text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, finding_no), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, standard_id) references public.cmp_standards (tenant_id, id),
  foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id), foreign key (tenant_id, assessment_id) references public.cmp_assessments (tenant_id, id), foreign key (tenant_id, item_id) references public.cmp_items (tenant_id, id),
  check ((status = 'closed') = (closed_at is not null))
);
create unique index cmp_findings_idem_uq on public.cmp_findings (tenant_id, idempotency_key) where idempotency_key is not null;
create index cmp_findings_idx on public.cmp_findings (tenant_id, status, severity);
alter table public.cmp_evidence_links add foreign key (tenant_id, finding_id) references public.cmp_findings (tenant_id, id);
create table public.cmp_root_causes (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  finding_id uuid not null, method text not null check (method in ('five_whys', 'fishbone', 'process_review', 'other')), body text not null check (char_length(btrim(body)) between 5 and 1500), recorded_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, finding_id) references public.cmp_findings (tenant_id, id)
);
create table public.cmp_actions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  action_no text not null, finding_id uuid not null, kind text not null check (kind in ('corrective', 'preventive')), title text not null check (char_length(btrim(title)) between 3 and 200), description text check (description is null or char_length(description) <= 1000),
  owner_user_id uuid not null, department text check (department is null or char_length(department) between 2 and 80), target_on date not null,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'verified', 'ineffective', 'cancelled')), percent integer not null default 0 check (percent between 0 and 100),
  completed_by uuid, completed_at timestamptz, verified_by uuid, verified_at timestamptz, verification_note text check (verification_note is null or char_length(verification_note) <= 400),
  effectiveness text check (effectiveness is null or effectiveness in ('effective', 'partially_effective', 'ineffective')), effectiveness_review_on date, escalation_level integer not null default 0 check (escalation_level between 0 and 3),
  last_reminded_on date, version integer not null default 1, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, action_no), foreign key (tenant_id, finding_id) references public.cmp_findings (tenant_id, id),
  check (verified_by is null or (verified_by is distinct from owner_user_id and verified_by is distinct from completed_by)), check (status not in ('verified', 'ineffective') or verified_by is not null)
);
create index cmp_actions_idx on public.cmp_actions (tenant_id, status, target_on);
alter table public.cmp_evidence_links add foreign key (tenant_id, action_id) references public.cmp_actions (tenant_id, id);
create table public.cmp_action_updates (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  action_id uuid not null, kind text not null check (kind in ('progress', 'completion', 'verification', 'escalation', 'extension', 'cancellation')), percent integer, note text check (note is null or char_length(note) <= 500),
  actor_user_id uuid, created_at timestamptz not null default clock_timestamp(), unique (tenant_id, id), foreign key (tenant_id, action_id) references public.cmp_actions (tenant_id, id)
);

-- ---- risk register (versioned, attributable) ---------------------------------------------------
create table public.cmp_risks (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  risk_no text not null, title text not null check (char_length(btrim(title)) between 3 and 200), category text not null check (char_length(category) between 2 and 60), description text check (description is null or char_length(description) <= 1200),
  campus_id uuid, owner_user_id uuid not null, status text not null default 'open' check (status in ('open', 'mitigating', 'accepted', 'closed')),
  likelihood integer not null check (likelihood between 1 and 5), impact integer not null check (impact between 1 and 5), rating integer generated always as (likelihood * impact) stored,
  residual_likelihood integer check (residual_likelihood is null or residual_likelihood between 1 and 5), residual_impact integer check (residual_impact is null or residual_impact between 1 and 5),
  residual_rating integer generated always as (residual_likelihood * residual_impact) stored, mitigation text check (mitigation is null or char_length(mitigation) <= 1200), review_on date,
  decided_by uuid, decided_at timestamptz, last_reminded_on date, version integer not null default 1, idempotency_key text, created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, risk_no), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check ((residual_likelihood is null) = (residual_impact is null))
);
create unique index cmp_risks_idem_uq on public.cmp_risks (tenant_id, idempotency_key) where idempotency_key is not null;
create table public.cmp_risk_versions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  risk_id uuid not null, version integer not null, status text not null, likelihood integer not null, impact integer not null, residual_likelihood integer, residual_impact integer, mitigation text, owner_user_id uuid not null,
  review_on date, note text, actor_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), unique (tenant_id, risk_id, version), foreign key (tenant_id, risk_id) references public.cmp_risks (tenant_id, id)
);
create table public.cmp_risk_links (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  risk_id uuid not null, finding_id uuid, obligation_id uuid, linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, risk_id) references public.cmp_risks (tenant_id, id), foreign key (tenant_id, finding_id) references public.cmp_findings (tenant_id, id),
  foreign key (tenant_id, obligation_id) references public.cmp_obligations (tenant_id, id), check (num_nonnulls(finding_id, obligation_id) = 1)
);
create unique index cmp_risk_links_uq on public.cmp_risk_links (tenant_id, risk_id, coalesce(finding_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(obligation_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---- locked down ------------------------------------------------------------------------------
alter table public.cmp_frameworks enable row level security; alter table public.cmp_frameworks force row level security;
revoke all on public.cmp_frameworks from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_frameworks to service_role;
alter table public.cmp_duties enable row level security; alter table public.cmp_duties force row level security;
revoke all on public.cmp_duties from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_duties to service_role;
alter table public.cmp_audit enable row level security; alter table public.cmp_audit force row level security;
revoke all on public.cmp_audit from public, anon, authenticated, service_role; grant select, insert on public.cmp_audit to service_role;
alter table public.cmp_versions enable row level security; alter table public.cmp_versions force row level security;
revoke all on public.cmp_versions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_versions to service_role;
alter table public.cmp_standards enable row level security; alter table public.cmp_standards force row level security;
revoke all on public.cmp_standards from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_standards to service_role;
alter table public.cmp_std_reqs enable row level security; alter table public.cmp_std_reqs force row level security;
revoke all on public.cmp_std_reqs from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_std_reqs to service_role;
alter table public.cmp_score_levels enable row level security; alter table public.cmp_score_levels force row level security;
revoke all on public.cmp_score_levels from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_score_levels to service_role;
alter table public.cmp_version_scopes enable row level security; alter table public.cmp_version_scopes force row level security;
revoke all on public.cmp_version_scopes from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_version_scopes to service_role;
alter table public.cmp_adoptions enable row level security; alter table public.cmp_adoptions force row level security;
revoke all on public.cmp_adoptions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_adoptions to service_role;
alter table public.cmp_obligations enable row level security; alter table public.cmp_obligations force row level security;
revoke all on public.cmp_obligations from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_obligations to service_role;
alter table public.cmp_obligation_reqs enable row level security; alter table public.cmp_obligation_reqs force row level security;
revoke all on public.cmp_obligation_reqs from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_obligation_reqs to service_role;
alter table public.cmp_obligation_history enable row level security; alter table public.cmp_obligation_history force row level security;
revoke all on public.cmp_obligation_history from public, anon, authenticated, service_role; grant select, insert on public.cmp_obligation_history to service_role;
alter table public.cmp_submissions enable row level security; alter table public.cmp_submissions force row level security;
revoke all on public.cmp_submissions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_submissions to service_role;
alter table public.cmp_evidence enable row level security; alter table public.cmp_evidence force row level security;
revoke all on public.cmp_evidence from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_evidence to service_role;
alter table public.cmp_evidence_versions enable row level security; alter table public.cmp_evidence_versions force row level security;
revoke all on public.cmp_evidence_versions from public, anon, authenticated, service_role; grant select, insert on public.cmp_evidence_versions to service_role;
alter table public.cmp_evidence_links enable row level security; alter table public.cmp_evidence_links force row level security;
revoke all on public.cmp_evidence_links from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_evidence_links to service_role;
alter table public.cmp_evidence_reviews enable row level security; alter table public.cmp_evidence_reviews force row level security;
revoke all on public.cmp_evidence_reviews from public, anon, authenticated, service_role; grant select, insert on public.cmp_evidence_reviews to service_role;
alter table public.cmp_templates enable row level security; alter table public.cmp_templates force row level security;
revoke all on public.cmp_templates from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_templates to service_role;
alter table public.cmp_assessments enable row level security; alter table public.cmp_assessments force row level security;
revoke all on public.cmp_assessments from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_assessments to service_role;
alter table public.cmp_schedules enable row level security; alter table public.cmp_schedules force row level security;
revoke all on public.cmp_schedules from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_schedules to service_role;
alter table public.cmp_items enable row level security; alter table public.cmp_items force row level security;
revoke all on public.cmp_items from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_items to service_role;
alter table public.cmp_item_history enable row level security; alter table public.cmp_item_history force row level security;
revoke all on public.cmp_item_history from public, anon, authenticated, service_role; grant select, insert on public.cmp_item_history to service_role;
alter table public.cmp_comments enable row level security; alter table public.cmp_comments force row level security;
revoke all on public.cmp_comments from public, anon, authenticated, service_role; grant select, insert on public.cmp_comments to service_role;
alter table public.cmp_signoffs enable row level security; alter table public.cmp_signoffs force row level security;
revoke all on public.cmp_signoffs from public, anon, authenticated, service_role; grant select, insert on public.cmp_signoffs to service_role;
alter table public.cmp_findings enable row level security; alter table public.cmp_findings force row level security;
revoke all on public.cmp_findings from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_findings to service_role;
alter table public.cmp_root_causes enable row level security; alter table public.cmp_root_causes force row level security;
revoke all on public.cmp_root_causes from public, anon, authenticated, service_role; grant select, insert on public.cmp_root_causes to service_role;
alter table public.cmp_actions enable row level security; alter table public.cmp_actions force row level security;
revoke all on public.cmp_actions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_actions to service_role;
alter table public.cmp_action_updates enable row level security; alter table public.cmp_action_updates force row level security;
revoke all on public.cmp_action_updates from public, anon, authenticated, service_role; grant select, insert on public.cmp_action_updates to service_role;
alter table public.cmp_risks enable row level security; alter table public.cmp_risks force row level security;
revoke all on public.cmp_risks from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_risks to service_role;
alter table public.cmp_risk_versions enable row level security; alter table public.cmp_risk_versions force row level security;
revoke all on public.cmp_risk_versions from public, anon, authenticated, service_role; grant select, insert on public.cmp_risk_versions to service_role;
alter table public.cmp_risk_links enable row level security; alter table public.cmp_risk_links force row level security;
revoke all on public.cmp_risk_links from public, anon, authenticated, service_role; grant select, insert, update, delete on public.cmp_risk_links to service_role;
create function private.cmp_immutable() returns trigger language plpgsql security definer set search_path = '' as $$ begin raise exception 'this history is append-only' using errcode = '42501'; end $$;
create function private.cmp_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$ begin raise exception 'this history cannot be truncated' using errcode = '42501'; end $$;
create trigger cmp_action_updates_ro before update or delete on public.cmp_action_updates for each row execute function private.cmp_immutable();
create trigger cmp_action_updates_nt before truncate on public.cmp_action_updates for each statement execute function private.cmp_no_truncate();
create trigger cmp_audit_ro before update or delete on public.cmp_audit for each row execute function private.cmp_immutable();
create trigger cmp_audit_nt before truncate on public.cmp_audit for each statement execute function private.cmp_no_truncate();
create trigger cmp_comments_ro before update or delete on public.cmp_comments for each row execute function private.cmp_immutable();
create trigger cmp_comments_nt before truncate on public.cmp_comments for each statement execute function private.cmp_no_truncate();
create trigger cmp_evidence_reviews_ro before update or delete on public.cmp_evidence_reviews for each row execute function private.cmp_immutable();
create trigger cmp_evidence_reviews_nt before truncate on public.cmp_evidence_reviews for each statement execute function private.cmp_no_truncate();
create trigger cmp_evidence_versions_ro before update or delete on public.cmp_evidence_versions for each row execute function private.cmp_immutable();
create trigger cmp_evidence_versions_nt before truncate on public.cmp_evidence_versions for each statement execute function private.cmp_no_truncate();
create trigger cmp_item_history_ro before update or delete on public.cmp_item_history for each row execute function private.cmp_immutable();
create trigger cmp_item_history_nt before truncate on public.cmp_item_history for each statement execute function private.cmp_no_truncate();
create trigger cmp_obligation_history_ro before update or delete on public.cmp_obligation_history for each row execute function private.cmp_immutable();
create trigger cmp_obligation_history_nt before truncate on public.cmp_obligation_history for each statement execute function private.cmp_no_truncate();
create trigger cmp_risk_versions_ro before update or delete on public.cmp_risk_versions for each row execute function private.cmp_immutable();
create trigger cmp_risk_versions_nt before truncate on public.cmp_risk_versions for each statement execute function private.cmp_no_truncate();
create trigger cmp_root_causes_ro before update or delete on public.cmp_root_causes for each row execute function private.cmp_immutable();
create trigger cmp_root_causes_nt before truncate on public.cmp_root_causes for each statement execute function private.cmp_no_truncate();
create trigger cmp_signoffs_ro before update or delete on public.cmp_signoffs for each row execute function private.cmp_immutable();
create trigger cmp_signoffs_nt before truncate on public.cmp_signoffs for each statement execute function private.cmp_no_truncate();
-- A published framework version is frozen: its standards, requirements, scoring levels and scope can only change while it is a draft.
create function private.cmp_version_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ver uuid; v_tenant uuid := coalesce(new.tenant_id, old.tenant_id);
begin
  if tg_table_name = 'cmp_std_reqs' then select s.version_id into v_ver from public.cmp_standards s where s.tenant_id = v_tenant and s.id = coalesce(new.standard_id, old.standard_id);
  else v_ver := coalesce(new.version_id, old.version_id); end if;
  if v_ver is not null and exists (select 1 from public.cmp_versions v where v.tenant_id = v_tenant and v.id = v_ver and v.status <> 'draft') then raise exception 'a published framework version cannot be edited; start a new version' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger cmp_standards_frozen before insert or update or delete on public.cmp_standards for each row execute function private.cmp_version_frozen();
create trigger cmp_std_reqs_frozen before insert or update or delete on public.cmp_std_reqs for each row execute function private.cmp_version_frozen();
create trigger cmp_levels_frozen before insert or update or delete on public.cmp_score_levels for each row execute function private.cmp_version_frozen();
create trigger cmp_scopes_frozen before insert or update or delete on public.cmp_version_scopes for each row execute function private.cmp_version_frozen();
-- A closed finding and an approved or completed assessment keep what they said.
create function private.cmp_closed_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'cmp_findings' then
    if old.status = 'closed' and tg_op = 'DELETE' then raise exception 'a closed finding is kept' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and old.status = 'closed' and new.status = 'closed' then raise exception 'a closed finding is kept' using errcode = '42501'; end if;
    if tg_op = 'DELETE' then raise exception 'findings are never deleted' using errcode = '42501'; end if;
  elsif tg_table_name = 'cmp_assessments' then
    if tg_op = 'DELETE' then raise exception 'assessments are never deleted' using errcode = '42501'; end if;
    if old.status in ('approved', 'cancelled') and tg_op = 'UPDATE' then raise exception 'a finished assessment is kept' using errcode = '42501'; end if;
  else
    if exists (select 1 from public.cmp_assessments a where a.tenant_id = coalesce(new.tenant_id, old.tenant_id) and a.id = coalesce(new.assessment_id, old.assessment_id) and a.status in ('completed', 'approved', 'cancelled')) then raise exception 'a completed assessment keeps its responses' using errcode = '42501'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger cmp_findings_guard before update or delete on public.cmp_findings for each row execute function private.cmp_closed_guard();
create trigger cmp_assessments_guard before update or delete on public.cmp_assessments for each row execute function private.cmp_closed_guard();
create trigger cmp_items_guard before update or delete on public.cmp_items for each row execute function private.cmp_closed_guard();

-- ===========================================================================
-- 2. Helpers: duties, capabilities, visibility, audit
-- ===========================================================================
create function private.cmp_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.cmp_audit (tenant_id, action, actor_user_id, campus_id, ref_type, ref_id, meta) values (p_tenant, p_action, p_actor, p_campus, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.cmp_denied(p_tenant uuid, p_actor uuid, p_campus uuid, p_reason text, p_ref_type text default null, p_ref uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin perform private.cmp_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, p_ref_type, p_ref, '{}'::jsonb); return jsonb_build_object('denied', p_reason); end $$;
create function private.cmp_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.cmp_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.cmp_role(p_tenant, p_user) not in ('parent', 'student', 'alumni'), false)
$$;
create function private.cmp_is_admin(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.cmp_covers(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;
create function private.cmp_wide(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.campus_scope_state(p_tenant, p_user)->>'mode' = 'school_wide', false)
$$;
create function private.cmp_duty(p_tenant uuid, p_user uuid, p_roles text[], p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.cmp_staff(p_tenant, p_user) and private.cmp_covers(p_tenant, p_user, p_campus) and exists (
    select 1 from public.cmp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles) and (d.expires_at is null or d.expires_at > now()) and (d.campus_id is null or d.campus_id = p_campus))
$$;
create function private.cmp_duty_any(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select private.cmp_staff(p_tenant, p_user) and exists (select 1 from public.cmp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles) and (d.expires_at is null or d.expires_at > now()))
$$;
-- An external assessor reaches one framework, read-only, and only until the grant expires.
create function private.cmp_ext(p_tenant uuid, p_user uuid, p_framework uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.cmp_staff(p_tenant, p_user) and private.cmp_covers(p_tenant, p_user, p_campus) and exists (
    select 1 from public.cmp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = 'external_assessor' and d.framework_id = p_framework and d.expires_at > now() and (d.campus_id is null or d.campus_id = p_campus))
$$;
-- Capability by duty. A principal, administrator or teaching role adds nothing here.
create function private.cmp_can(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_roles text[];
begin
  v_roles := case p_cap
    when 'view' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin']
    when 'framework_manage' then array['compliance_admin', 'accreditation_coordinator']
    when 'framework_approve' then array['compliance_admin']
    when 'adopt' then array['compliance_admin', 'accreditation_coordinator']
    when 'obl_write' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator']
    when 'obl_review' then array['compliance_admin', 'accreditation_coordinator', 'reviewer', 'campus_coordinator']
    when 'evidence_write' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner']
    when 'evidence_review' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer']
    when 'evidence_view_all' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory']
    when 'assess_manage' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator']
    when 'assess_respond' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner']
    when 'assess_review' then array['compliance_admin', 'accreditation_coordinator', 'reviewer', 'internal_auditor']
    when 'assess_approve' then array['compliance_admin', 'signatory']
    when 'campus_signoff' then array['campus_coordinator', 'signatory']
    when 'finding_write' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor']
    when 'action_write' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner']
    when 'action_verify' then array['compliance_admin', 'accreditation_coordinator', 'reviewer', 'internal_auditor']
    when 'risk_write' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner']
    when 'risk_decide' then array['compliance_admin', 'signatory']
    when 'report' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin']
    when 'export' then array['compliance_admin', 'accreditation_coordinator']
    when 'audit_log' then array['compliance_admin', 'internal_auditor']
    when 'sources' then array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner', 'internal_auditor']
    else array[]::text[] end;
  return private.cmp_duty(p_tenant, p_user, v_roles, p_campus);
end $$;
create function private.cmp_need(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not coalesce(private.cmp_can(p_tenant, p_user, p_campus, p_cap), false) then raise exception 'not allowed' using errcode = '42501'; end if; end $$;
create function private.cmp_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if; return p; end $$;
create function private.cmp_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function private.cmp_txt(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := nullif(btrim(p), '');
begin
  if v is null then return null; end if;
  if v ~* '(password|passwd|pwd|passcode|\mpin\M|api ?key|secret|token|recovery ?key|login)\s*[:=]' or v ~ '[A-Za-z0-9]{4,6}(-[A-Za-z0-9]{4,6}){3,}' then
    raise exception 'this text looks like a password, code or key; secrets are never stored here' using errcode = '22023';
  end if;
  return v;
end $$;
create function private.cmp_no(p_tenant uuid, p_prefix text, p_table text, p_col text) returns text language plpgsql volatile security definer set search_path = '' as $$
declare n bigint;
begin
  perform pg_advisory_xact_lock(hashtext('cmp_no:' || p_tenant::text || p_prefix));
  execute format('select count(*) from public.%I where tenant_id = $1', p_table) into n using p_tenant;
  return p_prefix || '-' || to_char(now(), 'YYYY') || '-' || lpad((n + 1)::text, 5, '0');
end $$;
create function private.cmp_dept_ok(p_tenant uuid, p_dept text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_dept is not null and not exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant and lower(s.department) = lower(p_dept)) then
    raise exception 'that department is not one used by school staff' using errcode = '22023'; end if;
end $$;
-- An owner must be an active staff member (M13 staff_profiles) who can be reached by the campus scope.
create function private.cmp_owner_ok(p_tenant uuid, p_user uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  if not private.cmp_staff(p_tenant, p_user) or not exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant and s.user_id = p_user and s.status = 'active') then
    raise exception 'the owner must be an active staff member' using errcode = '22023'; end if;
  if p_campus is not null and not private.cmp_covers(p_tenant, p_user, p_campus) then raise exception 'the owner cannot work at that campus' using errcode = '22023'; end if;
end $$;
create function private.cmp_campus_ok(p_tenant uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin if p_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant and c.id = p_campus) then raise exception 'unknown campus' using errcode = 'P0404'; end if; end $$;
create function private.cmp_note(p_tenant uuid, p_user uuid, p_title text) returns void language plpgsql volatile security definer set search_path = '' as $$
begin if p_user is not null then perform private.notify(p_tenant, p_user, 'system', p_title, 'Open the compliance register.', null); end if; end $$;
create function private.cmp_event(p_tenant uuid, p_type text, p_ref uuid, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, jsonb_build_object('id', p_ref), left(p_key, 200))
$$;

-- ---- duties (only a principal or super admin grants; nothing is automatic) ------------------
create function public.cmp_duty_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null, p_expires_at timestamptz default null, p_department text default null, p_framework_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.cmp_duties;
begin
  if not private.cmp_is_admin(p_tenant_id, p_actor_id) or not private.cmp_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not private.cmp_staff(p_tenant_id, p_user_id) then raise exception 'only active school staff can hold a compliance duty' using errcode = '22023'; end if;
  perform private.cmp_campus_ok(p_tenant_id, p_campus_id);
  if p_user_id = p_actor_id and p_role in ('compliance_admin', 'accreditation_coordinator', 'signatory', 'trust_admin') then return private.cmp_denied(p_tenant_id, p_actor_id, p_campus_id, 'self_grant'); end if;
  if p_role = 'external_assessor' and (p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '120 days' or p_framework_id is null) then raise exception 'an external assessor needs one framework and an expiry within 120 days' using errcode = '22023'; end if;
  if p_role <> 'external_assessor' and (p_expires_at is not null or p_framework_id is not null) then raise exception 'only an external assessor duty expires or is limited to one framework' using errcode = '22023'; end if;
  if p_role = 'evidence_owner' then
    if p_department is null then raise exception 'an evidence owner duty is for one department' using errcode = '22023'; end if;
    perform private.cmp_dept_ok(p_tenant_id, p_department);
  elsif p_department is not null then raise exception 'only an evidence owner duty has a department' using errcode = '22023'; end if;
  if p_role = 'trust_admin' and p_campus_id is not null then raise exception 'a trust administrator duty is school-wide' using errcode = '22023'; end if;
  insert into public.cmp_duties (tenant_id, user_id, role, campus_id, department, framework_id, expires_at, granted_by) values (p_tenant_id, p_user_id, p_role, p_campus_id, p_department, p_framework_id, p_expires_at, p_actor_id) returning * into d;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'duty.granted', p_campus_id, 'cmp_duty', d.id, jsonb_build_object('role', p_role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.cmp_duty_end_v1(p_tenant_id uuid, p_actor_id uuid, p_duty_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.cmp_duties;
begin
  select * into d from public.cmp_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if not private.cmp_is_admin(p_tenant_id, p_actor_id) or not private.cmp_covers(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'ended' then raise exception 'the duty has already ended' using errcode = 'P0409'; end if;
  update public.cmp_duties set status = 'ended', ended_by = p_actor_id, ended_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'duty.ended', d.campus_id, 'cmp_duty', d.id, jsonb_build_object('role', d.role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.cmp_duty_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.cmp_is_admin(p_tenant_id, p_actor_id) or private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'internal_auditor'])) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) - 'tenant_id' order by d.created_at desc) from public.cmp_duties d where d.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.cmp_my_duties_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', d.role, 'campus_id', d.campus_id, 'department', d.department, 'framework_id', d.framework_id, 'expires_at', d.expires_at)), '[]'::jsonb) from public.cmp_duties d
  where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.status = 'active' and (d.expires_at is null or d.expires_at > now()) and private.cmp_staff(p_tenant_id, p_actor_id)
$$;

-- ===========================================================================
-- 3. Frameworks: configuration only. A framework version is data, not code.
-- ===========================================================================
create function private.cmp_fw(p_tenant uuid, p_id uuid) returns public.cmp_frameworks language plpgsql stable security definer set search_path = '' as $$
declare f public.cmp_frameworks;
begin select * into f from public.cmp_frameworks where tenant_id = p_tenant and id = p_id; if not found then raise exception 'framework not found' using errcode = 'P0404'; end if; return f; end $$;
create function private.cmp_ver(p_tenant uuid, p_id uuid) returns public.cmp_versions language plpgsql stable security definer set search_path = '' as $$
declare v public.cmp_versions;
begin select * into v from public.cmp_versions where tenant_id = p_tenant and id = p_id; if not found then raise exception 'framework version not found' using errcode = 'P0404'; end if; return v; end $$;
-- Reading the framework library: any compliance duty holder, or an external assessor for the one framework granted.
create function private.cmp_fw_view(p_tenant uuid, p_user uuid, p_framework uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin'])
    or exists (select 1 from public.cmp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = 'external_assessor' and d.framework_id = p_framework and d.expires_at > now() and private.cmp_staff(p_tenant, p_user))
$$;
create function public.cmp_framework_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_frameworks; v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_manage');
  insert into public.cmp_frameworks (tenant_id, code, name, body_name, kind, country, description, created_by)
  values (p_tenant_id, p->>'code', p->>'name', private.cmp_txt(p->>'body_name'), coalesce(p->>'kind', 'accreditation'), private.cmp_txt(p->>'country'), private.cmp_txt(p->>'description'), p_actor_id) returning * into f;
  insert into public.cmp_versions (tenant_id, framework_id, version, label, effective_from, effective_to, scoring_mode, pass_mark, created_by)
  values (p_tenant_id, f.id, 1, coalesce(p->>'label', 'Version 1'), nullif(p->>'effective_from', '')::date, nullif(p->>'effective_to', '')::date, coalesce(p->>'scoring_mode', 'none'), nullif(p->>'pass_mark', '')::numeric, p_actor_id) returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'framework.created', null, 'cmp_framework', f.id, jsonb_build_object('code', f.code));
  return jsonb_build_object('framework', to_jsonb(f) - 'tenant_id', 'version', to_jsonb(v) - 'tenant_id');
end $$;
create function public.cmp_frameworks_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(f) - 'tenant_id' || jsonb_build_object('published_version', (select v.version from public.cmp_versions v where v.tenant_id = f.tenant_id and v.framework_id = f.id and v.status = 'published'),
      'latest_version', (select max(v.version) from public.cmp_versions v where v.tenant_id = f.tenant_id and v.framework_id = f.id)) order by f.name)
    from public.cmp_frameworks f where f.tenant_id = p_tenant_id and private.cmp_fw_view(p_tenant_id, p_actor_id, f.id)), '[]'::jsonb);
end $$;
create function public.cmp_framework_get_v1(p_tenant_id uuid, p_actor_id uuid, p_framework_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.cmp_frameworks;
begin
  f := private.cmp_fw(p_tenant_id, p_framework_id);
  if not private.cmp_fw_view(p_tenant_id, p_actor_id, f.id) then raise exception 'framework not found' using errcode = 'P0404'; end if;
  return to_jsonb(f) - 'tenant_id' || jsonb_build_object('versions', coalesce((select jsonb_agg(to_jsonb(v) - 'tenant_id' order by v.version desc) from public.cmp_versions v where v.tenant_id = p_tenant_id and v.framework_id = f.id), '[]'::jsonb),
    'adoptions', coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' order by a.adopted_on desc) from public.cmp_adoptions a where a.tenant_id = p_tenant_id and a.framework_id = f.id and (a.campus_id is null or private.cmp_covers(p_tenant_id, p_actor_id, a.campus_id))), '[]'::jsonb));
end $$;
create function public.cmp_framework_update_v1(p_tenant_id uuid, p_actor_id uuid, p_framework_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_frameworks;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_manage');
  select * into f from public.cmp_frameworks where tenant_id = p_tenant_id and id = p_framework_id for update;
  if not found then raise exception 'framework not found' using errcode = 'P0404'; end if;
  if p->>'status' = 'archived' and exists (select 1 from public.cmp_adoptions a where a.tenant_id = p_tenant_id and a.framework_id = f.id and a.status in ('adopted', 'renewal_due')) then raise exception 'withdraw the adoption before archiving the framework' using errcode = 'P0409'; end if;
  update public.cmp_frameworks set name = coalesce(p->>'name', name), body_name = case when p ? 'body_name' then private.cmp_txt(p->>'body_name') else body_name end, country = case when p ? 'country' then private.cmp_txt(p->>'country') else country end,
    description = case when p ? 'description' then private.cmp_txt(p->>'description') else description end, status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = f.id returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'framework.updated', null, 'cmp_framework', f.id, '{}'::jsonb);
  return to_jsonb(f) - 'tenant_id';
end $$;

-- A new version is a draft. It starts as a copy of the published version, so history stays intact and the old version keeps serving existing assessments.
create function public.cmp_version_create_v1(p_tenant_id uuid, p_actor_id uuid, p_framework_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_frameworks; src public.cmp_versions; v public.cmp_versions; n integer; r record; v_map jsonb := '{}'::jsonb; v_new uuid;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_manage');
  select * into f from public.cmp_frameworks where tenant_id = p_tenant_id and id = p_framework_id for update;
  if not found then raise exception 'framework not found' using errcode = 'P0404'; end if;
  if f.status = 'archived' then raise exception 'the framework is archived' using errcode = 'P0409'; end if;
  if exists (select 1 from public.cmp_versions x where x.tenant_id = p_tenant_id and x.framework_id = f.id and x.status in ('draft', 'submitted')) then raise exception 'a draft version already exists' using errcode = 'P0409'; end if;
  select * into src from public.cmp_versions x where x.tenant_id = p_tenant_id and x.framework_id = f.id order by (x.status = 'published') desc, x.version desc limit 1;
  select coalesce(max(x.version), 0) + 1 into n from public.cmp_versions x where x.tenant_id = p_tenant_id and x.framework_id = f.id;
  insert into public.cmp_versions (tenant_id, framework_id, version, label, effective_from, effective_to, scoring_mode, pass_mark, change_note, copied_from, created_by)
  values (p_tenant_id, f.id, n, coalesce(p->>'label', 'Version ' || n), nullif(p->>'effective_from', '')::date, nullif(p->>'effective_to', '')::date, coalesce(p->>'scoring_mode', src.scoring_mode), coalesce(nullif(p->>'pass_mark', '')::numeric, src.pass_mark), private.cmp_txt(p->>'change_note'), src.id, p_actor_id) returning * into v;
  -- copy the structure level by level so parents exist before children
  for r in select s.* from public.cmp_standards s where s.tenant_id = p_tenant_id and s.version_id = src.id order by case s.level when 'domain' then 1 when 'standard' then 2 when 'criterion' then 3 else 4 end, s.sort_order loop
    insert into public.cmp_standards (tenant_id, version_id, parent_id, level, code, title, description, mandatory, weight, max_score, sort_order)
    values (p_tenant_id, v.id, case when r.parent_id is null then null else (v_map->>(r.parent_id::text))::uuid end, r.level, r.code, r.title, r.description, r.mandatory, r.weight, r.max_score, r.sort_order) returning id into v_new;
    v_map := v_map || jsonb_build_object(r.id::text, v_new);
    insert into public.cmp_std_reqs (tenant_id, standard_id, label, classification, mandatory, max_age_days) select p_tenant_id, v_new, q.label, q.classification, q.mandatory, q.max_age_days from public.cmp_std_reqs q where q.tenant_id = p_tenant_id and q.standard_id = r.id;
  end loop;
  insert into public.cmp_score_levels (tenant_id, version_id, value, label) select p_tenant_id, v.id, l.value, l.label from public.cmp_score_levels l where l.tenant_id = p_tenant_id and l.version_id = src.id;
  insert into public.cmp_version_scopes (tenant_id, version_id, campus_id, programme, institution_type) select p_tenant_id, v.id, s.campus_id, s.programme, s.institution_type from public.cmp_version_scopes s where s.tenant_id = p_tenant_id and s.version_id = src.id;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.created', null, 'cmp_version', v.id, jsonb_build_object('version', n, 'copied_from', src.id));
  return to_jsonb(v) - 'tenant_id';
end $$;
create function private.cmp_draft(p_tenant uuid, p_actor uuid, p_version uuid) returns public.cmp_versions language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant, p_actor, null, 'framework_manage');
  select * into v from public.cmp_versions where tenant_id = p_tenant and id = p_version for update;
  if not found then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  if v.status <> 'draft' then raise exception 'only a draft version can be edited; start a new version' using errcode = 'P0409'; end if;
  return v;
end $$;
create function public.cmp_version_update_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  v := private.cmp_draft(p_tenant_id, p_actor_id, p_version_id);
  update public.cmp_versions set label = case when p ? 'label' then p->>'label' else label end, effective_from = case when p ? 'effective_from' then nullif(p->>'effective_from', '')::date else effective_from end,
    effective_to = case when p ? 'effective_to' then nullif(p->>'effective_to', '')::date else effective_to end, scoring_mode = coalesce(p->>'scoring_mode', scoring_mode),
    pass_mark = case when p ? 'pass_mark' then nullif(p->>'pass_mark', '')::numeric else pass_mark end, change_note = case when p ? 'change_note' then private.cmp_txt(p->>'change_note') else change_note end
  where tenant_id = p_tenant_id and id = v.id returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.updated', null, 'cmp_version', v.id, '{}'::jsonb);
  return to_jsonb(v) - 'tenant_id';
end $$;
create function public.cmp_standard_add_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions; s public.cmp_standards; par public.cmp_standards; v_level text;
begin
  v := private.cmp_draft(p_tenant_id, p_actor_id, p_version_id);
  v_level := p->>'level';
  if nullif(p->>'parent_id', '') is not null then
    select * into par from public.cmp_standards where tenant_id = p_tenant_id and version_id = v.id and id = (p->>'parent_id')::uuid;
    if not found then raise exception 'parent not found in this version' using errcode = 'P0404'; end if;
    if (par.level = 'domain' and v_level <> 'standard') or (par.level = 'standard' and v_level <> 'criterion') or (par.level = 'criterion' and v_level <> 'subcriterion') or par.level = 'subcriterion' then raise exception 'that level does not fit under this parent' using errcode = '22023'; end if;
  elsif v_level <> 'domain' then raise exception 'only a domain has no parent' using errcode = '22023'; end if;
  insert into public.cmp_standards (tenant_id, version_id, parent_id, level, code, title, description, mandatory, weight, max_score, sort_order)
  values (p_tenant_id, v.id, nullif(p->>'parent_id', '')::uuid, v_level, p->>'code', p->>'title', private.cmp_txt(p->>'description'), coalesce((p->>'mandatory')::boolean, false), coalesce((p->>'weight')::numeric, 1), nullif(p->>'max_score', '')::numeric, coalesce((p->>'sort_order')::integer, 0)) returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'standard.added', null, 'cmp_standard', s.id, jsonb_build_object('level', s.level, 'code', s.code));
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.cmp_standard_update_v1(p_tenant_id uuid, p_actor_id uuid, p_standard_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_standards;
begin
  select * into s from public.cmp_standards where tenant_id = p_tenant_id and id = p_standard_id;
  if not found then raise exception 'standard not found' using errcode = 'P0404'; end if;
  perform private.cmp_draft(p_tenant_id, p_actor_id, s.version_id);
  update public.cmp_standards set title = coalesce(p->>'title', title), description = case when p ? 'description' then private.cmp_txt(p->>'description') else description end, mandatory = coalesce((p->>'mandatory')::boolean, mandatory),
    weight = coalesce((p->>'weight')::numeric, weight), max_score = case when p ? 'max_score' then nullif(p->>'max_score', '')::numeric else max_score end, sort_order = coalesce((p->>'sort_order')::integer, sort_order) where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'standard.updated', null, 'cmp_standard', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.cmp_standard_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_standard_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_standards;
begin
  select * into s from public.cmp_standards where tenant_id = p_tenant_id and id = p_standard_id;
  if not found then raise exception 'standard not found' using errcode = 'P0404'; end if;
  perform private.cmp_draft(p_tenant_id, p_actor_id, s.version_id);
  if exists (select 1 from public.cmp_standards c where c.tenant_id = p_tenant_id and c.parent_id = s.id) then raise exception 'remove the items under it first' using errcode = 'P0409'; end if;
  delete from public.cmp_std_reqs where tenant_id = p_tenant_id and standard_id = s.id;
  delete from public.cmp_standards where tenant_id = p_tenant_id and id = s.id;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'standard.removed', null, 'cmp_standard', s.id, jsonb_build_object('code', s.code));
  return jsonb_build_object('removed', true);
end $$;
create function public.cmp_std_req_add_v1(p_tenant_id uuid, p_actor_id uuid, p_standard_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_standards; q public.cmp_std_reqs;
begin
  select * into s from public.cmp_standards where tenant_id = p_tenant_id and id = p_standard_id;
  if not found then raise exception 'standard not found' using errcode = 'P0404'; end if;
  perform private.cmp_draft(p_tenant_id, p_actor_id, s.version_id);
  insert into public.cmp_std_reqs (tenant_id, standard_id, label, classification, mandatory, max_age_days) values (p_tenant_id, s.id, p->>'label', coalesce(p->>'classification', 'record'), coalesce((p->>'mandatory')::boolean, true), nullif(p->>'max_age_days', '')::integer) returning * into q;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'requirement.added', null, 'cmp_std_req', q.id, '{}'::jsonb);
  return to_jsonb(q) - 'tenant_id';
end $$;
create function public.cmp_std_req_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_req_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare q public.cmp_std_reqs; s public.cmp_standards;
begin
  select * into q from public.cmp_std_reqs where tenant_id = p_tenant_id and id = p_req_id;
  if not found then raise exception 'requirement not found' using errcode = 'P0404'; end if;
  select * into s from public.cmp_standards where tenant_id = p_tenant_id and id = q.standard_id;
  perform private.cmp_draft(p_tenant_id, p_actor_id, s.version_id);
  if exists (select 1 from public.cmp_evidence_links l where l.tenant_id = p_tenant_id and l.std_req_id = q.id) then raise exception 'evidence is already linked to this requirement' using errcode = 'P0409'; end if;
  delete from public.cmp_std_reqs where tenant_id = p_tenant_id and id = q.id;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'requirement.removed', null, 'cmp_std_req', q.id, '{}'::jsonb);
  return jsonb_build_object('removed', true);
end $$;
create function public.cmp_score_level_set_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_levels jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions; e jsonb;
begin
  v := private.cmp_draft(p_tenant_id, p_actor_id, p_version_id);
  if jsonb_typeof(p_levels) <> 'array' or jsonb_array_length(p_levels) > 12 then raise exception 'levels must be a list of at most 12' using errcode = '22023'; end if;
  delete from public.cmp_score_levels where tenant_id = p_tenant_id and version_id = v.id;
  for e in select * from jsonb_array_elements(p_levels) loop
    insert into public.cmp_score_levels (tenant_id, version_id, value, label) values (p_tenant_id, v.id, (e->>'value')::numeric, e->>'label');
  end loop;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'score_levels.set', null, 'cmp_version', v.id, jsonb_build_object('count', jsonb_array_length(p_levels)));
  return jsonb_build_object('levels', (select coalesce(jsonb_agg(jsonb_build_object('value', l.value, 'label', l.label) order by l.value), '[]'::jsonb) from public.cmp_score_levels l where l.tenant_id = p_tenant_id and l.version_id = v.id));
end $$;
create function public.cmp_scope_set_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_scopes jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions; e jsonb;
begin
  v := private.cmp_draft(p_tenant_id, p_actor_id, p_version_id);
  if jsonb_typeof(p_scopes) <> 'array' or jsonb_array_length(p_scopes) > 40 then raise exception 'scopes must be a list of at most 40' using errcode = '22023'; end if;
  delete from public.cmp_version_scopes where tenant_id = p_tenant_id and version_id = v.id;
  for e in select * from jsonb_array_elements(p_scopes) loop
    perform private.cmp_campus_ok(p_tenant_id, nullif(e->>'campus_id', '')::uuid);
    insert into public.cmp_version_scopes (tenant_id, version_id, campus_id, programme, institution_type) values (p_tenant_id, v.id, nullif(e->>'campus_id', '')::uuid, private.cmp_txt(e->>'programme'), private.cmp_txt(e->>'institution_type'));
  end loop;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'scope.set', null, 'cmp_version', v.id, jsonb_build_object('count', jsonb_array_length(p_scopes)));
  return jsonb_build_object('scopes', (select coalesce(jsonb_agg(to_jsonb(s) - 'tenant_id'), '[]'::jsonb) from public.cmp_version_scopes s where s.tenant_id = p_tenant_id and s.version_id = v.id));
end $$;
-- A version can be published only if it is complete, and only by someone other than the person who wrote and the person who submitted it.
create function public.cmp_version_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions; n integer;
begin
  v := private.cmp_draft(p_tenant_id, p_actor_id, p_version_id);
  select count(*) into n from public.cmp_standards s where s.tenant_id = p_tenant_id and s.version_id = v.id and s.level = 'domain';
  if n = 0 then raise exception 'a framework version needs at least one domain' using errcode = 'P0409'; end if;
  if exists (select 1 from public.cmp_standards d where d.tenant_id = p_tenant_id and d.version_id = v.id and d.level = 'domain' and not exists (select 1 from public.cmp_standards c where c.tenant_id = p_tenant_id and c.parent_id = d.id)) then raise exception 'every domain needs at least one standard under it' using errcode = 'P0409'; end if;
  if v.scoring_mode in ('points', 'weighted') and exists (select 1 from public.cmp_standards s where s.tenant_id = p_tenant_id and s.version_id = v.id and s.level in ('standard', 'criterion', 'subcriterion') and not exists (select 1 from public.cmp_standards c where c.tenant_id = p_tenant_id and c.parent_id = s.id) and s.max_score is null) then raise exception 'every scored item needs a maximum score' using errcode = 'P0409'; end if;
  if v.scoring_mode = 'maturity' and (select count(*) from public.cmp_score_levels l where l.tenant_id = p_tenant_id and l.version_id = v.id) < 2 then raise exception 'maturity scoring needs at least two levels' using errcode = 'P0409'; end if;
  update public.cmp_versions set status = 'submitted', submitted_by = p_actor_id where tenant_id = p_tenant_id and id = v.id returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.submitted', null, 'cmp_version', v.id, '{}'::jsonb);
  return to_jsonb(v) - 'tenant_id';
end $$;
create function public.cmp_version_publish_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_approve');
  perform pg_advisory_xact_lock(hashtext('cmp_pub:' || p_tenant_id::text));
  select * into v from public.cmp_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  if v.status <> 'submitted' then raise exception 'only a submitted version can be published' using errcode = 'P0409'; end if;
  if p_actor_id = v.submitted_by or p_actor_id = v.created_by then return private.cmp_denied(p_tenant_id, p_actor_id, null, 'self_approval', 'cmp_version', v.id); end if;
  update public.cmp_versions set status = 'superseded' where tenant_id = p_tenant_id and framework_id = v.framework_id and status = 'published';
  update public.cmp_versions set status = 'published', approved_by = p_actor_id, published_at = now() where tenant_id = p_tenant_id and id = v.id returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.published', null, 'cmp_version', v.id, jsonb_build_object('version', v.version));
  perform private.cmp_event(p_tenant_id, 'compliance.framework.published', v.id, 'cmp-ver-pub-' || v.id::text);
  return to_jsonb(v) - 'tenant_id';
end $$;
create function public.cmp_version_return_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_approve');
  select * into v from public.cmp_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  if v.status <> 'submitted' then raise exception 'only a submitted version can be returned' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_versions set status = 'draft', submitted_by = null where tenant_id = p_tenant_id and id = v.id returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.returned', null, 'cmp_version', v.id, jsonb_build_object('reason', left(p_reason, 200)));
  return to_jsonb(v) - 'tenant_id';
end $$;
create function public.cmp_version_retire_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'framework_approve');
  select * into v from public.cmp_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  if v.status not in ('published', 'superseded') then raise exception 'only a published or superseded version can be retired' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if exists (select 1 from public.cmp_assessments a where a.tenant_id = p_tenant_id and a.version_id = v.id and a.status in ('draft', 'open')) then raise exception 'assessments are still running on this version' using errcode = 'P0409'; end if;
  update public.cmp_versions set status = 'retired' where tenant_id = p_tenant_id and id = v.id returning * into v;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'version.retired', null, 'cmp_version', v.id, jsonb_build_object('reason', left(p_reason, 200)));
  return to_jsonb(v) - 'tenant_id';
end $$;
create function public.cmp_version_get_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.cmp_versions;
begin
  v := private.cmp_ver(p_tenant_id, p_version_id);
  if not private.cmp_fw_view(p_tenant_id, p_actor_id, v.framework_id) then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  return to_jsonb(v) - 'tenant_id' || jsonb_build_object(
    'standards', coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' || jsonb_build_object('requirements', coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' - 'standard_id') from public.cmp_std_reqs q where q.tenant_id = s.tenant_id and q.standard_id = s.id), '[]'::jsonb)) order by s.sort_order, s.code) from public.cmp_standards s where s.tenant_id = p_tenant_id and s.version_id = v.id), '[]'::jsonb),
    'score_levels', coalesce((select jsonb_agg(jsonb_build_object('value', l.value, 'label', l.label) order by l.value) from public.cmp_score_levels l where l.tenant_id = p_tenant_id and l.version_id = v.id), '[]'::jsonb),
    'scopes', coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' - 'version_id') from public.cmp_version_scopes c where c.tenant_id = p_tenant_id and c.version_id = v.id), '[]'::jsonb));
end $$;
-- Does this version apply to a campus, programme and institution type? No scope rows means it applies everywhere.
create function public.cmp_applicability_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_campus_id uuid default null, p_programme text default null, p_institution_type text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.cmp_versions; n integer; m integer;
begin
  v := private.cmp_ver(p_tenant_id, p_version_id);
  if not private.cmp_fw_view(p_tenant_id, p_actor_id, v.framework_id) then raise exception 'framework version not found' using errcode = 'P0404'; end if;
  select count(*) into n from public.cmp_version_scopes s where s.tenant_id = p_tenant_id and s.version_id = v.id;
  select count(*) into m from public.cmp_version_scopes s where s.tenant_id = p_tenant_id and s.version_id = v.id
    and (s.campus_id is null or s.campus_id = p_campus_id) and (s.programme is null or lower(s.programme) = lower(p_programme)) and (s.institution_type is null or lower(s.institution_type) = lower(p_institution_type));
  return jsonb_build_object('applicable', n = 0 or m > 0, 'rules', n, 'matched', m);
end $$;

-- ===========================================================================
-- 4. Adoption and renewal. A recorded external outcome is a person's statement with a reference, never a system finding.
-- ===========================================================================
create function public.cmp_adopt_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.cmp_versions; a public.cmp_adoptions; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, v_campus, 'adopt');
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  v := private.cmp_ver(p_tenant_id, p_version_id);
  perform pg_advisory_xact_lock(hashtext('cmp_adopt:' || p_tenant_id::text || v.framework_id::text));
  if v.status <> 'published' then raise exception 'only a published version can be adopted' using errcode = 'P0409'; end if;
  if (select f.status from public.cmp_frameworks f where f.tenant_id = p_tenant_id and f.id = v.framework_id) = 'archived' then raise exception 'the framework is archived' using errcode = 'P0409'; end if;
  insert into public.cmp_adoptions (tenant_id, framework_id, version_id, campus_id, adopted_on, valid_until, reminder_days, adopted_by)
  values (p_tenant_id, v.framework_id, v.id, v_campus, coalesce(nullif(p->>'adopted_on', '')::date, private.cmp_today()), nullif(p->>'valid_until', '')::date, coalesce((p->>'reminder_days')::integer, 60), p_actor_id) returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'adoption.created', v_campus, 'cmp_adoption', a.id, jsonb_build_object('version', v.version));
  return to_jsonb(a) - 'tenant_id';
exception when unique_violation then raise exception 'this framework is already adopted for that campus' using errcode = '23505';
end $$;
create function public.cmp_adoptions_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' || jsonb_build_object('basis', 'internal_record', 'framework_code', f.code) order by a.adopted_on desc) from public.cmp_adoptions a join public.cmp_frameworks f on f.tenant_id = a.tenant_id and f.id = a.framework_id
    where a.tenant_id = p_tenant_id and (a.campus_id is null or private.cmp_covers(p_tenant_id, p_actor_id, a.campus_id))), '[]'::jsonb);
end $$;
create function public.cmp_adoption_renew_v1(p_tenant_id uuid, p_actor_id uuid, p_adoption_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_adoptions; n public.cmp_adoptions; v public.cmp_versions; v_ver uuid;
begin
  select * into a from public.cmp_adoptions where tenant_id = p_tenant_id and id = p_adoption_id for update;
  if not found then raise exception 'adoption not found' using errcode = 'P0404'; end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'adopt');
  if a.status not in ('adopted', 'renewal_due', 'lapsed') then raise exception 'this adoption was withdrawn' using errcode = 'P0409'; end if;
  v_ver := coalesce(nullif(p->>'version_id', '')::uuid, (select x.id from public.cmp_versions x where x.tenant_id = p_tenant_id and x.framework_id = a.framework_id and x.status = 'published'));
  if v_ver is null then raise exception 'there is no published version to renew onto' using errcode = 'P0409'; end if;
  v := private.cmp_ver(p_tenant_id, v_ver);
  if v.framework_id <> a.framework_id or v.status <> 'published' then raise exception 'renew onto a published version of the same framework' using errcode = 'P0409'; end if;
  if nullif(p->>'valid_until', '')::date is null or nullif(p->>'valid_until', '')::date <= coalesce(a.valid_until, private.cmp_today()) then raise exception 'the new valid-until date must be later' using errcode = '22023'; end if;
  update public.cmp_adoptions set status = 'withdrawn' where tenant_id = p_tenant_id and id = a.id;
  insert into public.cmp_adoptions (tenant_id, framework_id, version_id, campus_id, adopted_on, valid_until, renewal_of, reminder_days, adopted_by)
  values (p_tenant_id, a.framework_id, v.id, a.campus_id, private.cmp_today(), (p->>'valid_until')::date, a.id, a.reminder_days, p_actor_id) returning * into n;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'adoption.renewed', a.campus_id, 'cmp_adoption', n.id, jsonb_build_object('renewal_of', a.id));
  return to_jsonb(n) - 'tenant_id';
end $$;
create function public.cmp_adoption_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_adoption_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_adoptions;
begin
  select * into a from public.cmp_adoptions where tenant_id = p_tenant_id and id = p_adoption_id for update;
  if not found then raise exception 'adoption not found' using errcode = 'P0404'; end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'adopt');
  if a.status = 'withdrawn' then raise exception 'already withdrawn' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_adoptions set status = 'withdrawn' where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'adoption.withdrawn', a.campus_id, 'cmp_adoption', a.id, jsonb_build_object('reason', left(p_reason, 200)));
  return to_jsonb(a) - 'tenant_id';
end $$;
-- The school writes down what an outside body told it. The system never contacts the body and never infers an outcome.
create function public.cmp_external_record_v1(p_tenant_id uuid, p_actor_id uuid, p_adoption_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_adoptions; v_out text := p->>'outcome';
begin
  select * into a from public.cmp_adoptions where tenant_id = p_tenant_id and id = p_adoption_id for update;
  if not found then raise exception 'adoption not found' using errcode = 'P0404'; end if;
  if not (private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'signatory'], a.campus_id)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_out not in ('not_applied', 'applied', 'outcome_recorded') then raise exception 'unknown outcome' using errcode = '22023'; end if;
  if v_out = 'outcome_recorded' and char_length(btrim(coalesce(p->>'reference', ''))) < 3 then raise exception 'a reference from the outside body is required' using errcode = '22023'; end if;
  update public.cmp_adoptions set external_outcome = v_out, external_ref = private.cmp_txt(p->>'reference'), external_note = private.cmp_txt(p->>'note'), external_recorded_by = p_actor_id, external_recorded_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'adoption.external_recorded', a.campus_id, 'cmp_adoption', a.id, jsonb_build_object('outcome', v_out, 'verified_by_system', false));
  return to_jsonb(a) - 'tenant_id' || jsonb_build_object('verified_by_system', false, 'note_to_reader', 'This is a statement recorded by a school user. DronaIQ has not contacted or confirmed it with the outside body.');
end $$;

-- ===========================================================================
-- 5. Obligations register
-- ===========================================================================
create function private.cmp_obl_vis(p_tenant uuid, p_user uuid, o public.cmp_obligations) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(case o.level
    when 'campus' then private.cmp_can(p_tenant, p_user, o.campus_id, 'view')
    when 'school' then private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'evidence_owner', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin'])
    else private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'internal_auditor', 'signatory', 'trust_admin']) end, false)
$$;
create function private.cmp_obl_eff(o public.cmp_obligations) returns text language sql stable set search_path = '' as $$
  select case when o.status = 'not_applicable' then 'not_applicable' when o.expires_on is not null and o.expires_on < (now() at time zone 'Asia/Kolkata')::date then 'expired'
    when o.next_due_on is not null and o.next_due_on < (now() at time zone 'Asia/Kolkata')::date then 'overdue' else o.status end
$$;
-- A requirement is met only by evidence a person approved, that has not lapsed, and is recent enough for that requirement.
create function private.cmp_obl_gaps(p_tenant uuid, p_obl uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('requirement_id', q.id, 'label', q.label)), '[]'::jsonb) from public.cmp_obligation_reqs q where q.tenant_id = p_tenant and q.obligation_id = p_obl and q.mandatory and not exists (
    select 1 from public.cmp_evidence_links l join public.cmp_evidence e on e.tenant_id = l.tenant_id and e.id = l.evidence_id
    where l.tenant_id = p_tenant and l.obl_req_id = q.id and e.status = 'approved' and (e.valid_to is null or e.valid_to >= (now() at time zone 'Asia/Kolkata')::date)
      and (q.max_age_days is null or coalesce(e.valid_from, e.created_at::date) >= (now() at time zone 'Asia/Kolkata')::date - q.max_age_days))
$$;
create function private.cmp_oj(o public.cmp_obligations) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('effective_status', private.cmp_obl_eff(o), 'basis', 'internal_self_assessed', 'regulator_certified', false,
    'requirements', coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' - 'obligation_id' order by q.label) from public.cmp_obligation_reqs q where q.tenant_id = o.tenant_id and q.obligation_id = o.id), '[]'::jsonb))
$$;
create function private.cmp_obl_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_obligations language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations;
begin
  if p_lock then select * into o from public.cmp_obligations where tenant_id = p_tenant and id = p_id for update; else select * into o from public.cmp_obligations where tenant_id = p_tenant and id = p_id; end if;
  if not found or not private.cmp_obl_vis(p_tenant, p_user, o) then raise exception 'obligation not found' using errcode = 'P0404'; end if;
  return o;
end $$;
create function public.cmp_obligation_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations; v_level text := coalesce(p->>'level', 'school'); v_campus uuid := nullif(p->>'campus_id', '')::uuid; r jsonb;
begin
  perform private.cmp_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('cmp_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into o from public.cmp_obligations where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if not private.cmp_obl_vis(p_tenant_id, p_actor_id, o) then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return private.cmp_oj(o);
  end if;
  if v_level = 'trust' then
    if not private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'trust_admin'], null) then raise exception 'not allowed' using errcode = '42501'; end if;
  else perform private.cmp_need(p_tenant_id, p_actor_id, v_campus, 'obl_write'); end if;
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  perform private.cmp_dept_ok(p_tenant_id, p->>'department');
  perform private.cmp_owner_ok(p_tenant_id, nullif(p->>'owner_user_id', '')::uuid, v_campus);
  insert into public.cmp_obligations (tenant_id, code, title, category, description, authority, level, campus_id, effective_from, expires_on, frequency, next_due_on, renewal_due_on, department, owner_user_id, review_required, remind_days, idempotency_key, created_by)
  values (p_tenant_id, p->>'code', p->>'title', p->>'category', private.cmp_txt(p->>'description'), private.cmp_txt(p->>'authority'), v_level, v_campus, nullif(p->>'effective_from', '')::date, nullif(p->>'expires_on', '')::date, coalesce(p->>'frequency', 'annual'),
    nullif(p->>'next_due_on', '')::date, nullif(p->>'renewal_due_on', '')::date, p->>'department', nullif(p->>'owner_user_id', '')::uuid, coalesce((p->>'review_required')::boolean, true), coalesce((p->>'remind_days')::integer, 30), p_idempotency_key, p_actor_id) returning * into o;
  for r in select * from jsonb_array_elements(coalesce(p->'requirements', '[]'::jsonb)) loop
    insert into public.cmp_obligation_reqs (tenant_id, obligation_id, label, classification, mandatory, max_age_days) values (p_tenant_id, o.id, r->>'label', coalesce(r->>'classification', 'record'), coalesce((r->>'mandatory')::boolean, true), nullif(r->>'max_age_days', '')::integer);
  end loop;
  insert into public.cmp_obligation_history (tenant_id, obligation_id, from_status, to_status, reason, actor_user_id) values (p_tenant_id, o.id, null, 'applicable', 'registered', p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'obligation.created', v_campus, 'cmp_obligation', o.id, jsonb_build_object('code', o.code, 'level', o.level));
  return private.cmp_oj(o);
exception when unique_violation then raise exception 'an obligation with that code already exists' using errcode = '23505';
end $$;
create function public.cmp_obligations_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_st text := nullif(p->>'status', ''); v_lv text := nullif(p->>'level', ''); v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_limit integer := least(coalesce((p->>'limit')::integer, 100), 300);
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.d nulls last, x.c) from (select private.cmp_oj(o) j, o.next_due_on d, o.code c from public.cmp_obligations o
    where o.tenant_id = p_tenant_id and (v_lv is null or o.level = v_lv) and (v_campus is null or o.campus_id = v_campus) and (v_st is null or private.cmp_obl_eff(o) = v_st)
      and (nullif(p->>'category', '') is null or o.category = p->>'category') and (nullif(p->>'department', '') is null or lower(o.department) = lower(p->>'department'))
      and (nullif(p->>'due_before', '') is null or o.next_due_on <= (p->>'due_before')::date) and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) limit v_limit) x), '[]'::jsonb);
end $$;
create function public.cmp_obligation_get_v1(p_tenant_id uuid, p_actor_id uuid, p_obligation_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.cmp_obligations;
begin
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_obligation_id);
  return private.cmp_oj(o) || jsonb_build_object('evidence_gaps', private.cmp_obl_gaps(p_tenant_id, o.id),
    'history', coalesce((select jsonb_agg(to_jsonb(h) - 'tenant_id' order by h.created_at) from public.cmp_obligation_history h where h.tenant_id = p_tenant_id and h.obligation_id = o.id), '[]'::jsonb),
    'submissions', coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.due_on) from public.cmp_submissions s where s.tenant_id = p_tenant_id and s.obligation_id = o.id), '[]'::jsonb),
    'signoffs', coalesce((select jsonb_agg(to_jsonb(g) - 'tenant_id' order by g.created_at) from public.cmp_signoffs g where g.tenant_id = p_tenant_id and g.ref_type = 'obligation' and g.ref_id = o.id), '[]'::jsonb));
end $$;
create function public.cmp_obligation_update_v1(p_tenant_id uuid, p_actor_id uuid, p_obligation_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations; v_owner uuid;
begin
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_obligation_id, true);
  if o.level = 'trust' then
    if not private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'trust_admin'], null) then raise exception 'not allowed' using errcode = '42501'; end if;
  else perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write'); end if;
  if p_expected_version is not null and p_expected_version <> o.version then raise exception 'this obligation changed; reload it' using errcode = 'P0409'; end if;
  if p ? 'department' then perform private.cmp_dept_ok(p_tenant_id, p->>'department'); end if;
  v_owner := case when p ? 'owner_user_id' then nullif(p->>'owner_user_id', '')::uuid else o.owner_user_id end;
  if p ? 'owner_user_id' then perform private.cmp_owner_ok(p_tenant_id, v_owner, o.campus_id); end if;
  update public.cmp_obligations set title = coalesce(p->>'title', title), category = coalesce(p->>'category', category), description = case when p ? 'description' then private.cmp_txt(p->>'description') else description end,
    authority = case when p ? 'authority' then private.cmp_txt(p->>'authority') else authority end, effective_from = case when p ? 'effective_from' then nullif(p->>'effective_from', '')::date else effective_from end,
    expires_on = case when p ? 'expires_on' then nullif(p->>'expires_on', '')::date else expires_on end, frequency = coalesce(p->>'frequency', frequency), next_due_on = case when p ? 'next_due_on' then nullif(p->>'next_due_on', '')::date else next_due_on end,
    renewal_due_on = case when p ? 'renewal_due_on' then nullif(p->>'renewal_due_on', '')::date else renewal_due_on end, department = case when p ? 'department' then p->>'department' else department end, owner_user_id = v_owner,
    review_required = coalesce((p->>'review_required')::boolean, review_required), remind_days = coalesce((p->>'remind_days')::integer, remind_days), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = o.id returning * into o;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'obligation.updated', o.campus_id, 'cmp_obligation', o.id, jsonb_build_object('version', o.version));
  return private.cmp_oj(o);
end $$;
create function public.cmp_obl_req_add_v1(p_tenant_id uuid, p_actor_id uuid, p_obligation_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations; q public.cmp_obligation_reqs;
begin
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_obligation_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write');
  insert into public.cmp_obligation_reqs (tenant_id, obligation_id, label, classification, mandatory, max_age_days) values (p_tenant_id, o.id, p->>'label', coalesce(p->>'classification', 'record'), coalesce((p->>'mandatory')::boolean, true), nullif(p->>'max_age_days', '')::integer) returning * into q;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'obligation.requirement_added', o.campus_id, 'cmp_obligation', o.id, '{}'::jsonb);
  return to_jsonb(q) - 'tenant_id';
end $$;
-- Status changes are recorded with who and why. "compliant" is the school's own internal conclusion: it needs approved, current evidence and a reviewer who did not prepare it.
create function public.cmp_obligation_status_v1(p_tenant_id uuid, p_actor_id uuid, p_obligation_id uuid, p_to text, p_note text default null, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations; v_gaps jsonb; v_from text;
begin
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_obligation_id, true);
  if p_to not in ('applicable', 'not_applicable', 'pending_evidence', 'under_review', 'compliant', 'partially_compliant', 'non_compliant') then raise exception 'unknown status' using errcode = '22023'; end if;
  if p_expected_version is not null and p_expected_version <> o.version then raise exception 'this obligation changed; reload it' using errcode = 'P0409'; end if;
  v_from := o.status;
  if p_to in ('compliant', 'partially_compliant', 'non_compliant') then
    perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_review');
    if o.review_required then
      if v_from <> 'under_review' then raise exception 'send the obligation for review first' using errcode = 'P0409'; end if;
      if p_actor_id in (o.review_requested_by, o.owner_user_id, o.created_by) then return private.cmp_denied(p_tenant_id, p_actor_id, o.campus_id, 'self_review', 'cmp_obligation', o.id); end if;
    end if;
    if p_to = 'compliant' then
      v_gaps := private.cmp_obl_gaps(p_tenant_id, o.id);
      if jsonb_array_length(v_gaps) > 0 then raise exception 'evidence gaps remain: % mandatory requirement(s) have no approved, current evidence', jsonb_array_length(v_gaps) using errcode = 'P0409'; end if;
    end if;
    if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  elsif p_to = 'not_applicable' then
    perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write');
    if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  else perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write'); end if;
  if v_from = p_to then raise exception 'the obligation is already %', p_to using errcode = 'P0409'; end if;
  update public.cmp_obligations set status = p_to, status_by = p_actor_id, status_at = now(), status_note = private.cmp_txt(p_note), review_requested_by = case when p_to = 'under_review' then p_actor_id else review_requested_by end, version = version + 1, updated_at = now()
  where tenant_id = p_tenant_id and id = o.id returning * into o;
  insert into public.cmp_obligation_history (tenant_id, obligation_id, from_status, to_status, reason, actor_user_id) values (p_tenant_id, o.id, v_from, p_to, left(private.cmp_txt(p_note), 400), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'obligation.status', o.campus_id, 'cmp_obligation', o.id, jsonb_build_object('from', v_from, 'to', p_to));
  if p_to = 'under_review' then perform private.cmp_event(p_tenant_id, 'compliance.obligation.review_requested', o.id, 'cmp-obl-rev-' || o.id::text || '-' || o.version::text); end if;
  return private.cmp_oj(o);
end $$;
create function public.cmp_submission_add_v1(p_tenant_id uuid, p_actor_id uuid, p_obligation_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.cmp_obligations; s public.cmp_submissions;
begin
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_obligation_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write');
  insert into public.cmp_submissions (tenant_id, obligation_id, milestone, due_on, note, recorded_by) values (p_tenant_id, o.id, p->>'milestone', (p->>'due_on')::date, private.cmp_txt(p->>'note'), p_actor_id) returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'submission.planned', o.campus_id, 'cmp_submission', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id' || jsonb_build_object('submitted_by_system', false);
end $$;
-- Status of an outside submission is a person's record. The platform has no regulator integration and never submits anything.
create function public.cmp_submission_update_v1(p_tenant_id uuid, p_actor_id uuid, p_submission_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_submissions; o public.cmp_obligations; v_to text := p->>'status'; v_ord jsonb := '{"preparing":1,"ready_to_submit":2,"submitted_externally":3,"acknowledged_externally":4}'::jsonb;
begin
  select * into s from public.cmp_submissions where tenant_id = p_tenant_id and id = p_submission_id for update;
  if not found then raise exception 'submission not found' using errcode = 'P0404'; end if;
  o := private.cmp_obl_get(p_tenant_id, p_actor_id, s.obligation_id, false);
  perform private.cmp_need(p_tenant_id, p_actor_id, o.campus_id, 'obl_write');
  if v_to is not null then
    if not (v_ord ? v_to) then raise exception 'unknown submission status' using errcode = '22023'; end if;
    if (v_ord->>v_to)::int < (v_ord->>s.status)::int then raise exception 'a submission status cannot go backwards' using errcode = 'P0409'; end if;
    if v_to in ('submitted_externally', 'acknowledged_externally') and (char_length(btrim(coalesce(p->>'external_ref', s.external_ref, ''))) < 3 or coalesce(nullif(p->>'external_on', '')::date, s.external_on) is null) then raise exception 'record the outside reference and date' using errcode = '22023'; end if;
  end if;
  update public.cmp_submissions set status = coalesce(v_to, status), external_ref = coalesce(private.cmp_txt(p->>'external_ref'), external_ref), external_on = coalesce(nullif(p->>'external_on', '')::date, external_on), note = case when p ? 'note' then private.cmp_txt(p->>'note') else note end,
    due_on = coalesce(nullif(p->>'due_on', '')::date, due_on), recorded_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'submission.updated', o.campus_id, 'cmp_submission', s.id, jsonb_build_object('status', s.status));
  return to_jsonb(s) - 'tenant_id' || jsonb_build_object('submitted_by_system', false);
end $$;

-- ===========================================================================
-- 6. Evidence register. M25 keeps the file; this keeps the reference, the decision and the history.
--    An upload is never "verified" by itself: only a named reviewer's recorded decision approves evidence.
-- ===========================================================================
create function private.cmp_ev_write(p_tenant uuid, p_user uuid, p_campus uuid, p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select private.cmp_duty(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator'], p_campus)
    or (private.cmp_duty(p_tenant, p_user, array['evidence_owner'], p_campus) and p_dept is not null and exists (
      select 1 from public.cmp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = 'evidence_owner' and lower(d.department) = lower(p_dept) and (d.campus_id is null or d.campus_id = p_campus)))
$$;
create function private.cmp_ev_vis(p_tenant uuid, p_user uuid, e public.cmp_evidence) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant, p_user) then return false; end if;
  if e.owner_user_id = p_user or e.created_by = p_user then return private.cmp_covers(p_tenant, p_user, e.campus_id) or e.campus_id is null; end if;
  if e.confidential then return private.cmp_duty(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'reviewer', 'internal_auditor'], e.campus_id); end if;
  if private.cmp_can(p_tenant, p_user, e.campus_id, 'evidence_view_all') then return true; end if;
  if private.cmp_ev_write(p_tenant, p_user, e.campus_id, e.department) then return true; end if;
  -- an external assessor sees approved, non-confidential evidence linked to the one framework granted, nothing else
  return e.status = 'approved' and private.cmp_covers(p_tenant, p_user, e.campus_id) and exists (
    select 1 from public.cmp_duties d join public.cmp_evidence_links l on l.tenant_id = d.tenant_id and l.evidence_id = e.id join public.cmp_standards s on s.tenant_id = l.tenant_id and s.id = l.standard_id join public.cmp_versions v on v.tenant_id = s.tenant_id and v.id = s.version_id and v.framework_id = d.framework_id
    where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = 'external_assessor' and d.expires_at > now() and (d.campus_id is null or d.campus_id = e.campus_id));
end $$;
create function private.cmp_ev_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_evidence language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence;
begin
  if p_lock then select * into e from public.cmp_evidence where tenant_id = p_tenant and id = p_id for update; else select * into e from public.cmp_evidence where tenant_id = p_tenant and id = p_id; end if;
  if not found or not private.cmp_ev_vis(p_tenant, p_user, e) then raise exception 'evidence not found' using errcode = 'P0404'; end if;
  return e;
end $$;
-- Only references to material the school itself owns can be attached: never a student's or staff member's private document, and only a document the submitter owns or that was shared with the office.
create function private.cmp_src_ok(p_tenant uuid, p_user uuid, p_campus uuid, p jsonb) returns void language plpgsql stable security definer set search_path = '' as $$
declare d public.documents; v_kind text := p->>'source_kind'; v_mod text := p->>'source_module'; v_type text := p->>'source_ref_type'; v_id uuid := nullif(p->>'source_ref_id', '')::uuid; v_ok boolean := false; v_c uuid;
begin
  if v_kind = 'm25_document' then
    select * into d from public.documents x where x.tenant_id = p_tenant and x.id = nullif(p->>'document_id', '')::uuid;
    if not found or d.status <> 'active' then raise exception 'document not found' using errcode = 'P0404'; end if;
    if d.subject_kind in ('student', 'staff') or d.category in ('identity', 'medical', 'hr', 'transfer') then raise exception 'a private student or staff document cannot be used as evidence; use an approved school document or a summary' using errcode = '22023'; end if;
    if d.created_by <> p_user and d.visibility <> 'office' then raise exception 'you can only attach documents you own or that were shared with the office' using errcode = '42501'; end if;
    if d.campus_code <> '' and p_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant and c.id = p_campus and c.code = d.campus_code) then raise exception 'that document belongs to another campus' using errcode = '42501'; end if;
  elsif v_kind = 'module_reference' then
    if (v_mod, v_type) = ('M36', 'itm_asset') then select a.campus_id into v_c from public.itm_assets a where a.tenant_id = p_tenant and a.id = v_id; v_ok := found; if v_ok and not private.cmp_covers(p_tenant, p_user, v_c) then raise exception 'source record not found' using errcode = 'P0404'; end if;
    elsif (v_mod, v_type) = ('M17', 'fixed_asset') then v_ok := exists (select 1 from public.fixed_assets a where a.tenant_id = p_tenant and a.id = v_id);
    elsif (v_mod, v_type) = ('M17', 'vendor') then v_ok := exists (select 1 from public.vendors a where a.tenant_id = p_tenant and a.id = v_id);
    elsif (v_mod, v_type) = ('M23', 'fac_location') then select a.campus_id into v_c from public.fac_locations a where a.tenant_id = p_tenant and a.id = v_id; v_ok := found; if v_ok and v_c is not null and not private.cmp_covers(p_tenant, p_user, v_c) then raise exception 'source record not found' using errcode = 'P0404'; end if;
    elsif (v_mod, v_type) = ('M23', 'fac_request') then select a.campus_id into v_c from public.fac_requests a where a.tenant_id = p_tenant and a.id = v_id; v_ok := found; if v_ok and v_c is not null and not private.cmp_covers(p_tenant, p_user, v_c) then raise exception 'source record not found' using errcode = 'P0404'; end if;
    else raise exception 'that module has no evidence contract here; attach an approved document or a statement instead' using errcode = '22023'; end if;
    if not v_ok then raise exception 'source record not found' using errcode = 'P0404'; end if;
  elsif v_kind <> 'manual_statement' then raise exception 'unknown evidence source' using errcode = '22023'; end if;
end $$;
create function private.cmp_ev_vj(v public.cmp_evidence_versions, p_full boolean) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(v) - 'tenant_id' - case when p_full then '' else 'document_id' end
$$;
create function private.cmp_evj(p_tenant uuid, p_user uuid, e public.cmp_evidence) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_full boolean := not private.cmp_duty_any(p_tenant, p_user, array['external_assessor']) or private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'evidence_owner', 'signatory']);
begin
  return to_jsonb(e) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_review_decision', 'verified_by_regulator', false,
    'versions', coalesce((select jsonb_agg(private.cmp_ev_vj(v, v_full) order by v.version_no) from public.cmp_evidence_versions v where v.tenant_id = e.tenant_id and v.evidence_id = e.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' order by r.created_at) from public.cmp_evidence_reviews r where r.tenant_id = e.tenant_id and r.evidence_id = e.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(to_jsonb(l) - 'tenant_id' - 'evidence_id') from public.cmp_evidence_links l where l.tenant_id = e.tenant_id and l.evidence_id = e.id), '[]'::jsonb));
end $$;
create function public.cmp_evidence_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_owner uuid := coalesce(nullif(p->>'owner_user_id', '')::uuid, p_actor_id); v_dept text := p->>'department';
begin
  perform private.cmp_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('cmp_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into e from public.cmp_evidence where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if not private.cmp_ev_vis(p_tenant_id, p_actor_id, e) then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return private.cmp_evj(p_tenant_id, p_actor_id, e);
  end if;
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  if not private.cmp_ev_write(p_tenant_id, p_actor_id, v_campus, v_dept) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.cmp_dept_ok(p_tenant_id, v_dept);
  perform private.cmp_owner_ok(p_tenant_id, v_owner, v_campus);
  perform private.cmp_src_ok(p_tenant_id, p_actor_id, v_campus, p);
  insert into public.cmp_evidence (tenant_id, evidence_no, title, description, classification, department, owner_user_id, campus_id, confidential, valid_from, valid_to, remind_days, idempotency_key, created_by)
  values (p_tenant_id, private.cmp_no(p_tenant_id, 'EV', 'cmp_evidence', 'evidence_no'), p->>'title', private.cmp_txt(p->>'description'), coalesce(p->>'classification', 'record'), v_dept, v_owner, v_campus, coalesce((p->>'confidential')::boolean, false),
    nullif(p->>'valid_from', '')::date, nullif(p->>'valid_to', '')::date, coalesce((p->>'remind_days')::integer, 30), p_idempotency_key, p_actor_id) returning * into e;
  insert into public.cmp_evidence_versions (tenant_id, evidence_id, version_no, source_kind, document_id, source_module, source_ref_type, source_ref_id, source_label, statement, provenance, valid_from, valid_to, submitted_by)
  values (p_tenant_id, e.id, 1, p->>'source_kind', nullif(p->>'document_id', '')::uuid, p->>'source_module', p->>'source_ref_type', nullif(p->>'source_ref_id', '')::uuid, private.cmp_txt(p->>'source_label'), private.cmp_txt(p->>'statement'), private.cmp_txt(p->>'provenance'), e.valid_from, e.valid_to, p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.created', v_campus, 'cmp_evidence', e.id, jsonb_build_object('no', e.evidence_no, 'source', p->>'source_kind'));
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
end $$;
create function public.cmp_evidence_version_add_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; v_no integer;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if not (private.cmp_ev_write(p_tenant_id, p_actor_id, e.campus_id, e.department) or e.owner_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_expected_version is not null and p_expected_version <> e.version then raise exception 'this evidence changed; reload it' using errcode = 'P0409'; end if;
  if e.status in ('submitted', 'archived', 'replaced') then raise exception 'evidence in status % cannot take a new version', e.status using errcode = 'P0409'; end if;
  perform private.cmp_src_ok(p_tenant_id, p_actor_id, e.campus_id, p);
  v_no := e.current_version + 1;
  insert into public.cmp_evidence_versions (tenant_id, evidence_id, version_no, source_kind, document_id, source_module, source_ref_type, source_ref_id, source_label, statement, provenance, valid_from, valid_to, submitted_by)
  values (p_tenant_id, e.id, v_no, p->>'source_kind', nullif(p->>'document_id', '')::uuid, p->>'source_module', p->>'source_ref_type', nullif(p->>'source_ref_id', '')::uuid, private.cmp_txt(p->>'source_label'), private.cmp_txt(p->>'statement'), private.cmp_txt(p->>'provenance'), nullif(p->>'valid_from', '')::date, nullif(p->>'valid_to', '')::date, p_actor_id);
  -- a new version is a new claim: it is not approved until a reviewer decides on it
  update public.cmp_evidence set current_version = v_no, status = 'draft', valid_from = nullif(p->>'valid_from', '')::date, valid_to = nullif(p->>'valid_to', '')::date, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.version_added', e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('version_no', v_no));
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
end $$;
create function public.cmp_evidence_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if not (private.cmp_ev_write(p_tenant_id, p_actor_id, e.campus_id, e.department) or e.owner_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_expected_version is not null and p_expected_version <> e.version then raise exception 'this evidence changed; reload it' using errcode = 'P0409'; end if;
  if e.status not in ('draft', 'rejected') then raise exception 'only draft or rejected evidence can be submitted' using errcode = 'P0409'; end if;
  if exists (select 1 from public.cmp_evidence_reviews r where r.tenant_id = p_tenant_id and r.evidence_id = e.id and r.version_no = e.current_version) then raise exception 'a decision was recorded on this version; add a corrected version before submitting again' using errcode = 'P0409'; end if;
  if e.valid_to is not null and e.valid_to < private.cmp_today() then raise exception 'this evidence has already expired; add a current version' using errcode = 'P0409'; end if;
  update public.cmp_evidence set status = 'submitted', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.submitted', e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('version_no', e.current_version));
  perform private.cmp_event(p_tenant_id, 'compliance.evidence.submitted', e.id, 'cmp-ev-sub-' || e.id::text || '-' || e.current_version::text);
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
end $$;
-- The decision is recorded once per version (a unique row), after the row lock: two reviewers deciding together cannot both win.
create function public.cmp_evidence_review_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p_decision text, p_reason text, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; v public.cmp_evidence_versions;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, e.campus_id, 'evidence_review');
  if p_decision not in ('approved', 'rejected', 'returned') then raise exception 'unknown decision' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_expected_version is not null and p_expected_version <> e.version then raise exception 'this evidence changed; reload it' using errcode = 'P0409'; end if;
  if e.status <> 'submitted' then raise exception 'only submitted evidence can be reviewed' using errcode = 'P0409'; end if;
  select * into v from public.cmp_evidence_versions where tenant_id = p_tenant_id and evidence_id = e.id and version_no = e.current_version;
  if p_actor_id in (v.submitted_by, e.owner_user_id, e.created_by) then return private.cmp_denied(p_tenant_id, p_actor_id, e.campus_id, 'self_review', 'cmp_evidence', e.id); end if;
  if p_decision = 'approved' and e.valid_to is not null and e.valid_to < private.cmp_today() then raise exception 'expired evidence cannot be approved' using errcode = 'P0409'; end if;
  insert into public.cmp_evidence_reviews (tenant_id, evidence_id, version_no, decision, reason, reviewer_user_id) values (p_tenant_id, e.id, e.current_version, p_decision, private.cmp_txt(p_reason), p_actor_id);
  update public.cmp_evidence set status = case p_decision when 'approved' then 'approved' when 'rejected' then 'rejected' else 'draft' end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  if p_decision = 'approved' then update public.cmp_evidence set status = 'replaced', updated_at = now() where tenant_id = p_tenant_id and replaced_by = e.id and status in ('approved', 'expired'); end if;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.' || p_decision, e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('version_no', e.current_version));
  if p_decision <> 'approved' then perform private.cmp_note(p_tenant_id, e.owner_user_id, 'Evidence needs your attention'); end if;
  perform private.cmp_event(p_tenant_id, 'compliance.evidence.' || p_decision, e.id, 'cmp-ev-dec-' || e.id::text || '-' || e.current_version::text);
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
exception when unique_violation then raise exception 'a decision was already recorded for this version' using errcode = 'P0409';
end $$;
create function public.cmp_evidence_link_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; l public.cmp_evidence_links; o public.cmp_obligations; v_std uuid := nullif(p->>'standard_id', '')::uuid; v_obl uuid := nullif(p->>'obligation_id', '')::uuid; v_f uuid := nullif(p->>'finding_id', '')::uuid; v_a uuid := nullif(p->>'action_id', '')::uuid; v_c uuid;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if not (private.cmp_ev_write(p_tenant_id, p_actor_id, e.campus_id, e.department) or e.owner_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if e.status in ('archived', 'replaced') then raise exception 'archived or replaced evidence cannot be linked' using errcode = 'P0409'; end if;
  if v_std is not null then
    if not exists (select 1 from public.cmp_standards s where s.tenant_id = p_tenant_id and s.id = v_std) then raise exception 'standard not found' using errcode = 'P0404'; end if;
    if nullif(p->>'std_req_id', '')::uuid is not null and not exists (select 1 from public.cmp_std_reqs q where q.tenant_id = p_tenant_id and q.id = (p->>'std_req_id')::uuid and q.standard_id = v_std) then raise exception 'that requirement belongs to another standard' using errcode = '22023'; end if;
  elsif v_obl is not null then
    o := private.cmp_obl_get(p_tenant_id, p_actor_id, v_obl, false);
    if e.campus_id is not null and o.campus_id is not null and e.campus_id <> o.campus_id then return private.cmp_denied(p_tenant_id, p_actor_id, e.campus_id, 'cross_campus_link', 'cmp_evidence', e.id); end if;
    if nullif(p->>'obl_req_id', '')::uuid is not null and not exists (select 1 from public.cmp_obligation_reqs q where q.tenant_id = p_tenant_id and q.id = (p->>'obl_req_id')::uuid and q.obligation_id = v_obl) then raise exception 'that requirement belongs to another obligation' using errcode = '22023'; end if;
  elsif v_f is not null then
    select f.campus_id into v_c from public.cmp_findings f where f.tenant_id = p_tenant_id and f.id = v_f;
    if not found or not private.cmp_can(p_tenant_id, p_actor_id, v_c, 'view') then raise exception 'finding not found' using errcode = 'P0404'; end if;
    if e.campus_id is not null and v_c is not null and e.campus_id <> v_c then return private.cmp_denied(p_tenant_id, p_actor_id, e.campus_id, 'cross_campus_link', 'cmp_evidence', e.id); end if;
  elsif v_a is not null then
    select f.campus_id into v_c from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and a.id = v_a;
    if not found or not private.cmp_can(p_tenant_id, p_actor_id, v_c, 'view') then raise exception 'action not found' using errcode = 'P0404'; end if;
  else raise exception 'name one thing to link to' using errcode = '22023'; end if;
  insert into public.cmp_evidence_links (tenant_id, evidence_id, standard_id, std_req_id, obligation_id, obl_req_id, finding_id, action_id, linked_by)
  values (p_tenant_id, e.id, v_std, nullif(p->>'std_req_id', '')::uuid, v_obl, nullif(p->>'obl_req_id', '')::uuid, v_f, v_a, p_actor_id) returning * into l;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.linked', e.campus_id, 'cmp_evidence', e.id, '{}'::jsonb);
  return to_jsonb(l) - 'tenant_id';
exception when unique_violation then raise exception 'already linked' using errcode = '23505';
end $$;
create function public.cmp_evidence_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_link_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.cmp_evidence_links; e public.cmp_evidence;
begin
  select * into l from public.cmp_evidence_links where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, l.evidence_id, false);
  if not (private.cmp_ev_write(p_tenant_id, p_actor_id, e.campus_id, e.department) or e.owner_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.cmp_evidence_links where tenant_id = p_tenant_id and id = l.id;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.unlinked', e.campus_id, 'cmp_evidence', e.id, '{}'::jsonb);
  return jsonb_build_object('removed', true);
end $$;
create function public.cmp_evidence_get_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.cmp_evidence;
begin e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, false); return private.cmp_evj(p_tenant_id, p_actor_id, e); end $$;
-- Opening the file: the document id is returned only after the parent evidence passes its own check, and every read is logged. The caller must still pass M25's own access check.
create function public.cmp_evidence_document_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p_version_no integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; v public.cmp_evidence_versions;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, false);
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'evidence_owner', 'signatory', 'external_assessor']) and e.owner_user_id <> p_actor_id then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v from public.cmp_evidence_versions x where x.tenant_id = p_tenant_id and x.evidence_id = e.id and x.version_no = coalesce(p_version_no, e.current_version);
  if not found or v.document_id is null then raise exception 'no document on that version' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id = v.document_id and d.status = 'active') then raise exception 'the document is no longer available' using errcode = 'P0404'; end if;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.document_opened', e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('version_no', v.version_no));
  return jsonb_build_object('evidence_id', e.id, 'version_no', v.version_no, 'document_id', v.document_id, 'evidence_status', e.status, 'note', 'M25 still enforces its own access rules when the document is opened');
end $$;
create function public.cmp_evidence_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 100), 300);
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.c desc) from (select to_jsonb(e) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_review_decision') j, e.created_at c from public.cmp_evidence e where e.tenant_id = p_tenant_id
    and (nullif(p->>'status', '') is null or e.status = p->>'status') and (nullif(p->>'campus_id', '') is null or e.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'classification', '') is null or e.classification = p->>'classification')
    and (nullif(p->>'expiring_within_days', '') is null or (e.valid_to is not null and e.valid_to <= private.cmp_today() + (p->>'expiring_within_days')::integer)) and (nullif(p->>'department', '') is null or lower(e.department) = lower(p->>'department'))
    and private.cmp_ev_vis(p_tenant_id, p_actor_id, e) limit v_limit) x), '[]'::jsonb);
end $$;
create function public.cmp_evidence_reassign_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p_owner_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence; v_old uuid;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if not (private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator'], e.campus_id) or e.owner_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if e.status in ('archived', 'replaced') then raise exception 'archived or replaced evidence cannot be reassigned' using errcode = 'P0409'; end if;
  perform private.cmp_owner_ok(p_tenant_id, p_owner_id, e.campus_id);
  v_old := e.owner_user_id;
  update public.cmp_evidence set owner_user_id = p_owner_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.reassigned', e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('from', v_old, 'to', p_owner_id, 'reason', left(p_reason, 200)));
  perform private.cmp_note(p_tenant_id, p_owner_id, 'Evidence was assigned to you');
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
end $$;
-- A replacement is a new evidence item. The old one keeps counting until the new one is approved, then becomes "replaced" and stays on record.
create function public.cmp_evidence_replace_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare old public.cmp_evidence; n jsonb; v_new uuid;
begin
  old := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if old.status not in ('approved', 'expired', 'rejected') or old.replaced_by is not null then raise exception 'this evidence cannot be replaced now' using errcode = 'P0409'; end if;
  n := public.cmp_evidence_create_v1(p_tenant_id, p_actor_id, jsonb_build_object('title', coalesce(p->>'title', old.title), 'description', coalesce(p->>'description', old.description), 'classification', old.classification, 'department', old.department,
    'owner_user_id', old.owner_user_id, 'campus_id', old.campus_id, 'confidential', old.confidential) || p, p_idempotency_key);
  v_new := (n->>'id')::uuid;
  update public.cmp_evidence set replaced_by = v_new, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = old.id;
  insert into public.cmp_evidence_links (tenant_id, evidence_id, standard_id, std_req_id, obligation_id, obl_req_id, finding_id, action_id, linked_by)
    select l.tenant_id, v_new, l.standard_id, l.std_req_id, l.obligation_id, l.obl_req_id, l.finding_id, l.action_id, p_actor_id from public.cmp_evidence_links l where l.tenant_id = p_tenant_id and l.evidence_id = old.id on conflict do nothing;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.replacement_started', old.campus_id, 'cmp_evidence', old.id, jsonb_build_object('replacement', v_new));
  return n;
end $$;
create function public.cmp_evidence_archive_v1(p_tenant_id uuid, p_actor_id uuid, p_evidence_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.cmp_evidence;
begin
  e := private.cmp_ev_get(p_tenant_id, p_actor_id, p_evidence_id, true);
  if not private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator'], e.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if e.status in ('submitted', 'archived', 'replaced') then raise exception 'evidence in status % cannot be archived', e.status using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_evidence set status = 'archived', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'evidence.archived', e.campus_id, 'cmp_evidence', e.id, jsonb_build_object('reason', left(p_reason, 200)));
  return private.cmp_evj(p_tenant_id, p_actor_id, e);
end $$;

-- ===========================================================================
-- 7. Assessments. An internal assessment is the school's own review. Completing or approving one never means a body has accredited or certified the school.
-- ===========================================================================
create function private.cmp_as_vis(p_tenant uuid, p_user uuid, a public.cmp_assessments) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.cmp_staff(p_tenant, p_user) and (case when a.campus_id is null then private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin', 'evidence_owner'])
      else private.cmp_can(p_tenant, p_user, a.campus_id, 'view') end
    or exists (select 1 from public.cmp_items i where i.tenant_id = a.tenant_id and i.assessment_id = a.id and i.assigned_to = p_user and private.cmp_covers(p_tenant, p_user, a.campus_id))), false)
$$;
create function private.cmp_as_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_assessments language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments;
begin
  if p_lock then select * into a from public.cmp_assessments where tenant_id = p_tenant and id = p_id for update; else select * into a from public.cmp_assessments where tenant_id = p_tenant and id = p_id; end if;
  if not found or not private.cmp_as_vis(p_tenant, p_user, a) then raise exception 'assessment not found' using errcode = 'P0404'; end if;
  return a;
end $$;
create function public.cmp_template_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.cmp_templates; v public.cmp_versions;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'assess_manage');
  v := private.cmp_ver(p_tenant_id, (p->>'version_id')::uuid);
  if v.status <> 'published' then raise exception 'a template needs a published framework version' using errcode = 'P0409'; end if;
  insert into public.cmp_templates (tenant_id, name, kind, version_id, levels, mandatory_only, created_by)
  values (p_tenant_id, p->>'name', p->>'kind', v.id, case when p ? 'levels' then array(select jsonb_array_elements_text(p->'levels')) else '{criterion,subcriterion}'::text[] end, coalesce((p->>'mandatory_only')::boolean, false), p_actor_id) returning * into t;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'template.created', null, 'cmp_template', t.id, '{}'::jsonb);
  return to_jsonb(t) - 'tenant_id';
end $$;
create function public.cmp_templates_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) - 'tenant_id' order by t.created_at desc) from public.cmp_templates t where t.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.cmp_template_retire_v1(p_tenant_id uuid, p_actor_id uuid, p_template_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.cmp_templates;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'assess_manage');
  update public.cmp_templates set status = 'retired' where tenant_id = p_tenant_id and id = p_template_id and status = 'active' returning * into t;
  if not found then raise exception 'template not found or already retired' using errcode = 'P0404'; end if;
  update public.cmp_schedules set active = false where tenant_id = p_tenant_id and template_id = t.id;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'template.retired', null, 'cmp_template', t.id, '{}'::jsonb);
  return to_jsonb(t) - 'tenant_id';
end $$;
create function private.cmp_build_assessment(p_tenant uuid, p_actor uuid, p_template uuid, p jsonb, p_key text, p_schedule uuid, p_run date) returns public.cmp_assessments language plpgsql volatile security definer set search_path = '' as $$
declare t public.cmp_templates; v public.cmp_versions; a public.cmp_assessments; v_campus uuid := nullif(p->>'campus_id', '')::uuid; n integer; m integer;
begin
  select * into t from public.cmp_templates where tenant_id = p_tenant and id = p_template and status = 'active';
  if not found then raise exception 'template not found' using errcode = 'P0404'; end if;
  v := private.cmp_ver(p_tenant, t.version_id);
  if v.status <> 'published' then raise exception 'the framework version of this template is no longer published' using errcode = 'P0409'; end if;
  perform private.cmp_campus_ok(p_tenant, v_campus);
  perform private.cmp_dept_ok(p_tenant, p->>'department');
  select count(*) into n from public.cmp_version_scopes s where s.tenant_id = p_tenant and s.version_id = v.id;
  select count(*) into m from public.cmp_version_scopes s where s.tenant_id = p_tenant and s.version_id = v.id and (s.campus_id is null or s.campus_id = v_campus) and (s.programme is null or lower(s.programme) = lower(p->>'programme')) and (s.institution_type is null or lower(s.institution_type) = lower(p->>'institution_type'));
  if n > 0 and m = 0 then raise exception 'this framework does not apply to that campus, programme or institution type' using errcode = 'P0409'; end if;
  insert into public.cmp_assessments (tenant_id, assessment_no, title, template_id, framework_id, version_id, kind, campus_id, department, period_start, period_end, due_on, created_by, idempotency_key, schedule_id, run_on)
  values (p_tenant, private.cmp_no(p_tenant, 'AS', 'cmp_assessments', 'assessment_no'), p->>'title', t.id, v.framework_id, v.id, t.kind, v_campus, p->>'department', nullif(p->>'period_start', '')::date, nullif(p->>'period_end', '')::date, nullif(p->>'due_on', '')::date, p_actor, p_key, p_schedule, p_run) returning * into a;
  insert into public.cmp_items (tenant_id, assessment_id, standard_id) select p_tenant, a.id, s.id from public.cmp_standards s where s.tenant_id = p_tenant and s.version_id = v.id and s.level = any (t.levels)
    and (not t.mandatory_only or s.mandatory) and not (s.level in ('domain', 'standard', 'criterion') and exists (select 1 from public.cmp_standards c where c.tenant_id = p_tenant and c.parent_id = s.id and c.level = any (t.levels)));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'this template selects nothing to assess' using errcode = 'P0409'; end if;
  return a;
end $$;
create function public.cmp_assessment_create_v1(p_tenant_id uuid, p_actor_id uuid, p_template_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments;
begin
  perform private.cmp_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('cmp_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into a from public.cmp_assessments where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if not private.cmp_as_vis(p_tenant_id, p_actor_id, a) then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return to_jsonb(a) - 'tenant_id' - 'idempotency_key';
  end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, nullif(p->>'campus_id', '')::uuid, 'assess_manage');
  a := private.cmp_build_assessment(p_tenant_id, p_actor_id, p_template_id, p, p_idempotency_key, null, null);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'assessment.created', a.campus_id, 'cmp_assessment', a.id, jsonb_build_object('no', a.assessment_no, 'kind', a.kind));
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_self_assessed', 'accreditation_granted', false);
end $$;
create function public.cmp_assessments_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.c desc) from (select to_jsonb(a) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_self_assessed', 'accreditation_granted', false) j, a.created_at c from public.cmp_assessments a where a.tenant_id = p_tenant_id
    and (nullif(p->>'status', '') is null or a.status = p->>'status') and (nullif(p->>'campus_id', '') is null or a.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'framework_id', '') is null or a.framework_id = (p->>'framework_id')::uuid)
    and private.cmp_as_vis(p_tenant_id, p_actor_id, a) limit least(coalesce((p->>'limit')::integer, 100), 300)) x), '[]'::jsonb);
end $$;
create function public.cmp_assessment_get_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.cmp_assessments; v_all boolean;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, false);
  v_all := a.campus_id is null and private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin']) or (a.campus_id is not null and private.cmp_can(p_tenant_id, p_actor_id, a.campus_id, 'view'));
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_self_assessed', 'accreditation_granted', false, 'note_to_reader', 'An internal assessment is the school''s own review. It is not an accreditation or certification.',
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'tenant_id' || jsonb_build_object('code', s.code, 'title', s.title, 'level', s.level, 'mandatory', s.mandatory, 'max_score', s.max_score, 'weight', s.weight,
        'evidence_approved_count', (select count(*) from public.cmp_evidence_links l join public.cmp_evidence e on e.tenant_id = l.tenant_id and e.id = l.evidence_id where l.tenant_id = i.tenant_id and l.standard_id = i.standard_id and e.status = 'approved' and (e.valid_to is null or e.valid_to >= private.cmp_today())))
        order by s.sort_order, s.code) from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id
        where i.tenant_id = a.tenant_id and i.assessment_id = a.id and (v_all or i.assigned_to = p_actor_id)), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' order by c.created_at) from public.cmp_comments c where c.tenant_id = a.tenant_id and c.assessment_id = a.id), '[]'::jsonb),
    'signoffs', coalesce((select jsonb_agg(to_jsonb(g) - 'tenant_id' order by g.created_at) from public.cmp_signoffs g where g.tenant_id = a.tenant_id and g.ref_type = 'assessment' and g.ref_id = a.id), '[]'::jsonb));
end $$;
create function public.cmp_assessment_open_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_manage');
  if a.status <> 'draft' then raise exception 'only a draft assessment can be opened' using errcode = 'P0409'; end if;
  update public.cmp_assessments set status = 'open', version = version + 1 where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'assessment.opened', a.campus_id, 'cmp_assessment', a.id, '{}'::jsonb);
  perform private.cmp_event(p_tenant_id, 'compliance.assessment.opened', a.id, 'cmp-as-open-' || a.id::text);
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key';
end $$;
create function public.cmp_item_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_user_id uuid, p_department text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.cmp_items; a public.cmp_assessments;
begin
  select * into i from public.cmp_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  a := private.cmp_as_get(p_tenant_id, p_actor_id, i.assessment_id, false);
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_manage');
  if a.status not in ('draft', 'open') then raise exception 'the assessment is closed' using errcode = 'P0409'; end if;
  perform private.cmp_owner_ok(p_tenant_id, p_user_id, a.campus_id);
  perform private.cmp_dept_ok(p_tenant_id, p_department);
  update public.cmp_items set assigned_to = p_user_id, assigned_department = p_department, version = version + 1 where tenant_id = p_tenant_id and id = i.id returning * into i;
  insert into public.cmp_item_history (tenant_id, item_id, version, kind, status, comment, actor_user_id) values (p_tenant_id, i.id, i.version, 'assignment', i.status, 'assigned', p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'item.assigned', a.campus_id, 'cmp_item', i.id, '{}'::jsonb);
  perform private.cmp_note(p_tenant_id, p_user_id, 'An assessment item was assigned to you');
  return to_jsonb(i) - 'tenant_id';
end $$;
create function public.cmp_item_respond_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.cmp_items; a public.cmp_assessments; s public.cmp_standards; v public.cmp_versions; v_score numeric := nullif(p->>'score', '')::numeric; v_na boolean := coalesce((p->>'not_applicable')::boolean, false); v_label text;
begin
  select * into i from public.cmp_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  a := private.cmp_as_get(p_tenant_id, p_actor_id, i.assessment_id, false);
  if not (private.cmp_can(p_tenant_id, p_actor_id, a.campus_id, 'assess_respond') or (i.assigned_to = p_actor_id and private.cmp_covers(p_tenant_id, p_actor_id, a.campus_id))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.status <> 'open' then raise exception 'the assessment is not open' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> i.version then raise exception 'this item changed; reload it' using errcode = 'P0409'; end if;
  if i.status not in ('pending', 'returned') then raise exception 'this item is already %', i.status using errcode = 'P0409'; end if;
  select * into s from public.cmp_standards where tenant_id = p_tenant_id and id = i.standard_id;
  v := private.cmp_ver(p_tenant_id, a.version_id);
  if v_na then
    if s.mandatory then raise exception 'a mandatory requirement cannot be marked not applicable' using errcode = 'P0409'; end if;
    if char_length(btrim(coalesce(p->>'na_reason', ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
    v_score := null;
  elsif v.scoring_mode = 'none' then
    if v_score is not null then raise exception 'this framework has no scoring' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(p->>'comment', ''))) < 3 then raise exception 'a comment is required' using errcode = '22023'; end if;
  elsif v.scoring_mode in ('points', 'weighted') then
    if v_score is null or v_score < 0 or v_score > coalesce(s.max_score, 0) then raise exception 'the score must be between 0 and %', s.max_score using errcode = '22023'; end if;
  else
    select l.label into v_label from public.cmp_score_levels l where l.tenant_id = p_tenant_id and l.version_id = v.id and l.value = v_score;
    if v_score is null or v_label is null then raise exception 'the score must be one of the framework levels' using errcode = '22023'; end if;
  end if;
  update public.cmp_items set status = 'responded', score = v_score, score_level = v_label, comment = private.cmp_txt(p->>'comment'), na_reason = case when v_na then private.cmp_txt(p->>'na_reason') else null end, responded_by = p_actor_id, responded_at = now(),
    reviewed_by = null, reviewed_at = null, review_comment = null, version = version + 1 where tenant_id = p_tenant_id and id = i.id returning * into i;
  insert into public.cmp_item_history (tenant_id, item_id, version, kind, status, score, score_level, comment, actor_user_id) values (p_tenant_id, i.id, i.version, 'response', i.status, i.score, i.score_level, coalesce(i.comment, i.na_reason), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'item.responded', a.campus_id, 'cmp_item', i.id, '{}'::jsonb);
  return to_jsonb(i) - 'tenant_id';
end $$;
create function public.cmp_item_review_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_decision text, p_comment text default null, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.cmp_items; a public.cmp_assessments;
begin
  select * into i from public.cmp_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  a := private.cmp_as_get(p_tenant_id, p_actor_id, i.assessment_id, false);
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_review');
  if a.status <> 'open' then raise exception 'the assessment is not open' using errcode = 'P0409'; end if;
  if p_decision not in ('accept', 'return') then raise exception 'unknown decision' using errcode = '22023'; end if;
  if p_expected_version is not null and p_expected_version <> i.version then raise exception 'this item changed; reload it' using errcode = 'P0409'; end if;
  if i.status <> 'responded' then raise exception 'only a responded item can be reviewed' using errcode = 'P0409'; end if;
  if i.responded_by = p_actor_id then return private.cmp_denied(p_tenant_id, p_actor_id, a.campus_id, 'self_review', 'cmp_item', i.id); end if;
  if p_decision = 'return' and char_length(btrim(coalesce(p_comment, ''))) < 5 then raise exception 'say what needs to change' using errcode = '22023'; end if;
  update public.cmp_items set status = case when p_decision = 'return' then 'returned' when na_reason is not null then 'not_applicable' else 'accepted' end, reviewed_by = p_actor_id, reviewed_at = now(), review_comment = private.cmp_txt(p_comment), version = version + 1
  where tenant_id = p_tenant_id and id = i.id returning * into i;
  insert into public.cmp_item_history (tenant_id, item_id, version, kind, status, score, score_level, comment, actor_user_id) values (p_tenant_id, i.id, i.version, 'review', i.status, i.score, i.score_level, i.review_comment, p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'item.reviewed', a.campus_id, 'cmp_item', i.id, jsonb_build_object('decision', p_decision));
  return to_jsonb(i) - 'tenant_id';
end $$;
create function public.cmp_assessment_comment_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid, p_body text, p_item_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments; c public.cmp_comments;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, false);
  if p_item_id is not null and not exists (select 1 from public.cmp_items i where i.tenant_id = p_tenant_id and i.id = p_item_id and i.assessment_id = a.id) then raise exception 'item not found' using errcode = 'P0404'; end if;
  if a.status in ('approved', 'cancelled') then raise exception 'the assessment is closed' using errcode = 'P0409'; end if;
  insert into public.cmp_comments (tenant_id, assessment_id, item_id, body, author_user_id) values (p_tenant_id, a.id, p_item_id, private.cmp_txt(p_body), p_actor_id) returning * into c;
  return to_jsonb(c) - 'tenant_id';
end $$;
create function private.cmp_score(p_tenant uuid, p_assessment uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.cmp_assessments; v public.cmp_versions; v_tot numeric; v_max numeric; v_pct numeric; v_top numeric; v_fail boolean := false;
begin
  select * into a from public.cmp_assessments where tenant_id = p_tenant and id = p_assessment;
  select * into v from public.cmp_versions where tenant_id = p_tenant and id = a.version_id;
  if v.scoring_mode = 'none' then return jsonb_build_object('scored', false); end if;
  if v.scoring_mode = 'points' then
    select sum(i.score), sum(s.max_score) into v_tot, v_max from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant and i.assessment_id = a.id and i.status = 'accepted';
    v_pct := case when coalesce(v_max, 0) > 0 then round(100 * v_tot / v_max, 2) end;
  elsif v.scoring_mode = 'weighted' then
    select sum(i.score * s.weight / s.max_score), sum(s.weight) into v_tot, v_max from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant and i.assessment_id = a.id and i.status = 'accepted';
    v_pct := case when coalesce(v_max, 0) > 0 then round(100 * v_tot / v_max, 2) end;
  else
    select max(l.value) into v_top from public.cmp_score_levels l where l.tenant_id = p_tenant and l.version_id = v.id;
    select sum(i.score * s.weight / nullif(v_top, 0)), sum(s.weight) into v_tot, v_max from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant and i.assessment_id = a.id and i.status = 'accepted';
    v_pct := case when coalesce(v_max, 0) > 0 then round(100 * v_tot / v_max, 2) end;
  end if;
  select exists (select 1 from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant and i.assessment_id = a.id and s.mandatory and i.status = 'accepted' and coalesce(i.score, 0) = 0) into v_fail;
  return jsonb_build_object('scored', true, 'total', v_tot, 'max', v_max, 'pct', v_pct, 'mandatory_item_scored_zero', v_fail,
    'pass', case when v.pass_mark is null or v_pct is null then null else (v_pct >= v.pass_mark and not v_fail) end);
end $$;
create function public.cmp_assessment_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments; r jsonb; n integer;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_manage');
  if a.status <> 'open' then raise exception 'only an open assessment can be completed' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'this assessment changed; reload it' using errcode = 'P0409'; end if;
  select count(*) into n from public.cmp_items i where i.tenant_id = p_tenant_id and i.assessment_id = a.id and i.status not in ('accepted', 'not_applicable');
  if n > 0 then raise exception '% item(s) are not yet reviewed and accepted', n using errcode = 'P0409'; end if;
  r := private.cmp_score(p_tenant_id, a.id);
  update public.cmp_assessments set status = 'completed', score_total = (r->>'total')::numeric, score_max = (r->>'max')::numeric, score_pct = (r->>'pct')::numeric, pass = (r->>'pass')::boolean, completed_by = p_actor_id, completed_at = now(), version = version + 1 where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'assessment.completed', a.campus_id, 'cmp_assessment', a.id, jsonb_build_object('pct', a.score_pct));
  perform private.cmp_event(p_tenant_id, 'compliance.assessment.completed', a.id, 'cmp-as-done-' || a.id::text);
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_self_assessed', 'accreditation_granted', false, 'result', r);
end $$;
create function public.cmp_assessment_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_manage');
  if a.status not in ('draft', 'open') then raise exception 'only a draft or open assessment can be cancelled' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_assessments set status = 'cancelled', version = version + 1 where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'assessment.cancelled', a.campus_id, 'cmp_assessment', a.id, jsonb_build_object('reason', left(p_reason, 200)));
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key';
end $$;
-- Campus and school sign-off. The person who prepared or completed the work cannot be the one who approves it.
create function public.cmp_signoff_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid, p_level text, p_statement text, p_campus_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments; o public.cmp_obligations; g public.cmp_signoffs; v_campus uuid; v_prep uuid[];
begin
  if p_ref_type = 'assessment' then
    a := private.cmp_as_get(p_tenant_id, p_actor_id, p_ref_id, true);
    if a.status <> 'completed' then raise exception 'only a completed assessment can be signed off' using errcode = 'P0409'; end if;
    v_campus := a.campus_id; v_prep := array[a.created_by, a.completed_by];
    if p_level = 'school' then raise exception 'school approval is given with the approve action' using errcode = '22023'; end if;
  elsif p_ref_type = 'obligation' then
    o := private.cmp_obl_get(p_tenant_id, p_actor_id, p_ref_id, true);
    if o.status not in ('compliant', 'partially_compliant', 'non_compliant') then raise exception 'only a reviewed obligation can be signed off' using errcode = 'P0409'; end if;
    v_campus := o.campus_id; v_prep := array[o.created_by, o.owner_user_id, o.status_by];
  else raise exception 'unknown record type' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_statement, ''))) < 5 then raise exception 'a statement is required' using errcode = '22023'; end if;
  if p_level = 'campus' then
    if p_campus_id is null or (v_campus is not null and v_campus <> p_campus_id) then raise exception 'name the campus this record belongs to' using errcode = '22023'; end if;
    perform private.cmp_need(p_tenant_id, p_actor_id, p_campus_id, 'campus_signoff');
  else
    if not private.cmp_duty(p_tenant_id, p_actor_id, array['signatory'], null) then raise exception 'not allowed' using errcode = '42501'; end if;
  end if;
  if p_actor_id = any (v_prep) then return private.cmp_denied(p_tenant_id, p_actor_id, v_campus, 'self_signoff', 'cmp_' || p_ref_type, p_ref_id); end if;
  insert into public.cmp_signoffs (tenant_id, ref_type, ref_id, level, campus_id, statement, signed_by) values (p_tenant_id, p_ref_type, p_ref_id, p_level, case when p_level = 'campus' then p_campus_id end, private.cmp_txt(p_statement), p_actor_id) returning * into g;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'signoff.' || p_level, v_campus, 'cmp_' || p_ref_type, p_ref_id, '{}'::jsonb);
  return to_jsonb(g) - 'tenant_id' || jsonb_build_object('basis', 'internal_signoff', 'regulator_certified', false);
exception when unique_violation then raise exception 'already signed off at this level' using errcode = '23505';
end $$;
create function public.cmp_assessment_approve_v1(p_tenant_id uuid, p_actor_id uuid, p_assessment_id uuid, p_statement text, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_assessments;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_assessment_id, true);
  if a.campus_id is null then
    if not private.cmp_duty(p_tenant_id, p_actor_id, array['compliance_admin', 'signatory'], null) then raise exception 'not allowed' using errcode = '42501'; end if;
  else perform private.cmp_need(p_tenant_id, p_actor_id, a.campus_id, 'assess_approve'); end if;
  if a.status <> 'completed' then raise exception 'only a completed assessment can be approved' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'this assessment changed; reload it' using errcode = 'P0409'; end if;
  if p_actor_id in (a.created_by, a.completed_by) then return private.cmp_denied(p_tenant_id, p_actor_id, a.campus_id, 'self_approval', 'cmp_assessment', a.id); end if;
  if a.campus_id is not null and not exists (select 1 from public.cmp_signoffs g where g.tenant_id = p_tenant_id and g.ref_type = 'assessment' and g.ref_id = a.id and g.level = 'campus' and g.campus_id = a.campus_id) then raise exception 'the campus sign-off is needed first' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_statement, ''))) < 5 then raise exception 'a statement is required' using errcode = '22023'; end if;
  insert into public.cmp_signoffs (tenant_id, ref_type, ref_id, level, statement, signed_by) values (p_tenant_id, 'assessment', a.id, 'school', private.cmp_txt(p_statement), p_actor_id);
  update public.cmp_assessments set status = 'approved', approved_by = p_actor_id, approved_at = now(), version = version + 1 where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'assessment.approved', a.campus_id, 'cmp_assessment', a.id, '{}'::jsonb);
  perform private.cmp_event(p_tenant_id, 'compliance.assessment.approved', a.id, 'cmp-as-appr-' || a.id::text);
  return to_jsonb(a) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('basis', 'internal_self_assessed', 'accreditation_granted', false, 'note_to_reader', 'Approved as the school''s own internal assessment. This is not an accreditation, certificate or regulator finding.');
exception when unique_violation then raise exception 'already approved' using errcode = 'P0409';
end $$;
-- Compare two assessments of the same framework, item by item (matched by standard code), for historical comparison.
create function public.cmp_assessment_compare_v1(p_tenant_id uuid, p_actor_id uuid, p_a uuid, p_b uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.cmp_assessments; b public.cmp_assessments;
begin
  a := private.cmp_as_get(p_tenant_id, p_actor_id, p_a, false); b := private.cmp_as_get(p_tenant_id, p_actor_id, p_b, false);
  if a.framework_id <> b.framework_id then raise exception 'the assessments are of different frameworks' using errcode = '22023'; end if;
  if not (private.cmp_can(p_tenant_id, p_actor_id, a.campus_id, 'report') and private.cmp_can(p_tenant_id, p_actor_id, b.campus_id, 'report')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('basis', 'internal_self_assessed', 'a', jsonb_build_object('id', a.id, 'no', a.assessment_no, 'status', a.status, 'pct', a.score_pct, 'completed_at', a.completed_at), 'b', jsonb_build_object('id', b.id, 'no', b.assessment_no, 'status', b.status, 'pct', b.score_pct, 'completed_at', b.completed_at),
    'change_pct', case when a.score_pct is not null and b.score_pct is not null then b.score_pct - a.score_pct end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('code', coalesce(sa.code, sb.code), 'a_score', ia.score, 'b_score', ib.score, 'change', case when ia.score is not null and ib.score is not null then ib.score - ia.score end) order by coalesce(sa.code, sb.code))
      from (select i.score, s.code from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant_id and i.assessment_id = a.id) ia(score, code)
      join lateral (select 1) z on true
      left join lateral (select i.score, s.code from public.cmp_items i join public.cmp_standards s on s.tenant_id = i.tenant_id and s.id = i.standard_id where i.tenant_id = p_tenant_id and i.assessment_id = b.id and s.code = ia.code) ib(score, code) on true
      left join lateral (select ia.code) sa(code) on true left join lateral (select ib.code) sb(code) on true), '[]'::jsonb));
end $$;
create function public.cmp_schedule_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_schedules; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, v_campus, 'assess_manage');
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  perform private.cmp_dept_ok(p_tenant_id, p->>'department');
  if not exists (select 1 from public.cmp_templates t where t.tenant_id = p_tenant_id and t.id = (p->>'template_id')::uuid and t.status = 'active') then raise exception 'template not found' using errcode = 'P0404'; end if;
  insert into public.cmp_schedules (tenant_id, template_id, campus_id, department, frequency, next_run_on, due_after_days, created_by) values (p_tenant_id, (p->>'template_id')::uuid, v_campus, p->>'department', p->>'frequency', (p->>'next_run_on')::date, coalesce((p->>'due_after_days')::integer, 30), p_actor_id) returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'schedule.created', v_campus, 'cmp_schedule', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.cmp_schedules_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'internal_auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.next_run_on) from public.cmp_schedules s where s.tenant_id = p_tenant_id and (s.campus_id is null or private.cmp_covers(p_tenant_id, p_actor_id, s.campus_id))), '[]'::jsonb);
end $$;
create function public.cmp_schedule_end_v1(p_tenant_id uuid, p_actor_id uuid, p_schedule_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.cmp_schedules;
begin
  select * into s from public.cmp_schedules where tenant_id = p_tenant_id and id = p_schedule_id for update;
  if not found then raise exception 'schedule not found' using errcode = 'P0404'; end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, s.campus_id, 'assess_manage');
  update public.cmp_schedules set active = false where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'schedule.ended', s.campus_id, 'cmp_schedule', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;

-- ===========================================================================
-- 8. Findings, root causes, corrective and preventive actions
-- ===========================================================================
create function private.cmp_f_vis(p_tenant uuid, p_user uuid, f public.cmp_findings) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.cmp_staff(p_tenant, p_user) and (case when f.campus_id is null then private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin'])
      else private.cmp_can(p_tenant, p_user, f.campus_id, 'view') end
    or (f.owner_user_id = p_user and private.cmp_covers(p_tenant, p_user, f.campus_id))
    or exists (select 1 from public.cmp_actions a where a.tenant_id = f.tenant_id and a.finding_id = f.id and a.owner_user_id = p_user)), false)
$$;
create function private.cmp_f_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_findings language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings;
begin
  if p_lock then select * into f from public.cmp_findings where tenant_id = p_tenant and id = p_id for update; else select * into f from public.cmp_findings where tenant_id = p_tenant and id = p_id; end if;
  if not found or not private.cmp_f_vis(p_tenant, p_user, f) then raise exception 'finding not found' using errcode = 'P0404'; end if;
  return f;
end $$;
create function public.cmp_finding_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_item public.cmp_items; v_a public.cmp_assessments; v_ob public.cmp_obligations;
begin
  perform private.cmp_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('cmp_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if not private.cmp_f_vis(p_tenant_id, p_actor_id, f) then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
  end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, v_campus, 'finding_write');
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  perform private.cmp_dept_ok(p_tenant_id, p->>'department');
  perform private.cmp_owner_ok(p_tenant_id, nullif(p->>'owner_user_id', '')::uuid, v_campus);
  if nullif(p->>'item_id', '')::uuid is not null then
    select * into v_item from public.cmp_items where tenant_id = p_tenant_id and id = (p->>'item_id')::uuid;
    if not found then raise exception 'assessment item not found' using errcode = 'P0404'; end if;
    v_a := private.cmp_as_get(p_tenant_id, p_actor_id, v_item.assessment_id, false);
    if v_a.campus_id is distinct from v_campus then raise exception 'the finding campus must match the assessment campus' using errcode = '22023'; end if;
  end if;
  if nullif(p->>'obligation_id', '')::uuid is not null then
    v_ob := private.cmp_obl_get(p_tenant_id, p_actor_id, (p->>'obligation_id')::uuid, false);
    if v_ob.campus_id is not null and v_ob.campus_id is distinct from v_campus then raise exception 'the finding campus must match the obligation campus' using errcode = '22023'; end if;
  end if;
  insert into public.cmp_findings (tenant_id, finding_no, kind, severity, title, description, campus_id, department, standard_id, obligation_id, assessment_id, item_id, owner_user_id, due_on, raised_by, idempotency_key)
  values (p_tenant_id, private.cmp_no(p_tenant_id, 'FN', 'cmp_findings', 'finding_no'), p->>'kind', p->>'severity', p->>'title', private.cmp_txt(p->>'description'), v_campus, p->>'department', nullif(p->>'standard_id', '')::uuid, nullif(p->>'obligation_id', '')::uuid,
    coalesce(nullif(p->>'assessment_id', '')::uuid, v_item.assessment_id), nullif(p->>'item_id', '')::uuid, nullif(p->>'owner_user_id', '')::uuid, nullif(p->>'due_on', '')::date, p_actor_id, p_idempotency_key) returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.created', v_campus, 'cmp_finding', f.id, jsonb_build_object('no', f.finding_no, 'severity', f.severity));
  perform private.cmp_note(p_tenant_id, f.owner_user_id, 'A compliance finding was assigned to you');
  perform private.cmp_event(p_tenant_id, 'compliance.finding.raised', f.id, 'cmp-fn-new-' || f.id::text);
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
end $$;
create function public.cmp_findings_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.c desc) from (select to_jsonb(f) - 'tenant_id' - 'idempotency_key' j, f.created_at c from public.cmp_findings f where f.tenant_id = p_tenant_id
    and (nullif(p->>'status', '') is null or f.status = p->>'status') and (nullif(p->>'severity', '') is null or f.severity = p->>'severity') and (nullif(p->>'campus_id', '') is null or f.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'kind', '') is null or f.kind = p->>'kind')
    and private.cmp_f_vis(p_tenant_id, p_actor_id, f) limit least(coalesce((p->>'limit')::integer, 100), 300)) x), '[]'::jsonb);
end $$;
create function public.cmp_finding_get_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.cmp_findings;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, false);
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('root_causes', coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' order by r.created_at) from public.cmp_root_causes r where r.tenant_id = f.tenant_id and r.finding_id = f.id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' order by a.created_at) from public.cmp_actions a where a.tenant_id = f.tenant_id and a.finding_id = f.id), '[]'::jsonb),
    'evidence', coalesce((select jsonb_agg(jsonb_build_object('evidence_id', e.id, 'evidence_no', e.evidence_no, 'status', e.status)) from public.cmp_evidence_links l join public.cmp_evidence e on e.tenant_id = l.tenant_id and e.id = l.evidence_id where l.tenant_id = f.tenant_id and l.finding_id = f.id and private.cmp_ev_vis(p_tenant_id, p_actor_id, e)), '[]'::jsonb));
end $$;
create function public.cmp_finding_update_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings; v_owner uuid;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'finding_write');
  if f.status = 'closed' then raise exception 'a closed finding is kept as it was; reopen it with a reason' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> f.version then raise exception 'this finding changed; reload it' using errcode = 'P0409'; end if;
  v_owner := case when p ? 'owner_user_id' then nullif(p->>'owner_user_id', '')::uuid else f.owner_user_id end;
  if p ? 'owner_user_id' then perform private.cmp_owner_ok(p_tenant_id, v_owner, f.campus_id); end if;
  update public.cmp_findings set severity = coalesce(p->>'severity', severity), title = coalesce(p->>'title', title), description = case when p ? 'description' then private.cmp_txt(p->>'description') else description end,
    owner_user_id = v_owner, due_on = case when p ? 'due_on' then nullif(p->>'due_on', '')::date else due_on end, status = case when f.status = 'open' and coalesce(p->>'status', '') = 'in_progress' then 'in_progress' else status end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.updated', f.campus_id, 'cmp_finding', f.id, '{}'::jsonb);
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
end $$;
create function public.cmp_root_cause_add_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings; r public.cmp_root_causes;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'finding_write');
  if f.status = 'closed' then raise exception 'the finding is closed' using errcode = 'P0409'; end if;
  insert into public.cmp_root_causes (tenant_id, finding_id, method, body, recorded_by) values (p_tenant_id, f.id, p->>'method', private.cmp_txt(p->>'body'), p_actor_id) returning * into r;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.root_cause', f.campus_id, 'cmp_finding', f.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
create function private.cmp_esc(p_tenant uuid, p_campus uuid, p_title text, p_level integer) returns void language plpgsql volatile security definer set search_path = '' as $$
declare u record;
begin
  for u in select distinct d.user_id from public.cmp_duties d where d.tenant_id = p_tenant and d.status = 'active' and (d.expires_at is null or d.expires_at > now())
    and d.role = any (case when p_level >= 2 then array['compliance_admin', 'signatory'] else array['accreditation_coordinator', 'campus_coordinator'] end) and (d.campus_id is null or d.campus_id = p_campus or p_campus is null) loop
    perform private.cmp_note(p_tenant, u.user_id, p_title);
  end loop;
end $$;
create function public.cmp_finding_escalate_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'finding_write');
  if f.status = 'closed' then raise exception 'the finding is closed' using errcode = 'P0409'; end if;
  if f.escalation_level >= 3 then raise exception 'already at the highest escalation level' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_findings set escalation_level = escalation_level + 1, escalated_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.escalated', f.campus_id, 'cmp_finding', f.id, jsonb_build_object('level', f.escalation_level, 'reason', left(p_reason, 200)));
  perform private.cmp_esc(p_tenant_id, f.campus_id, 'A compliance finding was escalated', f.escalation_level);
  perform private.cmp_event(p_tenant_id, 'compliance.finding.escalated', f.id, 'cmp-fn-esc-' || f.id::text || '-' || f.escalation_level::text);
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
end $$;
-- A finding closes only when every action is verified or cancelled, and not by the person who owns it.
create function public.cmp_finding_close_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p_note text, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_verify');
  if f.status = 'closed' then raise exception 'already closed' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> f.version then raise exception 'this finding changed; reload it' using errcode = 'P0409'; end if;
  if p_actor_id = f.owner_user_id then return private.cmp_denied(p_tenant_id, p_actor_id, f.campus_id, 'self_closure', 'cmp_finding', f.id); end if;
  if f.kind <> 'observation' and not exists (select 1 from public.cmp_actions a where a.tenant_id = p_tenant_id and a.finding_id = f.id and a.status = 'verified') then raise exception 'a verified corrective action is needed before closing' using errcode = 'P0409'; end if;
  if exists (select 1 from public.cmp_actions a where a.tenant_id = p_tenant_id and a.finding_id = f.id and a.status not in ('verified', 'cancelled', 'ineffective')) then raise exception 'actions are still open' using errcode = 'P0409'; end if;
  if exists (select 1 from public.cmp_actions a where a.tenant_id = p_tenant_id and a.finding_id = f.id and a.status = 'ineffective') and not exists (select 1 from public.cmp_actions a where a.tenant_id = p_tenant_id and a.finding_id = f.id and a.status = 'verified' and a.created_at > (select max(i.created_at) from public.cmp_actions i where i.tenant_id = p_tenant_id and i.finding_id = f.id and i.status = 'ineffective')) and f.kind <> 'observation' then raise exception 'an ineffective action needs a new corrective action' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a closure note is required' using errcode = '22023'; end if;
  update public.cmp_findings set status = 'closed', closed_by = p_actor_id, closed_at = now(), closure_note = private.cmp_txt(p_note), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.closed', f.campus_id, 'cmp_finding', f.id, '{}'::jsonb);
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
end $$;
create function public.cmp_finding_reopen_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_verify');
  if f.status <> 'closed' then raise exception 'only a closed finding can be reopened' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_findings set status = 'open', closed_by = null, closed_at = null, closure_note = null, reopened_count = reopened_count + 1, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id returning * into f;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'finding.reopened', f.campus_id, 'cmp_finding', f.id, jsonb_build_object('reason', left(p_reason, 200), 'closed_by', f.closed_by));
  return to_jsonb(f) - 'tenant_id' - 'idempotency_key';
end $$;
create function private.cmp_ac_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_actions language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings;
begin
  if p_lock then select * into a from public.cmp_actions where tenant_id = p_tenant and id = p_id for update; else select * into a from public.cmp_actions where tenant_id = p_tenant and id = p_id; end if;
  if not found then raise exception 'action not found' using errcode = 'P0404'; end if;
  select * into f from public.cmp_findings where tenant_id = p_tenant and id = a.finding_id;
  if not private.cmp_f_vis(p_tenant, p_user, f) then raise exception 'action not found' using errcode = 'P0404'; end if;
  return a;
end $$;
create function public.cmp_action_create_v1(p_tenant_id uuid, p_actor_id uuid, p_finding_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.cmp_findings; a public.cmp_actions;
begin
  f := private.cmp_f_get(p_tenant_id, p_actor_id, p_finding_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_write');
  if f.status = 'closed' then raise exception 'the finding is closed' using errcode = 'P0409'; end if;
  perform private.cmp_owner_ok(p_tenant_id, (p->>'owner_user_id')::uuid, f.campus_id);
  perform private.cmp_dept_ok(p_tenant_id, p->>'department');
  insert into public.cmp_actions (tenant_id, action_no, finding_id, kind, title, description, owner_user_id, department, target_on, created_by)
  values (p_tenant_id, private.cmp_no(p_tenant_id, 'CA', 'cmp_actions', 'action_no'), f.id, p->>'kind', p->>'title', private.cmp_txt(p->>'description'), (p->>'owner_user_id')::uuid, p->>'department', (p->>'target_on')::date, p_actor_id) returning * into a;
  if f.status = 'open' then update public.cmp_findings set status = 'in_progress', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id; end if;
  insert into public.cmp_action_updates (tenant_id, action_id, kind, percent, note, actor_user_id) values (p_tenant_id, a.id, 'progress', 0, 'planned', p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.created', f.campus_id, 'cmp_action', a.id, jsonb_build_object('kind', a.kind));
  perform private.cmp_note(p_tenant_id, a.owner_user_id, 'A corrective action was assigned to you');
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.cmp_actions_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.d) from (select to_jsonb(a) - 'tenant_id' || jsonb_build_object('overdue', a.status in ('planned', 'in_progress') and a.target_on < private.cmp_today()) j, a.target_on d from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id
    where a.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or a.status = p->>'status') and (nullif(p->>'finding_id', '') is null or a.finding_id = (p->>'finding_id')::uuid) and (nullif(p->>'mine', '') is null or a.owner_user_id = p_actor_id)
      and private.cmp_f_vis(p_tenant_id, p_actor_id, f) limit least(coalesce((p->>'limit')::integer, 100), 300)) x), '[]'::jsonb);
end $$;
create function public.cmp_action_get_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.cmp_actions;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, false);
  return to_jsonb(a) - 'tenant_id' || jsonb_build_object('updates', coalesce((select jsonb_agg(to_jsonb(u) - 'tenant_id' order by u.created_at) from public.cmp_action_updates u where u.tenant_id = a.tenant_id and u.action_id = a.id), '[]'::jsonb));
end $$;
-- Only the action owner (or a coordinator) reports progress; progress never completes an action by itself.
create function public.cmp_action_progress_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid, p_percent integer, p_note text default null, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, true);
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and id = a.finding_id;
  if not (a.owner_user_id = p_actor_id or private.cmp_can(p_tenant_id, p_actor_id, f.campus_id, 'action_write')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.status not in ('planned', 'in_progress') then raise exception 'the action is %', a.status using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'this action changed; reload it' using errcode = 'P0409'; end if;
  if p_percent is null or p_percent < 0 or p_percent > 99 then raise exception 'progress is 0 to 99; complete the action to reach 100' using errcode = '22023'; end if;
  update public.cmp_actions set status = 'in_progress', percent = p_percent, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  insert into public.cmp_action_updates (tenant_id, action_id, kind, percent, note, actor_user_id) values (p_tenant_id, a.id, 'progress', p_percent, private.cmp_txt(p_note), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.progress', f.campus_id, 'cmp_action', a.id, jsonb_build_object('percent', p_percent));
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.cmp_action_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid, p_note text, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, true);
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and id = a.finding_id for update;
  if not (a.owner_user_id = p_actor_id or private.cmp_can(p_tenant_id, p_actor_id, f.campus_id, 'action_write')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.status not in ('planned', 'in_progress') then raise exception 'the action is %', a.status using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'this action changed; reload it' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'say what was done' using errcode = '22023'; end if;
  update public.cmp_actions set status = 'completed', percent = 100, completed_by = p_actor_id, completed_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  update public.cmp_findings set status = 'verification', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id and status in ('open', 'in_progress');
  insert into public.cmp_action_updates (tenant_id, action_id, kind, percent, note, actor_user_id) values (p_tenant_id, a.id, 'completion', 100, private.cmp_txt(p_note), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.completed', f.campus_id, 'cmp_action', a.id, '{}'::jsonb);
  perform private.cmp_esc(p_tenant_id, f.campus_id, 'A corrective action is ready to verify', 1);
  perform private.cmp_event(p_tenant_id, 'compliance.action.completed', a.id, 'cmp-ca-done-' || a.id::text);
  return to_jsonb(a) - 'tenant_id';
end $$;
-- Maker-checker: the owner and the person who marked it done cannot verify it. The effectiveness review is a separate judgement.
create function public.cmp_action_verify_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings; v_eff text := p->>'effectiveness'; v_to text;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, true);
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and id = a.finding_id for update;
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_verify');
  if a.status <> 'completed' then raise exception 'only a completed action can be verified' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'this action changed; reload it' using errcode = 'P0409'; end if;
  if p_actor_id in (a.owner_user_id, a.completed_by, a.created_by) then return private.cmp_denied(p_tenant_id, p_actor_id, f.campus_id, 'self_verification', 'cmp_action', a.id); end if;
  if v_eff not in ('effective', 'partially_effective', 'ineffective') then raise exception 'record whether the action was effective' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p->>'note', ''))) < 5 then raise exception 'a verification note is required' using errcode = '22023'; end if;
  v_to := case when v_eff = 'ineffective' then 'ineffective' else 'verified' end;
  update public.cmp_actions set status = v_to, effectiveness = v_eff, verified_by = p_actor_id, verified_at = now(), verification_note = private.cmp_txt(p->>'note'), effectiveness_review_on = nullif(p->>'effectiveness_review_on', '')::date, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  insert into public.cmp_action_updates (tenant_id, action_id, kind, note, actor_user_id) values (p_tenant_id, a.id, 'verification', v_eff, p_actor_id);
  if v_to = 'ineffective' then update public.cmp_findings set status = 'in_progress', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id and status = 'verification'; end if;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.verified', f.campus_id, 'cmp_action', a.id, jsonb_build_object('effectiveness', v_eff));
  perform private.cmp_note(p_tenant_id, a.owner_user_id, 'A corrective action was reviewed');
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.cmp_action_extend_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid, p_target_on date, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, true);
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and id = a.finding_id;
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_write');
  if a.status not in ('planned', 'in_progress') then raise exception 'the action is %', a.status using errcode = 'P0409'; end if;
  if p_target_on is null or p_target_on <= a.target_on then raise exception 'the new target must be later' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_actions set target_on = p_target_on, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  insert into public.cmp_action_updates (tenant_id, action_id, kind, note, actor_user_id) values (p_tenant_id, a.id, 'extension', left(private.cmp_txt(p_reason), 400), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.extended', f.campus_id, 'cmp_action', a.id, jsonb_build_object('target', p_target_on));
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.cmp_action_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_action_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.cmp_actions; f public.cmp_findings;
begin
  a := private.cmp_ac_get(p_tenant_id, p_actor_id, p_action_id, true);
  select * into f from public.cmp_findings where tenant_id = p_tenant_id and id = a.finding_id;
  perform private.cmp_need(p_tenant_id, p_actor_id, f.campus_id, 'action_verify');
  if a.status not in ('planned', 'in_progress') then raise exception 'the action is %', a.status using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.cmp_actions set status = 'cancelled', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  insert into public.cmp_action_updates (tenant_id, action_id, kind, note, actor_user_id) values (p_tenant_id, a.id, 'cancellation', left(private.cmp_txt(p_reason), 400), p_actor_id);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'action.cancelled', f.campus_id, 'cmp_action', a.id, '{}'::jsonb);
  return to_jsonb(a) - 'tenant_id';
end $$;

-- ===========================================================================
-- 9. Risk register (versioned; the rating is arithmetic on recorded scores, never a legal conclusion)
-- ===========================================================================
create function private.cmp_r_vis(p_tenant uuid, p_user uuid, r public.cmp_risks) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.cmp_staff(p_tenant, p_user) and (case when r.campus_id is null then private.cmp_duty_any(p_tenant, p_user, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin'])
      else private.cmp_can(p_tenant, p_user, r.campus_id, 'view') end or (r.owner_user_id = p_user and private.cmp_covers(p_tenant, p_user, r.campus_id))), false)
$$;
create function private.cmp_r_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.cmp_risks language plpgsql volatile security definer set search_path = '' as $$
declare r public.cmp_risks;
begin
  if p_lock then select * into r from public.cmp_risks where tenant_id = p_tenant and id = p_id for update; else select * into r from public.cmp_risks where tenant_id = p_tenant and id = p_id; end if;
  if not found or not private.cmp_r_vis(p_tenant, p_user, r) then raise exception 'risk not found' using errcode = 'P0404'; end if;
  return r;
end $$;
create function private.cmp_rj(r public.cmp_risks) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(r) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('band', case when r.rating >= 15 then 'high' when r.rating >= 8 then 'medium' else 'low' end, 'legal_conclusion', false)
$$;
create function private.cmp_risk_snap(r public.cmp_risks, p_actor uuid, p_note text) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.cmp_risk_versions (tenant_id, risk_id, version, status, likelihood, impact, residual_likelihood, residual_impact, mitigation, owner_user_id, review_on, note, actor_user_id) values (r.tenant_id, r.id, r.version, r.status, r.likelihood, r.impact, r.residual_likelihood, r.residual_impact, r.mitigation, r.owner_user_id, r.review_on, left(p_note, 300), p_actor)
$$;
create function public.cmp_risk_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.cmp_risks; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  perform private.cmp_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('cmp_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into r from public.cmp_risks where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if not private.cmp_r_vis(p_tenant_id, p_actor_id, r) then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return private.cmp_rj(r);
  end if;
  perform private.cmp_need(p_tenant_id, p_actor_id, v_campus, 'risk_write');
  perform private.cmp_campus_ok(p_tenant_id, v_campus);
  perform private.cmp_owner_ok(p_tenant_id, (p->>'owner_user_id')::uuid, v_campus);
  insert into public.cmp_risks (tenant_id, risk_no, title, category, description, campus_id, owner_user_id, likelihood, impact, residual_likelihood, residual_impact, mitigation, review_on, idempotency_key, created_by)
  values (p_tenant_id, private.cmp_no(p_tenant_id, 'RK', 'cmp_risks', 'risk_no'), p->>'title', p->>'category', private.cmp_txt(p->>'description'), v_campus, (p->>'owner_user_id')::uuid, (p->>'likelihood')::integer, (p->>'impact')::integer, nullif(p->>'residual_likelihood', '')::integer, nullif(p->>'residual_impact', '')::integer,
    private.cmp_txt(p->>'mitigation'), nullif(p->>'review_on', '')::date, p_idempotency_key, p_actor_id) returning * into r;
  perform private.cmp_risk_snap(r, p_actor_id, 'created');
  perform private.cmp_log(p_tenant_id, p_actor_id, 'risk.created', v_campus, 'cmp_risk', r.id, jsonb_build_object('no', r.risk_no, 'rating', r.rating));
  return private.cmp_rj(r);
end $$;
create function public.cmp_risks_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.rt desc) from (select private.cmp_rj(r) j, r.rating rt from public.cmp_risks r where r.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or r.status = p->>'status') and (nullif(p->>'campus_id', '') is null or r.campus_id = (p->>'campus_id')::uuid)
    and (nullif(p->>'category', '') is null or r.category = p->>'category') and private.cmp_r_vis(p_tenant_id, p_actor_id, r) limit least(coalesce((p->>'limit')::integer, 100), 300)) x), '[]'::jsonb);
end $$;
create function public.cmp_risk_get_v1(p_tenant_id uuid, p_actor_id uuid, p_risk_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.cmp_risks;
begin
  r := private.cmp_r_get(p_tenant_id, p_actor_id, p_risk_id, false);
  return private.cmp_rj(r) || jsonb_build_object('versions', coalesce((select jsonb_agg(to_jsonb(v) - 'tenant_id' order by v.version) from public.cmp_risk_versions v where v.tenant_id = r.tenant_id and v.risk_id = r.id), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'finding_id', l.finding_id, 'obligation_id', l.obligation_id)) from public.cmp_risk_links l where l.tenant_id = r.tenant_id and l.risk_id = r.id), '[]'::jsonb));
end $$;
create function public.cmp_risk_update_v1(p_tenant_id uuid, p_actor_id uuid, p_risk_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.cmp_risks; v_owner uuid;
begin
  r := private.cmp_r_get(p_tenant_id, p_actor_id, p_risk_id, true);
  if not (private.cmp_can(p_tenant_id, p_actor_id, r.campus_id, 'risk_write') or (r.owner_user_id = p_actor_id and private.cmp_covers(p_tenant_id, p_actor_id, r.campus_id))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.status = 'closed' then raise exception 'a closed risk is kept as it was' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> r.version then raise exception 'this risk changed; reload it' using errcode = 'P0409'; end if;
  v_owner := coalesce(nullif(p->>'owner_user_id', '')::uuid, r.owner_user_id);
  if v_owner <> r.owner_user_id then
    if not private.cmp_can(p_tenant_id, p_actor_id, r.campus_id, 'risk_write') and r.owner_user_id <> p_actor_id then raise exception 'not allowed' using errcode = '42501'; end if;
    perform private.cmp_owner_ok(p_tenant_id, v_owner, r.campus_id);
  end if;
  if p->>'status' = 'accepted' then return private.cmp_denied(p_tenant_id, p_actor_id, r.campus_id, 'use_decide_to_accept', 'cmp_risk', r.id); end if;
  update public.cmp_risks set title = coalesce(p->>'title', title), description = case when p ? 'description' then private.cmp_txt(p->>'description') else description end, likelihood = coalesce((p->>'likelihood')::integer, likelihood), impact = coalesce((p->>'impact')::integer, impact),
    residual_likelihood = case when p ? 'residual_likelihood' then nullif(p->>'residual_likelihood', '')::integer else residual_likelihood end, residual_impact = case when p ? 'residual_impact' then nullif(p->>'residual_impact', '')::integer else residual_impact end,
    mitigation = case when p ? 'mitigation' then private.cmp_txt(p->>'mitigation') else mitigation end, review_on = case when p ? 'review_on' then nullif(p->>'review_on', '')::date else review_on end, owner_user_id = v_owner,
    status = coalesce(nullif(p->>'status', ''), status), decided_by = null, decided_at = null, version = version + 1 where tenant_id = p_tenant_id and id = r.id returning * into r;
  perform private.cmp_risk_snap(r, p_actor_id, coalesce(p->>'note', 'updated'));
  perform private.cmp_log(p_tenant_id, p_actor_id, 'risk.updated', r.campus_id, 'cmp_risk', r.id, jsonb_build_object('version', r.version, 'rating', r.rating));
  return private.cmp_rj(r);
end $$;
-- Accepting or closing a risk is a decision by an accountable person who is not the risk owner.
create function public.cmp_risk_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_risk_id uuid, p_decision text, p_note text, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.cmp_risks;
begin
  r := private.cmp_r_get(p_tenant_id, p_actor_id, p_risk_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, r.campus_id, 'risk_decide');
  if p_decision not in ('accepted', 'closed') then raise exception 'unknown decision' using errcode = '22023'; end if;
  if r.status = 'closed' then raise exception 'already closed' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> r.version then raise exception 'this risk changed; reload it' using errcode = 'P0409'; end if;
  if p_actor_id in (r.owner_user_id, r.created_by) then return private.cmp_denied(p_tenant_id, p_actor_id, r.campus_id, 'self_decision', 'cmp_risk', r.id); end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_decision = 'accepted' and r.residual_rating is null then raise exception 'record the residual rating before accepting a risk' using errcode = 'P0409'; end if;
  update public.cmp_risks set status = p_decision, decided_by = p_actor_id, decided_at = now(), version = version + 1 where tenant_id = p_tenant_id and id = r.id returning * into r;
  perform private.cmp_risk_snap(r, p_actor_id, p_note);
  perform private.cmp_log(p_tenant_id, p_actor_id, 'risk.' || p_decision, r.campus_id, 'cmp_risk', r.id, '{}'::jsonb);
  return private.cmp_rj(r);
end $$;
create function public.cmp_risk_link_v1(p_tenant_id uuid, p_actor_id uuid, p_risk_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.cmp_risks; l public.cmp_risk_links; f public.cmp_findings; o public.cmp_obligations;
begin
  r := private.cmp_r_get(p_tenant_id, p_actor_id, p_risk_id, true);
  perform private.cmp_need(p_tenant_id, p_actor_id, r.campus_id, 'risk_write');
  if nullif(p->>'finding_id', '')::uuid is not null then
    f := private.cmp_f_get(p_tenant_id, p_actor_id, (p->>'finding_id')::uuid, false);
    if r.campus_id is not null and f.campus_id is distinct from r.campus_id then return private.cmp_denied(p_tenant_id, p_actor_id, r.campus_id, 'cross_campus_link', 'cmp_risk', r.id); end if;
  elsif nullif(p->>'obligation_id', '')::uuid is not null then
    o := private.cmp_obl_get(p_tenant_id, p_actor_id, (p->>'obligation_id')::uuid, false);
    if r.campus_id is not null and o.campus_id is not null and o.campus_id <> r.campus_id then return private.cmp_denied(p_tenant_id, p_actor_id, r.campus_id, 'cross_campus_link', 'cmp_risk', r.id); end if;
  else raise exception 'name a finding or an obligation' using errcode = '22023'; end if;
  insert into public.cmp_risk_links (tenant_id, risk_id, finding_id, obligation_id, linked_by) values (p_tenant_id, r.id, nullif(p->>'finding_id', '')::uuid, nullif(p->>'obligation_id', '')::uuid, p_actor_id) returning * into l;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'risk.linked', r.campus_id, 'cmp_risk', r.id, '{}'::jsonb);
  return to_jsonb(l) - 'tenant_id';
exception when unique_violation then raise exception 'already linked' using errcode = '23505';
end $$;

-- ===========================================================================
-- 10. Calendar, cross-module sources, dashboard, reports, audit
-- ===========================================================================
create function public.cmp_calendar_v1(p_tenant_id uuid, p_actor_id uuid, p_from date, p_to date, p_campus_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.cmp_today();
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'choose a range of up to 400 days' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('date', x.d, 'kind', x.k, 'ref_id', x.r, 'title', x.t, 'campus_id', x.c, 'overdue', x.d < v_today and x.open) order by x.d, x.k) from (
    select o.next_due_on d, 'obligation_due' k, o.id r, o.title t, o.campus_id c, (o.status <> 'not_applicable') open from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.next_due_on between p_from and p_to and private.cmp_obl_vis(p_tenant_id, p_actor_id, o)
    union all select o.expires_on, 'obligation_expiry', o.id, o.title, o.campus_id, true from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.expires_on between p_from and p_to and private.cmp_obl_vis(p_tenant_id, p_actor_id, o)
    union all select o.renewal_due_on, 'renewal', o.id, o.title, o.campus_id, true from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.renewal_due_on between p_from and p_to and private.cmp_obl_vis(p_tenant_id, p_actor_id, o)
    union all select s.due_on, 'submission_milestone', s.id, s.milestone, o.campus_id, s.status in ('preparing', 'ready_to_submit') from public.cmp_submissions s join public.cmp_obligations o on o.tenant_id = s.tenant_id and o.id = s.obligation_id where s.tenant_id = p_tenant_id and s.due_on between p_from and p_to and private.cmp_obl_vis(p_tenant_id, p_actor_id, o)
    union all select e.valid_to, 'evidence_expiry', e.id, e.title, e.campus_id, e.status = 'approved' from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.valid_to between p_from and p_to and e.status in ('approved', 'expired') and private.cmp_ev_vis(p_tenant_id, p_actor_id, e)
    union all select a.due_on, 'assessment_due', a.id, a.title, a.campus_id, a.status in ('draft', 'open') from public.cmp_assessments a where a.tenant_id = p_tenant_id and a.due_on between p_from and p_to and private.cmp_as_vis(p_tenant_id, p_actor_id, a)
    union all select s.next_run_on, 'assessment_scheduled', s.id, 'Scheduled assessment', s.campus_id, false from public.cmp_schedules s where s.tenant_id = p_tenant_id and s.active and s.next_run_on between p_from and p_to and private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'internal_auditor']) and (s.campus_id is null or private.cmp_covers(p_tenant_id, p_actor_id, s.campus_id))
    union all select a.target_on, 'action_deadline', a.id, a.title, f.campus_id, a.status in ('planned', 'in_progress') from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and a.target_on between p_from and p_to and private.cmp_f_vis(p_tenant_id, p_actor_id, f)
    union all select f.due_on, 'finding_due', f.id, f.title, f.campus_id, f.status <> 'closed' from public.cmp_findings f where f.tenant_id = p_tenant_id and f.due_on between p_from and p_to and private.cmp_f_vis(p_tenant_id, p_actor_id, f)
    union all select r.review_on, 'risk_review', r.id, r.title, r.campus_id, r.status in ('open', 'mitigating') from public.cmp_risks r where r.tenant_id = p_tenant_id and r.review_on between p_from and p_to and private.cmp_r_vis(p_tenant_id, p_actor_id, r)
    union all select a.valid_until, 'framework_renewal', a.id, f.name, a.campus_id, a.status in ('adopted', 'renewal_due') from public.cmp_adoptions a join public.cmp_frameworks f on f.tenant_id = a.tenant_id and f.id = a.framework_id
      where a.tenant_id = p_tenant_id and a.valid_until between p_from and p_to and private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'signatory', 'trust_admin']) and (a.campus_id is null or private.cmp_covers(p_tenant_id, p_actor_id, a.campus_id))
  ) x where p_campus_id is null or x.c is null or x.c = p_campus_id), '[]'::jsonb);
end $$;
create function public.cmp_sources_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, null, 'sources');
  return jsonb_build_array(
    jsonb_build_object('module', 'M25', 'kind', 'document_reference', 'status', 'available', 'detail', 'Evidence may reference an active, school-owned document. M37 never copies the file; M25 enforces its own access.'),
    jsonb_build_object('module', 'M36', 'kind', 'aggregate_and_reference', 'status', 'available', 'detail', 'IT asset counts by campus and a validated asset reference.'),
    jsonb_build_object('module', 'M17', 'kind', 'aggregate_and_reference', 'status', 'available', 'detail', 'Fixed asset and vendor counts and validated references.'),
    jsonb_build_object('module', 'M23', 'kind', 'aggregate_and_reference', 'status', 'available', 'detail', 'Facilities request counts and validated location or request references.'),
    jsonb_build_object('module', 'M13', 'kind', 'aggregate', 'status', 'available', 'detail', 'Staff headcount by category. No names or personal fields.'),
    jsonb_build_object('module', 'M3', 'kind', 'aggregate', 'status', 'available', 'detail', 'Active student count only.'),
    jsonb_build_object('module', 'M34', 'kind', 'none', 'status', 'excluded', 'detail', 'Confidential safeguarding and special-education records are never exposed here. No contract exists for evidence from M34.'),
    jsonb_build_object('module', 'M5', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M8', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M10', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M11', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M12', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M22', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'),
    jsonb_build_object('module', 'M24', 'kind', 'none', 'status', 'no_contract', 'detail', 'No source contract; attach an approved document or a statement.'));
end $$;
-- Aggregates only: counts, never rows of people or private records. Each read is logged.
create function public.cmp_source_summary_v1(p_tenant_id uuid, p_actor_id uuid, p_module text, p_campus_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.cmp_need(p_tenant_id, p_actor_id, p_campus_id, 'sources');
  perform private.cmp_campus_ok(p_tenant_id, p_campus_id);
  if p_module = 'M36' then
    select jsonb_build_object('assets_total', coalesce(sum(n), 0), 'by_op_status', coalesce(jsonb_object_agg(s, n), '{}'::jsonb)) into v from (select a.op_status s, count(*) n from public.itm_assets a where a.tenant_id = p_tenant_id and (p_campus_id is null or a.campus_id = p_campus_id) group by a.op_status) x;
  elsif p_module = 'M17' then
    v := jsonb_build_object('fixed_assets', (select count(*) from public.fixed_assets a where a.tenant_id = p_tenant_id), 'vendors', (select count(*) from public.vendors a where a.tenant_id = p_tenant_id));
  elsif p_module = 'M23' then
    v := jsonb_build_object('locations', (select count(*) from public.fac_locations a where a.tenant_id = p_tenant_id and (p_campus_id is null or a.campus_id = p_campus_id)),
      'requests_by_status', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (select a.status s, count(*) n from public.fac_requests a where a.tenant_id = p_tenant_id and (p_campus_id is null or a.campus_id = p_campus_id) group by a.status) x));
  elsif p_module = 'M13' then
    v := jsonb_build_object('active_staff', (select count(*) from public.staff_profiles s where s.tenant_id = p_tenant_id and s.status = 'active'), 'by_category', (select coalesce(jsonb_object_agg(coalesce(c, 'unspecified'), n), '{}'::jsonb) from (select s.staff_category::text c, count(*) n from public.staff_profiles s where s.tenant_id = p_tenant_id and s.status = 'active' group by s.staff_category) x));
  elsif p_module = 'M3' then
    v := jsonb_build_object('active_students', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active'));
  elsif p_module = 'M34' then
    return private.cmp_denied(p_tenant_id, p_actor_id, p_campus_id, 'm34_excluded');
  else raise exception 'that module has no source contract here' using errcode = 'P0404'; end if;
  perform private.cmp_log(p_tenant_id, p_actor_id, 'source.summary_read', p_campus_id, 'source', null, jsonb_build_object('module', p_module));
  return jsonb_build_object('module', p_module, 'aggregate', v, 'campus_id', p_campus_id, 'private_records_included', false);
end $$;
create function private.cmp_cov(p_tenant uuid, p_version uuid, p_campus uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with recursive up(id, root) as (select s.id, s.id from public.cmp_standards s where s.tenant_id = p_tenant and s.version_id = p_version and s.parent_id is null
      union all select c.id, up.root from public.cmp_standards c join up on c.parent_id = up.id where c.tenant_id = p_tenant),
  leaf as (select s.* from public.cmp_standards s where s.tenant_id = p_tenant and s.version_id = p_version and not exists (select 1 from public.cmp_standards c where c.tenant_id = p_tenant and c.parent_id = s.id)),
  r as (select l.id, l.code, l.title, l.mandatory, (select d.code from public.cmp_standards d where d.tenant_id = p_tenant and d.id = up.root) domain_code,
      (select count(*) from public.cmp_std_reqs q where q.tenant_id = p_tenant and q.standard_id = l.id and q.mandatory) reqs,
      (select count(*) from public.cmp_std_reqs q where q.tenant_id = p_tenant and q.standard_id = l.id and q.mandatory and exists (select 1 from public.cmp_evidence_links k join public.cmp_evidence e on e.tenant_id = k.tenant_id and e.id = k.evidence_id
        where k.tenant_id = p_tenant and k.std_req_id = q.id and e.status = 'approved' and (e.valid_to is null or e.valid_to >= (now() at time zone 'Asia/Kolkata')::date) and (p_campus is null or e.campus_id is null or e.campus_id = p_campus)
          and (q.max_age_days is null or coalesce(e.valid_from, e.created_at::date) >= (now() at time zone 'Asia/Kolkata')::date - q.max_age_days))) met,
      exists (select 1 from public.cmp_evidence_links k join public.cmp_evidence e on e.tenant_id = k.tenant_id and e.id = k.evidence_id where k.tenant_id = p_tenant and k.standard_id = l.id and e.status = 'approved'
        and (e.valid_to is null or e.valid_to >= (now() at time zone 'Asia/Kolkata')::date) and (p_campus is null or e.campus_id is null or e.campus_id = p_campus)) any_ev
    from leaf l join up on up.id = l.id)
  select coalesce(jsonb_agg(jsonb_build_object('standard_id', r.id, 'code', r.code, 'title', r.title, 'mandatory', r.mandatory, 'domain', r.domain_code, 'requirements', r.reqs, 'requirements_met', r.met,
    'state', case when r.reqs > 0 and r.met = r.reqs then 'covered' when r.reqs > 0 and r.met > 0 then 'partial' when r.reqs = 0 and r.any_ev then 'covered' else 'gap' end) order by r.domain_code, r.code), '[]'::jsonb) from r
$$;
create function private.cmp_cov_sum(p_cov jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('items', count(*), 'covered', count(*) filter (where e->>'state' = 'covered'), 'partial', count(*) filter (where e->>'state' = 'partial'), 'gaps', count(*) filter (where e->>'state' = 'gap'),
    'mandatory_gaps', count(*) filter (where e->>'state' <> 'covered' and (e->>'mandatory')::boolean), 'coverage_pct', case when count(*) = 0 then null else round(100.0 * count(*) filter (where e->>'state' = 'covered') / count(*), 1) end)
  from jsonb_array_elements(p_cov) e
$$;
create function private.cmp_rep_ok(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.cmp_can(p_tenant, p_user, p_campus, 'report') $$;
create function public.cmp_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_out jsonb; v_days integer := least(coalesce((p->>'days')::integer, 30), 365); v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_today date := private.cmp_today(); v_ver uuid := nullif(p->>'version_id', '')::uuid; v_fw uuid := nullif(p->>'framework_id', '')::uuid;
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  -- An external assessor gets one narrow view of the framework granted, built from approved internal assessments and adoption facts only.
  if p_kind = 'external_summary' then
    if v_fw is null or not private.cmp_ext(p_tenant_id, p_actor_id, v_fw, null) then raise exception 'not allowed' using errcode = '42501'; end if;
    perform private.cmp_log(p_tenant_id, p_actor_id, 'report.external_summary', null, 'cmp_framework', v_fw, '{}'::jsonb);
    return jsonb_build_object('kind', p_kind, 'basis', 'internal_self_assessed', 'externally_verified', false, 'rows', coalesce((select jsonb_agg(jsonb_build_object('assessment_no', a.assessment_no, 'campus_id', a.campus_id, 'score_pct', a.score_pct, 'pass', a.pass, 'approved_at', a.approved_at) order by a.approved_at desc)
      from public.cmp_assessments a where a.tenant_id = p_tenant_id and a.framework_id = v_fw and a.status = 'approved' and private.cmp_ext(p_tenant_id, p_actor_id, v_fw, a.campus_id)), '[]'::jsonb));
  end if;
  if v_campus is not null then perform private.cmp_campus_ok(p_tenant_id, v_campus); end if;
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory', 'trust_admin']) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_campus is not null and not private.cmp_rep_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce((p->>'export')::boolean, false) then
    if not private.cmp_can(p_tenant_id, p_actor_id, v_campus, 'export') then return private.cmp_denied(p_tenant_id, p_actor_id, v_campus, 'export_not_permitted'); end if;
    perform private.cmp_log(p_tenant_id, p_actor_id, 'report.exported', v_campus, 'report', null, jsonb_build_object('kind', p_kind));
  end if;
  if p_kind = 'readiness' then
    select coalesce(jsonb_agg(row), '[]'::jsonb) into v_out from (select jsonb_build_object('adoption_id', a.id, 'framework', f.name, 'framework_code', f.code, 'version', v.version, 'campus_id', a.campus_id, 'adoption_status', a.status, 'valid_until', a.valid_until, 'coverage', private.cmp_cov_sum(private.cmp_cov(p_tenant_id, a.version_id, a.campus_id)),
        'latest_assessment', (select jsonb_build_object('assessment_no', x.assessment_no, 'score_pct', x.score_pct, 'pass', x.pass, 'status', x.status, 'approved_at', x.approved_at) from public.cmp_assessments x where x.tenant_id = p_tenant_id and x.framework_id = a.framework_id and x.campus_id is not distinct from a.campus_id and x.status in ('completed', 'approved') order by x.completed_at desc limit 1),
        'basis', 'internal_self_assessed', 'externally_verified', false,
        'external_statement', case when a.external_outcome is null then null else jsonb_build_object('outcome', a.external_outcome, 'reference', a.external_ref, 'recorded_at', a.external_recorded_at, 'verified_by_system', false) end) row
      from public.cmp_adoptions a join public.cmp_frameworks f on f.tenant_id = a.tenant_id and f.id = a.framework_id join public.cmp_versions v on v.tenant_id = a.tenant_id and v.id = a.version_id
      where a.tenant_id = p_tenant_id and a.status in ('adopted', 'renewal_due') and (v_campus is null or a.campus_id = v_campus) and private.cmp_rep_ok(p_tenant_id, p_actor_id, a.campus_id)) q;
  elsif p_kind in ('framework_completion', 'criterion_coverage') then
    if v_ver is null then raise exception 'name a framework version' using errcode = '22023'; end if;
    perform private.cmp_ver(p_tenant_id, v_ver);
    if not private.cmp_rep_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_out := private.cmp_cov(p_tenant_id, v_ver, v_campus);
    if p_kind = 'framework_completion' then
      select jsonb_build_object('overall', private.cmp_cov_sum(v_out), 'by_domain', coalesce(jsonb_agg(jsonb_build_object('domain', d, 'summary', private.cmp_cov_sum(g))), '[]'::jsonb)) into v_out from (select e->>'domain' d, jsonb_agg(e) g from jsonb_array_elements(v_out) e group by e->>'domain') z;
    end if;
  elsif p_kind = 'campus_status' then
    select coalesce(jsonb_agg(jsonb_build_object('campus_id', c, 'level', l, 'status', s, 'count', n)), '[]'::jsonb) into v_out from (select o.campus_id c, o.level l, private.cmp_obl_eff(o) s, count(*) n from public.cmp_obligations o where o.tenant_id = p_tenant_id and (v_campus is null or o.campus_id = v_campus) and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) and (o.campus_id is not null and private.cmp_rep_ok(p_tenant_id, p_actor_id, o.campus_id) or o.campus_id is null and private.cmp_rep_ok(p_tenant_id, p_actor_id, null)) group by 1, 2, 3) z;
  elsif p_kind = 'obligations_due' then
    select jsonb_build_object('overdue', coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'title', o.title, 'due', o.next_due_on, 'campus_id', o.campus_id) order by o.next_due_on) filter (where o.next_due_on < v_today), '[]'::jsonb),
      'upcoming', coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'title', o.title, 'due', o.next_due_on, 'campus_id', o.campus_id) order by o.next_due_on) filter (where o.next_due_on >= v_today), '[]'::jsonb), 'expired', coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'code', o.code, 'expires_on', o.expires_on)) filter (where o.expires_on < v_today), '[]'::jsonb), 'window_days', v_days) into v_out
      from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.status <> 'not_applicable' and (o.next_due_on <= v_today + v_days or o.expires_on < v_today) and (v_campus is null or o.campus_id = v_campus) and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) and private.cmp_rep_ok(p_tenant_id, p_actor_id, o.campus_id);
  elsif p_kind = 'evidence_gaps' then
    select jsonb_build_object('obligation_gaps', coalesce((select jsonb_agg(jsonb_build_object('obligation_id', o.id, 'code', o.code, 'gaps', private.cmp_obl_gaps(p_tenant_id, o.id))) from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.status <> 'not_applicable' and (v_campus is null or o.campus_id = v_campus)
        and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) and private.cmp_rep_ok(p_tenant_id, p_actor_id, o.campus_id) and jsonb_array_length(private.cmp_obl_gaps(p_tenant_id, o.id)) > 0), '[]'::jsonb),
      'expiring_evidence', coalesce((select jsonb_agg(jsonb_build_object('evidence_id', e.id, 'evidence_no', e.evidence_no, 'valid_to', e.valid_to, 'campus_id', e.campus_id) order by e.valid_to) from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status in ('approved', 'expired') and e.valid_to <= v_today + v_days and (v_campus is null or e.campus_id = v_campus)
        and private.cmp_ev_vis(p_tenant_id, p_actor_id, e) and private.cmp_rep_ok(p_tenant_id, p_actor_id, e.campus_id)), '[]'::jsonb), 'window_days', v_days) into v_out;
  elsif p_kind = 'assessment_performance' then
    select jsonb_build_object('by_status', coalesce(jsonb_object_agg(s, n), '{}'::jsonb), 'completed', coalesce((select jsonb_agg(jsonb_build_object('assessment_no', a.assessment_no, 'campus_id', a.campus_id, 'kind', a.kind, 'score_pct', a.score_pct, 'pass', a.pass, 'status', a.status, 'completed_at', a.completed_at) order by a.completed_at desc) from public.cmp_assessments a
        where a.tenant_id = p_tenant_id and a.status in ('completed', 'approved') and (v_campus is null or a.campus_id = v_campus) and private.cmp_as_vis(p_tenant_id, p_actor_id, a) and private.cmp_rep_ok(p_tenant_id, p_actor_id, a.campus_id)), '[]'::jsonb), 'basis', 'internal_self_assessed') into v_out
      from (select a.status s, count(*) n from public.cmp_assessments a where a.tenant_id = p_tenant_id and (v_campus is null or a.campus_id = v_campus) and private.cmp_as_vis(p_tenant_id, p_actor_id, a) and private.cmp_rep_ok(p_tenant_id, p_actor_id, a.campus_id) group by a.status) z;
  elsif p_kind = 'findings' then
    select coalesce(jsonb_agg(jsonb_build_object('severity', sv, 'status', st, 'count', n, 'overdue', od)), '[]'::jsonb) into v_out from (select f.severity sv, f.status st, count(*) n, count(*) filter (where f.status <> 'closed' and f.due_on < v_today) od from public.cmp_findings f where f.tenant_id = p_tenant_id and (v_campus is null or f.campus_id = v_campus)
      and private.cmp_f_vis(p_tenant_id, p_actor_id, f) and private.cmp_rep_ok(p_tenant_id, p_actor_id, f.campus_id) group by 1, 2) z;
  elsif p_kind = 'actions' then
    select jsonb_build_object('by_status', coalesce(jsonb_object_agg(s, n), '{}'::jsonb), 'overdue', coalesce(sum(od), 0), 'avg_days_to_verify', (select round(avg(extract(epoch from a.verified_at - a.created_at) / 86400)::numeric, 1) from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and a.verified_at is not null and (v_campus is null or f.campus_id = v_campus) and private.cmp_f_vis(p_tenant_id, p_actor_id, f) and private.cmp_rep_ok(p_tenant_id, p_actor_id, f.campus_id))) into v_out
      from (select a.status s, count(*) n, count(*) filter (where a.status in ('planned', 'in_progress') and a.target_on < v_today) od from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and (v_campus is null or f.campus_id = v_campus) and private.cmp_f_vis(p_tenant_id, p_actor_id, f) and private.cmp_rep_ok(p_tenant_id, p_actor_id, f.campus_id) group by a.status) z;
  elsif p_kind = 'risks' then
    select jsonb_build_object('by_band', coalesce((select jsonb_object_agg(b, n) from (select (private.cmp_rj(r)->>'band') b, count(*) n from public.cmp_risks r where r.tenant_id = p_tenant_id and r.status <> 'closed' and (v_campus is null or r.campus_id = v_campus) and private.cmp_r_vis(p_tenant_id, p_actor_id, r) and private.cmp_rep_ok(p_tenant_id, p_actor_id, r.campus_id) group by 1) y), '{}'::jsonb),
      'review_due', coalesce((select jsonb_agg(jsonb_build_object('risk_id', r.id, 'risk_no', r.risk_no, 'review_on', r.review_on) order by r.review_on) from public.cmp_risks r where r.tenant_id = p_tenant_id and r.status in ('open', 'mitigating') and r.review_on <= v_today + v_days and (v_campus is null or r.campus_id = v_campus) and private.cmp_r_vis(p_tenant_id, p_actor_id, r) and private.cmp_rep_ok(p_tenant_id, p_actor_id, r.campus_id)), '[]'::jsonb), 'legal_conclusions', false) into v_out;
  elsif p_kind = 'accountability' then
    select jsonb_build_object('departments', coalesce((select jsonb_agg(jsonb_build_object('department', d, 'obligations', ob, 'evidence', ev, 'open_findings', fn)) from (select coalesce(x.department, 'unassigned') d, count(*) filter (where x.k = 'o') ob, count(*) filter (where x.k = 'e') ev, count(*) filter (where x.k = 'f') fn from (
        select o.department, 'o' k from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.status <> 'not_applicable' and (v_campus is null or o.campus_id = v_campus) and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) and private.cmp_rep_ok(p_tenant_id, p_actor_id, o.campus_id)
        union all select e.department, 'e' from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status not in ('archived', 'replaced') and (v_campus is null or e.campus_id = v_campus) and private.cmp_ev_vis(p_tenant_id, p_actor_id, e) and private.cmp_rep_ok(p_tenant_id, p_actor_id, e.campus_id)
        union all select f.department, 'f' from public.cmp_findings f where f.tenant_id = p_tenant_id and f.status <> 'closed' and (v_campus is null or f.campus_id = v_campus) and private.cmp_f_vis(p_tenant_id, p_actor_id, f) and private.cmp_rep_ok(p_tenant_id, p_actor_id, f.campus_id)) x group by 1) y), '[]'::jsonb),
      'duty_holders', coalesce((select jsonb_agg(jsonb_build_object('role', d.role, 'campus_id', d.campus_id, 'department', d.department, 'user_id', d.user_id)) from public.cmp_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and (d.expires_at is null or d.expires_at > now()) and (v_campus is null or d.campus_id = v_campus or d.campus_id is null) and private.cmp_rep_ok(p_tenant_id, p_actor_id, d.campus_id)), '[]'::jsonb)) into v_out;
  elsif p_kind = 'trend' then
    select coalesce(jsonb_agg(jsonb_build_object('assessment_no', a.assessment_no, 'campus_id', a.campus_id, 'completed_at', a.completed_at, 'score_pct', a.score_pct, 'pass', a.pass) order by a.completed_at), '[]'::jsonb) into v_out from public.cmp_assessments a
      where a.tenant_id = p_tenant_id and a.status in ('completed', 'approved') and (v_fw is null or a.framework_id = v_fw) and (v_campus is null or a.campus_id = v_campus) and private.cmp_as_vis(p_tenant_id, p_actor_id, a) and private.cmp_rep_ok(p_tenant_id, p_actor_id, a.campus_id);
  else raise exception 'unknown report' using errcode = '22023'; end if;
  return jsonb_build_object('kind', p_kind, 'generated_at', now(), 'basis', 'internal_self_assessed', 'externally_verified', false, 'note_to_reader', 'These figures come from the school''s own records and decisions. They are not an accreditation, certification or regulator finding.', 'data', v_out);
end $$;
create function public.cmp_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.cmp_today();
begin
  if not private.cmp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('basis', 'internal_self_assessed', 'externally_verified', false,
    'obligations', (select coalesce(jsonb_object_agg(s, n), '{}'::jsonb) from (select private.cmp_obl_eff(o) s, count(*) n from public.cmp_obligations o where o.tenant_id = p_tenant_id and private.cmp_obl_vis(p_tenant_id, p_actor_id, o) group by 1) x),
    'evidence_pending_review', (select count(*) from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status = 'submitted' and private.cmp_ev_vis(p_tenant_id, p_actor_id, e) and private.cmp_can(p_tenant_id, p_actor_id, e.campus_id, 'evidence_review')),
    'evidence_expiring_30d', (select count(*) from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status = 'approved' and e.valid_to <= v_today + 30 and private.cmp_ev_vis(p_tenant_id, p_actor_id, e)),
    'open_findings', (select coalesce(jsonb_object_agg(sv, n), '{}'::jsonb) from (select f.severity sv, count(*) n from public.cmp_findings f where f.tenant_id = p_tenant_id and f.status <> 'closed' and private.cmp_f_vis(p_tenant_id, p_actor_id, f) group by 1) x),
    'overdue_actions', (select count(*) from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and a.status in ('planned', 'in_progress') and a.target_on < v_today and private.cmp_f_vis(p_tenant_id, p_actor_id, f)),
    'open_assessments', (select count(*) from public.cmp_assessments a where a.tenant_id = p_tenant_id and a.status in ('draft', 'open') and private.cmp_as_vis(p_tenant_id, p_actor_id, a)),
    'high_risks', (select count(*) from public.cmp_risks r where r.tenant_id = p_tenant_id and r.status in ('open', 'mitigating') and r.rating >= 15 and private.cmp_r_vis(p_tenant_id, p_actor_id, r)),
    'my', jsonb_build_object('assessment_items', (select count(*) from public.cmp_items i join public.cmp_assessments a on a.tenant_id = i.tenant_id and a.id = i.assessment_id where i.tenant_id = p_tenant_id and i.assigned_to = p_actor_id and i.status in ('pending', 'returned') and a.status = 'open'),
      'actions', (select count(*) from public.cmp_actions a where a.tenant_id = p_tenant_id and a.owner_user_id = p_actor_id and a.status in ('planned', 'in_progress')), 'evidence', (select count(*) from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.owner_user_id = p_actor_id and e.status in ('draft', 'rejected', 'expired'))),
    'duties', public.cmp_my_duties_v1(p_tenant_id, p_actor_id));
end $$;
create function public.cmp_audit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.cmp_duty_any(p_tenant_id, p_actor_id, array['compliance_admin', 'internal_auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' order by a.occurred_at desc) from (select * from public.cmp_audit x where x.tenant_id = p_tenant_id and private.cmp_can(p_tenant_id, p_actor_id, x.campus_id, 'audit_log')
      and (nullif(p->>'action', '') is null or x.action like (p->>'action') || '%') and (nullif(p->>'ref_type', '') is null or x.ref_type = p->>'ref_type') and (nullif(p->>'ref_id', '') is null or x.ref_id = (p->>'ref_id')::uuid)
      and (nullif(p->>'from', '') is null or x.occurred_at >= (p->>'from')::timestamptz) and (nullif(p->>'to', '') is null or x.occurred_at <= (p->>'to')::timestamptz) order by x.occurred_at desc limit least(coalesce((p->>'limit')::integer, 100), 500)) a), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 11. Daily sweep. Reminders are queued as M18 in-app notices (queued is not read); workflow engines see only opaque ids through domain events.
-- ===========================================================================
create function public.cmp_sweep_v1(p_tenant_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := private.cmp_today(); r record; n_ev integer := 0; n_ob integer := 0; n_ad integer := 0; n_as integer := 0; n_ac integer := 0; n_fn integer := 0; n_rk integer := 0; n_sc integer := 0; n_du integer := 0; v_lvl integer; asm public.cmp_assessments; v_next date;
begin
  perform pg_advisory_xact_lock(hashtext('cmp_sweep:' || p_tenant_id::text));
  -- evidence that has run past its validity stops counting
  for r in select * from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status = 'approved' and e.valid_to < v_today for update loop
    update public.cmp_evidence set status = 'expired', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = r.id;
    perform private.cmp_log(p_tenant_id, null, 'evidence.expired', r.campus_id, 'cmp_evidence', r.id, '{}'::jsonb);
    perform private.cmp_note(p_tenant_id, r.owner_user_id, 'Compliance evidence has expired');
    perform private.cmp_event(p_tenant_id, 'compliance.evidence.expired', r.id, 'cmp-ev-exp-' || r.id::text || '-' || r.current_version::text); n_ev := n_ev + 1;
  end loop;
  for r in select * from public.cmp_evidence e where e.tenant_id = p_tenant_id and e.status = 'approved' and e.valid_to between v_today and v_today + e.remind_days and e.last_reminded_on is distinct from v_today for update loop
    update public.cmp_evidence set last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id;
    perform private.cmp_note(p_tenant_id, r.owner_user_id, 'Compliance evidence expires soon'); n_ev := n_ev + 1;
  end loop;
  for r in select * from public.cmp_obligations o where o.tenant_id = p_tenant_id and o.status <> 'not_applicable' and o.last_reminded_on is distinct from v_today and (
      o.next_due_on <= v_today + o.remind_days or o.expires_on <= v_today + o.remind_days or o.renewal_due_on <= v_today + o.remind_days) for update loop
    update public.cmp_obligations set last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id;
    if r.owner_user_id is not null then perform private.cmp_note(p_tenant_id, r.owner_user_id, 'A compliance obligation is due'); else perform private.cmp_esc(p_tenant_id, r.campus_id, 'A compliance obligation is due', 1); end if;
    if r.next_due_on < v_today then perform private.cmp_esc(p_tenant_id, r.campus_id, 'A compliance obligation is overdue', 2); perform private.cmp_event(p_tenant_id, 'compliance.obligation.overdue', r.id, 'cmp-obl-od-' || r.id::text || '-' || v_today::text); end if;
    n_ob := n_ob + 1;
  end loop;
  for r in select * from public.cmp_adoptions a where a.tenant_id = p_tenant_id and a.status in ('adopted', 'renewal_due') and a.valid_until is not null for update loop
    if r.valid_until < v_today then
      update public.cmp_adoptions set status = 'lapsed' where tenant_id = p_tenant_id and id = r.id;
      perform private.cmp_log(p_tenant_id, null, 'adoption.lapsed', r.campus_id, 'cmp_adoption', r.id, '{}'::jsonb); perform private.cmp_esc(p_tenant_id, r.campus_id, 'A framework adoption has lapsed', 2);
      perform private.cmp_event(p_tenant_id, 'compliance.adoption.lapsed', r.id, 'cmp-ad-lapse-' || r.id::text); n_ad := n_ad + 1;
    elsif r.status = 'adopted' and r.valid_until - r.reminder_days <= v_today then
      update public.cmp_adoptions set status = 'renewal_due', last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id;
      perform private.cmp_esc(p_tenant_id, r.campus_id, 'A framework adoption is due for renewal', 1); perform private.cmp_event(p_tenant_id, 'compliance.adoption.renewal_due', r.id, 'cmp-ad-ren-' || r.id::text); n_ad := n_ad + 1;
    end if;
  end loop;
  for r in select * from public.cmp_assessments a where a.tenant_id = p_tenant_id and a.status in ('draft', 'open') and a.due_on < v_today and a.last_reminded_on is distinct from v_today for update loop
    update public.cmp_assessments set last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id;
    perform private.cmp_note(p_tenant_id, r.created_by, 'A compliance assessment is overdue'); n_as := n_as + 1;
  end loop;
  for r in select a.*, f.campus_id f_campus from public.cmp_actions a join public.cmp_findings f on f.tenant_id = a.tenant_id and f.id = a.finding_id where a.tenant_id = p_tenant_id and a.status in ('planned', 'in_progress') and a.target_on < v_today for update of a loop
    v_lvl := case when v_today - r.target_on > 30 then 3 when v_today - r.target_on > 14 then 2 when v_today - r.target_on > 7 then 1 else 0 end;
    if r.last_reminded_on is distinct from v_today then update public.cmp_actions set last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id; perform private.cmp_note(p_tenant_id, r.owner_user_id, 'A corrective action is overdue'); n_ac := n_ac + 1; end if;
    if v_lvl > r.escalation_level then
      update public.cmp_actions set escalation_level = v_lvl where tenant_id = p_tenant_id and id = r.id;
      insert into public.cmp_action_updates (tenant_id, action_id, kind, note, actor_user_id) values (p_tenant_id, r.id, 'escalation', 'automatic escalation level ' || v_lvl, null);
      perform private.cmp_esc(p_tenant_id, r.f_campus, 'A corrective action was escalated', v_lvl); perform private.cmp_event(p_tenant_id, 'compliance.action.escalated', r.id, 'cmp-ca-esc-' || r.id::text || '-' || v_lvl::text);
    end if;
  end loop;
  for r in select * from public.cmp_findings f where f.tenant_id = p_tenant_id and f.status <> 'closed' and f.due_on < v_today - 14 for update loop
    v_lvl := case when v_today - r.due_on > 30 then 2 else 1 end;
    if v_lvl > r.escalation_level then
      update public.cmp_findings set escalation_level = v_lvl, escalated_at = now(), version = version + 1 where tenant_id = p_tenant_id and id = r.id;
      perform private.cmp_log(p_tenant_id, null, 'finding.escalated', r.campus_id, 'cmp_finding', r.id, jsonb_build_object('level', v_lvl, 'auto', true));
      perform private.cmp_esc(p_tenant_id, r.campus_id, 'A compliance finding was escalated', v_lvl); perform private.cmp_event(p_tenant_id, 'compliance.finding.escalated', r.id, 'cmp-fn-esc-' || r.id::text || '-' || v_lvl::text); n_fn := n_fn + 1;
    end if;
  end loop;
  for r in select * from public.cmp_risks k where k.tenant_id = p_tenant_id and k.status in ('open', 'mitigating') and k.review_on <= v_today and k.last_reminded_on is distinct from v_today for update loop
    update public.cmp_risks set last_reminded_on = v_today where tenant_id = p_tenant_id and id = r.id;
    perform private.cmp_note(p_tenant_id, r.owner_user_id, 'A compliance risk is due for review'); n_rk := n_rk + 1;
  end loop;
  -- recurring assessments are created as drafts; a person opens them
  for r in select s.*, t.name tname from public.cmp_schedules s join public.cmp_templates t on t.tenant_id = s.tenant_id and t.id = s.template_id where s.tenant_id = p_tenant_id and s.active and t.status = 'active' and s.next_run_on <= v_today for update of s loop
    begin
      asm := private.cmp_build_assessment(p_tenant_id, r.created_by, r.template_id, jsonb_build_object('title', left(r.tname || ' ' || r.next_run_on::text, 150), 'campus_id', r.campus_id, 'department', r.department, 'due_on', r.next_run_on + r.due_after_days), null, r.id, r.next_run_on);
      perform private.cmp_log(p_tenant_id, null, 'assessment.scheduled_created', asm.campus_id, 'cmp_assessment', asm.id, '{}'::jsonb); perform private.cmp_esc(p_tenant_id, asm.campus_id, 'A scheduled assessment is ready to open', 1); n_sc := n_sc + 1;
    exception when unique_violation then null;
              when others then perform private.cmp_log(p_tenant_id, null, 'assessment.schedule_failed', r.campus_id, 'cmp_schedule', r.id, jsonb_build_object('state', sqlstate));
    end;
    v_next := case r.frequency when 'monthly' then r.next_run_on + interval '1 month' when 'quarterly' then r.next_run_on + interval '3 months' when 'half_yearly' then r.next_run_on + interval '6 months' else r.next_run_on + interval '1 year' end;
    while v_next <= v_today loop v_next := case r.frequency when 'monthly' then v_next + interval '1 month' when 'quarterly' then v_next + interval '3 months' when 'half_yearly' then v_next + interval '6 months' else v_next + interval '1 year' end; end loop;
    update public.cmp_schedules set next_run_on = v_next where tenant_id = p_tenant_id and id = r.id;
  end loop;
  for r in select * from public.cmp_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and d.expires_at <= now() for update loop
    update public.cmp_duties set status = 'ended', ended_at = now() where tenant_id = p_tenant_id and id = r.id;
    perform private.cmp_log(p_tenant_id, null, 'duty.expired', r.campus_id, 'cmp_duty', r.id, jsonb_build_object('role', r.role)); n_du := n_du + 1;
  end loop;
  return jsonb_build_object('evidence', n_ev, 'obligations', n_ob, 'adoptions', n_ad, 'assessments_overdue', n_as, 'actions', n_ac, 'findings_escalated', n_fn, 'risks', n_rk, 'scheduled_created', n_sc, 'duties_expired', n_du, 'notices_are_queued_not_delivered', true);
end $$;
create function public.cmp_sweep_all_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; n integer := 0;
begin
  for t in select distinct tenant_id from public.cmp_duties loop perform public.cmp_sweep_v1(t.tenant_id); n := n + 1; end loop;
  return jsonb_build_object('tenants', n);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.cmp_immutable() from public, anon, authenticated;
grant execute on function private.cmp_immutable() to service_role;
revoke all on function private.cmp_no_truncate() from public, anon, authenticated;
grant execute on function private.cmp_no_truncate() to service_role;
revoke all on function private.cmp_version_frozen() from public, anon, authenticated;
grant execute on function private.cmp_version_frozen() to service_role;
revoke all on function private.cmp_closed_guard() from public, anon, authenticated;
grant execute on function private.cmp_closed_guard() to service_role;
revoke all on function private.cmp_log(uuid,uuid,text,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.cmp_log(uuid,uuid,text,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.cmp_denied(uuid,uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function private.cmp_denied(uuid,uuid,uuid,text,text,uuid) to service_role;
revoke all on function private.cmp_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_role(uuid,uuid) to service_role;
revoke all on function private.cmp_staff(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_staff(uuid,uuid) to service_role;
revoke all on function private.cmp_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_is_admin(uuid,uuid) to service_role;
revoke all on function private.cmp_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_wide(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_wide(uuid,uuid) to service_role;
revoke all on function private.cmp_duty(uuid,uuid,text[],uuid) from public, anon, authenticated;
grant execute on function private.cmp_duty(uuid,uuid,text[],uuid) to service_role;
revoke all on function private.cmp_duty_any(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function private.cmp_duty_any(uuid,uuid,text[]) to service_role;
revoke all on function private.cmp_ext(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_ext(uuid,uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_idem(text) from public, anon, authenticated;
grant execute on function private.cmp_idem(text) to service_role;
revoke all on function private.cmp_today() from public, anon, authenticated;
grant execute on function private.cmp_today() to service_role;
revoke all on function private.cmp_txt(text) from public, anon, authenticated;
grant execute on function private.cmp_txt(text) to service_role;
revoke all on function private.cmp_no(uuid,text,text,text) from public, anon, authenticated;
grant execute on function private.cmp_no(uuid,text,text,text) to service_role;
revoke all on function private.cmp_dept_ok(uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_dept_ok(uuid,text) to service_role;
revoke all on function private.cmp_owner_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_owner_ok(uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_campus_ok(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_campus_ok(uuid,uuid) to service_role;
revoke all on function private.cmp_note(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_note(uuid,uuid,text) to service_role;
revoke all on function private.cmp_event(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_event(uuid,text,uuid,text) to service_role;
revoke all on function public.cmp_duty_assign_v1(uuid,uuid,uuid,text,uuid,timestamptz,text,uuid) from public, anon, authenticated;
grant execute on function public.cmp_duty_assign_v1(uuid,uuid,uuid,text,uuid,timestamptz,text,uuid) to service_role;
revoke all on function public.cmp_duty_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_duty_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_duty_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_duty_list_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_my_duties_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_my_duties_v1(uuid,uuid) to service_role;
revoke all on function private.cmp_fw(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_fw(uuid,uuid) to service_role;
revoke all on function private.cmp_ver(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_ver(uuid,uuid) to service_role;
revoke all on function private.cmp_fw_view(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_fw_view(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_framework_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_framework_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_frameworks_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_frameworks_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_framework_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_framework_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_framework_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_framework_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_version_create_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_version_create_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.cmp_draft(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_draft(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_version_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_version_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_standard_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_standard_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_standard_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_standard_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_standard_remove_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_standard_remove_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_std_req_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_std_req_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_std_req_remove_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_std_req_remove_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_score_level_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_score_level_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_scope_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_scope_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_version_submit_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_version_submit_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_version_publish_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_version_publish_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_version_return_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_version_return_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_version_retire_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_version_retire_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_version_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_version_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_applicability_v1(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.cmp_applicability_v1(uuid,uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.cmp_adopt_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_adopt_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_adoptions_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_adoptions_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_adoption_renew_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_adoption_renew_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_adoption_withdraw_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_adoption_withdraw_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_external_record_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_external_record_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.cmp_obl_vis(uuid,uuid,public.cmp_obligations) from public, anon, authenticated;
grant execute on function private.cmp_obl_vis(uuid,uuid,public.cmp_obligations) to service_role;
revoke all on function private.cmp_obl_eff(public.cmp_obligations) from public, anon, authenticated;
grant execute on function private.cmp_obl_eff(public.cmp_obligations) to service_role;
revoke all on function private.cmp_obl_gaps(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_obl_gaps(uuid,uuid) to service_role;
revoke all on function private.cmp_oj(public.cmp_obligations) from public, anon, authenticated;
grant execute on function private.cmp_oj(public.cmp_obligations) to service_role;
revoke all on function private.cmp_obl_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_obl_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.cmp_obligation_create_v1(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_obligation_create_v1(uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_obligations_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_obligations_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_obligation_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_obligation_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_obligation_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_obligation_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_obl_req_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_obl_req_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_obligation_status_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_obligation_status_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.cmp_submission_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_submission_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_submission_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_submission_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.cmp_ev_write(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_ev_write(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_ev_vis(uuid,uuid,public.cmp_evidence) from public, anon, authenticated;
grant execute on function private.cmp_ev_vis(uuid,uuid,public.cmp_evidence) to service_role;
revoke all on function private.cmp_ev_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_ev_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.cmp_src_ok(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.cmp_src_ok(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.cmp_ev_vj(public.cmp_evidence_versions,boolean) from public, anon, authenticated;
grant execute on function private.cmp_ev_vj(public.cmp_evidence_versions,boolean) to service_role;
revoke all on function private.cmp_evj(uuid,uuid,public.cmp_evidence) from public, anon, authenticated;
grant execute on function private.cmp_evj(uuid,uuid,public.cmp_evidence) to service_role;
revoke all on function public.cmp_evidence_create_v1(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_evidence_create_v1(uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_evidence_version_add_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_evidence_version_add_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_evidence_submit_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.cmp_evidence_submit_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.cmp_evidence_review_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_evidence_review_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.cmp_evidence_link_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_evidence_link_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_evidence_unlink_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_evidence_unlink_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_evidence_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_evidence_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_evidence_document_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.cmp_evidence_document_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.cmp_evidence_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_evidence_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_evidence_reassign_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_evidence_reassign_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_evidence_replace_v1(uuid,uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_evidence_replace_v1(uuid,uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_evidence_archive_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_evidence_archive_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_as_vis(uuid,uuid,public.cmp_assessments) from public, anon, authenticated;
grant execute on function private.cmp_as_vis(uuid,uuid,public.cmp_assessments) to service_role;
revoke all on function private.cmp_as_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_as_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.cmp_template_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_template_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_templates_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_templates_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_template_retire_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_template_retire_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_build_assessment(uuid,uuid,uuid,jsonb,text,uuid,date) from public, anon, authenticated;
grant execute on function private.cmp_build_assessment(uuid,uuid,uuid,jsonb,text,uuid,date) to service_role;
revoke all on function public.cmp_assessment_create_v1(uuid,uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_assessment_create_v1(uuid,uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_assessments_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_assessments_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_assessment_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_assessment_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_assessment_open_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_assessment_open_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_item_assign_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_item_assign_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_item_respond_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_item_respond_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_item_review_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_item_review_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.cmp_assessment_comment_v1(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.cmp_assessment_comment_v1(uuid,uuid,uuid,text,uuid) to service_role;
revoke all on function private.cmp_score(uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_score(uuid,uuid) to service_role;
revoke all on function public.cmp_assessment_complete_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.cmp_assessment_complete_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.cmp_assessment_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_assessment_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_signoff_v1(uuid,uuid,text,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.cmp_signoff_v1(uuid,uuid,text,uuid,text,text,uuid) to service_role;
revoke all on function public.cmp_assessment_approve_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_assessment_approve_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.cmp_assessment_compare_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_assessment_compare_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_schedule_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_schedule_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_schedules_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_schedules_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_schedule_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_schedule_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_f_vis(uuid,uuid,public.cmp_findings) from public, anon, authenticated;
grant execute on function private.cmp_f_vis(uuid,uuid,public.cmp_findings) to service_role;
revoke all on function private.cmp_f_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_f_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.cmp_finding_create_v1(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_finding_create_v1(uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_findings_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_findings_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_finding_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_finding_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_finding_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_finding_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_root_cause_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_root_cause_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.cmp_esc(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function private.cmp_esc(uuid,uuid,text,integer) to service_role;
revoke all on function public.cmp_finding_escalate_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_finding_escalate_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.cmp_finding_close_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_finding_close_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.cmp_finding_reopen_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_finding_reopen_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_ac_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_ac_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.cmp_action_create_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_action_create_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_actions_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_actions_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_action_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_action_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_action_progress_v1(uuid,uuid,uuid,integer,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_action_progress_v1(uuid,uuid,uuid,integer,text,integer) to service_role;
revoke all on function public.cmp_action_complete_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_action_complete_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.cmp_action_verify_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_action_verify_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_action_extend_v1(uuid,uuid,uuid,date,text) from public, anon, authenticated;
grant execute on function public.cmp_action_extend_v1(uuid,uuid,uuid,date,text) to service_role;
revoke all on function public.cmp_action_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cmp_action_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function private.cmp_r_vis(uuid,uuid,public.cmp_risks) from public, anon, authenticated;
grant execute on function private.cmp_r_vis(uuid,uuid,public.cmp_risks) to service_role;
revoke all on function private.cmp_r_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.cmp_r_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.cmp_rj(public.cmp_risks) from public, anon, authenticated;
grant execute on function private.cmp_rj(public.cmp_risks) to service_role;
revoke all on function private.cmp_risk_snap(public.cmp_risks,uuid,text) from public, anon, authenticated;
grant execute on function private.cmp_risk_snap(public.cmp_risks,uuid,text) to service_role;
revoke all on function public.cmp_risk_create_v1(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.cmp_risk_create_v1(uuid,uuid,jsonb,text) to service_role;
revoke all on function public.cmp_risks_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_risks_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_risk_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_risk_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_risk_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.cmp_risk_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.cmp_risk_decide_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.cmp_risk_decide_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.cmp_risk_link_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_risk_link_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_calendar_v1(uuid,uuid,date,date,uuid) from public, anon, authenticated;
grant execute on function public.cmp_calendar_v1(uuid,uuid,date,date,uuid) to service_role;
revoke all on function public.cmp_sources_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_sources_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_source_summary_v1(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.cmp_source_summary_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function private.cmp_cov(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_cov(uuid,uuid,uuid) to service_role;
revoke all on function private.cmp_cov_sum(jsonb) from public, anon, authenticated;
grant execute on function private.cmp_cov_sum(jsonb) to service_role;
revoke all on function private.cmp_rep_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.cmp_rep_ok(uuid,uuid,uuid) to service_role;
revoke all on function public.cmp_report_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_report_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.cmp_dashboard_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.cmp_dashboard_v1(uuid,uuid) to service_role;
revoke all on function public.cmp_audit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cmp_audit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.cmp_sweep_v1(uuid) from public, anon, authenticated;
grant execute on function public.cmp_sweep_v1(uuid) to service_role;
revoke all on function public.cmp_sweep_all_v1() from public, anon, authenticated;
grant execute on function public.cmp_sweep_all_v1() to service_role;
