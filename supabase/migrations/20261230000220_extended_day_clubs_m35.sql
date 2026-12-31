-- Module 35: Extended Day & Clubs.
--
-- Ownership boundaries:
--   * M35 owns: extended-day programmes (before/after school, holiday, enrichment, club-extended),
--     programme versions, M24 club operational links, enrolments with concurrency-safe capacity & waitlists,
--     recurring/one-time session instances, instructor/supervisor assignments & supervision ratios,
--     separate M35 session attendance & check-in/check-out (never overwrites M8 school attendance),
--     guardian pickup authorisations & immutable pickup verification handovers, M11 billing bridges,
--     M18 programme notifications, and immutable audit logging.
--   * M24 remains the sole owner of school_clubs, school_houses, and school_events.
--   * M3/M4/M19 remain the sole owners of students, guardians, student_guardians, and family_ok.
--   * M11 remains the sole owner of fee collection and invoices (no second payment processor).
--   * M34 remains the sole owner of student support & safeguarding (zero diagnosis/safeguarding copied).

-- ============================================================================
-- 1. TABLES (13 tenant-scoped tables, RLS enabled & forced, service_role only)
-- ============================================================================

create table public.ext_duties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in (
    'coordinator', 'programme_manager', 'instructor', 'supervisor',
    'reception_pickup', 'finance_viewer', 'auditor'
  )),
  campus_id uuid,
  status text not null default 'active' check (status in ('active', 'ended')),
  granted_by uuid not null,
  ended_by uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check ((status = 'ended') = (ended_at is not null))
);
create unique index ext_duties_live_uq on public.ext_duties (
  tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where status = 'active';
create index ext_duties_tenant_idx on public.ext_duties (tenant_id, status, role);

create table public.ext_programmes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid not null,
  club_id uuid,
  facility_location_id uuid,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$'),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  category text not null check (category in (
    'before_school', 'after_school', 'club_extended', 'holiday', 'enrichment', 'special_period'
  )),
  schedule_kind text not null default 'recurring' check (schedule_kind in ('recurring', 'one_time')),
  description text check (description is null or char_length(description) <= 2000),
  schedule_summary text check (schedule_summary is null or char_length(schedule_summary) <= 300),
  venue_label text check (venue_label is null or char_length(venue_label) <= 160),
  min_grade integer check (min_grade is null or min_grade between 0 and 12),
  max_grade integer check (max_grade is null or max_grade between 0 and 12),
  starts_on date not null,
  ends_on date not null,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  capacity integer not null check (capacity between 1 and 2000),
  waitlist_enabled boolean not null default true,
  allow_overlap boolean not null default false,
  min_staff_ratio integer not null default 15 check (min_staff_ratio between 1 and 100),
  fee_amount_paise bigint not null default 0 check (fee_amount_paise between 0 and 1000000000),
  billing_cadence text not null default 'free' check (billing_cadence in ('free', 'one_time', 'monthly', 'term')),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, code),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, club_id) references public.school_clubs (tenant_id, id) on delete set null,
  foreign key (tenant_id, facility_location_id) references public.fac_locations (tenant_id, id) on delete set null,
  check (ends_on >= starts_on),
  check (min_grade is null or max_grade is null or max_grade >= min_grade),
  check (registration_opens_at is null or registration_closes_at is null or registration_closes_at >= registration_opens_at)
);
create index ext_programmes_tenant_idx on public.ext_programmes (tenant_id, campus_id, status, category);

create table public.ext_programme_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  programme_id uuid not null,
  version_no integer not null check (version_no >= 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  change_note text check (change_note is null or char_length(change_note) <= 300),
  changed_by uuid not null,
  changed_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, programme_id, version_no),
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade
);
create index ext_programme_versions_tenant_idx on public.ext_programme_versions (tenant_id, programme_id, version_no desc);

create table public.ext_club_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  club_id uuid not null,
  programme_id uuid not null,
  campus_id uuid not null,
  lead_instructor_user_id uuid,
  recurrence_rule text check (recurrence_rule is null or char_length(recurrence_rule) <= 200),
  status text not null default 'active' check (status in ('active', 'ended')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, club_id) references public.school_clubs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index ext_club_links_live_uq on public.ext_club_links (tenant_id, club_id, programme_id) where status = 'active';
create index ext_club_links_tenant_idx on public.ext_club_links (tenant_id, campus_id, status);

create table public.ext_enrolments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  programme_id uuid not null,
  student_id uuid not null,
  campus_id uuid not null,
  status text not null default 'pending_approval' check (status in (
    'pending_approval', 'active', 'waitlisted', 'transferred', 'cancelled', 'withdrawn', 'completed'
  )),
  initiated_by_role text not null default 'staff' check (initiated_by_role in ('staff', 'guardian')),
  waitlist_position integer check (waitlist_position is null or waitlist_position >= 1),
  transferred_from_id uuid,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  notes text check (notes is null or char_length(notes) <= 500),
  requested_by uuid not null,
  approved_by uuid,
  approved_at timestamptz,
  ended_reason text check (ended_reason is null or char_length(ended_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index ext_enrolments_live_uq on public.ext_enrolments (tenant_id, programme_id, student_id)
  where status in ('pending_approval', 'active', 'waitlisted');
create index ext_enrolments_tenant_idx on public.ext_enrolments (tenant_id, programme_id, status, waitlist_position);
create index ext_enrolments_student_idx on public.ext_enrolments (tenant_id, student_id, status);

create table public.ext_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  programme_id uuid not null,
  club_id uuid,
  campus_id uuid not null,
  facility_location_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  session_date date not null,
  starts_at time not null,
  ends_at time not null,
  venue_label text check (venue_label is null or char_length(venue_label) <= 160),
  capacity integer not null check (capacity between 1 and 2000),
  min_staff_required integer not null default 1 check (min_staff_required between 1 and 50),
  status text not null default 'scheduled' check (status in (
    'scheduled', 'in_progress', 'completed', 'cancelled', 'rescheduled'
  )),
  operational_notes text check (operational_notes is null or char_length(operational_notes) <= 1000),
  reschedule_reason text check (reschedule_reason is null or char_length(reschedule_reason) <= 300),
  version integer not null default 1 check (version >= 1),
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, club_id) references public.school_clubs (tenant_id, id) on delete set null,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, facility_location_id) references public.fac_locations (tenant_id, id) on delete set null,
  check (ends_at > starts_at)
);
create index ext_sessions_tenant_idx on public.ext_sessions (tenant_id, campus_id, session_date, status);
create index ext_sessions_prog_idx on public.ext_sessions (tenant_id, programme_id, session_date);

create table public.ext_staff_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  programme_id uuid not null,
  session_id uuid,
  campus_id uuid not null,
  staff_user_id uuid not null,
  role text not null check (role in ('instructor', 'supervisor', 'assistant', 'coordinator', 'substitute')),
  is_substitute boolean not null default false,
  availability_note text check (availability_note is null or char_length(availability_note) <= 240),
  status text not null default 'active' check (status in ('active', 'ended')),
  assigned_by uuid not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, session_id) references public.ext_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index ext_staff_assign_live_uq on public.ext_staff_assignments (
  tenant_id, programme_id, coalesce(session_id, '00000000-0000-0000-0000-000000000000'::uuid), staff_user_id, role
) where status = 'active';
create index ext_staff_assign_tenant_idx on public.ext_staff_assignments (tenant_id, programme_id, session_id, status);

create table public.ext_pickup_authorisations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null,
  campus_id uuid not null,
  guardian_id uuid,
  auth_type text not null check (auth_type in ('guardian_default', 'guardian_delegate', 'time_bound', 'early_departure')),
  person_name text not null check (char_length(btrim(person_name)) between 2 and 120),
  person_phone text check (person_phone is null or person_phone ~ '^\+91[6-9][0-9]{9}$'),
  relationship text not null check (char_length(btrim(relationship)) between 2 and 60),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  instructions text check (instructions is null or char_length(instructions) <= 500),
  restricted boolean not null default false,
  restriction_note text check (restriction_note is null or char_length(restriction_note) <= 400),
  status text not null default 'active' check (status in ('active', 'revoked', 'expired')),
  granted_by_user_id uuid not null,
  revoked_by_user_id uuid,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete set null,
  check (valid_until is null or valid_until >= valid_from)
);
create index ext_pickup_auth_tenant_idx on public.ext_pickup_authorisations (tenant_id, student_id, status, restricted);

create table public.ext_attendance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_id uuid not null,
  programme_id uuid not null,
  student_id uuid not null,
  campus_id uuid not null,
  status text not null default 'expected' check (status in (
    'expected', 'present', 'late', 'absent', 'early_departure', 'checked_out'
  )),
  checked_in_at timestamptz,
  checked_in_by uuid,
  checked_out_at timestamptz,
  checked_out_by uuid,
  checkin_idempotency_key text check (checkin_idempotency_key is null or char_length(checkin_idempotency_key) between 8 and 100),
  checkout_idempotency_key text check (checkout_idempotency_key is null or char_length(checkout_idempotency_key) between 8 and 100),
  correction_reason text check (correction_reason is null or char_length(correction_reason) <= 300),
  corrected_by uuid,
  corrected_at timestamptz,
  notes text check (notes is null or char_length(notes) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, session_id, student_id),
  foreign key (tenant_id, session_id) references public.ext_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index ext_attendance_checkin_idem_uq on public.ext_attendance (tenant_id, checkin_idempotency_key) where checkin_idempotency_key is not null;
create unique index ext_attendance_checkout_idem_uq on public.ext_attendance (tenant_id, checkout_idempotency_key) where checkout_idempotency_key is not null;
create index ext_attendance_tenant_idx on public.ext_attendance (tenant_id, session_id, status);

create table public.ext_pickup_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  attendance_id uuid not null,
  session_id uuid not null,
  student_id uuid not null,
  campus_id uuid not null,
  authorisation_id uuid,
  guardian_id uuid,
  picked_up_by_name text not null check (char_length(btrim(picked_up_by_name)) between 2 and 120),
  verification_method text not null check (verification_method in (
    'guardian_id_check', 'photo_id', 'otp_code', 'reception_handover'
  )),
  id_last4 text check (id_last4 is null or id_last4 ~ '^[A-Za-z0-9]{2,8}$'),
  reception_handover_id uuid,
  early_departure boolean not null default false,
  verified_by uuid not null,
  notes text check (notes is null or char_length(notes) <= 400),
  occurred_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  foreign key (tenant_id, attendance_id) references public.ext_attendance (tenant_id, id) on delete cascade,
  foreign key (tenant_id, session_id) references public.ext_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, authorisation_id) references public.ext_pickup_authorisations (tenant_id, id) on delete set null,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete set null
);
create index ext_pickup_events_tenant_idx on public.ext_pickup_events (tenant_id, student_id, occurred_at desc);

create table public.ext_billing_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  enrolment_id uuid not null,
  programme_id uuid not null,
  student_id uuid not null,
  campus_id uuid not null,
  m11_invoice_id uuid,
  gross_paise bigint not null check (gross_paise between 0 and 1000000000),
  discount_paise bigint not null default 0 check (discount_paise between 0 and 1000000000),
  net_paise bigint not null check (net_paise between 0 and 1000000000),
  concession_reason text check (concession_reason is null or char_length(concession_reason) <= 300),
  billing_status text not null default 'unbilled' check (billing_status in (
    'unbilled', 'invoiced', 'paid_confirmed', 'refund_requested', 'refund_approved', 'refund_rejected', 'refund_completed', 'waived'
  )),
  refund_reason text check (refund_reason is null or char_length(refund_reason) <= 300),
  refund_requested_by uuid,
  refund_approved_by uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, enrolment_id) references public.ext_enrolments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check (discount_paise <= gross_paise),
  check (net_paise = gross_paise - discount_paise),
  check (refund_approved_by is null or refund_approved_by <> refund_requested_by)
);
create index ext_billing_tenant_idx on public.ext_billing_records (tenant_id, campus_id, billing_status);

create table public.ext_notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  programme_id uuid,
  session_id uuid,
  campus_id uuid not null,
  kind text not null check (kind in (
    'enrolment_confirmed', 'programme_reminder', 'session_cancelled',
    'schedule_changed', 'pickup_update', 'announcement'
  )),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  body text not null check (char_length(btrim(body)) between 2 and 1200),
  delivery_status text not null default 'queued' check (delivery_status in ('queued', 'delivered', 'failed')),
  queued_recipients integer not null default 0 check (queued_recipients >= 0),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id) references public.ext_programmes (tenant_id, id) on delete set null,
  foreign key (tenant_id, session_id) references public.ext_sessions (tenant_id, id) on delete set null,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create index ext_notifications_tenant_idx on public.ext_notifications (tenant_id, campus_id, created_at desc);

create table public.ext_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  action text not null check (char_length(action) between 3 and 80),
  actor_user_id uuid,
  campus_id uuid,
  student_id uuid,
  ref_type text,
  ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 2000)
);
create index ext_audit_tenant_idx on public.ext_audit (tenant_id, occurred_at desc);
create index ext_audit_student_idx on public.ext_audit (tenant_id, student_id, occurred_at desc);

-- ============================================================================
-- 2. RLS, GRANTS & APPEND-ONLY TRIGGERS
-- ============================================================================

alter table public.ext_duties enable row level security;
alter table public.ext_duties force row level security;
revoke all on public.ext_duties from public, anon, authenticated;
grant select, insert, update, delete on public.ext_duties to service_role;
alter table public.ext_programmes enable row level security;
alter table public.ext_programmes force row level security;
revoke all on public.ext_programmes from public, anon, authenticated;
grant select, insert, update, delete on public.ext_programmes to service_role;
alter table public.ext_programme_versions enable row level security;
alter table public.ext_programme_versions force row level security;
revoke all on public.ext_programme_versions from public, anon, authenticated;
grant select, insert, update, delete on public.ext_programme_versions to service_role;
alter table public.ext_club_links enable row level security;
alter table public.ext_club_links force row level security;
revoke all on public.ext_club_links from public, anon, authenticated;
grant select, insert, update, delete on public.ext_club_links to service_role;
alter table public.ext_enrolments enable row level security;
alter table public.ext_enrolments force row level security;
revoke all on public.ext_enrolments from public, anon, authenticated;
grant select, insert, update, delete on public.ext_enrolments to service_role;
alter table public.ext_sessions enable row level security;
alter table public.ext_sessions force row level security;
revoke all on public.ext_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.ext_sessions to service_role;
alter table public.ext_staff_assignments enable row level security;
alter table public.ext_staff_assignments force row level security;
revoke all on public.ext_staff_assignments from public, anon, authenticated;
grant select, insert, update, delete on public.ext_staff_assignments to service_role;
alter table public.ext_pickup_authorisations enable row level security;
alter table public.ext_pickup_authorisations force row level security;
revoke all on public.ext_pickup_authorisations from public, anon, authenticated;
grant select, insert, update, delete on public.ext_pickup_authorisations to service_role;
alter table public.ext_attendance enable row level security;
alter table public.ext_attendance force row level security;
revoke all on public.ext_attendance from public, anon, authenticated;
grant select, insert, update, delete on public.ext_attendance to service_role;
alter table public.ext_pickup_events enable row level security;
alter table public.ext_pickup_events force row level security;
revoke all on public.ext_pickup_events from public, anon, authenticated;
grant select, insert, update, delete on public.ext_pickup_events to service_role;
alter table public.ext_billing_records enable row level security;
alter table public.ext_billing_records force row level security;
revoke all on public.ext_billing_records from public, anon, authenticated;
grant select, insert, update, delete on public.ext_billing_records to service_role;
alter table public.ext_notifications enable row level security;
alter table public.ext_notifications force row level security;
revoke all on public.ext_notifications from public, anon, authenticated;
grant select, insert, update, delete on public.ext_notifications to service_role;
alter table public.ext_audit enable row level security;
alter table public.ext_audit force row level security;
revoke all on public.ext_audit from public, anon, authenticated;
grant select, insert, update, delete on public.ext_audit to service_role;

-- Explicit revokes on append-only tables
revoke update, delete, truncate on public.ext_audit from service_role;
revoke update, delete, truncate on public.ext_pickup_events from service_role;
revoke update, delete, truncate on public.ext_programme_versions from service_role;

create function private.ext_append_only_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'append-only table cannot be modified or truncated' using errcode = '42501';
end $$;

create trigger ext_audit_no_mut before update or delete or truncate on public.ext_audit
  for each statement execute function private.ext_append_only_guard();
create trigger ext_pickup_events_no_mut before update or delete or truncate on public.ext_pickup_events
  for each statement execute function private.ext_append_only_guard();
create trigger ext_programme_versions_no_mut before update or delete or truncate on public.ext_programme_versions
  for each statement execute function private.ext_append_only_guard();

-- ============================================================================
-- 3. PRIVATE AUTHORISATION & OPERATIONAL HELPERS
-- ============================================================================

create function private.ext_role(p_tenant uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m
  where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active'
  limit 1
$$;

create function private.ext_is_admin(p_tenant uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active'
      and m.role::text in ('super_admin', 'principal')
  )
$$;

create function private.ext_is_staff(p_tenant uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.ext_role(p_tenant, p_user) not in ('parent', 'student', 'alumni'), false)
$$;

create function private.ext_covers(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;

create function private.ext_has_duty(p_tenant uuid, p_user uuid, p_roles text[], p_campus uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.ext_is_staff(p_tenant, p_user) and (
    (private.ext_is_admin(p_tenant, p_user) and private.ext_covers(p_tenant, p_user, p_campus))
    or exists (
      select 1 from public.ext_duties d
      where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active'
        and d.role = any (p_roles)
        and (d.campus_id is null or d.campus_id = p_campus)
    )
  )
$$;

create function private.ext_log(
  p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_student uuid,
  p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb
) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.ext_audit (tenant_id, action, actor_user_id, campus_id, student_id, ref_type, ref_id, meta)
  values (p_tenant, p_action, p_actor, p_campus, p_student, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;

create function private.ext_denied(
  p_tenant uuid, p_actor uuid, p_campus uuid, p_ref_type text, p_ref uuid, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.ext_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, null, p_ref_type, p_ref, '{}'::jsonb);
  return jsonb_build_object('denied', p_reason);
end $$;

create function private.ext_emit(p_tenant uuid, p_type text, p_payload jsonb, p_key text) returns void
language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, p_payload, left(p_key, 200))
$$;

create function private.ext_notify_guardians(p_tenant uuid, p_student uuid, p_title text, p_body text) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; g record;
begin
  for g in
    select distinct gu.user_id
    from public.student_guardians sg
    join public.guardians gu on gu.tenant_id = sg.tenant_id and gu.id = sg.guardian_id
    where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.receives_alerts and gu.user_id is not null
  loop
    if private.family_ok(p_tenant, g.user_id, p_student, 'communications') then
      perform private.notify(p_tenant, g.user_id, 'system', p_title, p_body, null);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create function private.ext_student_exists(p_tenant uuid, p_student uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.students s
    where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null
  ) then
    raise exception 'student not found' using errcode = 'P0404';
  end if;
end $$;

-- ============================================================================
-- 4. PUBLIC RPC FUNCTIONS (ext_*_v1, service_role only)
-- ============================================================================

-- 4.1 Duties & Access
create function public.ext_duty_assign_v1(
  p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.ext_is_admin(p_tenant_id, p_actor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.ext_is_staff(p_tenant_id, p_user_id) then
    raise exception 'duties can only be assigned to active staff' using errcode = '22023';
  end if;
  if p_campus_id is not null and not private.ext_covers(p_tenant_id, p_actor_id, p_campus_id) then
    raise exception 'campus outside actor scope' using errcode = '42501';
  end if;
  insert into public.ext_duties (tenant_id, user_id, role, campus_id, granted_by)
  values (p_tenant_id, p_user_id, p_role, p_campus_id, p_actor_id)
  returning id into v_id;

  perform private.ext_log(p_tenant_id, p_actor_id, 'duty.assigned', p_campus_id, null, 'ext_duty', v_id, jsonb_build_object('user_id', p_user_id, 'role', p_role));
  return jsonb_build_object('id', v_id, 'user_id', p_user_id, 'role', p_role, 'campus_id', p_campus_id, 'status', 'active');
end $$;

create function public.ext_duty_end_v1(p_tenant_id uuid, p_actor_id uuid, p_duty_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_duties;
begin
  if not private.ext_is_admin(p_tenant_id, p_actor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.ext_duties
  set status = 'ended', ended_by = p_actor_id, ended_at = now()
  where tenant_id = p_tenant_id and id = p_duty_id and status = 'active'
  returning * into v_row;
  if v_row.id is null then raise exception 'duty not found' using errcode = 'P0404'; end if;
  perform private.ext_log(p_tenant_id, p_actor_id, 'duty.ended', v_row.campus_id, null, 'ext_duty', v_row.id, jsonb_build_object('role', v_row.role));
  return jsonb_build_object('id', v_row.id, 'status', 'ended');
end $$;

create function public.ext_duty_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'user_id', d.user_id, 'role', d.role, 'campus_id', d.campus_id,
      'status', d.status, 'created_at', d.created_at
    ) order by d.created_at desc)
    from public.ext_duties d
    where d.tenant_id = p_tenant_id and d.status = 'active'
  ), '[]'::jsonb);
end $$;

create function public.ext_my_access_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.ext_role(p_tenant_id, p_actor_id);
begin
  return jsonb_build_object(
    'membership_role', v_role,
    'is_admin', private.ext_is_admin(p_tenant_id, p_actor_id),
    'duties', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'role', d.role, 'campus_id', d.campus_id))
      from public.ext_duties d
      where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.status = 'active'
    ), '[]'::jsonb)
  );
end $$;

-- 4.2 Programmes & Club Links
create function public.ext_programme_save_v1(
  p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_campus uuid := (p->>'campus_id')::uuid;
  v_row public.ext_programmes;
begin
  if v_campus is null then raise exception 'campus_id is required' using errcode = '22023'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_campus) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.ext_covers(p_tenant_id, p_actor_id, v_campus) then
    raise exception 'campus outside scope' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.ext_programmes (
      tenant_id, campus_id, club_id, facility_location_id, code, title, category, schedule_kind,
      description, schedule_summary, venue_label, min_grade, max_grade, starts_on, ends_on,
      registration_opens_at, registration_closes_at, capacity, waitlist_enabled, allow_overlap,
      min_staff_ratio, fee_amount_paise, billing_cadence, created_by, updated_by
    ) values (
      p_tenant_id, v_campus, nullif(p->>'club_id', '')::uuid, nullif(p->>'facility_location_id', '')::uuid,
      p->>'code', p->>'title', p->>'category', coalesce(p->>'schedule_kind', 'recurring'),
      p->>'description', p->>'schedule_summary', p->>'venue_label',
      nullif(p->>'min_grade', '')::integer, nullif(p->>'max_grade', '')::integer,
      (p->>'starts_on')::date, (p->>'ends_on')::date,
      nullif(p->>'registration_opens_at', '')::timestamptz, nullif(p->>'registration_closes_at', '')::timestamptz,
      (p->>'capacity')::integer, coalesce((p->>'waitlist_enabled')::boolean, true),
      coalesce((p->>'allow_overlap')::boolean, false),
      coalesce((p->>'min_staff_ratio')::integer, 15),
      coalesce((p->>'fee_amount_paise')::bigint, 0),
      coalesce(p->>'billing_cadence', 'free'),
      p_actor_id, p_actor_id
    ) returning * into v_row;
  else
    select * into v_row from public.ext_programmes where tenant_id = p_tenant_id and id = v_id for update;
    if v_row.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
    if p_expected_version is not null and v_row.version <> p_expected_version then
      raise exception 'stale version' using errcode = 'P0409';
    end if;
    update public.ext_programmes set
      title = coalesce(p->>'title', title),
      category = coalesce(p->>'category', category),
      schedule_kind = coalesce(p->>'schedule_kind', schedule_kind),
      description = coalesce(p->>'description', description),
      schedule_summary = coalesce(p->>'schedule_summary', schedule_summary),
      venue_label = coalesce(p->>'venue_label', venue_label),
      club_id = coalesce(nullif(p->>'club_id', '')::uuid, club_id),
      facility_location_id = coalesce(nullif(p->>'facility_location_id', '')::uuid, facility_location_id),
      capacity = coalesce(nullif(p->>'capacity', '')::integer, capacity),
      min_staff_ratio = coalesce(nullif(p->>'min_staff_ratio', '')::integer, min_staff_ratio),
      fee_amount_paise = coalesce(nullif(p->>'fee_amount_paise', '')::bigint, fee_amount_paise),
      billing_cadence = coalesce(p->>'billing_cadence', billing_cadence),
      version = version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where tenant_id = p_tenant_id and id = v_id
    returning * into v_row;
  end if;

  insert into public.ext_programme_versions (tenant_id, programme_id, version_no, snapshot, change_note, changed_by)
  values (p_tenant_id, v_row.id, v_row.version, to_jsonb(v_row), p->>'change_note', p_actor_id);

  perform private.ext_log(p_tenant_id, p_actor_id, 'programme.saved', v_row.campus_id, null, 'ext_programme', v_row.id, jsonb_build_object('version', v_row.version));
  return to_jsonb(v_row);
end $$;

create function public.ext_programme_status_v1(
  p_tenant_id uuid, p_actor_id uuid, p_programme_id uuid, p_status text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_programmes;
begin
  select * into v_row from public.ext_programmes where tenant_id = p_tenant_id and id = p_programme_id for update;
  if v_row.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.ext_programmes
  set status = p_status, version = version + 1, updated_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_programme_id
  returning * into v_row;

  insert into public.ext_programme_versions (tenant_id, programme_id, version_no, snapshot, change_note, changed_by)
  values (p_tenant_id, v_row.id, v_row.version, to_jsonb(v_row), 'Status changed to ' || p_status, p_actor_id);
  perform private.ext_log(p_tenant_id, p_actor_id, 'programme.status_changed', v_row.campus_id, null, 'ext_programme', v_row.id, jsonb_build_object('status', p_status));
  perform private.ext_emit(p_tenant_id, 'extended_day.programme.' || p_status, jsonb_build_object('programme_id', v_row.id, 'campus_id', v_row.campus_id), 'ext:prog:' || v_row.id || ':' || v_row.version);
  return to_jsonb(v_row);
end $$;

create function public.ext_programmes_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_campus uuid := nullif(p->>'campus_id', '')::uuid;
  v_status text := nullif(p->>'status', '');
  v_cat text := nullif(p->>'category', '');
  v_is_staff boolean := private.ext_is_staff(p_tenant_id, p_actor_id);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', pr.id, 'campus_id', pr.campus_id, 'club_id', pr.club_id,
      'club_name', sc.name, 'facility_location_id', pr.facility_location_id,
      'code', pr.code, 'title', pr.title, 'category', pr.category, 'schedule_kind', pr.schedule_kind,
      'description', pr.description, 'schedule_summary', pr.schedule_summary, 'venue_label', pr.venue_label,
      'min_grade', pr.min_grade, 'max_grade', pr.max_grade,
      'starts_on', pr.starts_on, 'ends_on', pr.ends_on,
      'capacity', pr.capacity, 'waitlist_enabled', pr.waitlist_enabled,
      'allow_overlap', pr.allow_overlap, 'min_staff_ratio', pr.min_staff_ratio,
      'fee_amount_paise', pr.fee_amount_paise, 'billing_cadence', pr.billing_cadence,
      'status', pr.status, 'version', pr.version,
      'active_enrolments', (select count(*) from public.ext_enrolments e where e.tenant_id = pr.tenant_id and e.programme_id = pr.id and e.status = 'active'),
      'waitlist_count', (select count(*) from public.ext_enrolments e where e.tenant_id = pr.tenant_id and e.programme_id = pr.id and e.status = 'waitlisted')
    ) order by pr.created_at desc)
    from public.ext_programmes pr
    left join public.school_clubs sc on sc.tenant_id = pr.tenant_id and sc.id = pr.club_id
    where pr.tenant_id = p_tenant_id
      and (v_campus is null or pr.campus_id = v_campus)
      and (v_cat is null or pr.category = v_cat)
      and (case when v_is_staff then (v_status is null or pr.status = v_status) and private.ext_covers(p_tenant_id, p_actor_id, pr.campus_id) else pr.status = 'published' end)
  ), '[]'::jsonb);
end $$;

create function public.ext_club_link_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prog public.ext_programmes;
  v_id uuid;
begin
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = (p->>'programme_id')::uuid;
  if v_prog.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.ext_club_links (tenant_id, club_id, programme_id, campus_id, lead_instructor_user_id, recurrence_rule, created_by)
  values (p_tenant_id, (p->>'club_id')::uuid, v_prog.id, v_prog.campus_id, nullif(p->>'lead_instructor_user_id', '')::uuid, p->>'recurrence_rule', p_actor_id)
  returning id into v_id;

  update public.ext_programmes set club_id = (p->>'club_id')::uuid where tenant_id = p_tenant_id and id = v_prog.id and club_id is null;
  perform private.ext_log(p_tenant_id, p_actor_id, 'club_link.created', v_prog.campus_id, null, 'ext_club_link', v_id, jsonb_build_object('club_id', p->>'club_id', 'programme_id', v_prog.id));
  return jsonb_build_object('id', v_id, 'club_id', p->>'club_id', 'programme_id', v_prog.id, 'status', 'active');
end $$;

create function public.ext_club_links_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'clubs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'category', c.category, 'max_members', c.max_members, 'is_active', c.is_active
      ) order by c.name)
      from public.school_clubs c
      where c.tenant_id = p_tenant_id and c.is_active = true
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'club_id', l.club_id, 'club_name', c.name, 'club_category', c.category,
        'programme_id', l.programme_id, 'programme_title', pr.title, 'campus_id', l.campus_id,
        'recurrence_rule', l.recurrence_rule, 'lead_instructor_user_id', l.lead_instructor_user_id,
        'status', l.status
      ) order by l.created_at desc)
      from public.ext_club_links l
      join public.school_clubs c on c.tenant_id = l.tenant_id and c.id = l.club_id
      join public.ext_programmes pr on pr.tenant_id = l.tenant_id and pr.id = l.programme_id
      where l.tenant_id = p_tenant_id and l.status = 'active'
        and (not private.ext_is_staff(p_tenant_id, p_actor_id) or private.ext_covers(p_tenant_id, p_actor_id, l.campus_id))
    ), '[]'::jsonb)
  );
end $$;

-- 4.3 Enrolment & Concurrency-Safe Capacity / Waitlist
create function public.ext_enrol_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prog public.ext_programmes;
  v_student uuid := (p->>'student_id')::uuid;
  v_key text := p->>'idempotency_key';
  v_existing public.ext_enrolments;
  v_is_staff boolean := private.ext_is_staff(p_tenant_id, p_actor_id);
  v_active_cnt integer;
  v_wait_pos integer := null;
  v_status text;
  v_row public.ext_enrolments;
begin
  if v_key is null or char_length(v_key) < 8 or char_length(v_key) > 100 then
    raise exception 'idempotency_key (8..100 chars) required' using errcode = '22023';
  end if;

  -- Idempotent replay check
  select * into v_existing from public.ext_enrolments where tenant_id = p_tenant_id and idempotency_key = v_key;
  if v_existing.id is not null then
    if v_existing.requested_by <> p_actor_id then
      raise exception 'idempotency key conflict' using errcode = 'P0409';
    end if;
    return to_jsonb(v_existing);
  end if;

  perform private.ext_student_exists(p_tenant_id, v_student);

  -- Lock programme row to prevent concurrent capacity overbooking
  select * into v_prog from public.ext_programmes
  where tenant_id = p_tenant_id and id = (p->>'programme_id')::uuid for update;
  if v_prog.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if v_prog.status <> 'published' then raise exception 'programme is not open for enrolment' using errcode = 'P0409'; end if;

  if v_is_staff then
    if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  else
    if not private.family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
      raise exception 'guardian relationship required' using errcode = '42501';
    end if;
  end if;

  -- Overlap protection when allow_overlap = false
  if not v_prog.allow_overlap then
    if exists (
      select 1 from public.ext_enrolments e
      join public.ext_programmes other on other.tenant_id = e.tenant_id and other.id = e.programme_id
      where e.tenant_id = p_tenant_id and e.student_id = v_student and e.status = 'active'
        and other.id <> v_prog.id and other.category = v_prog.category
        and other.starts_on <= v_prog.ends_on and other.ends_on >= v_prog.starts_on
    ) then
      raise exception 'overlapping programme enrolment prohibited' using errcode = 'P0409';
    end if;
  end if;

  select count(*) into v_active_cnt from public.ext_enrolments
  where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'active';

  if v_active_cnt >= v_prog.capacity then
    if not v_prog.waitlist_enabled then
      raise exception 'programme capacity full' using errcode = 'P0409';
    end if;
    v_status := 'waitlisted';
    select coalesce(max(waitlist_position), 0) + 1 into v_wait_pos
    from public.ext_enrolments where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'waitlisted';
  elsif v_is_staff and coalesce((p->>'auto_approve')::boolean, true) then
    v_status := 'active';
  else
    v_status := 'pending_approval';
  end if;

  insert into public.ext_enrolments (
    tenant_id, programme_id, student_id, campus_id, status, initiated_by_role,
    waitlist_position, idempotency_key, notes, requested_by,
    approved_by, approved_at
  ) values (
    p_tenant_id, v_prog.id, v_student, v_prog.campus_id, v_status,
    case when v_is_staff then 'staff' else 'guardian' end,
    v_wait_pos, v_key, p->>'notes', p_actor_id,
    case when v_status = 'active' then p_actor_id else null end,
    case when v_status = 'active' then now() else null end
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'enrolment.created', v_prog.campus_id, v_student, 'ext_enrolment', v_row.id, jsonb_build_object('status', v_status, 'waitlist_position', v_wait_pos));
  perform private.ext_emit(p_tenant_id, 'extended_day.enrolment.' || v_status, jsonb_build_object('enrolment_id', v_row.id, 'programme_id', v_prog.id, 'student_id', v_student), 'ext:enrol:' || v_row.id);
  return to_jsonb(v_row);
end $$;

create function public.ext_enrolment_decide_v1(
  p_tenant_id uuid, p_actor_id uuid, p_enrolment_id uuid, p_approve boolean, p_reason text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row public.ext_enrolments;
  v_prog public.ext_programmes;
  v_active_cnt integer;
  v_wait_pos integer;
begin
  select * into v_row from public.ext_enrolments where tenant_id = p_tenant_id and id = p_enrolment_id for update;
  if v_row.id is null then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = v_row.programme_id for update;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_row.status <> 'pending_approval' then
    raise exception 'enrolment is not pending approval' using errcode = 'P0409';
  end if;

  if not p_approve then
    update public.ext_enrolments
    set status = 'cancelled', ended_reason = coalesce(p_reason, 'Rejected by coordinator'), updated_at = now()
    where tenant_id = p_tenant_id and id = p_enrolment_id returning * into v_row;
  else
    select count(*) into v_active_cnt from public.ext_enrolments
    where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'active';
    if v_active_cnt >= v_prog.capacity then
      select coalesce(max(waitlist_position), 0) + 1 into v_wait_pos
      from public.ext_enrolments where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'waitlisted';
      update public.ext_enrolments
      set status = 'waitlisted', waitlist_position = v_wait_pos, updated_at = now()
      where tenant_id = p_tenant_id and id = p_enrolment_id returning * into v_row;
    else
      update public.ext_enrolments
      set status = 'active', approved_by = p_actor_id, approved_at = now(), updated_at = now()
      where tenant_id = p_tenant_id and id = p_enrolment_id returning * into v_row;
      perform private.ext_notify_guardians(p_tenant_id, v_row.student_id, 'Extended-Day Enrolment Confirmed', 'Your child has been enrolled in ' || v_prog.title || '.');
    end if;
  end if;

  perform private.ext_log(p_tenant_id, p_actor_id, 'enrolment.decided', v_prog.campus_id, v_row.student_id, 'ext_enrolment', v_row.id, jsonb_build_object('status', v_row.status));
  return to_jsonb(v_row);
end $$;

create function public.ext_waitlist_promote_v1(p_tenant_id uuid, p_actor_id uuid, p_enrolment_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_row public.ext_enrolments;
  v_prog public.ext_programmes;
  v_active_cnt integer;
begin
  select * into v_row from public.ext_enrolments where tenant_id = p_tenant_id and id = p_enrolment_id for update;
  if v_row.id is null then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = v_row.programme_id for update;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_row.status <> 'waitlisted' then raise exception 'enrolment is not waitlisted' using errcode = 'P0409'; end if;

  select count(*) into v_active_cnt from public.ext_enrolments
  where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'active';
  if v_active_cnt >= v_prog.capacity then
    raise exception 'programme capacity full' using errcode = 'P0409';
  end if;

  update public.ext_enrolments
  set status = 'active', waitlist_position = null, approved_by = p_actor_id, approved_at = now(), updated_at = now()
  where tenant_id = p_tenant_id and id = p_enrolment_id returning * into v_row;

  perform private.ext_notify_guardians(p_tenant_id, v_row.student_id, 'Waitlist Promoted', 'A spot opened and your child is now active in ' || v_prog.title || '.');
  perform private.ext_log(p_tenant_id, p_actor_id, 'waitlist.promoted', v_prog.campus_id, v_row.student_id, 'ext_enrolment', v_row.id, '{}'::jsonb);
  return to_jsonb(v_row);
end $$;

create function public.ext_enrolment_transfer_v1(
  p_tenant_id uuid, p_actor_id uuid, p_enrolment_id uuid, p_target_programme_id uuid, p_idempotency_key text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old public.ext_enrolments;
  v_target public.ext_programmes;
  v_active_cnt integer;
  v_new public.ext_enrolments;
begin
  select * into v_old from public.ext_enrolments where tenant_id = p_tenant_id and id = p_enrolment_id for update;
  if v_old.id is null or v_old.status <> 'active' then raise exception 'active enrolment not found' using errcode = 'P0404'; end if;
  select * into v_target from public.ext_programmes where tenant_id = p_tenant_id and id = p_target_programme_id for update;
  if v_target.id is null or v_target.status <> 'published' then raise exception 'target programme unavailable' using errcode = 'P0409'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_target.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select count(*) into v_active_cnt from public.ext_enrolments where tenant_id = p_tenant_id and programme_id = v_target.id and status = 'active';
  if v_active_cnt >= v_target.capacity then raise exception 'target programme full' using errcode = 'P0409'; end if;

  update public.ext_enrolments set status = 'transferred', ended_reason = 'Transferred to ' || v_target.title, updated_at = now()
  where tenant_id = p_tenant_id and id = v_old.id;

  insert into public.ext_enrolments (
    tenant_id, programme_id, student_id, campus_id, status, initiated_by_role,
    transferred_from_id, idempotency_key, requested_by, approved_by, approved_at
  ) values (
    p_tenant_id, v_target.id, v_old.student_id, v_target.campus_id, 'active', 'staff',
    v_old.id, p_idempotency_key, p_actor_id, p_actor_id, now()
  ) returning * into v_new;

  perform private.ext_log(p_tenant_id, p_actor_id, 'enrolment.transferred', v_target.campus_id, v_old.student_id, 'ext_enrolment', v_new.id, jsonb_build_object('from_id', v_old.id));
  return to_jsonb(v_new);
end $$;

create function public.ext_enrolment_cancel_v1(
  p_tenant_id uuid, p_actor_id uuid, p_enrolment_id uuid, p_status text, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_enrolments;
begin
  if p_status not in ('cancelled', 'withdrawn') then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into v_row from public.ext_enrolments where tenant_id = p_tenant_id and id = p_enrolment_id for update;
  if v_row.id is null then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  if private.ext_is_staff(p_tenant_id, p_actor_id) then
    if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  else
    if not private.family_ok(p_tenant_id, p_actor_id, v_row.student_id, 'basic') then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;

  update public.ext_enrolments set status = p_status, waitlist_position = null, ended_reason = p_reason, updated_at = now()
  where tenant_id = p_tenant_id and id = p_enrolment_id returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'enrolment.' || p_status, v_row.campus_id, v_row.student_id, 'ext_enrolment', v_row.id, jsonb_build_object('reason', p_reason));
  return to_jsonb(v_row);
end $$;

create function public.ext_enrolments_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_prog uuid := nullif(p->>'programme_id', '')::uuid;
  v_status text := nullif(p->>'status', '');
  v_is_staff boolean := private.ext_is_staff(p_tenant_id, p_actor_id);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'programme_id', e.programme_id, 'programme_title', pr.title,
      'student_id', e.student_id, 'student_name', coalesce(s.full_name, s.admission_no, e.student_id::text),
      'campus_id', e.campus_id, 'status', e.status, 'initiated_by_role', e.initiated_by_role,
      'waitlist_position', e.waitlist_position, 'notes', e.notes, 'created_at', e.created_at
    ) order by e.waitlist_position asc nulls last, e.created_at desc)
    from public.ext_enrolments e
    join public.ext_programmes pr on pr.tenant_id = e.tenant_id and pr.id = e.programme_id
    join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id
    where e.tenant_id = p_tenant_id
      and (v_prog is null or e.programme_id = v_prog)
      and (v_status is null or e.status = v_status)
      and (case when v_is_staff then private.ext_covers(p_tenant_id, p_actor_id, e.campus_id) else private.family_ok(p_tenant_id, p_actor_id, e.student_id, 'basic') end)
  ), '[]'::jsonb);
end $$;

-- 4.4 Sessions & Staff Supervision
create function public.ext_session_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prog public.ext_programmes;
  v_row public.ext_sessions;
begin
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = (p->>'programme_id')::uuid;
  if v_prog.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.ext_sessions (
    tenant_id, programme_id, club_id, campus_id, facility_location_id, title,
    session_date, starts_at, ends_at, venue_label, capacity, min_staff_required,
    operational_notes, created_by, updated_by
  ) values (
    p_tenant_id, v_prog.id, coalesce(nullif(p->>'club_id', '')::uuid, v_prog.club_id), v_prog.campus_id,
    coalesce(nullif(p->>'facility_location_id', '')::uuid, v_prog.facility_location_id),
    coalesce(nullif(p->>'title', ''), v_prog.title),
    (p->>'session_date')::date, (p->>'starts_at')::time, (p->>'ends_at')::time,
    coalesce(p->>'venue_label', v_prog.venue_label),
    coalesce(nullif(p->>'capacity', '')::integer, v_prog.capacity),
    coalesce(nullif(p->>'min_staff_required', '')::integer, greatest(1, ceil(v_prog.capacity::numeric / greatest(1, v_prog.min_staff_ratio))::integer)),
    p->>'operational_notes', p_actor_id, p_actor_id
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'session.created', v_prog.campus_id, null, 'ext_session', v_row.id, jsonb_build_object('session_date', v_row.session_date));
  return to_jsonb(v_row);
end $$;

create function public.ext_session_supervision_check_v1(p_tenant_id uuid, p_actor_id uuid, p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_prog public.ext_programmes;
  v_staff_cnt integer;
  v_enr_cnt integer;
  v_req integer;
begin
  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = p_session_id;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = v_sess.programme_id;
  select count(distinct staff_user_id) into v_staff_cnt
  from public.ext_staff_assignments
  where tenant_id = p_tenant_id and status = 'active' and programme_id = v_sess.programme_id
    and (session_id is null or session_id = v_sess.id);
  select count(*) into v_enr_cnt from public.ext_enrolments where tenant_id = p_tenant_id and programme_id = v_sess.programme_id and status = 'active';
  v_req := greatest(v_sess.min_staff_required, ceil(greatest(1, v_enr_cnt)::numeric / greatest(1, v_prog.min_staff_ratio))::integer);
  return jsonb_build_object(
    'session_id', v_sess.id,
    'assigned_staff', v_staff_cnt,
    'active_students', v_enr_cnt,
    'min_staff_ratio', v_prog.min_staff_ratio,
    'required_staff', v_req,
    'meets_supervision', v_staff_cnt >= v_req
  );
end $$;

create function public.ext_session_status_v1(
  p_tenant_id uuid, p_actor_id uuid, p_session_id uuid, p_status text, p_reason text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_sup jsonb;
begin
  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor'], v_sess.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_status = 'in_progress' then
    v_sup := public.ext_session_supervision_check_v1(p_tenant_id, p_actor_id, p_session_id);
    if not coalesce((v_sup->>'meets_supervision')::boolean, false) then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_session', v_sess.id, 'insufficient_supervision');
    end if;
  end if;

  update public.ext_sessions
  set status = p_status, reschedule_reason = coalesce(p_reason, reschedule_reason), version = version + 1, updated_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_session_id returning * into v_sess;

  perform private.ext_log(p_tenant_id, p_actor_id, 'session.status_changed', v_sess.campus_id, null, 'ext_session', v_sess.id, jsonb_build_object('status', p_status));
  return to_jsonb(v_sess);
end $$;

create function public.ext_sessions_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_prog uuid := nullif(p->>'programme_id', '')::uuid;
  v_campus uuid := nullif(p->>'campus_id', '')::uuid;
  v_date date := nullif(p->>'session_date', '')::date;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'programme_id', s.programme_id, 'programme_title', pr.title,
      'club_id', s.club_id, 'campus_id', s.campus_id, 'facility_location_id', s.facility_location_id,
      'title', s.title, 'session_date', s.session_date, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
      'venue_label', s.venue_label, 'capacity', s.capacity, 'min_staff_required', s.min_staff_required,
      'status', s.status, 'operational_notes', s.operational_notes,
      'assigned_staff_count', (select count(distinct a.staff_user_id) from public.ext_staff_assignments a where a.tenant_id = s.tenant_id and a.programme_id = s.programme_id and a.status = 'active' and (a.session_id is null or a.session_id = s.id))
    ) order by s.session_date asc, s.starts_at asc)
    from public.ext_sessions s
    join public.ext_programmes pr on pr.tenant_id = s.tenant_id and pr.id = s.programme_id
    where s.tenant_id = p_tenant_id
      and (v_prog is null or s.programme_id = v_prog)
      and (v_campus is null or s.campus_id = v_campus)
      and (v_date is null or s.session_date = v_date)
      and (not private.ext_is_staff(p_tenant_id, p_actor_id) or private.ext_covers(p_tenant_id, p_actor_id, s.campus_id))
  ), '[]'::jsonb);
end $$;

create function public.ext_staff_assign_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prog public.ext_programmes;
  v_staff uuid := (p->>'staff_user_id')::uuid;
  v_row public.ext_staff_assignments;
begin
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = (p->>'programme_id')::uuid;
  if v_prog.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not private.ext_is_staff(p_tenant_id, v_staff) then
    raise exception 'only active staff may be assigned' using errcode = '22023';
  end if;
  insert into public.ext_staff_assignments (
    tenant_id, programme_id, session_id, campus_id, staff_user_id, role, is_substitute, availability_note, assigned_by
  ) values (
    p_tenant_id, v_prog.id, nullif(p->>'session_id', '')::uuid, v_prog.campus_id, v_staff,
    p->>'role', coalesce((p->>'is_substitute')::boolean, p->>'role' = 'substitute'),
    p->>'availability_note', p_actor_id
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'staff.assigned', v_prog.campus_id, null, 'ext_staff_assignment', v_row.id, jsonb_build_object('staff_user_id', v_staff, 'role', v_row.role));
  return to_jsonb(v_row);
end $$;

create function public.ext_staff_end_v1(p_tenant_id uuid, p_actor_id uuid, p_assignment_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_staff_assignments;
begin
  select * into v_row from public.ext_staff_assignments where tenant_id = p_tenant_id and id = p_assignment_id for update;
  if v_row.id is null then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.ext_staff_assignments set status = 'ended', ended_at = now() where tenant_id = p_tenant_id and id = p_assignment_id returning * into v_row;
  perform private.ext_log(p_tenant_id, p_actor_id, 'staff.assignment_ended', v_row.campus_id, null, 'ext_staff_assignment', v_row.id, '{}'::jsonb);
  return to_jsonb(v_row);
end $$;

create function public.ext_staff_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_prog uuid := nullif(p->>'programme_id', '')::uuid;
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'programme_id', a.programme_id, 'programme_title', pr.title,
      'session_id', a.session_id, 'campus_id', a.campus_id, 'staff_user_id', a.staff_user_id,
      'role', a.role, 'is_substitute', a.is_substitute, 'availability_note', a.availability_note,
      'status', a.status, 'created_at', a.created_at
    ) order by a.created_at desc)
    from public.ext_staff_assignments a
    join public.ext_programmes pr on pr.tenant_id = a.tenant_id and pr.id = a.programme_id
    where a.tenant_id = p_tenant_id and a.status = 'active'
      and (v_prog is null or a.programme_id = v_prog)
      and private.ext_covers(p_tenant_id, p_actor_id, a.campus_id)
  ), '[]'::jsonb);
end $$;

-- 4.5 Guardian Pickup Authorisations & Safe Check-In / Check-Out
create function public.ext_pickup_auth_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_student uuid := (p->>'student_id')::uuid;
  v_campus uuid := (p->>'campus_id')::uuid;
  v_is_staff boolean := private.ext_is_staff(p_tenant_id, p_actor_id);
  v_restricted boolean := coalesce((p->>'restricted')::boolean, false);
  v_row public.ext_pickup_authorisations;
begin
  perform private.ext_student_exists(p_tenant_id, v_student);
  if v_is_staff then
    if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'reception_pickup'], v_campus) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  else
    if not private.family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
      raise exception 'guardian relationship required' using errcode = '42501';
    end if;
  end if;

  insert into public.ext_pickup_authorisations (
    tenant_id, student_id, campus_id, guardian_id, auth_type, person_name, person_phone,
    relationship, valid_from, valid_until, instructions, restricted, restriction_note, granted_by_user_id
  ) values (
    p_tenant_id, v_student, v_campus, nullif(p->>'guardian_id', '')::uuid,
    coalesce(p->>'auth_type', 'guardian_delegate'),
    p->>'person_name', nullif(p->>'person_phone', ''), p->>'relationship',
    coalesce(nullif(p->>'valid_from', '')::timestamptz, now()),
    nullif(p->>'valid_until', '')::timestamptz,
    p->>'instructions', v_restricted, p->>'restriction_note', p_actor_id
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, case when v_restricted then 'pickup.restriction_added' else 'pickup.auth_added' end, v_campus, v_student, 'ext_pickup_auth', v_row.id, jsonb_build_object('auth_type', v_row.auth_type, 'restricted', v_restricted));
  return to_jsonb(v_row);
end $$;

create function public.ext_pickup_auth_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_auth_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_pickup_authorisations;
begin
  select * into v_row from public.ext_pickup_authorisations where tenant_id = p_tenant_id and id = p_auth_id for update;
  if v_row.id is null then raise exception 'authorisation not found' using errcode = 'P0404'; end if;
  if private.ext_is_staff(p_tenant_id, p_actor_id) then
    if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  else
    if not private.family_ok(p_tenant_id, p_actor_id, v_row.student_id, 'basic') then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  end if;
  update public.ext_pickup_authorisations
  set status = 'revoked', revoked_by_user_id = p_actor_id, revoked_at = now()
  where tenant_id = p_tenant_id and id = p_auth_id returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'pickup.auth_revoked', v_row.campus_id, v_row.student_id, 'ext_pickup_auth', v_row.id, '{}'::jsonb);
  return to_jsonb(v_row);
end $$;

create function public.ext_pickup_auth_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_student uuid := nullif(p->>'student_id', '')::uuid;
  v_is_staff boolean := private.ext_is_staff(p_tenant_id, p_actor_id);
begin
  return jsonb_build_object(
    'authorisations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'student_id', a.student_id,
        'student_name', coalesce(s.full_name, s.admission_no, a.student_id::text),
        'campus_id', a.campus_id, 'guardian_id', a.guardian_id, 'auth_type', a.auth_type,
        'person_name', a.person_name, 'person_phone', a.person_phone, 'relationship', a.relationship,
        'valid_from', a.valid_from, 'valid_until', a.valid_until, 'instructions', a.instructions,
        'restricted', a.restricted, 'restriction_note', a.restriction_note, 'status', a.status
      ) order by a.restricted desc, a.created_at desc)
      from public.ext_pickup_authorisations a
      join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id
      where a.tenant_id = p_tenant_id
        and (v_student is null or a.student_id = v_student)
        and (case when v_is_staff then private.ext_covers(p_tenant_id, p_actor_id, a.campus_id) else private.family_ok(p_tenant_id, p_actor_id, a.student_id, 'basic') end)
    ), '[]'::jsonb),
    'm4_guardians', coalesce((
      select jsonb_agg(jsonb_build_object(
        'guardian_id', g.id, 'student_id', sg.student_id, 'full_name', g.full_name,
        'relationship', sg.relationship, 'can_pickup', sg.can_pickup, 'is_primary', sg.is_primary
      ))
      from public.student_guardians sg
      join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
      where sg.tenant_id = p_tenant_id
        and (v_student is null or sg.student_id = v_student)
        and (v_is_staff or private.family_ok(p_tenant_id, p_actor_id, sg.student_id, 'basic'))
    ), '[]'::jsonb)
  );
end $$;

create function public.ext_checkin_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_student uuid := (p->>'student_id')::uuid;
  v_key text := p->>'idempotency_key';
  v_existing public.ext_attendance;
  v_late boolean := coalesce((p->>'late')::boolean, false);
  v_row public.ext_attendance;
begin
  if v_key is null or char_length(v_key) < 8 or char_length(v_key) > 100 then
    raise exception 'idempotency_key required' using errcode = '22023';
  end if;
  select * into v_existing from public.ext_attendance where tenant_id = p_tenant_id and checkin_idempotency_key = v_key;
  if v_existing.id is not null then return to_jsonb(v_existing); end if;

  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = (p->>'session_id')::uuid;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor', 'reception_pickup'], v_sess.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.ext_enrolments e
    where e.tenant_id = p_tenant_id and e.programme_id = v_sess.programme_id and e.student_id = v_student and e.status = 'active'
  ) then
    raise exception 'student is not actively enrolled in this programme' using errcode = 'P0409';
  end if;

  insert into public.ext_attendance (
    tenant_id, session_id, programme_id, student_id, campus_id, status,
    checked_in_at, checked_in_by, checkin_idempotency_key, notes
  ) values (
    p_tenant_id, v_sess.id, v_sess.programme_id, v_student, v_sess.campus_id,
    case when v_late then 'late' else 'present' end,
    now(), p_actor_id, v_key, p->>'notes'
  )
  on conflict (tenant_id, session_id, student_id) do update set
    status = case when public.ext_attendance.checked_in_at is not null then public.ext_attendance.status else excluded.status end,
    checked_in_at = coalesce(public.ext_attendance.checked_in_at, excluded.checked_in_at),
    checked_in_by = coalesce(public.ext_attendance.checked_in_by, excluded.checked_in_by),
    checkin_idempotency_key = coalesce(public.ext_attendance.checkin_idempotency_key, excluded.checkin_idempotency_key),
    updated_at = now()
  returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'attendance.checked_in', v_sess.campus_id, v_student, 'ext_attendance', v_row.id, jsonb_build_object('status', v_row.status));
  return to_jsonb(v_row);
end $$;

create function public.ext_checkout_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_student uuid := (p->>'student_id')::uuid;
  v_key text := p->>'idempotency_key';
  v_auth_id uuid := nullif(p->>'authorisation_id', '')::uuid;
  v_guard_id uuid := nullif(p->>'guardian_id', '')::uuid;
  v_existing public.ext_attendance;
  v_att public.ext_attendance;
  v_auth public.ext_pickup_authorisations;
  v_guard_name text;
  v_picked_name text;
  v_early boolean := coalesce((p->>'early_departure')::boolean, false);
  v_ev public.ext_pickup_events;
begin
  if v_key is null or char_length(v_key) < 8 or char_length(v_key) > 100 then
    raise exception 'idempotency_key required' using errcode = '22023';
  end if;
  select * into v_existing from public.ext_attendance where tenant_id = p_tenant_id and checkout_idempotency_key = v_key;
  if v_existing.id is not null then return to_jsonb(v_existing); end if;

  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = (p->>'session_id')::uuid;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor', 'reception_pickup'], v_sess.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_att from public.ext_attendance
  where tenant_id = p_tenant_id and session_id = v_sess.id and student_id = v_student for update;
  if v_att.id is null or v_att.checked_in_at is null then
    raise exception 'student must be checked in before check-out' using errcode = 'P0409';
  end if;
  if v_att.checked_out_at is not null then
    return to_jsonb(v_att);
  end if;

  -- STRICT PICKUP AUTHORISATION CHECK: never accept arbitrary client-entered pickup person
  if v_auth_id is null and v_guard_id is null then
    return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'unauthorised_pickup_person');
  end if;

  if v_auth_id is not null then
    select * into v_auth from public.ext_pickup_authorisations
    where tenant_id = p_tenant_id and id = v_auth_id and student_id = v_student;
    if v_auth.id is null or v_auth.status <> 'active' or v_auth.valid_from > now() or (v_auth.valid_until is not null and v_auth.valid_until < now()) then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_pickup_auth', v_auth_id, 'pickup_authorisation_invalid_or_expired');
    end if;
    if v_auth.restricted then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_pickup_auth', v_auth_id, 'restricted_pickup_blocked');
    end if;
    v_picked_name := v_auth.person_name;
  else
    -- Verify M4 guardian can_pickup = true and no active restriction exists for this guardian
    select g.full_name into v_guard_name
    from public.student_guardians sg
    join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guard_id and sg.can_pickup = true;
    if v_guard_name is null then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'guardian_not_authorised_for_pickup');
    end if;
    if exists (
      select 1 from public.ext_pickup_authorisations r
      where r.tenant_id = p_tenant_id and r.student_id = v_student and r.guardian_id = v_guard_id and r.restricted = true and r.status = 'active'
    ) then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'restricted_pickup_blocked');
    end if;
    v_picked_name := v_guard_name;
  end if;

  update public.ext_attendance set
    status = case when v_early then 'early_departure' else 'checked_out' end,
    checked_out_at = now(),
    checked_out_by = p_actor_id,
    checkout_idempotency_key = v_key,
    updated_at = now()
  where tenant_id = p_tenant_id and id = v_att.id returning * into v_att;

  insert into public.ext_pickup_events (
    tenant_id, attendance_id, session_id, student_id, campus_id,
    authorisation_id, guardian_id, picked_up_by_name, verification_method,
    id_last4, reception_handover_id, early_departure, verified_by, notes
  ) values (
    p_tenant_id, v_att.id, v_sess.id, v_student, v_sess.campus_id,
    v_auth_id, v_guard_id, v_picked_name, coalesce(p->>'verification_method', 'guardian_id_check'),
    nullif(p->>'id_last4', ''), nullif(p->>'reception_handover_id', '')::uuid,
    v_early, p_actor_id, p->>'notes'
  ) returning * into v_ev;

  perform private.ext_notify_guardians(p_tenant_id, v_student, 'Extended-Day Pickup Confirmed', 'Your child was checked out safely from extended day.');
  perform private.ext_log(p_tenant_id, p_actor_id, 'attendance.checked_out', v_sess.campus_id, v_student, 'ext_pickup_event', v_ev.id, jsonb_build_object('early_departure', v_early, 'verification_method', v_ev.verification_method));
  return jsonb_build_object('attendance', to_jsonb(v_att), 'pickup_event', to_jsonb(v_ev));
end $$;

create function public.ext_attendance_mark_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_student uuid := (p->>'student_id')::uuid;
  v_status text := p->>'status';
  v_row public.ext_attendance;
begin
  -- Ordinary attendance marking CANNOT bypass pickup verification by setting checked_out/early_departure
  if v_status in ('checked_out', 'early_departure') then
    return private.ext_denied(p_tenant_id, p_actor_id, null, 'ext_attendance', null, 'pickup_verification_required');
  end if;
  if v_status not in ('expected', 'present', 'late', 'absent') then
    raise exception 'invalid attendance status' using errcode = '22023';
  end if;
  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = (p->>'session_id')::uuid;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor'], v_sess.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.ext_attendance (tenant_id, session_id, programme_id, student_id, campus_id, status, notes)
  values (p_tenant_id, v_sess.id, v_sess.programme_id, v_student, v_sess.campus_id, v_status, p->>'notes')
  on conflict (tenant_id, session_id, student_id) do update set
    status = excluded.status, notes = coalesce(excluded.notes, public.ext_attendance.notes), updated_at = now()
  returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'attendance.marked', v_sess.campus_id, v_student, 'ext_attendance', v_row.id, jsonb_build_object('status', v_status));
  return to_jsonb(v_row);
end $$;

create function public.ext_attendance_correct_v1(
  p_tenant_id uuid, p_actor_id uuid, p_attendance_id uuid, p_status text, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_attendance;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'correction reason (min 5 chars) required' using errcode = '22023';
  end if;
  select * into v_row from public.ext_attendance where tenant_id = p_tenant_id and id = p_attendance_id for update;
  if v_row.id is null then raise exception 'attendance record not found' using errcode = 'P0404'; end if;
  -- Only coordinators / programme managers / admins may issue authorised attendance corrections
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status in ('checked_out', 'early_departure') and v_row.checked_out_at is null then
    return private.ext_denied(p_tenant_id, p_actor_id, v_row.campus_id, 'ext_attendance', v_row.id, 'pickup_verification_required');
  end if;

  update public.ext_attendance
  set status = p_status, correction_reason = p_reason, corrected_by = p_actor_id, corrected_at = now(), updated_at = now()
  where tenant_id = p_tenant_id and id = p_attendance_id returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'attendance.corrected', v_row.campus_id, v_row.student_id, 'ext_attendance', v_row.id, jsonb_build_object('status', p_status, 'reason', p_reason));
  return to_jsonb(v_row);
end $$;

create function public.ext_attendance_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sess uuid := nullif(p->>'session_id', '')::uuid;
  v_prog uuid := nullif(p->>'programme_id', '')::uuid;
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'session_id', a.session_id, 'programme_id', a.programme_id,
      'student_id', a.student_id, 'student_name', coalesce(s.full_name, s.admission_no, a.student_id::text),
      'campus_id', a.campus_id, 'status', a.status,
      'checked_in_at', a.checked_in_at, 'checked_out_at', a.checked_out_at,
      'correction_reason', a.correction_reason, 'notes', a.notes,
      'has_restricted_pickup', exists (
        select 1 from public.ext_pickup_authorisations r
        where r.tenant_id = a.tenant_id and r.student_id = a.student_id and r.restricted = true and r.status = 'active'
      )
    ) order by a.updated_at desc)
    from public.ext_attendance a
    join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id
    where a.tenant_id = p_tenant_id
      and (v_sess is null or a.session_id = v_sess)
      and (v_prog is null or a.programme_id = v_prog)
      and private.ext_covers(p_tenant_id, p_actor_id, a.campus_id)
  ), '[]'::jsonb);
end $$;

create function public.ext_pickup_events_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid;
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', ev.id, 'session_id', ev.session_id, 'student_id', ev.student_id,
      'student_name', coalesce(s.full_name, s.admission_no, ev.student_id::text),
      'picked_up_by_name', ev.picked_up_by_name, 'verification_method', ev.verification_method,
      'id_last4', ev.id_last4, 'early_departure', ev.early_departure, 'occurred_at', ev.occurred_at
    ) order by ev.occurred_at desc)
    from public.ext_pickup_events ev
    join public.students s on s.tenant_id = ev.tenant_id and s.id = ev.student_id
    where ev.tenant_id = p_tenant_id
      and (v_student is null or ev.student_id = v_student)
      and private.ext_covers(p_tenant_id, p_actor_id, ev.campus_id)
  ), '[]'::jsonb);
end $$;

-- 4.6 Billing Bridge (M11 Owner) + Maker-Checker Refunds
create function public.ext_billing_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_enr public.ext_enrolments;
  v_prog public.ext_programmes;
  v_gross bigint;
  v_disc bigint := coalesce((p->>'discount_paise')::bigint, 0);
  v_row public.ext_billing_records;
begin
  select * into v_enr from public.ext_enrolments where tenant_id = p_tenant_id and id = (p->>'enrolment_id')::uuid;
  if v_enr.id is null then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = v_enr.programme_id;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_enr.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_gross := coalesce(nullif(p->>'gross_paise', '')::bigint, v_prog.fee_amount_paise);

  insert into public.ext_billing_records (
    tenant_id, enrolment_id, programme_id, student_id, campus_id, m11_invoice_id,
    gross_paise, discount_paise, net_paise, concession_reason,
    billing_status, created_by
  ) values (
    p_tenant_id, v_enr.id, v_prog.id, v_enr.student_id, v_enr.campus_id, nullif(p->>'m11_invoice_id', '')::uuid,
    v_gross, v_disc, v_gross - v_disc, p->>'concession_reason',
    case when nullif(p->>'m11_invoice_id', '') is not null then 'invoiced' else 'unbilled' end,
    p_actor_id
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'billing.created', v_enr.campus_id, v_enr.student_id, 'ext_billing', v_row.id, jsonb_build_object('net_paise', v_row.net_paise));
  return to_jsonb(v_row);
end $$;

create function public.ext_billing_refund_request_v1(
  p_tenant_id uuid, p_actor_id uuid, p_billing_id uuid, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_billing_records;
begin
  select * into v_row from public.ext_billing_records where tenant_id = p_tenant_id and id = p_billing_id for update;
  if v_row.id is null then raise exception 'billing record not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_row.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.ext_billing_records
  set billing_status = 'refund_requested', refund_reason = p_reason, refund_requested_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_billing_id returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'billing.refund_requested', v_row.campus_id, v_row.student_id, 'ext_billing', v_row.id, jsonb_build_object('reason', p_reason));
  return to_jsonb(v_row);
end $$;

create function public.ext_billing_refund_decide_v1(
  p_tenant_id uuid, p_actor_id uuid, p_billing_id uuid, p_approve boolean
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.ext_billing_records;
begin
  select * into v_row from public.ext_billing_records where tenant_id = p_tenant_id and id = p_billing_id for update;
  if v_row.id is null or v_row.billing_status <> 'refund_requested' then raise exception 'pending refund request not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'finance_viewer'], v_row.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_row.refund_requested_by = p_actor_id then
    return private.ext_denied(p_tenant_id, p_actor_id, v_row.campus_id, 'ext_billing', v_row.id, 'self_approval');
  end if;

  -- Never marks refund_completed without M11 confirmation; sets refund_approved or refund_rejected only
  update public.ext_billing_records
  set billing_status = case when p_approve then 'refund_approved' else 'refund_rejected' end,
      refund_approved_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_billing_id returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'billing.refund_decided', v_row.campus_id, v_row.student_id, 'ext_billing', v_row.id, jsonb_build_object('status', v_row.billing_status));
  return to_jsonb(v_row);
end $$;

create function public.ext_billing_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id, 'enrolment_id', b.enrolment_id, 'programme_id', b.programme_id, 'programme_title', pr.title,
      'student_id', b.student_id, 'student_name', coalesce(s.full_name, s.admission_no, b.student_id::text),
      'm11_invoice_id', b.m11_invoice_id, 'gross_paise', b.gross_paise, 'discount_paise', b.discount_paise,
      'net_paise', b.net_paise, 'concession_reason', b.concession_reason, 'billing_status', b.billing_status,
      'refund_reason', b.refund_reason, 'refund_requested_by', b.refund_requested_by
    ) order by b.created_at desc)
    from public.ext_billing_records b
    join public.ext_programmes pr on pr.tenant_id = b.tenant_id and pr.id = b.programme_id
    join public.students s on s.tenant_id = b.tenant_id and s.id = b.student_id
    where b.tenant_id = p_tenant_id and private.ext_covers(p_tenant_id, p_actor_id, b.campus_id)
  ), '[]'::jsonb);
end $$;

-- 4.7 Safe M34 Operational Accommodations Read (Zero Diagnosis, Zero Safeguarding)
create function public.ext_safe_accommodations_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid;
begin
  -- Strict boundary: only active extended-day coordinators/instructors/supervisors with a student enrolled in their campus
  select e.campus_id into v_campus
  from public.ext_enrolments e
  where e.tenant_id = p_tenant_id and e.student_id = p_student_id and e.status = 'active'
  limit 1;
  if v_campus is null then raise exception 'student not actively enrolled in extended day' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor'], v_campus) then
    return private.ext_denied(p_tenant_id, p_actor_id, v_campus, 'm34_accommodations', p_student_id, 'not_permitted');
  end if;

  perform private.ext_log(p_tenant_id, p_actor_id, 'm34.safe_accommodations_read', v_campus, p_student_id, 'student', p_student_id, '{}'::jsonb);

  -- Returns ONLY approved, in-effect operational instructions from M34 sup_accommodations; NEVER needs, plans, or sg_cases
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'kind', acc.kind,
      'instruction', acc.instruction,
      'effective_to', acc.effective_to
    ))
    from public.sup_profiles sp
    join public.sup_accommodations acc on acc.tenant_id = sp.tenant_id and acc.profile_id = sp.id
    where sp.tenant_id = p_tenant_id and sp.student_id = p_student_id and sp.status = 'active'
      and acc.status = 'approved'
      and acc.kind in ('classroom', 'material', 'assistive', 'communication')
      and acc.effective_from <= current_date
      and (acc.effective_to is null or acc.effective_to >= current_date)
  ), '[]'::jsonb);
end $$;

-- 4.8 Announcements (M18 Queued), Dashboard, Reports, Audit & Family Overview
create function public.ext_notify_programme_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_prog public.ext_programmes;
  v_enr record;
  v_cnt integer := 0;
  v_row public.ext_notifications;
begin
  select * into v_prog from public.ext_programmes where tenant_id = p_tenant_id and id = (p->>'programme_id')::uuid;
  if v_prog.id is null then raise exception 'programme not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager'], v_prog.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  for v_enr in
    select distinct student_id from public.ext_enrolments
    where tenant_id = p_tenant_id and programme_id = v_prog.id and status = 'active'
  loop
    v_cnt := v_cnt + private.ext_notify_guardians(p_tenant_id, v_enr.student_id, p->>'title', p->>'body');
  end loop;

  insert into public.ext_notifications (
    tenant_id, programme_id, session_id, campus_id, kind, title, body, delivery_status, queued_recipients, created_by
  ) values (
    p_tenant_id, v_prog.id, nullif(p->>'session_id', '')::uuid, v_prog.campus_id,
    coalesce(p->>'kind', 'announcement'), p->>'title', p->>'body', 'queued', v_cnt, p_actor_id
  ) returning * into v_row;

  perform private.ext_log(p_tenant_id, p_actor_id, 'notification.queued', v_prog.campus_id, null, 'ext_notification', v_row.id, jsonb_build_object('queued_recipients', v_cnt));
  return to_jsonb(v_row);
end $$;

create function public.ext_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p_campus_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'published_programmes', (select count(*) from public.ext_programmes pr where pr.tenant_id = p_tenant_id and pr.status = 'published' and (p_campus_id is null or pr.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, pr.campus_id)),
    'active_enrolments', (select count(*) from public.ext_enrolments e where e.tenant_id = p_tenant_id and e.status = 'active' and (p_campus_id is null or e.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, e.campus_id)),
    'waitlisted_count', (select count(*) from public.ext_enrolments e where e.tenant_id = p_tenant_id and e.status = 'waitlisted' and (p_campus_id is null or e.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, e.campus_id)),
    'pending_approvals', (select count(*) from public.ext_enrolments e where e.tenant_id = p_tenant_id and e.status = 'pending_approval' and (p_campus_id is null or e.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, e.campus_id)),
    'today_sessions', (select count(*) from public.ext_sessions s where s.tenant_id = p_tenant_id and s.session_date = current_date and s.status <> 'cancelled' and (p_campus_id is null or s.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, s.campus_id)),
    'checked_in_now', (select count(*) from public.ext_attendance a where a.tenant_id = p_tenant_id and a.status in ('present', 'late') and a.checked_out_at is null and (p_campus_id is null or a.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, a.campus_id)),
    'restricted_pickup_alerts', (select count(*) from public.ext_pickup_authorisations r where r.tenant_id = p_tenant_id and r.restricted = true and r.status = 'active' and (p_campus_id is null or r.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, r.campus_id)),
    'club_links_active', (select count(*) from public.ext_club_links l where l.tenant_id = p_tenant_id and l.status = 'active' and (p_campus_id is null or l.campus_id = p_campus_id) and private.ext_covers(p_tenant_id, p_actor_id, l.campus_id))
  );
end $$;

create function public.ext_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'participation' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'programme_code', pr.code, 'programme_title', pr.title, 'category', pr.category,
        'capacity', pr.capacity,
        'active_enrolments', (select count(*) from public.ext_enrolments e where e.tenant_id = pr.tenant_id and e.programme_id = pr.id and e.status = 'active'),
        'waitlisted', (select count(*) from public.ext_enrolments e where e.tenant_id = pr.tenant_id and e.programme_id = pr.id and e.status = 'waitlisted')
      ) order by pr.title)
      from public.ext_programmes pr
      where pr.tenant_id = p_tenant_id and private.ext_covers(p_tenant_id, p_actor_id, pr.campus_id)
    ), '[]'::jsonb);
  elsif p_kind = 'attendance' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_date', s.session_date, 'session_title', s.title, 'status', s.status,
        'present', (select count(*) from public.ext_attendance a where a.tenant_id = s.tenant_id and a.session_id = s.id and a.status in ('present', 'checked_out')),
        'late', (select count(*) from public.ext_attendance a where a.tenant_id = s.tenant_id and a.session_id = s.id and a.status = 'late'),
        'absent', (select count(*) from public.ext_attendance a where a.tenant_id = s.tenant_id and a.session_id = s.id and a.status = 'absent')
      ) order by s.session_date desc)
      from public.ext_sessions s
      where s.tenant_id = p_tenant_id and private.ext_covers(p_tenant_id, p_actor_id, s.campus_id)
    ), '[]'::jsonb);
  else
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'programme_title', pr.title, 'billing_status', b.billing_status,
        'records', count(*), 'net_paise_total', sum(b.net_paise)
      ))
      from public.ext_billing_records b
      join public.ext_programmes pr on pr.tenant_id = b.tenant_id and pr.id = b.programme_id
      where b.tenant_id = p_tenant_id and private.ext_covers(p_tenant_id, p_actor_id, b.campus_id)
      group by pr.title, b.billing_status
    ), '[]'::jsonb);
  end if;
end $$;

create function public.ext_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.ext_is_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'occurred_at', a.occurred_at, 'action', a.action,
      'actor_user_id', a.actor_user_id, 'campus_id', a.campus_id,
      'student_id', a.student_id, 'ref_type', a.ref_type, 'ref_id', a.ref_id, 'meta', a.meta
    ) order by a.occurred_at desc)
    from (
      select * from public.ext_audit
      where tenant_id = p_tenant_id
        and (campus_id is null or private.ext_covers(p_tenant_id, p_actor_id, campus_id))
      order by occurred_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) a
  ), '[]'::jsonb);
end $$;

create function public.ext_family_overview_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'published_programmes', public.ext_programmes_list_v1(p_tenant_id, p_actor_id, '{}'::jsonb),
    'enrolments', public.ext_enrolments_list_v1(p_tenant_id, p_actor_id, '{}'::jsonb),
    'upcoming_sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'programme_id', s.programme_id, 'programme_title', pr.title,
        'title', s.title, 'session_date', s.session_date, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'venue_label', s.venue_label, 'status', s.status
      ) order by s.session_date asc, s.starts_at asc)
      from public.ext_sessions s
      join public.ext_programmes pr on pr.tenant_id = s.tenant_id and pr.id = s.programme_id
      where s.tenant_id = p_tenant_id and s.session_date >= current_date and s.status <> 'cancelled'
        and exists (
          select 1 from public.ext_enrolments e
          where e.tenant_id = s.tenant_id and e.programme_id = s.programme_id and e.status = 'active'
            and private.family_ok(p_tenant_id, p_actor_id, e.student_id, 'basic')
        )
    ), '[]'::jsonb)
  );
end $$;

-- ============================================================================
-- 5. REVOKE / GRANT EXECUTE ON ALL SECURITY DEFINER FUNCTIONS
-- ============================================================================

revoke all on function private.ext_append_only_guard() from public, anon, authenticated;
grant execute on function private.ext_append_only_guard() to service_role;
revoke all on function private.ext_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.ext_role(uuid, uuid) to service_role;
revoke all on function private.ext_is_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function private.ext_is_admin(uuid, uuid) to service_role;
revoke all on function private.ext_is_staff(uuid, uuid) from public, anon, authenticated;
grant execute on function private.ext_is_staff(uuid, uuid) to service_role;
revoke all on function private.ext_covers(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.ext_covers(uuid, uuid, uuid) to service_role;
revoke all on function private.ext_has_duty(uuid, uuid, text[], uuid) from public, anon, authenticated;
grant execute on function private.ext_has_duty(uuid, uuid, text[], uuid) to service_role;
revoke all on function private.ext_log(uuid, uuid, text, uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.ext_log(uuid, uuid, text, uuid, uuid, text, uuid, jsonb) to service_role;
revoke all on function private.ext_denied(uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function private.ext_denied(uuid, uuid, uuid, text, uuid, text) to service_role;
revoke all on function private.ext_emit(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function private.ext_emit(uuid, text, jsonb, text) to service_role;
revoke all on function private.ext_notify_guardians(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function private.ext_notify_guardians(uuid, uuid, text, text) to service_role;
revoke all on function private.ext_student_exists(uuid, uuid) from public, anon, authenticated;
grant execute on function private.ext_student_exists(uuid, uuid) to service_role;
revoke all on function public.ext_duty_assign_v1(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.ext_duty_assign_v1(uuid, uuid, uuid, text, uuid) to service_role;
revoke all on function public.ext_duty_end_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_duty_end_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_duty_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_duty_list_v1(uuid, uuid) to service_role;
revoke all on function public.ext_my_access_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_my_access_v1(uuid, uuid) to service_role;
revoke all on function public.ext_programme_save_v1(uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.ext_programme_save_v1(uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.ext_programme_status_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ext_programme_status_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.ext_programmes_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_programmes_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_club_link_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_club_link_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_club_links_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_club_links_list_v1(uuid, uuid) to service_role;
revoke all on function public.ext_enrol_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_enrol_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_enrolment_decide_v1(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.ext_enrolment_decide_v1(uuid, uuid, uuid, boolean, text) to service_role;
revoke all on function public.ext_waitlist_promote_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_waitlist_promote_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_enrolment_transfer_v1(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ext_enrolment_transfer_v1(uuid, uuid, uuid, uuid, text) to service_role;
revoke all on function public.ext_enrolment_cancel_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ext_enrolment_cancel_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.ext_enrolments_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_enrolments_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_session_create_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_session_create_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_session_supervision_check_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_session_supervision_check_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_session_status_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ext_session_status_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.ext_sessions_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_sessions_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_staff_assign_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_staff_assign_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_staff_end_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_staff_end_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_staff_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_staff_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_pickup_auth_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_pickup_auth_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_pickup_auth_revoke_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_pickup_auth_revoke_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_pickup_auth_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_pickup_auth_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_checkin_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_checkin_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_checkout_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_checkout_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_attendance_mark_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_attendance_mark_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_attendance_correct_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ext_attendance_correct_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.ext_attendance_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_attendance_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_pickup_events_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_pickup_events_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_billing_create_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_billing_create_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_billing_refund_request_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ext_billing_refund_request_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.ext_billing_refund_decide_v1(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.ext_billing_refund_decide_v1(uuid, uuid, uuid, boolean) to service_role;
revoke all on function public.ext_billing_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_billing_list_v1(uuid, uuid) to service_role;
revoke all on function public.ext_safe_accommodations_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_safe_accommodations_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_notify_programme_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ext_notify_programme_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.ext_dashboard_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_dashboard_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.ext_report_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ext_report_v1(uuid, uuid, text) to service_role;
revoke all on function public.ext_audit_list_v1(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.ext_audit_list_v1(uuid, uuid, integer) to service_role;
revoke all on function public.ext_family_overview_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ext_family_overview_v1(uuid, uuid) to service_role;
