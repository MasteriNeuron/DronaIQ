-- Module 33: Alumni and advancement.
--
-- Extends the alumni directory that already exists (public.alumni_profiles, the public join form, the review route) instead of building a second one, and adds
-- lifecycle, privacy and consent, groups, mentoring, volunteering, reunions and fundraising around it. It reuses, and does not copy: students (M3: a profile is
-- created from a student whose status is already 'alumni'; the student row is only read, never changed), M4 (not used: alumni are adults), M18 (in-app notices and
-- domain events; delivery on other channels is M18's), M24 (an alumni event keeps an unchecked soft link to its M24 event; M24's registration contract is for
-- current students, so alumni RSVPs are recorded here), M25 documents (linked, never stored), M27 roles, M28 campus scope.
-- It does NOT process a payment. M11 has no donation contract and M30 has no payment provider for it, so a pledge is a commitment, a contribution is a record
-- that somebody says they paid (reported), and only a school finance person who is not the person who recorded it can mark it verified (a manual
-- confirmation against the school's own bank or cash book, never a gateway confirmation). M12 is not posted to (no donation source type exists).
-- It states no tax exemption and issues no statutory receipt: an acknowledgement is a thank-you document, nothing more.
-- Everything here is service-role only; the app passes the signed-in school and person, and every function re-checks the role, the campus and ownership.
-- SQLSTATEs: P0404 not found (or not yours), 42501 not allowed, 22023 invalid, P0409 conflict (duplicate, wrong state).

-- ===========================================================================
-- 1. The existing alumni table, extended
-- ===========================================================================
alter table public.alumni_profiles
  add column campus_id uuid,
  add column programme text check (programme is null or char_length(btrim(programme)) between 2 and 80),
  add column batch text check (batch is null or char_length(btrim(batch)) between 1 and 40),
  add column membership_status text not null default 'active' check (membership_status in ('active', 'inactive', 'archived', 'merged')),
  add column show_graduation boolean not null default false,
  add column show_employment boolean not null default false,
  add column show_city boolean not null default false,
  add column comms_consent boolean not null default false,
  add column source text not null default 'self' check (source in ('self', 'admin', 'student_transition')),
  add column created_by uuid,
  add column merged_into uuid,
  add column archived_at timestamptz,
  add column archived_reason text check (archived_reason is null or char_length(archived_reason) <= 300),
  add column version integer not null default 1,
  add constraint alumni_profiles_tenant_id_id unique (tenant_id, id),
  add constraint alumni_profiles_campus_fk foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  add constraint alumni_profiles_merged_fk foreign key (tenant_id, merged_into) references public.alumni_profiles (tenant_id, id),
  add constraint alumni_profiles_merge_shape check ((membership_status = 'merged') = (merged_into is not null) and merged_into is distinct from id),
  add constraint alumni_profiles_archive_shape check ((membership_status = 'archived') = (archived_at is not null));
-- People who joined through the old public form agreed to the directory showing exactly these fields; keep that. New profiles start with everything off.
update public.alumni_profiles set show_graduation = true, show_employment = true, show_city = true where directory_consent;
-- One live profile per student, so converting the same student twice cannot make two people.
create unique index alu_profile_student_uq on public.alumni_profiles (tenant_id, student_id) where student_id is not null and membership_status <> 'merged';
create index alu_profile_campus_idx on public.alumni_profiles (tenant_id, campus_id, passing_year);

-- ===========================================================================
-- 2. New tables
-- ===========================================================================
create table public.alu_staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('alumni_admin', 'coordinator', 'fundraising', 'events', 'moderator', 'auditor')),
  campus_id uuid,
  status text not null default 'active' check (status in ('active', 'ended')),
  valid_from date not null default current_date, valid_to date,
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (valid_to is null or valid_to >= valid_from),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
-- A coordinator with a campus is a campus alumni coordinator; without one, a school-wide coordinator.
create unique index alu_staff_live_uq on public.alu_staff (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';

create table public.alu_attendance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null, campus_id uuid, programme text, class_label text, from_year integer, to_year integer,
  student_id uuid, source text not null default 'admin' check (source in ('self', 'admin', 'student_transition')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (from_year is null or to_year is null or to_year >= from_year),
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index alu_attendance_uq on public.alu_attendance (tenant_id, profile_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(programme, ''), coalesce(from_year, 0));

-- Consent history: every grant and withdrawal is a new row; nothing is edited.
create table public.alu_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null,
  purpose text not null check (purpose in ('directory', 'communications', 'donor_recognition')),
  granted boolean not null, text_version text not null default 'v1', source text not null check (source in ('self', 'admin', 'migration')),
  recorded_by uuid, occurred_at timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);
create index alu_consents_idx on public.alu_consents (tenant_id, profile_id, purpose, occurred_at desc);

-- The review queue: verification, changes to identity fields, career updates, achievements and success stories.
create table public.alu_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null,
  kind text not null check (kind in ('verification', 'profile_change', 'career_update', 'achievement', 'success_story')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 5000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  published boolean not null default false,
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (status in ('pending', 'withdrawn') or decided_by is not null),
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);
create index alu_requests_queue_idx on public.alu_requests (tenant_id, status, kind, created_at);
create unique index alu_requests_one_pending_verification on public.alu_requests (tenant_id, profile_id) where kind = 'verification' and status = 'pending';

create table public.alu_groups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  kind text not null check (kind in ('batch', 'campus', 'programme', 'region', 'interest')),
  description text check (description is null or char_length(description) <= 600),
  campus_id uuid, batch_year integer check (batch_year is null or batch_year between 1950 and 2100), programme text, region text,
  join_policy text not null default 'approval' check (join_policy in ('open', 'approval')),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.alu_group_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  group_id uuid not null, profile_id uuid not null,
  role text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  status text not null default 'requested' check (status in ('requested', 'active', 'declined', 'removed', 'left')),
  decided_by uuid, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, group_id, profile_id),
  foreign key (tenant_id, group_id) references public.alu_groups (tenant_id, id) on delete cascade,
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);

-- Mentoring: a person opts in and states what they offer or seek. Matching only ever uses people who said yes.
create table public.alu_mentoring (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  profile_id uuid not null,
  can_mentor boolean not null default false, seeks_mentor boolean not null default false,
  topics text[] not null default '{}' check (cardinality(topics) <= 12),
  consent_to_match boolean not null default false,
  share_contact_on_match boolean not null default false,
  status text not null default 'active' check (status in ('active', 'paused')),
  updated_at timestamptz not null default now(),
  unique (tenant_id, profile_id),
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);
create table public.alu_mentorships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  mentor_profile_id uuid not null, mentee_profile_id uuid not null,
  topic text check (topic is null or char_length(topic) between 2 and 80),
  status text not null default 'requested' check (status in ('requested', 'active', 'completed', 'declined', 'ended', 'expired')),
  requested_by_profile_id uuid not null,
  request_note text check (request_note is null or char_length(request_note) <= 300),
  mentor_shares_contact boolean not null default false, mentee_shares_contact boolean not null default false,
  started_on date, ended_on date, outcome text check (outcome is null or outcome in ('achieved', 'partly', 'not_achieved', 'withdrawn')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (mentor_profile_id <> mentee_profile_id),
  check (requested_by_profile_id in (mentor_profile_id, mentee_profile_id)),
  foreign key (tenant_id, mentor_profile_id) references public.alumni_profiles (tenant_id, id),
  foreign key (tenant_id, mentee_profile_id) references public.alumni_profiles (tenant_id, id)
);
-- One live pair at a time.
create unique index alu_mentorship_live_uq on public.alu_mentorships (tenant_id, mentor_profile_id, mentee_profile_id) where status in ('requested', 'active');
create table public.alu_mentor_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  mentorship_id uuid not null, held_on date not null, minutes integer not null check (minutes between 5 and 480),
  -- The notes are for the two people; coordinators see only the date, the length and the usefulness.
  notes text check (notes is null or char_length(notes) <= 1000),
  usefulness text check (usefulness is null or usefulness in ('helpful', 'neutral', 'not_helpful')),
  logged_by_profile_id uuid not null, created_at timestamptz not null default now(),
  foreign key (tenant_id, mentorship_id) references public.alu_mentorships (tenant_id, id) on delete cascade
);

create table public.alu_opportunities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('volunteer', 'guest_talk', 'career_day', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text check (description is null or char_length(description) <= 1000),
  campus_id uuid, starts_on date not null, ends_on date, capacity integer check (capacity is null or capacity between 1 and 10000),
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), check (ends_on is null or ends_on >= starts_on),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.alu_signups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  opportunity_id uuid not null, profile_id uuid not null,
  status text not null default 'registered' check (status in ('registered', 'approved', 'declined', 'withdrawn', 'completed')),
  hours numeric(6,2) check (hours is null or hours between 0 and 500),
  note text check (note is null or char_length(note) <= 300), decided_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, opportunity_id, profile_id),
  check (status <> 'completed' or hours is not null),
  foreign key (tenant_id, opportunity_id) references public.alu_opportunities (tenant_id, id) on delete cascade,
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);

create table public.alu_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('reunion', 'meetup', 'webinar', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text check (description is null or char_length(description) <= 1000),
  campus_id uuid, batch_year integer check (batch_year is null or batch_year between 1950 and 2100),
  starts_at timestamptz not null, ends_at timestamptz, venue text check (venue is null or char_length(venue) <= 200),
  capacity integer check (capacity is null or capacity between 1 and 100000), max_guests integer not null default 0 check (max_guests between 0 and 5),
  status text not null default 'proposed' check (status in ('proposed', 'open', 'closed', 'cancelled', 'completed', 'declined')),
  -- Soft link to the M24 event that runs the day; M24 owns that event, so it is not checked here.
  m24_event_id uuid,
  proposed_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), check (ends_at is null or ends_at > starts_at),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.alu_rsvps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null, profile_id uuid not null,
  status text not null check (status in ('going', 'maybe', 'declined', 'waitlist', 'cancelled')),
  guest_count integer not null default 0 check (guest_count between 0 and 5),
  guests jsonb not null default '[]'::jsonb check (jsonb_typeof(guests) = 'array' and pg_column_size(guests) <= 1200),
  attended boolean not null default false,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, event_id, profile_id), unique (tenant_id, idempotency_key),
  check (jsonb_array_length(guests) <= guest_count),
  foreign key (tenant_id, event_id) references public.alu_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id) on delete cascade
);

-- Fundraising. Money is integer paise. A pledge is a commitment; a contribution is a record of a payment somebody reports; only 'verified' counts as received.
create table public.alu_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  description text check (description is null or char_length(description) <= 2000),
  category text not null check (category in ('scholarship', 'infrastructure', 'library_lab', 'student_support', 'institutional', 'community')),
  restriction text not null check (restriction in ('restricted', 'unrestricted')),
  campus_id uuid, visibility text not null default 'alumni' check (visibility in ('alumni', 'campus')),
  goal_paise bigint not null check (goal_paise between 100 and 10000000000),
  starts_on date not null, ends_on date not null,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'published', 'closed', 'cancelled')),
  created_by uuid not null, approved_by uuid, approved_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code), check (ends_on >= starts_on),
  check (status not in ('approved', 'published', 'closed') or approved_by is not null),
  check (approved_by is null or approved_by <> created_by),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.alu_donors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('individual', 'organisation')),
  profile_id uuid, org_name text check (org_name is null or char_length(btrim(org_name)) between 2 and 140),
  recognition text not null default 'anonymous' check (recognition in ('named', 'class_only', 'anonymous')),
  display_name text check (display_name is null or char_length(btrim(display_name)) between 2 and 100),
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((kind = 'individual') = (profile_id is not null) and (kind = 'organisation') = (org_name is not null)),
  foreign key (tenant_id, profile_id) references public.alumni_profiles (tenant_id, id)
);
create unique index alu_donor_profile_uq on public.alu_donors (tenant_id, profile_id) where profile_id is not null;
create table public.alu_pledges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campaign_id uuid not null, donor_id uuid not null,
  amount_paise bigint not null check (amount_paise between 100 and 10000000000),
  frequency text not null default 'once' check (frequency in ('once', 'monthly', 'quarterly', 'yearly')),
  installments integer not null default 1 check (installments between 1 and 60),
  anonymous boolean not null default false,
  status text not null default 'pledged' check (status in ('pledged', 'cancelled')),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  created_by uuid not null, idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check ((frequency = 'once') = (installments = 1)),
  foreign key (tenant_id, campaign_id) references public.alu_campaigns (tenant_id, id),
  foreign key (tenant_id, donor_id) references public.alu_donors (tenant_id, id)
);
create table public.alu_contributions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campaign_id uuid not null, donor_id uuid not null, pledge_id uuid,
  amount_paise bigint not null check (amount_paise between 100 and 10000000000),
  method text not null check (method in ('cash', 'bank_transfer', 'cheque', 'upi_manual', 'other')),
  -- A reference the person typed (a bank or UPI transaction id, a cheque number): letters, digits and dashes only. No card or credential has a place here.
  reference text not null check (reference ~ '^[A-Za-z0-9-]{4,40}$'),
  received_on date not null,
  anonymous boolean not null default false,
  state text not null default 'reported' check (state in ('reported', 'verified', 'rejected', 'reversed')),
  recorded_by uuid not null, verified_by uuid, verified_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  reversed_by uuid, reversed_at timestamptz, reverse_reason text check (reverse_reason is null or char_length(reverse_reason) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check ((state in ('verified', 'rejected', 'reversed')) = (verified_by is not null)),
  check ((state = 'reversed') = (reversed_by is not null)),
  check (verified_by is null or verified_by <> recorded_by),
  foreign key (tenant_id, campaign_id) references public.alu_campaigns (tenant_id, id),
  foreign key (tenant_id, donor_id) references public.alu_donors (tenant_id, id),
  foreign key (tenant_id, pledge_id) references public.alu_pledges (tenant_id, id)
);
-- The same typed reference cannot be counted twice in a campaign.
create unique index alu_contribution_ref_uq on public.alu_contributions (tenant_id, campaign_id, method, reference) where state <> 'rejected';

create table public.alu_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  ref_type text not null check (ref_type in ('campaign', 'contribution', 'profile')),
  ref_id uuid not null, document_id uuid not null,
  kind text not null check (kind in ('campaign_doc', 'approval_record', 'acknowledgement', 'correspondence', 'profile_doc')),
  linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, ref_type, ref_id, document_id)
);

create table public.alu_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, actor_role text, campus_id uuid, profile_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 3000)
);
create index alu_audit_idx on public.alu_audit (tenant_id, occurred_at desc);
create index alu_audit_ref_idx on public.alu_audit (tenant_id, ref_type, ref_id);

-- ===========================================================================
-- 3. Locked down: service role only; the audit log and the consent history are append-only
-- ===========================================================================
create index alu_mentor_sessions_idx on public.alu_mentor_sessions (tenant_id, mentorship_id, held_on);
alter table public.alu_staff enable row level security; alter table public.alu_staff force row level security;
revoke all on public.alu_staff from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_staff to service_role;
alter table public.alu_attendance enable row level security; alter table public.alu_attendance force row level security;
revoke all on public.alu_attendance from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_attendance to service_role;
alter table public.alu_consents enable row level security; alter table public.alu_consents force row level security;
revoke all on public.alu_consents from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_consents to service_role;
alter table public.alu_requests enable row level security; alter table public.alu_requests force row level security;
revoke all on public.alu_requests from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_requests to service_role;
alter table public.alu_groups enable row level security; alter table public.alu_groups force row level security;
revoke all on public.alu_groups from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_groups to service_role;
alter table public.alu_group_members enable row level security; alter table public.alu_group_members force row level security;
revoke all on public.alu_group_members from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_group_members to service_role;
alter table public.alu_mentoring enable row level security; alter table public.alu_mentoring force row level security;
revoke all on public.alu_mentoring from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_mentoring to service_role;
alter table public.alu_mentorships enable row level security; alter table public.alu_mentorships force row level security;
revoke all on public.alu_mentorships from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_mentorships to service_role;
alter table public.alu_mentor_sessions enable row level security; alter table public.alu_mentor_sessions force row level security;
revoke all on public.alu_mentor_sessions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_mentor_sessions to service_role;
alter table public.alu_opportunities enable row level security; alter table public.alu_opportunities force row level security;
revoke all on public.alu_opportunities from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_opportunities to service_role;
alter table public.alu_signups enable row level security; alter table public.alu_signups force row level security;
revoke all on public.alu_signups from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_signups to service_role;
alter table public.alu_events enable row level security; alter table public.alu_events force row level security;
revoke all on public.alu_events from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_events to service_role;
alter table public.alu_rsvps enable row level security; alter table public.alu_rsvps force row level security;
revoke all on public.alu_rsvps from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_rsvps to service_role;
alter table public.alu_campaigns enable row level security; alter table public.alu_campaigns force row level security;
revoke all on public.alu_campaigns from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_campaigns to service_role;
alter table public.alu_donors enable row level security; alter table public.alu_donors force row level security;
revoke all on public.alu_donors from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_donors to service_role;
alter table public.alu_pledges enable row level security; alter table public.alu_pledges force row level security;
revoke all on public.alu_pledges from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_pledges to service_role;
alter table public.alu_contributions enable row level security; alter table public.alu_contributions force row level security;
revoke all on public.alu_contributions from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_contributions to service_role;
alter table public.alu_documents enable row level security; alter table public.alu_documents force row level security;
revoke all on public.alu_documents from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_documents to service_role;
alter table public.alu_audit enable row level security; alter table public.alu_audit force row level security;
revoke all on public.alu_audit from public, anon, authenticated, service_role; grant select, insert, update, delete on public.alu_audit to service_role;
revoke update, delete on public.alu_audit, public.alu_consents from service_role;
revoke truncate on public.alu_audit, public.alu_consents from service_role;
create function private.alu_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'this alumni record cannot be changed' using errcode = '42501';
end $$;
create function private.alu_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this alumni record cannot be changed' using errcode = '42501'; end $$;
create trigger alu_audit_no_change before update or delete on public.alu_audit for each row execute function private.alu_immutable();
create trigger alu_audit_no_truncate before truncate on public.alu_audit for each statement execute function private.alu_no_truncate();
create trigger alu_consents_no_change before update or delete on public.alu_consents for each row execute function private.alu_immutable();
create trigger alu_consents_no_truncate before truncate on public.alu_consents for each statement execute function private.alu_no_truncate();
-- Money rows keep their amounts: only the state and its decision fields may change.
create function private.alu_money_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.amount_paise <> old.amount_paise or new.campaign_id <> old.campaign_id or new.donor_id <> old.donor_id or new.reference <> old.reference or new.method <> old.method or new.recorded_by <> old.recorded_by then
    raise exception 'a recorded contribution cannot be edited; reject it and record it again' using errcode = '42501'; end if;
  if old.state in ('rejected', 'reversed') and new.state <> old.state then raise exception 'this contribution is final' using errcode = 'P0409'; end if;
  return new;
end $$;
create trigger alu_contributions_guard before update on public.alu_contributions for each row execute function private.alu_money_guard();

-- ===========================================================================
-- 4. Helpers: audit, roles, campus scope, ownership
-- ===========================================================================
create function private.alu_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_profile uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.alu_audit (tenant_id, action, actor_user_id, actor_role, campus_id, profile_id, ref_type, ref_id, meta)
  values (p_tenant, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1),
          p_campus, p_profile, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.alu_is_admin(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.alu_covers(p_tenant uuid, p_actor uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;
-- Capabilities: manage (alumni staff, archive), verify_profile, directory (read contact details), merge, groups, mentoring, volunteer, events, announce, report, export,
-- audit, campaign (create and edit), approve_campaign, donors (see who gave), contributions (record), verify_money (confirm a contribution against the school's books), view.
create function private.alu_can(p_tenant uuid, p_actor uuid, p_campus uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare s record; v_role text;
begin
  if p_actor is null then return false; end if;
  if private.alu_is_admin(p_tenant, p_actor) then return private.alu_covers(p_tenant, p_actor, p_campus); end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1;
  if v_role is null or v_role in ('parent', 'student', 'alumni') then return false; end if;
  if v_role = 'accountant' and p_cap in ('verify_money', 'donors', 'contributions', 'report', 'view') and private.alu_covers(p_tenant, p_actor, p_campus) then return true; end if;
  if p_cap in ('manage') then return false; end if;
  for s in select st.role from public.alu_staff st where st.tenant_id = p_tenant and st.user_id = p_actor and st.status = 'active' and st.valid_from <= current_date and (st.valid_to is null or st.valid_to >= current_date)
                and (st.campus_id is null or st.campus_id = p_campus) loop
    if s.role = 'alumni_admin' and p_cap in ('verify_profile', 'directory', 'merge', 'groups', 'mentoring', 'volunteer', 'events', 'announce', 'report', 'export', 'audit', 'campaign', 'approve_campaign', 'donors', 'contributions', 'view') then return true; end if;
    if s.role = 'coordinator' and p_cap in ('verify_profile', 'directory', 'groups', 'mentoring', 'volunteer', 'events', 'announce', 'report', 'view') then return true; end if;
    if s.role = 'fundraising' and p_cap in ('campaign', 'donors', 'contributions', 'announce', 'report', 'view') then return true; end if;
    if s.role = 'events' and p_cap in ('events', 'volunteer', 'view') then return true; end if;
    if s.role = 'moderator' and p_cap in ('groups', 'view') then return true; end if;
    if s.role = 'auditor' and p_cap in ('report', 'audit', 'view') then return true; end if;
  end loop;
  return false;
end $$;
create function private.alu_need(p_tenant uuid, p_actor uuid, p_campus uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not coalesce(private.alu_can(p_tenant, p_actor, p_campus, p_cap), false) then raise exception 'not allowed' using errcode = '42501'; end if; end $$;
-- Does the person hold the capability anywhere (for lists that are then limited by campus)?
create function private.alu_any(p_tenant uuid, p_actor uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if private.alu_can(p_tenant, p_actor, null, p_cap) then return true; end if;
  return exists (select 1 from public.campuses c where c.tenant_id = p_tenant and private.alu_can(p_tenant, p_actor, c.id, p_cap));
end $$;
create function private.alu_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if;
  return p;
end $$;
create function private.alu_denied(p_tenant uuid, p_actor uuid, p_campus uuid, p_ref_type text, p_ref uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.alu_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, null, p_ref_type, p_ref, '{}'::jsonb);
  return jsonb_build_object('denied', p_reason);
end $$;
create function private.alu_emit(p_tenant uuid, p_type text, p_payload jsonb, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, p_payload, left(p_key, 200))
$$;
create function private.alu_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function private.alu_prof(p_tenant uuid, p_id uuid) returns public.alumni_profiles language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles;
begin
  select * into a from public.alumni_profiles where tenant_id = p_tenant and id = p_id;
  if not found then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  return a;
end $$;
-- A staff member's access to one profile (by the profile's campus). Not found and not allowed look the same to a person who may not see it.
create function private.alu_prof_need(p_tenant uuid, p_actor uuid, p_id uuid, p_cap text) returns public.alumni_profiles language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_prof(p_tenant, p_id);
begin
  if not private.alu_can(p_tenant, p_actor, a.campus_id, p_cap) then raise exception 'not allowed' using errcode = '42501'; end if;
  return a;
end $$;
-- The signed-in person's own profile. Alumni never name a profile: it is always found from who they are.
create function private.alu_me(p_tenant uuid, p_actor uuid, p_verified boolean default false) returns public.alumni_profiles language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles;
begin
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.alumni_profiles where tenant_id = p_tenant and user_id = p_actor and membership_status in ('active', 'inactive');
  if not found then raise exception 'no alumni profile is linked to this account' using errcode = 'P0404'; end if;
  if p_verified and (a.status <> 'verified' or a.membership_status <> 'active') then raise exception 'your alumni profile must be verified first' using errcode = '42501'; end if;
  return a;
end $$;
-- Did this campus ever teach this person? Used to show campus-limited groups, events and campaigns.
create function private.alu_attended(p_tenant uuid, p_profile uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_campus is null or exists (select 1 from public.alumni_profiles a where a.tenant_id = p_tenant and a.id = p_profile and a.campus_id = p_campus)
      or exists (select 1 from public.alu_attendance t where t.tenant_id = p_tenant and t.profile_id = p_profile and t.campus_id = p_campus)
$$;
create function private.alu_clean_contact(a public.alumni_profiles) returns void language plpgsql immutable set search_path = '' as $$
begin
  if a.email is not null and (a.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(a.email) > 254 or a.email <> lower(a.email)) then raise exception 'the email address is not valid' using errcode = '22023'; end if;
  if a.phone is not null and a.phone !~ '^\+91[6-9][0-9]{9}$' then raise exception 'the phone number must be an Indian mobile number as +91 followed by 10 digits' using errcode = '22023'; end if;
end $$;

-- Profile JSON by audience. 'staff' and 'self' include contact details (a staff read of them is logged by the caller); 'list' never does; 'peer' is what the member
-- directory may show, and only the parts the person chose to show.
create function private.alu_pj(a public.alumni_profiles, p_level text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_level in ('staff', 'self') then
    return jsonb_build_object('id', a.id, 'full_name', a.full_name, 'passing_year', a.passing_year, 'last_class', a.last_class, 'campus_id', a.campus_id, 'programme', a.programme, 'batch', a.batch,
      'student_linked', a.student_id is not null, 'has_account', a.user_id is not null, 'status', a.status, 'membership_status', a.membership_status, 'source', a.source,
      'email', a.email, 'phone', a.phone, 'city', a.city, 'country', a.country, 'occupation', a.occupation, 'organisation', a.organisation, 'designation', a.designation,
      'institution', a.institution, 'field_or_course', a.field_or_course, 'achievements', a.achievements, 'photo_storage_key', a.photo_storage_key,
      'linkedin_url', a.linkedin_url, 'instagram_url', a.instagram_url, 'scholar_url', a.scholar_url, 'website_url', a.website_url, 'willing_to_mentor', a.willing_to_mentor,
      'privacy', jsonb_build_object('directory_consent', a.directory_consent, 'show_graduation', a.show_graduation, 'show_employment', a.show_employment, 'show_city', a.show_city, 'comms_consent', a.comms_consent),
      'merged_into', a.merged_into, 'archived_at', a.archived_at, 'version', a.version, 'created_at', a.created_at, 'updated_at', a.updated_at);
  elsif p_level = 'list' then
    return jsonb_build_object('id', a.id, 'full_name', a.full_name, 'passing_year', a.passing_year, 'last_class', a.last_class, 'campus_id', a.campus_id, 'programme', a.programme, 'batch', a.batch,
      'student_linked', a.student_id is not null, 'has_account', a.user_id is not null, 'status', a.status, 'membership_status', a.membership_status, 'source', a.source,
      'directory_consent', a.directory_consent, 'comms_consent', a.comms_consent, 'version', a.version, 'created_at', a.created_at);
  end if;
  return jsonb_strip_nulls(jsonb_build_object('id', a.id, 'full_name', a.full_name,
    'passing_year', case when a.show_graduation then a.passing_year end, 'programme', case when a.show_graduation then a.programme end, 'batch', case when a.show_graduation then a.batch end,
    'occupation', case when a.show_employment then a.occupation end, 'organisation', case when a.show_employment then a.organisation end, 'designation', case when a.show_employment then a.designation end,
    'city', case when a.show_city then a.city end, 'country', case when a.show_city then a.country end,
    'willing_to_mentor', a.willing_to_mentor));
end $$;

-- ===========================================================================
-- 5. Alumni staff
-- ===========================================================================
create function public.alu_staff_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null, p_valid_to date default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.alu_staff;
begin
  if not private.alu_is_admin(p_tenant_id, p_actor_id) or not private.alu_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_role not in ('alumni_admin', 'coordinator', 'fundraising', 'events', 'moderator', 'auditor') then raise exception 'unknown role' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' and m.role::text not in ('parent', 'student', 'alumni')) then
    raise exception 'only active school staff can be given an alumni duty' using errcode = '22023'; end if;
  if p_valid_to is not null and p_valid_to < current_date then raise exception 'the end date is in the past' using errcode = '22023'; end if;
  insert into public.alu_staff (tenant_id, user_id, role, campus_id, valid_to, created_by) values (p_tenant_id, p_user_id, p_role, p_campus_id, p_valid_to, p_actor_id) returning * into s;
  perform private.alu_log(p_tenant_id, p_actor_id, 'staff.assigned', p_campus_id, null, 'alu_staff', s.id, jsonb_build_object('role', p_role));
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.alu_staff_end_v1(p_tenant_id uuid, p_actor_id uuid, p_staff_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.alu_staff;
begin
  select * into s from public.alu_staff where tenant_id = p_tenant_id and id = p_staff_id for update;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  if not private.alu_is_admin(p_tenant_id, p_actor_id) or not private.alu_covers(p_tenant_id, p_actor_id, s.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.alu_staff set status = 'ended', valid_to = least(coalesce(valid_to, current_date), current_date) where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.alu_log(p_tenant_id, p_actor_id, 'staff.ended', s.campus_id, null, 'alu_staff', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.alu_staff_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'audit') and not private.alu_is_admin(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.created_at) from public.alu_staff s where s.tenant_id = p_tenant_id and s.status = 'active'
                    and (private.alu_is_admin(p_tenant_id, p_actor_id) and private.alu_covers(p_tenant_id, p_actor_id, s.campus_id) or private.alu_can(p_tenant_id, p_actor_id, s.campus_id, 'audit'))), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 6. Profiles: transition from a student, create, update, read, list, verify, link, duplicates, merge, archive
-- ===========================================================================
-- Turns a student who has already left (M3 status 'alumni') into an alumni profile. The student row and its history are only read. No phone, address, medical or
-- family data is copied: the alumnus supplies their own contact details later. Doing it twice returns the same profile.
create function public.alu_profile_from_student_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st record; a public.alumni_profiles; v_campus uuid; v_year integer; pl record;
begin
  select s.id, s.full_name, s.class_label, s.status::text status, s.left_on, s.erased_at into st from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := coalesce(nullif(p->>'campus_id', '')::uuid, (select pl2.campus_id from public.student_campus_placements pl2 where pl2.tenant_id = p_tenant_id and pl2.student_id = p_student_id order by pl2.valid_from desc limit 1));
  perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'verify_profile');
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and student_id = p_student_id and membership_status <> 'merged';
  if found then return private.alu_pj(a, 'list') || jsonb_build_object('replayed', true); end if;
  if st.status <> 'alumni' then raise exception 'the student has not left the school: record the leaving in the student record first' using errcode = 'P0409'; end if;
  if st.erased_at is not null then raise exception 'the student record has been erased' using errcode = 'P0409'; end if;
  v_year := coalesce(nullif(p->>'graduation_year', '')::integer, extract(year from st.left_on)::integer);
  if v_year is null or v_year not between 1950 and 2100 then raise exception 'a graduation year is required' using errcode = '22023'; end if;
  insert into public.alumni_profiles (tenant_id, student_id, full_name, passing_year, last_class, campus_id, programme, batch, status, verified_by, source, created_by)
  values (p_tenant_id, p_student_id, st.full_name, v_year, st.class_label, v_campus, nullif(btrim(p->>'programme'), ''), nullif(btrim(p->>'batch'), ''), 'verified', p_actor_id, 'student_transition', p_actor_id) returning * into a;
  for pl in select distinct on (x.campus_id) x.campus_id, extract(year from x.valid_from)::integer fy, extract(year from x.valid_to)::integer ty
              from public.student_campus_placements x where x.tenant_id = p_tenant_id and x.student_id = p_student_id order by x.campus_id, x.valid_from loop
    insert into public.alu_attendance (tenant_id, profile_id, campus_id, programme, class_label, from_year, to_year, student_id, source)
    values (p_tenant_id, a.id, pl.campus_id, a.programme, null, pl.fy, greatest(pl.fy, coalesce(pl.ty, v_year)), p_student_id, 'student_transition') on conflict do nothing;
  end loop;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.from_student', a.campus_id, a.id, 'alumni_profile', a.id, jsonb_build_object('basis', 'm3_student_record'));
  return private.alu_pj(a, 'list');
end $$;

create function private.alu_dupes(p_tenant uuid, p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'full_name', b.full_name, 'passing_year', b.passing_year, 'reasons', to_jsonb(array_remove(array[
      case when a.student_id is not null and a.student_id = b.student_id then 'same_student' end,
      case when a.email is not null and lower(a.email) = lower(b.email) then 'same_email' end,
      case when a.phone is not null and a.phone = b.phone then 'same_phone' end,
      case when lower(btrim(a.full_name)) = lower(btrim(b.full_name)) and a.passing_year = b.passing_year then 'same_name_and_year' end], null)))), '[]'::jsonb)
    from public.alumni_profiles a join public.alumni_profiles b on b.tenant_id = a.tenant_id and b.id <> a.id and b.membership_status <> 'merged'
   where a.tenant_id = p_tenant and a.id = p_id
     and ((a.student_id is not null and a.student_id = b.student_id) or (a.email is not null and lower(a.email) = lower(b.email)) or (a.phone is not null and a.phone = b.phone)
          or (lower(btrim(a.full_name)) = lower(btrim(b.full_name)) and a.passing_year = b.passing_year))
$$;

create function public.alu_profile_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles; v_campus uuid := nullif(p->>'campus_id', '')::uuid; d jsonb;
begin
  perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'verify_profile');
  if nullif(p->>'student_id', '') is not null then raise exception 'use the student transition to link a student' using errcode = '22023'; end if;
  insert into public.alumni_profiles (tenant_id, full_name, passing_year, last_class, campus_id, programme, batch, email, phone, city, country, occupation, organisation, designation, institution, field_or_course, status, source, created_by)
  values (p_tenant_id, btrim(p->>'full_name'), (p->>'passing_year')::integer, nullif(btrim(p->>'last_class'), ''), v_campus, nullif(btrim(p->>'programme'), ''), nullif(btrim(p->>'batch'), ''), lower(nullif(btrim(p->>'email'), '')), nullif(btrim(p->>'phone'), ''),
          nullif(btrim(p->>'city'), ''), nullif(btrim(p->>'country'), ''), nullif(p->>'occupation', ''), nullif(btrim(p->>'organisation'), ''), nullif(btrim(p->>'designation'), ''), nullif(btrim(p->>'institution'), ''), nullif(btrim(p->>'field_or_course'), ''),
          'pending', 'admin', p_actor_id) returning * into a;
  perform private.alu_clean_contact(a);
  if a.email is null and a.phone is null then raise exception 'an email or a phone number is required' using errcode = '22023'; end if;
  d := private.alu_dupes(p_tenant_id, a.id);
  if jsonb_array_length(d) > 0 and coalesce((p->>'confirm_not_duplicate')::boolean, false) is not true then
    raise exception 'possible_duplicate:%', (select string_agg(x->>'id', ',') from jsonb_array_elements(d) x) using errcode = 'P0409'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.created', a.campus_id, a.id, 'alumni_profile', a.id, jsonb_build_object('possible_duplicates', jsonb_array_length(d)));
  return private.alu_pj(a, 'staff') || jsonb_build_object('possible_duplicates', d);
end $$;

create function public.alu_profile_update_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles; n public.alumni_profiles; v_campus uuid;
begin
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = p_profile_id for update;
  if not found then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  if not private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.membership_status = 'merged' then raise exception 'this profile was merged into another' using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'the profile changed; reload it' using errcode = 'P0409'; end if;
  v_campus := case when p ? 'campus_id' then nullif(p->>'campus_id', '')::uuid else a.campus_id end;
  if v_campus is distinct from a.campus_id and not private.alu_can(p_tenant_id, p_actor_id, v_campus, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.alumni_profiles set
    full_name = case when p ? 'full_name' then btrim(p->>'full_name') else full_name end, passing_year = case when p ? 'passing_year' then (p->>'passing_year')::integer else passing_year end,
    last_class = case when p ? 'last_class' then nullif(btrim(p->>'last_class'), '') else last_class end, campus_id = v_campus,
    programme = case when p ? 'programme' then nullif(btrim(p->>'programme'), '') else programme end, batch = case when p ? 'batch' then nullif(btrim(p->>'batch'), '') else batch end,
    email = case when p ? 'email' then lower(nullif(btrim(p->>'email'), '')) else email end, phone = case when p ? 'phone' then nullif(btrim(p->>'phone'), '') else phone end,
    city = case when p ? 'city' then nullif(btrim(p->>'city'), '') else city end, country = case when p ? 'country' then nullif(btrim(p->>'country'), '') else country end,
    occupation = case when p ? 'occupation' then nullif(p->>'occupation', '') else occupation end, organisation = case when p ? 'organisation' then nullif(btrim(p->>'organisation'), '') else organisation end,
    designation = case when p ? 'designation' then nullif(btrim(p->>'designation'), '') else designation end, institution = case when p ? 'institution' then nullif(btrim(p->>'institution'), '') else institution end,
    field_or_course = case when p ? 'field_or_course' then nullif(btrim(p->>'field_or_course'), '') else field_or_course end, achievements = case when p ? 'achievements' then nullif(btrim(p->>'achievements'), '') else achievements end,
    linkedin_url = case when p ? 'linkedin_url' then nullif(p->>'linkedin_url', '') else linkedin_url end, instagram_url = case when p ? 'instagram_url' then nullif(p->>'instagram_url', '') else instagram_url end,
    scholar_url = case when p ? 'scholar_url' then nullif(p->>'scholar_url', '') else scholar_url end, website_url = case when p ? 'website_url' then nullif(p->>'website_url', '') else website_url end,
    willing_to_mentor = case when p ? 'willing_to_mentor' then (p->>'willing_to_mentor')::boolean else willing_to_mentor end,
    version = version + 1, updated_at = now()
   where tenant_id = p_tenant_id and id = a.id returning * into n;
  perform private.alu_clean_contact(n);
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.updated', n.campus_id, n.id, 'alumni_profile', n.id, jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p) k)));
  return private.alu_pj(n, 'staff');
end $$;

-- One profile with its contact details. The read is logged, because contact details are the sensitive part.
create function public.alu_profile_get_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_prof(p_tenant_id, p_profile_id); v_contact boolean;
begin
  if not private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'view') then raise exception 'not allowed' using errcode = '42501'; end if;
  v_contact := private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'directory');
  if v_contact then perform private.alu_log(p_tenant_id, p_actor_id, 'profile.read_contact', a.campus_id, a.id, 'alumni_profile', a.id, '{}'::jsonb); end if;
  return (case when v_contact then private.alu_pj(a, 'staff') else private.alu_pj(a, 'list') end)
    || jsonb_build_object('attendance', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'campus_id', t.campus_id, 'programme', t.programme, 'class_label', t.class_label, 'from_year', t.from_year, 'to_year', t.to_year) order by t.from_year nulls last) from public.alu_attendance t where t.tenant_id = p_tenant_id and t.profile_id = a.id), '[]'::jsonb),
                          'consent_history', case when v_contact then coalesce((select jsonb_agg(jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'source', c.source, 'at', c.occurred_at) order by c.occurred_at desc) from public.alu_consents c where c.tenant_id = p_tenant_id and c.profile_id = a.id), '[]'::jsonb) end,
                          'possible_duplicates', case when private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'verify_profile') then private.alu_dupes(p_tenant_id, a.id) end);
end $$;

-- Staff list: never carries contact details. Limited to the campuses the person may see.
create function public.alu_profiles_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_q text := nullif(btrim(p->>'q'), ''); rows jsonb; total integer;
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'view') then raise exception 'not allowed' using errcode = '42501'; end if;
  with f as (select a.* from public.alumni_profiles a where a.tenant_id = p_tenant_id and private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'view')
      and (v_q is null or a.full_name ilike '%' || replace(replace(left(v_q, 60), '%', ' '), '_', ' ') || '%')
      and (nullif(p->>'passing_year', '') is null or a.passing_year = (p->>'passing_year')::integer)
      and (nullif(p->>'campus_id', '') is null or a.campus_id = (p->>'campus_id')::uuid)
      and (nullif(p->>'programme', '') is null or a.programme = p->>'programme')
      and (nullif(p->>'status', '') is null or a.status = p->>'status')
      and a.membership_status = coalesce(nullif(p->>'membership_status', ''), a.membership_status)
      and (nullif(p->>'membership_status', '') is not null or a.membership_status <> 'merged'))
  select (select count(*) from f), coalesce(jsonb_agg(private.alu_pj(x, 'list') order by x.passing_year desc, x.full_name), '[]'::jsonb)
    into total, rows from (select * from f order by passing_year desc, full_name limit v_limit offset v_off) x;
  return jsonb_build_object('total', total, 'limit', v_limit, 'offset', v_off, 'items', rows);
end $$;

-- Verify or reject. The person who created a profile, and the person it belongs to, cannot decide it.
create function public.alu_profile_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles; n public.alumni_profiles;
begin
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = p_profile_id for update;
  if not found then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  if not private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.membership_status = 'merged' then raise exception 'this profile was merged into another' using errcode = 'P0409'; end if;
  if a.created_by = p_actor_id or a.user_id = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, a.campus_id, 'alumni_profile', a.id, 'self_verification'); end if;
  if a.status <> 'pending' then raise exception 'the profile is already %', a.status using errcode = 'P0409'; end if;
  update public.alumni_profiles set status = case when p_approve then 'verified' else 'rejected' end, verified_by = p_actor_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  update public.alu_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300) where tenant_id = p_tenant_id and profile_id = a.id and kind = 'verification' and status = 'pending';
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'profile.verified' else 'profile.rejected' end, n.campus_id, n.id, 'alumni_profile', n.id, '{}'::jsonb);
  if n.user_id is not null then perform private.notify(p_tenant_id, n.user_id, 'system', case when p_approve then 'Your alumni profile is verified' else 'Your alumni profile was not verified' end, left(p_note, 300), null); end if;
  return private.alu_pj(n, 'list');
end $$;

-- Links a profile to a school account. The account must belong to an active member of this school; one account holds one profile. Giving the account the
-- 'alumni' role is M27's job; this function does not create or change an account.
create function public.alu_profile_link_user_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_user_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'verify_profile'); n public.alumni_profiles;
begin
  if a.membership_status = 'merged' then raise exception 'this profile was merged into another' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active') then raise exception 'that account is not an active member of this school' using errcode = 'P0404'; end if;
  if p_user_id = p_actor_id then raise exception 'you cannot link your own account to a profile you manage' using errcode = '42501'; end if;
  update public.alumni_profiles set user_id = p_user_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.linked', n.campus_id, n.id, 'alumni_profile', n.id, '{}'::jsonb);
  return private.alu_pj(n, 'list');
end $$;
create function public.alu_profile_duplicates_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'verify_profile');
begin return private.alu_dupes(p_tenant_id, a.id); end $$;

create function public.alu_attendance_save_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_prof_need(p_tenant_id, p_actor_id, p_profile_id, 'verify_profile'); t public.alu_attendance; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if not private.alu_can(p_tenant_id, p_actor_id, v_campus, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.alu_attendance (tenant_id, profile_id, campus_id, programme, class_label, from_year, to_year, source)
  values (p_tenant_id, a.id, v_campus, nullif(btrim(p->>'programme'), ''), nullif(btrim(p->>'class_label'), ''), (p->>'from_year')::integer, (p->>'to_year')::integer, 'admin')
  on conflict (tenant_id, profile_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(programme, ''), coalesce(from_year, 0)) do update set to_year = excluded.to_year, class_label = excluded.class_label
  returning * into t;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.attendance_saved', v_campus, a.id, 'alu_attendance', t.id, '{}'::jsonb);
  return to_jsonb(t) - 'tenant_id';
end $$;

create function public.alu_profile_merge_v1(p_tenant_id uuid, p_actor_id uuid, p_keep_id uuid, p_merge_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare k public.alumni_profiles; m public.alumni_profiles; moved jsonb := '{}'::jsonb; c integer;
begin
  if p_keep_id = p_merge_id then raise exception 'choose two different profiles' using errcode = '22023'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into k from public.alumni_profiles where tenant_id = p_tenant_id and id = least(p_keep_id, p_merge_id) for update;
  select * into m from public.alumni_profiles where tenant_id = p_tenant_id and id = greatest(p_keep_id, p_merge_id) for update;
  if k.id is null or m.id is null then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  if k.id <> p_keep_id then declare t public.alumni_profiles := k; begin k := m; m := t; end; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, k.campus_id, 'merge'); perform private.alu_need(p_tenant_id, p_actor_id, m.campus_id, 'merge');
  if k.membership_status = 'merged' or m.membership_status = 'merged' then raise exception 'a merged profile cannot be merged again' using errcode = 'P0409'; end if;
  if k.user_id is not null and m.user_id is not null then raise exception 'merge_conflict:both_have_accounts' using errcode = 'P0409'; end if;
  if exists (select 1 from public.alu_donors d where d.tenant_id = p_tenant_id and d.profile_id = k.id) and exists (select 1 from public.alu_donors d where d.tenant_id = p_tenant_id and d.profile_id = m.id) then raise exception 'merge_conflict:both_are_donors' using errcode = 'P0409'; end if;
  if exists (select 1 from public.alu_mentorships x where x.tenant_id = p_tenant_id and ((x.mentor_profile_id = k.id and x.mentee_profile_id = m.id) or (x.mentor_profile_id = m.id and x.mentee_profile_id = k.id))) then raise exception 'merge_conflict:mentorship_between_them' using errcode = 'P0409'; end if;
  -- Records that belong to the person move to the profile that stays; a record both have (the same group, event or opportunity) is kept once.
  delete from public.alu_attendance a where a.tenant_id = p_tenant_id and a.profile_id = m.id and exists (select 1 from public.alu_attendance b where b.tenant_id = p_tenant_id and b.profile_id = k.id and b.campus_id is not distinct from a.campus_id and coalesce(b.programme, '') = coalesce(a.programme, '') and coalesce(b.from_year, 0) = coalesce(a.from_year, 0));
  update public.alu_attendance set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id; get diagnostics c = row_count; moved := moved || jsonb_build_object('attendance', c);
  delete from public.alu_group_members a where a.tenant_id = p_tenant_id and a.profile_id = m.id and exists (select 1 from public.alu_group_members b where b.tenant_id = p_tenant_id and b.profile_id = k.id and b.group_id = a.group_id);
  update public.alu_group_members set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id; get diagnostics c = row_count; moved := moved || jsonb_build_object('groups', c);
  delete from public.alu_rsvps a where a.tenant_id = p_tenant_id and a.profile_id = m.id and exists (select 1 from public.alu_rsvps b where b.tenant_id = p_tenant_id and b.profile_id = k.id and b.event_id = a.event_id);
  update public.alu_rsvps set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id; get diagnostics c = row_count; moved := moved || jsonb_build_object('rsvps', c);
  delete from public.alu_signups a where a.tenant_id = p_tenant_id and a.profile_id = m.id and exists (select 1 from public.alu_signups b where b.tenant_id = p_tenant_id and b.profile_id = k.id and b.opportunity_id = a.opportunity_id);
  update public.alu_signups set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id; get diagnostics c = row_count; moved := moved || jsonb_build_object('signups', c);
  update public.alu_requests set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id and not (kind = 'verification' and status = 'pending' and exists (select 1 from public.alu_requests r where r.tenant_id = p_tenant_id and r.profile_id = k.id and r.kind = 'verification' and r.status = 'pending'));
  update public.alu_requests set status = 'withdrawn' where tenant_id = p_tenant_id and profile_id = m.id and status = 'pending';
  update public.alu_mentorships set mentor_profile_id = k.id where tenant_id = p_tenant_id and mentor_profile_id = m.id;
  update public.alu_mentorships set mentee_profile_id = k.id where tenant_id = p_tenant_id and mentee_profile_id = m.id;
  update public.alu_mentorships set requested_by_profile_id = k.id where tenant_id = p_tenant_id and requested_by_profile_id = m.id;
  update public.alu_mentor_sessions set logged_by_profile_id = k.id where tenant_id = p_tenant_id and logged_by_profile_id = m.id;
  if exists (select 1 from public.alu_mentoring where tenant_id = p_tenant_id and profile_id = k.id) then delete from public.alu_mentoring where tenant_id = p_tenant_id and profile_id = m.id;
  else update public.alu_mentoring set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id; end if;
  update public.alu_donors set profile_id = k.id where tenant_id = p_tenant_id and profile_id = m.id;
  update public.alu_documents set ref_id = k.id where tenant_id = p_tenant_id and ref_type = 'profile' and ref_id = m.id
     and not exists (select 1 from public.alu_documents z where z.tenant_id = p_tenant_id and z.ref_type = 'profile' and z.ref_id = k.id and z.document_id = alu_documents.document_id);
  -- The profile that stays fills only its empty fields. Consent is personal and never carried over: the choices on the profile that stays remain exactly as they were.
  update public.alumni_profiles set user_id = null, student_id = null, email = null, phone = null, directory_consent = false, comms_consent = false, membership_status = 'merged', merged_into = k.id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = m.id;
  update public.alumni_profiles x set user_id = coalesce(x.user_id, m.user_id), student_id = coalesce(x.student_id, m.student_id), email = coalesce(x.email, m.email), phone = coalesce(x.phone, m.phone), city = coalesce(x.city, m.city), country = coalesce(x.country, m.country),
     occupation = coalesce(x.occupation, m.occupation), organisation = coalesce(x.organisation, m.organisation), designation = coalesce(x.designation, m.designation), institution = coalesce(x.institution, m.institution),
     field_or_course = coalesce(x.field_or_course, m.field_or_course), campus_id = coalesce(x.campus_id, m.campus_id), programme = coalesce(x.programme, m.programme), batch = coalesce(x.batch, m.batch),
     version = x.version + 1, updated_at = now() where x.tenant_id = p_tenant_id and x.id = k.id;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.merged', k.campus_id, k.id, 'alumni_profile', m.id, jsonb_build_object('into', k.id, 'moved', moved, 'reason', left(btrim(p_reason), 200)));
  return private.alu_pj((select a from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.id = k.id), 'list') || jsonb_build_object('moved', moved);
end $$;

-- Archive: the person leaves the directory, the mailing lists and every open list. With redact the contact details and links are removed as well. Nothing else is deleted.
create function public.alu_profile_archive_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid, p_reason text, p_redact boolean default false) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles; n public.alumni_profiles;
begin
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = p_profile_id for update;
  if not found then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, a.campus_id, 'manage');
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if a.membership_status in ('archived', 'merged') then raise exception 'already %', a.membership_status using errcode = 'P0409'; end if;
  update public.alumni_profiles set membership_status = 'archived', archived_at = now(), archived_reason = left(btrim(p_reason), 300), directory_consent = false, comms_consent = false,
         email = case when p_redact then null else email end, phone = case when p_redact then null else phone end, linkedin_url = case when p_redact then null else linkedin_url end,
         instagram_url = case when p_redact then null else instagram_url end, scholar_url = case when p_redact then null else scholar_url end, website_url = case when p_redact then null else website_url end,
         photo_storage_key = case when p_redact then null else photo_storage_key end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  insert into public.alu_consents (tenant_id, profile_id, purpose, granted, source, recorded_by) values (p_tenant_id, a.id, 'directory', false, 'admin', p_actor_id), (p_tenant_id, a.id, 'communications', false, 'admin', p_actor_id);
  update public.alu_group_members set status = 'removed', updated_at = now() where tenant_id = p_tenant_id and profile_id = a.id and status in ('active', 'requested');
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.archived', n.campus_id, n.id, 'alumni_profile', n.id, jsonb_build_object('redacted', p_redact));
  return private.alu_pj(n, 'list');
end $$;
create function public.alu_profile_restore_v1(p_tenant_id uuid, p_actor_id uuid, p_profile_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles; n public.alumni_profiles;
begin
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = p_profile_id for update;
  if not found then raise exception 'alumni profile not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, a.campus_id, 'manage');
  if a.membership_status <> 'archived' then raise exception 'the profile is not archived' using errcode = 'P0409'; end if;
  update public.alumni_profiles set membership_status = 'active', archived_at = null, archived_reason = null, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.restored', n.campus_id, n.id, 'alumni_profile', n.id, '{}'::jsonb);
  return private.alu_pj(n, 'list');
end $$;

-- ===========================================================================
-- 7. Alumni self-service: the person's own profile, privacy, requests and history
-- ===========================================================================
create function public.alu_me_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id);
begin
  return private.alu_pj(a, 'self') || jsonb_build_object(
    'attendance', coalesce((select jsonb_agg(jsonb_build_object('campus_id', t.campus_id, 'programme', t.programme, 'class_label', t.class_label, 'from_year', t.from_year, 'to_year', t.to_year) order by t.from_year nulls last) from public.alu_attendance t where t.tenant_id = p_tenant_id and t.profile_id = a.id), '[]'::jsonb),
    'consent_history', coalesce((select jsonb_agg(jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'source', c.source, 'at', c.occurred_at) order by c.occurred_at desc) from public.alu_consents c where c.tenant_id = p_tenant_id and c.profile_id = a.id), '[]'::jsonb),
    'mentoring', (select to_jsonb(x) - 'tenant_id' - 'id' - 'profile_id' from public.alu_mentoring x where x.tenant_id = p_tenant_id and x.profile_id = a.id),
    'donor', (select jsonb_build_object('recognition', d.recognition, 'display_name', d.display_name) from public.alu_donors d where d.tenant_id = p_tenant_id and d.profile_id = a.id),
    'pending_requests', (select count(*) from public.alu_requests r where r.tenant_id = p_tenant_id and r.profile_id = a.id and r.status = 'pending'));
end $$;

-- What a person may change about themself. Name, graduation year, campus and programme are identity details and go through a request (below).
create function public.alu_me_update_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); n public.alumni_profiles; k text;
begin
  for k in select jsonb_object_keys(p) loop
    if k not in ('email', 'phone', 'city', 'country', 'occupation', 'organisation', 'designation', 'institution', 'field_or_course', 'linkedin_url', 'instagram_url', 'scholar_url', 'website_url', 'photo_storage_key', 'willing_to_mentor') then
      raise exception 'the field % cannot be changed here', k using errcode = '22023'; end if;
  end loop;
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = a.id for update;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'the profile changed; reload it' using errcode = 'P0409'; end if;
  update public.alumni_profiles set
    email = case when p ? 'email' then lower(nullif(btrim(p->>'email'), '')) else email end, phone = case when p ? 'phone' then nullif(btrim(p->>'phone'), '') else phone end,
    city = case when p ? 'city' then nullif(btrim(p->>'city'), '') else city end, country = case when p ? 'country' then nullif(btrim(p->>'country'), '') else country end,
    occupation = case when p ? 'occupation' then nullif(p->>'occupation', '') else occupation end, organisation = case when p ? 'organisation' then nullif(btrim(p->>'organisation'), '') else organisation end,
    designation = case when p ? 'designation' then nullif(btrim(p->>'designation'), '') else designation end, institution = case when p ? 'institution' then nullif(btrim(p->>'institution'), '') else institution end,
    field_or_course = case when p ? 'field_or_course' then nullif(btrim(p->>'field_or_course'), '') else field_or_course end,
    linkedin_url = case when p ? 'linkedin_url' then nullif(p->>'linkedin_url', '') else linkedin_url end, instagram_url = case when p ? 'instagram_url' then nullif(p->>'instagram_url', '') else instagram_url end,
    scholar_url = case when p ? 'scholar_url' then nullif(p->>'scholar_url', '') else scholar_url end, website_url = case when p ? 'website_url' then nullif(p->>'website_url', '') else website_url end,
    photo_storage_key = case when p ? 'photo_storage_key' then nullif(p->>'photo_storage_key', '') else photo_storage_key end,
    willing_to_mentor = case when p ? 'willing_to_mentor' then (p->>'willing_to_mentor')::boolean else willing_to_mentor end,
    version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  perform private.alu_clean_contact(n);
  if n.email is null and n.phone is null then raise exception 'keep an email or a phone number so the school can reach you' using errcode = '22023'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.self_updated', n.campus_id, n.id, 'alumni_profile', n.id, jsonb_build_object('fields', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_object_keys(p) x)));
  return private.alu_pj(n, 'self');
end $$;

-- Privacy and consent. Every change of the directory or communications choice is written to the consent history. Nothing is shown to other alumni unless the person
-- agreed to the directory AND chose to show that part.
create function public.alu_me_privacy_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); n public.alumni_profiles; k text; v_dir boolean; v_com boolean;
begin
  for k in select jsonb_object_keys(p) loop
    if k not in ('directory_consent', 'show_graduation', 'show_employment', 'show_city', 'comms_consent') then raise exception 'unknown privacy setting %', k using errcode = '22023'; end if;
  end loop;
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = a.id for update;
  v_dir := case when p ? 'directory_consent' then (p->>'directory_consent')::boolean else a.directory_consent end;
  v_com := case when p ? 'comms_consent' then (p->>'comms_consent')::boolean else a.comms_consent end;
  if v_dir and a.status <> 'verified' then raise exception 'your profile must be verified before it can appear in the directory' using errcode = '42501'; end if;
  update public.alumni_profiles set directory_consent = v_dir, comms_consent = v_com,
    show_graduation = case when p ? 'show_graduation' then (p->>'show_graduation')::boolean else show_graduation end, show_employment = case when p ? 'show_employment' then (p->>'show_employment')::boolean else show_employment end,
    show_city = case when p ? 'show_city' then (p->>'show_city')::boolean else show_city end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into n;
  if v_dir <> a.directory_consent then insert into public.alu_consents (tenant_id, profile_id, purpose, granted, source, recorded_by) values (p_tenant_id, a.id, 'directory', v_dir, 'self', p_actor_id); end if;
  if v_com <> a.comms_consent then insert into public.alu_consents (tenant_id, profile_id, purpose, granted, source, recorded_by) values (p_tenant_id, a.id, 'communications', v_com, 'self', p_actor_id); end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'profile.privacy_set', n.campus_id, n.id, 'alumni_profile', n.id, jsonb_build_object('directory', v_dir, 'communications', v_com));
  return private.alu_pj(n, 'self') -> 'privacy';
end $$;

create function public.alu_request_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, p_kind <> 'verification'); r public.alu_requests; k text; v_allowed text[];
begin
  perform private.alu_idem(p_idempotency_key);
  select * into r from public.alu_requests where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then if r.profile_id <> a.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(r) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  if p_kind not in ('verification', 'profile_change', 'career_update', 'achievement', 'success_story') then raise exception 'unknown request kind' using errcode = '22023'; end if;
  v_allowed := case p_kind when 'verification' then array['note'] when 'profile_change' then array['full_name', 'passing_year', 'campus_id', 'programme', 'batch', 'last_class']
                   when 'career_update' then array['headline', 'occupation', 'organisation', 'designation', 'detail'] else array['title', 'detail'] end;
  for k in select jsonb_object_keys(p) loop if not (k = any (v_allowed)) then raise exception 'the field % is not part of this request', k using errcode = '22023'; end if; end loop;
  if p_kind <> 'verification' and p = '{}'::jsonb then raise exception 'the request is empty' using errcode = '22023'; end if;
  if p_kind in ('achievement', 'success_story') and (char_length(btrim(coalesce(p->>'title', ''))) < 3 or char_length(btrim(coalesce(p->>'detail', ''))) < 3) then raise exception 'a title and a description are required' using errcode = '22023'; end if;
  if p_kind = 'verification' then
    if a.status = 'verified' then raise exception 'the profile is already verified' using errcode = 'P0409'; end if;
    update public.alumni_profiles set status = 'pending', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id and status = 'rejected';
  end if;
  insert into public.alu_requests (tenant_id, profile_id, kind, payload, requested_by, idempotency_key) values (p_tenant_id, a.id, p_kind, p, p_actor_id, p_idempotency_key) returning * into r;
  perform private.alu_log(p_tenant_id, p_actor_id, 'request.submitted', a.campus_id, a.id, 'alu_request', r.id, jsonb_build_object('kind', p_kind));
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.alu_request_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); r public.alu_requests;
begin
  select * into r from public.alu_requests where tenant_id = p_tenant_id and id = p_request_id and profile_id = a.id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'the request is already %', r.status using errcode = 'P0409'; end if;
  update public.alu_requests set status = 'withdrawn' where tenant_id = p_tenant_id and id = r.id returning * into r;
  perform private.alu_log(p_tenant_id, p_actor_id, 'request.withdrawn', a.campus_id, a.id, 'alu_request', r.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
-- The review queue for staff, by the profile's campus.
create function public.alu_requests_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'payload', r.payload, 'published', r.published, 'created_at', r.created_at, 'decision_note', r.decision_note,
                      'profile', jsonb_build_object('id', a.id, 'full_name', a.full_name, 'passing_year', a.passing_year, 'campus_id', a.campus_id, 'status', a.status)) order by r.created_at)
    from public.alu_requests r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id
   where r.tenant_id = p_tenant_id and private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'verify_profile')
     and r.status = coalesce(nullif(p->>'status', ''), 'pending') and (nullif(p->>'kind', '') is null or r.kind = p->>'kind')), '[]'::jsonb);
end $$;
create function public.alu_request_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_approve boolean, p_note text default null, p_publish boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.alu_requests; a public.alumni_profiles; pl jsonb;
begin
  select * into r from public.alu_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = r.profile_id for update;
  if not private.alu_can(p_tenant_id, p_actor_id, a.campus_id, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'the request is already %', r.status using errcode = 'P0409'; end if;
  if r.requested_by = p_actor_id or a.user_id = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, a.campus_id, 'alu_request', r.id, 'self_decision'); end if;
  if r.kind = 'verification' then
    declare d jsonb := public.alu_profile_decide_v1(p_tenant_id, p_actor_id, a.id, p_approve, p_note);
    begin
      if d ? 'denied' then return d; end if;
      return (select to_jsonb(x) - 'tenant_id' from public.alu_requests x where x.tenant_id = p_tenant_id and x.id = r.id);
    end;
  end if;
  pl := r.payload;
  if p_approve then
    if r.kind = 'profile_change' then
      if pl ? 'campus_id' and not private.alu_can(p_tenant_id, p_actor_id, nullif(pl->>'campus_id', '')::uuid, 'verify_profile') then raise exception 'not allowed' using errcode = '42501'; end if;
      update public.alumni_profiles set full_name = coalesce(nullif(btrim(pl->>'full_name'), ''), full_name), passing_year = coalesce((pl->>'passing_year')::integer, passing_year), campus_id = coalesce((pl->>'campus_id')::uuid, campus_id),
             programme = coalesce(nullif(btrim(pl->>'programme'), ''), programme), batch = coalesce(nullif(btrim(pl->>'batch'), ''), batch), last_class = coalesce(nullif(btrim(pl->>'last_class'), ''), last_class), version = version + 1, updated_at = now()
       where tenant_id = p_tenant_id and id = a.id;
    elsif r.kind = 'career_update' then
      update public.alumni_profiles set occupation = coalesce(nullif(pl->>'occupation', ''), occupation), organisation = coalesce(nullif(btrim(pl->>'organisation'), ''), organisation),
             designation = coalesce(nullif(btrim(pl->>'designation'), ''), designation), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
    end if;
  end if;
  update public.alu_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300),
         published = p_approve and p_publish and kind in ('achievement', 'success_story', 'career_update') where tenant_id = p_tenant_id and id = r.id returning * into r;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'request.approved' else 'request.rejected' end, a.campus_id, a.id, 'alu_request', r.id, jsonb_build_object('kind', r.kind, 'published', r.published));
  if a.user_id is not null then perform private.notify(p_tenant_id, a.user_id, 'system', case when p_approve then 'Your submission was approved' else 'Your submission was not approved' end, left(p_note, 300), null); end if;
  return to_jsonb(r) - 'tenant_id';
end $$;
-- Published achievements and stories. Only people who agreed to the directory are named.
create function public.alu_stories_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_self public.alumni_profiles;
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'view') then v_self := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', coalesce(r.payload->>'title', r.payload->>'headline'), 'detail', r.payload->>'detail', 'by', a.full_name, 'passing_year', case when a.show_graduation then a.passing_year end, 'published_at', r.decided_at) order by r.decided_at desc)
    from public.alu_requests r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id
   where r.tenant_id = p_tenant_id and r.published and r.status = 'approved' and a.directory_consent and a.membership_status = 'active'
     and (nullif(p->>'kind', '') is null or r.kind = p->>'kind')), '[]'::jsonb);
end $$;
-- Everything the signed-in person has done, and only that.
create function public.alu_me_history_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id);
begin
  return jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'role', m.role, 'status', m.status) order by g.name) from public.alu_group_members m join public.alu_groups g on g.tenant_id = m.tenant_id and g.id = m.group_id where m.tenant_id = p_tenant_id and m.profile_id = a.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('event_id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'rsvp', r.status, 'guest_count', r.guest_count, 'attended', r.attended) order by e.starts_at desc) from public.alu_rsvps r join public.alu_events e on e.tenant_id = r.tenant_id and e.id = r.event_id where r.tenant_id = p_tenant_id and r.profile_id = a.id), '[]'::jsonb),
    'volunteering', coalesce((select jsonb_agg(jsonb_build_object('opportunity_id', o.id, 'title', o.title, 'status', s.status, 'hours', s.hours) order by o.starts_on desc) from public.alu_signups s join public.alu_opportunities o on o.tenant_id = s.tenant_id and o.id = s.opportunity_id where s.tenant_id = p_tenant_id and s.profile_id = a.id), '[]'::jsonb),
    'mentorships', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'role', case when x.mentor_profile_id = a.id then 'mentor' else 'mentee' end, 'status', x.status, 'topic', x.topic, 'outcome', x.outcome) order by x.created_at desc) from public.alu_mentorships x where x.tenant_id = p_tenant_id and (x.mentor_profile_id = a.id or x.mentee_profile_id = a.id)), '[]'::jsonb),
    'pledges', coalesce((select jsonb_agg(jsonb_build_object('id', pl.id, 'campaign_id', pl.campaign_id, 'campaign', c.title, 'amount_paise', pl.amount_paise, 'frequency', pl.frequency, 'installments', pl.installments, 'status', pl.status) order by pl.created_at desc)
        from public.alu_pledges pl join public.alu_donors d on d.tenant_id = pl.tenant_id and d.id = pl.donor_id join public.alu_campaigns c on c.tenant_id = pl.tenant_id and c.id = pl.campaign_id where pl.tenant_id = p_tenant_id and d.profile_id = a.id), '[]'::jsonb),
    'contributions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'campaign_id', x.campaign_id, 'campaign', c.title, 'amount_paise', x.amount_paise, 'method', x.method, 'reference', x.reference, 'received_on', x.received_on, 'state', x.state,
          'state_note', case x.state when 'reported' then 'Reported by you or the school; not yet confirmed by the school''s finance team' when 'verified' then 'Confirmed by the school''s finance team' when 'rejected' then 'Could not be confirmed' else 'Reversed by the school' end) order by x.created_at desc)
        from public.alu_contributions x join public.alu_donors d on d.tenant_id = x.tenant_id and d.id = x.donor_id join public.alu_campaigns c on c.tenant_id = x.tenant_id and c.id = x.campaign_id where x.tenant_id = p_tenant_id and d.profile_id = a.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'published', r.published, 'created_at', r.created_at, 'decision_note', r.decision_note) order by r.created_at desc) from public.alu_requests r where r.tenant_id = p_tenant_id and r.profile_id = a.id), '[]'::jsonb));
end $$;

-- The member directory: verified alumni who agreed to be listed, showing only the parts each person chose to show, never contact details. Alumni and staff may use it.
create function public.alu_directory_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 100); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_q text := nullif(btrim(p->>'q'), ''); rows jsonb; total integer; v_me public.alumni_profiles;
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'view') then v_me := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  with f as (select a.* from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.directory_consent and a.status = 'verified' and a.membership_status = 'active'
      and (v_q is null or a.full_name ilike '%' || replace(replace(left(v_q, 60), '%', ' '), '_', ' ') || '%')
      and (nullif(p->>'passing_year', '') is null or (a.show_graduation and a.passing_year = (p->>'passing_year')::integer))
      and (nullif(p->>'campus_id', '') is null or a.campus_id = (p->>'campus_id')::uuid)
      and (nullif(p->>'programme', '') is null or (a.show_graduation and a.programme = p->>'programme')))
  select (select count(*) from f), coalesce(jsonb_agg(private.alu_pj(x, 'peer') order by x.full_name), '[]'::jsonb) into total, rows from (select * from f order by full_name limit v_limit offset v_off) x;
  return jsonb_build_object('total', total, 'limit', v_limit, 'offset', v_off, 'items', rows);
end $$;

-- ===========================================================================
-- 8. Groups and communities
-- ===========================================================================
create function private.alu_group_role(p_tenant uuid, p_actor uuid, p_group uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.alu_group_members m join public.alumni_profiles a on a.tenant_id = m.tenant_id and a.id = m.profile_id
   where m.tenant_id = p_tenant and m.group_id = p_group and m.status = 'active' and a.user_id = p_actor and a.membership_status = 'active'
$$;
create function private.alu_grp(p_tenant uuid, p_id uuid) returns public.alu_groups language plpgsql stable security definer set search_path = '' as $$
declare g public.alu_groups;
begin select * into g from public.alu_groups where tenant_id = p_tenant and id = p_id; if not found then raise exception 'group not found' using errcode = 'P0404'; end if; return g; end $$;

create function public.alu_group_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g public.alu_groups; v_campus uuid;
begin
  if nullif(p->>'id', '') is null then
    v_campus := nullif(p->>'campus_id', '')::uuid; perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'groups');
    insert into public.alu_groups (tenant_id, code, name, kind, description, campus_id, batch_year, programme, region, join_policy, created_by)
    values (p_tenant_id, p->>'code', btrim(p->>'name'), p->>'kind', nullif(btrim(p->>'description'), ''), v_campus, (p->>'batch_year')::integer, nullif(btrim(p->>'programme'), ''), nullif(btrim(p->>'region'), ''), coalesce(p->>'join_policy', 'approval'), p_actor_id) returning * into g;
    perform private.alu_log(p_tenant_id, p_actor_id, 'group.created', g.campus_id, null, 'alu_group', g.id, jsonb_build_object('kind', g.kind));
  else
    select * into g from public.alu_groups where tenant_id = p_tenant_id and id = (p->>'id')::uuid for update;
    if not found then raise exception 'group not found' using errcode = 'P0404'; end if;
    perform private.alu_need(p_tenant_id, p_actor_id, g.campus_id, 'groups');
    update public.alu_groups set name = coalesce(btrim(p->>'name'), name), description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
           join_policy = coalesce(p->>'join_policy', join_policy), status = coalesce(p->>'status', status), updated_at = now() where tenant_id = p_tenant_id and id = g.id returning * into g;
    perform private.alu_log(p_tenant_id, p_actor_id, 'group.updated', g.campus_id, null, 'alu_group', g.id, '{}'::jsonb);
  end if;
  return to_jsonb(g) - 'tenant_id';
end $$;
create function public.alu_groups_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me public.alumni_profiles; v_staff boolean := private.alu_any(p_tenant_id, p_actor_id, 'view');
begin
  if not v_staff then v_me := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name, 'kind', g.kind, 'description', g.description, 'campus_id', g.campus_id, 'batch_year', g.batch_year, 'programme', g.programme, 'region', g.region,
        'join_policy', g.join_policy, 'status', g.status, 'member_count', (select count(*) from public.alu_group_members m where m.tenant_id = g.tenant_id and m.group_id = g.id and m.status = 'active'),
        'my_status', (select m.status from public.alu_group_members m where m.tenant_id = g.tenant_id and m.group_id = g.id and m.profile_id = v_me.id), 'my_role', (select m.role from public.alu_group_members m where m.tenant_id = g.tenant_id and m.group_id = g.id and m.profile_id = v_me.id)) order by g.name)
    from public.alu_groups g where g.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null and g.status = 'active' or g.status = p->>'status')
      and (case when v_staff then private.alu_can(p_tenant_id, p_actor_id, g.campus_id, 'view') else private.alu_attended(p_tenant_id, v_me.id, g.campus_id) end)
      and (nullif(p->>'kind', '') is null or g.kind = p->>'kind')), '[]'::jsonb);
end $$;
create function public.alu_group_join_v1(p_tenant_id uuid, p_actor_id uuid, p_group_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); g public.alu_groups; m public.alu_group_members;
begin
  select * into g from public.alu_groups where tenant_id = p_tenant_id and id = p_group_id;
  if not found or g.status <> 'active' or not private.alu_attended(p_tenant_id, a.id, g.campus_id) then raise exception 'group not found' using errcode = 'P0404'; end if;
  select * into m from public.alu_group_members where tenant_id = p_tenant_id and group_id = g.id and profile_id = a.id for update;
  if found then
    if m.status in ('active', 'requested') then return to_jsonb(m) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
    if m.status in ('declined', 'removed') then raise exception 'a group moderator has to add you again' using errcode = 'P0409'; end if;
    update public.alu_group_members set status = case when g.join_policy = 'open' then 'active' else 'requested' end, updated_at = now() where tenant_id = p_tenant_id and id = m.id returning * into m;
  else
    insert into public.alu_group_members (tenant_id, group_id, profile_id, status) values (p_tenant_id, g.id, a.id, case when g.join_policy = 'open' then 'active' else 'requested' end) returning * into m;
  end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'group.join', g.campus_id, a.id, 'alu_group', g.id, jsonb_build_object('status', m.status));
  return to_jsonb(m) - 'tenant_id';
end $$;
create function public.alu_group_leave_v1(p_tenant_id uuid, p_actor_id uuid, p_group_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); m public.alu_group_members;
begin
  update public.alu_group_members set status = 'left', role = 'member', updated_at = now() where tenant_id = p_tenant_id and group_id = p_group_id and profile_id = a.id and status in ('active', 'requested') returning * into m;
  if not found then raise exception 'you are not in this group' using errcode = 'P0404'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'group.leave', a.campus_id, a.id, 'alu_group', p_group_id, '{}'::jsonb);
  return to_jsonb(m) - 'tenant_id';
end $$;
-- Moderation needs the groups capability on the group's campus, or the person is a moderator or admin of that group.
create function private.alu_group_mod(p_tenant uuid, p_actor uuid, g public.alu_groups, p_admin_only boolean default false) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  if private.alu_can(p_tenant, p_actor, g.campus_id, 'groups') then return true; end if;
  r := private.alu_group_role(p_tenant, p_actor, g.id);
  return coalesce(r = 'admin' or (r = 'moderator' and not p_admin_only), false);
end $$;
create function public.alu_group_member_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_member_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare m public.alu_group_members; g public.alu_groups; a public.alumni_profiles;
begin
  select * into m from public.alu_group_members where tenant_id = p_tenant_id and id = p_member_id for update;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  g := private.alu_grp(p_tenant_id, m.group_id); a := private.alu_prof(p_tenant_id, m.profile_id);
  if not private.alu_group_mod(p_tenant_id, p_actor_id, g) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.user_id = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, g.campus_id, 'alu_group_member', m.id, 'self_decision'); end if;
  if m.status <> 'requested' then raise exception 'the request is already %', m.status using errcode = 'P0409'; end if;
  update public.alu_group_members set status = case when p_approve then 'active' else 'declined' end, decided_by = p_actor_id, decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = m.id returning * into m;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'group.member_approved' else 'group.member_declined' end, g.campus_id, a.id, 'alu_group', g.id, '{}'::jsonb);
  if a.user_id is not null then perform private.notify(p_tenant_id, a.user_id, 'system', case when p_approve then 'You joined ' else 'Your request was not approved: ' end || g.name, left(p_note, 300), null); end if;
  return to_jsonb(m) - 'tenant_id';
end $$;
-- Staff add a person straight in; a group admin or staff change a role; a moderator may remove ordinary members.
create function public.alu_group_member_set_v1(p_tenant_id uuid, p_actor_id uuid, p_group_id uuid, p_profile_id uuid, p_role text default null, p_remove boolean default false) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g public.alu_groups := private.alu_grp(p_tenant_id, p_group_id); a public.alumni_profiles := private.alu_prof(p_tenant_id, p_profile_id); m public.alu_group_members;
begin
  if not private.alu_group_mod(p_tenant_id, p_actor_id, g, p_role is not null) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.membership_status <> 'active' or a.status <> 'verified' or not private.alu_attended(p_tenant_id, a.id, g.campus_id) then raise exception 'that person cannot be in this group' using errcode = 'P0409'; end if;
  if p_role is not null and p_role not in ('member', 'moderator', 'admin') then raise exception 'unknown role' using errcode = '22023'; end if;
  select * into m from public.alu_group_members where tenant_id = p_tenant_id and group_id = g.id and profile_id = a.id for update;
  if not found then
    if p_remove then raise exception 'not a member' using errcode = 'P0404'; end if;
    insert into public.alu_group_members (tenant_id, group_id, profile_id, role, status, decided_by) values (p_tenant_id, g.id, a.id, coalesce(p_role, 'member'), 'active', p_actor_id) returning * into m;
  else
    if p_remove and m.role <> 'member' and not private.alu_can(p_tenant_id, p_actor_id, g.campus_id, 'groups') and private.alu_group_role(p_tenant_id, p_actor_id, g.id) <> 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
    update public.alu_group_members set status = case when p_remove then 'removed' else 'active' end, role = case when p_remove then 'member' else coalesce(p_role, role) end, decided_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = m.id returning * into m;
  end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'group.member_set', g.campus_id, a.id, 'alu_group', g.id, jsonb_build_object('role', m.role, 'status', m.status));
  return to_jsonb(m) - 'tenant_id';
end $$;
create function public.alu_group_members_v1(p_tenant_id uuid, p_actor_id uuid, p_group_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.alu_groups := private.alu_grp(p_tenant_id, p_group_id); v_role text := private.alu_group_role(p_tenant_id, p_actor_id, p_group_id);
begin
  if not private.alu_can(p_tenant_id, p_actor_id, g.campus_id, 'view') and v_role is null then raise exception 'group not found' using errcode = 'P0404'; end if;
  if not private.alu_group_mod(p_tenant_id, p_actor_id, g) then
    return jsonb_build_object('member_count', (select count(*) from public.alu_group_members m where m.tenant_id = p_tenant_id and m.group_id = g.id and m.status = 'active'), 'members', null);
  end if;
  return jsonb_build_object('member_count', (select count(*) from public.alu_group_members m where m.tenant_id = p_tenant_id and m.group_id = g.id and m.status = 'active'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('member_id', m.id, 'profile_id', a.id, 'full_name', a.full_name, 'role', m.role, 'status', m.status) order by a.full_name)
        from public.alu_group_members m join public.alumni_profiles a on a.tenant_id = m.tenant_id and a.id = m.profile_id where m.tenant_id = p_tenant_id and m.group_id = g.id and m.status in ('active', 'requested')), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 9. Mentoring: opt in, find, ask, answer, sessions. Contact details are shared only when both people say so.
-- ===========================================================================
create function private.alu_norm_topics(t jsonb) returns text[] language plpgsql immutable set search_path = '' as $$
declare out text[]; x text;
begin
  if t is null then return '{}'; end if;
  if jsonb_typeof(t) <> 'array' then raise exception 'topics must be a list' using errcode = '22023'; end if;
  for x in select lower(btrim(v)) from jsonb_array_elements_text(t) v loop
    if char_length(x) not between 2 and 40 then raise exception 'a topic has 2 to 40 characters' using errcode = '22023'; end if;
    if not (x = any (coalesce(out, '{}'))) then out := array_append(coalesce(out, '{}'), x); end if;
  end loop;
  return coalesce(out, '{}');
end $$;
create function public.alu_mentoring_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); m public.alu_mentoring; k text;
begin
  for k in select jsonb_object_keys(p) loop if k not in ('can_mentor', 'seeks_mentor', 'topics', 'consent_to_match', 'share_contact_on_match', 'status') then raise exception 'unknown setting %', k using errcode = '22023'; end if; end loop;
  insert into public.alu_mentoring (tenant_id, profile_id, can_mentor, seeks_mentor, topics, consent_to_match, share_contact_on_match, status)
  values (p_tenant_id, a.id, coalesce((p->>'can_mentor')::boolean, false), coalesce((p->>'seeks_mentor')::boolean, false), private.alu_norm_topics(p->'topics'), coalesce((p->>'consent_to_match')::boolean, false), coalesce((p->>'share_contact_on_match')::boolean, false), coalesce(p->>'status', 'active'))
  on conflict (tenant_id, profile_id) do update set can_mentor = case when p ? 'can_mentor' then (p->>'can_mentor')::boolean else alu_mentoring.can_mentor end, seeks_mentor = case when p ? 'seeks_mentor' then (p->>'seeks_mentor')::boolean else alu_mentoring.seeks_mentor end,
      topics = case when p ? 'topics' then private.alu_norm_topics(p->'topics') else alu_mentoring.topics end, consent_to_match = case when p ? 'consent_to_match' then (p->>'consent_to_match')::boolean else alu_mentoring.consent_to_match end,
      share_contact_on_match = case when p ? 'share_contact_on_match' then (p->>'share_contact_on_match')::boolean else alu_mentoring.share_contact_on_match end, status = coalesce(p->>'status', alu_mentoring.status), updated_at = now()
  returning * into m;
  perform private.alu_log(p_tenant_id, p_actor_id, 'mentoring.set', a.campus_id, a.id, 'alu_mentoring', m.id, jsonb_build_object('consent', m.consent_to_match));
  return to_jsonb(m) - 'tenant_id' - 'id' - 'profile_id';
end $$;
-- People who agreed to be matched and offer what the caller seeks (or the reverse). No contact details, no one who did not say yes.
create function public.alu_mentoring_candidates_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); me public.alu_mentoring; v_topic text := lower(nullif(btrim(p->>'topic'), '')); v_want_mentor boolean := coalesce(p->>'role', 'mentor') = 'mentor';
begin
  select * into me from public.alu_mentoring where tenant_id = p_tenant_id and profile_id = a.id;
  if not found or not me.consent_to_match or me.status <> 'active' then raise exception 'turn on matching in your mentoring settings first' using errcode = 'P0409'; end if;
  if (v_want_mentor and not me.seeks_mentor) or (not v_want_mentor and not me.can_mentor) then raise exception 'your settings do not say you %', case when v_want_mentor then 'are looking for a mentor' else 'can mentor' end using errcode = 'P0409'; end if;
  return coalesce((select jsonb_agg(private.alu_pj(x.a, 'peer') || jsonb_build_object('topics', to_jsonb(x.topics)) order by (x.a).full_name)
    from (select c as a, mm.topics from public.alu_mentoring mm join public.alumni_profiles c on c.tenant_id = mm.tenant_id and c.id = mm.profile_id
           where mm.tenant_id = p_tenant_id and mm.consent_to_match and mm.status = 'active' and c.id <> a.id and c.status = 'verified' and c.membership_status = 'active'
             and ((v_want_mentor and mm.can_mentor) or (not v_want_mentor and mm.seeks_mentor))
             and (v_topic is null or v_topic = any (mm.topics)) and (v_topic is not null or mm.topics && me.topics)
             and not exists (select 1 from public.alu_mentorships z where z.tenant_id = p_tenant_id and z.status in ('requested', 'active') and ((z.mentor_profile_id = a.id and z.mentee_profile_id = c.id) or (z.mentor_profile_id = c.id and z.mentee_profile_id = a.id)))
           order by c.full_name limit 50) x), '[]'::jsonb);
end $$;
create function private.alu_mship(p_tenant uuid, p_me uuid, p_id uuid) returns public.alu_mentorships language plpgsql stable security definer set search_path = '' as $$
declare m public.alu_mentorships;
begin
  select * into m from public.alu_mentorships where tenant_id = p_tenant and id = p_id and (mentor_profile_id = p_me or mentee_profile_id = p_me);
  if not found then raise exception 'mentorship not found' using errcode = 'P0404'; end if;
  return m;
end $$;
create function public.alu_mentorship_request_v1(p_tenant_id uuid, p_actor_id uuid, p_target_profile_id uuid, p_topic text, p_note text, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); t public.alumni_profiles; me public.alu_mentoring; tm public.alu_mentoring; x public.alu_mentorships; v_topic text := lower(nullif(btrim(p_topic), '')); v_mentor uuid; v_mentee uuid;
begin
  perform private.alu_idem(p_idempotency_key);
  select * into x from public.alu_mentorships where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if x.requested_by_profile_id <> a.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(x) - 'tenant_id' || jsonb_build_object('replayed', true);
  end if;
  select * into me from public.alu_mentoring where tenant_id = p_tenant_id and profile_id = a.id;
  if not found or not me.consent_to_match or me.status <> 'active' then raise exception 'turn on matching in your mentoring settings first' using errcode = 'P0409'; end if;
  -- A person who has not agreed to matching, or does not exist, looks the same: not found.
  select * into tm from public.alu_mentoring where tenant_id = p_tenant_id and profile_id = p_target_profile_id and consent_to_match and status = 'active';
  select * into t from public.alumni_profiles where tenant_id = p_tenant_id and id = p_target_profile_id and status = 'verified' and membership_status = 'active';
  if tm.id is null or t.id is null or t.id = a.id then raise exception 'person not found' using errcode = 'P0404'; end if;
  if me.seeks_mentor and tm.can_mentor then v_mentee := a.id; v_mentor := t.id;
  elsif me.can_mentor and tm.seeks_mentor then v_mentor := a.id; v_mentee := t.id;
  else raise exception 'no_matching_interest' using errcode = 'P0409'; end if;
  if (v_topic is not null and not (v_topic = any (tm.topics) and (v_topic = any (me.topics)))) or (v_topic is null and not (me.topics && tm.topics)) then raise exception 'no_shared_interest' using errcode = 'P0409'; end if;
  insert into public.alu_mentorships (tenant_id, mentor_profile_id, mentee_profile_id, topic, requested_by_profile_id, request_note, mentor_shares_contact, mentee_shares_contact, idempotency_key)
  values (p_tenant_id, v_mentor, v_mentee, v_topic, a.id, left(btrim(p_note), 300), case when v_mentor = a.id then me.share_contact_on_match else false end, case when v_mentee = a.id then me.share_contact_on_match else false end, p_idempotency_key) returning * into x;
  if t.user_id is not null then perform private.notify(p_tenant_id, t.user_id, 'system', 'A mentoring request', 'An alumnus would like to connect with you about mentoring. Open the alumni area to answer.', null); end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'mentorship.requested', a.campus_id, a.id, 'alu_mentorship', x.id, '{}'::jsonb);
  return to_jsonb(x) - 'tenant_id';
end $$;
create function public.alu_mentorship_respond_v1(p_tenant_id uuid, p_actor_id uuid, p_mentorship_id uuid, p_accept boolean, p_share_contact boolean default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); o public.alumni_profiles; m public.alu_mentorships; v_share boolean;
begin
  m := private.alu_mship(p_tenant_id, me.id, p_mentorship_id);
  select * into m from public.alu_mentorships where tenant_id = p_tenant_id and id = p_mentorship_id for update;
  select * into o from public.alumni_profiles where tenant_id = p_tenant_id and id = case when m.mentor_profile_id = me.id then m.mentee_profile_id else m.mentor_profile_id end;
  if m.requested_by_profile_id = me.id then raise exception 'the other person has to answer' using errcode = '42501'; end if;
  if m.status <> 'requested' then raise exception 'the request is already %', m.status using errcode = 'P0409'; end if;
  v_share := coalesce(p_share_contact, (select x.share_contact_on_match from public.alu_mentoring x where x.tenant_id = p_tenant_id and x.profile_id = me.id), false);
  update public.alu_mentorships set status = case when p_accept then 'active' else 'declined' end, started_on = case when p_accept then private.alu_today() end,
      mentor_shares_contact = case when p_accept and m.mentor_profile_id = me.id then v_share else mentor_shares_contact end, mentee_shares_contact = case when p_accept and m.mentee_profile_id = me.id then v_share else mentee_shares_contact end, updated_at = now()
   where tenant_id = p_tenant_id and id = m.id returning * into m;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_accept then 'mentorship.accepted' else 'mentorship.declined' end, me.campus_id, me.id, 'alu_mentorship', m.id, '{}'::jsonb);
  if o.user_id is not null then perform private.notify(p_tenant_id, o.user_id, 'system', case when p_accept then 'Your mentoring request was accepted' else 'Your mentoring request was declined' end, null, null); end if;
  return to_jsonb(m) - 'tenant_id';
end $$;
create function public.alu_mentorship_end_v1(p_tenant_id uuid, p_actor_id uuid, p_mentorship_id uuid, p_outcome text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); m public.alu_mentorships;
begin
  m := private.alu_mship(p_tenant_id, me.id, p_mentorship_id);
  select * into m from public.alu_mentorships where tenant_id = p_tenant_id and id = p_mentorship_id for update;
  if m.status not in ('requested', 'active') then raise exception 'the mentorship is already %', m.status using errcode = 'P0409'; end if;
  if p_outcome is not null and p_outcome not in ('achieved', 'partly', 'not_achieved', 'withdrawn') then raise exception 'unknown outcome' using errcode = '22023'; end if;
  update public.alu_mentorships set status = case when m.status = 'requested' then 'ended' when p_outcome in ('achieved', 'partly') then 'completed' else 'ended' end, outcome = case when m.status = 'requested' then 'withdrawn' else coalesce(p_outcome, 'withdrawn') end,
      ended_on = private.alu_today(), updated_at = now() where tenant_id = p_tenant_id and id = m.id returning * into m;
  perform private.alu_log(p_tenant_id, p_actor_id, 'mentorship.ended', me.campus_id, me.id, 'alu_mentorship', m.id, jsonb_build_object('outcome', m.outcome));
  return to_jsonb(m) - 'tenant_id';
end $$;
-- A participant sees the other person (as the directory would, plus contact only if BOTH agreed) and their own notes; staff see no notes and no contact.
create function public.alu_mentorship_get_v1(p_tenant_id uuid, p_actor_id uuid, p_mentorship_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); o public.alumni_profiles; m public.alu_mentorships; v_share boolean;
begin
  m := private.alu_mship(p_tenant_id, me.id, p_mentorship_id);
  select * into o from public.alumni_profiles where tenant_id = p_tenant_id and id = case when m.mentor_profile_id = me.id then m.mentee_profile_id else m.mentor_profile_id end;
  v_share := m.status = 'active' and m.mentor_shares_contact and m.mentee_shares_contact;
  return jsonb_build_object('id', m.id, 'role', case when m.mentor_profile_id = me.id then 'mentor' else 'mentee' end, 'status', m.status, 'topic', m.topic, 'started_on', m.started_on, 'ended_on', m.ended_on, 'outcome', m.outcome,
    'other', private.alu_pj(o, 'peer') || case when v_share then jsonb_build_object('email', o.email, 'phone', o.phone) else '{}'::jsonb end, 'contact_shared', v_share,
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'held_on', s.held_on, 'minutes', s.minutes, 'usefulness', s.usefulness, 'notes', s.notes, 'mine', s.logged_by_profile_id = me.id) order by s.held_on desc) from public.alu_mentor_sessions s where s.tenant_id = p_tenant_id and s.mentorship_id = m.id), '[]'::jsonb));
end $$;
create function public.alu_mentor_session_log_v1(p_tenant_id uuid, p_actor_id uuid, p_mentorship_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); m public.alu_mentorships; s public.alu_mentor_sessions; v_on date := (p->>'held_on')::date;
begin
  m := private.alu_mship(p_tenant_id, me.id, p_mentorship_id);
  if m.status <> 'active' then raise exception 'the mentorship is not active' using errcode = 'P0409'; end if;
  if v_on > private.alu_today() or v_on < m.started_on then raise exception 'the session date is outside the mentorship' using errcode = '22023'; end if;
  insert into public.alu_mentor_sessions (tenant_id, mentorship_id, held_on, minutes, notes, usefulness, logged_by_profile_id) values (p_tenant_id, m.id, v_on, (p->>'minutes')::integer, nullif(btrim(p->>'notes'), ''), nullif(p->>'usefulness', ''), me.id) returning * into s;
  perform private.alu_log(p_tenant_id, p_actor_id, 'mentorship.session', me.campus_id, me.id, 'alu_mentorship', m.id, '{}'::jsonb);
  return jsonb_build_object('id', s.id, 'held_on', s.held_on, 'minutes', s.minutes, 'usefulness', s.usefulness);
end $$;
-- Mine, or (staff) the programme overview: who is paired and how it went, never notes or contact details.
create function public.alu_mentorships_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.alumni_profiles;
begin
  if private.alu_any(p_tenant_id, p_actor_id, 'mentoring') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'status', x.status, 'topic', x.topic, 'outcome', x.outcome, 'started_on', x.started_on, 'ended_on', x.ended_on, 'mentor', mt.full_name, 'mentee', me.full_name,
        'sessions', (select count(*) from public.alu_mentor_sessions s where s.tenant_id = x.tenant_id and s.mentorship_id = x.id), 'minutes', (select coalesce(sum(s.minutes), 0) from public.alu_mentor_sessions s where s.tenant_id = x.tenant_id and s.mentorship_id = x.id)) order by x.created_at desc)
      from public.alu_mentorships x join public.alumni_profiles mt on mt.tenant_id = x.tenant_id and mt.id = x.mentor_profile_id join public.alumni_profiles me on me.tenant_id = x.tenant_id and me.id = x.mentee_profile_id
     where x.tenant_id = p_tenant_id and (private.alu_can(p_tenant_id, p_actor_id, mt.campus_id, 'mentoring') or private.alu_can(p_tenant_id, p_actor_id, me.campus_id, 'mentoring')) and (nullif(p->>'status', '') is null or x.status = p->>'status')), '[]'::jsonb);
  end if;
  a := private.alu_me(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'role', case when x.mentor_profile_id = a.id then 'mentor' else 'mentee' end, 'status', x.status, 'topic', x.topic, 'outcome', x.outcome, 'started_on', x.started_on, 'you_asked', x.requested_by_profile_id = a.id,
      'other', (select o.full_name from public.alumni_profiles o where o.tenant_id = x.tenant_id and o.id = case when x.mentor_profile_id = a.id then x.mentee_profile_id else x.mentor_profile_id end)) order by x.created_at desc)
    from public.alu_mentorships x where x.tenant_id = p_tenant_id and (x.mentor_profile_id = a.id or x.mentee_profile_id = a.id)), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 10. Volunteering
-- ===========================================================================
create function public.alu_opportunity_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.alu_opportunities; v_campus uuid;
begin
  if nullif(p->>'id', '') is null then
    v_campus := nullif(p->>'campus_id', '')::uuid; perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'volunteer');
    insert into public.alu_opportunities (tenant_id, kind, title, description, campus_id, starts_on, ends_on, capacity, created_by)
    values (p_tenant_id, p->>'kind', btrim(p->>'title'), nullif(btrim(p->>'description'), ''), v_campus, (p->>'starts_on')::date, (p->>'ends_on')::date, (p->>'capacity')::integer, p_actor_id) returning * into o;
    perform private.alu_log(p_tenant_id, p_actor_id, 'opportunity.created', o.campus_id, null, 'alu_opportunity', o.id, '{}'::jsonb);
  else
    select * into o from public.alu_opportunities where tenant_id = p_tenant_id and id = (p->>'id')::uuid for update;
    if not found then raise exception 'opportunity not found' using errcode = 'P0404'; end if;
    perform private.alu_need(p_tenant_id, p_actor_id, o.campus_id, 'volunteer');
    update public.alu_opportunities set title = coalesce(btrim(p->>'title'), title), description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end, ends_on = coalesce((p->>'ends_on')::date, ends_on),
           capacity = case when p ? 'capacity' then (p->>'capacity')::integer else capacity end, status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = o.id returning * into o;
    perform private.alu_log(p_tenant_id, p_actor_id, 'opportunity.updated', o.campus_id, null, 'alu_opportunity', o.id, '{}'::jsonb);
  end if;
  return to_jsonb(o) - 'tenant_id';
end $$;
create function public.alu_opportunities_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := private.alu_any(p_tenant_id, p_actor_id, 'view'); v_me public.alumni_profiles;
begin
  if not v_staff then v_me := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'description', o.description, 'campus_id', o.campus_id, 'starts_on', o.starts_on, 'ends_on', o.ends_on, 'capacity', o.capacity, 'status', o.status,
        'taken', (select count(*) from public.alu_signups s where s.tenant_id = o.tenant_id and s.opportunity_id = o.id and s.status in ('registered', 'approved', 'completed')),
        'my_status', (select s.status from public.alu_signups s where s.tenant_id = o.tenant_id and s.opportunity_id = o.id and s.profile_id = v_me.id)) order by o.starts_on)
    from public.alu_opportunities o where o.tenant_id = p_tenant_id and (case when v_staff then private.alu_can(p_tenant_id, p_actor_id, o.campus_id, 'view') else o.status = 'open' and private.alu_attended(p_tenant_id, v_me.id, o.campus_id) end)
      and (nullif(p->>'status', '') is null or o.status = p->>'status')), '[]'::jsonb);
end $$;
create function public.alu_signup_v1(p_tenant_id uuid, p_actor_id uuid, p_opportunity_id uuid, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); o public.alu_opportunities; s public.alu_signups;
begin
  select * into o from public.alu_opportunities where tenant_id = p_tenant_id and id = p_opportunity_id for update;
  if not found or o.status <> 'open' or not private.alu_attended(p_tenant_id, a.id, o.campus_id) then raise exception 'opportunity not found' using errcode = 'P0404'; end if;
  if coalesce(o.ends_on, o.starts_on) < private.alu_today() then raise exception 'the opportunity is over' using errcode = 'P0409'; end if;
  select * into s from public.alu_signups where tenant_id = p_tenant_id and opportunity_id = o.id and profile_id = a.id for update;
  if found then
    if s.status in ('registered', 'approved', 'completed') then return to_jsonb(s) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
    if s.status = 'declined' then raise exception 'your sign-up was declined' using errcode = 'P0409'; end if;
  end if;
  if o.capacity is not null and (select count(*) from public.alu_signups x where x.tenant_id = p_tenant_id and x.opportunity_id = o.id and x.status in ('registered', 'approved', 'completed') and x.profile_id <> a.id) >= o.capacity then raise exception 'the opportunity is full' using errcode = 'P0409'; end if;
  if s.id is null then insert into public.alu_signups (tenant_id, opportunity_id, profile_id, note) values (p_tenant_id, o.id, a.id, left(btrim(p_note), 300)) returning * into s;
  else update public.alu_signups set status = 'registered', note = left(btrim(p_note), 300), updated_at = now() where tenant_id = p_tenant_id and id = s.id returning * into s; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'signup.registered', o.campus_id, a.id, 'alu_opportunity', o.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.alu_signup_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_opportunity_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); s public.alu_signups;
begin
  update public.alu_signups set status = 'withdrawn', updated_at = now() where tenant_id = p_tenant_id and opportunity_id = p_opportunity_id and profile_id = a.id and status in ('registered', 'approved') returning * into s;
  if not found then raise exception 'sign-up not found' using errcode = 'P0404'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'signup.withdrawn', a.campus_id, a.id, 'alu_opportunity', p_opportunity_id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.alu_signup_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_signup_id uuid, p_status text, p_hours numeric default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.alu_signups; o public.alu_opportunities; a public.alumni_profiles;
begin
  select * into s from public.alu_signups where tenant_id = p_tenant_id and id = p_signup_id for update;
  if not found then raise exception 'sign-up not found' using errcode = 'P0404'; end if;
  select * into o from public.alu_opportunities where tenant_id = p_tenant_id and id = s.opportunity_id; select * into a from public.alumni_profiles where tenant_id = p_tenant_id and id = s.profile_id;
  perform private.alu_need(p_tenant_id, p_actor_id, o.campus_id, 'volunteer');
  if a.user_id = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, o.campus_id, 'alu_signup', s.id, 'self_decision'); end if;
  if p_status not in ('approved', 'declined', 'completed') then raise exception 'unknown status' using errcode = '22023'; end if;
  if not ((s.status = 'registered' and p_status in ('approved', 'declined')) or (s.status in ('registered', 'approved') and p_status = 'completed')) then raise exception 'cannot move from % to %', s.status, p_status using errcode = 'P0409'; end if;
  if p_status = 'completed' and (p_hours is null or p_hours <= 0) then raise exception 'the hours given are required' using errcode = '22023'; end if;
  update public.alu_signups set status = p_status, hours = case when p_status = 'completed' then p_hours else hours end, decided_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.alu_log(p_tenant_id, p_actor_id, 'signup.' || p_status, o.campus_id, a.id, 'alu_opportunity', o.id, '{}'::jsonb);
  if a.user_id is not null then perform private.notify(p_tenant_id, a.user_id, 'system', 'Your volunteering sign-up: ' || p_status, o.title, null); end if;
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.alu_signups_v1(p_tenant_id uuid, p_actor_id uuid, p_opportunity_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.alu_opportunities;
begin
  select * into o from public.alu_opportunities where tenant_id = p_tenant_id and id = p_opportunity_id;
  if not found then raise exception 'opportunity not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, o.campus_id, 'volunteer');
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'profile_id', a.id, 'full_name', a.full_name, 'status', s.status, 'hours', s.hours, 'note', s.note) order by a.full_name)
    from public.alu_signups s join public.alumni_profiles a on a.tenant_id = s.tenant_id and a.id = s.profile_id where s.tenant_id = p_tenant_id and s.opportunity_id = o.id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 11. Reunions and alumni events. M24 owns the school's own event lifecycle and registers current students; alumni RSVPs live here, with a soft link to the M24 event.
-- ===========================================================================
create function private.alu_seats(p_tenant uuid, p_event uuid) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(1 + r.guest_count), 0)::integer from public.alu_rsvps r where r.tenant_id = p_tenant and r.event_id = p_event and r.status = 'going'
$$;
create function private.alu_promote(p_tenant uuid, p_event uuid) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare e public.alu_events; w record; n integer := 0;
begin
  select * into e from public.alu_events where tenant_id = p_tenant and id = p_event;
  if e.capacity is null or e.status <> 'open' then return 0; end if;
  for w in select r.*, a.user_id from public.alu_rsvps r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id where r.tenant_id = p_tenant and r.event_id = p_event and r.status = 'waitlist' order by r.created_at loop
    if private.alu_seats(p_tenant, p_event) + 1 + w.guest_count <= e.capacity then
      update public.alu_rsvps set status = 'going', updated_at = now() where tenant_id = p_tenant and id = w.id; n := n + 1;
      if w.user_id is not null then perform private.notify(p_tenant, w.user_id, 'system', 'A place opened up', 'You are now going to ' || e.title || '.', null); end if;
    end if;
  end loop;
  return n;
end $$;
create function public.alu_event_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.alu_events; v_campus uuid;
begin
  if nullif(p->>'id', '') is null then
    v_campus := nullif(p->>'campus_id', '')::uuid; perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'events');
    insert into public.alu_events (tenant_id, kind, title, description, campus_id, batch_year, starts_at, ends_at, venue, capacity, max_guests, status, proposed_by, decided_by, decided_at, m24_event_id)
    values (p_tenant_id, coalesce(p->>'kind', 'reunion'), btrim(p->>'title'), nullif(btrim(p->>'description'), ''), v_campus, (p->>'batch_year')::integer, (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz, nullif(btrim(p->>'venue'), ''),
            (p->>'capacity')::integer, coalesce((p->>'max_guests')::integer, 0), 'open', p_actor_id, p_actor_id, now(), (p->>'m24_event_id')::uuid) returning * into e;
    perform private.alu_log(p_tenant_id, p_actor_id, 'event.created', e.campus_id, null, 'alu_event', e.id, '{}'::jsonb);
  else
    select * into e from public.alu_events where tenant_id = p_tenant_id and id = (p->>'id')::uuid for update;
    if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
    perform private.alu_need(p_tenant_id, p_actor_id, e.campus_id, 'events');
    if e.status in ('cancelled', 'completed', 'declined') then raise exception 'the event is %', e.status using errcode = 'P0409'; end if;
    update public.alu_events set title = coalesce(btrim(p->>'title'), title), description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end, starts_at = coalesce((p->>'starts_at')::timestamptz, starts_at),
           ends_at = case when p ? 'ends_at' then (p->>'ends_at')::timestamptz else ends_at end, venue = case when p ? 'venue' then nullif(btrim(p->>'venue'), '') else venue end, capacity = case when p ? 'capacity' then (p->>'capacity')::integer else capacity end,
           max_guests = coalesce((p->>'max_guests')::integer, max_guests), m24_event_id = case when p ? 'm24_event_id' then (p->>'m24_event_id')::uuid else m24_event_id end, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
    perform private.alu_promote(p_tenant_id, e.id);
    perform private.alu_log(p_tenant_id, p_actor_id, 'event.updated', e.campus_id, null, 'alu_event', e.id, '{}'::jsonb);
  end if;
  return to_jsonb(e) - 'tenant_id';
end $$;
-- A verified alumnus proposes a reunion for a campus they attended. It is not visible to other alumni until someone with the events duty approves it.
create function public.alu_event_propose_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); e public.alu_events; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if not private.alu_attended(p_tenant_id, a.id, v_campus) then raise exception 'you can propose a gathering only for a campus you attended' using errcode = '42501'; end if;
  if (select count(*) from public.alu_events x where x.tenant_id = p_tenant_id and x.proposed_by = p_actor_id and x.status = 'proposed') >= 3 then raise exception 'you already have three proposals waiting' using errcode = 'P0409'; end if;
  if (p->>'starts_at')::timestamptz <= now() then raise exception 'the date must be in the future' using errcode = '22023'; end if;
  insert into public.alu_events (tenant_id, kind, title, description, campus_id, batch_year, starts_at, ends_at, venue, capacity, max_guests, status, proposed_by)
  values (p_tenant_id, coalesce(p->>'kind', 'reunion'), btrim(p->>'title'), nullif(btrim(p->>'description'), ''), v_campus, coalesce((p->>'batch_year')::integer, a.passing_year), (p->>'starts_at')::timestamptz, (p->>'ends_at')::timestamptz, nullif(btrim(p->>'venue'), ''), (p->>'capacity')::integer, coalesce((p->>'max_guests')::integer, 0), 'proposed', p_actor_id) returning * into e;
  perform private.alu_log(p_tenant_id, p_actor_id, 'event.proposed', e.campus_id, a.id, 'alu_event', e.id, '{}'::jsonb);
  return to_jsonb(e) - 'tenant_id';
end $$;
create function public.alu_event_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.alu_events;
begin
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, e.campus_id, 'events');
  if e.proposed_by = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, e.campus_id, 'alu_event', e.id, 'self_decision'); end if;
  if e.status <> 'proposed' then raise exception 'the proposal is already %', e.status using errcode = 'P0409'; end if;
  update public.alu_events set status = case when p_approve then 'open' else 'declined' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'event.approved' else 'event.declined' end, e.campus_id, null, 'alu_event', e.id, '{}'::jsonb);
  perform private.notify(p_tenant_id, e.proposed_by, 'system', case when p_approve then 'Your gathering was approved: ' else 'Your gathering was not approved: ' end || e.title, left(p_note, 300), null);
  return to_jsonb(e) - 'tenant_id';
end $$;
create function public.alu_event_status_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_status text, p_reason text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.alu_events; r record; n integer := 0;
begin
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, e.campus_id, 'events');
  if p_status not in ('open', 'closed', 'cancelled', 'completed') then raise exception 'unknown status' using errcode = '22023'; end if;
  if e.status in ('proposed', 'declined', 'cancelled', 'completed') or (e.status = 'closed' and p_status = 'closed') then raise exception 'the event is %', e.status using errcode = 'P0409'; end if;
  if p_status = 'cancelled' and (p_reason is null or char_length(btrim(p_reason)) < 3) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.alu_events set status = p_status, decision_note = case when p_status = 'cancelled' then left(btrim(p_reason), 300) else decision_note end, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  if p_status = 'cancelled' then
    for r in select a.user_id from public.alu_rsvps x join public.alumni_profiles a on a.tenant_id = x.tenant_id and a.id = x.profile_id where x.tenant_id = p_tenant_id and x.event_id = e.id and x.status in ('going', 'maybe', 'waitlist') and a.user_id is not null loop
      perform private.notify(p_tenant_id, r.user_id, 'system', 'Cancelled: ' || e.title, left(btrim(p_reason), 300), null); n := n + 1; end loop;
  elsif p_status = 'open' then perform private.alu_promote(p_tenant_id, e.id); end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'event.' || p_status, e.campus_id, null, 'alu_event', e.id, jsonb_build_object('notified', n));
  return to_jsonb(e) - 'tenant_id' || jsonb_build_object('notified', n);
end $$;
create function public.alu_events_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := private.alu_any(p_tenant_id, p_actor_id, 'view'); v_me public.alumni_profiles;
begin
  if not v_staff then v_me := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title, 'description', e.description, 'campus_id', e.campus_id, 'batch_year', e.batch_year, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue,
        'capacity', e.capacity, 'max_guests', e.max_guests, 'status', e.status, 'm24_event_id', e.m24_event_id, 'seats_taken', private.alu_seats(e.tenant_id, e.id), 'mine', e.proposed_by = p_actor_id,
        'my_rsvp', (select jsonb_build_object('status', r.status, 'guest_count', r.guest_count) from public.alu_rsvps r where r.tenant_id = e.tenant_id and r.event_id = e.id and r.profile_id = v_me.id)) order by e.starts_at)
    from public.alu_events e where e.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or e.status = p->>'status')
      and (case when v_staff then private.alu_can(p_tenant_id, p_actor_id, e.campus_id, 'view')
                else (e.status in ('open', 'closed', 'completed') and private.alu_attended(p_tenant_id, v_me.id, e.campus_id)) or e.proposed_by = p_actor_id end)), '[]'::jsonb);
end $$;
create function public.alu_rsvp_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); e public.alu_events; r public.alu_rsvps; v_status text := p->>'status'; v_guests jsonb := coalesce(p->'guests', '[]'::jsonb); v_gc integer := coalesce((p->>'guest_count')::integer, jsonb_array_length(coalesce(p->'guests', '[]'::jsonb))); g jsonb; v_final text; v_mine integer;
begin
  perform private.alu_idem(p_idempotency_key);
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or not private.alu_attended(p_tenant_id, a.id, e.campus_id) or (e.status = 'proposed' and e.proposed_by <> p_actor_id) or e.status = 'declined' then raise exception 'event not found' using errcode = 'P0404'; end if;
  select * into r from public.alu_rsvps where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then if r.profile_id <> a.id or r.event_id <> e.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(r) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  if v_status not in ('going', 'maybe', 'declined') then raise exception 'status must be going, maybe or declined' using errcode = '22023'; end if;
  if e.status <> 'open' then raise exception 'the event is not open for replies' using errcode = 'P0409'; end if;
  if e.starts_at <= now() then raise exception 'the event has started' using errcode = 'P0409'; end if;
  if jsonb_typeof(v_guests) <> 'array' or v_gc < 0 or v_gc > e.max_guests or jsonb_array_length(v_guests) > v_gc then raise exception 'guests: at most % allowed', e.max_guests using errcode = '22023'; end if;
  for g in select * from jsonb_array_elements(v_guests) loop
    if jsonb_typeof(g) <> 'object' or exists (select 1 from jsonb_object_keys(g) k where k <> 'name') or char_length(btrim(coalesce(g->>'name', ''))) not between 2 and 80 then raise exception 'each guest has a name of 2 to 80 characters and nothing else' using errcode = '22023'; end if;
  end loop;
  if v_status <> 'going' then v_gc := 0; v_guests := '[]'::jsonb; end if;
  select * into r from public.alu_rsvps where tenant_id = p_tenant_id and event_id = e.id and profile_id = a.id for update;
  v_final := v_status;
  v_mine := 0;
  if r.status = 'going' then v_mine := 1 + r.guest_count; end if;
  if v_status = 'going' and e.capacity is not null and (private.alu_seats(p_tenant_id, e.id) - v_mine + 1 + v_gc) > e.capacity then v_final := 'waitlist'; end if;
  if r.id is null then insert into public.alu_rsvps (tenant_id, event_id, profile_id, status, guest_count, guests, idempotency_key) values (p_tenant_id, e.id, a.id, v_final, v_gc, v_guests, p_idempotency_key) returning * into r;
  else update public.alu_rsvps set status = v_final, guest_count = v_gc, guests = v_guests, idempotency_key = p_idempotency_key, updated_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r; end if;
  if v_final <> 'going' then perform private.alu_promote(p_tenant_id, e.id); end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'rsvp.' || v_final, e.campus_id, a.id, 'alu_event', e.id, jsonb_build_object('guests', v_gc));
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.alu_rsvp_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id); e public.alu_events; r public.alu_rsvps;
begin
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  update public.alu_rsvps set status = 'cancelled', guest_count = 0, guests = '[]'::jsonb, updated_at = now() where tenant_id = p_tenant_id and event_id = e.id and profile_id = a.id and status in ('going', 'maybe', 'waitlist') returning * into r;
  if not found then raise exception 'no reply to cancel' using errcode = 'P0404'; end if;
  perform private.alu_promote(p_tenant_id, e.id);
  perform private.alu_log(p_tenant_id, p_actor_id, 'rsvp.cancelled', e.campus_id, a.id, 'alu_event', e.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.alu_rsvps_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.alu_events;
begin
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, e.campus_id, 'events');
  return jsonb_build_object('seats_taken', private.alu_seats(p_tenant_id, e.id), 'capacity', e.capacity,
    'rsvps', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'profile_id', a.id, 'full_name', a.full_name, 'status', r.status, 'guest_count', r.guest_count, 'guests', r.guests, 'attended', r.attended) order by a.full_name)
      from public.alu_rsvps r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id where r.tenant_id = p_tenant_id and r.event_id = e.id), '[]'::jsonb));
end $$;
create function public.alu_attend_mark_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_profile_id uuid, p_attended boolean) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.alu_events; r public.alu_rsvps;
begin
  select * into e from public.alu_events where tenant_id = p_tenant_id and id = p_event_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, e.campus_id, 'events');
  if e.status not in ('open', 'closed', 'completed') or e.starts_at > now() + interval '12 hours' then raise exception 'attendance can be marked from 12 hours before the event' using errcode = 'P0409'; end if;
  update public.alu_rsvps set attended = p_attended, updated_at = now() where tenant_id = p_tenant_id and event_id = e.id and profile_id = p_profile_id and status = 'going' returning * into r;
  if not found then raise exception 'that person is not going' using errcode = 'P0404'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'rsvp.attendance', e.campus_id, p_profile_id, 'alu_event', e.id, jsonb_build_object('attended', p_attended));
  return jsonb_build_object('profile_id', p_profile_id, 'attended', r.attended);
end $$;

-- ===========================================================================
-- 12. Fundraising campaigns
-- ===========================================================================
create function private.alu_camp(p_tenant uuid, p_id uuid) returns public.alu_campaigns language plpgsql stable security definer set search_path = '' as $$
declare c public.alu_campaigns;
begin select * into c from public.alu_campaigns where tenant_id = p_tenant and id = p_id; if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if; return c; end $$;
-- The four money figures are kept apart on purpose. Only 'received' is money the school's finance team has confirmed.
create function private.alu_progress(p_tenant uuid, p_campaign uuid, p_full boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.alu_campaigns; v_pledged bigint; v_reported bigint; v_verified bigint; v_donors integer;
begin
  select * into c from public.alu_campaigns where tenant_id = p_tenant and id = p_campaign;
  select coalesce(sum(amount_paise * installments), 0) into v_pledged from public.alu_pledges where tenant_id = p_tenant and campaign_id = p_campaign and status = 'pledged';
  select coalesce(sum(amount_paise) filter (where state = 'reported'), 0), coalesce(sum(amount_paise) filter (where state = 'verified'), 0), count(distinct donor_id) filter (where state = 'verified')
    into v_reported, v_verified, v_donors from public.alu_contributions where tenant_id = p_tenant and campaign_id = p_campaign;
  return jsonb_build_object('goal_paise', c.goal_paise, 'received_paise', v_verified, 'received_basis', 'confirmed by the school''s finance team', 'donor_count', v_donors,
      'percent_received', round(v_verified * 100.0 / c.goal_paise, 1))
    || case when p_full then jsonb_build_object('pledged_paise', v_pledged, 'pledged_note', 'commitments, not money received', 'reported_unverified_paise', v_reported, 'reported_note', 'reported as paid but not yet confirmed') else '{}'::jsonb end;
end $$;
create function private.alu_campaign_json(c public.alu_campaigns) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'description', c.description, 'category', c.category, 'restriction', c.restriction, 'campus_id', c.campus_id, 'visibility', c.visibility,
      'goal_paise', c.goal_paise, 'starts_on', c.starts_on, 'ends_on', c.ends_on, 'status', c.status, 'approved_at', c.approved_at, 'decision_note', c.decision_note, 'version', c.version)
$$;

create function public.alu_campaign_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns; v_campus uuid;
begin
  if nullif(p->>'id', '') is null then
    v_campus := nullif(p->>'campus_id', '')::uuid; perform private.alu_need(p_tenant_id, p_actor_id, v_campus, 'campaign');
    insert into public.alu_campaigns (tenant_id, code, title, description, category, restriction, campus_id, visibility, goal_paise, starts_on, ends_on, created_by)
    values (p_tenant_id, p->>'code', btrim(p->>'title'), nullif(btrim(p->>'description'), ''), p->>'category', p->>'restriction', v_campus, coalesce(p->>'visibility', 'alumni'), (p->>'goal_paise')::bigint, (p->>'starts_on')::date, (p->>'ends_on')::date, p_actor_id) returning * into c;
    perform private.alu_log(p_tenant_id, p_actor_id, 'campaign.created', c.campus_id, null, 'alu_campaign', c.id, jsonb_build_object('category', c.category, 'restriction', c.restriction));
  else
    select * into c from public.alu_campaigns where tenant_id = p_tenant_id and id = (p->>'id')::uuid for update;
    if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
    perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'campaign');
    if p_expected_version is not null and p_expected_version <> c.version then raise exception 'the campaign changed; reload it' using errcode = 'P0409'; end if;
    if c.status in ('closed', 'cancelled') then raise exception 'the campaign is %', c.status using errcode = 'P0409'; end if;
    if c.status in ('pending_approval', 'approved', 'published') and (p ?| array['goal_paise', 'category', 'restriction', 'campus_id', 'visibility', 'code', 'starts_on']) then raise exception 'the approved terms cannot be changed; cancel and start a new campaign' using errcode = 'P0409'; end if;
    if c.status = 'pending_approval' then raise exception 'withdraw the campaign from approval before editing it' using errcode = 'P0409'; end if;
    update public.alu_campaigns set title = coalesce(btrim(p->>'title'), title), description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
           category = coalesce(p->>'category', category), restriction = coalesce(p->>'restriction', restriction), visibility = coalesce(p->>'visibility', visibility), goal_paise = coalesce((p->>'goal_paise')::bigint, goal_paise),
           starts_on = coalesce((p->>'starts_on')::date, starts_on), ends_on = coalesce((p->>'ends_on')::date, ends_on), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
    perform private.alu_log(p_tenant_id, p_actor_id, 'campaign.updated', c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb);
  end if;
  return private.alu_campaign_json(c);
end $$;
create function public.alu_campaign_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_campaign_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns;
begin
  select * into c from public.alu_campaigns where tenant_id = p_tenant_id and id = p_campaign_id for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'campaign');
  if c.status <> 'draft' then raise exception 'only a draft can be sent for approval' using errcode = 'P0409'; end if;
  if c.ends_on < private.alu_today() then raise exception 'the end date has passed' using errcode = '22023'; end if;
  update public.alu_campaigns set status = 'pending_approval', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.alu_log(p_tenant_id, p_actor_id, 'campaign.submitted', c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb);
  return private.alu_campaign_json(c);
end $$;
-- The person who created a campaign cannot approve it, and approval needs its own duty. (A database constraint backs this up.)
create function public.alu_campaign_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_campaign_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns;
begin
  select * into c from public.alu_campaigns where tenant_id = p_tenant_id and id = p_campaign_id for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'approve_campaign');
  if c.created_by = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, c.campus_id, 'alu_campaign', c.id, 'self_approval'); end if;
  if c.status <> 'pending_approval' then raise exception 'the campaign is %', c.status using errcode = 'P0409'; end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to send it back' using errcode = '22023'; end if;
  update public.alu_campaigns set status = case when p_approve then 'approved' else 'draft' end, approved_by = case when p_approve then p_actor_id end, approved_at = case when p_approve then now() end, decision_note = left(p_note, 300), version = version + 1, updated_at = now()
   where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'campaign.approved' else 'campaign.returned' end, c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb);
  perform private.notify(p_tenant_id, c.created_by, 'system', case when p_approve then 'Campaign approved: ' else 'Campaign sent back: ' end || c.title, left(p_note, 300), null);
  return private.alu_campaign_json(c);
end $$;
create function public.alu_campaign_publish_v1(p_tenant_id uuid, p_actor_id uuid, p_campaign_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns;
begin
  select * into c from public.alu_campaigns where tenant_id = p_tenant_id and id = p_campaign_id for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'campaign');
  if c.status <> 'approved' then raise exception 'only an approved campaign can be published' using errcode = 'P0409'; end if;
  if c.ends_on < private.alu_today() then raise exception 'the end date has passed' using errcode = '22023'; end if;
  update public.alu_campaigns set status = 'published', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.alu_log(p_tenant_id, p_actor_id, 'campaign.published', c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb);
  return private.alu_campaign_json(c);
end $$;
create function public.alu_campaign_close_v1(p_tenant_id uuid, p_actor_id uuid, p_campaign_id uuid, p_status text, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns;
begin
  select * into c from public.alu_campaigns where tenant_id = p_tenant_id and id = p_campaign_id for update;
  if not found then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'campaign');
  if p_status not in ('closed', 'cancelled') then raise exception 'status must be closed or cancelled' using errcode = '22023'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if c.status in ('closed', 'cancelled') then raise exception 'the campaign is already %', c.status using errcode = 'P0409'; end if;
  if p_status = 'closed' and c.status <> 'published' then raise exception 'only a published campaign can be closed' using errcode = 'P0409'; end if;
  if p_status = 'cancelled' and exists (select 1 from public.alu_contributions x where x.tenant_id = p_tenant_id and x.campaign_id = c.id and x.state in ('reported', 'verified')) then raise exception 'has_contributions: close the campaign instead' using errcode = 'P0409'; end if;
  update public.alu_campaigns set status = p_status, decision_note = left(btrim(p_reason), 300), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  update public.alu_pledges set status = 'cancelled', cancel_reason = 'campaign ' || p_status, updated_at = now() where tenant_id = p_tenant_id and campaign_id = c.id and status = 'pledged' and p_status = 'cancelled';
  perform private.alu_log(p_tenant_id, p_actor_id, 'campaign.' || p_status, c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb);
  return private.alu_campaign_json(c);
end $$;
-- Staff see the campaigns of their campuses, with money figures only if they hold a money duty. Alumni see published campaigns open to them, and only what was received.
create function public.alu_campaigns_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := private.alu_any(p_tenant_id, p_actor_id, 'view'); v_me public.alumni_profiles;
begin
  if not v_staff then v_me := private.alu_me(p_tenant_id, p_actor_id, true); end if;
  return coalesce((select jsonb_agg(private.alu_campaign_json(c) || jsonb_build_object('progress', case when v_staff and not (private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'report') or private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'contributions')) then null
        else private.alu_progress(c.tenant_id, c.id, v_staff) end) order by c.created_at desc)
    from public.alu_campaigns c where c.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or c.status = p->>'status')
      and (case when v_staff then private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'view') else c.status = 'published' and c.ends_on >= private.alu_today() and (c.visibility = 'alumni' or private.alu_attended(p_tenant_id, v_me.id, c.campus_id)) end)), '[]'::jsonb);
end $$;
create function public.alu_campaign_get_v1(p_tenant_id uuid, p_actor_id uuid, p_campaign_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.alu_campaigns := private.alu_camp(p_tenant_id, p_campaign_id); v_staff boolean := private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'view'); v_me public.alumni_profiles; v_money boolean;
begin
  if not v_staff then
    v_me := private.alu_me(p_tenant_id, p_actor_id, true);
    if c.status not in ('published', 'closed') or not (c.visibility = 'alumni' or private.alu_attended(p_tenant_id, v_me.id, c.campus_id)) then raise exception 'campaign not found' using errcode = 'P0404'; end if;
  end if;
  v_money := v_staff and (private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'report') or private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'contributions'));
  return private.alu_campaign_json(c) || jsonb_build_object('progress', case when v_staff and not v_money then null else private.alu_progress(c.tenant_id, c.id, v_money) end,
    -- Only people who chose to be named, for contributions the finance team confirmed and that were not marked anonymous.
    'recognition', coalesce((select jsonb_agg(x.label order by x.label) from (select distinct case d.recognition when 'named' then coalesce(d.display_name, a.full_name, d.org_name) else 'Class of ' || a.passing_year::text end as label
        from public.alu_contributions k join public.alu_donors d on d.tenant_id = k.tenant_id and d.id = k.donor_id left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id
       where k.tenant_id = p_tenant_id and k.campaign_id = c.id and k.state = 'verified' and not k.anonymous and d.recognition in ('named', 'class_only') and (d.recognition = 'named' or a.id is not null)) x), '[]'::jsonb),
    'my_pledge', (select jsonb_build_object('id', pl.id, 'amount_paise', pl.amount_paise, 'frequency', pl.frequency, 'installments', pl.installments, 'status', pl.status) from public.alu_pledges pl join public.alu_donors d on d.tenant_id = pl.tenant_id and d.id = pl.donor_id
                   where pl.tenant_id = p_tenant_id and pl.campaign_id = c.id and d.profile_id = v_me.id and pl.status = 'pledged' order by pl.created_at desc limit 1));
end $$;

-- ===========================================================================
-- 13. Donors, pledges, contributions
-- ===========================================================================
create function private.alu_donor_of(p_tenant uuid, p_profile uuid, p_actor uuid) returns public.alu_donors language plpgsql volatile security definer set search_path = '' as $$
declare d public.alu_donors;
begin
  -- Two first pledges at the same moment must not fail on the unique donor row: one inserts, the other reads it.
  insert into public.alu_donors (tenant_id, kind, profile_id, created_by) values (p_tenant, 'individual', p_profile, p_actor) on conflict (tenant_id, profile_id) where profile_id is not null do nothing;
  select * into d from public.alu_donors where tenant_id = p_tenant and profile_id = p_profile;
  return d;
end $$;
create function public.alu_donor_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.alumni_profiles := private.alu_me(p_tenant_id, p_actor_id, true); d public.alu_donors; v_old text; v_new text;
begin
  d := private.alu_donor_of(p_tenant_id, a.id, p_actor_id); v_old := d.recognition; v_new := coalesce(p->>'recognition', d.recognition);
  if v_new not in ('named', 'class_only', 'anonymous') then raise exception 'unknown recognition' using errcode = '22023'; end if;
  update public.alu_donors set recognition = v_new, display_name = case when p ? 'display_name' then nullif(btrim(p->>'display_name'), '') else display_name end, updated_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  if v_new <> v_old then insert into public.alu_consents (tenant_id, profile_id, purpose, granted, source, recorded_by) values (p_tenant_id, a.id, 'donor_recognition', v_new <> 'anonymous', 'self', p_actor_id); end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'donor.preference_set', a.campus_id, a.id, 'alu_donor', d.id, jsonb_build_object('recognition', v_new));
  return jsonb_build_object('recognition', d.recognition, 'display_name', d.display_name);
end $$;
-- Organisation donors are entered by fundraising staff. Individuals are always alumni profiles.
create function public.alu_donor_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.alu_donors;
begin
  perform private.alu_need(p_tenant_id, p_actor_id, null, 'donors');
  if nullif(p->>'id', '') is null then
    insert into public.alu_donors (tenant_id, kind, org_name, recognition, display_name, created_by) values (p_tenant_id, 'organisation', btrim(p->>'org_name'), coalesce(p->>'recognition', 'anonymous'), nullif(btrim(p->>'display_name'), ''), p_actor_id) returning * into d;
  else
    select * into d from public.alu_donors where tenant_id = p_tenant_id and id = (p->>'id')::uuid and kind = 'organisation' for update;
    if not found then raise exception 'donor not found' using errcode = 'P0404'; end if;
    update public.alu_donors set org_name = coalesce(btrim(p->>'org_name'), org_name), recognition = coalesce(p->>'recognition', recognition), display_name = case when p ? 'display_name' then nullif(btrim(p->>'display_name'), '') else display_name end, updated_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'donor.saved', null, null, 'alu_donor', d.id, jsonb_build_object('kind', d.kind));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.alu_donors_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  perform private.alu_need(p_tenant_id, p_actor_id, null, 'donors');
  perform private.alu_log(p_tenant_id, p_actor_id, 'donors.read', null, null, 'alu_donor', null, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'name', coalesce(a.full_name, d.org_name), 'passing_year', a.passing_year, 'recognition', d.recognition, 'display_name', d.display_name,
      'pledged_paise', (select coalesce(sum(pl.amount_paise * pl.installments), 0) from public.alu_pledges pl where pl.tenant_id = d.tenant_id and pl.donor_id = d.id and pl.status = 'pledged'),
      'received_paise', (select coalesce(sum(k.amount_paise), 0) from public.alu_contributions k where k.tenant_id = d.tenant_id and k.donor_id = d.id and k.state = 'verified')) order by coalesce(a.full_name, d.org_name))
    from (select * from public.alu_donors where tenant_id = p_tenant_id order by created_at limit v_limit offset v_off) d left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id), '[]'::jsonb);
end $$;

create function public.alu_pledge_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns; d public.alu_donors; a public.alumni_profiles; x public.alu_pledges; v_staff boolean := nullif(p->>'donor_id', '') is not null; v_key text := private.alu_idem(p->>'idempotency_key');
begin
  c := private.alu_camp(p_tenant_id, (p->>'campaign_id')::uuid);
  if v_staff then
    perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'contributions');
    select * into d from public.alu_donors where tenant_id = p_tenant_id and id = (p->>'donor_id')::uuid;
    if not found then raise exception 'donor not found' using errcode = 'P0404'; end if;
  else
    a := private.alu_me(p_tenant_id, p_actor_id, true);
    if c.status <> 'published' or not (c.visibility = 'alumni' or private.alu_attended(p_tenant_id, a.id, c.campus_id)) then raise exception 'campaign not found' using errcode = 'P0404'; end if;
    d := private.alu_donor_of(p_tenant_id, a.id, p_actor_id);
  end if;
  select * into x from public.alu_pledges where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if x.donor_id <> d.id or x.campaign_id <> c.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(x) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  if c.status <> 'published' or c.ends_on < private.alu_today() then raise exception 'the campaign is not open for pledges' using errcode = 'P0409'; end if;
  insert into public.alu_pledges (tenant_id, campaign_id, donor_id, amount_paise, frequency, installments, anonymous, created_by, idempotency_key)
  values (p_tenant_id, c.id, d.id, (p->>'amount_paise')::bigint, coalesce(p->>'frequency', 'once'), coalesce((p->>'installments')::integer, 1), coalesce((p->>'anonymous')::boolean, d.recognition = 'anonymous'), p_actor_id, v_key) returning * into x;
  perform private.alu_log(p_tenant_id, p_actor_id, 'pledge.created', c.campus_id, d.profile_id, 'alu_pledge', x.id, jsonb_build_object('frequency', x.frequency));
  return to_jsonb(x) - 'tenant_id' || jsonb_build_object('note', 'A pledge is a commitment. It is not a payment and nothing has been received.');
end $$;
create function public.alu_pledge_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_pledge_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.alu_pledges; c public.alu_campaigns; d public.alu_donors; a public.alumni_profiles; v_own boolean;
begin
  select * into x from public.alu_pledges where tenant_id = p_tenant_id and id = p_pledge_id for update;
  if not found then raise exception 'pledge not found' using errcode = 'P0404'; end if;
  c := private.alu_camp(p_tenant_id, x.campaign_id); select * into d from public.alu_donors where tenant_id = p_tenant_id and id = x.donor_id;
  v_own := exists (select 1 from public.alumni_profiles a2 where a2.tenant_id = p_tenant_id and a2.id = d.profile_id and a2.user_id = p_actor_id);
  if not v_own and not private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'contributions') then raise exception 'pledge not found' using errcode = 'P0404'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if x.status <> 'pledged' then raise exception 'the pledge is already %', x.status using errcode = 'P0409'; end if;
  update public.alu_pledges set status = 'cancelled', cancel_reason = left(btrim(p_reason), 300), updated_at = now() where tenant_id = p_tenant_id and id = x.id returning * into x;
  perform private.alu_log(p_tenant_id, p_actor_id, 'pledge.cancelled', c.campus_id, d.profile_id, 'alu_pledge', x.id, '{}'::jsonb);
  return to_jsonb(x) - 'tenant_id';
end $$;
-- Donor names appear only to people with the donors duty. Everyone else with money access sees amounts without the person.
create function public.alu_pledges_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns; v_names boolean;
begin
  c := private.alu_camp(p_tenant_id, (p->>'campaign_id')::uuid);
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'contributions');
  v_names := private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'donors');
  if v_names then perform private.alu_log(p_tenant_id, p_actor_id, 'pledges.read_donors', c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'amount_paise', x.amount_paise, 'frequency', x.frequency, 'installments', x.installments, 'total_committed_paise', x.amount_paise * x.installments, 'status', x.status, 'anonymous', x.anonymous,
      'donor', case when v_names then jsonb_build_object('id', d.id, 'kind', d.kind, 'name', coalesce(a.full_name, d.org_name)) end, 'created_at', x.created_at) order by x.created_at desc)
    from public.alu_pledges x join public.alu_donors d on d.tenant_id = x.tenant_id and d.id = x.donor_id left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id
   where x.tenant_id = p_tenant_id and x.campaign_id = c.id and (nullif(p->>'status', '') is null or x.status = p->>'status')), '[]'::jsonb);
end $$;

create function public.alu_contribution_record_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns; d public.alu_donors; a public.alumni_profiles; pl public.alu_pledges; k public.alu_contributions; v_staff boolean := nullif(p->>'donor_id', '') is not null; v_key text := private.alu_idem(p->>'idempotency_key'); v_on date := (p->>'received_on')::date;
begin
  c := private.alu_camp(p_tenant_id, (p->>'campaign_id')::uuid);
  if v_staff then
    perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'contributions');
    select * into d from public.alu_donors where tenant_id = p_tenant_id and id = (p->>'donor_id')::uuid;
    if not found then raise exception 'donor not found' using errcode = 'P0404'; end if;
  else
    a := private.alu_me(p_tenant_id, p_actor_id, true);
    if c.status not in ('published', 'closed') or not (c.visibility = 'alumni' or private.alu_attended(p_tenant_id, a.id, c.campus_id)) then raise exception 'campaign not found' using errcode = 'P0404'; end if;
    d := private.alu_donor_of(p_tenant_id, a.id, p_actor_id);
  end if;
  select * into k from public.alu_contributions where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if k.donor_id <> d.id or k.campaign_id <> c.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(k) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  if c.status not in ('published', 'closed') then raise exception 'the campaign is not accepting contributions' using errcode = 'P0409'; end if;
  if v_on is null or v_on > private.alu_today() then raise exception 'the date received cannot be in the future' using errcode = '22023'; end if;
  if nullif(p->>'pledge_id', '') is not null then
    select * into pl from public.alu_pledges where tenant_id = p_tenant_id and id = (p->>'pledge_id')::uuid and campaign_id = c.id and donor_id = d.id;
    if not found then raise exception 'pledge not found' using errcode = 'P0404'; end if;
  end if;
  insert into public.alu_contributions (tenant_id, campaign_id, donor_id, pledge_id, amount_paise, method, reference, received_on, anonymous, recorded_by, idempotency_key)
  values (p_tenant_id, c.id, d.id, pl.id, (p->>'amount_paise')::bigint, p->>'method', p->>'reference', v_on, coalesce((p->>'anonymous')::boolean, pl.anonymous, d.recognition = 'anonymous'), p_actor_id, v_key) returning * into k;
  perform private.alu_log(p_tenant_id, p_actor_id, 'contribution.reported', c.campus_id, d.profile_id, 'alu_contribution', k.id, jsonb_build_object('method', k.method));
  return to_jsonb(k) - 'tenant_id' || jsonb_build_object('note', 'Reported only. It counts as received after the school''s finance team confirms it.');
end $$;
-- Confirms a reported contribution against the school's own bank or cash records. This is a manual confirmation by a person, not a payment-gateway result.
create function public.alu_contribution_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_contribution_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare k public.alu_contributions; c public.alu_campaigns; d public.alu_donors; v_user uuid;
begin
  select * into k from public.alu_contributions where tenant_id = p_tenant_id and id = p_contribution_id for update;
  if not found then raise exception 'contribution not found' using errcode = 'P0404'; end if;
  c := private.alu_camp(p_tenant_id, k.campaign_id); select * into d from public.alu_donors where tenant_id = p_tenant_id and id = k.donor_id;
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'verify_money');
  select a.user_id into v_user from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.id = d.profile_id;
  if k.recorded_by = p_actor_id or v_user = p_actor_id then return private.alu_denied(p_tenant_id, p_actor_id, c.campus_id, 'alu_contribution', k.id, 'self_verification'); end if;
  if k.state <> 'reported' then raise exception 'the contribution is already %', k.state using errcode = 'P0409'; end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.alu_contributions set state = case when p_approve then 'verified' else 'rejected' end, verified_by = p_actor_id, verified_at = now(), decision_note = left(p_note, 300), updated_at = now() where tenant_id = p_tenant_id and id = k.id returning * into k;
  perform private.alu_log(p_tenant_id, p_actor_id, case when p_approve then 'contribution.verified' else 'contribution.rejected' end, c.campus_id, d.profile_id, 'alu_contribution', k.id, '{}'::jsonb);
  if v_user is not null then perform private.notify(p_tenant_id, v_user, 'system', case when p_approve then 'Your contribution was confirmed' else 'Your contribution could not be confirmed' end, left(p_note, 300), null); end if;
  if p_approve then perform private.alu_emit(p_tenant_id, 'alumni.contribution_confirmed', jsonb_build_object('contribution_id', k.id, 'campaign_id', c.id), 'alu-contribution-' || k.id::text); end if;
  return to_jsonb(k) - 'tenant_id';
end $$;
create function public.alu_contribution_reverse_v1(p_tenant_id uuid, p_actor_id uuid, p_contribution_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare k public.alu_contributions; c public.alu_campaigns;
begin
  select * into k from public.alu_contributions where tenant_id = p_tenant_id and id = p_contribution_id for update;
  if not found then raise exception 'contribution not found' using errcode = 'P0404'; end if;
  c := private.alu_camp(p_tenant_id, k.campaign_id); perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'verify_money');
  if k.state <> 'verified' then raise exception 'only a confirmed contribution can be reversed' using errcode = 'P0409'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.alu_contributions set state = 'reversed', reversed_by = p_actor_id, reversed_at = now(), reverse_reason = left(btrim(p_reason), 300), updated_at = now() where tenant_id = p_tenant_id and id = k.id returning * into k;
  perform private.alu_log(p_tenant_id, p_actor_id, 'contribution.reversed', c.campus_id, null, 'alu_contribution', k.id, '{}'::jsonb);
  return to_jsonb(k) - 'tenant_id' || jsonb_build_object('note', 'Recorded as reversed. Any money returned is handled outside this module.');
end $$;
create function public.alu_contributions_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.alu_campaigns; v_names boolean; v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 100), 1), 500); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  c := private.alu_camp(p_tenant_id, (p->>'campaign_id')::uuid);
  perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'contributions');
  v_names := private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'donors');
  if v_names then perform private.alu_log(p_tenant_id, p_actor_id, 'contributions.read_donors', c.campus_id, null, 'alu_campaign', c.id, '{}'::jsonb); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'amount_paise', k.amount_paise, 'method', k.method, 'reference', k.reference, 'received_on', k.received_on, 'state', k.state, 'anonymous', k.anonymous, 'pledge_id', k.pledge_id,
      'recorded_by_you', k.recorded_by = p_actor_id, 'donor', case when v_names then jsonb_build_object('id', d.id, 'name', coalesce(a.full_name, d.org_name)) end, 'created_at', k.created_at) order by k.created_at desc)
    from (select * from public.alu_contributions where tenant_id = p_tenant_id and campaign_id = c.id and (nullif(p->>'state', '') is null or state = p->>'state') order by created_at desc limit v_limit offset v_off) k
      join public.alu_donors d on d.tenant_id = k.tenant_id and d.id = k.donor_id left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 14. Documents (M25 owns the files; this only links them)
-- ===========================================================================
create function private.alu_doc_scope(p_tenant uuid, p_actor uuid, p_type text, p_id uuid, p_write boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.alu_campaigns; k public.alu_contributions; a public.alumni_profiles; v_campus uuid; v_state text; v_owner boolean := false;
begin
  if p_type = 'campaign' then
    c := private.alu_camp(p_tenant, p_id); v_campus := c.campus_id;
    if not private.alu_can(p_tenant, p_actor, v_campus, case when p_write then 'campaign' else 'view' end) then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif p_type = 'contribution' then
    select * into k from public.alu_contributions where tenant_id = p_tenant and id = p_id;
    if not found then raise exception 'contribution not found' using errcode = 'P0404'; end if;
    c := private.alu_camp(p_tenant, k.campaign_id); v_campus := c.campus_id; v_state := k.state;
    select exists (select 1 from public.alu_donors d join public.alumni_profiles x on x.tenant_id = d.tenant_id and x.id = d.profile_id where d.tenant_id = p_tenant and d.id = k.donor_id and x.user_id = p_actor) into v_owner;
    if not (private.alu_can(p_tenant, p_actor, v_campus, 'contributions') or private.alu_can(p_tenant, p_actor, v_campus, 'verify_money') or (v_owner and not p_write)) then raise exception 'contribution not found' using errcode = 'P0404'; end if;
  else
    a := private.alu_prof(p_tenant, p_id); v_campus := a.campus_id;
    if not private.alu_can(p_tenant, p_actor, v_campus, case when p_write then 'verify_profile' else 'directory' end) then raise exception 'not allowed' using errcode = '42501'; end if;
  end if;
  return jsonb_build_object('campus', v_campus, 'state', v_state, 'owner', v_owner);
end $$;
create function public.alu_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid, p_document_id uuid, p_kind text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s jsonb; x public.alu_documents;
begin
  if p_ref_type not in ('campaign', 'contribution', 'profile') or p_kind not in ('campaign_doc', 'approval_record', 'acknowledgement', 'correspondence', 'profile_doc') then raise exception 'unknown kind' using errcode = '22023'; end if;
  s := private.alu_doc_scope(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, true);
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id = p_document_id and d.status <> 'deleted') then raise exception 'document not found' using errcode = 'P0404'; end if;
  if (p_kind in ('campaign_doc', 'approval_record') and p_ref_type <> 'campaign') or (p_kind = 'acknowledgement' and p_ref_type <> 'contribution') or (p_kind = 'profile_doc' and p_ref_type <> 'profile') then raise exception 'that kind of document does not belong there' using errcode = '22023'; end if;
  -- A thank-you is only ever attached to a contribution the finance team has confirmed.
  if p_kind = 'acknowledgement' and s->>'state' is distinct from 'verified' then raise exception 'acknowledgement_needs_verified_contribution' using errcode = 'P0409'; end if;
  insert into public.alu_documents (tenant_id, ref_type, ref_id, document_id, kind, linked_by) values (p_tenant_id, p_ref_type, p_ref_id, p_document_id, p_kind, p_actor_id)
  on conflict (tenant_id, ref_type, ref_id, document_id) do update set kind = excluded.kind returning * into x;
  perform private.alu_log(p_tenant_id, p_actor_id, 'document.linked', nullif(s->>'campus','')::uuid, null, 'alu_' || p_ref_type, p_ref_id, jsonb_build_object('kind', p_kind));
  return to_jsonb(x) - 'tenant_id' || case when p_kind = 'acknowledgement' then jsonb_build_object('disclaimer', 'A thank-you acknowledgement. It is not a payment receipt or a tax document.') else '{}'::jsonb end;
end $$;
create function public.alu_document_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_link_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.alu_documents; s jsonb;
begin
  select * into x from public.alu_documents where tenant_id = p_tenant_id and id = p_link_id;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  s := private.alu_doc_scope(p_tenant_id, p_actor_id, x.ref_type, x.ref_id, true);
  delete from public.alu_documents where tenant_id = p_tenant_id and id = x.id;
  perform private.alu_log(p_tenant_id, p_actor_id, 'document.unlinked', nullif(s->>'campus','')::uuid, null, 'alu_' || x.ref_type, x.ref_id, '{}'::jsonb);
  return jsonb_build_object('removed', true);
end $$;
create function public.alu_documents_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s jsonb;
begin
  s := private.alu_doc_scope(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, false);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'document_id', x.document_id, 'kind', x.kind, 'linked_at', x.created_at,
      'disclaimer', case when x.kind = 'acknowledgement' then 'A thank-you acknowledgement. It is not a payment receipt or a tax document.' end) order by x.created_at)
    from public.alu_documents x where x.tenant_id = p_tenant_id and x.ref_type = p_ref_type and x.ref_id = p_ref_id and (not (s->>'owner')::boolean or x.kind in ('acknowledgement', 'correspondence'))), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 15. Announcements (M18 owns delivery; this uses the in-app notice and a domain event)
-- ===========================================================================
-- Only verified, active alumni who agreed to be contacted, and who have a login, are notified. The result says "queued": it never claims anything was read or delivered.
create function public.alu_announce_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_key text := private.alu_idem(p->>'idempotency_key'); v_kind text := p->>'kind'; v_aud text := coalesce(p->>'audience', 'all'); v_id uuid := nullif(p->>'audience_id', '')::uuid; v_year integer := nullif(p->>'batch_year', '')::integer;
        v_title text := btrim(p->>'title'); v_body text := btrim(p->>'body'); v_prev jsonb; r record; v_q integer := 0; v_nc integer := 0; v_na integer := 0; v_un integer := 0; v_out integer := 0;
begin
  if v_kind not in ('newsletter', 'invitation', 'reminder', 'campaign', 'acknowledgement', 'mentoring') or v_aud not in ('all', 'group', 'batch', 'event') then raise exception 'unknown kind or audience' using errcode = '22023'; end if;
  if v_title is null or char_length(v_title) not between 3 and 140 or v_body is null or char_length(v_body) not between 3 and 2000 then raise exception 'a title and a message are required' using errcode = '22023'; end if;
  if not private.alu_any(p_tenant_id, p_actor_id, 'announce') then raise exception 'not allowed' using errcode = '42501'; end if;
  select a.meta into v_prev from public.alu_audit a where a.tenant_id = p_tenant_id and a.action = 'announce.sent' and a.meta->>'key' = v_key limit 1;
  if v_prev is not null then return v_prev || jsonb_build_object('replayed', true); end if;
  if v_aud in ('group', 'event') and v_id is null then raise exception 'audience_id is required' using errcode = '22023'; end if;
  if v_aud = 'batch' and v_year is null then raise exception 'batch_year is required' using errcode = '22023'; end if;
  for r in
    select a.id, a.user_id, a.campus_id, a.status, a.membership_status, a.comms_consent
      from public.alumni_profiles a
     where a.tenant_id = p_tenant_id and a.merged_into is null and a.membership_status = 'active'
       and (v_aud = 'all' or (v_aud = 'batch' and a.passing_year = v_year)
         or (v_aud = 'group' and exists (select 1 from public.alu_group_members m where m.tenant_id = p_tenant_id and m.group_id = v_id and m.profile_id = a.id and m.status = 'active')
              and exists (select 1 from public.alu_groups g where g.tenant_id = p_tenant_id and g.id = v_id))
         or (v_aud = 'event' and exists (select 1 from public.alu_rsvps s where s.tenant_id = p_tenant_id and s.event_id = v_id and s.profile_id = a.id and s.status in ('going', 'maybe', 'waitlist'))))
     limit 5000
  loop
    -- Staff may only address alumni of campuses they cover.
    if not private.alu_can(p_tenant_id, p_actor_id, r.campus_id, 'announce') then v_out := v_out + 1; continue; end if;
    if r.status <> 'verified' then v_un := v_un + 1; continue; end if;
    if not r.comms_consent then v_nc := v_nc + 1; continue; end if;
    if r.user_id is null then v_na := v_na + 1; continue; end if;
    perform private.notify(p_tenant_id, r.user_id, 'system', v_title, left(v_body, 500), null);
    v_q := v_q + 1;
  end loop;
  perform private.alu_emit(p_tenant_id, 'alumni.' || v_kind, jsonb_build_object('audience', v_aud, 'queued', v_q), 'alu-announce-' || v_key);
  v_prev := jsonb_build_object('key', v_key, 'kind', v_kind, 'audience', v_aud, 'queued_in_app', v_q, 'skipped_no_consent', v_nc, 'skipped_no_account', v_na, 'skipped_unverified', v_un, 'skipped_out_of_scope', v_out,
      'note', 'Queued as in-app notices only. Email or SMS delivery belongs to the communications module and is not performed here; nothing is reported as delivered or read.');
  perform private.alu_log(p_tenant_id, p_actor_id, 'announce.sent', null, null, 'alu_announcement', null, v_prev);
  return v_prev;
end $$;

-- ===========================================================================
-- 16. Reports, dashboard, export
-- ===========================================================================
-- Reports are aggregates. They never list individual donors or contact details. "received" is only what finance confirmed.
create function private.alu_rscope(p_tenant uuid, p_actor uuid, p jsonb) returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v_c uuid := nullif(p->>'campus_id', '')::uuid; v_ids uuid[];
begin
  if v_c is not null then
    if not private.alu_can(p_tenant, p_actor, v_c, 'report') then raise exception 'not allowed' using errcode = '42501'; end if;
    return array[v_c];
  end if;
  select coalesce(array_agg(c.id), '{}') into v_ids from public.campuses c where c.tenant_id = p_tenant and private.alu_can(p_tenant, p_actor, c.id, 'report');
  if cardinality(v_ids) = 0 and not private.alu_can(p_tenant, p_actor, null, 'report') then raise exception 'not allowed' using errcode = '42501'; end if;
  return v_ids;
end $$;
create function public.alu_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_ids uuid[] := private.alu_rscope(p_tenant_id, p_actor_id, p); v_all boolean := nullif(p->>'campus_id', '') is null and private.alu_can(p_tenant_id, p_actor_id, null, 'report');
        v_from date := coalesce(nullif(p->>'from', '')::date, date '2000-01-01'); v_to date := coalesce(nullif(p->>'to', '')::date, date '2100-01-01'); v_out jsonb;
begin
  if p_kind = 'alumni_by_year' then
    select coalesce(jsonb_agg(jsonb_build_object('passing_year', y, 'total', n, 'verified', v) order by y desc), '[]'::jsonb) into v_out from (
      select a.passing_year y, count(*) n, count(*) filter (where a.status = 'verified') v from public.alumni_profiles a
       where a.tenant_id = p_tenant_id and a.merged_into is null and (a.campus_id = any(v_ids) or (v_all and a.campus_id is null) or v_all) and a.created_at::date between v_from and v_to group by a.passing_year) x;
  elsif p_kind in ('alumni_by_campus', 'alumni_by_programme') then
    select coalesce(jsonb_agg(jsonb_build_object('key', k, 'total', n, 'verified', v) order by n desc), '[]'::jsonb) into v_out from (
      select case when p_kind = 'alumni_by_campus' then coalesce((select c.name from public.campuses c where c.tenant_id = a.tenant_id and c.id = a.campus_id), 'unassigned') else coalesce(a.programme, 'unspecified') end k,
             count(*) n, count(*) filter (where a.status = 'verified') v
        from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and (a.campus_id = any(v_ids) or v_all) and a.created_at::date between v_from and v_to group by 1) x;
  elsif p_kind = 'verification' then
    select jsonb_build_object('by_status', coalesce((select jsonb_object_agg(s, n) from (select a.status s, count(*) n from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and (a.campus_id = any(v_ids) or v_all) group by 1) x), '{}'::jsonb),
      'pending_requests', (select count(*) from public.alu_requests r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id where r.tenant_id = p_tenant_id and r.status = 'pending' and (a.campus_id = any(v_ids) or v_all))) into v_out;
  elsif p_kind = 'groups' then
    select coalesce(jsonb_agg(jsonb_build_object('group_id', g.id, 'name', g.name, 'kind', g.kind, 'active_members', (select count(*) from public.alu_group_members m where m.tenant_id = g.tenant_id and m.group_id = g.id and m.status = 'active'),
        'pending_requests', (select count(*) from public.alu_group_members m where m.tenant_id = g.tenant_id and m.group_id = g.id and m.status = 'requested')) order by g.name), '[]'::jsonb) into v_out
      from public.alu_groups g where g.tenant_id = p_tenant_id and g.status = 'active' and (g.campus_id = any(v_ids) or v_all or g.campus_id is null);
  elsif p_kind = 'events' then
    select coalesce(jsonb_agg(jsonb_build_object('event_id', e.id, 'title', e.title, 'kind', e.kind, 'status', e.status, 'starts_at', e.starts_at, 'capacity', e.capacity,
        'going', (select count(*) from public.alu_rsvps s where s.tenant_id = e.tenant_id and s.event_id = e.id and s.status = 'going'),
        'waitlist', (select count(*) from public.alu_rsvps s where s.tenant_id = e.tenant_id and s.event_id = e.id and s.status = 'waitlist'),
        'attended', (select count(*) from public.alu_rsvps s where s.tenant_id = e.tenant_id and s.event_id = e.id and s.attended)) order by e.starts_at desc), '[]'::jsonb) into v_out
      from public.alu_events e where e.tenant_id = p_tenant_id and (e.campus_id = any(v_ids) or v_all or e.campus_id is null) and e.starts_at::date between v_from and v_to;
  elsif p_kind = 'volunteering' then
    select coalesce(jsonb_agg(jsonb_build_object('opportunity_id', o.id, 'title', o.title, 'kind', o.kind, 'status', o.status, 'signups', (select count(*) from public.alu_signups s where s.tenant_id = o.tenant_id and s.opportunity_id = o.id and s.status in ('registered', 'approved', 'completed')),
        'completed', (select count(*) from public.alu_signups s where s.tenant_id = o.tenant_id and s.opportunity_id = o.id and s.status = 'completed'),
        'hours', (select coalesce(sum(s.hours), 0) from public.alu_signups s where s.tenant_id = o.tenant_id and s.opportunity_id = o.id and s.status = 'completed')) order by o.starts_on desc), '[]'::jsonb) into v_out
      from public.alu_opportunities o where o.tenant_id = p_tenant_id and (o.campus_id = any(v_ids) or v_all or o.campus_id is null) and o.starts_on between v_from and v_to;
  elsif p_kind = 'mentoring' then
    select jsonb_build_object('mentors_available', (select count(*) from public.alu_mentoring m join public.alumni_profiles a on a.tenant_id = m.tenant_id and a.id = m.profile_id where m.tenant_id = p_tenant_id and m.can_mentor and m.consent_to_match and m.status = 'active' and (a.campus_id = any(v_ids) or v_all)),
      'seekers', (select count(*) from public.alu_mentoring m join public.alumni_profiles a on a.tenant_id = m.tenant_id and a.id = m.profile_id where m.tenant_id = p_tenant_id and m.seeks_mentor and m.consent_to_match and m.status = 'active' and (a.campus_id = any(v_ids) or v_all)),
      'mentorships_by_status', coalesce((select jsonb_object_agg(s, n) from (select ms.status s, count(*) n from public.alu_mentorships ms join public.alumni_profiles a on a.tenant_id = ms.tenant_id and a.id = ms.mentor_profile_id where ms.tenant_id = p_tenant_id and (a.campus_id = any(v_ids) or v_all) and ms.created_at::date between v_from and v_to group by 1) x), '{}'::jsonb),
      'sessions', (select count(*) from public.alu_mentor_sessions s where s.tenant_id = p_tenant_id and s.held_on between v_from and v_to and (v_all or exists (select 1 from public.alu_mentorships ms join public.alumni_profiles a on a.tenant_id = ms.tenant_id and a.id = ms.mentor_profile_id where ms.tenant_id = s.tenant_id and ms.id = s.mentorship_id and a.campus_id = any(v_ids))))) into v_out;
  elsif p_kind in ('campaigns', 'campaign_performance') then
    select coalesce(jsonb_agg(jsonb_build_object('campaign_id', c.id, 'title', c.title, 'category', c.category, 'restriction', c.restriction, 'status', c.status, 'starts_on', c.starts_on, 'ends_on', c.ends_on) || private.alu_progress(c.tenant_id, c.id, true) order by c.created_at desc), '[]'::jsonb) into v_out
      from public.alu_campaigns c where c.tenant_id = p_tenant_id and (c.campus_id = any(v_ids) or v_all or c.campus_id is null) and c.starts_on <= v_to and c.ends_on >= v_from;
    v_out := jsonb_build_object('rows', v_out, 'note', 'received_paise is confirmed by finance. pledged_paise is a commitment. reported_unverified_paise is not yet confirmed.');
  elsif p_kind = 'donor_participation' then
    select jsonb_build_object('verified_donors', (select count(distinct k.donor_id) from public.alu_contributions k join public.alu_campaigns c on c.tenant_id = k.tenant_id and c.id = k.campaign_id where k.tenant_id = p_tenant_id and k.state = 'verified' and k.received_on between v_from and v_to and (c.campus_id = any(v_ids) or v_all or c.campus_id is null)),
      'repeat_donors', (select count(*) from (select k.donor_id from public.alu_contributions k join public.alu_campaigns c on c.tenant_id = k.tenant_id and c.id = k.campaign_id where k.tenant_id = p_tenant_id and k.state = 'verified' and (c.campus_id = any(v_ids) or v_all or c.campus_id is null) group by k.donor_id having count(distinct k.campaign_id) > 1) z),
      'verified_alumni', (select count(*) from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and a.status = 'verified' and (a.campus_id = any(v_ids) or v_all))) into v_out;
  elsif p_kind = 'achievements' then
    select coalesce(jsonb_agg(jsonb_build_object('kind', k, 'approved', n) order by k), '[]'::jsonb) into v_out from (
      select r.kind k, count(*) n from public.alu_requests r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id
       where r.tenant_id = p_tenant_id and r.status = 'approved' and r.kind in ('achievement', 'success_story', 'career_update') and (a.campus_id = any(v_ids) or v_all) and r.created_at::date between v_from and v_to group by r.kind) x;
  else
    raise exception 'unknown report' using errcode = '22023';
  end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'report.read', nullif(p->>'campus_id', '')::uuid, null, 'alu_report', null, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('kind', p_kind, 'data', v_out);
end $$;
create function public.alu_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_ids uuid[] := private.alu_rscope(p_tenant_id, p_actor_id, p); v_all boolean := nullif(p->>'campus_id', '') is null and private.alu_can(p_tenant_id, p_actor_id, null, 'report');
begin
  return jsonb_build_object(
    'alumni', jsonb_build_object('total', (select count(*) from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and (a.campus_id = any(v_ids) or v_all)),
      'verified', (select count(*) from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and a.status = 'verified' and (a.campus_id = any(v_ids) or v_all)),
      'pending_verification', (select count(*) from public.alumni_profiles a where a.tenant_id = p_tenant_id and a.merged_into is null and a.status = 'pending' and (a.campus_id = any(v_ids) or v_all))),
    'open_requests', (select count(*) from public.alu_requests r join public.alumni_profiles a on a.tenant_id = r.tenant_id and a.id = r.profile_id where r.tenant_id = p_tenant_id and r.status = 'pending' and (a.campus_id = any(v_ids) or v_all)),
    'upcoming_events', (select count(*) from public.alu_events e where e.tenant_id = p_tenant_id and e.status = 'open' and e.starts_at >= now() and (e.campus_id = any(v_ids) or v_all or e.campus_id is null)),
    'active_groups', (select count(*) from public.alu_groups g where g.tenant_id = p_tenant_id and g.status = 'active' and (g.campus_id = any(v_ids) or v_all or g.campus_id is null)),
    'campaigns_live', (select count(*) from public.alu_campaigns c where c.tenant_id = p_tenant_id and c.status = 'published' and (c.campus_id = any(v_ids) or v_all or c.campus_id is null)),
    'contributions_awaiting_confirmation', (select count(*) from public.alu_contributions k join public.alu_campaigns c on c.tenant_id = k.tenant_id and c.id = k.campaign_id where k.tenant_id = p_tenant_id and k.state = 'reported' and (c.campus_id = any(v_ids) or v_all or c.campus_id is null)));
end $$;

-- Exports are capped, audited, and never carry private contact details of people who did not agree to be contacted.
create function public.alu_export_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_c uuid := nullif(p->>'campus_id', '')::uuid; v_rows jsonb; v_n integer; v_camp uuid := nullif(p->>'campaign_id', '')::uuid; v_names boolean; c public.alu_campaigns;
begin
  if p_kind not in ('alumni', 'contributions', 'pledges') then raise exception 'unknown export' using errcode = '22023'; end if;
  if p_kind = 'alumni' then
    perform private.alu_need(p_tenant_id, p_actor_id, v_c, 'export');
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'full_name', a.full_name, 'passing_year', a.passing_year, 'programme', a.programme, 'batch', a.batch, 'campus_id', a.campus_id, 'status', a.status,
        'email', case when a.comms_consent and a.status = 'verified' then a.email end, 'phone', case when a.comms_consent and a.status = 'verified' then a.phone end) order by a.passing_year, a.full_name), '[]'::jsonb), count(*)
      into v_rows, v_n from (select * from public.alumni_profiles x where x.tenant_id = p_tenant_id and x.merged_into is null and x.membership_status in ('active', 'inactive')
        and (v_c is null or x.campus_id = v_c) and private.alu_can(p_tenant_id, p_actor_id, x.campus_id, 'export') order by x.passing_year, x.full_name limit 5000) a;
  else
    if v_camp is null then raise exception 'campaign_id is required' using errcode = '22023'; end if;
    c := private.alu_camp(p_tenant_id, v_camp);
    perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'export'); perform private.alu_need(p_tenant_id, p_actor_id, c.campus_id, 'contributions');
    v_names := private.alu_can(p_tenant_id, p_actor_id, c.campus_id, 'donors');
    if p_kind = 'contributions' then
      select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'amount_paise', k.amount_paise, 'method', k.method, 'reference', k.reference, 'received_on', k.received_on, 'state', k.state,
          'donor', case when v_names and not k.anonymous then coalesce(a.full_name, d.org_name) else 'Anonymous' end) order by k.received_on, k.id), '[]'::jsonb), count(*) into v_rows, v_n
        from (select * from public.alu_contributions where tenant_id = p_tenant_id and campaign_id = c.id order by received_on, id limit 5000) k
          join public.alu_donors d on d.tenant_id = k.tenant_id and d.id = k.donor_id left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id;
    else
      select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'amount_paise', x.amount_paise, 'frequency', x.frequency, 'installments', x.installments, 'status', x.status,
          'donor', case when v_names and not x.anonymous then coalesce(a.full_name, d.org_name) else 'Anonymous' end) order by x.created_at, x.id), '[]'::jsonb), count(*) into v_rows, v_n
        from (select * from public.alu_pledges where tenant_id = p_tenant_id and campaign_id = c.id order by created_at, id limit 5000) x
          join public.alu_donors d on d.tenant_id = x.tenant_id and d.id = x.donor_id left join public.alumni_profiles a on a.tenant_id = d.tenant_id and a.id = d.profile_id;
    end if;
  end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'export.' || p_kind, v_c, null, 'alu_export', v_camp, jsonb_build_object('rows', v_n));
  return jsonb_build_object('kind', p_kind, 'row_count', v_n, 'truncated', v_n >= 5000, 'rows', v_rows,
    'note', case when p_kind = 'alumni' then 'Email and phone appear only for verified alumni who agreed to be contacted.' else 'Amounts marked pledged are commitments; only state=verified contributions count as received.' end);
end $$;

-- ===========================================================================
-- 17. Audit view and the daily sweep
-- ===========================================================================
create function public.alu_audit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 100), 1), 500); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.alu_any(p_tenant_id, p_actor_id, 'audit') then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.alu_log(p_tenant_id, p_actor_id, 'audit.read', null, null, 'alu_audit', null, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'occurred_at', a.occurred_at, 'action', a.action, 'actor_user_id', a.actor_user_id, 'actor_role', a.actor_role, 'campus_id', a.campus_id,
      'profile_id', a.profile_id, 'ref_type', a.ref_type, 'ref_id', a.ref_id, 'meta', a.meta) order by a.occurred_at desc, a.id)
    from (select * from public.alu_audit x where x.tenant_id = p_tenant_id and (nullif(p->>'action', '') is null or x.action like (p->>'action') || '%')
            and (nullif(p->>'profile_id', '') is null or x.profile_id = (p->>'profile_id')::uuid) and private.alu_can(p_tenant_id, p_actor_id, x.campus_id, 'audit')
          order by x.occurred_at desc, x.id limit v_limit offset v_off) a), '[]'::jsonb);
end $$;
-- Run by the daily job with the service role. It touches only time-based states and has no actor.
create function private.alu_sweep_tenant(p_tenant_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_c integer; v_m integer; v_o integer; v_e integer;
begin
  with u as (update public.alu_campaigns set status = 'closed', decision_note = 'ended', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and status = 'published' and ends_on < private.alu_today() returning 1) select count(*) into v_c from u;
  with u as (update public.alu_mentorships set status = 'expired', updated_at = now() where tenant_id = p_tenant_id and status = 'requested' and created_at < now() - interval '30 days' returning 1) select count(*) into v_m from u;
  with u as (update public.alu_opportunities set status = 'closed' where tenant_id = p_tenant_id and status = 'open' and coalesce(ends_on, starts_on) < private.alu_today() returning 1) select count(*) into v_o from u;
  with u as (update public.alu_events set status = 'completed', updated_at = now() where tenant_id = p_tenant_id and status in ('open', 'closed') and coalesce(ends_at, starts_at) < now() returning 1) select count(*) into v_e from u;
  if v_c + v_m + v_o + v_e > 0 then perform private.alu_log(p_tenant_id, null, 'sweep.run', null, null, 'alu_sweep', null, jsonb_build_object('campaigns_closed', v_c, 'mentorships_expired', v_m, 'opportunities_closed', v_o, 'events_completed', v_e)); end if;
  return jsonb_build_object('campaigns_closed', v_c, 'mentorships_expired', v_m, 'opportunities_closed', v_o, 'events_completed', v_e);
end $$;

create function public.alu_sweep_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; r jsonb; v_c integer := 0; v_m integer := 0; v_o integer := 0; v_e integer := 0;
begin
  for t in select id from public.tenants loop
    r := private.alu_sweep_tenant(t.id);
    v_c := v_c + (r->>'campaigns_closed')::integer; v_m := v_m + (r->>'mentorships_expired')::integer; v_o := v_o + (r->>'opportunities_closed')::integer; v_e := v_e + (r->>'events_completed')::integer;
  end loop;
  return jsonb_build_object('campaigns_closed', v_c, 'mentorships_expired', v_m, 'opportunities_closed', v_o, 'events_completed', v_e);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.alu_immutable() from public, anon, authenticated;
grant execute on function private.alu_immutable() to service_role;
revoke all on function private.alu_no_truncate() from public, anon, authenticated;
grant execute on function private.alu_no_truncate() to service_role;
revoke all on function private.alu_money_guard() from public, anon, authenticated;
grant execute on function private.alu_money_guard() to service_role;
revoke all on function private.alu_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.alu_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.alu_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_is_admin(uuid,uuid) to service_role;
revoke all on function private.alu_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.alu_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.alu_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.alu_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.alu_any(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.alu_any(uuid,uuid,text) to service_role;
revoke all on function private.alu_idem(text) from public, anon, authenticated;
grant execute on function private.alu_idem(text) to service_role;
revoke all on function private.alu_denied(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.alu_denied(uuid,uuid,uuid,text,uuid,text) to service_role;
revoke all on function private.alu_emit(uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function private.alu_emit(uuid,text,jsonb,text) to service_role;
revoke all on function private.alu_today() from public, anon, authenticated;
grant execute on function private.alu_today() to service_role;
revoke all on function private.alu_prof(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_prof(uuid,uuid) to service_role;
revoke all on function private.alu_prof_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.alu_prof_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.alu_me(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.alu_me(uuid,uuid,boolean) to service_role;
revoke all on function private.alu_attended(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_attended(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_clean_contact(public.alumni_profiles) from public, anon, authenticated;
grant execute on function private.alu_clean_contact(public.alumni_profiles) to service_role;
revoke all on function private.alu_pj(public.alumni_profiles,text) from public, anon, authenticated;
grant execute on function private.alu_pj(public.alumni_profiles,text) to service_role;
revoke all on function public.alu_staff_assign_v1(uuid,uuid,uuid,text,uuid,date) from public, anon, authenticated;
grant execute on function public.alu_staff_assign_v1(uuid,uuid,uuid,text,uuid,date) to service_role;
revoke all on function public.alu_staff_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_staff_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_staff_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_staff_list_v1(uuid,uuid) to service_role;
revoke all on function public.alu_profile_from_student_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_profile_from_student_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_dupes(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_dupes(uuid,uuid) to service_role;
revoke all on function public.alu_profile_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_profile_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_profile_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.alu_profile_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.alu_profile_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_profile_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_profiles_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_profiles_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_profile_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.alu_profile_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.alu_profile_link_user_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_profile_link_user_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.alu_profile_duplicates_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_profile_duplicates_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_attendance_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_attendance_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_profile_merge_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_profile_merge_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.alu_profile_archive_v1(uuid,uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.alu_profile_archive_v1(uuid,uuid,uuid,text,boolean) to service_role;
revoke all on function public.alu_profile_restore_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_profile_restore_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_me_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_me_v1(uuid,uuid) to service_role;
revoke all on function public.alu_me_update_v1(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.alu_me_update_v1(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.alu_me_privacy_set_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_me_privacy_set_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_request_submit_v1(uuid,uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.alu_request_submit_v1(uuid,uuid,text,jsonb,text) to service_role;
revoke all on function public.alu_request_withdraw_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_request_withdraw_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_requests_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_requests_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_request_decide_v1(uuid,uuid,uuid,boolean,text,boolean) from public, anon, authenticated;
grant execute on function public.alu_request_decide_v1(uuid,uuid,uuid,boolean,text,boolean) to service_role;
revoke all on function public.alu_stories_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_stories_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_me_history_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_me_history_v1(uuid,uuid) to service_role;
revoke all on function public.alu_directory_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_directory_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_group_role(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_group_role(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_grp(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_grp(uuid,uuid) to service_role;
revoke all on function public.alu_group_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_group_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_groups_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_groups_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_group_join_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_group_join_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_group_leave_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_group_leave_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_group_mod(uuid,uuid,public.alu_groups,boolean) from public, anon, authenticated;
grant execute on function private.alu_group_mod(uuid,uuid,public.alu_groups,boolean) to service_role;
revoke all on function public.alu_group_member_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.alu_group_member_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.alu_group_member_set_v1(uuid,uuid,uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.alu_group_member_set_v1(uuid,uuid,uuid,uuid,text,boolean) to service_role;
revoke all on function public.alu_group_members_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_group_members_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_norm_topics(jsonb) from public, anon, authenticated;
grant execute on function private.alu_norm_topics(jsonb) to service_role;
revoke all on function public.alu_mentoring_set_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_mentoring_set_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_mentoring_candidates_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_mentoring_candidates_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_mship(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_mship(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_mentorship_request_v1(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.alu_mentorship_request_v1(uuid,uuid,uuid,text,text,text) to service_role;
revoke all on function public.alu_mentorship_respond_v1(uuid,uuid,uuid,boolean,boolean) from public, anon, authenticated;
grant execute on function public.alu_mentorship_respond_v1(uuid,uuid,uuid,boolean,boolean) to service_role;
revoke all on function public.alu_mentorship_end_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_mentorship_end_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.alu_mentorship_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_mentorship_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_mentor_session_log_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_mentor_session_log_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_mentorships_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_mentorships_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_opportunity_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_opportunity_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_opportunities_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_opportunities_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_signup_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_signup_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.alu_signup_withdraw_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_signup_withdraw_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_signup_decide_v1(uuid,uuid,uuid,text,numeric) from public, anon, authenticated;
grant execute on function public.alu_signup_decide_v1(uuid,uuid,uuid,text,numeric) to service_role;
revoke all on function public.alu_signups_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_signups_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_seats(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_seats(uuid,uuid) to service_role;
revoke all on function private.alu_promote(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_promote(uuid,uuid) to service_role;
revoke all on function public.alu_event_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_event_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_event_propose_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_event_propose_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_event_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.alu_event_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.alu_event_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.alu_event_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.alu_events_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_events_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_rsvp_v1(uuid,uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.alu_rsvp_v1(uuid,uuid,uuid,jsonb,text) to service_role;
revoke all on function public.alu_rsvp_cancel_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_rsvp_cancel_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_rsvps_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_rsvps_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_attend_mark_v1(uuid,uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.alu_attend_mark_v1(uuid,uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.alu_camp(uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_camp(uuid,uuid) to service_role;
revoke all on function private.alu_progress(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.alu_progress(uuid,uuid,boolean) to service_role;
revoke all on function private.alu_campaign_json(public.alu_campaigns) from public, anon, authenticated;
grant execute on function private.alu_campaign_json(public.alu_campaigns) to service_role;
revoke all on function public.alu_campaign_save_v1(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.alu_campaign_save_v1(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.alu_campaign_submit_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_campaign_submit_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_campaign_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.alu_campaign_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.alu_campaign_publish_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_campaign_publish_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_campaign_close_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.alu_campaign_close_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.alu_campaigns_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_campaigns_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_campaign_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_campaign_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.alu_donor_of(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.alu_donor_of(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_donor_set_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_donor_set_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_donor_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_donor_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_donors_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_donors_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_pledge_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_pledge_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_pledge_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_pledge_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.alu_pledges_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_pledges_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_contribution_record_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_contribution_record_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_contribution_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.alu_contribution_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.alu_contribution_reverse_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_contribution_reverse_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.alu_contributions_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_contributions_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_doc_scope(uuid,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function private.alu_doc_scope(uuid,uuid,text,uuid,boolean) to service_role;
revoke all on function public.alu_document_link_v1(uuid,uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.alu_document_link_v1(uuid,uuid,text,uuid,uuid,text) to service_role;
revoke all on function public.alu_document_unlink_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.alu_document_unlink_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.alu_documents_v1(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.alu_documents_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.alu_announce_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_announce_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_rscope(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.alu_rscope(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_report_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.alu_report_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.alu_dashboard_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_dashboard_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.alu_export_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.alu_export_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.alu_audit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.alu_audit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.alu_sweep_tenant(uuid) from public, anon, authenticated;
grant execute on function private.alu_sweep_tenant(uuid) to service_role;
revoke all on function public.alu_sweep_v1() from public, anon, authenticated;
grant execute on function public.alu_sweep_v1() to service_role;
