-- Module 34: Special Education & Safeguarding.
--
-- Two separate areas, deliberately not joined:
--   * Student support (sup_*): support profiles, individual support plans (versioned), accommodations, referrals, meetings, guardian consent.
--     No diagnosis is stored here and nothing is inferred; a student can be supported with no diagnosis recorded.
--   * Safeguarding (sg_*): confidential cases. Being a principal, administrator or teacher gives NO access. Access is an explicit safeguarding duty
--     (lead or officer) or an explicit per-case grant, and the person a concern is about is always excluded from that case.
-- Reuses M3 students, M4 family rule, M18 notify (generic text only), M22 designations are NOT reused (M34 has its own duties),
-- M25 documents (linked by id after the case or plan is authorised), M27 membership roles, M28 campus scope. No second workflow engine:
-- decisions are M34-owned and append-only because M29 has no safeguarding action adapter.

create table public.sp_duties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null, role text not null check (role in ('support_coordinator', 'special_educator', 'counsellor', 'safeguarding_lead', 'safeguarding_officer', 'support_auditor', 'safeguarding_auditor')),
  campus_id uuid, status text not null default 'active' check (status in ('active', 'ended')),
  granted_by uuid not null, ended_by uuid, created_at timestamptz not null default now(), ended_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check ((status = 'ended') = (ended_at is not null))
);
create unique index sp_duties_live_uq on public.sp_duties (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';
create table public.sp_options (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('need_category', 'accommodation_category', 'concern_category', 'risk_level')),
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,39}$'), name text not null check (char_length(btrim(name)) between 2 and 80),
  rank integer not null default 0 check (rank between 0 and 100), active boolean not null default true,
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, kind, code)
);
create table public.sp_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(), action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, campus_id uuid, student_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 1500)
);
create index sp_audit_idx on public.sp_audit (tenant_id, occurred_at desc);
create index sp_audit_student_idx on public.sp_audit (tenant_id, student_id, occurred_at desc);

-- ---- student support ------------------------------------------------------
create table public.sup_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, student_id uuid not null,
  status text not null default 'active' check (status in ('active', 'paused', 'closed')),
  need_category_ids uuid[] not null default '{}' check (cardinality(need_category_ids) <= 12),
  support_summary text check (support_summary is null or char_length(support_summary) <= 1500),
  communication_preferences text check (communication_preferences is null or char_length(communication_preferences) <= 600),
  learning_preferences text check (learning_preferences is null or char_length(learning_preferences) <= 600),
  teaching_strategies text check (teaching_strategies is null or char_length(teaching_strategies) <= 1500),
  review_due date, lead_user_id uuid, version integer not null default 1,
  created_by uuid not null, closed_reason text check (closed_reason is null or char_length(closed_reason) <= 300),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create unique index sup_profile_student_uq on public.sup_profiles (tenant_id, student_id) where status <> 'closed';
create table public.sup_participants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, user_id uuid not null,
  role text not null check (role in ('special_educator', 'teacher', 'support_staff', 'counsellor')),
  status text not null default 'active' check (status in ('active', 'removed')),
  added_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id) on delete cascade
);
create unique index sup_participant_uq on public.sup_participants (tenant_id, profile_id, user_id) where status = 'active';
create table public.sup_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, version_no integer not null check (version_no >= 1), parent_plan_id uuid,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'superseded', 'archived')),
  effective_from date not null, effective_to date, review_date date not null,
  summary text check (summary is null or char_length(summary) <= 1500),
  created_by uuid not null, approved_by uuid, approved_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, profile_id, version_no),
  foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id) on delete cascade,
  check (effective_to is null or effective_to >= effective_from),
  check (approved_by is null or approved_by <> created_by),
  check ((status in ('approved', 'superseded', 'archived')) = (approved_at is not null) or status = 'archived')
);
create unique index sup_plan_one_approved_uq on public.sup_plans (tenant_id, profile_id) where status = 'approved';
create table public.sup_plan_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid not null, kind text not null check (kind in ('goal', 'objective', 'intervention', 'instruction')),
  body text not null check (char_length(btrim(body)) between 3 and 800), measure text check (measure is null or char_length(measure) <= 300),
  owner_user_id uuid, target_date date, guardian_visible boolean not null default false, sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, plan_id) references public.sup_plans (tenant_id, id) on delete cascade
);
create table public.sup_progress (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid not null, item_id uuid, note text not null check (char_length(btrim(note)) between 3 and 800),
  rating text check (rating is null or rating in ('not_started', 'emerging', 'progressing', 'achieved', 'not_working')),
  guardian_visible boolean not null default false, recorded_by uuid not null, recorded_on date not null default current_date,
  created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, plan_id) references public.sup_plans (tenant_id, id) on delete cascade,
  foreign key (tenant_id, item_id) references public.sup_plan_items (tenant_id, id)
);
create table public.sup_accommodations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, category_id uuid, kind text not null check (kind in ('classroom', 'material', 'assistive', 'communication', 'timetable', 'exam', 'other')),
  instruction text not null check (char_length(btrim(instruction)) between 3 and 600),
  effective_from date not null, effective_to date,
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'withdrawn', 'expired')),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, category_id) references public.sp_options (tenant_id, id),
  check (effective_to is null or effective_to >= effective_from), check (decided_by is null or decided_by <> requested_by)
);
create table public.sup_meetings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, plan_id uuid, scheduled_at timestamptz not null, status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  guardians_invited boolean not null default false, calendar_ref text check (calendar_ref is null or char_length(calendar_ref) <= 120),
  outcome text check (outcome is null or char_length(outcome) <= 1500), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, plan_id) references public.sup_plans (tenant_id, id)
);
create table public.sup_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, guardian_id uuid not null,
  purpose text not null check (purpose in ('plan_participation', 'share_with_teachers', 'assessment_documents', 'progress_updates')),
  granted boolean not null, source text not null check (source in ('guardian', 'staff_on_behalf')), recorded_by uuid not null, note text check (note is null or char_length(note) <= 300),
  occurred_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index sup_consents_idx on public.sup_consents (tenant_id, profile_id, guardian_id, purpose, occurred_at desc);
create table public.sup_referrals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, student_id uuid not null, profile_id uuid, to_role text not null check (to_role in ('special_educator', 'counsellor', 'support_coordinator')),
  reason text not null check (char_length(btrim(reason)) between 10 and 800), urgency text not null default 'routine' check (urgency in ('routine', 'soon', 'urgent')),
  status text not null default 'submitted' check (status in ('submitted', 'accepted', 'rejected', 'completed', 'withdrawn')),
  referred_by uuid not null, assigned_to uuid, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  handover_note text check (handover_note is null or char_length(handover_note) <= 800), idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key), foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, profile_id) references public.sup_profiles (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.sup_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  referral_id uuid, plan_id uuid, title text not null check (char_length(btrim(title)) between 3 and 200), assigned_to uuid not null, due_on date,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')), created_by uuid not null, completed_at timestamptz, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, referral_id) references public.sup_referrals (tenant_id, id) on delete cascade,
  foreign key (tenant_id, plan_id) references public.sup_plans (tenant_id, id) on delete cascade, check (referral_id is not null or plan_id is not null)
);
create table public.sup_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ref_type text not null check (ref_type in ('profile', 'plan', 'referral', 'meeting')), ref_id uuid not null, document_id uuid not null,
  kind text not null check (kind in ('plan_document', 'assessment', 'consent_record', 'referral_document', 'meeting_record')),
  linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, ref_type, ref_id, document_id)
);

-- ---- safeguarding ----------------------------------------------------------
create table public.sg_cases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, case_no text not null, student_id uuid,
  status text not null default 'new' check (status in ('new', 'triaged', 'open', 'escalated', 'closed')),
  urgency text not null default 'routine' check (urgency in ('routine', 'urgent', 'immediate')),
  category_id uuid, risk_level_id uuid, lead_user_id uuid, subject_user_id uuid,
  reporter_user_id uuid not null, reporter_kind text not null check (reporter_kind in ('staff', 'student', 'guardian', 'other', 'unknown')),
  review_date date, closed_by uuid, closed_at timestamptz, closure_reason text check (closure_reason is null or char_length(closure_reason) <= 400),
  reopened_count integer not null default 0, m22_referral_id uuid, version integer not null default 1,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, case_no), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, category_id) references public.sp_options (tenant_id, id), foreign key (tenant_id, risk_level_id) references public.sp_options (tenant_id, id),
  check ((status = 'closed') = (closed_at is not null)), check (subject_user_id is null or subject_user_id is distinct from lead_user_id)
);
create index sg_cases_open_idx on public.sg_cases (tenant_id, status, urgency, created_at) where status <> 'closed';
create table public.sg_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, kind text not null check (kind in ('concern_statement', 'observation', 'disclosure', 'follow_up', 'action_taken', 'referral', 'review_outcome', 'meeting', 'correction', 'triage_note')),
  source text not null check (source in ('student', 'guardian', 'staff', 'other_permitted', 'unknown')),
  body text not null check (char_length(btrim(body)) between 3 and 4000), corrects_entry_id uuid, author_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id), foreign key (tenant_id, corrects_entry_id) references public.sg_entries (tenant_id, id),
  check ((kind = 'correction') = (corrects_entry_id is not null))
);
create index sg_entries_idx on public.sg_entries (tenant_id, case_id, created_at);
create table public.sg_decisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, kind text not null check (kind in ('submitted', 'triage', 'risk', 'assign', 'escalate', 'external_referral', 'close', 'reopen', 'access_grant', 'access_end', 'acknowledge')),
  reason_code text not null check (reason_code in ('intake', 'initial_triage', 'risk_assessed', 'lead_assigned', 'lead_changed', 'urgent_concern', 'threshold_met', 'external_referral_needed', 'actions_complete', 'no_further_action', 'new_information', 'review_required', 'investigator_needed', 'access_withdrawn', 'conflict_of_interest')),
  from_status text, to_status text, note text check (note is null or char_length(note) <= 500), decided_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id)
);
create index sg_decisions_idx on public.sg_decisions (tenant_id, case_id, created_at);
create table public.sg_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, body text not null check (char_length(btrim(body)) between 3 and 500), owner_user_id uuid not null, due_on date not null,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')), created_by uuid not null, completed_by uuid, completed_at timestamptz, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id)
);
create table public.sg_access (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, user_id uuid not null, role text not null check (role in ('investigator', 'reviewer')),
  status text not null default 'active' check (status in ('active', 'ended')), expires_at timestamptz, granted_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id)
);
create unique index sg_access_live_uq on public.sg_access (tenant_id, case_id, user_id) where status = 'active';
create table public.sg_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, document_id uuid not null, kind text not null check (kind in ('evidence', 'attachment', 'meeting_record', 'referral_document')),
  linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, case_id, document_id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id)
);
create table public.sg_breakglass (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, user_id uuid not null, reason text not null check (char_length(btrim(reason)) between 20 and 400),
  expires_at timestamptz not null, reviewed_by uuid, reviewed_at timestamptz, review_note text check (review_note is null or char_length(review_note) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id),
  check (expires_at <= created_at + interval '4 hours'), check (reviewed_by is null or reviewed_by <> user_id)
);
create table public.sg_acks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  case_id uuid not null, user_id uuid not null, acknowledged_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), unique (tenant_id, case_id, user_id), foreign key (tenant_id, case_id) references public.sg_cases (tenant_id, id)
);
create table public.sg_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(), action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, actor_role text, campus_id uuid, case_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 1000)
);
create index sg_audit_idx on public.sg_audit (tenant_id, occurred_at desc);
create index sg_audit_case_idx on public.sg_audit (tenant_id, case_id, occurred_at desc);

-- ---- locked down -------------------------------------------------------------
alter table public.sp_duties enable row level security; alter table public.sp_duties force row level security;
revoke all on public.sp_duties from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sp_duties to service_role;
alter table public.sp_options enable row level security; alter table public.sp_options force row level security;
revoke all on public.sp_options from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sp_options to service_role;
alter table public.sp_audit enable row level security; alter table public.sp_audit force row level security;
revoke all on public.sp_audit from public, anon, authenticated, service_role; grant select, insert on public.sp_audit to service_role;
alter table public.sup_profiles enable row level security; alter table public.sup_profiles force row level security;
revoke all on public.sup_profiles from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_profiles to service_role;
alter table public.sup_participants enable row level security; alter table public.sup_participants force row level security;
revoke all on public.sup_participants from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_participants to service_role;
alter table public.sup_plans enable row level security; alter table public.sup_plans force row level security;
revoke all on public.sup_plans from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_plans to service_role;
alter table public.sup_plan_items enable row level security; alter table public.sup_plan_items force row level security;
revoke all on public.sup_plan_items from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_plan_items to service_role;
alter table public.sup_progress enable row level security; alter table public.sup_progress force row level security;
revoke all on public.sup_progress from public, anon, authenticated, service_role; grant select, insert on public.sup_progress to service_role;
alter table public.sup_accommodations enable row level security; alter table public.sup_accommodations force row level security;
revoke all on public.sup_accommodations from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_accommodations to service_role;
alter table public.sup_meetings enable row level security; alter table public.sup_meetings force row level security;
revoke all on public.sup_meetings from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_meetings to service_role;
alter table public.sup_consents enable row level security; alter table public.sup_consents force row level security;
revoke all on public.sup_consents from public, anon, authenticated, service_role; grant select, insert on public.sup_consents to service_role;
alter table public.sup_referrals enable row level security; alter table public.sup_referrals force row level security;
revoke all on public.sup_referrals from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_referrals to service_role;
alter table public.sup_tasks enable row level security; alter table public.sup_tasks force row level security;
revoke all on public.sup_tasks from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_tasks to service_role;
alter table public.sup_documents enable row level security; alter table public.sup_documents force row level security;
revoke all on public.sup_documents from public, anon, authenticated, service_role; grant select, insert, update, delete on public.sup_documents to service_role;
alter table public.sg_cases enable row level security; alter table public.sg_cases force row level security;
revoke all on public.sg_cases from public, anon, authenticated, service_role; grant select, insert, update on public.sg_cases to service_role;
alter table public.sg_entries enable row level security; alter table public.sg_entries force row level security;
revoke all on public.sg_entries from public, anon, authenticated, service_role; grant select, insert on public.sg_entries to service_role;
alter table public.sg_decisions enable row level security; alter table public.sg_decisions force row level security;
revoke all on public.sg_decisions from public, anon, authenticated, service_role; grant select, insert on public.sg_decisions to service_role;
alter table public.sg_actions enable row level security; alter table public.sg_actions force row level security;
revoke all on public.sg_actions from public, anon, authenticated, service_role; grant select, insert, update on public.sg_actions to service_role;
alter table public.sg_access enable row level security; alter table public.sg_access force row level security;
revoke all on public.sg_access from public, anon, authenticated, service_role; grant select, insert, update on public.sg_access to service_role;
alter table public.sg_documents enable row level security; alter table public.sg_documents force row level security;
revoke all on public.sg_documents from public, anon, authenticated, service_role; grant select, insert, delete on public.sg_documents to service_role;
alter table public.sg_breakglass enable row level security; alter table public.sg_breakglass force row level security;
revoke all on public.sg_breakglass from public, anon, authenticated, service_role; grant select, insert, update on public.sg_breakglass to service_role;
alter table public.sg_acks enable row level security; alter table public.sg_acks force row level security;
revoke all on public.sg_acks from public, anon, authenticated, service_role; grant select, insert on public.sg_acks to service_role;
alter table public.sg_audit enable row level security; alter table public.sg_audit force row level security;
revoke all on public.sg_audit from public, anon, authenticated, service_role; grant select, insert on public.sg_audit to service_role;

-- ---- append-only and frozen rows ---------------------------------------------
create function private.sp_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this record is append-only' using errcode = '42501'; end $$;
create function private.sp_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this record cannot be truncated' using errcode = '42501'; end $$;
create trigger sp_audit_ro before update or delete on public.sp_audit for each row execute function private.sp_immutable();
create trigger sup_progress_ro before update or delete on public.sup_progress for each row execute function private.sp_immutable();
create trigger sup_consents_ro before update or delete on public.sup_consents for each row execute function private.sp_immutable();
create trigger sg_entries_ro before update or delete on public.sg_entries for each row execute function private.sp_immutable();
create trigger sg_decisions_ro before update or delete on public.sg_decisions for each row execute function private.sp_immutable();
create trigger sg_acks_ro before update or delete on public.sg_acks for each row execute function private.sp_immutable();
create trigger sg_audit_ro before update or delete on public.sg_audit for each row execute function private.sp_immutable();
create trigger sp_audit_nt before truncate on public.sp_audit for each statement execute function private.sp_no_truncate();
create trigger sup_progress_nt before truncate on public.sup_progress for each statement execute function private.sp_no_truncate();
create trigger sup_consents_nt before truncate on public.sup_consents for each statement execute function private.sp_no_truncate();
create trigger sg_entries_nt before truncate on public.sg_entries for each statement execute function private.sp_no_truncate();
create trigger sg_decisions_nt before truncate on public.sg_decisions for each statement execute function private.sp_no_truncate();
create trigger sg_acks_nt before truncate on public.sg_acks for each statement execute function private.sp_no_truncate();
create trigger sg_audit_nt before truncate on public.sg_audit for each statement execute function private.sp_no_truncate();
-- An approved, superseded or archived plan and its items cannot be edited: a change is a new version.
create function private.sup_plan_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'sup_plans' then
    if tg_op = 'DELETE' then if old.status <> 'draft' then raise exception 'only a draft plan can be deleted' using errcode = '42501'; end if; return old; end if;
    if old.status in ('approved', 'superseded', 'archived') and (new.summary is distinct from old.summary or new.effective_from <> old.effective_from or new.review_date <> old.review_date
        or new.version_no <> old.version_no or new.profile_id <> old.profile_id or new.created_by <> old.created_by) then raise exception 'an approved plan cannot be edited: revise it' using errcode = '42501'; end if;
    return new;
  end if;
  if exists (select 1 from public.sup_plans p where p.tenant_id = (case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end) and p.id = (case when tg_op = 'DELETE' then old.plan_id else new.plan_id end) and p.status <> 'draft') then raise exception 'an approved plan cannot be edited: revise it' using errcode = '42501'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger sup_plans_frozen before update or delete on public.sup_plans for each row execute function private.sup_plan_frozen();
create trigger sup_items_frozen before insert or update or delete on public.sup_plan_items for each row execute function private.sup_plan_frozen();
-- A contributed safeguarding case row never loses its history: the student, reporter and case number cannot change.
create function private.sg_case_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.reporter_user_id <> old.reporter_user_id or new.case_no <> old.case_no or new.tenant_id <> old.tenant_id or new.created_at <> old.created_at or (old.student_id is not null and new.student_id is distinct from old.student_id)
    or new.reporter_kind <> old.reporter_kind then raise exception 'these case fields cannot be changed' using errcode = '42501'; end if;
  if old.status = 'closed' and new.status = 'closed' and (new.closure_reason is distinct from old.closure_reason or new.closed_by is distinct from old.closed_by) then raise exception 'a closed case can only be reopened' using errcode = '42501'; end if;
  return new;
end $$;
create trigger sg_cases_guard before update on public.sg_cases for each row execute function private.sg_case_guard();

-- ===========================================================================
-- 2. Helpers: duties, capabilities, case access, audit
-- ===========================================================================
create function private.sp_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_student uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.sp_audit (tenant_id, action, actor_user_id, campus_id, student_id, ref_type, ref_id, meta) values (p_tenant, p_action, p_actor, p_campus, p_student, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
-- The safeguarding audit never carries narrative: only who did what to which case, and when.
create function private.sg_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_case uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.sg_audit (tenant_id, action, actor_user_id, actor_role, campus_id, case_id, ref_type, ref_id, meta)
  values (p_tenant, p_action, p_actor, (select d.role from public.sp_duties d where d.tenant_id = p_tenant and d.user_id = p_actor and d.status = 'active' and d.role like 'safeguarding%' order by d.role limit 1), p_campus, p_case, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.sp_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.sp_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.sp_role(p_tenant, p_user) not in ('parent', 'student', 'alumni'), false)
$$;
create function private.sp_is_admin(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.sp_covers(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;
-- Does the person hold one of these duties for this campus? A school-wide duty covers every campus; a campus duty covers only its campus.
create function private.sp_duty(p_tenant uuid, p_user uuid, p_roles text[], p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sp_staff(p_tenant, p_user) and exists (select 1 from public.sp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles)
         and (d.campus_id is null or d.campus_id = p_campus))
$$;
create function private.sp_duty_any(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sp_staff(p_tenant, p_user) and exists (select 1 from public.sp_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles))
$$;
create function private.sp_denied(p_tenant uuid, p_actor uuid, p_campus uuid, p_ref_type text, p_ref uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin perform private.sp_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, null, p_ref_type, p_ref, '{}'::jsonb); return jsonb_build_object('denied', p_reason); end $$;
create function private.sp_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if; return p; end $$;
create function private.sp_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function private.sp_campus_of(p_tenant uuid, p_student uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select x.campus_id from public.student_campus_placements x where x.tenant_id = p_tenant and x.student_id = p_student and x.valid_from <= private.sp_today() and (x.valid_to is null or x.valid_to >= private.sp_today()) order by x.valid_from desc limit 1
$$;
create function private.sp_student(p_tenant uuid, p_student uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null and s.status::text <> 'alumni') then raise exception 'student not found' using errcode = 'P0404'; end if; end $$;
-- Capability by duty (school-wide or for the campus). Having a teaching, administrative or principal role adds nothing here.
create function private.sp_can(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_roles text[];
begin
  v_roles := case p_cap
    when 'sup_all' then array['support_coordinator'] when 'sup_create' then array['support_coordinator', 'special_educator'] when 'sup_approve' then array['support_coordinator']
    when 'acc_approve' then array['support_coordinator'] when 'referral_assign' then array['support_coordinator'] when 'consent_admin' then array['support_coordinator']
    when 'sup_report' then array['support_coordinator', 'support_auditor'] when 'sup_audit' then array['support_auditor']
    when 'referral_create' then array['support_coordinator', 'special_educator', 'counsellor']
    when 'sg_lead' then array['safeguarding_lead'] when 'sg_work' then array['safeguarding_lead', 'safeguarding_officer']
    when 'sg_report' then array['safeguarding_lead', 'safeguarding_auditor'] when 'sg_audit' then array['safeguarding_auditor']
    else array[]::text[] end;
  return private.sp_duty(p_tenant, p_user, v_roles, p_campus);
end $$;
create function private.sp_need(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not coalesce(private.sp_can(p_tenant, p_user, p_campus, p_cap), false) then raise exception 'not allowed' using errcode = '42501'; end if; end $$;

-- Support profile access: 'all' (coordinator), 'manage' / 'view' (a participant who holds a support duty), 'summary' (a participating teacher or support staff member), else 'none'.
create function private.sup_level(p_tenant uuid, p_user uuid, p_profile public.sup_profiles) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  if not private.sp_staff(p_tenant, p_user) then return 'none'; end if;
  if private.sp_can(p_tenant, p_user, p_profile.campus_id, 'sup_all') then return 'all'; end if;
  select pa.role into v_role from public.sup_participants pa where pa.tenant_id = p_tenant and pa.profile_id = p_profile.id and pa.user_id = p_user and pa.status = 'active';
  if v_role is null and p_profile.lead_user_id is distinct from p_user then return 'none'; end if;
  if private.sp_duty(p_tenant, p_user, array['special_educator', 'counsellor'], p_profile.campus_id) then return 'manage'; end if;
  return 'summary';
end $$;
create function private.sup_prof(p_tenant uuid, p_id uuid) returns public.sup_profiles language plpgsql stable security definer set search_path = '' as $$
declare p public.sup_profiles;
begin select * into p from public.sup_profiles where tenant_id = p_tenant and id = p_id; if not found then raise exception 'support profile not found' using errcode = 'P0404'; end if; return p; end $$;
-- Returns the profile if the person may act at the needed level; otherwise looks exactly like a profile that does not exist.
create function private.sup_prof_need(p_tenant uuid, p_user uuid, p_id uuid, p_need text) returns public.sup_profiles language plpgsql stable security definer set search_path = '' as $$
declare p public.sup_profiles := private.sup_prof(p_tenant, p_id); v text := private.sup_level(p_tenant, p_user, p);
begin
  if v = 'none' or (p_need = 'view' and v not in ('all', 'manage')) or (p_need = 'manage' and v not in ('all', 'manage')) or (p_need = 'all' and v <> 'all') or (p_need = 'summary' and v = 'none') then raise exception 'support profile not found' using errcode = 'P0404'; end if;
  return p;
end $$;

-- Safeguarding case access. The person a concern is about never has access; neither does anyone because of a school role.
create function private.sg_cs(p_tenant uuid, p_id uuid) returns public.sg_cases language plpgsql stable security definer set search_path = '' as $$
declare c public.sg_cases;
begin select * into c from public.sg_cases where tenant_id = p_tenant and id = p_id; if not found then raise exception 'case not found' using errcode = 'P0404'; end if; return c; end $$;
create function private.sg_level(p_tenant uuid, p_user uuid, c public.sg_cases) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_grant text;
begin
  if p_user is null or c.subject_user_id = p_user or not private.sp_staff(p_tenant, p_user) then return 'none'; end if;
  if private.sp_duty(p_tenant, p_user, array['safeguarding_lead'], c.campus_id) then return 'lead'; end if;
  select a.role into v_grant from public.sg_access a where a.tenant_id = p_tenant and a.case_id = c.id and a.user_id = p_user and a.status = 'active' and (a.expires_at is null or a.expires_at > now());
  if v_grant = 'investigator' then return 'work'; end if;
  if c.lead_user_id = p_user and private.sp_duty(p_tenant, p_user, array['safeguarding_officer'], c.campus_id) then return 'work'; end if;
  if v_grant = 'reviewer' then return 'read'; end if;
  if exists (select 1 from public.sg_breakglass b where b.tenant_id = p_tenant and b.case_id = c.id and b.user_id = p_user and b.expires_at > now()) then return 'glass'; end if;
  return 'none';
end $$;
create function private.sg_case_need(p_tenant uuid, p_user uuid, p_id uuid, p_need text) returns public.sg_cases language plpgsql stable security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_cs(p_tenant, p_id); v text := private.sg_level(p_tenant, p_user, c);
begin
  -- 'read': lead, work, read, glass; 'write': lead, work; 'lead': lead only
  if v = 'none' or (p_need = 'write' and v not in ('lead', 'work')) or (p_need = 'lead' and v <> 'lead') then raise exception 'case not found' using errcode = 'P0404'; end if;
  return c;
end $$;

-- ===========================================================================
-- 3. Duties and configurable options
-- ===========================================================================
-- Administrators give duties but do not thereby read anything, and cannot give themselves a safeguarding duty.
create function public.sp_duty_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.sp_duties;
begin
  if not private.sp_is_admin(p_tenant_id, p_actor_id) or not private.sp_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_role not in ('support_coordinator', 'special_educator', 'counsellor', 'safeguarding_lead', 'safeguarding_officer', 'support_auditor', 'safeguarding_auditor') then raise exception 'unknown duty' using errcode = '22023'; end if;
  if not private.sp_staff(p_tenant_id, p_user_id) then raise exception 'only active school staff can hold a duty' using errcode = '22023'; end if;
  if p_user_id = p_actor_id and p_role like 'safeguarding%' then return private.sp_denied(p_tenant_id, p_actor_id, p_campus_id, 'sp_duty', null, 'self_grant'); end if;
  insert into public.sp_duties (tenant_id, user_id, role, campus_id, granted_by) values (p_tenant_id, p_user_id, p_role, p_campus_id, p_actor_id) returning * into d;
  if p_role like 'safeguarding%' then perform private.sg_log(p_tenant_id, p_actor_id, 'duty.granted', p_campus_id, null, 'sp_duty', d.id, jsonb_build_object('role', p_role)); end if;
  perform private.sp_log(p_tenant_id, p_actor_id, 'duty.granted', p_campus_id, null, 'sp_duty', d.id, jsonb_build_object('role', p_role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.sp_duty_end_v1(p_tenant_id uuid, p_actor_id uuid, p_duty_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.sp_duties;
begin
  select * into d from public.sp_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if not private.sp_is_admin(p_tenant_id, p_actor_id) or not private.sp_covers(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'ended' then raise exception 'the duty has already ended' using errcode = 'P0409'; end if;
  update public.sp_duties set status = 'ended', ended_by = p_actor_id, ended_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  if d.role like 'safeguarding%' then perform private.sg_log(p_tenant_id, p_actor_id, 'duty.ended', d.campus_id, null, 'sp_duty', d.id, jsonb_build_object('role', d.role)); end if;
  perform private.sp_log(p_tenant_id, p_actor_id, 'duty.ended', d.campus_id, null, 'sp_duty', d.id, jsonb_build_object('role', d.role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.sp_duty_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sp_is_admin(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) - 'tenant_id' order by d.created_at desc) from public.sp_duties d where d.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.sp_my_duties_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', d.role, 'campus_id', d.campus_id)), '[]'::jsonb) from public.sp_duties d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.status = 'active' and private.sp_staff(p_tenant_id, p_actor_id)
$$;
create function public.sp_option_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.sp_options; v_kind text := p->>'kind';
begin
  if v_kind not in ('need_category', 'accommodation_category', 'concern_category', 'risk_level') then raise exception 'unknown option kind' using errcode = '22023'; end if;
  if not (private.sp_is_admin(p_tenant_id, p_actor_id) or (v_kind in ('need_category', 'accommodation_category') and private.sp_can(p_tenant_id, p_actor_id, null, 'sup_all'))
          or (v_kind in ('concern_category', 'risk_level') and private.sp_can(p_tenant_id, p_actor_id, null, 'sg_lead'))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.sp_options (tenant_id, kind, code, name, rank, created_by) values (p_tenant_id, v_kind, p->>'code', btrim(p->>'name'), coalesce((p->>'rank')::integer, 0), p_actor_id) returning * into o;
  else
    update public.sp_options set name = coalesce(btrim(p->>'name'), name), rank = coalesce((p->>'rank')::integer, rank), active = coalesce((p->>'active')::boolean, active) where tenant_id = p_tenant_id and id = (p->>'id')::uuid and kind = v_kind returning * into o;
    if not found then raise exception 'option not found' using errcode = 'P0404'; end if;
  end if;
  perform private.sp_log(p_tenant_id, p_actor_id, 'option.saved', null, null, 'sp_option', o.id, jsonb_build_object('kind', v_kind));
  return to_jsonb(o) - 'tenant_id';
end $$;
create function public.sp_options_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind in ('concern_category', 'risk_level') and not (private.sp_duty_any(p_tenant_id, p_actor_id, array['safeguarding_lead', 'safeguarding_officer', 'safeguarding_auditor']) or private.sp_is_admin(p_tenant_id, p_actor_id)) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'code', o.code, 'name', o.name, 'rank', o.rank, 'active', o.active) order by o.rank, o.name) from public.sp_options o where o.tenant_id = p_tenant_id and o.kind = p_kind), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 4. Support profiles (no diagnosis column exists; nothing is inferred)
-- ===========================================================================
create function private.sup_pj(p public.sup_profiles, p_level text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_name text; v_class text;
begin
  select s.full_name, s.class_label into v_name, v_class from public.students s where s.tenant_id = p.tenant_id and s.id = p.student_id;
  if p_level = 'summary' then
    -- A participating teacher sees how to teach and what to do in class. Not the needs, the goals, the referrals or who else is involved.
    return jsonb_build_object('id', p.id, 'student_id', p.student_id, 'student_name', v_name, 'class_label', v_class, 'status', p.status, 'communication_preferences', p.communication_preferences,
      'learning_preferences', p.learning_preferences, 'teaching_strategies', p.teaching_strategies,
      'accommodations', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'instruction', a.instruction, 'effective_from', a.effective_from, 'effective_to', a.effective_to) order by a.effective_from)
          from public.sup_accommodations a where a.tenant_id = p.tenant_id and a.profile_id = p.id and a.status = 'approved' and a.effective_from <= private.sp_today() and (a.effective_to is null or a.effective_to >= private.sp_today())), '[]'::jsonb),
      'instructions', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'body', i.body) order by i.sort_order) from public.sup_plans pl join public.sup_plan_items i on i.tenant_id = pl.tenant_id and i.plan_id = pl.id
          where pl.tenant_id = p.tenant_id and pl.profile_id = p.id and pl.status = 'approved' and i.kind = 'instruction'), '[]'::jsonb));
  end if;
  return jsonb_build_object('id', p.id, 'student_id', p.student_id, 'student_name', v_name, 'class_label', v_class, 'campus_id', p.campus_id, 'status', p.status, 'need_category_ids', to_jsonb(p.need_category_ids),
    'support_summary', p.support_summary, 'communication_preferences', p.communication_preferences, 'learning_preferences', p.learning_preferences, 'teaching_strategies', p.teaching_strategies,
    'review_due', p.review_due, 'lead_user_id', p.lead_user_id, 'version', p.version, 'created_at', p.created_at, 'updated_at', p.updated_at,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'user_id', x.user_id, 'role', x.role) order by x.created_at) from public.sup_participants x where x.tenant_id = p.tenant_id and x.profile_id = p.id and x.status = 'active'), '[]'::jsonb));
end $$;
create function private.sup_cats_ok(p_tenant uuid, p_ids uuid[], p_kind text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_ids is not null and cardinality(p_ids) > 0 and (select count(*) from public.sp_options o where o.tenant_id = p_tenant and o.kind = p_kind and o.active and o.id = any (p_ids)) <> cardinality(p_ids) then raise exception 'an unknown or inactive category was given' using errcode = '22023'; end if;
end $$;
create function public.sup_profile_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles; v_ids uuid[]; v_campus uuid;
begin
  if p ? 'need_category_ids' then select coalesce(array_agg(e::uuid), '{}') into v_ids from jsonb_array_elements_text(p->'need_category_ids') e; perform private.sup_cats_ok(p_tenant_id, v_ids, 'need_category'); end if;
  if nullif(p->>'id', '') is null then
    perform private.sp_student(p_tenant_id, (p->>'student_id')::uuid);
    v_campus := private.sp_campus_of(p_tenant_id, (p->>'student_id')::uuid);
    perform private.sp_need(p_tenant_id, p_actor_id, v_campus, 'sup_create');
    insert into public.sup_profiles (tenant_id, campus_id, student_id, need_category_ids, support_summary, communication_preferences, learning_preferences, teaching_strategies, review_due, lead_user_id, created_by)
    values (p_tenant_id, v_campus, (p->>'student_id')::uuid, coalesce(v_ids, '{}'), nullif(btrim(p->>'support_summary'), ''), nullif(btrim(p->>'communication_preferences'), ''), nullif(btrim(p->>'learning_preferences'), ''),
            nullif(btrim(p->>'teaching_strategies'), ''), (p->>'review_due')::date, p_actor_id, p_actor_id) returning * into x;
    insert into public.sup_participants (tenant_id, profile_id, user_id, role, added_by) select p_tenant_id, x.id, p_actor_id, case when private.sp_duty(p_tenant_id, p_actor_id, array['counsellor'], v_campus) then 'counsellor' else 'special_educator' end, p_actor_id
      where not private.sp_can(p_tenant_id, p_actor_id, v_campus, 'sup_all');
    perform private.sp_log(p_tenant_id, p_actor_id, 'profile.created', x.campus_id, x.student_id, 'sup_profile', x.id, '{}'::jsonb);
  else
    x := private.sup_prof_need(p_tenant_id, p_actor_id, (p->>'id')::uuid, 'manage');
    select * into x from public.sup_profiles where tenant_id = p_tenant_id and id = x.id for update;
    if p_expected_version is not null and p_expected_version <> x.version then raise exception 'the profile changed; reload it' using errcode = 'P0409'; end if;
    if x.status = 'closed' then raise exception 'a closed profile cannot be edited' using errcode = 'P0409'; end if;
    update public.sup_profiles set need_category_ids = coalesce(v_ids, need_category_ids), support_summary = case when p ? 'support_summary' then nullif(btrim(p->>'support_summary'), '') else support_summary end,
      communication_preferences = case when p ? 'communication_preferences' then nullif(btrim(p->>'communication_preferences'), '') else communication_preferences end,
      learning_preferences = case when p ? 'learning_preferences' then nullif(btrim(p->>'learning_preferences'), '') else learning_preferences end,
      teaching_strategies = case when p ? 'teaching_strategies' then nullif(btrim(p->>'teaching_strategies'), '') else teaching_strategies end,
      review_due = case when p ? 'review_due' then (p->>'review_due')::date else review_due end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = x.id returning * into x;
    perform private.sp_log(p_tenant_id, p_actor_id, 'profile.updated', x.campus_id, x.student_id, 'sup_profile', x.id, '{}'::jsonb);
  end if;
  return private.sup_pj(x, 'all');
end $$;
create function public.sup_profile_get_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'summary'); v text := private.sup_level(p_tenant_id, p_actor_id, x);
begin
  perform private.sp_log(p_tenant_id, p_actor_id, 'profile.read', x.campus_id, x.student_id, 'sup_profile', x.id, jsonb_build_object('level', v));
  return private.sup_pj(x, case when v in ('all', 'manage') then 'all' else 'summary' end);
end $$;
create function public.sup_profiles_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.sp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.sup_pj(x, case when private.sup_level(p_tenant_id, p_actor_id, x) in ('all', 'manage') then 'all' else 'summary' end) - 'participants' order by x.updated_at desc)
    from (select * from public.sup_profiles s where s.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or s.status = p->>'status') and (nullif(p->>'campus_id', '') is null or s.campus_id = (p->>'campus_id')::uuid)
            and private.sup_level(p_tenant_id, p_actor_id, s) <> 'none' order by s.updated_at desc limit v_limit offset v_off) x), '[]'::jsonb);
end $$;
create function public.sup_profile_status_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_status text, p_reason text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'all');
begin
  if p_status not in ('active', 'paused', 'closed') then raise exception 'unknown status' using errcode = '22023'; end if;
  if p_status = 'closed' and (p_reason is null or char_length(btrim(p_reason)) < 3) then raise exception 'a reason is required to close a profile' using errcode = '22023'; end if;
  update public.sup_profiles set status = p_status, closed_reason = case when p_status = 'closed' then left(btrim(p_reason), 300) end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = x.id returning * into x;
  perform private.sp_log(p_tenant_id, p_actor_id, 'profile.' || p_status, x.campus_id, x.student_id, 'sup_profile', x.id, '{}'::jsonb);
  return private.sup_pj(x, 'all');
end $$;
create function public.sup_participant_set_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_user_id uuid, p_role text, p_remove boolean default false) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'manage'); r public.sup_participants;
begin
  if p_role not in ('special_educator', 'teacher', 'support_staff', 'counsellor') then raise exception 'unknown participant role' using errcode = '22023'; end if;
  if not private.sp_staff(p_tenant_id, p_user_id) then raise exception 'only active school staff can take part in a plan' using errcode = '22023'; end if;
  if p_remove then
    update public.sup_participants set status = 'removed' where tenant_id = p_tenant_id and profile_id = x.id and user_id = p_user_id and status = 'active' returning * into r;
    if not found then raise exception 'participant not found' using errcode = 'P0404'; end if;
  else
    insert into public.sup_participants (tenant_id, profile_id, user_id, role, added_by) values (p_tenant_id, x.id, p_user_id, p_role, p_actor_id) returning * into r;
    perform private.notify(p_tenant_id, p_user_id, 'system', 'You were added to a student support team', 'Open the student support area to see what you need to do in class.', null);
  end if;
  perform private.sp_log(p_tenant_id, p_actor_id, case when p_remove then 'participant.removed' else 'participant.added' end, x.campus_id, x.student_id, 'sup_profile', x.id, jsonb_build_object('role', p_role));
  return to_jsonb(r) - 'tenant_id';
end $$;

-- ===========================================================================
-- 5. Individual support plans: explicit states, a new version for every change
-- ===========================================================================
create function private.sup_pln(p_tenant uuid, p_id uuid) returns public.sup_plans language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_plans;
begin select * into x from public.sup_plans where tenant_id = p_tenant and id = p_id; if not found then raise exception 'plan not found' using errcode = 'P0404'; end if; return x; end $$;
create function private.sup_plj(x public.sup_plans, p_items boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'profile_id', x.profile_id, 'version_no', x.version_no, 'parent_plan_id', x.parent_plan_id, 'status', x.status, 'effective_from', x.effective_from, 'effective_to', x.effective_to,
    'review_date', x.review_date, 'summary', x.summary, 'created_by', x.created_by, 'approved_by', x.approved_by, 'approved_at', x.approved_at, 'decision_note', x.decision_note)
    || case when p_items then jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'body', i.body, 'measure', i.measure, 'owner_user_id', i.owner_user_id, 'target_date', i.target_date, 'guardian_visible', i.guardian_visible, 'sort_order', i.sort_order) order by i.sort_order, i.created_at)
          from public.sup_plan_items i where i.tenant_id = x.tenant_id and i.plan_id = x.id), '[]'::jsonb)) else '{}'::jsonb end
$$;
create function private.sup_item_add(p_tenant uuid, p_plan uuid, it jsonb, p_n integer) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if nullif(it->>'owner_user_id', '') is not null and not private.sp_staff(p_tenant, (it->>'owner_user_id')::uuid) then raise exception 'the owner must be active school staff' using errcode = '22023'; end if;
  insert into public.sup_plan_items (tenant_id, plan_id, kind, body, measure, owner_user_id, target_date, guardian_visible, sort_order)
  values (p_tenant, p_plan, it->>'kind', btrim(it->>'body'), nullif(btrim(it->>'measure'), ''), nullif(it->>'owner_user_id', '')::uuid, nullif(it->>'target_date', '')::date, coalesce((it->>'guardian_visible')::boolean, false), coalesce((it->>'sort_order')::integer, p_n));
end $$;
create function public.sup_plan_create_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'manage'); pl public.sup_plans; v_prev public.sup_plans; it jsonb; n integer := 0; v_ver integer;
begin
  select * into x from public.sup_profiles where tenant_id = p_tenant_id and id = x.id for update;
  if x.status = 'closed' then raise exception 'a closed profile cannot have a new plan' using errcode = 'P0409'; end if;
  if exists (select 1 from public.sup_plans where tenant_id = p_tenant_id and profile_id = x.id and status in ('draft', 'pending_approval')) then raise exception 'finish or archive the open draft first' using errcode = 'P0409'; end if;
  select coalesce(max(version_no), 0) + 1 into v_ver from public.sup_plans where tenant_id = p_tenant_id and profile_id = x.id;
  select * into v_prev from public.sup_plans where tenant_id = p_tenant_id and profile_id = x.id and status = 'approved';
  insert into public.sup_plans (tenant_id, profile_id, version_no, parent_plan_id, effective_from, effective_to, review_date, summary, created_by)
  values (p_tenant_id, x.id, v_ver, v_prev.id, coalesce((p->>'effective_from')::date, private.sp_today()), nullif(p->>'effective_to', '')::date, coalesce(nullif(p->>'review_date', '')::date, private.sp_today() + 90), nullif(btrim(p->>'summary'), ''), p_actor_id) returning * into pl;
  if coalesce((p->>'copy_current')::boolean, false) and v_prev.id is not null then
    insert into public.sup_plan_items (tenant_id, plan_id, kind, body, measure, owner_user_id, target_date, guardian_visible, sort_order)
    select tenant_id, pl.id, kind, body, measure, owner_user_id, target_date, guardian_visible, sort_order from public.sup_plan_items where tenant_id = p_tenant_id and plan_id = v_prev.id;
  end if;
  for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop n := n + 1; perform private.sup_item_add(p_tenant_id, pl.id, it, n); end loop;
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.created', x.campus_id, x.student_id, 'sup_plan', pl.id, jsonb_build_object('version', v_ver));
  return private.sup_plj(pl, true);
end $$;
create function public.sup_plan_item_save_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans := private.sup_pln(p_tenant_id, p_plan_id); x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'manage');
begin
  if pl.status <> 'draft' then raise exception 'only a draft plan can be edited: start a new version' using errcode = 'P0409'; end if;
  if nullif(p->>'remove_id', '') is not null then delete from public.sup_plan_items where tenant_id = p_tenant_id and plan_id = pl.id and id = (p->>'remove_id')::uuid;
  else perform private.sup_item_add(p_tenant_id, pl.id, p, coalesce((select count(*) from public.sup_plan_items where tenant_id = p_tenant_id and plan_id = pl.id), 0)::integer + 1); end if;
  update public.sup_plans set summary = case when p ? 'plan_summary' then nullif(btrim(p->>'plan_summary'), '') else summary end, updated_at = now() where tenant_id = p_tenant_id and id = pl.id returning * into pl;
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.edited', x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return private.sup_plj(pl, true);
end $$;
create function public.sup_plan_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans := private.sup_pln(p_tenant_id, p_plan_id); x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'manage');
begin
  if pl.status <> 'draft' then raise exception 'only a draft can be sent for approval' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.sup_plan_items where tenant_id = p_tenant_id and plan_id = pl.id and kind = 'goal') then raise exception 'a plan needs at least one goal' using errcode = '22023'; end if;
  update public.sup_plans set status = 'pending_approval', updated_at = now() where tenant_id = p_tenant_id and id = pl.id returning * into pl;
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.submitted', x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return private.sup_plj(pl, false);
end $$;
create function public.sup_plan_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans; x public.sup_profiles;
begin
  select * into pl from public.sup_plans where tenant_id = p_tenant_id and id = p_plan_id for update;
  if not found then raise exception 'plan not found' using errcode = 'P0404'; end if;
  x := private.sup_prof(p_tenant_id, pl.profile_id); perform private.sp_need(p_tenant_id, p_actor_id, x.campus_id, 'sup_approve');
  if pl.created_by = p_actor_id then return private.sp_denied(p_tenant_id, p_actor_id, x.campus_id, 'sup_plan', pl.id, 'self_approval'); end if;
  if pl.status <> 'pending_approval' then raise exception 'the plan is %', pl.status using errcode = 'P0409'; end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to send a plan back' using errcode = '22023'; end if;
  if p_approve then
    update public.sup_plans set status = 'superseded', effective_to = coalesce(effective_to, greatest(effective_from, pl.effective_from - 1)), updated_at = now() where tenant_id = p_tenant_id and profile_id = pl.profile_id and status = 'approved';
    update public.sup_plans set status = 'approved', approved_by = p_actor_id, approved_at = now(), decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = pl.id returning * into pl;
    update public.sup_profiles set review_due = pl.review_date, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = x.id;
  else
    update public.sup_plans set status = 'draft', decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = pl.id returning * into pl;
  end if;
  perform private.sp_log(p_tenant_id, p_actor_id, case when p_approve then 'plan.approved' else 'plan.returned' end, x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return private.sup_plj(pl, false);
end $$;
create function public.sup_plan_archive_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans := private.sup_pln(p_tenant_id, p_plan_id); x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'manage');
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if pl.status = 'archived' then raise exception 'the plan is already archived' using errcode = 'P0409'; end if;
  update public.sup_plans set status = 'archived', decision_note = left(btrim(p_reason), 300), updated_at = now() where tenant_id = p_tenant_id and id = pl.id returning * into pl;
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.archived', x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return private.sup_plj(pl, false);
end $$;
create function public.sup_plans_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'view');
begin return coalesce((select jsonb_agg(private.sup_plj(pl, false) order by pl.version_no desc) from public.sup_plans pl where pl.tenant_id = p_tenant_id and pl.profile_id = x.id), '[]'::jsonb); end $$;
create function public.sup_plan_get_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans := private.sup_pln(p_tenant_id, p_plan_id); x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'view');
begin
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.read', x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return private.sup_plj(pl, true) || jsonb_build_object('progress', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'item_id', g.item_id, 'note', g.note, 'rating', g.rating, 'recorded_by', g.recorded_by, 'recorded_on', g.recorded_on) order by g.created_at) from public.sup_progress g where g.tenant_id = p_tenant_id and g.plan_id = pl.id), '[]'::jsonb));
end $$;
create function public.sup_progress_add_v1(p_tenant_id uuid, p_actor_id uuid, p_plan_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.sup_plans := private.sup_pln(p_tenant_id, p_plan_id); x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'manage'); g public.sup_progress;
begin
  if pl.status <> 'approved' then raise exception 'progress is recorded against an approved plan' using errcode = 'P0409'; end if;
  insert into public.sup_progress (tenant_id, plan_id, item_id, note, rating, guardian_visible, recorded_by) values (p_tenant_id, pl.id, nullif(p->>'item_id', '')::uuid, btrim(p->>'note'), nullif(p->>'rating', ''), coalesce((p->>'guardian_visible')::boolean, false), p_actor_id) returning * into g;
  perform private.sp_log(p_tenant_id, p_actor_id, 'plan.progress', x.campus_id, x.student_id, 'sup_plan', pl.id, '{}'::jsonb);
  return to_jsonb(g) - 'tenant_id';
end $$;

-- ===========================================================================
-- 6. Accommodations (the exam module is not changed from here; see the report)
-- ===========================================================================
create function public.sup_accommodation_request_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'manage'); a public.sup_accommodations; v_cat uuid := nullif(p->>'category_id', '')::uuid;
begin
  if x.status = 'closed' then raise exception 'a closed profile cannot take new accommodations' using errcode = 'P0409'; end if;
  if v_cat is not null then perform private.sup_cats_ok(p_tenant_id, array[v_cat], 'accommodation_category'); end if;
  insert into public.sup_accommodations (tenant_id, profile_id, category_id, kind, instruction, effective_from, effective_to, requested_by)
  values (p_tenant_id, x.id, v_cat, p->>'kind', btrim(p->>'instruction'), coalesce((p->>'effective_from')::date, private.sp_today()), nullif(p->>'effective_to', '')::date, p_actor_id) returning * into a;
  perform private.sp_log(p_tenant_id, p_actor_id, 'accommodation.requested', x.campus_id, x.student_id, 'sup_accommodation', a.id, jsonb_build_object('kind', a.kind));
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.sup_accommodation_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_accommodation_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.sup_accommodations; x public.sup_profiles;
begin
  select * into a from public.sup_accommodations where tenant_id = p_tenant_id and id = p_accommodation_id for update;
  if not found then raise exception 'accommodation not found' using errcode = 'P0404'; end if;
  x := private.sup_prof(p_tenant_id, a.profile_id); perform private.sp_need(p_tenant_id, p_actor_id, x.campus_id, 'acc_approve');
  if a.requested_by = p_actor_id then return private.sp_denied(p_tenant_id, p_actor_id, x.campus_id, 'sup_accommodation', a.id, 'self_approval'); end if;
  if a.status <> 'requested' then raise exception 'the accommodation is %', a.status using errcode = 'P0409'; end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.sup_accommodations set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.sp_log(p_tenant_id, p_actor_id, case when p_approve then 'accommodation.approved' else 'accommodation.rejected' end, x.campus_id, x.student_id, 'sup_accommodation', a.id, '{}'::jsonb);
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.sup_accommodation_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_accommodation_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.sup_accommodations; x public.sup_profiles;
begin
  select * into a from public.sup_accommodations where tenant_id = p_tenant_id and id = p_accommodation_id for update;
  if not found then raise exception 'accommodation not found' using errcode = 'P0404'; end if;
  x := private.sup_prof_need(p_tenant_id, p_actor_id, a.profile_id, 'manage');
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if a.status not in ('requested', 'approved') then raise exception 'the accommodation is %', a.status using errcode = 'P0409'; end if;
  update public.sup_accommodations set status = 'withdrawn', decision_note = left(btrim(p_reason), 300), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.sp_log(p_tenant_id, p_actor_id, 'accommodation.withdrawn', x.campus_id, x.student_id, 'sup_accommodation', a.id, '{}'::jsonb);
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.sup_accommodations_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'view');
begin return coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' order by a.created_at desc) from public.sup_accommodations a where a.tenant_id = p_tenant_id and a.profile_id = x.id), '[]'::jsonb); end $$;

-- ===========================================================================
-- 7. Meetings, guardian consent and what a guardian may see
-- ===========================================================================
create function public.sup_meeting_save_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'manage'); m public.sup_meetings; u record;
begin
  if nullif(p->>'id', '') is null then
    insert into public.sup_meetings (tenant_id, profile_id, plan_id, scheduled_at, guardians_invited, calendar_ref, created_by) values (p_tenant_id, x.id, nullif(p->>'plan_id', '')::uuid, (p->>'scheduled_at')::timestamptz, coalesce((p->>'guardians_invited')::boolean, false), nullif(p->>'calendar_ref', ''), p_actor_id) returning * into m;
    for u in select pa.user_id from public.sup_participants pa where pa.tenant_id = p_tenant_id and pa.profile_id = x.id and pa.status = 'active' and pa.user_id <> p_actor_id loop
      perform private.notify(p_tenant_id, u.user_id, 'system', 'A student support meeting was scheduled', 'Open the student support area for the time.', null);
    end loop;
  else
    select * into m from public.sup_meetings where tenant_id = p_tenant_id and id = (p->>'id')::uuid and profile_id = x.id for update;
    if not found then raise exception 'meeting not found' using errcode = 'P0404'; end if;
    if m.status <> 'scheduled' then raise exception 'the meeting is %', m.status using errcode = 'P0409'; end if;
    update public.sup_meetings set status = coalesce(p->>'status', status), outcome = case when p ? 'outcome' then nullif(btrim(p->>'outcome'), '') else outcome end,
      scheduled_at = coalesce((p->>'scheduled_at')::timestamptz, scheduled_at), guardians_invited = coalesce((p->>'guardians_invited')::boolean, guardians_invited) where tenant_id = p_tenant_id and id = m.id returning * into m;
  end if;
  perform private.sp_log(p_tenant_id, p_actor_id, 'meeting.saved', x.campus_id, x.student_id, 'sup_meeting', m.id, jsonb_build_object('status', m.status));
  return to_jsonb(m) - 'tenant_id';
end $$;
create function public.sup_meetings_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'view');
begin return coalesce((select jsonb_agg(to_jsonb(m) - 'tenant_id' order by m.scheduled_at desc) from public.sup_meetings m where m.tenant_id = p_tenant_id and m.profile_id = x.id), '[]'::jsonb); end $$;
-- Consent is purpose-specific, attributable and revocable. Being a guardian of the child is not consent.
create function private.sup_guardian_of(p_tenant uuid, p_user uuid, p_student uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant and g.user_id = p_user and sg.student_id = p_student limit 1
$$;
create function public.sup_guardian_consent_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_purpose text, p_granted boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles; v_g uuid; c public.sup_consents;
begin
  if not private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') then raise exception 'not found' using errcode = 'P0404'; end if;
  v_g := private.sup_guardian_of(p_tenant_id, p_actor_id, p_student_id);
  if v_g is null then raise exception 'not found' using errcode = 'P0404'; end if;
  select * into x from public.sup_profiles where tenant_id = p_tenant_id and student_id = p_student_id and status <> 'closed';
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  if p_purpose not in ('plan_participation', 'share_with_teachers', 'assessment_documents', 'progress_updates') then raise exception 'unknown purpose' using errcode = '22023'; end if;
  insert into public.sup_consents (tenant_id, profile_id, guardian_id, purpose, granted, source, recorded_by, note) values (p_tenant_id, x.id, v_g, p_purpose, p_granted, 'guardian', p_actor_id, left(p_note, 300)) returning * into c;
  perform private.sp_log(p_tenant_id, p_actor_id, 'consent.' || case when p_granted then 'granted' else 'withdrawn' end, x.campus_id, x.student_id, 'sup_profile', x.id, jsonb_build_object('purpose', p_purpose));
  return jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'occurred_at', c.occurred_at);
end $$;
create function public.sup_consent_record_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_guardian_id uuid, p_purpose text, p_granted boolean, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof(p_tenant_id, p_profile_id); c public.sup_consents;
begin
  perform private.sp_need(p_tenant_id, p_actor_id, x.campus_id, 'consent_admin');
  if not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = x.student_id and sg.guardian_id = p_guardian_id) then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if p_note is null or char_length(btrim(p_note)) < 3 then raise exception 'say how the consent was given (for example, a signed form)' using errcode = '22023'; end if;
  insert into public.sup_consents (tenant_id, profile_id, guardian_id, purpose, granted, source, recorded_by, note) values (p_tenant_id, x.id, p_guardian_id, p_purpose, p_granted, 'staff_on_behalf', p_actor_id, left(btrim(p_note), 300)) returning * into c;
  perform private.sp_log(p_tenant_id, p_actor_id, 'consent.recorded', x.campus_id, x.student_id, 'sup_profile', x.id, jsonb_build_object('purpose', p_purpose, 'granted', p_granted));
  return jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'occurred_at', c.occurred_at);
end $$;
create function public.sup_consents_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_profiles := private.sup_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'manage');
begin
  return jsonb_build_object('current', coalesce((select jsonb_agg(jsonb_build_object('guardian_id', z.guardian_id, 'purpose', z.purpose, 'granted', z.granted, 'source', z.source, 'occurred_at', z.occurred_at))
      from (select distinct on (c.guardian_id, c.purpose) c.* from public.sup_consents c where c.tenant_id = p_tenant_id and c.profile_id = x.id order by c.guardian_id, c.purpose, c.occurred_at desc, c.id desc) z), '[]'::jsonb),
    'history_count', (select count(*) from public.sup_consents c where c.tenant_id = p_tenant_id and c.profile_id = x.id));
end $$;
-- The guardian view: only items staff marked as shareable, and only while this guardian's consent to progress updates stands. No needs, notes, referrals or other adults.
create function public.sup_guardian_view_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare x public.sup_profiles; v_g uuid; v_ok boolean; pl public.sup_plans;
begin
  if not private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') then raise exception 'not found' using errcode = 'P0404'; end if;
  v_g := private.sup_guardian_of(p_tenant_id, p_actor_id, p_student_id);
  select * into x from public.sup_profiles where tenant_id = p_tenant_id and student_id = p_student_id and status <> 'closed';
  if not found or v_g is null then raise exception 'not found' using errcode = 'P0404'; end if;
  select coalesce((select c.granted from public.sup_consents c where c.tenant_id = p_tenant_id and c.profile_id = x.id and c.guardian_id = v_g and c.purpose = 'progress_updates' order by c.occurred_at desc, c.id desc limit 1), false) into v_ok;
  select * into pl from public.sup_plans where tenant_id = p_tenant_id and profile_id = x.id and status = 'approved';
  return jsonb_build_object('profile_id', x.id, 'has_plan', pl.id is not null, 'progress_updates_consent', v_ok,
    'review_date', case when v_ok then pl.review_date end,
    'goals', case when v_ok then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'body', i.body, 'measure', i.measure) order by i.sort_order) from public.sup_plan_items i where i.tenant_id = p_tenant_id and i.plan_id = pl.id and i.guardian_visible), '[]'::jsonb) else '[]'::jsonb end,
    'progress', case when v_ok then coalesce((select jsonb_agg(jsonb_build_object('note', g.note, 'rating', g.rating, 'recorded_on', g.recorded_on) order by g.created_at desc) from public.sup_progress g where g.tenant_id = p_tenant_id and g.plan_id = pl.id and g.guardian_visible), '[]'::jsonb) else '[]'::jsonb end,
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'scheduled_at', m.scheduled_at, 'status', m.status) order by m.scheduled_at) from public.sup_meetings m where m.tenant_id = p_tenant_id and m.profile_id = x.id and m.guardians_invited and m.status = 'scheduled'), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('purpose', z.purpose, 'granted', z.granted)) from (select distinct on (c.purpose) c.purpose, c.granted from public.sup_consents c where c.tenant_id = p_tenant_id and c.profile_id = x.id and c.guardian_id = v_g order by c.purpose, c.occurred_at desc, c.id desc) z), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 8. Referrals and follow-up tasks (a referral gives no access to a case or a medical record)
-- ===========================================================================
create function private.sup_ref(p_tenant uuid, p_id uuid) returns public.sup_referrals language plpgsql stable security definer set search_path = '' as $$
declare r public.sup_referrals;
begin select * into r from public.sup_referrals where tenant_id = p_tenant and id = p_id; if not found then raise exception 'referral not found' using errcode = 'P0404'; end if; return r; end $$;
create function private.sup_ref_party(p_tenant uuid, p_user uuid, r public.sup_referrals) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(r.referred_by = p_user, false) or coalesce(r.assigned_to = p_user, false) or coalesce(private.sp_can(p_tenant, p_user, r.campus_id, 'referral_assign'), false)
$$;
create function public.sup_referral_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.sup_referrals; v_key text := private.sp_idem(p->>'idempotency_key'); v_campus uuid; v_prof uuid; u record;
begin
  if not private.sp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('sg_idem:' || p_tenant_id::text || v_key));
  select * into r from public.sup_referrals where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if r.referred_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(r) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  perform private.sp_student(p_tenant_id, (p->>'student_id')::uuid);
  v_campus := private.sp_campus_of(p_tenant_id, (p->>'student_id')::uuid);
  select id into v_prof from public.sup_profiles where tenant_id = p_tenant_id and student_id = (p->>'student_id')::uuid and status <> 'closed';
  insert into public.sup_referrals (tenant_id, campus_id, student_id, profile_id, to_role, reason, urgency, referred_by, idempotency_key)
  values (p_tenant_id, v_campus, (p->>'student_id')::uuid, v_prof, p->>'to_role', btrim(p->>'reason'), coalesce(p->>'urgency', 'routine'), p_actor_id, v_key) returning * into r;
  for u in select distinct d.user_id from public.sp_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and d.role = 'support_coordinator' and (d.campus_id is null or d.campus_id = v_campus) and d.user_id <> p_actor_id loop
    perform private.notify(p_tenant_id, u.user_id, 'system', 'A student support referral is waiting', 'Open the student support referrals.', null);
  end loop;
  perform private.sp_log(p_tenant_id, p_actor_id, 'referral.created', r.campus_id, r.student_id, 'sup_referral', r.id, jsonb_build_object('to_role', r.to_role));
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.sup_referral_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_referral_id uuid, p_accept boolean, p_assign_to uuid default null, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.sup_referrals; v_assignee uuid;
begin
  select * into r from public.sup_referrals where tenant_id = p_tenant_id and id = p_referral_id for update;
  if not found then raise exception 'referral not found' using errcode = 'P0404'; end if;
  if not coalesce(private.sp_ref_party_ok(p_tenant_id, p_actor_id, r), false) then raise exception 'referral not found' using errcode = 'P0404'; end if;
  if r.referred_by = p_actor_id then return private.sp_denied(p_tenant_id, p_actor_id, r.campus_id, 'sup_referral', r.id, 'self_decision'); end if;
  if r.status <> 'submitted' then raise exception 'the referral is %', r.status using errcode = 'P0409'; end if;
  if not p_accept and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  v_assignee := coalesce(p_assign_to, p_actor_id);
  if p_accept then
    if v_assignee <> p_actor_id and not private.sp_can(p_tenant_id, p_actor_id, r.campus_id, 'referral_assign') then raise exception 'not allowed' using errcode = '42501'; end if;
    if not private.sp_duty(p_tenant_id, v_assignee, array[r.to_role], r.campus_id) then raise exception 'the assignee does not hold the % duty', r.to_role using errcode = '22023'; end if;
  end if;
  update public.sup_referrals set status = case when p_accept then 'accepted' else 'rejected' end, assigned_to = case when p_accept then v_assignee end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r;
  if p_accept and r.profile_id is not null and r.to_role <> 'support_coordinator' then
    insert into public.sup_participants (tenant_id, profile_id, user_id, role, added_by) values (p_tenant_id, r.profile_id, r.assigned_to, case when r.to_role = 'counsellor' then 'counsellor' else 'special_educator' end, p_actor_id) on conflict do nothing;
  end if;
  if p_accept and r.assigned_to <> p_actor_id then perform private.notify(p_tenant_id, r.assigned_to, 'system', 'A student support referral was assigned to you', 'Open the student support referrals.', null); end if;
  perform private.notify(p_tenant_id, r.referred_by, 'system', case when p_accept then 'Your student support referral was accepted' else 'Your student support referral was not accepted' end, 'Open the student support referrals.', null);
  perform private.sp_log(p_tenant_id, p_actor_id, case when p_accept then 'referral.accepted' else 'referral.rejected' end, r.campus_id, r.student_id, 'sup_referral', r.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
create function private.sp_ref_party_ok(p_tenant uuid, p_user uuid, r public.sup_referrals) returns boolean language sql stable security definer set search_path = '' as $$
  select private.sup_ref_party(p_tenant, p_user, r) or private.sp_duty(p_tenant, p_user, array[r.to_role], r.campus_id)
$$;
create function public.sup_referral_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_referral_id uuid, p_handover_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.sup_referrals;
begin
  select * into r from public.sup_referrals where tenant_id = p_tenant_id and id = p_referral_id for update;
  if not found or not (coalesce(r.assigned_to = p_actor_id, false) or coalesce(private.sp_can(p_tenant_id, p_actor_id, r.campus_id, 'referral_assign'), false)) then raise exception 'referral not found' using errcode = 'P0404'; end if;
  if r.status <> 'accepted' then raise exception 'the referral is %', r.status using errcode = 'P0409'; end if;
  update public.sup_referrals set status = 'completed', handover_note = left(btrim(p_handover_note), 800), updated_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r;
  update public.sup_tasks set status = 'cancelled' where tenant_id = p_tenant_id and referral_id = r.id and status = 'open';
  perform private.sp_log(p_tenant_id, p_actor_id, 'referral.completed', r.campus_id, r.student_id, 'sup_referral', r.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.sup_referral_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_referral_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.sup_referrals;
begin
  select * into r from public.sup_referrals where tenant_id = p_tenant_id and id = p_referral_id for update;
  if not found or r.referred_by <> p_actor_id then raise exception 'referral not found' using errcode = 'P0404'; end if;
  if r.status <> 'submitted' then raise exception 'the referral is %', r.status using errcode = 'P0409'; end if;
  update public.sup_referrals set status = 'withdrawn', updated_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r;
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.sup_referrals_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.sp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' - 'idempotency_key' || jsonb_build_object('student_name', (select s.full_name from public.students s where s.tenant_id = r.tenant_id and s.id = r.student_id)) order by r.created_at desc)
    from (select * from public.sup_referrals x where x.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or x.status = p->>'status') and private.sp_ref_party_ok(p_tenant_id, p_actor_id, x) order by x.created_at desc limit v_limit offset v_off) r), '[]'::jsonb);
end $$;
create function public.sup_task_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.sup_tasks; r public.sup_referrals; pl public.sup_plans;
begin
  if nullif(p->>'id', '') is not null then
    select * into t from public.sup_tasks where tenant_id = p_tenant_id and id = (p->>'id')::uuid for update;
    if not found or not (t.assigned_to = p_actor_id or t.created_by = p_actor_id) then raise exception 'task not found' using errcode = 'P0404'; end if;
    update public.sup_tasks set status = coalesce(p->>'status', status), completed_at = case when p->>'status' = 'done' then now() else completed_at end where tenant_id = p_tenant_id and id = t.id returning * into t;
    return to_jsonb(t) - 'tenant_id';
  end if;
  if nullif(p->>'referral_id', '') is not null then
    r := private.sup_ref(p_tenant_id, (p->>'referral_id')::uuid);
    if not (coalesce(r.assigned_to = p_actor_id, false) or coalesce(private.sp_can(p_tenant_id, p_actor_id, r.campus_id, 'referral_assign'), false)) then raise exception 'referral not found' using errcode = 'P0404'; end if;
  else
    pl := private.sup_pln(p_tenant_id, (p->>'plan_id')::uuid); perform private.sup_prof_need(p_tenant_id, p_actor_id, pl.profile_id, 'manage');
  end if;
  if not private.sp_staff(p_tenant_id, (p->>'assigned_to')::uuid) then raise exception 'tasks go to school staff' using errcode = '22023'; end if;
  insert into public.sup_tasks (tenant_id, referral_id, plan_id, title, assigned_to, due_on, created_by) values (p_tenant_id, nullif(p->>'referral_id', '')::uuid, nullif(p->>'plan_id', '')::uuid, btrim(p->>'title'), (p->>'assigned_to')::uuid, nullif(p->>'due_on', '')::date, p_actor_id) returning * into t;
  return to_jsonb(t) - 'tenant_id';
end $$;
create function public.sup_tasks_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) - 'tenant_id' order by t.due_on nulls last), '[]'::jsonb) from public.sup_tasks t where t.tenant_id = p_tenant_id and (t.assigned_to = p_actor_id or t.created_by = p_actor_id) and t.status = 'open'
$$;

-- ===========================================================================
-- 9. Documents (M25 keeps the file; the parent plan, profile or referral is authorised first)
-- ===========================================================================
create function private.sup_doc_scope(p_tenant uuid, p_user uuid, p_type text, p_id uuid, p_write boolean) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_prof uuid; r public.sup_referrals;
begin
  if p_type = 'profile' then v_prof := p_id;
  elsif p_type = 'plan' then select profile_id into v_prof from public.sup_plans where tenant_id = p_tenant and id = p_id;
  elsif p_type = 'meeting' then select profile_id into v_prof from public.sup_meetings where tenant_id = p_tenant and id = p_id;
  elsif p_type = 'referral' then
    r := private.sup_ref(p_tenant, p_id);
    if not coalesce(private.sp_ref_party_ok(p_tenant, p_user, r), false) then raise exception 'not found' using errcode = 'P0404'; end if;
    return r.campus_id;
  end if;
  if v_prof is null then raise exception 'not found' using errcode = 'P0404'; end if;
  return (private.sup_prof_need(p_tenant, p_user, v_prof, 'manage')).campus_id;
end $$;
create function public.sup_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid, p_document_id uuid, p_kind text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid; x public.sup_documents;
begin
  if p_ref_type not in ('profile', 'plan', 'referral', 'meeting') or p_kind not in ('plan_document', 'assessment', 'consent_record', 'referral_document', 'meeting_record') then raise exception 'unknown kind' using errcode = '22023'; end if;
  v_campus := private.sup_doc_scope(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, true);
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id = p_document_id and d.status <> 'deleted') then raise exception 'document not found' using errcode = 'P0404'; end if;
  insert into public.sup_documents (tenant_id, ref_type, ref_id, document_id, kind, linked_by) values (p_tenant_id, p_ref_type, p_ref_id, p_document_id, p_kind, p_actor_id) on conflict (tenant_id, ref_type, ref_id, document_id) do update set kind = excluded.kind returning * into x;
  perform private.sp_log(p_tenant_id, p_actor_id, 'document.linked', v_campus, null, 'sup_' || p_ref_type, p_ref_id, jsonb_build_object('kind', p_kind));
  return to_jsonb(x) - 'tenant_id';
end $$;
create function public.sup_documents_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid;
begin
  v_campus := private.sup_doc_scope(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, false);
  perform private.sp_log(p_tenant_id, p_actor_id, 'document.listed', v_campus, null, 'sup_' || p_ref_type, p_ref_id, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'document_id', x.document_id, 'kind', x.kind, 'linked_at', x.created_at) order by x.created_at) from public.sup_documents x where x.tenant_id = p_tenant_id and x.ref_type = p_ref_type and x.ref_id = p_ref_id), '[]'::jsonb);
end $$;
create function public.sup_document_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_link_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.sup_documents; v_campus uuid;
begin
  select * into x from public.sup_documents where tenant_id = p_tenant_id and id = p_link_id;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  v_campus := private.sup_doc_scope(p_tenant_id, p_actor_id, x.ref_type, x.ref_id, true);
  delete from public.sup_documents where tenant_id = p_tenant_id and id = x.id;
  perform private.sp_log(p_tenant_id, p_actor_id, 'document.unlinked', v_campus, null, 'sup_' || x.ref_type, x.ref_id, '{}'::jsonb);
  return jsonb_build_object('removed', true);
end $$;

-- ===========================================================================
-- 10. Safeguarding: intake, triage, assignment, escalation, closure
--     Notifications and events carry no content: only that something needs attention (and an opaque id for events).
-- ===========================================================================
create function private.sg_event(p_tenant uuid, p_type text, p_case uuid, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, jsonb_build_object('case_id', p_case), left(p_key, 200))
$$;
-- Tell every lead who covers this campus (and the case lead) that something needs attention. The text never describes the matter.
create function private.sg_alert(p_tenant uuid, p_case public.sg_cases, p_title text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare u record;
begin
  for u in select distinct x.user_id from (
      select d.user_id from public.sp_duties d where d.tenant_id = p_tenant and d.status = 'active' and d.role = 'safeguarding_lead' and (d.campus_id is null or d.campus_id = p_case.campus_id)
      union select p_case.lead_user_id where p_case.lead_user_id is not null) x
    where x.user_id is distinct from p_case.subject_user_id and private.sp_staff(p_tenant, x.user_id) loop
    perform private.notify(p_tenant, u.user_id, 'system', p_title, 'Open the safeguarding area.', null);
  end loop;
end $$;
create function private.sg_decide(p_tenant uuid, p_actor uuid, p_case uuid, p_kind text, p_reason text, p_from text, p_to text, p_note text) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.sg_decisions (tenant_id, case_id, kind, reason_code, from_status, to_status, note, decided_by) values (p_tenant, p_case, p_kind, p_reason, p_from, p_to, left(btrim(p_note), 500), p_actor)
$$;
create function private.sg_opt_ok(p_tenant uuid, p_id uuid, p_kind text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_id is not null and not exists (select 1 from public.sp_options o where o.tenant_id = p_tenant and o.id = p_id and o.kind = p_kind and o.active) then raise exception 'unknown or inactive option' using errcode = '22023'; end if;
end $$;
create function private.sg_high(p_tenant uuid, c public.sg_cases) returns boolean language sql stable security definer set search_path = '' as $$
  select c.urgency <> 'routine' or coalesce((select o.rank >= 70 from public.sp_options o where o.tenant_id = p_tenant and o.id = c.risk_level_id), false)
$$;

-- Anyone in the school community may raise a concern, even if the details are not known. They get a receipt and nothing more.
create function public.sg_concern_submit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases; v_key text := private.sp_idem(p->>'idempotency_key'); v_role text := private.sp_role(p_tenant_id, p_actor_id); v_kind text; v_campus uuid; v_n integer; v_body text; v_student uuid := nullif(p->>'student_id', '')::uuid;
begin
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('sg_idem:' || p_tenant_id::text || v_key));
  select * into c from public.sg_cases where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if c.reporter_user_id <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return jsonb_build_object('case_no', c.case_no, 'received', true, 'replayed', true);
  end if;
  v_kind := case v_role when 'parent' then 'guardian' when 'student' then 'student' when 'alumni' then 'other' else 'staff' end;
  if v_student is not null then perform private.sp_student(p_tenant_id, v_student); v_campus := private.sp_campus_of(p_tenant_id, v_student); end if;
  if v_campus is null and v_kind = 'staff' then
    v_campus := (select (private.campus_scope_state(p_tenant_id, p_actor_id)->'campus_ids'->>0)::uuid where private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'scoped');
  end if;
  perform pg_advisory_xact_lock(hashtext('sg_case_no:' || p_tenant_id::text));
  select count(*) + 1 into v_n from public.sg_cases where tenant_id = p_tenant_id;
  insert into public.sg_cases (tenant_id, campus_id, case_no, student_id, urgency, reporter_user_id, reporter_kind, subject_user_id, idempotency_key)
  values (p_tenant_id, v_campus, 'SG-' || lpad(v_n::text, 5, '0'), v_student, case when p->>'urgency' in ('urgent', 'immediate') then p->>'urgency' else 'routine' end, p_actor_id, v_kind, nullif(p->>'subject_user_id', '')::uuid, v_key) returning * into c;
  v_body := coalesce(nullif(btrim(p->>'body'), ''), 'Details are not yet known.');
  if char_length(v_body) < 3 then v_body := 'Details are not yet known.'; end if;
  insert into public.sg_entries (tenant_id, case_id, kind, source, body, author_user_id) values (p_tenant_id, c.id, 'concern_statement', case v_kind when 'guardian' then 'guardian' when 'student' then 'student' when 'staff' then 'staff' else 'unknown' end, v_body, p_actor_id);
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'submitted', 'intake', null, 'new', null);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.submitted', c.campus_id, c.id, 'sg_case', c.id, jsonb_build_object('urgency', c.urgency));
  perform private.sg_alert(p_tenant_id, c, case when c.urgency = 'routine' then 'A safeguarding matter needs your attention' else 'An urgent safeguarding matter needs your attention' end);
  perform private.sg_event(p_tenant_id, 'safeguarding.submitted', c.id, 'sg-sub-' || c.id::text);
  return jsonb_build_object('case_no', c.case_no, 'received', true);
end $$;
create function public.sg_case_triage_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); v_from text; v_reason text := coalesce(p->>'reason_code', 'initial_triage');
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = c.id for update;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if p ? 'expected_version' and (p->>'expected_version')::integer <> c.version then raise exception 'the case changed; reload it' using errcode = 'P0409'; end if;
  if v_reason not in ('initial_triage', 'risk_assessed', 'urgent_concern', 'new_information', 'review_required') then raise exception 'reason not allowed here' using errcode = '22023'; end if;
  perform private.sg_opt_ok(p_tenant_id, nullif(p->>'category_id', '')::uuid, 'concern_category'); perform private.sg_opt_ok(p_tenant_id, nullif(p->>'risk_level_id', '')::uuid, 'risk_level');
  if p->>'urgency' is not null and p->>'urgency' not in ('routine', 'urgent', 'immediate') then raise exception 'unknown urgency' using errcode = '22023'; end if;
  v_from := c.status;
  update public.sg_cases set category_id = coalesce(nullif(p->>'category_id', '')::uuid, category_id), risk_level_id = coalesce(nullif(p->>'risk_level_id', '')::uuid, risk_level_id), urgency = coalesce(p->>'urgency', urgency),
    review_date = coalesce(nullif(p->>'review_date', '')::date, review_date), status = case when status = 'new' then 'triaged' else status end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, case when v_from = 'new' then 'triage' else 'risk' end, v_reason, v_from, c.status, p->>'note');
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.triaged', c.campus_id, c.id, 'sg_case', c.id, jsonb_build_object('urgency', c.urgency));
  if c.urgency <> 'routine' then perform private.sg_alert(p_tenant_id, c, 'An urgent safeguarding matter needs your attention'); end if;
  return private.sg_cj(p_tenant_id, p_actor_id, c, false);
end $$;
create function public.sg_case_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_lead_user_id uuid, p_reason_code text default 'lead_assigned', p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'lead'); v_from text;
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = c.id for update;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if p_reason_code not in ('lead_assigned', 'lead_changed', 'conflict_of_interest') then raise exception 'reason not allowed here' using errcode = '22023'; end if;
  if p_lead_user_id = c.subject_user_id or p_lead_user_id = c.reporter_user_id then return private.sp_denied(p_tenant_id, p_actor_id, c.campus_id, 'sg_case', c.id, 'conflict_of_interest'); end if;
  if not private.sp_duty(p_tenant_id, p_lead_user_id, array['safeguarding_lead', 'safeguarding_officer'], c.campus_id) then raise exception 'the person does not hold a safeguarding duty here' using errcode = '22023'; end if;
  v_from := c.status;
  update public.sg_cases set lead_user_id = p_lead_user_id, status = case when status in ('new', 'triaged') then 'open' else status end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'assign', p_reason_code, v_from, c.status, p_note);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.assigned', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  if p_lead_user_id <> p_actor_id then perform private.notify(p_tenant_id, p_lead_user_id, 'system', 'A safeguarding matter needs your attention', 'Open the safeguarding area.', null); end if;
  return private.sg_cj(p_tenant_id, p_actor_id, c, false);
end $$;
create function public.sg_case_escalate_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); v_from text; v_ext boolean := coalesce((p->>'external')::boolean, false); v_reason text := coalesce(p->>'reason_code', 'threshold_met');
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = c.id for update;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if v_reason not in ('urgent_concern', 'threshold_met', 'external_referral_needed', 'review_required') then raise exception 'reason not allowed here' using errcode = '22023'; end if;
  if p->>'urgency' is not null and p->>'urgency' not in ('urgent', 'immediate') then raise exception 'escalation raises urgency' using errcode = '22023'; end if;
  v_from := c.status;
  update public.sg_cases set status = 'escalated', urgency = case when p->>'urgency' = 'immediate' or urgency = 'immediate' then 'immediate' else coalesce(p->>'urgency', case when urgency = 'routine' then 'urgent' else urgency end) end,
    m22_referral_id = coalesce(nullif(p->>'m22_referral_id', '')::uuid, m22_referral_id), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, case when v_ext then 'external_referral' else 'escalate' end, v_reason, v_from, 'escalated', p->>'note');
  perform private.sg_log(p_tenant_id, p_actor_id, case when v_ext then 'case.external_referral' else 'case.escalated' end, c.campus_id, c.id, 'sg_case', c.id, jsonb_build_object('urgency', c.urgency));
  perform private.sg_alert(p_tenant_id, c, 'An urgent safeguarding matter needs your attention');
  perform private.sg_event(p_tenant_id, 'safeguarding.escalated', c.id, 'sg-esc-' || c.id::text || '-' || c.version::text);
  return private.sg_cj(p_tenant_id, p_actor_id, c, false);
end $$;
-- A high-priority case is never closed quietly: only a lead, with a reason code and a written note, and nothing may still be open.
create function public.sg_case_close_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_reason_code text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); v_from text;
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = c.id for update;
  if c.status = 'closed' then raise exception 'the case is already closed' using errcode = 'P0409'; end if;
  if p_reason_code not in ('actions_complete', 'no_further_action') then raise exception 'reason not allowed here' using errcode = '22023'; end if;
  if p_note is null or char_length(btrim(p_note)) < 10 then raise exception 'a closing note of at least 10 characters is required' using errcode = '22023'; end if;
  if c.status = 'new' then raise exception 'triage the case before closing it' using errcode = 'P0409'; end if;
  if private.sg_high(p_tenant_id, c) and private.sg_level(p_tenant_id, p_actor_id, c) <> 'lead' then return private.sp_denied(p_tenant_id, p_actor_id, c.campus_id, 'sg_case', c.id, 'high_priority_close'); end if;
  if exists (select 1 from public.sg_actions a where a.tenant_id = p_tenant_id and a.case_id = c.id and a.status = 'open') then raise exception 'complete or cancel the open actions first' using errcode = 'P0409'; end if;
  v_from := c.status;
  update public.sg_cases set status = 'closed', closed_by = p_actor_id, closed_at = now(), closure_reason = left(btrim(p_note), 400), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'close', p_reason_code, v_from, 'closed', p_note);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.closed', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  update public.sg_access set status = 'ended' where tenant_id = p_tenant_id and case_id = c.id and status = 'active' and role = 'investigator';
  return private.sg_cj(p_tenant_id, p_actor_id, c, false);
end $$;
create function public.sg_case_reopen_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_reason_code text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'lead');
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = c.id for update;
  if c.status <> 'closed' then raise exception 'only a closed case can be reopened' using errcode = 'P0409'; end if;
  if p_reason_code not in ('new_information', 'review_required') then raise exception 'reason not allowed here' using errcode = '22023'; end if;
  if p_note is null or char_length(btrim(p_note)) < 10 then raise exception 'a note of at least 10 characters is required' using errcode = '22023'; end if;
  update public.sg_cases set status = 'open', closed_by = null, closed_at = null, closure_reason = null, reopened_count = reopened_count + 1, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'reopen', p_reason_code, 'closed', 'open', p_note);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.reopened', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  perform private.sg_alert(p_tenant_id, c, 'A safeguarding matter was reopened');
  return private.sg_cj(p_tenant_id, p_actor_id, c, false);
end $$;

-- ===========================================================================
-- 11. Case record: append-only entries with provenance, actions, access, documents
-- ===========================================================================
create function public.sg_entry_add_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); e public.sg_entries; v_kind text := p->>'kind';
begin
  if c.status = 'closed' then raise exception 'the case is closed: reopen it first' using errcode = 'P0409'; end if;
  if v_kind not in ('observation', 'disclosure', 'follow_up', 'action_taken', 'referral', 'review_outcome', 'meeting', 'triage_note', 'concern_statement') then raise exception 'unknown entry kind' using errcode = '22023'; end if;
  insert into public.sg_entries (tenant_id, case_id, kind, source, body, author_user_id) values (p_tenant_id, c.id, v_kind, p->>'source', btrim(p->>'body'), p_actor_id) returning * into e;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.entry_added', c.campus_id, c.id, 'sg_entry', e.id, jsonb_build_object('kind', v_kind));
  return jsonb_build_object('id', e.id, 'kind', e.kind, 'source', e.source, 'created_at', e.created_at);
end $$;
-- A mistake is never edited away: a correction is a new entry that points at the original and names who wrote it.
create function public.sg_entry_correct_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_entry_id uuid, p_body text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); e public.sg_entries;
begin
  if c.status = 'closed' then raise exception 'the case is closed: reopen it first' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.sg_entries where tenant_id = p_tenant_id and case_id = c.id and id = p_entry_id) then raise exception 'entry not found' using errcode = 'P0404'; end if;
  insert into public.sg_entries (tenant_id, case_id, kind, source, body, corrects_entry_id, author_user_id) values (p_tenant_id, c.id, 'correction', 'staff', btrim(p_body), p_entry_id, p_actor_id) returning * into e;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.entry_corrected', c.campus_id, c.id, 'sg_entry', e.id, '{}'::jsonb);
  return jsonb_build_object('id', e.id, 'kind', e.kind, 'corrects_entry_id', e.corrects_entry_id, 'created_at', e.created_at);
end $$;
create function public.sg_action_save_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); a public.sg_actions; v_owner uuid;
begin
  if nullif(p->>'id', '') is null then
    if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
    v_owner := (p->>'owner_user_id')::uuid;
    if v_owner = c.subject_user_id or not private.sp_duty(p_tenant_id, v_owner, array['safeguarding_lead', 'safeguarding_officer'], c.campus_id) then raise exception 'an action goes to someone who holds a safeguarding duty here' using errcode = '22023'; end if;
    insert into public.sg_actions (tenant_id, case_id, body, owner_user_id, due_on, created_by) values (p_tenant_id, c.id, btrim(p->>'body'), v_owner, (p->>'due_on')::date, p_actor_id) returning * into a;
    if v_owner <> p_actor_id then perform private.notify(p_tenant_id, v_owner, 'system', 'A safeguarding follow-up is due', 'Open the safeguarding area.', null); end if;
  else
    select * into a from public.sg_actions where tenant_id = p_tenant_id and case_id = c.id and id = (p->>'id')::uuid for update;
    if not found then raise exception 'action not found' using errcode = 'P0404'; end if;
    if a.status <> 'open' then raise exception 'the action is %', a.status using errcode = 'P0409'; end if;
    if p->>'status' not in ('done', 'cancelled') then raise exception 'unknown status' using errcode = '22023'; end if;
    update public.sg_actions set status = p->>'status', completed_by = p_actor_id, completed_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  end if;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.action_' || a.status, c.campus_id, c.id, 'sg_action', a.id, '{}'::jsonb);
  return to_jsonb(a) - 'tenant_id';
end $$;
create function public.sg_access_grant_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_user_id uuid, p_role text, p_expires_at timestamptz default null, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'lead'); x public.sg_access;
begin
  if p_role not in ('investigator', 'reviewer') then raise exception 'unknown access role' using errcode = '22023'; end if;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if p_user_id = c.subject_user_id or p_user_id = c.reporter_user_id then return private.sp_denied(p_tenant_id, p_actor_id, c.campus_id, 'sg_case', c.id, 'conflict_of_interest'); end if;
  if not private.sp_duty(p_tenant_id, p_user_id, array['safeguarding_lead', 'safeguarding_officer', 'safeguarding_auditor'], c.campus_id) then raise exception 'the person does not hold a safeguarding duty here' using errcode = '22023'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'expiry must be in the future' using errcode = '22023'; end if;
  insert into public.sg_access (tenant_id, case_id, user_id, role, expires_at, granted_by) values (p_tenant_id, c.id, p_user_id, p_role, p_expires_at, p_actor_id) returning * into x;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'access_grant', 'investigator_needed', c.status, c.status, p_note);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.access_granted', c.campus_id, c.id, 'sg_access', x.id, jsonb_build_object('role', p_role));
  perform private.notify(p_tenant_id, p_user_id, 'system', 'A safeguarding matter needs your attention', 'Open the safeguarding area.', null);
  return jsonb_build_object('id', x.id, 'user_id', x.user_id, 'role', x.role, 'expires_at', x.expires_at);
end $$;
create function public.sg_access_end_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_access_id uuid, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'lead'); x public.sg_access;
begin
  update public.sg_access set status = 'ended' where tenant_id = p_tenant_id and case_id = c.id and id = p_access_id and status = 'active' returning * into x;
  if not found then raise exception 'access not found' using errcode = 'P0404'; end if;
  perform private.sg_decide(p_tenant_id, p_actor_id, c.id, 'access_end', 'access_withdrawn', c.status, c.status, p_note);
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.access_ended', c.campus_id, c.id, 'sg_access', x.id, '{}'::jsonb);
  return jsonb_build_object('id', x.id, 'status', x.status);
end $$;
-- A person who was told a matter needs attention records that they actually opened it. A queued notification is not receipt.
create function public.sg_ack_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'read'); a public.sg_acks;
begin
  insert into public.sg_acks (tenant_id, case_id, user_id) values (p_tenant_id, c.id, p_actor_id) on conflict (tenant_id, case_id, user_id) do nothing returning * into a;
  if a.id is null then select * into a from public.sg_acks where tenant_id = p_tenant_id and case_id = c.id and user_id = p_actor_id; return jsonb_build_object('acknowledged_at', a.acknowledged_at, 'replayed', true); end if;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.acknowledged', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  return jsonb_build_object('acknowledged_at', a.acknowledged_at);
end $$;
create function public.sg_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_document_id uuid, p_kind text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'write'); x public.sg_documents;
begin
  if p_kind not in ('evidence', 'attachment', 'meeting_record', 'referral_document') then raise exception 'unknown kind' using errcode = '22023'; end if;
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id = p_document_id and d.status <> 'deleted') then raise exception 'document not found' using errcode = 'P0404'; end if;
  insert into public.sg_documents (tenant_id, case_id, document_id, kind, linked_by) values (p_tenant_id, c.id, p_document_id, p_kind, p_actor_id) on conflict (tenant_id, case_id, document_id) do update set kind = excluded.kind returning * into x;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.document_linked', c.campus_id, c.id, 'sg_document', x.id, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('id', x.id, 'document_id', x.document_id, 'kind', x.kind);
end $$;
create function public.sg_documents_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'read');
begin
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.documents_listed', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'document_id', x.document_id, 'kind', x.kind, 'linked_at', x.created_at) order by x.created_at) from public.sg_documents x where x.tenant_id = p_tenant_id and x.case_id = c.id), '[]'::jsonb);
end $$;
create function public.sg_document_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_link_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases := private.sg_case_need(p_tenant_id, p_actor_id, p_case_id, 'lead');
begin
  delete from public.sg_documents where tenant_id = p_tenant_id and case_id = c.id and id = p_link_id;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.document_unlinked', c.campus_id, c.id, 'sg_document', p_link_id, '{}'::jsonb);
  return jsonb_build_object('removed', true);
end $$;

-- ===========================================================================
-- 12. Reading cases. Every read of a case is itself recorded. Lists never carry narrative.
-- ===========================================================================
create function private.sg_cj(p_tenant uuid, p_actor uuid, c public.sg_cases, p_full boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v text := private.sg_level(p_tenant, p_actor, c); j jsonb;
begin
  j := jsonb_build_object('id', c.id, 'case_no', c.case_no, 'campus_id', c.campus_id, 'status', c.status, 'urgency', c.urgency, 'category_id', c.category_id, 'risk_level_id', c.risk_level_id, 'lead_user_id', c.lead_user_id,
    'review_date', c.review_date, 'reporter_kind', c.reporter_kind, 'reopened_count', c.reopened_count, 'version', c.version, 'created_at', c.created_at, 'updated_at', c.updated_at, 'closed_at', c.closed_at, 'your_access', v,
    'acknowledged', exists (select 1 from public.sg_acks a where a.tenant_id = p_tenant and a.case_id = c.id and a.user_id = p_actor));
  if not p_full then return j; end if;
  return j || jsonb_build_object('student_id', c.student_id, 'closure_reason', c.closure_reason, 'm22_referral_id', c.m22_referral_id,
    'reporter_user_id', case when v = 'lead' then c.reporter_user_id end,
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'source', e.source, 'body', e.body, 'corrects_entry_id', e.corrects_entry_id, 'author_user_id', e.author_user_id, 'created_at', e.created_at) order by e.created_at) from public.sg_entries e where e.tenant_id = p_tenant and e.case_id = c.id), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'reason_code', d.reason_code, 'from_status', d.from_status, 'to_status', d.to_status, 'note', d.note, 'decided_by', d.decided_by, 'created_at', d.created_at) order by d.created_at) from public.sg_decisions d where d.tenant_id = p_tenant and d.case_id = c.id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'body', a.body, 'owner_user_id', a.owner_user_id, 'due_on', a.due_on, 'status', a.status, 'completed_at', a.completed_at) order by a.due_on) from public.sg_actions a where a.tenant_id = p_tenant and a.case_id = c.id), '[]'::jsonb),
    'access', case when v = 'lead' then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'user_id', x.user_id, 'role', x.role, 'expires_at', x.expires_at) order by x.created_at) from public.sg_access x where x.tenant_id = p_tenant and x.case_id = c.id and x.status = 'active'), '[]'::jsonb) end,
    'acknowledgements', coalesce((select jsonb_agg(jsonb_build_object('user_id', k.user_id, 'acknowledged_at', k.acknowledged_at)) from public.sg_acks k where k.tenant_id = p_tenant and k.case_id = c.id), '[]'::jsonb));
end $$;
create function public.sg_case_get_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases;
begin
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = p_case_id;
  if not found then return jsonb_build_object('denied', 'not_permitted'); end if;
  if private.sg_level(p_tenant_id, p_actor_id, c) = 'none' then
    -- A refused read of a real case is recorded; the caller cannot tell it from a case that does not exist.
    perform private.sg_log(p_tenant_id, p_actor_id, 'security.case_read_denied', null, p_case_id, 'sg_case', p_case_id, '{}'::jsonb);
    return jsonb_build_object('denied', 'not_permitted');
  end if;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.read', c.campus_id, c.id, 'sg_case', c.id, jsonb_build_object('level', private.sg_level(p_tenant_id, p_actor_id, c)));
  return private.sg_cj(p_tenant_id, p_actor_id, c, true);
end $$;
create function public.sg_cases_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 100); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); r jsonb;
begin
  if not private.sp_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(private.sg_cj(p_tenant_id, p_actor_id, x, false) order by x.urgency desc, x.created_at), '[]'::jsonb) into r
  from (select * from public.sg_cases s where s.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or s.status = p->>'status') and (nullif(p->>'urgency', '') is null or s.urgency = p->>'urgency')
          and (nullif(p->>'campus_id', '') is null or s.campus_id = (p->>'campus_id')::uuid) and private.sg_level(p_tenant_id, p_actor_id, s) <> 'none' order by s.created_at limit v_limit offset v_off) x;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.listed', null, null, 'sg_case', null, jsonb_build_object('count', jsonb_array_length(r)));
  return r;
end $$;

-- ===========================================================================
-- 13. Break-glass: one case, read-only, at most four hours, a written justification, reviewed afterwards by someone else.
--     Only a principal or super admin may ask; it never writes, and the person concerned is excluded.
-- ===========================================================================
create function public.sg_breakglass_request_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_reason text, p_hours integer, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.sg_cases; b public.sg_breakglass; v_key text := private.sp_idem(p_idempotency_key);
begin
  perform pg_advisory_xact_lock(hashtext('sg_idem:' || p_tenant_id::text || v_key));
  select * into b from public.sg_breakglass where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if b.user_id <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return jsonb_build_object('id', b.id, 'expires_at', b.expires_at, 'replayed', true); end if;
  select * into c from public.sg_cases where tenant_id = p_tenant_id and id = p_case_id;
  if not found or not private.sp_is_admin(p_tenant_id, p_actor_id) or not private.sp_covers(p_tenant_id, p_actor_id, c.campus_id) or c.subject_user_id = p_actor_id or c.reporter_user_id = p_actor_id then
    if found then perform private.sg_log(p_tenant_id, p_actor_id, 'security.breakglass_denied', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb); end if;
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 20 then raise exception 'a justification of at least 20 characters is required' using errcode = '22023'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 4 then raise exception 'access lasts between 1 and 4 hours' using errcode = '22023'; end if;
  insert into public.sg_breakglass (tenant_id, case_id, user_id, reason, expires_at, idempotency_key) values (p_tenant_id, c.id, p_actor_id, left(btrim(p_reason), 400), now() + make_interval(hours => p_hours), v_key) returning * into b;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.breakglass_opened', c.campus_id, c.id, 'sg_breakglass', b.id, jsonb_build_object('hours', p_hours));
  perform private.sg_alert(p_tenant_id, c, 'Emergency access to a safeguarding matter was used');
  perform private.sg_event(p_tenant_id, 'safeguarding.breakglass', c.id, 'sg-bg-' || b.id::text);
  return jsonb_build_object('id', b.id, 'expires_at', b.expires_at);
end $$;
create function public.sg_breakglass_review_v1(p_tenant_id uuid, p_actor_id uuid, p_breakglass_id uuid, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare b public.sg_breakglass; c public.sg_cases;
begin
  select * into b from public.sg_breakglass where tenant_id = p_tenant_id and id = p_breakglass_id for update;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  c := private.sg_case_need(p_tenant_id, p_actor_id, b.case_id, 'lead');
  if b.user_id = p_actor_id then return private.sp_denied(p_tenant_id, p_actor_id, c.campus_id, 'sg_breakglass', b.id, 'self_review'); end if;
  if b.reviewed_at is not null then raise exception 'already reviewed' using errcode = 'P0409'; end if;
  if p_note is null or char_length(btrim(p_note)) < 5 then raise exception 'a review note is required' using errcode = '22023'; end if;
  update public.sg_breakglass set reviewed_by = p_actor_id, reviewed_at = now(), review_note = left(btrim(p_note), 300), expires_at = least(expires_at, now()) where tenant_id = p_tenant_id and id = b.id;
  perform private.sg_log(p_tenant_id, p_actor_id, 'case.breakglass_reviewed', c.campus_id, c.id, 'sg_breakglass', b.id, '{}'::jsonb);
  return jsonb_build_object('id', b.id, 'reviewed', true);
end $$;
create function public.sg_breakglass_pending_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sp_duty_any(p_tenant_id, p_actor_id, array['safeguarding_lead', 'safeguarding_auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'case_id', b.case_id, 'user_id', b.user_id, 'reason', b.reason, 'expires_at', b.expires_at, 'created_at', b.created_at) order by b.created_at)
    from public.sg_breakglass b join public.sg_cases c on c.tenant_id = b.tenant_id and c.id = b.case_id
    where b.tenant_id = p_tenant_id and b.reviewed_at is null and b.user_id <> p_actor_id and private.sp_duty(p_tenant_id, p_actor_id, array['safeguarding_lead', 'safeguarding_auditor'], c.campus_id) and c.subject_user_id is distinct from p_actor_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 14. Aggregate reports (small groups hidden), audit views, and the daily sweep
-- ===========================================================================
create function private.sp_small(p_n bigint) returns jsonb language sql immutable set search_path = '' as $$ select case when p_n < 5 then to_jsonb('<5'::text) else to_jsonb(p_n) end $$;
create function public.sg_report_v1(p_tenant_id uuid, p_actor_id uuid, p_campus_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.sp_need(p_tenant_id, p_actor_id, p_campus_id, 'sg_report');
  if p_campus_id is null and not private.sp_covers(p_tenant_id, p_actor_id, null) then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(s, private.sp_small(n)) from (select status s, count(*) n from public.sg_cases where tenant_id = p_tenant_id and (p_campus_id is null or campus_id = p_campus_id) group by 1) z), '{}'::jsonb),
    'by_urgency', coalesce((select jsonb_object_agg(s, private.sp_small(n)) from (select urgency s, count(*) n from public.sg_cases where tenant_id = p_tenant_id and status <> 'closed' and (p_campus_id is null or campus_id = p_campus_id) group by 1) z), '{}'::jsonb),
    'overdue_actions', private.sp_small((select count(*) from public.sg_actions a join public.sg_cases c on c.tenant_id = a.tenant_id and c.id = a.case_id where a.tenant_id = p_tenant_id and a.status = 'open' and a.due_on < private.sp_today() and (p_campus_id is null or c.campus_id = p_campus_id))),
    'reviews_due', private.sp_small((select count(*) from public.sg_cases where tenant_id = p_tenant_id and status <> 'closed' and review_date <= private.sp_today() and (p_campus_id is null or campus_id = p_campus_id))),
    'escalated_open', private.sp_small((select count(*) from public.sg_cases where tenant_id = p_tenant_id and status = 'escalated' and (p_campus_id is null or campus_id = p_campus_id))),
    'closed_total', private.sp_small((select count(*) from public.sg_cases where tenant_id = p_tenant_id and status = 'closed' and (p_campus_id is null or campus_id = p_campus_id))),
    'median_hours_to_triage', (select case when count(*) >= 5 then round((percentile_cont(0.5) within group (order by extract(epoch from d.created_at - c.created_at) / 3600))::numeric, 1) end
        from public.sg_cases c join lateral (select min(x.created_at) created_at from public.sg_decisions x where x.tenant_id = c.tenant_id and x.case_id = c.id and x.kind = 'triage') d on d.created_at is not null where c.tenant_id = p_tenant_id and (p_campus_id is null or c.campus_id = p_campus_id))
  ) into r;
  perform private.sg_log(p_tenant_id, p_actor_id, 'report.viewed', p_campus_id, null, 'sg_report', null, '{}'::jsonb);
  return r;
end $$;
create function public.sup_report_v1(p_tenant_id uuid, p_actor_id uuid, p_campus_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.sp_need(p_tenant_id, p_actor_id, p_campus_id, 'sup_report');
  if p_campus_id is null and not private.sp_covers(p_tenant_id, p_actor_id, null) then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'active_profiles', private.sp_small((select count(*) from public.sup_profiles where tenant_id = p_tenant_id and status = 'active' and (p_campus_id is null or campus_id = p_campus_id))),
    'active_plans', private.sp_small((select count(*) from public.sup_plans pl join public.sup_profiles p on p.tenant_id = pl.tenant_id and p.id = pl.profile_id where pl.tenant_id = p_tenant_id and pl.status = 'approved' and (p_campus_id is null or p.campus_id = p_campus_id))),
    'reviews_due', private.sp_small((select count(*) from public.sup_profiles where tenant_id = p_tenant_id and status = 'active' and review_due <= private.sp_today() and (p_campus_id is null or campus_id = p_campus_id))),
    'accommodations_by_kind', coalesce((select jsonb_object_agg(k, private.sp_small(n)) from (select a.kind k, count(*) n from public.sup_accommodations a join public.sup_profiles p on p.tenant_id = a.tenant_id and p.id = a.profile_id where a.tenant_id = p_tenant_id and a.status = 'approved' and (p_campus_id is null or p.campus_id = p_campus_id) group by 1) z), '{}'::jsonb),
    'referrals_by_status', coalesce((select jsonb_object_agg(s, private.sp_small(n)) from (select status s, count(*) n from public.sup_referrals where tenant_id = p_tenant_id and (p_campus_id is null or campus_id = p_campus_id) group by 1) z), '{}'::jsonb),
    'median_hours_to_referral_decision', (select case when count(*) >= 5 then round((percentile_cont(0.5) within group (order by extract(epoch from decided_at - created_at) / 3600))::numeric, 1) end from public.sup_referrals where tenant_id = p_tenant_id and decided_at is not null and (p_campus_id is null or campus_id = p_campus_id)),
    'overdue_tasks', private.sp_small((select count(*) from public.sup_tasks where tenant_id = p_tenant_id and status = 'open' and due_on < private.sp_today()))
  ) into r;
  perform private.sp_log(p_tenant_id, p_actor_id, 'report.viewed', p_campus_id, null, 'sup_report', null, '{}'::jsonb);
  return r;
end $$;
-- The audit views show who did what, when. They never show a narrative, and reading them is itself recorded.
create function public.sg_audit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 100), 1), 500); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); r jsonb;
begin
  if not private.sp_duty_any(p_tenant_id, p_actor_id, array['safeguarding_auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'occurred_at', a.occurred_at, 'action', a.action, 'actor_user_id', a.actor_user_id, 'actor_role', a.actor_role, 'campus_id', a.campus_id, 'case_id', a.case_id, 'ref_type', a.ref_type, 'meta', a.meta) order by a.occurred_at desc), '[]'::jsonb) into r
  from (select * from public.sg_audit x where x.tenant_id = p_tenant_id and (nullif(p->>'case_id', '') is null or x.case_id = (p->>'case_id')::uuid) and (nullif(p->>'action', '') is null or x.action = p->>'action')
          and private.sp_duty(p_tenant_id, p_actor_id, array['safeguarding_auditor'], x.campus_id) order by x.occurred_at desc limit v_limit offset v_off) a;
  perform private.sg_log(p_tenant_id, p_actor_id, 'audit.viewed', null, null, 'sg_audit', null, '{}'::jsonb);
  return r;
end $$;
create function public.sp_audit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 100), 1), 500); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); r jsonb;
begin
  if not private.sp_duty_any(p_tenant_id, p_actor_id, array['support_auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'occurred_at', a.occurred_at, 'action', a.action, 'actor_user_id', a.actor_user_id, 'campus_id', a.campus_id, 'student_id', a.student_id, 'ref_type', a.ref_type, 'ref_id', a.ref_id) order by a.occurred_at desc), '[]'::jsonb) into r
  from (select * from public.sp_audit x where x.tenant_id = p_tenant_id and x.action not like 'duty.%' and (nullif(p->>'student_id', '') is null or x.student_id = (p->>'student_id')::uuid) and (x.campus_id is null or private.sp_duty(p_tenant_id, p_actor_id, array['support_auditor'], x.campus_id))
          order by x.occurred_at desc limit v_limit offset v_off) a;
  perform private.sp_log(p_tenant_id, p_actor_id, 'audit.viewed', null, null, 'sp_audit', null, '{}'::jsonb);
  return r;
end $$;
-- Daily sweep (cron, service role only): expire lapsed access and accommodations, remind owners, and escalate an urgent concern nobody has acknowledged.
create function public.sp_sweep_v1(p_tenant_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare n_acc integer; n_access integer; n_rem integer := 0; n_esc integer := 0; a record; c public.sg_cases;
begin
  update public.sup_accommodations set status = 'expired', updated_at = now() where status = 'approved' and effective_to < private.sp_today() and (p_tenant_id is null or tenant_id = p_tenant_id); get diagnostics n_acc = row_count;
  update public.sg_access set status = 'ended' where status = 'active' and expires_at <= now() and (p_tenant_id is null or tenant_id = p_tenant_id); get diagnostics n_access = row_count;
  for a in select x.* from public.sg_actions x where x.status = 'open' and x.due_on < private.sp_today() and (p_tenant_id is null or x.tenant_id = p_tenant_id) loop
    perform private.notify(a.tenant_id, a.owner_user_id, 'system', 'A safeguarding follow-up is overdue', 'Open the safeguarding area.', null); n_rem := n_rem + 1;
  end loop;
  for c in select * from public.sg_cases s where s.status in ('new', 'triaged') and s.urgency <> 'routine' and s.created_at < now() - interval '1 hour' and (p_tenant_id is null or s.tenant_id = p_tenant_id)
      and not exists (select 1 from public.sg_acks k where k.tenant_id = s.tenant_id and k.case_id = s.id) loop
    perform private.sg_alert(c.tenant_id, c, 'An urgent safeguarding matter has not been acknowledged'); n_esc := n_esc + 1;
    perform private.sg_log(c.tenant_id, null, 'case.unacknowledged_alert', c.campus_id, c.id, 'sg_case', c.id, '{}'::jsonb);
  end loop;
  return jsonb_build_object('accommodations_expired', n_acc, 'access_ended', n_access, 'reminders', n_rem, 'unacknowledged_alerts', n_esc);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.sp_immutable() from public, anon, authenticated;
grant execute on function private.sp_immutable() to service_role;
revoke all on function private.sp_no_truncate() from public, anon, authenticated;
grant execute on function private.sp_no_truncate() to service_role;
revoke all on function private.sup_plan_frozen() from public, anon, authenticated;
grant execute on function private.sup_plan_frozen() to service_role;
revoke all on function private.sg_case_guard() from public, anon, authenticated;
grant execute on function private.sg_case_guard() to service_role;
revoke all on function private.sp_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.sp_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.sg_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.sg_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.sp_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_role(uuid,uuid) to service_role;
revoke all on function private.sp_staff(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_staff(uuid,uuid) to service_role;
revoke all on function private.sp_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_is_admin(uuid,uuid) to service_role;
revoke all on function private.sp_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.sp_duty(uuid,uuid,text[],uuid) from public, anon, authenticated;
grant execute on function private.sp_duty(uuid,uuid,text[],uuid) to service_role;
revoke all on function private.sp_duty_any(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function private.sp_duty_any(uuid,uuid,text[]) to service_role;
revoke all on function private.sp_denied(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.sp_denied(uuid,uuid,uuid,text,uuid,text) to service_role;
revoke all on function private.sp_idem(text) from public, anon, authenticated;
grant execute on function private.sp_idem(text) to service_role;
revoke all on function private.sp_today() from public, anon, authenticated;
grant execute on function private.sp_today() to service_role;
revoke all on function private.sp_campus_of(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_campus_of(uuid,uuid) to service_role;
revoke all on function private.sp_student(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sp_student(uuid,uuid) to service_role;
revoke all on function private.sp_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.sp_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.sp_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.sp_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.sup_level(uuid,uuid,public.sup_profiles) from public, anon, authenticated;
grant execute on function private.sup_level(uuid,uuid,public.sup_profiles) to service_role;
revoke all on function private.sup_prof(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sup_prof(uuid,uuid) to service_role;
revoke all on function private.sup_prof_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.sup_prof_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.sg_cs(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sg_cs(uuid,uuid) to service_role;
revoke all on function private.sg_level(uuid,uuid,public.sg_cases) from public, anon, authenticated;
grant execute on function private.sg_level(uuid,uuid,public.sg_cases) to service_role;
revoke all on function private.sg_case_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.sg_case_need(uuid,uuid,uuid,text) to service_role;
revoke all on function public.sp_duty_assign_v1(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.sp_duty_assign_v1(uuid,uuid,uuid,text,uuid) to service_role;
revoke all on function public.sp_duty_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sp_duty_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sp_duty_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sp_duty_list_v1(uuid,uuid) to service_role;
revoke all on function public.sp_my_duties_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sp_my_duties_v1(uuid,uuid) to service_role;
revoke all on function public.sp_option_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sp_option_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sp_options_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sp_options_v1(uuid,uuid,text) to service_role;
revoke all on function private.sup_pj(public.sup_profiles,text) from public, anon, authenticated;
grant execute on function private.sup_pj(public.sup_profiles,text) to service_role;
revoke all on function private.sup_cats_ok(uuid,uuid[],text) from public, anon, authenticated;
grant execute on function private.sup_cats_ok(uuid,uuid[],text) to service_role;
revoke all on function public.sup_profile_save_v1(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.sup_profile_save_v1(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.sup_profile_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_profile_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_profiles_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_profiles_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_profile_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.sup_profile_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.sup_participant_set_v1(uuid,uuid,uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.sup_participant_set_v1(uuid,uuid,uuid,uuid,text,boolean) to service_role;
revoke all on function private.sup_pln(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sup_pln(uuid,uuid) to service_role;
revoke all on function private.sup_plj(public.sup_plans,boolean) from public, anon, authenticated;
grant execute on function private.sup_plj(public.sup_plans,boolean) to service_role;
revoke all on function private.sup_item_add(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function private.sup_item_add(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.sup_plan_create_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_plan_create_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_plan_item_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_plan_item_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_plan_submit_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_plan_submit_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_plan_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.sup_plan_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.sup_plan_archive_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sup_plan_archive_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.sup_plans_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_plans_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_plan_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_plan_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_progress_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_progress_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_accommodation_request_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_accommodation_request_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_accommodation_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.sup_accommodation_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.sup_accommodation_withdraw_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sup_accommodation_withdraw_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.sup_accommodations_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_accommodations_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_meeting_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_meeting_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_meetings_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_meetings_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.sup_guardian_of(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.sup_guardian_of(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_guardian_consent_v1(uuid,uuid,uuid,text,boolean,text) from public, anon, authenticated;
grant execute on function public.sup_guardian_consent_v1(uuid,uuid,uuid,text,boolean,text) to service_role;
revoke all on function public.sup_consent_record_v1(uuid,uuid,uuid,uuid,text,boolean,text) from public, anon, authenticated;
grant execute on function public.sup_consent_record_v1(uuid,uuid,uuid,uuid,text,boolean,text) to service_role;
revoke all on function public.sup_consents_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_consents_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_guardian_view_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_guardian_view_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.sup_ref(uuid,uuid) from public, anon, authenticated;
grant execute on function private.sup_ref(uuid,uuid) to service_role;
revoke all on function private.sup_ref_party(uuid,uuid,public.sup_referrals) from public, anon, authenticated;
grant execute on function private.sup_ref_party(uuid,uuid,public.sup_referrals) to service_role;
revoke all on function public.sup_referral_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_referral_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_referral_decide_v1(uuid,uuid,uuid,boolean,uuid,text) from public, anon, authenticated;
grant execute on function public.sup_referral_decide_v1(uuid,uuid,uuid,boolean,uuid,text) to service_role;
revoke all on function private.sp_ref_party_ok(uuid,uuid,public.sup_referrals) from public, anon, authenticated;
grant execute on function private.sp_ref_party_ok(uuid,uuid,public.sup_referrals) to service_role;
revoke all on function public.sup_referral_complete_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sup_referral_complete_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.sup_referral_withdraw_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_referral_withdraw_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_referrals_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_referrals_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_task_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sup_task_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sup_tasks_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_tasks_v1(uuid,uuid) to service_role;
revoke all on function private.sup_doc_scope(uuid,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function private.sup_doc_scope(uuid,uuid,text,uuid,boolean) to service_role;
revoke all on function public.sup_document_link_v1(uuid,uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sup_document_link_v1(uuid,uuid,text,uuid,uuid,text) to service_role;
revoke all on function public.sup_documents_v1(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.sup_documents_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.sup_document_unlink_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_document_unlink_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.sg_event(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.sg_event(uuid,text,uuid,text) to service_role;
revoke all on function private.sg_alert(uuid,public.sg_cases,text) from public, anon, authenticated;
grant execute on function private.sg_alert(uuid,public.sg_cases,text) to service_role;
revoke all on function private.sg_decide(uuid,uuid,uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function private.sg_decide(uuid,uuid,uuid,text,text,text,text,text) to service_role;
revoke all on function private.sg_opt_ok(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.sg_opt_ok(uuid,uuid,text) to service_role;
revoke all on function private.sg_high(uuid,public.sg_cases) from public, anon, authenticated;
grant execute on function private.sg_high(uuid,public.sg_cases) to service_role;
revoke all on function public.sg_concern_submit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_concern_submit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_case_triage_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_case_triage_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_case_assign_v1(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.sg_case_assign_v1(uuid,uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.sg_case_escalate_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_case_escalate_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_case_close_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.sg_case_close_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.sg_case_reopen_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.sg_case_reopen_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.sg_entry_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_entry_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_entry_correct_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sg_entry_correct_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.sg_action_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_action_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_access_grant_v1(uuid,uuid,uuid,uuid,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.sg_access_grant_v1(uuid,uuid,uuid,uuid,text,timestamptz,text) to service_role;
revoke all on function public.sg_access_end_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sg_access_end_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.sg_ack_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_ack_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sg_document_link_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sg_document_link_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.sg_documents_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_documents_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sg_document_unlink_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_document_unlink_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function private.sg_cj(uuid,uuid,public.sg_cases,boolean) from public, anon, authenticated;
grant execute on function private.sg_cj(uuid,uuid,public.sg_cases,boolean) to service_role;
revoke all on function public.sg_case_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_case_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sg_cases_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_cases_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sg_breakglass_request_v1(uuid,uuid,uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.sg_breakglass_request_v1(uuid,uuid,uuid,text,integer,text) to service_role;
revoke all on function public.sg_breakglass_review_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sg_breakglass_review_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.sg_breakglass_pending_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_breakglass_pending_v1(uuid,uuid) to service_role;
revoke all on function private.sp_small(bigint) from public, anon, authenticated;
grant execute on function private.sp_small(bigint) to service_role;
revoke all on function public.sg_report_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sg_report_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sup_report_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.sup_report_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.sg_audit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sg_audit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sp_audit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.sp_audit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.sp_sweep_v1(uuid) from public, anon, authenticated;
grant execute on function public.sp_sweep_v1(uuid) to service_role;
