-- Module 22: Medical and Student Welfare.
-- Medical and welfare data live in their own tables (med_*, wel_*), apart from the student profile (M3). Nothing here is readable by the browser: every table has row level security
-- forced and no client grant, so the only way in is the service-role functions below (public.medical_*_v1, public.welfare_*_v1), which decide what each person may see, check the
-- campus (M28) and the family relationship (M4 when installed, else M3), and write an access log. The older student_health_profiles / infirmary_visits tables of the welfare module are
-- left as they are for the existing screens; this module is the source of truth for new medical work.
--
-- Who may do what (decided inside the functions):
--   principal, super_admin      read medical records and the dashboards, designate staff, see safeguarding cases, review emergency access, run maintenance
--   designated 'medical'        (nurse, doctor) write and read medical records at their campus
--   designated 'counsellor'     counselling cases and notes at their campus
--   designated 'safeguarding'   safeguarding cases and notes (together with principals)
--   teacher                     alert card (allergies, conditions that need action, emergency contact) for students they teach; incident reports and welfare referrals
--   admin_staff                 incident reports and welfare referrals only
--   parent                      their own verified child's summary, notices and immunizations; never welfare notes
-- Anyone on staff may open a recorded, time-limited emergency access for a student on their campus; principals and medical staff are told at once.

-- ===========================================================================
-- 1. Tables
-- ===========================================================================
create table public.med_designations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  user_id     uuid not null,
  role        text not null check (role in ('medical', 'counsellor', 'safeguarding')),
  campus_id   uuid,
  active      boolean not null default true,
  granted_by  uuid not null,
  granted_at  timestamptz not null default now(),
  revoked_by  uuid,
  revoked_at  timestamptz,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index med_designations_active_uq on public.med_designations (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where active;
create index med_designations_user_idx on public.med_designations (tenant_id, user_id) where active;

create table public.med_profiles (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  blood_group text not null default 'unknown' check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  height_cm   numeric(5,1) check (height_cm is null or height_cm between 30 and 250),
  weight_kg   numeric(5,1) check (weight_kg is null or weight_kg between 2 and 300),
  physician_name  text check (physician_name is null or char_length(physician_name) between 2 and 120),
  physician_phone text check (physician_phone is null or physician_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  history_summary text check (history_summary is null or char_length(history_summary) <= 2000),
  emergency_treatment_note text check (emergency_treatment_note is null or char_length(emergency_treatment_note) <= 500),
  version     integer not null default 1,
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, student_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);

create table public.med_conditions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  kind        text not null check (kind in ('allergy', 'chronic', 'disability', 'dietary', 'other')),
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  severity    text not null default 'moderate' check (severity in ('mild', 'moderate', 'severe', 'life_threatening')),
  reaction    text check (reaction is null or char_length(reaction) <= 300),
  action_plan text check (action_plan is null or char_length(action_plan) <= 800),
  is_alert    boolean not null default false,          -- shown on the teacher alert card
  status      text not null default 'active' check (status in ('active', 'resolved')),
  onset_on    date,
  version     integer not null default 1,
  created_by  uuid not null,
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_conditions_student_idx on public.med_conditions (tenant_id, student_id, status);
create index med_conditions_alert_idx on public.med_conditions (tenant_id, campus_id) where is_alert and status = 'active';

create table public.med_contacts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  guardian_id uuid,                                     -- a guardian is referenced, never copied (name and phone come from the guardian record)
  full_name   text check (full_name is null or char_length(btrim(full_name)) between 2 and 120),
  phone       text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  relationship text check (relationship is null or char_length(relationship) between 2 and 60),
  priority    integer not null default 1 check (priority between 1 and 9),
  can_authorize_treatment boolean not null default false,
  active      boolean not null default true,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((guardian_id is not null) or (full_name is not null and phone is not null)),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index med_contacts_student_idx on public.med_contacts (tenant_id, student_id, priority) where active;

create table public.med_consents (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  guardian_id uuid not null,
  kind        text not null check (kind in ('medication_administration', 'emergency_treatment', 'data_sharing', 'screening', 'counselling')),
  scope       text check (scope is null or char_length(scope) between 2 and 200),     -- for data_sharing: who the data may go to
  valid_from  date not null default current_date,
  valid_to    date,
  status      text not null default 'active' check (status in ('active', 'revoked')),
  evidence_ref text check (evidence_ref is null or evidence_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now(),
  revoked_by  uuid,
  revoked_at  timestamptz,
  revoke_reason text,
  check (valid_to is null or valid_to >= valid_from),
  check (kind <> 'data_sharing' or scope is not null),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index med_consents_student_idx on public.med_consents (tenant_id, student_id, kind) where status = 'active';

create table public.med_supplies (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  category    text not null check (category in ('medicine', 'first_aid', 'equipment', 'consumable')),
  unit        text not null default 'unit' check (char_length(unit) between 1 and 20),
  reorder_level numeric(10,2) not null default 0 check (reorder_level >= 0),
  controlled  boolean not null default false,
  active      boolean not null default true,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index med_supplies_name_uq on public.med_supplies (tenant_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where active;

create table public.med_batches (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  supply_id   uuid not null,
  batch_no    text not null check (char_length(btrim(batch_no)) between 1 and 60),
  expiry_on   date not null,
  qty_received numeric(10,2) not null check (qty_received > 0),
  qty_remaining numeric(10,2) not null check (qty_remaining >= 0),
  status      text not null default 'active' check (status in ('active', 'expired', 'discarded', 'used_up')),
  received_by uuid not null,
  received_at timestamptz not null default now(),
  unique (tenant_id, supply_id, batch_no),
  check (qty_remaining <= qty_received),
  foreign key (tenant_id, supply_id) references public.med_supplies (tenant_id, id)
);
create index med_batches_expiry_idx on public.med_batches (tenant_id, expiry_on) where status = 'active';

create table public.med_medications (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  name        text not null check (char_length(btrim(name)) between 2 and 120),
  dose        text not null check (char_length(btrim(dose)) between 1 and 80),
  route       text not null default 'oral' check (route in ('oral', 'inhaled', 'topical', 'injection', 'drops', 'other')),
  frequency   text not null check (char_length(btrim(frequency)) between 2 and 120),
  min_interval_hours numeric(5,1) check (min_interval_hours is null or min_interval_hours between 0.5 and 72),
  max_doses_per_day integer check (max_doses_per_day is null or max_doses_per_day between 1 and 24),
  prescriber  text check (prescriber is null or char_length(prescriber) between 2 and 120),
  instructions text check (instructions is null or char_length(instructions) <= 500),
  starts_on   date not null default current_date,
  ends_on     date,
  requires_consent boolean not null default true,
  supply_id   uuid,
  status      text not null default 'active' check (status in ('active', 'stopped')),
  stopped_reason text,
  version     integer not null default 1,
  created_by  uuid not null,
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, supply_id) references public.med_supplies (tenant_id, id)
);
create index med_medications_student_idx on public.med_medications (tenant_id, student_id, status);

create table public.med_administrations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  medication_id uuid not null,
  student_id  uuid not null,
  outcome     text not null check (outcome in ('given', 'refused', 'missed', 'held')),
  dose_given  text,
  administered_at timestamptz not null default now(),
  administered_by uuid not null,
  witness_user_id uuid,
  emergency_override boolean not null default false,
  note        text check (note is null or char_length(note) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at  timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, medication_id) references public.med_medications (tenant_id, id)
);
create index med_administrations_med_idx on public.med_administrations (tenant_id, medication_id, administered_at desc);
create index med_administrations_student_idx on public.med_administrations (tenant_id, student_id, administered_at desc);

create table public.med_visits (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  visit_no    text not null,
  visited_at  timestamptz not null default now(),
  complaint   text not null check (char_length(btrim(complaint)) between 3 and 500),
  vitals      jsonb not null default '{}'::jsonb check (jsonb_typeof(vitals) = 'object' and length(vitals::text) <= 500),
  assessment  text check (assessment is null or char_length(assessment) <= 1000),
  treatment   text check (treatment is null or char_length(treatment) <= 1000),
  outcome     text check (outcome is null or outcome in ('returned_to_class', 'rested_in_clinic', 'sent_home', 'referred_to_hospital', 'follow_up_needed')),
  follow_up_on date,
  status      text not null default 'open' check (status in ('open', 'closed')),
  attended_by uuid not null,
  incident_id uuid,
  closed_by   uuid,
  closed_at   timestamptz,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, visit_no),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_visits_student_idx on public.med_visits (tenant_id, student_id, visited_at desc);
create index med_visits_day_idx on public.med_visits (tenant_id, campus_id, visited_at desc);

create table public.med_incidents (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  incident_no text not null,
  kind        text not null check (kind in ('injury', 'illness', 'accident', 'allergic_reaction', 'other')),
  severity    text not null default 'minor' check (severity in ('minor', 'moderate', 'serious', 'critical')),
  occurred_at timestamptz not null,
  location    text check (location is null or char_length(location) <= 120),
  description text not null check (char_length(btrim(description)) between 5 and 1500),
  first_aid   text check (first_aid is null or char_length(first_aid) <= 800),
  witnesses   text check (witnesses is null or char_length(witnesses) <= 300),
  status      text not null default 'reported' check (status in ('reported', 'under_care', 'reviewed', 'closed')),
  hospital_referral boolean not null default false,
  reported_by uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  closed_at   timestamptz,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, incident_no),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_incidents_student_idx on public.med_incidents (tenant_id, student_id, occurred_at desc);
create index med_incidents_open_idx on public.med_incidents (tenant_id, campus_id, status) where status <> 'closed';
alter table public.med_visits add constraint med_visits_incident_fk foreign key (tenant_id, incident_id) references public.med_incidents (tenant_id, id);

create table public.med_incident_events (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  incident_id uuid not null,
  kind        text not null check (kind in ('reported', 'first_aid', 'guardian_called', 'ambulance_called', 'hospital_transfer', 'cpr_aed', 'observation', 'reviewed', 'closed')),
  actor_user_id uuid not null,
  note        text check (note is null or char_length(note) <= 500),
  at          timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, incident_id) references public.med_incidents (tenant_id, id)
);
create index med_incident_events_idx on public.med_incident_events (tenant_id, incident_id, seq);

create table public.med_notices (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  guardian_id uuid not null,
  source_kind text not null check (source_kind in ('visit', 'incident', 'emergency_access', 'medication', 'immunization', 'screening')),
  source_id   uuid not null,
  urgency     text not null default 'info' check (urgency in ('info', 'urgent')),
  status      text not null default 'delivered' check (status in ('delivered', 'no_login', 'acknowledged')),
  delivered_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  created_by  uuid not null,
  unique (tenant_id, source_kind, source_id, guardian_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index med_notices_guardian_idx on public.med_notices (tenant_id, guardian_id, delivered_at desc);
create index med_notices_student_idx on public.med_notices (tenant_id, student_id, delivered_at desc);

create table public.med_documents (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  doc_kind    text not null check (doc_kind in ('medical_certificate', 'prescription', 'vaccination_card', 'consent_form', 'report', 'other')),
  label       text check (label is null or char_length(label) <= 120),
  document_ref text not null check (document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  valid_from  date,
  valid_to    date,
  visit_id    uuid,
  incident_id uuid,
  status      text not null default 'active' check (status in ('active', 'removed')),
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  removed_by  uuid,
  removed_at  timestamptz,
  check (valid_to is null or valid_from is null or valid_to >= valid_from),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create unique index med_documents_ref_uq on public.med_documents (tenant_id, student_id, document_ref) where status = 'active';

create table public.med_immunizations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  vaccine     text not null check (char_length(btrim(vaccine)) between 2 and 80),
  dose_no     integer not null default 1 check (dose_no between 1 and 10),
  status      text not null default 'due' check (status in ('given', 'due', 'overdue', 'exempt')),
  given_on    date,
  due_on      date,
  batch_no    text,
  facility    text check (facility is null or char_length(facility) <= 120),
  exemption_reason text,
  document_ref text check (document_ref is null or document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  recorded_by uuid not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (status <> 'given' or given_on is not null),
  check (status <> 'exempt' or exemption_reason is not null),
  check (status not in ('due', 'overdue') or due_on is not null),
  unique (tenant_id, student_id, vaccine, dose_no),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_immunizations_due_idx on public.med_immunizations (tenant_id, due_on) where status in ('due', 'overdue');

create table public.med_screenings (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  kind        text not null check (kind in ('vision', 'hearing', 'dental', 'height_weight', 'general')),
  screened_on date not null,
  result      jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object' and length(result::text) <= 600),
  outcome     text not null check (outcome in ('normal', 'follow_up', 'referred')),
  follow_up_on date,
  note        text check (note is null or char_length(note) <= 500),
  recorded_by uuid not null,
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_screenings_student_idx on public.med_screenings (tenant_id, student_id, screened_on desc);

create table public.med_stock_movements (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  supply_id   uuid not null,
  batch_id    uuid,
  kind        text not null check (kind in ('receive', 'dispense', 'adjust', 'discard')),
  qty         numeric(10,2) not null,
  ref_kind    text,
  ref_id      uuid,
  note        text check (note is null or char_length(note) <= 300),
  actor_user_id uuid not null,
  at          timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, supply_id) references public.med_supplies (tenant_id, id)
);
create index med_stock_movements_idx on public.med_stock_movements (tenant_id, supply_id, seq);

create table public.wel_referrals (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  referral_no text not null,
  route       text not null check (route in ('counselling', 'safeguarding')),
  urgency     text not null default 'routine' check (urgency in ('routine', 'soon', 'urgent')),
  reason      text not null check (char_length(btrim(reason)) between 10 and 1000),
  status      text not null default 'submitted' check (status in ('submitted', 'accepted', 'declined', 'completed')),
  referred_by uuid not null,
  decided_by  uuid,
  decided_at  timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  case_id     uuid,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, referral_no),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index wel_referrals_queue_idx on public.wel_referrals (tenant_id, route, status, created_at);
create index wel_referrals_by_idx on public.wel_referrals (tenant_id, referred_by, created_at desc);

create table public.wel_cases (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  case_no     text not null,
  kind        text not null check (kind in ('wellbeing', 'counselling', 'safeguarding')),
  concern     text not null check (char_length(btrim(concern)) between 5 and 300),
  severity    text not null default 'moderate' check (severity in ('low', 'moderate', 'high', 'critical')),
  status      text not null default 'open' check (status in ('open', 'in_progress', 'escalated', 'closed')),
  assigned_to uuid,
  opened_by   uuid not null,
  escalated_at timestamptz,
  closed_by   uuid,
  closed_at   timestamptz,
  closure_note text,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, case_no),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index wel_cases_student_idx on public.wel_cases (tenant_id, student_id, created_at desc);
create index wel_cases_open_idx on public.wel_cases (tenant_id, kind, status) where status <> 'closed';
alter table public.wel_referrals add constraint wel_referrals_case_fk foreign key (tenant_id, case_id) references public.wel_cases (tenant_id, id);

create table public.wel_case_notes (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  case_id     uuid not null,
  author_id   uuid not null,
  body        text not null check (char_length(btrim(body)) between 3 and 4000),
  created_at  timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, case_id) references public.wel_cases (tenant_id, id)
);
create index wel_case_notes_idx on public.wel_case_notes (tenant_id, case_id, seq);

create table public.wel_followups (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  case_id     uuid not null,
  due_on      date not null,
  purpose     text not null check (char_length(btrim(purpose)) between 3 and 200),
  assigned_to uuid not null,
  status      text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  done_at     timestamptz,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, case_id) references public.wel_cases (tenant_id, id)
);
create index wel_followups_due_idx on public.wel_followups (tenant_id, due_on) where status = 'open';

create table public.wel_case_events (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  case_id     uuid not null,
  kind        text not null check (kind in ('opened', 'assigned', 'status_changed', 'escalated', 'followup_set', 'followup_done', 'closed', 'note_added')),
  actor_user_id uuid not null,
  detail      jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and length(detail::text) <= 500),
  at          timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, case_id) references public.wel_cases (tenant_id, id)
);
create index wel_case_events_idx on public.wel_case_events (tenant_id, case_id, seq);

create table public.med_emergency_access (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  actor_user_id uuid not null,
  actor_role  text not null,
  reason      text not null check (char_length(btrim(reason)) between 10 and 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default clock_timestamp(),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_emergency_access_idx on public.med_emergency_access (tenant_id, created_at desc);
create index med_emergency_access_actor_idx on public.med_emergency_access (tenant_id, actor_user_id, created_at desc);

create table public.med_access_log (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity,
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid,
  actor_user_id uuid not null,
  actor_role  text not null,
  action      text not null check (char_length(action) between 3 and 80),
  category    text not null check (category in ('medical', 'welfare', 'safeguarding', 'emergency', 'family', 'inventory', 'admin')),
  emergency   boolean not null default false,
  at          timestamptz not null default clock_timestamp()
);
create index med_access_log_idx on public.med_access_log (tenant_id, seq desc);
create index med_access_log_student_idx on public.med_access_log (tenant_id, student_id, seq desc);

create table public.med_disclosures (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  campus_id   uuid,
  student_id  uuid not null,
  consent_id  uuid not null,
  recipient   text not null check (char_length(btrim(recipient)) between 2 and 200),
  categories  text[] not null check (cardinality(categories) between 1 and 8),
  purpose     text not null check (char_length(btrim(purpose)) between 5 and 300),
  disclosed_by uuid not null,
  at          timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index med_disclosures_idx on public.med_disclosures (tenant_id, student_id, at desc);

create table public.med_maintenance_runs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  run_date    date not null,
  summary     jsonb not null default '{}'::jsonb,
  run_by      uuid not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, run_date)
);

-- ===========================================================================
-- 2. Row level security: forced, and no client grant at all (everything goes through the functions below)
-- ===========================================================================
alter table public.med_designations     enable row level security; alter table public.med_designations     force row level security;
alter table public.med_profiles         enable row level security; alter table public.med_profiles         force row level security;
alter table public.med_conditions       enable row level security; alter table public.med_conditions       force row level security;
alter table public.med_contacts         enable row level security; alter table public.med_contacts         force row level security;
alter table public.med_consents         enable row level security; alter table public.med_consents         force row level security;
alter table public.med_supplies         enable row level security; alter table public.med_supplies         force row level security;
alter table public.med_batches          enable row level security; alter table public.med_batches          force row level security;
alter table public.med_medications      enable row level security; alter table public.med_medications      force row level security;
alter table public.med_administrations  enable row level security; alter table public.med_administrations  force row level security;
alter table public.med_visits           enable row level security; alter table public.med_visits           force row level security;
alter table public.med_incidents        enable row level security; alter table public.med_incidents        force row level security;
alter table public.med_incident_events  enable row level security; alter table public.med_incident_events  force row level security;
alter table public.med_notices          enable row level security; alter table public.med_notices          force row level security;
alter table public.med_documents        enable row level security; alter table public.med_documents        force row level security;
alter table public.med_immunizations    enable row level security; alter table public.med_immunizations    force row level security;
alter table public.med_screenings       enable row level security; alter table public.med_screenings       force row level security;
alter table public.med_stock_movements  enable row level security; alter table public.med_stock_movements  force row level security;
alter table public.wel_referrals        enable row level security; alter table public.wel_referrals        force row level security;
alter table public.wel_cases            enable row level security; alter table public.wel_cases            force row level security;
alter table public.wel_case_notes       enable row level security; alter table public.wel_case_notes       force row level security;
alter table public.wel_followups        enable row level security; alter table public.wel_followups        force row level security;
alter table public.wel_case_events      enable row level security; alter table public.wel_case_events      force row level security;
alter table public.med_emergency_access enable row level security; alter table public.med_emergency_access force row level security;
alter table public.med_access_log       enable row level security; alter table public.med_access_log       force row level security;
alter table public.med_disclosures      enable row level security; alter table public.med_disclosures      force row level security;
alter table public.med_maintenance_runs enable row level security; alter table public.med_maintenance_runs force row level security;

revoke all on public.med_designations, public.med_profiles, public.med_conditions, public.med_contacts, public.med_consents, public.med_supplies, public.med_batches, public.med_medications,
  public.med_administrations, public.med_visits, public.med_incidents, public.med_incident_events, public.med_notices, public.med_documents, public.med_immunizations, public.med_screenings,
  public.med_stock_movements, public.wel_referrals, public.wel_cases, public.wel_case_notes, public.wel_followups, public.wel_case_events, public.med_emergency_access, public.med_access_log,
  public.med_disclosures, public.med_maintenance_runs from public, anon, authenticated, service_role;
grant select on public.med_designations, public.med_profiles, public.med_conditions, public.med_contacts, public.med_consents, public.med_supplies, public.med_batches, public.med_medications,
  public.med_administrations, public.med_visits, public.med_incidents, public.med_incident_events, public.med_notices, public.med_documents, public.med_immunizations, public.med_screenings,
  public.med_stock_movements, public.wel_referrals, public.wel_cases, public.wel_case_notes, public.wel_followups, public.wel_case_events, public.med_emergency_access, public.med_access_log,
  public.med_disclosures, public.med_maintenance_runs to service_role;

-- ===========================================================================
-- 3. The record of what happened cannot be edited or deleted, by anyone, ever (not even the function owner or the service role)
-- ===========================================================================
create function private.med_append_only() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'medical and welfare history is append-only' using errcode = 'P0414'; end $$;
revoke all on function private.med_append_only() from public, anon, authenticated;
create trigger med_administrations_immutable before update or delete on public.med_administrations for each row execute function private.med_append_only();
create trigger med_incident_events_immutable before update or delete on public.med_incident_events for each row execute function private.med_append_only();
create trigger med_stock_movements_immutable before update or delete on public.med_stock_movements for each row execute function private.med_append_only();
create trigger wel_case_notes_immutable before update or delete on public.wel_case_notes for each row execute function private.med_append_only();
create trigger wel_case_events_immutable before update or delete on public.wel_case_events for each row execute function private.med_append_only();
create trigger med_emergency_access_immutable before update or delete on public.med_emergency_access for each row execute function private.med_append_only();
create trigger med_access_log_immutable before update or delete on public.med_access_log for each row execute function private.med_append_only();
create trigger med_disclosures_immutable before update or delete on public.med_disclosures for each row execute function private.med_append_only();
create function private.med_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'medical and welfare history is append-only' using errcode = 'P0414'; end $$;
revoke all on function private.med_no_truncate() from public, anon, authenticated;
create trigger med_administrations_no_truncate before truncate on public.med_administrations for each statement execute function private.med_no_truncate();
create trigger med_incident_events_no_truncate before truncate on public.med_incident_events for each statement execute function private.med_no_truncate();
create trigger med_stock_movements_no_truncate before truncate on public.med_stock_movements for each statement execute function private.med_no_truncate();
create trigger wel_case_notes_no_truncate before truncate on public.wel_case_notes for each statement execute function private.med_no_truncate();
create trigger wel_case_events_no_truncate before truncate on public.wel_case_events for each statement execute function private.med_no_truncate();
create trigger med_emergency_access_no_truncate before truncate on public.med_emergency_access for each statement execute function private.med_no_truncate();
create trigger med_access_log_no_truncate before truncate on public.med_access_log for each statement execute function private.med_no_truncate();
create trigger med_disclosures_no_truncate before truncate on public.med_disclosures for each statement execute function private.med_no_truncate();


-- ===========================================================================
-- 4. Helpers (private)
-- ===========================================================================
create function private.med_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create function private.med_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.med_is_lead(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.med_role(p_tenant, p_user) in ('super_admin', 'principal'), false)
$$;
create function private.med_designated(p_tenant uuid, p_user uuid, p_role text, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.med_role(p_tenant, p_user) not in ('parent', 'student'), false)
     and exists (select 1 from public.med_designations d where d.tenant_id = p_tenant and d.user_id = p_user and d.role = p_role and d.active
                  and (d.campus_id is null or p_campus is null or d.campus_id = p_campus))
     and private.campus_allows_user(p_tenant, p_user, p_campus)
$$;
create function private.med_has_desig(p_tenant uuid, p_user uuid, p_role text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.med_role(p_tenant, p_user) not in ('parent', 'student'), false) and exists (select 1 from public.med_designations d where d.tenant_id = p_tenant and d.user_id = p_user and d.role = p_role and d.active)
$$;
-- Whether this person works with medical (or welfare) records at all, wherever; the campus is then applied row by row.
create function private.med_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.med_is_lead(p_tenant, p_user) or private.med_has_desig(p_tenant, p_user, 'medical')
$$;
create function private.wel_any(p_tenant uuid, p_user uuid, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
  select private.med_is_lead(p_tenant, p_user) or private.med_has_desig(p_tenant, p_user, case when p_kind = 'safeguarding' then 'safeguarding' else 'counsellor' end)
$$;
create function private.med_can_read(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select (private.med_is_lead(p_tenant, p_user) and private.campus_allows_user(p_tenant, p_user, p_campus)) or private.med_designated(p_tenant, p_user, 'medical', p_campus)
$$;
create function private.med_student_campus(p_tenant uuid, p_student uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student
     and p.valid_from <= private.med_today() and (p.valid_to is null or p.valid_to >= private.med_today()) order by p.valid_from desc limit 1
$$;
-- One gate for every student-scoped call. Out of scope or unknown is "not found" (existence is not revealed); in scope but not allowed is a plain refusal.
--   read: principals and medical staff.  write: medical staff.  report: anyone who may record an incident or a referral.  any: any active staff at the campus.
create function private.med_gate(p_tenant uuid, p_user uuid, p_student uuid, p_mode text) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_campus uuid; v_role text := private.med_role(p_tenant, p_user);
begin
  if v_role is null or v_role in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null) then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := private.med_student_campus(p_tenant, p_student);
  if not private.campus_allows_user(p_tenant, p_user, v_campus) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_mode = 'read' and not private.med_can_read(p_tenant, p_user, v_campus) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if p_mode = 'write' and not private.med_designated(p_tenant, p_user, 'medical', v_campus) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if p_mode = 'report' and not (private.med_can_read(p_tenant, p_user, v_campus) or v_role = 'admin_staff'
        or private.med_designated(p_tenant, p_user, 'counsellor', v_campus) or private.med_designated(p_tenant, p_user, 'safeguarding', v_campus)
        or (v_role = 'teacher' and private.teacher_sees_student(p_tenant, p_user, p_student))) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if p_mode = 'any' and v_role not in ('super_admin', 'principal', 'admin_staff', 'teacher') then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  return v_campus;
end $$;

create function private.med_log(p_tenant uuid, p_campus uuid, p_actor uuid, p_student uuid, p_action text, p_category text, p_emergency boolean default false) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.med_access_log (tenant_id, campus_id, student_id, actor_user_id, actor_role, action, category, emergency) values (p_tenant, p_campus, p_student, p_actor, coalesce(private.med_role(p_tenant, p_actor), 'unknown'), p_action, p_category, p_emergency)
$$;
create function private.med_audit(p_tenant uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_campus uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  select private.library_audit(p_tenant, p_actor, coalesce(private.med_role(p_tenant, p_actor), 'unknown'), p_action, p_type, p_id::text, coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('campus_id', p_campus))
$$;
create function private.med_next_no(p_tenant uuid, p_prefix text, p_table text) returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_n integer; v_day text := to_char(private.med_today(), 'YYYYMMDD');
begin
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || ':' || p_prefix || v_day, 22));
  execute format('select count(*) + 1 from public.%I where tenant_id = $1 and %I like $2', p_table, case p_table when 'med_visits' then 'visit_no' when 'med_incidents' then 'incident_no' when 'wel_referrals' then 'referral_no' else 'case_no' end)
    into v_n using p_tenant, p_prefix || '/' || v_day || '/%';
  return p_prefix || '/' || v_day || '/' || lpad(v_n::text, 3, '0');
end $$;

-- Is this the guardian of this child, for this purpose? M4 verdict when M4 is installed (verified, undisputed, custody restrictions, category grants), otherwise the M3 link.
create function private.med_guardian_verdict(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text) returns text language plpgsql stable security definer set search_path = '' as $$
declare v_r text;
begin
  if not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.guardian_id = p_guardian) then return 'no_link'; end if;
  if to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null then
    execute 'select private.fam_access_reason($1, $2, $3, $4, $5)' into v_r using p_tenant, p_student, p_guardian, p_category, p_mode;
    return coalesce(v_r, 'unknown');
  end if;
  return 'allowed';
end $$;
-- The guardian row of a signed-in parent for this child, only when allowed to see health information.
create function private.med_parent_guardian(p_tenant uuid, p_user uuid, p_student uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare g uuid;
begin
  if private.med_role(p_tenant, p_user) is distinct from 'parent' then return null; end if;
  for g in select gu.id from public.guardians gu where gu.tenant_id = p_tenant and gu.user_id = p_user loop
    if private.med_guardian_verdict(p_tenant, p_student, g, 'health', 'access') = 'allowed' then return g; end if;
  end loop;
  return null;
end $$;

-- Tell the guardians who are allowed to be contacted (M4 'contact' verdict, so a no-contact order is respected) and are on the child's record. In-app now; one notice per guardian per event.
create function private.med_notify_guardians(p_tenant uuid, p_campus uuid, p_student uuid, p_kind text, p_source uuid, p_urgency text, p_actor uuid, p_title text, p_body text) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_id uuid; v_n integer := 0; v_name text; v_verdict text;
begin
  select s.full_name into v_name from public.students s where s.tenant_id = p_tenant and s.id = p_student;
  for r in select g.id, g.user_id from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant and sg.student_id = p_student loop
    v_verdict := private.med_guardian_verdict(p_tenant, p_student, r.id, case when p_urgency = 'urgent' then 'emergency' else 'health' end, 'contact');
    -- A verified guardian with no health grant is still told that something urgent happened (no detail is sent); a no-contact order, an unverified link or an inactive guardian is never told.
    if v_verdict <> 'allowed' and not (p_urgency = 'urgent' and v_verdict = 'category_not_granted') then continue; end if;
    insert into public.med_notices (tenant_id, campus_id, student_id, guardian_id, source_kind, source_id, urgency, status, created_by)
    values (p_tenant, p_campus, p_student, r.id, p_kind, p_source, p_urgency, case when r.user_id is null then 'no_login' else 'delivered' end, p_actor) on conflict do nothing returning id into v_id;
    if v_id is not null then
      v_n := v_n + 1;
      if r.user_id is not null then perform private.notify(p_tenant, r.user_id, 'system', p_title, replace(p_body, '{student}', coalesce(v_name, 'your child')), '/portal/parent/health'); end if;
    end if;
    v_id := null;
  end loop;
  return v_n;
end $$;
-- Tell the people who run medical care and welfare at this campus: principals plus designated staff.
create function private.med_notify_staff(p_tenant uuid, p_campus uuid, p_roles text[], p_title text, p_body text, p_url text default null) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in select distinct u.user_id from (
      select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('principal', 'super_admin')
      union select d.user_id from public.med_designations d where d.tenant_id = p_tenant and d.active and d.role = any (p_roles) and (d.campus_id is null or p_campus is null or d.campus_id = p_campus)) u loop
    if private.campus_allows_user(p_tenant, r.user_id, p_campus) then perform private.notify(p_tenant, r.user_id, 'system', p_title, p_body, p_url); v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Pull stock out of the batches that expire first, never an expired batch. Returns false (and takes nothing) when there is not enough.
create function private.med_stock_take(p_tenant uuid, p_supply uuid, p_qty numeric, p_actor uuid, p_ref_kind text, p_ref uuid, p_campus uuid) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare b record; v_left numeric := p_qty; v_take numeric; v_avail numeric;
begin
  select coalesce(sum(qty_remaining), 0) into v_avail from public.med_batches where tenant_id = p_tenant and supply_id = p_supply and status = 'active' and expiry_on >= private.med_today();
  if v_avail < p_qty then return false; end if;
  for b in select * from public.med_batches where tenant_id = p_tenant and supply_id = p_supply and status = 'active' and expiry_on >= private.med_today() and qty_remaining > 0 order by expiry_on, received_at for update loop
    exit when v_left <= 0;
    v_take := least(b.qty_remaining, v_left);
    update public.med_batches set qty_remaining = qty_remaining - v_take, status = case when qty_remaining - v_take = 0 then 'used_up' else status end where id = b.id;
    insert into public.med_stock_movements (tenant_id, campus_id, supply_id, batch_id, kind, qty, ref_kind, ref_id, actor_user_id) values (p_tenant, p_campus, p_supply, b.id, 'dispense', -v_take, p_ref_kind, p_ref, p_actor);
    v_left := v_left - v_take;
  end loop;
  return true;
end $$;

create function private.med_cond_json(c public.med_conditions, p_plan boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'severity', c.severity, 'reaction', c.reaction, 'action_plan', case when p_plan then c.action_plan end, 'is_alert', c.is_alert, 'status', c.status, 'onset_on', c.onset_on, 'version', c.version)
$$;
-- Emergency contacts as one list; a guardian is read from the guardian record, never copied.
create function private.med_contacts_json(p_tenant uuid, p_student uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'guardian_id', c.guardian_id, 'name', coalesce(g.full_name, c.full_name), 'phone', coalesce(g.phone, c.phone), 'relationship', coalesce(c.relationship, 'guardian'),
         'priority', c.priority, 'can_authorize_treatment', c.can_authorize_treatment) order by c.priority, c.created_at), '[]'::jsonb)
    from public.med_contacts c left join public.guardians g on g.tenant_id = c.tenant_id and g.id = c.guardian_id where c.tenant_id = p_tenant and c.student_id = p_student and c.active
$$;
create function private.med_meds_json(p_tenant uuid, p_student uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'dose', m.dose, 'route', m.route, 'frequency', m.frequency, 'starts_on', m.starts_on, 'ends_on', m.ends_on, 'instructions', m.instructions) order by m.name), '[]'::jsonb)
    from public.med_medications m where m.tenant_id = p_tenant and m.student_id = p_student and m.status = 'active' and m.starts_on <= private.med_today() and (m.ends_on is null or m.ends_on >= private.med_today())
$$;

-- ===========================================================================
-- 5. Designation, profile, conditions, contacts, alert card
-- ===========================================================================
create function public.medical_designation_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid := nullif(p->>'user_id', '')::uuid; v_role text := p->>'role'; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_action text := coalesce(p->>'action', 'grant'); d public.med_designations%rowtype;
begin
  if not private.med_is_lead(p_tenant_id, p_actor_id) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if v_user is null or v_role not in ('medical', 'counsellor', 'safeguarding') or v_action not in ('grant', 'revoke') then raise exception 'user_id, role and action are required' using errcode = '22023'; end if;
  if private.med_role(p_tenant_id, v_user) is null or private.med_role(p_tenant_id, v_user) in ('parent', 'student') then raise exception 'the person must be active school staff' using errcode = '22023'; end if;
  if v_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if not private.campus_allows_user(p_tenant_id, p_actor_id, v_campus) then raise exception 'medical_access: campus' using errcode = '42501'; end if;
  if v_action = 'grant' then
    insert into public.med_designations (tenant_id, user_id, role, campus_id, granted_by) values (p_tenant_id, v_user, v_role, v_campus, p_actor_id) on conflict do nothing returning * into d;
    if d.id is null then select * into d from public.med_designations x where x.tenant_id = p_tenant_id and x.user_id = v_user and x.role = v_role and x.active and coalesce(x.campus_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_campus, '00000000-0000-0000-0000-000000000000'::uuid); end if;
  else
    update public.med_designations set active = false, revoked_by = p_actor_id, revoked_at = now() where tenant_id = p_tenant_id and user_id = v_user and role = v_role and active and coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_campus, '00000000-0000-0000-0000-000000000000'::uuid) returning * into d;
    if d.id is null then raise exception 'designation not found' using errcode = 'P0404'; end if;
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.designation.' || v_action, 'med_designations', d.id, v_campus, jsonb_build_object('role', v_role, 'user_id', v_user));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, null, 'designation.' || v_action, 'admin');
  return jsonb_build_object('id', d.id, 'user_id', d.user_id, 'role', d.role, 'campus_id', d.campus_id, 'active', d.active);
end $$;

create function public.medical_designation_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.med_is_lead(p_tenant_id, p_actor_id) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'user_id', d.user_id, 'role', d.role, 'campus_id', d.campus_id, 'granted_at', d.granted_at,
     'name', (select sp.full_name from public.staff_profiles sp where sp.tenant_id = d.tenant_id and sp.user_id = d.user_id limit 1)) order by d.role, d.granted_at)
     from public.med_designations d where d.tenant_id = p_tenant_id and d.active and private.campus_allows_user(p_tenant_id, p_actor_id, d.campus_id)), '[]'::jsonb));
end $$;

create function public.medical_profile_get_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read'); pr public.med_profiles%rowtype;
begin
  select * into pr from public.med_profiles x where x.tenant_id = p_tenant_id and x.student_id = p_student_id;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'profile.read', 'medical');
  return jsonb_build_object('student_id', p_student_id, 'campus_id', v_campus, 'student_name', (select s.full_name from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id),
    'profile', case when pr.id is null then null else jsonb_build_object('blood_group', pr.blood_group, 'height_cm', pr.height_cm, 'weight_kg', pr.weight_kg, 'physician_name', pr.physician_name, 'physician_phone', pr.physician_phone,
        'history_summary', pr.history_summary, 'emergency_treatment_note', pr.emergency_treatment_note, 'version', pr.version, 'updated_at', pr.updated_at) end,
    'conditions', coalesce((select jsonb_agg(private.med_cond_json(c, true) order by c.status, c.severity desc, c.name) from public.med_conditions c where c.tenant_id = p_tenant_id and c.student_id = p_student_id), '[]'::jsonb),
    'contacts', private.med_contacts_json(p_tenant_id, p_student_id), 'medications', private.med_meds_json(p_tenant_id, p_student_id),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'scope', k.scope, 'guardian_id', k.guardian_id, 'valid_to', k.valid_to) order by k.kind) from public.med_consents k where k.tenant_id = p_tenant_id and k.student_id = p_student_id and k.status = 'active' and (k.valid_to is null or k.valid_to >= private.med_today())), '[]'::jsonb));
end $$;

create function public.medical_profile_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); pr public.med_profiles%rowtype; k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or p = '{}'::jsonb then raise exception 'nothing to save' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('blood_group', 'height_cm', 'weight_kg', 'physician_name', 'physician_phone', 'history_summary', 'emergency_treatment_note') then raise exception 'field % cannot be set here', k using errcode = '22023'; end if;
  end loop;
  select * into pr from public.med_profiles x where x.tenant_id = p_tenant_id and x.student_id = p_student_id for update;
  begin
    if not found then
      if p_expected_version is not null and p_expected_version <> 0 then raise exception 'the profile was changed by someone else' using errcode = 'P0409'; end if;
      insert into public.med_profiles (tenant_id, campus_id, student_id, blood_group, height_cm, weight_kg, physician_name, physician_phone, history_summary, emergency_treatment_note, updated_by)
      values (p_tenant_id, v_campus, p_student_id, coalesce(p->>'blood_group', 'unknown'), (p->>'height_cm')::numeric, (p->>'weight_kg')::numeric, p->>'physician_name', p->>'physician_phone', p->>'history_summary', p->>'emergency_treatment_note', p_actor_id) returning * into pr;
    else
      if p_expected_version is not null and pr.version <> p_expected_version then raise exception 'the profile was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
      update public.med_profiles set blood_group = coalesce(p->>'blood_group', blood_group), height_cm = case when p ? 'height_cm' then (p->>'height_cm')::numeric else height_cm end, weight_kg = case when p ? 'weight_kg' then (p->>'weight_kg')::numeric else weight_kg end,
        physician_name = case when p ? 'physician_name' then p->>'physician_name' else physician_name end, physician_phone = case when p ? 'physician_phone' then p->>'physician_phone' else physician_phone end,
        history_summary = case when p ? 'history_summary' then p->>'history_summary' else history_summary end, emergency_treatment_note = case when p ? 'emergency_treatment_note' then p->>'emergency_treatment_note' else emergency_treatment_note end,
        campus_id = v_campus, version = version + 1, updated_by = p_actor_id, updated_at = now() where id = pr.id returning * into pr;
    end if;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then raise exception 'invalid profile values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.profile.saved', 'med_profiles', pr.id, v_campus, jsonb_build_object('fields', (select jsonb_agg(x) from jsonb_object_keys(p) x)));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'profile.write', 'medical');
  return jsonb_build_object('student_id', p_student_id, 'version', pr.version, 'updated_at', pr.updated_at);
end $$;

create function public.medical_condition_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); c public.med_conditions%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_alert boolean;
begin
  begin
    if v_id is null then
      v_alert := coalesce((p->>'is_alert')::boolean, false) or coalesce(p->>'severity', 'moderate') in ('severe', 'life_threatening');
      insert into public.med_conditions (tenant_id, campus_id, student_id, kind, name, severity, reaction, action_plan, is_alert, onset_on, created_by)
      values (p_tenant_id, v_campus, p_student_id, p->>'kind', btrim(p->>'name'), coalesce(p->>'severity', 'moderate'), p->>'reaction', p->>'action_plan', v_alert, (p->>'onset_on')::date, p_actor_id) returning * into c;
    else
      select * into c from public.med_conditions x where x.tenant_id = p_tenant_id and x.id = v_id and x.student_id = p_student_id for update;
      if not found then raise exception 'condition not found' using errcode = 'P0404'; end if;
      if p_expected_version is not null and c.version <> p_expected_version then raise exception 'the condition was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
      update public.med_conditions set name = coalesce(btrim(p->>'name'), name), severity = coalesce(p->>'severity', severity), reaction = case when p ? 'reaction' then p->>'reaction' else reaction end,
        action_plan = case when p ? 'action_plan' then p->>'action_plan' else action_plan end, status = coalesce(p->>'status', status), onset_on = case when p ? 'onset_on' then (p->>'onset_on')::date else onset_on end,
        is_alert = coalesce((p->>'is_alert')::boolean, is_alert) or coalesce(p->>'severity', severity) in ('severe', 'life_threatening'), version = version + 1, updated_by = p_actor_id, updated_at = now() where id = c.id returning * into c;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid condition values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, case when v_id is null then 'medical.condition.created' else 'medical.condition.updated' end, 'med_conditions', c.id, v_campus, jsonb_build_object('kind', c.kind, 'severity', c.severity, 'status', c.status));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'condition.write', 'medical');
  return private.med_cond_json(c, true);
end $$;

create function public.medical_contact_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); c public.med_contacts%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_g uuid := nullif(p->>'guardian_id', '')::uuid;
begin
  if v_g is not null and not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.guardian_id = v_g) then raise exception 'that guardian is not linked to this student' using errcode = '22023'; end if;
  begin
    if v_id is null then
      insert into public.med_contacts (tenant_id, campus_id, student_id, guardian_id, full_name, phone, relationship, priority, can_authorize_treatment, created_by)
      values (p_tenant_id, v_campus, p_student_id, v_g, p->>'full_name', p->>'phone', p->>'relationship', coalesce((p->>'priority')::integer, 1), coalesce((p->>'can_authorize_treatment')::boolean, false), p_actor_id) returning * into c;
    else
      update public.med_contacts set full_name = case when p ? 'full_name' then p->>'full_name' else full_name end, phone = case when p ? 'phone' then p->>'phone' else phone end, relationship = case when p ? 'relationship' then p->>'relationship' else relationship end,
        priority = coalesce((p->>'priority')::integer, priority), can_authorize_treatment = coalesce((p->>'can_authorize_treatment')::boolean, can_authorize_treatment), active = coalesce((p->>'active')::boolean, active), updated_at = now()
       where tenant_id = p_tenant_id and id = v_id and student_id = p_student_id returning * into c;
      if not found then raise exception 'contact not found' using errcode = 'P0404'; end if;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid contact values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.contact.saved', 'med_contacts', c.id, v_campus, jsonb_build_object('guardian', c.guardian_id is not null, 'active', c.active));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'contact.write', 'medical');
  return jsonb_build_object('id', c.id, 'active', c.active);
end $$;

-- The limited view a teacher gets: what must be done in an emergency, for children they teach. No history, no medication detail, no blood group.
create function public.medical_alert_card_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.med_role(p_tenant_id, p_actor_id); v_campus uuid;
begin
  if v_role is null or v_role in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.erased_at is null) then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := private.med_student_campus(p_tenant_id, p_student_id);
  if not private.campus_allows_user(p_tenant_id, p_actor_id, v_campus) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not (private.med_can_read(p_tenant_id, p_actor_id, v_campus) or (v_role = 'teacher' and private.teacher_sees_student(p_tenant_id, p_actor_id, p_student_id))) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'alert_card.read', 'medical');
  return jsonb_build_object('student_id', p_student_id, 'student_name', (select s.full_name from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'name', c.name, 'severity', c.severity, 'reaction', c.reaction, 'action_plan', c.action_plan) order by c.severity desc, c.name)
        from public.med_conditions c where c.tenant_id = p_tenant_id and c.student_id = p_student_id and c.is_alert and c.status = 'active'), '[]'::jsonb),
    'emergency_contacts', coalesce((select jsonb_agg(x - 'guardian_id' - 'id' - 'can_authorize_treatment') from (select e as x from jsonb_array_elements(private.med_contacts_json(p_tenant_id, p_student_id)) e limit 2) q), '[]'::jsonb));
end $$;

create function public.medical_alerts_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.med_role(p_tenant_id, p_actor_id); v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_rows jsonb; v_reader boolean;
begin
  if v_role is null or v_role in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  v_reader := private.med_staff(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active);
  if not v_reader and v_role <> 'teacher' then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.worst desc, x.student_name), '[]'::jsonb) into v_rows from (
    select c.student_id, s.full_name as student_name, max(case c.severity when 'life_threatening' then 4 when 'severe' then 3 when 'moderate' then 2 else 1 end) as worst,
           jsonb_agg(jsonb_build_object('kind', c.kind, 'name', c.name, 'severity', c.severity, 'action_plan', c.action_plan) order by c.name) as alerts
      from public.med_conditions c join public.students s on s.tenant_id = c.tenant_id and s.id = c.student_id
     where c.tenant_id = p_tenant_id and c.is_alert and c.status = 'active' and s.erased_at is null and private.campus_allows_user(p_tenant_id, p_actor_id, c.campus_id)
       and (p->>'campus_id' is null or c.campus_id = (p->>'campus_id')::uuid)
       and ((v_reader and private.med_can_read(p_tenant_id, p_actor_id, c.campus_id)) or (v_role = 'teacher' and private.teacher_sees_student(p_tenant_id, p_actor_id, c.student_id)))
     group by c.student_id, s.full_name order by 3 desc, 2 limit v_limit offset v_offset) x;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'alerts.list', 'medical');
  return jsonb_build_object('items', v_rows, 'limit', v_limit, 'offset', v_offset);
end $$;


-- ===========================================================================
-- 6. Consent
-- ===========================================================================
create function private.med_has_consent(p_tenant uuid, p_student uuid, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.med_consents k where k.tenant_id = p_tenant and k.student_id = p_student and k.kind = p_kind and k.status = 'active'
                  and k.valid_from <= private.med_today() and (k.valid_to is null or k.valid_to >= private.med_today()))
$$;

create function public.medical_consent_record_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'any'); k public.med_consents%rowtype; v_g uuid := nullif(p->>'guardian_id', '')::uuid; v_ev text := nullif(p->>'evidence_ref', '');
begin
  if not (private.med_can_read(p_tenant_id, p_actor_id, v_campus) or private.med_designated(p_tenant_id, p_actor_id, 'counsellor', v_campus) or private.med_role(p_tenant_id, p_actor_id) = 'admin_staff') then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if v_g is null or not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.guardian_id = v_g) then raise exception 'consent must come from a guardian linked to this student' using errcode = '22023'; end if;
  if private.med_guardian_verdict(p_tenant_id, p_student_id, v_g, 'consent', 'consent') <> 'allowed' then raise exception 'this guardian cannot give consent for this student' using errcode = '22023'; end if;
  if v_ev is not null and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id::text = substring(v_ev from 9) and d.status = 'active') then raise exception 'evidence document not found' using errcode = 'P0404'; end if;
  begin
    insert into public.med_consents (tenant_id, campus_id, student_id, guardian_id, kind, scope, valid_from, valid_to, evidence_ref, recorded_by)
    values (p_tenant_id, v_campus, p_student_id, v_g, p->>'kind', p->>'scope', coalesce((p->>'valid_from')::date, private.med_today()), (p->>'valid_to')::date, v_ev, p_actor_id) returning * into k;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid consent values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.consent.recorded', 'med_consents', k.id, v_campus, jsonb_build_object('kind', k.kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'consent.write', 'medical');
  return jsonb_build_object('id', k.id, 'kind', k.kind, 'status', k.status, 'valid_from', k.valid_from, 'valid_to', k.valid_to);
end $$;

create function public.medical_consent_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_consent_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare k public.med_consents%rowtype; v_campus uuid;
begin
  select * into k from public.med_consents x where x.tenant_id = p_tenant_id and x.id = p_consent_id for update;
  if not found then raise exception 'consent not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, k.student_id, 'any');
  if not (private.med_can_read(p_tenant_id, p_actor_id, v_campus) or private.med_role(p_tenant_id, p_actor_id) = 'admin_staff') then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if k.status = 'revoked' then return jsonb_build_object('id', k.id, 'status', 'revoked', 'replay', true); end if;
  update public.med_consents set status = 'revoked', revoked_by = p_actor_id, revoked_at = now(), revoke_reason = btrim(p_reason) where id = k.id;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.consent.revoked', 'med_consents', k.id, v_campus, jsonb_build_object('kind', k.kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, k.student_id, 'consent.revoke', 'medical');
  return jsonb_build_object('id', k.id, 'status', 'revoked');
end $$;

create function public.medical_consent_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read');
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'consent.list', 'medical');
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'scope', k.scope, 'guardian_id', k.guardian_id, 'status', k.status, 'valid_from', k.valid_from, 'valid_to', k.valid_to, 'evidence_ref', k.evidence_ref) order by k.recorded_at desc)
     from public.med_consents k where k.tenant_id = p_tenant_id and k.student_id = p_student_id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 7. Medication and its administration record
-- ===========================================================================
create function public.medication_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); m public.med_medications%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_supply uuid := nullif(p->>'supply_id', '')::uuid;
begin
  if v_supply is not null and not exists (select 1 from public.med_supplies s where s.tenant_id = p_tenant_id and s.id = v_supply and s.active and (s.campus_id is null or s.campus_id is not distinct from v_campus)) then raise exception 'supply not found' using errcode = 'P0404'; end if;
  begin
    if v_id is null then
      insert into public.med_medications (tenant_id, campus_id, student_id, name, dose, route, frequency, min_interval_hours, max_doses_per_day, prescriber, instructions, starts_on, ends_on, requires_consent, supply_id, created_by)
      values (p_tenant_id, v_campus, p_student_id, btrim(p->>'name'), btrim(p->>'dose'), coalesce(p->>'route', 'oral'), btrim(p->>'frequency'), (p->>'min_interval_hours')::numeric, (p->>'max_doses_per_day')::integer, p->>'prescriber', p->>'instructions',
        coalesce((p->>'starts_on')::date, private.med_today()), (p->>'ends_on')::date, coalesce((p->>'requires_consent')::boolean, true), v_supply, p_actor_id) returning * into m;
    else
      select * into m from public.med_medications x where x.tenant_id = p_tenant_id and x.id = v_id and x.student_id = p_student_id for update;
      if not found then raise exception 'medication not found' using errcode = 'P0404'; end if;
      if p_expected_version is not null and m.version <> p_expected_version then raise exception 'the medication was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
      update public.med_medications set dose = coalesce(btrim(p->>'dose'), dose), frequency = coalesce(btrim(p->>'frequency'), frequency), route = coalesce(p->>'route', route),
        min_interval_hours = case when p ? 'min_interval_hours' then (p->>'min_interval_hours')::numeric else min_interval_hours end, max_doses_per_day = case when p ? 'max_doses_per_day' then (p->>'max_doses_per_day')::integer else max_doses_per_day end,
        instructions = case when p ? 'instructions' then p->>'instructions' else instructions end, ends_on = case when p ? 'ends_on' then (p->>'ends_on')::date else ends_on end,
        status = coalesce(p->>'status', status), stopped_reason = case when p->>'status' = 'stopped' then coalesce(p->>'stopped_reason', 'stopped') else stopped_reason end,
        version = version + 1, updated_by = p_actor_id, updated_at = now() where id = m.id returning * into m;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid medication values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, case when v_id is null then 'medical.medication.created' else 'medical.medication.updated' end, 'med_medications', m.id, v_campus, jsonb_build_object('status', m.status));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'medication.write', 'medical');
  return jsonb_build_object('id', m.id, 'name', m.name, 'status', m.status, 'version', m.version);
end $$;

create function public.medication_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read');
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'medication.list', 'medical');
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'dose', m.dose, 'route', m.route, 'frequency', m.frequency, 'min_interval_hours', m.min_interval_hours, 'max_doses_per_day', m.max_doses_per_day,
      'starts_on', m.starts_on, 'ends_on', m.ends_on, 'status', m.status, 'requires_consent', m.requires_consent, 'version', m.version, 'instructions', m.instructions,
      'consent_active', (not m.requires_consent) or private.med_has_consent(p_tenant_id, p_student_id, 'medication_administration')) order by m.status, m.name)
      from public.med_medications m where m.tenant_id = p_tenant_id and m.student_id = p_student_id), '[]'::jsonb));
end $$;

-- Give a dose, or record that it was refused, missed or held. Always the same answer for the same idempotency key. Refusals to give (allergy, interval, daily limit, no consent) are
-- written down too, as outcome 'held', so there is a trace of the attempt; the response says why.
create function public.medication_administer_v1(p_tenant_id uuid, p_actor_id uuid, p_medication_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare m public.med_medications%rowtype; a public.med_administrations%rowtype; v_campus uuid; v_key text := p->>'idempotency_key'; v_outcome text := coalesce(p->>'outcome', 'given'); v_override boolean := coalesce((p->>'emergency_override')::boolean, false);
        v_reason text; v_last timestamptz; v_today integer; v_witness uuid := nullif(p->>'witness_user_id', '')::uuid; v_stock text := 'not_tracked';
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  if v_outcome not in ('given', 'refused', 'missed', 'held') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into m from public.med_medications x where x.tenant_id = p_tenant_id and x.id = p_medication_id for update;     -- one dose at a time per medication
  if not found then raise exception 'medication not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, m.student_id, 'write');
  select * into a from public.med_administrations x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if a.medication_id <> p_medication_id then raise exception 'idempotency_key was used for a different medication' using errcode = 'P0409'; end if;
    return jsonb_build_object('id', a.id, 'administered', a.outcome = 'given', 'outcome', a.outcome, 'replay', true, 'at', a.administered_at, 'reason', a.note);
  end if;
  if v_witness is not null and (v_witness = p_actor_id or private.med_role(p_tenant_id, v_witness) is null) then raise exception 'the witness must be a different member of staff' using errcode = '22023'; end if;
  if v_override and (p->>'note' is null or char_length(btrim(p->>'note')) < 10) then raise exception 'an emergency override needs a written reason' using errcode = '22023'; end if;
  if v_outcome = 'given' then
    if m.status <> 'active' or m.starts_on > private.med_today() or (m.ends_on is not null and m.ends_on < private.med_today()) then v_reason := 'medication is not active today';
    elsif m.requires_consent and not v_override and not private.med_has_consent(p_tenant_id, m.student_id, 'medication_administration') then v_reason := 'no guardian consent on file';
    elsif exists (select 1 from public.med_conditions c where c.tenant_id = p_tenant_id and c.student_id = m.student_id and c.kind = 'allergy' and c.status = 'active' and not v_override
                   and (lower(m.name) like '%' || lower(c.name) || '%' or lower(c.name) like '%' || lower(m.name) || '%')) then v_reason := 'allergy conflict';
    else
      select max(x.administered_at) into v_last from public.med_administrations x where x.tenant_id = p_tenant_id and x.medication_id = m.id and x.outcome = 'given';
      select count(*) into v_today from public.med_administrations x where x.tenant_id = p_tenant_id and x.medication_id = m.id and x.outcome = 'given' and (x.administered_at at time zone 'Asia/Kolkata')::date = private.med_today();
      if not v_override and m.min_interval_hours is not null and v_last is not null and now() < v_last + make_interval(secs => (m.min_interval_hours * 3600)::double precision) then v_reason := 'too soon after the last dose';
      elsif not v_override and m.max_doses_per_day is not null and v_today >= m.max_doses_per_day then v_reason := 'daily dose limit reached';
      end if;
    end if;
    if v_reason is null and m.supply_id is not null then
      if private.med_stock_take(p_tenant_id, m.supply_id, coalesce((p->>'stock_qty')::numeric, 1), p_actor_id, 'administration', m.id, v_campus) then v_stock := 'deducted'; else v_reason := 'no unexpired stock available'; end if;
    end if;
    if v_reason is not null then v_outcome := 'held'; end if;
  end if;
  insert into public.med_administrations (tenant_id, campus_id, medication_id, student_id, outcome, dose_given, administered_by, witness_user_id, emergency_override, note, idempotency_key)
  values (p_tenant_id, v_campus, m.id, m.student_id, v_outcome, case when v_outcome = 'given' then coalesce(p->>'dose_given', m.dose) end, p_actor_id, v_witness, v_override and v_outcome = 'given', coalesce(v_reason, p->>'note'), v_key) returning * into a;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.medication.' || v_outcome, 'med_administrations', a.id, v_campus, jsonb_build_object('medication_id', m.id, 'override', a.emergency_override, 'reason', v_reason));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, m.student_id, 'medication.' || v_outcome, 'medical', a.emergency_override);
  return jsonb_build_object('id', a.id, 'administered', a.outcome = 'given', 'outcome', a.outcome, 'reason', v_reason, 'replay', false, 'at', a.administered_at, 'stock', v_stock);
end $$;

create function public.medication_history_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read'); v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'medication.history', 'medical');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
     select a.id, a.medication_id, m.name as medication, a.outcome, a.dose_given, a.administered_at, a.administered_by, a.witness_user_id, a.emergency_override, a.note
       from public.med_administrations a join public.med_medications m on m.tenant_id = a.tenant_id and m.id = a.medication_id
      where a.tenant_id = p_tenant_id and a.student_id = p_student_id and (p->>'medication_id' is null or a.medication_id = (p->>'medication_id')::uuid)
      order by a.administered_at desc, a.id limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 8. Clinic visits
-- ===========================================================================
create function private.med_visit_json(v public.med_visits) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', v.id, 'visit_no', v.visit_no, 'student_id', v.student_id, 'visited_at', v.visited_at, 'complaint', v.complaint, 'vitals', v.vitals, 'assessment', v.assessment, 'treatment', v.treatment,
    'outcome', v.outcome, 'follow_up_on', v.follow_up_on, 'status', v.status, 'attended_by', v.attended_by, 'incident_id', v.incident_id, 'version', v.version, 'closed_at', v.closed_at)
$$;

create function public.visit_open_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); v public.med_visits%rowtype; v_inc uuid := nullif(p->>'incident_id', '')::uuid;
begin
  if v_inc is not null and not exists (select 1 from public.med_incidents i where i.tenant_id = p_tenant_id and i.id = v_inc and i.student_id = p_student_id) then raise exception 'incident not found' using errcode = 'P0404'; end if;
  begin
    insert into public.med_visits (tenant_id, campus_id, student_id, visit_no, complaint, vitals, attended_by, incident_id)
    values (p_tenant_id, v_campus, p_student_id, private.med_next_no(p_tenant_id, 'CV', 'med_visits'), btrim(p->>'complaint'), coalesce(p->'vitals', '{}'::jsonb), p_actor_id, v_inc) returning * into v;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid visit values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.visit.opened', 'med_visits', v.id, v_campus, jsonb_build_object('visit_no', v.visit_no));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'visit.open', 'medical');
  return private.med_visit_json(v);
end $$;

create function public.visit_update_v1(p_tenant_id uuid, p_actor_id uuid, p_visit_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v public.med_visits%rowtype; v_campus uuid;
begin
  select * into v from public.med_visits x where x.tenant_id = p_tenant_id and x.id = p_visit_id for update;
  if not found then raise exception 'visit not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, v.student_id, 'write');
  if v.status = 'closed' then raise exception 'a closed visit cannot be changed' using errcode = 'P0409'; end if;
  if p_expected_version is not null and v.version <> p_expected_version then raise exception 'the visit was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  begin
    update public.med_visits set vitals = coalesce(p->'vitals', vitals), assessment = case when p ? 'assessment' then p->>'assessment' else assessment end, treatment = case when p ? 'treatment' then p->>'treatment' else treatment end,
      outcome = coalesce(p->>'outcome', outcome), follow_up_on = case when p ? 'follow_up_on' then (p->>'follow_up_on')::date else follow_up_on end, version = version + 1, updated_at = now() where id = v.id returning * into v;
  exception when check_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid visit values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.visit.updated', 'med_visits', v.id, v_campus);
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v.student_id, 'visit.write', 'medical');
  return private.med_visit_json(v);
end $$;

-- Closing a visit tells the guardians when the child was sent home or to hospital (or when the clinic asks for it), with no clinical detail.
create function public.visit_close_v1(p_tenant_id uuid, p_actor_id uuid, p_visit_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v public.med_visits%rowtype; v_campus uuid; v_n integer := 0;
begin
  select * into v from public.med_visits x where x.tenant_id = p_tenant_id and x.id = p_visit_id for update;
  if not found then raise exception 'visit not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, v.student_id, 'write');
  if v.status = 'closed' then return private.med_visit_json(v) || jsonb_build_object('replay', true); end if;
  if coalesce(p->>'outcome', v.outcome) is null then raise exception 'an outcome is required to close a visit' using errcode = '22023'; end if;
  begin
    update public.med_visits set status = 'closed', outcome = coalesce(p->>'outcome', outcome), treatment = coalesce(p->>'treatment', treatment), closed_by = p_actor_id, closed_at = now(), version = version + 1, updated_at = now() where id = v.id returning * into v;
  exception when check_violation then raise exception 'invalid visit values' using errcode = '22023';
  end;
  if v.outcome in ('sent_home', 'referred_to_hospital') or coalesce((p->>'notify_guardians')::boolean, false) then
    v_n := private.med_notify_guardians(p_tenant_id, v_campus, v.student_id, 'visit', v.id, case when v.outcome in ('sent_home', 'referred_to_hospital') then 'urgent' else 'info' end, p_actor_id,
      'Clinic visit for your child', '{student} visited the school clinic today. Please contact the school for details.');
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.visit.closed', 'med_visits', v.id, v_campus, jsonb_build_object('outcome', v.outcome, 'guardians_notified', v_n));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v.student_id, 'visit.close', 'medical');
  return private.med_visit_json(v) || jsonb_build_object('guardians_notified', v_n, 'replay', false);
end $$;

create function public.visit_get_v1(p_tenant_id uuid, p_actor_id uuid, p_visit_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v public.med_visits%rowtype; v_campus uuid;
begin
  select * into v from public.med_visits x where x.tenant_id = p_tenant_id and x.id = p_visit_id;
  if not found then raise exception 'visit not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, v.student_id, 'read');
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v.student_id, 'visit.read', 'medical');
  return private.med_visit_json(v);
end $$;

create function public.visit_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_student uuid := nullif(p->>'student_id', '')::uuid; v_campus uuid;
begin
  if v_student is not null then v_campus := private.med_gate(p_tenant_id, p_actor_id, v_student, 'read');
  elsif not (private.med_is_lead(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501';
  end if;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v_student, 'visit.list', 'medical');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select v.id, v.visit_no, v.student_id, s.full_name as student_name, v.visited_at, v.complaint, v.outcome, v.status, v.follow_up_on
      from public.med_visits v join public.students s on s.tenant_id = v.tenant_id and s.id = v.student_id
     where v.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, v.campus_id) and (v_student is null or v.student_id = v_student)
       and (p->>'status' is null or v.status = p->>'status') and (p->>'campus_id' is null or v.campus_id = (p->>'campus_id')::uuid)
       and (p->>'from' is null or v.visited_at >= (p->>'from')::timestamptz) and (p->>'to' is null or v.visited_at < (p->>'to')::timestamptz)
     order by v.visited_at desc, v.id limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 9. Incidents (injury, illness, accident), first aid, emergency response, guardian notice
-- ===========================================================================
create function private.med_incident_json(i public.med_incidents) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'incident_no', i.incident_no, 'student_id', i.student_id, 'campus_id', i.campus_id, 'kind', i.kind, 'severity', i.severity, 'occurred_at', i.occurred_at, 'location', i.location, 'description', i.description,
    'first_aid', i.first_aid, 'witnesses', i.witnesses, 'status', i.status, 'hospital_referral', i.hospital_referral, 'reported_by', i.reported_by, 'reviewed_by', i.reviewed_by, 'version', i.version, 'created_at', i.created_at)
$$;

-- Anyone on staff who can see the child may report. The guardians are told straight away for serious incidents, and the medical team and principal always are (a notice per guardian per incident, never twice).
create function public.incident_report_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'report'); i public.med_incidents%rowtype; v_key text := nullif(p->>'idempotency_key', ''); v_n integer := 0; v_urgent boolean;
begin
  if v_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':inc:' || v_key, 22));
    select * into i from public.med_incidents x where x.tenant_id = p_tenant_id and x.id = (select e.incident_id from public.med_incident_events e where e.tenant_id = p_tenant_id and e.kind = 'reported' and e.note = 'key:' || v_key limit 1);
    if found then return private.med_incident_json(i) || jsonb_build_object('replay', true); end if;
  end if;
  begin
    insert into public.med_incidents (tenant_id, campus_id, student_id, incident_no, kind, severity, occurred_at, location, description, first_aid, witnesses, hospital_referral, reported_by)
    values (p_tenant_id, v_campus, p_student_id, private.med_next_no(p_tenant_id, 'INC', 'med_incidents'), p->>'kind', coalesce(p->>'severity', 'minor'), coalesce((p->>'occurred_at')::timestamptz, now()), p->>'location', btrim(p->>'description'), p->>'first_aid', p->>'witnesses',
            coalesce((p->>'hospital_referral')::boolean, false), p_actor_id) returning * into i;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid incident values' using errcode = '22023';
  end;
  insert into public.med_incident_events (tenant_id, campus_id, incident_id, kind, actor_user_id, note) values (p_tenant_id, v_campus, i.id, 'reported', p_actor_id, case when v_key is not null then 'key:' || v_key end);
  v_urgent := i.severity in ('serious', 'critical') or i.hospital_referral;
  if v_urgent or coalesce((p->>'notify_guardians')::boolean, false) then
    v_n := private.med_notify_guardians(p_tenant_id, v_campus, p_student_id, 'incident', i.id, case when v_urgent then 'urgent' else 'info' end, p_actor_id,
      case when v_urgent then 'Urgent: incident involving your child' else 'Incident involving your child' end, '{student} was involved in an incident at school. Please contact the school office.');
    if v_n > 0 then insert into public.med_incident_events (tenant_id, campus_id, incident_id, kind, actor_user_id, note) values (p_tenant_id, v_campus, i.id, 'guardian_called', p_actor_id, v_n || ' guardian(s) notified in-app'); end if;
  end if;
  perform private.med_notify_staff(p_tenant_id, v_campus, array['medical'], case when v_urgent then 'Urgent incident reported' else 'Incident reported' end, i.incident_no || ' (' || i.kind || ', ' || i.severity || ')', '/portal/medical/incidents/' || i.id);
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.incident.reported', 'med_incidents', i.id, v_campus, jsonb_build_object('severity', i.severity, 'kind', i.kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'incident.report', 'medical');
  return private.med_incident_json(i) || jsonb_build_object('guardians_notified', v_n, 'replay', false);
end $$;

create function public.incident_event_v1(p_tenant_id uuid, p_actor_id uuid, p_incident_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.med_incidents%rowtype; v_campus uuid; v_kind text := p->>'kind'; e public.med_incident_events%rowtype; v_status text; v_n integer := 0;
begin
  select * into i from public.med_incidents x where x.tenant_id = p_tenant_id and x.id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, i.student_id, 'write');
  if v_kind not in ('first_aid', 'guardian_called', 'ambulance_called', 'hospital_transfer', 'cpr_aed', 'observation', 'reviewed', 'closed') then raise exception 'invalid event kind' using errcode = '22023'; end if;
  if i.status = 'closed' then raise exception 'the incident is closed' using errcode = 'P0409'; end if;
  if (p ? 'expected_version') and (p->>'expected_version')::integer <> i.version then raise exception 'the incident was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  v_status := case v_kind when 'reviewed' then 'reviewed' when 'closed' then 'closed' when 'observation' then i.status else 'under_care' end;
  begin
    insert into public.med_incident_events (tenant_id, campus_id, incident_id, kind, actor_user_id, note) values (p_tenant_id, v_campus, i.id, v_kind, p_actor_id, p->>'note') returning * into e;
  exception when check_violation then raise exception 'invalid event' using errcode = '22023';
  end;
  update public.med_incidents set status = v_status, version = version + 1, updated_at = now(), hospital_referral = hospital_referral or v_kind in ('hospital_transfer', 'ambulance_called'),
     first_aid = case when v_kind = 'first_aid' then coalesce(p->>'note', first_aid) else first_aid end,
     reviewed_by = case when v_kind = 'reviewed' then p_actor_id else reviewed_by end, reviewed_at = case when v_kind = 'reviewed' then now() else reviewed_at end, closed_at = case when v_kind = 'closed' then now() else closed_at end
   where id = i.id returning * into i;
  if v_kind in ('ambulance_called', 'hospital_transfer') then
    v_n := private.med_notify_guardians(p_tenant_id, v_campus, i.student_id, 'incident', i.id, 'urgent', p_actor_id, 'Urgent: incident involving your child', '{student} needs urgent attention. Please contact the school immediately.');
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.incident.' || v_kind, 'med_incidents', i.id, v_campus);
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, i.student_id, 'incident.event', 'medical');
  return private.med_incident_json(i) || jsonb_build_object('event_id', e.id, 'guardians_notified', v_n);
end $$;

create function public.incident_get_v1(p_tenant_id uuid, p_actor_id uuid, p_incident_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.med_incidents%rowtype; v_campus uuid;
begin
  select * into i from public.med_incidents x where x.tenant_id = p_tenant_id and x.id = p_incident_id;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, i.student_id, 'read');
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, i.student_id, 'incident.read', 'medical');
  return private.med_incident_json(i) || jsonb_build_object('events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'actor_user_id', e.actor_user_id, 'note', case when e.note like 'key:%' then null else e.note end, 'at', e.at) order by e.seq)
        from public.med_incident_events e where e.tenant_id = p_tenant_id and e.incident_id = i.id), '[]'::jsonb),
     'notices', coalesce((select jsonb_agg(jsonb_build_object('guardian_id', n.guardian_id, 'status', n.status, 'urgency', n.urgency, 'delivered_at', n.delivered_at, 'acknowledged_at', n.acknowledged_at)) from public.med_notices n where n.tenant_id = p_tenant_id and n.source_kind = 'incident' and n.source_id = i.id), '[]'::jsonb));
end $$;

create function public.incident_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_student uuid := nullif(p->>'student_id', '')::uuid; v_campus uuid; v_role text := private.med_role(p_tenant_id, p_actor_id);
begin
  if v_student is not null then v_campus := private.med_gate(p_tenant_id, p_actor_id, v_student, 'read');
  elsif not (private.med_is_lead(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501';
  end if;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v_student, 'incident.list', 'medical');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.id, i.incident_no, i.student_id, s.full_name as student_name, i.kind, i.severity, i.occurred_at, i.status, i.hospital_referral
      from public.med_incidents i join public.students s on s.tenant_id = i.tenant_id and s.id = i.student_id
     where i.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id) and (v_student is null or i.student_id = v_student) and (p->>'status' is null or i.status = p->>'status')
       and (p->>'severity' is null or i.severity = p->>'severity') and (p->>'campus_id' is null or i.campus_id = (p->>'campus_id')::uuid)
     order by i.occurred_at desc, i.id limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- What the reporter themselves may see afterwards: only their own reports, and only the status.
create function public.incident_mine_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.med_role(p_tenant_id, p_actor_id) is null or private.med_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'incident_no', i.incident_no, 'kind', i.kind, 'severity', i.severity, 'status', i.status, 'occurred_at', i.occurred_at) order by i.occurred_at desc)
     from public.med_incidents i where i.tenant_id = p_tenant_id and i.reported_by = p_actor_id and private.campus_allows_user(p_tenant_id, p_actor_id, i.campus_id)), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 10. Parent and guardian side: notices, a summary of their own child, acknowledgement
-- ===========================================================================
create function public.medical_parent_notices_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if private.med_role(p_tenant_id, p_actor_id) is distinct from 'parent' then raise exception 'medical_access: role' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select n.id, n.student_id, s.full_name as student_name, n.source_kind, n.urgency, n.status, n.delivered_at, n.acknowledged_at
      from public.med_notices n join public.guardians g on g.tenant_id = n.tenant_id and g.id = n.guardian_id and g.user_id = p_actor_id join public.students s on s.tenant_id = n.tenant_id and s.id = n.student_id
     where n.tenant_id = p_tenant_id and private.med_guardian_verdict(p_tenant_id, n.student_id, n.guardian_id, 'health', 'access') = 'allowed' order by n.delivered_at desc limit 100) x), '[]'::jsonb));
end $$;

create function public.notice_ack_v1(p_tenant_id uuid, p_actor_id uuid, p_notice_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare n public.med_notices%rowtype;
begin
  select n2.* into n from public.med_notices n2 join public.guardians g on g.tenant_id = n2.tenant_id and g.id = n2.guardian_id where n2.tenant_id = p_tenant_id and n2.id = p_notice_id and g.user_id = p_actor_id for update of n2;
  if not found then raise exception 'notice not found' using errcode = 'P0404'; end if;
  if n.status = 'acknowledged' then return jsonb_build_object('id', n.id, 'status', 'acknowledged', 'replay', true); end if;
  update public.med_notices set status = 'acknowledged', acknowledged_at = now() where id = n.id;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.notice.acknowledged', 'med_notices', n.id, n.campus_id);
  return jsonb_build_object('id', n.id, 'status', 'acknowledged', 'replay', false);
end $$;

-- A guardian sees allergies, alerts, immunizations, the active medication and their child's visit/incident dates. Never welfare cases, counselling or safeguarding. Never other children.
create function public.medical_parent_view_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare g uuid := private.med_parent_guardian(p_tenant_id, p_actor_id, p_student_id); v_campus uuid; pr public.med_profiles%rowtype;
begin
  if private.med_role(p_tenant_id, p_actor_id) is distinct from 'parent' then raise exception 'medical_access: role' using errcode = '42501'; end if;
  if g is null then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := private.med_student_campus(p_tenant_id, p_student_id);
  select * into pr from public.med_profiles x where x.tenant_id = p_tenant_id and x.student_id = p_student_id;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'parent.view', 'family');
  return jsonb_build_object('student_id', p_student_id, 'blood_group', pr.blood_group, 'height_cm', pr.height_cm, 'weight_kg', pr.weight_kg,
    'conditions', coalesce((select jsonb_agg(private.med_cond_json(c, false) order by c.name) from public.med_conditions c where c.tenant_id = p_tenant_id and c.student_id = p_student_id and c.status = 'active'), '[]'::jsonb),
    'medications', private.med_meds_json(p_tenant_id, p_student_id),
    'immunizations', coalesce((select jsonb_agg(jsonb_build_object('vaccine', i.vaccine, 'dose_no', i.dose_no, 'status', i.status, 'given_on', i.given_on, 'due_on', i.due_on) order by i.vaccine, i.dose_no) from public.med_immunizations i where i.tenant_id = p_tenant_id and i.student_id = p_student_id), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'status', k.status, 'valid_to', k.valid_to)) from public.med_consents k where k.tenant_id = p_tenant_id and k.student_id = p_student_id and k.guardian_id = g), '[]'::jsonb),
    'recent_visits', coalesce((select jsonb_agg(jsonb_build_object('visit_no', v.visit_no, 'visited_at', v.visited_at, 'outcome', v.outcome) order by v.visited_at desc) from (select * from public.med_visits where tenant_id = p_tenant_id and student_id = p_student_id order by visited_at desc limit 10) v), '[]'::jsonb));
end $$;

-- A guardian may give or withdraw their own consent from the portal.
create function public.medical_parent_consent_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare g uuid := private.med_parent_guardian(p_tenant_id, p_actor_id, p_student_id); v_campus uuid; k public.med_consents%rowtype; v_action text := coalesce(p->>'action', 'grant');
begin
  if g is null then raise exception 'student not found' using errcode = 'P0404'; end if;
  if private.med_guardian_verdict(p_tenant_id, p_student_id, g, 'consent', 'consent') <> 'allowed' then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  v_campus := private.med_student_campus(p_tenant_id, p_student_id);
  if v_action = 'revoke' then
    update public.med_consents set status = 'revoked', revoked_by = p_actor_id, revoked_at = now(), revoke_reason = 'withdrawn by guardian' where tenant_id = p_tenant_id and student_id = p_student_id and guardian_id = g and kind = p->>'kind' and status = 'active' returning * into k;
    if k.id is null then return jsonb_build_object('status', 'none_active'); end if;
  else
    begin
      insert into public.med_consents (tenant_id, campus_id, student_id, guardian_id, kind, scope, valid_to, recorded_by) values (p_tenant_id, v_campus, p_student_id, g, p->>'kind', p->>'scope', (p->>'valid_to')::date, p_actor_id) returning * into k;
    exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid consent values' using errcode = '22023';
    end;
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.consent.' || case when v_action = 'revoke' then 'revoked' else 'recorded' end, 'med_consents', k.id, v_campus, jsonb_build_object('kind', k.kind, 'by', 'guardian'));
  return jsonb_build_object('id', k.id, 'kind', k.kind, 'status', k.status);
end $$;

-- ===========================================================================
-- 11. Documents (M25 holds the file; this module keeps the link and who may see it)
-- ===========================================================================
create function public.medical_doc_link_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); d public.med_documents%rowtype; v_ref text := p->>'document_ref';
begin
  if v_ref is null or v_ref !~ '^m25:doc:[0-9a-f-]{36}$' or not exists (select 1 from public.documents x where x.tenant_id = p_tenant_id and x.id::text = substring(v_ref from 9) and x.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  begin
    insert into public.med_documents (tenant_id, campus_id, student_id, doc_kind, label, document_ref, valid_from, valid_to, visit_id, incident_id, created_by)
    values (p_tenant_id, v_campus, p_student_id, p->>'doc_kind', p->>'label', v_ref, (p->>'valid_from')::date, (p->>'valid_to')::date, nullif(p->>'visit_id', '')::uuid, nullif(p->>'incident_id', '')::uuid, p_actor_id)
    on conflict (tenant_id, student_id, document_ref) where status = 'active' do update set label = coalesce(excluded.label, public.med_documents.label) returning * into d;
  exception when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then raise exception 'invalid document values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.document.linked', 'med_documents', d.id, v_campus, jsonb_build_object('kind', d.doc_kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'document.link', 'medical');
  return jsonb_build_object('id', d.id, 'doc_kind', d.doc_kind, 'document_ref', d.document_ref);
end $$;

-- Returns the link only to people allowed to read this child's medical file; M25 still decides whether they may download the file itself.
create function public.medical_doc_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read');
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'document.list', 'medical');
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'doc_kind', d.doc_kind, 'label', d.label, 'document_ref', d.document_ref, 'valid_from', d.valid_from, 'valid_to', d.valid_to, 'created_at', d.created_at) order by d.created_at desc)
     from public.med_documents d where d.tenant_id = p_tenant_id and d.student_id = p_student_id and d.status = 'active'), '[]'::jsonb));
end $$;

create function public.medical_doc_open_v1(p_tenant_id uuid, p_actor_id uuid, p_doc_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.med_documents%rowtype; v_campus uuid;
begin
  select * into d from public.med_documents x where x.tenant_id = p_tenant_id and x.id = p_doc_id and x.status = 'active';
  if not found then raise exception 'document not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, d.student_id, 'read');
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.document.opened', 'med_documents', d.id, v_campus, jsonb_build_object('kind', d.doc_kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, d.student_id, 'document.open', 'medical');
  return jsonb_build_object('id', d.id, 'document_ref', d.document_ref, 'doc_kind', d.doc_kind, 'student_id', d.student_id);
end $$;

create function public.medical_doc_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_doc_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.med_documents%rowtype; v_campus uuid;
begin
  select * into d from public.med_documents x where x.tenant_id = p_tenant_id and x.id = p_doc_id for update;
  if not found then raise exception 'document not found' using errcode = 'P0404'; end if;
  v_campus := private.med_gate(p_tenant_id, p_actor_id, d.student_id, 'write');
  if d.status = 'removed' then return jsonb_build_object('id', d.id, 'status', 'removed', 'replay', true); end if;
  update public.med_documents set status = 'removed', removed_by = p_actor_id, removed_at = now() where id = d.id;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.document.removed', 'med_documents', d.id, v_campus);
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, d.student_id, 'document.remove', 'medical');
  return jsonb_build_object('id', d.id, 'status', 'removed', 'replay', false);
end $$;

-- ===========================================================================
-- 12. Immunization and screening
-- ===========================================================================
create function public.immunization_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); i public.med_immunizations%rowtype; v_ref text := nullif(p->>'document_ref', '');
begin
  if v_ref is not null and not exists (select 1 from public.documents x where x.tenant_id = p_tenant_id and x.id::text = substring(v_ref from 9) and x.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  begin
    insert into public.med_immunizations (tenant_id, campus_id, student_id, vaccine, dose_no, status, given_on, due_on, batch_no, facility, exemption_reason, document_ref, recorded_by)
    values (p_tenant_id, v_campus, p_student_id, btrim(p->>'vaccine'), coalesce((p->>'dose_no')::integer, 1), coalesce(p->>'status', 'given'), (p->>'given_on')::date, (p->>'due_on')::date, p->>'batch_no', p->>'facility', p->>'exemption_reason', v_ref, p_actor_id)
    on conflict (tenant_id, student_id, vaccine, dose_no) do update set status = excluded.status, given_on = excluded.given_on, due_on = excluded.due_on, batch_no = excluded.batch_no, facility = excluded.facility,
       exemption_reason = excluded.exemption_reason, document_ref = coalesce(excluded.document_ref, public.med_immunizations.document_ref), recorded_by = p_actor_id, updated_at = now() returning * into i;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid immunization values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.immunization.saved', 'med_immunizations', i.id, v_campus, jsonb_build_object('vaccine', i.vaccine, 'status', i.status));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'immunization.write', 'medical');
  return jsonb_build_object('id', i.id, 'vaccine', i.vaccine, 'dose_no', i.dose_no, 'status', i.status);
end $$;

create function public.immunization_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_campus uuid; v_limit integer := least(coalesce((p->>'limit')::integer, 100), 500); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if v_student is not null then v_campus := private.med_gate(p_tenant_id, p_actor_id, v_student, 'read');
  elsif not (private.med_is_lead(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501';
  end if;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, v_student, 'immunization.list', 'medical');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.id, i.student_id, s.full_name as student_name, i.vaccine, i.dose_no, case when i.status = 'due' and i.due_on < private.med_today() then 'overdue' else i.status end as status, i.given_on, i.due_on
      from public.med_immunizations i join public.students s on s.tenant_id = i.tenant_id and s.id = i.student_id
     where i.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id) and (v_student is null or i.student_id = v_student)
       and (p->>'status' is null or i.status = p->>'status' or (p->>'status' = 'overdue' and i.status = 'due' and i.due_on < private.med_today()))
     order by i.due_on nulls last, s.full_name, i.vaccine limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.screening_save_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'write'); s public.med_screenings%rowtype; v_n integer := 0;
begin
  if coalesce(p->>'outcome', '') in ('follow_up', 'referred') and nullif(p->>'follow_up_on', '') is null then raise exception 'a follow-up date is required' using errcode = '22023'; end if;
  begin
    insert into public.med_screenings (tenant_id, campus_id, student_id, kind, screened_on, result, outcome, follow_up_on, note, recorded_by)
    values (p_tenant_id, v_campus, p_student_id, p->>'kind', (p->>'screened_on')::date, coalesce(p->'result', '{}'::jsonb), p->>'outcome', (p->>'follow_up_on')::date, p->>'note', p_actor_id) returning * into s;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid screening values' using errcode = '22023';
  end;
  if s.outcome in ('follow_up', 'referred') and coalesce((p->>'notify_guardians')::boolean, true) then
    v_n := private.med_notify_guardians(p_tenant_id, v_campus, p_student_id, 'screening', s.id, 'info', p_actor_id, 'Health screening follow-up', '{student} has a health screening follow-up. Please contact the school clinic.');
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.screening.saved', 'med_screenings', s.id, v_campus, jsonb_build_object('kind', s.kind, 'outcome', s.outcome));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'screening.write', 'medical');
  return jsonb_build_object('id', s.id, 'kind', s.kind, 'outcome', s.outcome, 'guardians_notified', v_n);
end $$;

create function public.screening_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read');
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'screening.list', 'medical');
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'screened_on', s.screened_on, 'result', s.result, 'outcome', s.outcome, 'follow_up_on', s.follow_up_on, 'note', s.note) order by s.screened_on desc)
     from public.med_screenings s where s.tenant_id = p_tenant_id and s.student_id = p_student_id), '[]'::jsonb));
end $$;


-- ===========================================================================
-- 13. Welfare: referrals, cases, restricted notes, follow-ups, escalation
-- ===========================================================================
-- full: may read notes. meta: may see that a case exists, its kind, status and dates, not what it is about. none: not found.
create function private.wel_vis(p_tenant uuid, p_user uuid, p_kind text, p_campus uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when private.med_role(p_tenant, p_user) is null or private.med_role(p_tenant, p_user) in ('parent', 'student') then 'none'
    when not private.campus_allows_user(p_tenant, p_user, p_campus) then 'none'
    when p_kind = 'safeguarding' then case when private.med_designated(p_tenant, p_user, 'safeguarding', p_campus) or private.med_is_lead(p_tenant, p_user) then 'full' else 'none' end
    else case when private.med_designated(p_tenant, p_user, 'counsellor', p_campus) then 'full' when private.med_is_lead(p_tenant, p_user) then 'meta' else 'none' end
  end
$$;

create function private.wel_case_json(c public.wel_cases, p_vis text) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'case_no', c.case_no, 'student_id', c.student_id, 'campus_id', c.campus_id, 'kind', c.kind, 'severity', c.severity, 'status', c.status, 'assigned_to', c.assigned_to, 'opened_by', c.opened_by,
    'concern', case when p_vis = 'full' then c.concern end, 'escalated_at', c.escalated_at, 'closed_at', c.closed_at, 'version', c.version, 'created_at', c.created_at, 'visibility', p_vis)
$$;

create function private.wel_event(p_tenant uuid, p_campus uuid, p_case uuid, p_kind text, p_actor uuid, p_detail jsonb default '{}'::jsonb) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.wel_case_events (tenant_id, campus_id, case_id, kind, actor_user_id, detail) values (p_tenant, p_campus, p_case, p_kind, p_actor, coalesce(p_detail, '{}'::jsonb))
$$;
create function private.wel_load(p_tenant uuid, p_user uuid, p_case uuid, p_need text, p_lock boolean) returns public.wel_cases language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; v text;
begin
  if p_lock then select * into c from public.wel_cases x where x.tenant_id = p_tenant and x.id = p_case for update; else select * into c from public.wel_cases x where x.tenant_id = p_tenant and x.id = p_case; end if;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  v := private.wel_vis(p_tenant, p_user, c.kind, c.campus_id);
  if v = 'none' then raise exception 'case not found' using errcode = 'P0404'; end if;
  if p_need = 'full' and v <> 'full' then raise exception 'medical_access: restricted' using errcode = '42501'; end if;
  return c;
end $$;

create function public.welfare_refer_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'report'); r public.wel_referrals%rowtype; v_route text := p->>'route';
begin
  if v_route not in ('counselling', 'safeguarding') then raise exception 'route must be counselling or safeguarding' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':ref:' || p_student_id::text || p_actor_id::text || v_route, 22));
  select * into r from public.wel_referrals x where x.tenant_id = p_tenant_id and x.student_id = p_student_id and x.referred_by = p_actor_id and x.route = v_route and x.status = 'submitted' and x.reason = btrim(p->>'reason');
  if found then return jsonb_build_object('id', r.id, 'referral_no', r.referral_no, 'status', r.status, 'replay', true); end if;
  begin
    insert into public.wel_referrals (tenant_id, campus_id, student_id, referral_no, route, urgency, reason, referred_by)
    values (p_tenant_id, v_campus, p_student_id, private.med_next_no(p_tenant_id, 'REF', 'wel_referrals'), v_route, case when v_route = 'safeguarding' then 'urgent' else coalesce(p->>'urgency', 'routine') end, btrim(p->>'reason'), p_actor_id) returning * into r;
  exception when check_violation or not_null_violation then raise exception 'invalid referral values' using errcode = '22023';
  end;
  perform private.med_notify_staff(p_tenant_id, v_campus, case when v_route = 'safeguarding' then array['safeguarding'] else array['counsellor'] end, 'New welfare referral', r.referral_no || ' is waiting for review', '/portal/welfare/referrals');
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.referral.created', 'wel_referrals', r.id, v_campus, jsonb_build_object('route', v_route));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'referral.create', case when v_route = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return jsonb_build_object('id', r.id, 'referral_no', r.referral_no, 'status', r.status, 'urgency', r.urgency, 'replay', false);
end $$;

-- What the person who referred can see: that it was received and what became of it. Nothing about the case.
create function public.welfare_my_referrals_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.med_role(p_tenant_id, p_actor_id) is null or private.med_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'referral_no', r.referral_no, 'student_id', r.student_id, 'route', r.route, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
    from public.wel_referrals r where r.tenant_id = p_tenant_id and r.referred_by = p_actor_id and private.campus_allows_user(p_tenant_id, p_actor_id, r.campus_id)), '[]'::jsonb));
end $$;

create function public.welfare_referral_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if private.med_role(p_tenant_id, p_actor_id) is null or private.med_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'referral.list', 'welfare');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select r.id, r.referral_no, r.student_id, s.full_name as student_name, r.route, r.urgency, r.status, r.reason, r.created_at, r.case_id
      from public.wel_referrals r join public.students s on s.tenant_id = r.tenant_id and s.id = r.student_id
     where r.tenant_id = p_tenant_id and private.wel_vis(p_tenant_id, p_actor_id, r.route, r.campus_id) = 'full' and (p->>'status' is null or r.status = p->>'status') and (p->>'route' is null or r.route = p->>'route')
     order by (r.urgency = 'urgent') desc, r.created_at limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.welfare_case_open_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid; c public.wel_cases%rowtype; v_kind text := coalesce(p->>'kind', 'counselling'); v_ref uuid := nullif(p->>'referral_id', '')::uuid; r public.wel_referrals%rowtype; v_urgent boolean;
begin
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.erased_at is null) then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := private.med_student_campus(p_tenant_id, p_student_id);
  if v_kind not in ('wellbeing', 'counselling', 'safeguarding') then raise exception 'invalid case kind' using errcode = '22023'; end if;
  if private.wel_vis(p_tenant_id, p_actor_id, v_kind, v_campus) <> 'full' then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_urgent := coalesce(p->>'severity', 'moderate') in ('high', 'critical');
  if v_ref is not null then
    select * into r from public.wel_referrals x where x.tenant_id = p_tenant_id and x.id = v_ref and x.student_id = p_student_id for update;
    if not found then raise exception 'referral not found' using errcode = 'P0404'; end if;
    if r.status = 'accepted' and r.case_id is not null then select * into c from public.wel_cases where id = r.case_id; return private.wel_case_json(c, 'full') || jsonb_build_object('replay', true); end if;
    if r.status <> 'submitted' then raise exception 'the referral was already decided' using errcode = 'P0409'; end if;
    v_urgent := v_urgent or r.urgency = 'urgent';
  end if;
  if v_kind = 'counselling' and not v_urgent and not private.med_has_consent(p_tenant_id, p_student_id, 'counselling') then raise exception 'counselling needs guardian consent on file, unless the case is urgent' using errcode = 'P0409'; end if;
  begin
    insert into public.wel_cases (tenant_id, campus_id, student_id, case_no, kind, concern, severity, assigned_to, opened_by)
    values (p_tenant_id, v_campus, p_student_id, private.med_next_no(p_tenant_id, case when v_kind = 'safeguarding' then 'SG' else 'WC' end, 'wel_cases'), v_kind, btrim(coalesce(p->>'concern', r.reason)), coalesce(p->>'severity', 'moderate'), coalesce(nullif(p->>'assigned_to', '')::uuid, p_actor_id), p_actor_id) returning * into c;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid case values' using errcode = '22023';
  end;
  if v_ref is not null then update public.wel_referrals set status = 'accepted', decided_by = p_actor_id, decided_at = now(), case_id = c.id where id = r.id; end if;
  perform private.wel_event(p_tenant_id, v_campus, c.id, 'opened', p_actor_id, jsonb_build_object('kind', v_kind, 'referral', v_ref is not null));
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.case.opened', 'wel_cases', c.id, v_campus, jsonb_build_object('kind', v_kind));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'case.open', case when v_kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return private.wel_case_json(c, 'full') || jsonb_build_object('replay', false);
end $$;

create function public.welfare_referral_decline_v1(p_tenant_id uuid, p_actor_id uuid, p_referral_id uuid, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.wel_referrals%rowtype;
begin
  select * into r from public.wel_referrals x where x.tenant_id = p_tenant_id and x.id = p_referral_id for update;
  if not found or private.wel_vis(p_tenant_id, p_actor_id, r.route, r.campus_id) <> 'full' then raise exception 'referral not found' using errcode = 'P0404'; end if;
  if p_note is null or char_length(btrim(p_note)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if r.status = 'declined' then return jsonb_build_object('id', r.id, 'status', 'declined', 'replay', true); end if;
  if r.status <> 'submitted' then raise exception 'the referral was already decided' using errcode = 'P0409'; end if;
  update public.wel_referrals set status = 'declined', decided_by = p_actor_id, decided_at = now(), decision_note = btrim(p_note) where id = r.id;
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.referral.declined', 'wel_referrals', r.id, r.campus_id);
  perform private.med_log(p_tenant_id, r.campus_id, p_actor_id, r.student_id, 'referral.decline', case when r.route = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return jsonb_build_object('id', r.id, 'status', 'declined', 'replay', false);
end $$;

create function public.welfare_case_get_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; v text;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'meta', false);
  v := private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'case.read', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return private.wel_case_json(c, v) || jsonb_build_object('student_name', (select s.full_name from public.students s where s.tenant_id = p_tenant_id and s.id = c.student_id),
    'followups', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'due_on', f.due_on, 'purpose', case when v = 'full' then f.purpose end, 'assigned_to', f.assigned_to, 'status', f.status) order by f.due_on) from public.wel_followups f where f.tenant_id = p_tenant_id and f.case_id = c.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'actor_user_id', e.actor_user_id, 'at', e.at) order by e.seq) from public.wel_case_events e where e.tenant_id = p_tenant_id and e.case_id = c.id), '[]'::jsonb));
end $$;

create function public.welfare_case_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_student uuid := nullif(p->>'student_id', '')::uuid;
begin
  if private.med_role(p_tenant_id, p_actor_id) is null or private.med_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, v_student, 'case.list', 'welfare');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select c.id, c.case_no, c.student_id, s.full_name as student_name, c.kind, c.severity, c.status, c.assigned_to, c.created_at, case when private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id) = 'full' then c.concern end as concern
      from public.wel_cases c join public.students s on s.tenant_id = c.tenant_id and s.id = c.student_id
     where c.tenant_id = p_tenant_id and private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id) <> 'none' and (v_student is null or c.student_id = v_student)
       and (p->>'status' is null or c.status = p->>'status') and (p->>'kind' is null or c.kind = p->>'kind') and (p->>'assigned_to' is null or c.assigned_to = (p->>'assigned_to')::uuid)
     order by (c.status = 'closed'), c.created_at desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.welfare_case_update_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; v_new_status text := p->>'status'; v_assignee uuid := nullif(p->>'assigned_to', '')::uuid;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'full', true);
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if p_expected_version is not null and c.version <> p_expected_version then raise exception 'the case was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  if v_new_status is not null and v_new_status not in ('open', 'in_progress') then raise exception 'use escalate or close for that status' using errcode = '22023'; end if;
  if v_assignee is not null and private.wel_vis(p_tenant_id, v_assignee, c.kind, c.campus_id) <> 'full' then raise exception 'the assignee cannot hold this kind of case' using errcode = '22023'; end if;
  begin
    update public.wel_cases set status = coalesce(v_new_status, status), severity = coalesce(p->>'severity', severity), assigned_to = coalesce(v_assignee, assigned_to), version = version + 1, updated_at = now() where id = c.id returning * into c;
  exception when check_violation then raise exception 'invalid case values' using errcode = '22023';
  end;
  perform private.wel_event(p_tenant_id, c.campus_id, c.id, case when v_assignee is not null then 'assigned' else 'status_changed' end, p_actor_id, jsonb_build_object('status', c.status, 'severity', c.severity));
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.case.updated', 'wel_cases', c.id, c.campus_id, jsonb_build_object('status', c.status));
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'case.write', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return private.wel_case_json(c, 'full');
end $$;

create function public.welfare_note_add_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; n public.wel_case_notes%rowtype;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'full', true);
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  begin
    insert into public.wel_case_notes (tenant_id, campus_id, case_id, author_id, body) values (p_tenant_id, c.campus_id, c.id, p_actor_id, btrim(p_body)) returning * into n;
  exception when check_violation or not_null_violation then raise exception 'invalid note' using errcode = '22023';
  end;
  perform private.wel_event(p_tenant_id, c.campus_id, c.id, 'note_added', p_actor_id);
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.note.added', 'wel_case_notes', n.id, c.campus_id);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'note.write', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return jsonb_build_object('id', n.id, 'case_id', c.id, 'created_at', n.created_at);
end $$;

create function public.welfare_notes_list_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'full', false);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'note.read', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.notes.read', 'wel_cases', c.id, c.campus_id, jsonb_build_object('kind', c.kind));
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'author_id', n.author_id, 'body', n.body, 'created_at', n.created_at) order by n.seq) from public.wel_case_notes n where n.tenant_id = p_tenant_id and n.case_id = c.id), '[]'::jsonb));
end $$;

create function public.welfare_followup_save_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; f public.wel_followups%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_to uuid;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'full', true);
  if v_id is not null then
    update public.wel_followups set status = coalesce(p->>'status', status), done_at = case when p->>'status' = 'done' then coalesce(done_at, now()) else done_at end
     where tenant_id = p_tenant_id and id = v_id and case_id = c.id returning * into f;
    if not found then raise exception 'follow-up not found' using errcode = 'P0404'; end if;
    perform private.wel_event(p_tenant_id, c.campus_id, c.id, case when f.status = 'done' then 'followup_done' else 'followup_set' end, p_actor_id);
  else
    v_to := coalesce(nullif(p->>'assigned_to', '')::uuid, p_actor_id);
    if private.wel_vis(p_tenant_id, v_to, c.kind, c.campus_id) <> 'full' then raise exception 'the assignee cannot hold this kind of case' using errcode = '22023'; end if;
    begin
      insert into public.wel_followups (tenant_id, campus_id, case_id, due_on, purpose, assigned_to, created_by) values (p_tenant_id, c.campus_id, c.id, (p->>'due_on')::date, btrim(p->>'purpose'), v_to, p_actor_id) returning * into f;
    exception when check_violation or not_null_violation or invalid_datetime_format then raise exception 'invalid follow-up values' using errcode = '22023';
    end;
    perform private.wel_event(p_tenant_id, c.campus_id, c.id, 'followup_set', p_actor_id, jsonb_build_object('due_on', f.due_on));
  end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.followup.saved', 'wel_followups', f.id, c.campus_id);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'followup.write', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return jsonb_build_object('id', f.id, 'due_on', f.due_on, 'status', f.status);
end $$;

-- Hands a wellbeing or counselling case to the safeguarding team. The case becomes a safeguarding case at once (so counsellors without that role lose sight of its detail), and the same call twice changes nothing.
create function public.welfare_escalate_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype; v_campus uuid;
begin
  select * into c from public.wel_cases x where x.tenant_id = p_tenant_id and x.id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  v_campus := c.campus_id;
  if c.kind = 'safeguarding' then
    if private.wel_vis(p_tenant_id, p_actor_id, 'safeguarding', v_campus) <> 'full' then raise exception 'case not found' using errcode = 'P0404'; end if;
    return private.wel_case_json(c, 'full') || jsonb_build_object('replay', true);
  end if;
  if private.wel_vis(p_tenant_id, p_actor_id, c.kind, v_campus) <> 'full' then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0409'; end if;
  if p->>'reason' is null or char_length(btrim(p->>'reason')) < 10 then raise exception 'a reason of at least 10 characters is required' using errcode = '22023'; end if;
  update public.wel_cases set kind = 'safeguarding', status = 'escalated', severity = case when severity in ('low', 'moderate') then 'high' else severity end, escalated_at = now(), assigned_to = null, version = version + 1, updated_at = now() where id = c.id returning * into c;
  insert into public.wel_case_notes (tenant_id, campus_id, case_id, author_id, body) values (p_tenant_id, c.campus_id, c.id, p_actor_id, 'Escalated to safeguarding: ' || btrim(p->>'reason'));
  perform private.wel_event(p_tenant_id, c.campus_id, c.id, 'escalated', p_actor_id);
  perform private.med_notify_staff(p_tenant_id, c.campus_id, array['safeguarding'], 'Safeguarding escalation', c.case_no || ' needs safeguarding review', '/portal/welfare/cases/' || c.id);
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.case.escalated', 'wel_cases', c.id, c.campus_id);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'case.escalate', 'safeguarding');
  return jsonb_build_object('id', c.id, 'case_no', c.case_no, 'kind', c.kind, 'status', c.status, 'replay', false);
end $$;

create function public.welfare_case_close_v1(p_tenant_id uuid, p_actor_id uuid, p_case_id uuid, p_note text, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.wel_cases%rowtype;
begin
  c := private.wel_load(p_tenant_id, p_actor_id, p_case_id, 'full', true);
  if c.status = 'closed' then return jsonb_build_object('id', c.id, 'status', 'closed', 'replay', true); end if;
  if p_expected_version is not null and c.version <> p_expected_version then raise exception 'the case was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  if p_note is null or char_length(btrim(p_note)) < 10 then raise exception 'a closing note of at least 10 characters is required' using errcode = '22023'; end if;
  if exists (select 1 from public.wel_followups f where f.tenant_id = p_tenant_id and f.case_id = c.id and f.status = 'open') then raise exception 'finish or cancel the open follow-ups first' using errcode = 'P0409'; end if;
  update public.wel_cases set status = 'closed', closed_by = p_actor_id, closed_at = now(), closure_note = btrim(p_note), version = version + 1, updated_at = now() where id = c.id returning * into c;
  perform private.wel_event(p_tenant_id, c.campus_id, c.id, 'closed', p_actor_id);
  perform private.med_audit(p_tenant_id, p_actor_id, 'welfare.case.closed', 'wel_cases', c.id, c.campus_id);
  perform private.med_log(p_tenant_id, c.campus_id, p_actor_id, c.student_id, 'case.close', case when c.kind = 'safeguarding' then 'safeguarding' else 'welfare' end);
  return jsonb_build_object('id', c.id, 'status', 'closed', 'replay', false);
end $$;

-- ===========================================================================
-- 14. Emergency access: a recorded, time-limited look at the critical card, for anyone on staff on the child's campus
-- ===========================================================================
create function public.emergency_access_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'any'); e public.med_emergency_access%rowtype; v_key text := p->>'idempotency_key'; v_reason text := btrim(coalesce(p->>'reason', '')); v_replay boolean := false; v_n integer := 0; pr public.med_profiles%rowtype;
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':emerg:' || p_actor_id::text, 22));
  select * into e from public.med_emergency_access x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if e.actor_user_id <> p_actor_id or e.student_id <> p_student_id then raise exception 'idempotency_key was used for a different request' using errcode = 'P0409'; end if;
    v_replay := true;
  else
    select * into e from public.med_emergency_access x where x.tenant_id = p_tenant_id and x.actor_user_id = p_actor_id and x.student_id = p_student_id and x.expires_at > now() order by x.created_at desc limit 1;
    if found then v_replay := true;
    else
      if char_length(v_reason) < 10 then raise exception 'a reason of at least 10 characters is required' using errcode = '22023'; end if;
      if (select count(*) from public.med_emergency_access x where x.tenant_id = p_tenant_id and x.actor_user_id = p_actor_id and x.created_at > now() - interval '1 hour') >= 5 then raise exception 'too many emergency accesses in the last hour; ask the principal' using errcode = 'P0414'; end if;
      insert into public.med_emergency_access (tenant_id, campus_id, student_id, actor_user_id, actor_role, reason, idempotency_key, expires_at)
      values (p_tenant_id, v_campus, p_student_id, p_actor_id, private.med_role(p_tenant_id, p_actor_id), v_reason, v_key, now() + interval '30 minutes') returning * into e;
      v_n := private.med_notify_guardians(p_tenant_id, v_campus, p_student_id, 'emergency_access', e.id, 'urgent', p_actor_id, 'Emergency medical information accessed', 'School staff opened the emergency medical card for {student}. Please contact the school.');
      perform private.med_notify_staff(p_tenant_id, v_campus, array['medical'], 'Emergency medical access', 'Emergency card opened for a student on your campus. See the access log.', '/portal/medical/emergency');
      perform private.med_audit(p_tenant_id, p_actor_id, 'medical.emergency_access', 'med_emergency_access', e.id, v_campus, jsonb_build_object('expires_at', e.expires_at));
    end if;
  end if;
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, case when v_replay then 'emergency.reread' else 'emergency.open' end, 'emergency', true);
  select * into pr from public.med_profiles x where x.tenant_id = p_tenant_id and x.student_id = p_student_id;
  return jsonb_build_object('access_id', e.id, 'expires_at', e.expires_at, 'replay', v_replay, 'guardians_notified', v_n,
    'card', jsonb_build_object('student_id', p_student_id, 'student_name', (select s.full_name from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id), 'blood_group', coalesce(pr.blood_group, 'unknown'), 'emergency_treatment_note', pr.emergency_treatment_note,
      'conditions', coalesce((select jsonb_agg(private.med_cond_json(c, true) order by c.severity desc, c.name) from public.med_conditions c where c.tenant_id = p_tenant_id and c.student_id = p_student_id and c.status = 'active'
          and (c.is_alert or c.kind in ('allergy', 'chronic'))), '[]'::jsonb),
      'medications', private.med_meds_json(p_tenant_id, p_student_id), 'contacts', private.med_contacts_json(p_tenant_id, p_student_id),
      'consents', coalesce((select jsonb_agg(jsonb_build_object('kind', k.kind)) from public.med_consents k where k.tenant_id = p_tenant_id and k.student_id = p_student_id and k.kind = 'emergency_treatment' and k.status = 'active'), '[]'::jsonb)));
end $$;

create function public.emergency_access_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not (private.med_is_lead(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'emergency.list', 'emergency');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select e.id, e.student_id, s.full_name as student_name, e.actor_user_id, e.actor_role, e.reason, e.created_at, e.expires_at, e.campus_id
      from public.med_emergency_access e join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id
     where e.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, e.campus_id) order by e.created_at desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 15. Inventory and expiry
-- ===========================================================================
create function private.med_inv_gate(p_tenant uuid, p_user uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.med_can_read(p_tenant, p_user, p_campus)) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  if p_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant and c.id = p_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
end $$;

create function public.supply_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.med_supplies%rowtype; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid;
begin
  perform private.med_inv_gate(p_tenant_id, p_actor_id, v_campus);
  begin
    if v_id is null then
      insert into public.med_supplies (tenant_id, campus_id, name, category, unit, reorder_level, controlled, created_by) values (p_tenant_id, v_campus, btrim(p->>'name'), p->>'category', coalesce(p->>'unit', 'unit'), coalesce((p->>'reorder_level')::numeric, 0), coalesce((p->>'controlled')::boolean, false), p_actor_id) returning * into s;
    else
      update public.med_supplies set reorder_level = coalesce((p->>'reorder_level')::numeric, reorder_level), active = coalesce((p->>'active')::boolean, active), unit = coalesce(p->>'unit', unit), updated_at = now() where tenant_id = p_tenant_id and id = v_id returning * into s;
      if not found then raise exception 'supply not found' using errcode = 'P0404'; end if;
      perform private.med_inv_gate(p_tenant_id, p_actor_id, s.campus_id);
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid supply values' using errcode = '22023';
         when unique_violation then raise exception 'a supply with that name already exists' using errcode = 'P0409';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.supply.saved', 'med_supplies', s.id, s.campus_id);
  perform private.med_log(p_tenant_id, s.campus_id, p_actor_id, null, 'supply.write', 'inventory');
  return jsonb_build_object('id', s.id, 'name', s.name, 'active', s.active);
end $$;

create function public.stock_receive_v1(p_tenant_id uuid, p_actor_id uuid, p_supply_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.med_supplies%rowtype; b public.med_batches%rowtype; v_qty numeric := (p->>'qty')::numeric; v_exp date := (p->>'expiry_on')::date;
begin
  select * into s from public.med_supplies x where x.tenant_id = p_tenant_id and x.id = p_supply_id for update;
  if not found then raise exception 'supply not found' using errcode = 'P0404'; end if;
  perform private.med_inv_gate(p_tenant_id, p_actor_id, s.campus_id);
  if v_qty is null or v_qty <= 0 then raise exception 'qty must be positive' using errcode = '22023'; end if;
  if v_exp is null or v_exp <= private.med_today() then raise exception 'a batch that is already expired cannot be received' using errcode = '22023'; end if;
  select * into b from public.med_batches x where x.tenant_id = p_tenant_id and x.supply_id = s.id and x.batch_no = btrim(p->>'batch_no');
  if found then return jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'qty_remaining', b.qty_remaining, 'replay', true); end if;
  begin
    insert into public.med_batches (tenant_id, campus_id, supply_id, batch_no, expiry_on, qty_received, qty_remaining, received_by) values (p_tenant_id, s.campus_id, s.id, btrim(p->>'batch_no'), v_exp, v_qty, v_qty, p_actor_id) returning * into b;
  exception when check_violation or not_null_violation then raise exception 'invalid batch values' using errcode = '22023';
  end;
  insert into public.med_stock_movements (tenant_id, campus_id, supply_id, batch_id, kind, qty, actor_user_id) values (p_tenant_id, s.campus_id, s.id, b.id, 'receive', v_qty, p_actor_id);
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.stock.received', 'med_batches', b.id, s.campus_id, jsonb_build_object('qty', v_qty));
  perform private.med_log(p_tenant_id, s.campus_id, p_actor_id, null, 'stock.receive', 'inventory');
  return jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'qty_remaining', b.qty_remaining, 'expiry_on', b.expiry_on, 'replay', false);
end $$;

create function public.stock_dispense_v1(p_tenant_id uuid, p_actor_id uuid, p_supply_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.med_supplies%rowtype; v_qty numeric := (p->>'qty')::numeric;
begin
  select * into s from public.med_supplies x where x.tenant_id = p_tenant_id and x.id = p_supply_id for update;
  if not found then raise exception 'supply not found' using errcode = 'P0404'; end if;
  perform private.med_inv_gate(p_tenant_id, p_actor_id, s.campus_id);
  if v_qty is null or v_qty <= 0 then raise exception 'qty must be positive' using errcode = '22023'; end if;
  if not private.med_stock_take(p_tenant_id, s.id, v_qty, p_actor_id, 'manual', null, s.campus_id) then raise exception 'not enough unexpired stock' using errcode = 'P0409'; end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.stock.dispensed', 'med_supplies', s.id, s.campus_id, jsonb_build_object('qty', v_qty));
  perform private.med_log(p_tenant_id, s.campus_id, p_actor_id, null, 'stock.dispense', 'inventory');
  return jsonb_build_object('supply_id', s.id, 'dispensed', v_qty, 'on_hand', (select coalesce(sum(b.qty_remaining), 0) from public.med_batches b where b.tenant_id = p_tenant_id and b.supply_id = s.id and b.status = 'active' and b.expiry_on >= private.med_today()));
end $$;

create function public.stock_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_days integer := coalesce((p->>'expiring_within_days')::integer, 30);
begin
  if not (private.med_is_lead(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'stock.list', 'inventory');
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from (
    select s.id, s.name, s.category, s.unit, s.campus_id, s.reorder_level, s.controlled,
           coalesce(sum(b.qty_remaining) filter (where b.status = 'active' and b.expiry_on >= private.med_today()), 0) as on_hand,
           coalesce(sum(b.qty_remaining) filter (where b.status = 'active' and b.expiry_on >= private.med_today() and b.expiry_on <= private.med_today() + v_days), 0) as expiring_soon,
           coalesce(sum(b.qty_remaining) filter (where b.status = 'expired'), 0) as expired_qty,
           coalesce(sum(b.qty_remaining) filter (where b.status = 'active' and b.expiry_on >= private.med_today()), 0) <= s.reorder_level as below_reorder, min(b.expiry_on) filter (where b.status = 'active') as next_expiry
      from public.med_supplies s left join public.med_batches b on b.tenant_id = s.tenant_id and b.supply_id = s.id
     where s.tenant_id = p_tenant_id and s.active and private.med_can_read(p_tenant_id, p_actor_id, s.campus_id) group by s.id) x), '[]'::jsonb));
end $$;

-- Marks batches past their date as expired and takes them out of stock (a discard entry is written for each). Safe to run again.
create function public.expiry_scan_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare b record; v_n integer := 0; v_overdue integer;
begin
  if not private.med_staff(p_tenant_id, p_actor_id) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  for b in select * from public.med_batches x where x.tenant_id = p_tenant_id and x.status = 'active' and x.expiry_on < private.med_today() for update loop
    insert into public.med_stock_movements (tenant_id, campus_id, supply_id, batch_id, kind, qty, note, actor_user_id) values (p_tenant_id, b.campus_id, b.supply_id, b.id, 'discard', -b.qty_remaining, 'expired', p_actor_id);
    update public.med_batches set status = 'expired', qty_remaining = 0 where id = b.id;
    v_n := v_n + 1;
  end loop;
  update public.med_immunizations set status = 'overdue', updated_at = now() where tenant_id = p_tenant_id and status = 'due' and due_on < private.med_today();
  get diagnostics v_overdue = row_count;
  if v_n > 0 then perform private.med_notify_staff(p_tenant_id, null, array['medical'], 'Medical stock expired', v_n || ' batch(es) passed their expiry date and were removed from stock.', '/portal/medical/inventory'); end if;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.expiry.scan', 'med_batches', null, null, jsonb_build_object('expired', v_n, 'immunizations_overdue', v_overdue));
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'expiry.scan', 'inventory');
  return jsonb_build_object('expired_batches', v_n, 'immunizations_marked_overdue', v_overdue);
end $$;

-- ===========================================================================
-- 16. Reports and dashboards (counts, small groups hidden), access log, disclosures, daily maintenance
-- ===========================================================================
create function private.med_small(n bigint) returns jsonb language sql immutable set search_path = '' as $$ select case when n < 5 then to_jsonb('<5'::text) else to_jsonb(n) end $$;

create function public.medical_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_med boolean := private.med_staff(p_tenant_id, p_actor_id); v_out jsonb := '{}'::jsonb; v_wel text[];
begin
  if private.med_role(p_tenant_id, p_actor_id) is null or private.med_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'medical_access: role' using errcode = '42501'; end if;
  if v_med then
    v_out := v_out || jsonb_build_object('medical', jsonb_build_object(
      'visits_today', (select count(*) from public.med_visits v where v.tenant_id = p_tenant_id and (v.visited_at at time zone 'Asia/Kolkata')::date = private.med_today() and private.med_can_read(p_tenant_id, p_actor_id, v.campus_id)),
      'open_visits', (select count(*) from public.med_visits v where v.tenant_id = p_tenant_id and v.status = 'open' and private.med_can_read(p_tenant_id, p_actor_id, v.campus_id)),
      'open_incidents', (select count(*) from public.med_incidents i where i.tenant_id = p_tenant_id and i.status <> 'closed' and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id)),
      'serious_incidents_30d', (select count(*) from public.med_incidents i where i.tenant_id = p_tenant_id and i.severity in ('serious', 'critical') and i.occurred_at > now() - interval '30 days' and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id)),
      'students_with_alerts', (select count(distinct c.student_id) from public.med_conditions c where c.tenant_id = p_tenant_id and c.is_alert and c.status = 'active' and private.med_can_read(p_tenant_id, p_actor_id, c.campus_id)),
      'immunizations_overdue', (select count(*) from public.med_immunizations i where i.tenant_id = p_tenant_id and (i.status = 'overdue' or (i.status = 'due' and i.due_on < private.med_today())) and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id)),
      'screening_followups_due', (select count(*) from public.med_screenings s where s.tenant_id = p_tenant_id and s.outcome in ('follow_up', 'referred') and s.follow_up_on <= private.med_today() and private.med_can_read(p_tenant_id, p_actor_id, s.campus_id)),
      'batches_expiring_30d', (select count(*) from public.med_batches b where b.tenant_id = p_tenant_id and b.status = 'active' and b.expiry_on <= private.med_today() + 30 and private.med_can_read(p_tenant_id, p_actor_id, b.campus_id)),
      'emergency_accesses_7d', (select count(*) from public.med_emergency_access e where e.tenant_id = p_tenant_id and e.created_at > now() - interval '7 days' and private.med_can_read(p_tenant_id, p_actor_id, e.campus_id))));
  end if;
  v_wel := array(select k from unnest(array['counselling', 'safeguarding']) k where private.wel_any(p_tenant_id, p_actor_id, k));
  if cardinality(v_wel) > 0 then
    v_out := v_out || jsonb_build_object('welfare', jsonb_build_object(
      'open_cases', (select count(*) from public.wel_cases c where c.tenant_id = p_tenant_id and c.status <> 'closed' and private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id) <> 'none'),
      'referrals_waiting', (select count(*) from public.wel_referrals r where r.tenant_id = p_tenant_id and r.status = 'submitted' and private.wel_vis(p_tenant_id, p_actor_id, r.route, r.campus_id) = 'full'),
      'followups_due', (select count(*) from public.wel_followups f join public.wel_cases c on c.tenant_id = f.tenant_id and c.id = f.case_id where f.tenant_id = p_tenant_id and f.status = 'open' and f.due_on <= private.med_today() and private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id) = 'full')));
  end if;
  if not v_med and cardinality(v_wel) = 0 then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'dashboard.read', 'medical');
  return v_out;
end $$;

-- Counted reports. Any group of fewer than five people shows as "<5" so a small class cannot be identified.
create function public.medical_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_kind text := p->>'report'; v_from date := coalesce((p->>'from')::date, private.med_today() - 30); v_to date := coalesce((p->>'to')::date, private.med_today()); v_rows jsonb;
begin
  if v_kind in ('visits', 'incidents', 'immunization', 'inventory') then
    if not (private.med_staff(p_tenant_id, p_actor_id) or exists (select 1 from public.med_designations d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.role = 'medical' and d.active)) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  elsif v_kind = 'welfare' then
    if not private.wel_any(p_tenant_id, p_actor_id, 'counselling') and not private.wel_any(p_tenant_id, p_actor_id, 'safeguarding') then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  else raise exception 'unknown report' using errcode = '22023';
  end if;
  if v_kind = 'visits' then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.b, 'count', private.med_small(x.n)) order by x.b), '[]'::jsonb) into v_rows from (select coalesce(v.outcome, 'open') b, count(*) n from public.med_visits v where v.tenant_id = p_tenant_id and (v.visited_at at time zone 'Asia/Kolkata')::date between v_from and v_to and private.med_can_read(p_tenant_id, p_actor_id, v.campus_id) group by 1) x;
  elsif v_kind = 'incidents' then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.b, 'count', private.med_small(x.n)) order by x.b), '[]'::jsonb) into v_rows from (select i.kind || '/' || i.severity b, count(*) n from public.med_incidents i where i.tenant_id = p_tenant_id and (i.occurred_at at time zone 'Asia/Kolkata')::date between v_from and v_to and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id) group by 1) x;
  elsif v_kind = 'immunization' then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.b, 'count', private.med_small(x.n)) order by x.b), '[]'::jsonb) into v_rows from (select i.vaccine || '/' || case when i.status = 'due' and i.due_on < private.med_today() then 'overdue' else i.status end b, count(*) n from public.med_immunizations i where i.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, i.campus_id) group by 1) x;
  elsif v_kind = 'inventory' then
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.b, 'count', x.n) order by x.b), '[]'::jsonb) into v_rows from (select b.status b, count(*) n from public.med_batches b where b.tenant_id = p_tenant_id and private.med_can_read(p_tenant_id, p_actor_id, b.campus_id) group by 1) x;
  else
    select coalesce(jsonb_agg(jsonb_build_object('bucket', x.b, 'count', private.med_small(x.n)) order by x.b), '[]'::jsonb) into v_rows from (select c.kind || '/' || c.status b, count(*) n from public.wel_cases c where c.tenant_id = p_tenant_id and c.created_at::date between v_from and v_to and private.wel_vis(p_tenant_id, p_actor_id, c.kind, c.campus_id) <> 'none' group by 1) x;
  end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, null, 'report.' || v_kind, 'admin');
  return jsonb_build_object('report', v_kind, 'from', v_from, 'to', v_to, 'rows', v_rows);
end $$;

create function public.medical_access_log_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 100), 500); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.med_is_lead(p_tenant_id, p_actor_id) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  perform private.med_log(p_tenant_id, null, p_actor_id, nullif(p->>'student_id', '')::uuid, 'accesslog.read', 'admin');
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select l.seq, l.at, l.actor_user_id, l.actor_role, l.student_id, l.action, l.category, l.emergency, l.campus_id from public.med_access_log l
     where l.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, l.campus_id) and (p->>'student_id' is null or l.student_id = (p->>'student_id')::uuid) and (p->>'actor_id' is null or l.actor_user_id = (p->>'actor_id')::uuid)
       and (p->>'category' is null or l.category = p->>'category') and (p->>'emergency' is null or l.emergency = (p->>'emergency')::boolean)
     order by l.seq desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- Sharing medical information outside the school (insurer, doctor, school trip) needs a data_sharing consent that names the recipient. Each disclosure is written down.
create function public.medical_disclosure_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read'); k public.med_consents%rowtype; d public.med_disclosures%rowtype; v_rec text := btrim(coalesce(p->>'recipient', ''));
begin
  select * into k from public.med_consents x where x.tenant_id = p_tenant_id and x.student_id = p_student_id and x.kind = 'data_sharing' and x.status = 'active' and x.valid_from <= private.med_today() and (x.valid_to is null or x.valid_to >= private.med_today())
     and lower(x.scope) like '%' || lower(v_rec) || '%' and char_length(v_rec) >= 2 order by x.recorded_at desc limit 1;
  if not found then raise exception 'no documented consent covers sharing with that recipient' using errcode = 'P0409'; end if;
  begin
    insert into public.med_disclosures (tenant_id, campus_id, student_id, consent_id, recipient, categories, purpose, disclosed_by) values (p_tenant_id, v_campus, p_student_id, k.id, v_rec, coalesce(array(select jsonb_array_elements_text(p->'categories')), '{}'), btrim(p->>'purpose'), p_actor_id) returning * into d;
  exception when check_violation or not_null_violation then raise exception 'invalid disclosure values' using errcode = '22023';
  end;
  perform private.med_audit(p_tenant_id, p_actor_id, 'medical.disclosure', 'med_disclosures', d.id, v_campus, jsonb_build_object('recipient', v_rec, 'categories', d.categories));
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'disclosure.create', 'medical');
  return jsonb_build_object('id', d.id, 'consent_id', k.id, 'at', d.at);
end $$;

create function public.medical_disclosure_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := private.med_gate(p_tenant_id, p_actor_id, p_student_id, 'read');
begin
  perform private.med_log(p_tenant_id, v_campus, p_actor_id, p_student_id, 'disclosure.list', 'medical');
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'recipient', d.recipient, 'categories', d.categories, 'purpose', d.purpose, 'disclosed_by', d.disclosed_by, 'at', d.at) order by d.at desc) from public.med_disclosures d where d.tenant_id = p_tenant_id and d.student_id = p_student_id), '[]'::jsonb));
end $$;

-- Once a day: expire stock, mark overdue immunizations, remind staff of due follow-ups. A second run on the same day does nothing.
create function public.medical_maintenance_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_scan jsonb; v_due integer; f record;
begin
  if not private.med_is_lead(p_tenant_id, p_actor_id) then raise exception 'medical_access: not permitted' using errcode = '42501'; end if;
  insert into public.med_maintenance_runs (tenant_id, run_date, run_by) values (p_tenant_id, private.med_today(), p_actor_id) on conflict (tenant_id, run_date) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('ran', false, 'reason', 'already ran today'); end if;
  v_scan := public.expiry_scan_v1(p_tenant_id, p_actor_id);
  v_due := 0;
  for f in select distinct fu.assigned_to, fu.case_id from public.wel_followups fu where fu.tenant_id = p_tenant_id and fu.status = 'open' and fu.due_on <= private.med_today() loop
    perform private.notify(p_tenant_id, f.assigned_to, 'system', 'A welfare follow-up is due', 'You have a follow-up due today or overdue.', '/portal/welfare/cases/' || f.case_id); v_due := v_due + 1;
  end loop;
  update public.med_maintenance_runs set summary = v_scan || jsonb_build_object('followup_reminders', v_due) where id = v_id;
  return jsonb_build_object('ran', true) || v_scan || jsonb_build_object('followup_reminders', v_due);
end $$;

-- ===========================================================================
-- 17. Function privileges: the service role only
-- ===========================================================================
revoke all on function public.medical_designation_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_designation_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_designation_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_designation_list_v1(uuid, uuid) to service_role;
revoke all on function public.medical_profile_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_profile_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_profile_save_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.medical_profile_save_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.medical_condition_save_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.medical_condition_save_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.medical_contact_save_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_contact_save_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_alert_card_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_alert_card_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_alerts_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_alerts_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_consent_record_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_consent_record_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_consent_revoke_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.medical_consent_revoke_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.medical_consent_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_consent_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medication_save_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.medication_save_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.medication_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medication_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medication_administer_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medication_administer_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medication_history_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medication_history_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.visit_open_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.visit_open_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.visit_update_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.visit_update_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.visit_close_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.visit_close_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.visit_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.visit_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.visit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.visit_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.incident_report_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.incident_report_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.incident_event_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.incident_event_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.incident_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.incident_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.incident_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.incident_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.incident_mine_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.incident_mine_v1(uuid, uuid) to service_role;
revoke all on function public.medical_parent_notices_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_parent_notices_v1(uuid, uuid) to service_role;
revoke all on function public.notice_ack_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.notice_ack_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_parent_view_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_parent_view_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_parent_consent_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_parent_consent_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_doc_link_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_doc_link_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_doc_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_doc_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_doc_open_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_doc_open_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_doc_remove_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_doc_remove_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.immunization_save_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.immunization_save_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.immunization_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.immunization_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.screening_save_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.screening_save_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.screening_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.screening_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.welfare_refer_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_refer_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_my_referrals_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.welfare_my_referrals_v1(uuid, uuid) to service_role;
revoke all on function public.welfare_referral_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_referral_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_case_open_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_case_open_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_referral_decline_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.welfare_referral_decline_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.welfare_case_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.welfare_case_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.welfare_case_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_case_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_case_update_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.welfare_case_update_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.welfare_note_add_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.welfare_note_add_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.welfare_notes_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.welfare_notes_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.welfare_followup_save_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_followup_save_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_escalate_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.welfare_escalate_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.welfare_case_close_v1(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.welfare_case_close_v1(uuid, uuid, uuid, text, integer) to service_role;
revoke all on function public.emergency_access_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.emergency_access_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.emergency_access_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.emergency_access_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.supply_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.supply_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.stock_receive_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.stock_receive_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.stock_dispense_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.stock_dispense_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.stock_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.stock_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.expiry_scan_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.expiry_scan_v1(uuid, uuid) to service_role;
revoke all on function public.medical_dashboard_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_dashboard_v1(uuid, uuid) to service_role;
revoke all on function public.medical_report_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_report_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_access_log_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_access_log_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_disclosure_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.medical_disclosure_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.medical_disclosure_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_disclosure_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.medical_maintenance_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.medical_maintenance_v1(uuid, uuid) to service_role;
revoke all on function private.med_append_only() from public, anon, authenticated;
grant execute on function private.med_append_only() to service_role;
revoke all on function private.med_no_truncate() from public, anon, authenticated;
grant execute on function private.med_no_truncate() to service_role;
revoke all on function private.med_today() from public, anon, authenticated;
grant execute on function private.med_today() to service_role;
revoke all on function private.med_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_role(uuid, uuid) to service_role;
revoke all on function private.med_is_lead(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_is_lead(uuid, uuid) to service_role;
revoke all on function private.med_designated(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.med_designated(uuid, uuid, text, uuid) to service_role;
revoke all on function private.med_can_read(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_can_read(uuid, uuid, uuid) to service_role;
revoke all on function private.med_student_campus(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_student_campus(uuid, uuid) to service_role;
revoke all on function private.med_gate(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.med_gate(uuid, uuid, uuid, text) to service_role;
revoke all on function private.med_log(uuid, uuid, uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function private.med_log(uuid, uuid, uuid, uuid, text, text, boolean) to service_role;
revoke all on function private.med_audit(uuid, uuid, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.med_audit(uuid, uuid, text, text, uuid, uuid, jsonb) to service_role;
revoke all on function private.med_next_no(uuid, text, text) from public, anon, authenticated;
grant execute on function private.med_next_no(uuid, text, text) to service_role;
revoke all on function private.med_guardian_verdict(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function private.med_guardian_verdict(uuid, uuid, uuid, text, text) to service_role;
revoke all on function private.med_parent_guardian(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_parent_guardian(uuid, uuid, uuid) to service_role;
revoke all on function private.med_notify_guardians(uuid, uuid, uuid, text, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function private.med_notify_guardians(uuid, uuid, uuid, text, uuid, text, uuid, text, text) to service_role;
revoke all on function private.med_notify_staff(uuid, uuid, text[], text, text, text) from public, anon, authenticated;
grant execute on function private.med_notify_staff(uuid, uuid, text[], text, text, text) to service_role;
revoke all on function private.med_stock_take(uuid, uuid, numeric, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_stock_take(uuid, uuid, numeric, uuid, text, uuid, uuid) to service_role;
revoke all on function private.med_cond_json(public.med_conditions, boolean) from public, anon, authenticated;
grant execute on function private.med_cond_json(public.med_conditions, boolean) to service_role;
revoke all on function private.med_contacts_json(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_contacts_json(uuid, uuid) to service_role;
revoke all on function private.med_meds_json(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_meds_json(uuid, uuid) to service_role;
revoke all on function private.med_has_consent(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.med_has_consent(uuid, uuid, text) to service_role;
revoke all on function private.med_visit_json(public.med_visits) from public, anon, authenticated;
grant execute on function private.med_visit_json(public.med_visits) to service_role;
revoke all on function private.med_incident_json(public.med_incidents) from public, anon, authenticated;
grant execute on function private.med_incident_json(public.med_incidents) to service_role;
revoke all on function private.wel_vis(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.wel_vis(uuid, uuid, text, uuid) to service_role;
revoke all on function private.wel_case_json(public.wel_cases, text) from public, anon, authenticated;
grant execute on function private.wel_case_json(public.wel_cases, text) to service_role;
revoke all on function private.wel_event(uuid, uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.wel_event(uuid, uuid, uuid, text, uuid, jsonb) to service_role;
revoke all on function private.wel_load(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function private.wel_load(uuid, uuid, uuid, text, boolean) to service_role;
revoke all on function private.med_inv_gate(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_inv_gate(uuid, uuid, uuid) to service_role;
revoke all on function private.med_small(bigint) from public, anon, authenticated;
grant execute on function private.med_small(bigint) to service_role;
revoke all on function private.med_has_desig(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.med_has_desig(uuid, uuid, text) to service_role;
revoke all on function private.med_staff(uuid, uuid) from public, anon, authenticated;
grant execute on function private.med_staff(uuid, uuid) to service_role;
revoke all on function private.wel_any(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.wel_any(uuid, uuid, text) to service_role;
