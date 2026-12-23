-- Module 31: Hostel and boarding.
--
-- Owns the physical structure (hostels, buildings, rooms, beds), the boarder lifecycle (application, waitlist, offer, check-in, transfer, check-out,
-- renewal) and hostel operations (roll-call, leave and late-return tracking, restricted incidents, visitors, service requests). It reuses, and does
-- not copy: students and guardians (M3/M4, through private.family_ok), academic sessions (M5), M11 fee structures and invoices (a charge is an M11
-- invoice, issued idempotently), M18 in-app notices and domain events, M22 welfare (an incident only POINTS at M22; no medical detail is stored here),
-- M23 facilities requests, M25 documents and the clearance contract, M27 roles, M28 campus scope. No payment, queue, event bus or workflow engine is added.
-- Everything here is service-role only; the app passes the signed-in school and person, and every function re-checks the role, the campus and the hostel.
-- SQLSTATEs: P0404 not found, 42501 not allowed, 22023 invalid, P0409 conflict (bed taken, no bed free, wrong state, duplicate).

-- ===========================================================================
-- 1. Tables
-- ===========================================================================
create table public.hst_hostels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  kind text not null check (kind in ('boys', 'girls', 'mixed')),
  status text not null default 'active' check (status in ('active', 'closed')),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 4000),
  version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.hst_buildings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  floors integer not null default 1 check (floors between 1 and 40),
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, hostel_id, code),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id) on delete cascade
);
create table public.hst_room_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,29}$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  bed_capacity integer not null check (bed_capacity between 1 and 20),
  facilities text[] not null default '{}' check (cardinality(facilities) <= 20),
  fee_structure_id uuid references public.fee_structures(id),
  status text not null default 'active' check (status in ('active', 'retired')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code)
);
create table public.hst_rooms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null,
  building_id uuid not null,
  room_type_id uuid not null,
  room_no text not null check (room_no ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  floor_no integer not null default 0 check (floor_no between -2 and 40),
  gender text check (gender is null or gender in ('male', 'female')),
  class_labels text[] not null default '{}' check (cardinality(class_labels) <= 20),
  facilities text[] not null default '{}' check (cardinality(facilities) <= 20),
  status text not null default 'active' check (status in ('active', 'maintenance', 'closed')),
  fac_location_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, id, hostel_id), unique (tenant_id, building_id, room_no),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id) on delete cascade,
  foreign key (tenant_id, building_id) references public.hst_buildings (tenant_id, id),
  foreign key (tenant_id, room_type_id) references public.hst_room_types (tenant_id, id)
);
create table public.hst_beds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  room_id uuid not null,
  bed_no text not null check (bed_no ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,9}$'),
  status text not null default 'active' check (status in ('active', 'out_of_service')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, id, room_id), unique (tenant_id, room_id, bed_no),
  foreign key (tenant_id, room_id) references public.hst_rooms (tenant_id, id) on delete cascade
);
create table public.hst_staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('warden', 'assistant_warden', 'matron', 'security', 'mess_incharge')),
  can_decide boolean not null default false,
  status text not null default 'active' check (status in ('active', 'ended')),
  valid_from date not null default current_date, valid_to date,
  assigned_by uuid not null, created_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id) on delete cascade
);
create unique index hst_staff_active_uq on public.hst_staff (tenant_id, hostel_id, user_id, role) where status = 'active';
create index hst_staff_user_idx on public.hst_staff (tenant_id, user_id) where status = 'active';

create table public.hst_applications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null,
  academic_session_id uuid not null,
  hostel_id uuid,
  room_type_id uuid,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'waitlisted', 'rejected', 'withdrawn', 'allocated', 'expired')),
  priority integer not null default 0 check (priority between 0 and 100),
  note text check (note is null or char_length(note) <= 500),
  document_ids uuid[] not null default '{}' check (cardinality(document_ids) <= 10),
  requested_by uuid not null, requested_role text not null,
  decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check ((status in ('approved', 'waitlisted', 'rejected')) = (decided_at is not null) or status in ('allocated', 'expired', 'withdrawn', 'submitted')),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id),
  foreign key (tenant_id, room_type_id) references public.hst_room_types (tenant_id, id)
);
create unique index hst_applications_open_uq on public.hst_applications (tenant_id, student_id, academic_session_id) where status in ('submitted', 'approved', 'waitlisted', 'allocated');
create index hst_applications_queue_idx on public.hst_applications (tenant_id, hostel_id, status, priority desc, created_at);

create table public.hst_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null,
  application_id uuid,
  academic_session_id uuid not null,
  hostel_id uuid not null, room_id uuid not null, bed_id uuid not null,
  status text not null check (status in ('offered', 'accepted', 'checked_in', 'checked_out', 'cancelled', 'expired', 'transferred')),
  valid_from date not null, valid_to date,
  offered_by uuid not null, offered_at timestamptz not null default now(), offer_expires_at timestamptz,
  accepted_by uuid, accepted_at timestamptz,
  check_in_at timestamptz, checked_in_by uuid, check_out_at timestamptz, checked_out_by uuid,
  end_reason text check (end_reason is null or char_length(end_reason) <= 300),
  invoice_id uuid, billing_state text not null default 'pending' check (billing_state in ('pending', 'billed', 'not_required', 'blocked')),
  renewal_of uuid, transferred_from uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (valid_to is null or valid_to >= valid_from),
  check ((status = 'checked_in') = (check_in_at is not null and check_out_at is null) or status in ('checked_out', 'transferred', 'cancelled', 'expired', 'offered', 'accepted')),
  check (status not in ('checked_out') or (check_in_at is not null and check_out_at is not null and check_out_at >= check_in_at)),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id),
  foreign key (tenant_id, room_id, hostel_id) references public.hst_rooms (tenant_id, id, hostel_id),
  foreign key (tenant_id, bed_id, room_id) references public.hst_beds (tenant_id, id, room_id),
  foreign key (tenant_id, application_id) references public.hst_applications (tenant_id, id)
);
-- The backstop for every race: a bed holds one live allocation per session, and a student holds one live allocation per session.
create unique index hst_alloc_bed_live_uq on public.hst_allocations (tenant_id, bed_id, academic_session_id) where status in ('offered', 'accepted', 'checked_in');
create unique index hst_alloc_student_live_uq on public.hst_allocations (tenant_id, student_id, academic_session_id) where status in ('offered', 'accepted', 'checked_in');
create index hst_alloc_hostel_idx on public.hst_allocations (tenant_id, hostel_id, status);
create index hst_alloc_student_idx on public.hst_allocations (tenant_id, student_id, created_at desc);

create table public.hst_transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  allocation_id uuid not null, student_id uuid not null, to_bed_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  new_allocation_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, allocation_id) references public.hst_allocations (tenant_id, id),
  foreign key (tenant_id, to_bed_id) references public.hst_beds (tenant_id, id)
);
create unique index hst_transfers_pending_uq on public.hst_transfers (tenant_id, allocation_id) where status = 'pending';

create table public.hst_leaves (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null, student_id uuid not null, allocation_id uuid not null,
  kind text not null check (kind in ('weekend', 'home', 'medical', 'emergency', 'outing', 'event')),
  from_at timestamptz not null, to_at timestamptz not null,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  escort_name text check (escort_name is null or char_length(escort_name) <= 120),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'cancelled', 'departed', 'returned', 'overdue', 'missing')),
  requested_by uuid not null, requested_role text not null, guardian_confirmed_by uuid,
  decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  departed_at timestamptz, departed_recorded_by uuid, returned_at timestamptz, returned_recorded_by uuid,
  overdue_at timestamptz, missing_at timestamptz, return_note text check (return_note is null or char_length(return_note) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (to_at > from_at and to_at - from_at <= interval '60 days'),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, allocation_id) references public.hst_allocations (tenant_id, id)
);
create index hst_leaves_hostel_idx on public.hst_leaves (tenant_id, hostel_id, status, to_at);
create index hst_leaves_student_idx on public.hst_leaves (tenant_id, student_id, from_at desc);

create table public.hst_rollcalls (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null, roll_date date not null, session text not null check (session in ('morning', 'evening', 'night')),
  status text not null default 'open' check (status in ('open', 'finalized')),
  taken_by uuid not null, finalized_by uuid, finalized_at timestamptz, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, hostel_id, roll_date, session),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id)
);
create table public.hst_rollcall_marks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  rollcall_id uuid not null, student_id uuid not null, allocation_id uuid not null,
  status text not null default 'unmarked' check (status in ('unmarked', 'present', 'absent', 'late', 'on_leave', 'medical_room', 'excused')),
  note text check (note is null or char_length(note) <= 200),
  marked_by uuid, marked_at timestamptz,
  unique (tenant_id, rollcall_id, student_id),
  foreign key (tenant_id, rollcall_id) references public.hst_rollcalls (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, allocation_id) references public.hst_allocations (tenant_id, id)
);
create index hst_marks_student_idx on public.hst_rollcall_marks (tenant_id, student_id, status);

create table public.hst_incidents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null,
  kind text not null check (kind in ('discipline', 'safety', 'health', 'property', 'conduct', 'other')),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  occurred_at timestamptz not null,
  summary text not null check (char_length(btrim(summary)) between 5 and 300),
  details text check (details is null or char_length(details) <= 3000),
  status text not null default 'open' check (status in ('open', 'under_review', 'resolved', 'escalated', 'closed')),
  guardian_visible boolean not null default false,
  welfare_ref text check (welfare_ref is null or welfare_ref ~ '^m22:incident:[0-9a-f-]{36}$'),
  discipline_record_id uuid,
  resolution text check (resolution is null or char_length(resolution) <= 1000),
  reported_by uuid not null, reviewed_by uuid, closed_at timestamptz,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id)
);
create table public.hst_incident_students (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  incident_id uuid not null, student_id uuid not null,
  role text not null default 'involved' check (role in ('involved', 'victim', 'witness')),
  primary key (tenant_id, incident_id, student_id),
  foreign key (tenant_id, incident_id) references public.hst_incidents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index hst_incident_students_idx on public.hst_incident_students (tenant_id, student_id);

create table public.hst_visitors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null, student_id uuid not null,
  visitor_name text not null check (char_length(btrim(visitor_name)) between 2 and 120),
  phone text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  relationship text not null check (char_length(btrim(relationship)) between 2 and 40),
  id_proof_type text not null check (id_proof_type in ('driving_license', 'pan', 'voter_id', 'passport', 'aadhaar_masked', 'school_id', 'other')),
  id_proof_last4 text check (id_proof_last4 is null or id_proof_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  purpose text not null check (char_length(btrim(purpose)) between 3 and 200),
  expected_at timestamptz not null,
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'checked_in', 'checked_out', 'cancelled', 'expired')),
  guardian_match boolean not null default false,
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  in_at timestamptz, out_at timestamptz, gate_visitor_id uuid,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (out_at is null or in_at is null or out_at >= in_at),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index hst_visitors_hostel_idx on public.hst_visitors (tenant_id, hostel_id, status, expected_at);

create table public.hst_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hostel_id uuid not null, room_id uuid, student_id uuid,
  kind text not null check (kind in ('maintenance', 'complaint', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text check (description is null or char_length(description) <= 1500),
  status text not null default 'open' check (status in ('open', 'forwarded', 'resolved', 'closed')),
  fac_request_id uuid, desk_ticket_id uuid,
  raised_by uuid not null, resolved_by uuid, resolution text check (resolution is null or char_length(resolution) <= 500),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id),
  foreign key (tenant_id, room_id) references public.hst_rooms (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index hst_requests_hostel_idx on public.hst_requests (tenant_id, hostel_id, status);

create table public.hst_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, actor_role text,
  hostel_id uuid, campus_id uuid, student_id uuid,
  ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 3000)
);
create index hst_events_hostel_idx on public.hst_events (tenant_id, hostel_id, occurred_at desc);
create index hst_events_ref_idx on public.hst_events (tenant_id, ref_type, ref_id);

alter table public.hst_hostels enable row level security;        alter table public.hst_hostels force row level security;
alter table public.hst_buildings enable row level security;      alter table public.hst_buildings force row level security;
alter table public.hst_room_types enable row level security;     alter table public.hst_room_types force row level security;
alter table public.hst_rooms enable row level security;          alter table public.hst_rooms force row level security;
alter table public.hst_beds enable row level security;           alter table public.hst_beds force row level security;
alter table public.hst_staff enable row level security;          alter table public.hst_staff force row level security;
alter table public.hst_applications enable row level security;   alter table public.hst_applications force row level security;
alter table public.hst_allocations enable row level security;    alter table public.hst_allocations force row level security;
alter table public.hst_transfers enable row level security;      alter table public.hst_transfers force row level security;
alter table public.hst_leaves enable row level security;         alter table public.hst_leaves force row level security;
alter table public.hst_rollcalls enable row level security;      alter table public.hst_rollcalls force row level security;
alter table public.hst_rollcall_marks enable row level security; alter table public.hst_rollcall_marks force row level security;
alter table public.hst_incidents enable row level security;      alter table public.hst_incidents force row level security;
alter table public.hst_incident_students enable row level security; alter table public.hst_incident_students force row level security;
alter table public.hst_visitors enable row level security;       alter table public.hst_visitors force row level security;
alter table public.hst_requests enable row level security;       alter table public.hst_requests force row level security;
alter table public.hst_events enable row level security;         alter table public.hst_events force row level security;

revoke all on public.hst_hostels, public.hst_buildings, public.hst_room_types, public.hst_rooms, public.hst_beds, public.hst_staff, public.hst_applications, public.hst_allocations,
  public.hst_transfers, public.hst_leaves, public.hst_rollcalls, public.hst_rollcall_marks, public.hst_incidents, public.hst_incident_students, public.hst_visitors, public.hst_requests, public.hst_events from public, anon, authenticated;
grant select, insert, update, delete on public.hst_hostels, public.hst_buildings, public.hst_room_types, public.hst_rooms, public.hst_beds, public.hst_staff, public.hst_applications, public.hst_allocations,
  public.hst_transfers, public.hst_leaves, public.hst_rollcalls, public.hst_rollcall_marks, public.hst_incidents, public.hst_incident_students, public.hst_visitors, public.hst_requests to service_role;
grant select, insert on public.hst_events to service_role;

-- ===========================================================================
-- 2. The audit log cannot change
-- ===========================================================================
create function private.hst_events_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'the hostel audit log cannot be changed' using errcode = '42501';
end $$;
create trigger hst_events_no_change before update or delete on public.hst_events for each row execute function private.hst_events_immutable();
create function private.hst_events_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'the hostel audit log cannot be changed' using errcode = '42501'; end $$;
create trigger hst_events_no_truncate before truncate on public.hst_events for each statement execute function private.hst_events_no_truncate();

-- A finalized roll-call is a record: its marks and header do not change afterwards.
create function private.hst_rollcall_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if tg_table_name = 'hst_rollcalls' then
    if tg_op = 'DELETE' then if old.status = 'finalized' then raise exception 'a finalized roll-call cannot be deleted' using errcode = '42501'; end if; return old; end if;
    if old.status = 'finalized' then raise exception 'a finalized roll-call cannot change' using errcode = '42501'; end if;
    return new;
  end if;
  select status into v_status from public.hst_rollcalls where tenant_id = coalesce(new.tenant_id, old.tenant_id) and id = coalesce(new.rollcall_id, old.rollcall_id);
  if v_status = 'finalized' then raise exception 'a finalized roll-call cannot change' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger hst_rollcalls_guard before update or delete on public.hst_rollcalls for each row execute function private.hst_rollcall_guard();
create trigger hst_marks_guard before update or delete on public.hst_rollcall_marks for each row execute function private.hst_rollcall_guard();

-- ===========================================================================
-- 3. Helpers: who may do what, in which hostel, on which campus
-- ===========================================================================
create function private.hst_event(p_tenant uuid, p_actor uuid, p_action text, p_hostel uuid, p_student uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.hst_events (tenant_id, action, actor_user_id, actor_role, hostel_id, campus_id, student_id, ref_type, ref_id, meta)
  values (p_tenant, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor),
          p_hostel, (select h.campus_id from public.hst_hostels h where h.tenant_id = p_tenant and h.id = p_hostel), p_student, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;

-- Principals and super admins without a narrowing designation (M27's bar) administer hostels, inside their campus scope (M28).
create function private.hst_is_admin(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.hst_covers(p_tenant uuid, p_actor uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return p_campus::text in (select jsonb_array_elements_text(v->'campus_ids'));
end $$;
create function private.hst_hostel(p_tenant uuid, p_id uuid) returns public.hst_hostels language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels;
begin
  select * into h from public.hst_hostels where tenant_id = p_tenant and id = p_id;
  if not found then raise exception 'hostel not found' using errcode = 'P0404'; end if;
  return h;
end $$;
-- Capabilities: manage (structure, staff, fees, closing), decide (applications, offers, transfers, leave, visitors), operate (roll-call, departures
-- and returns, visitor entry, requests), view, incident (restricted records).
create function private.hst_can(p_tenant uuid, p_actor uuid, p_hostel uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels; s record;
begin
  select * into h from public.hst_hostels where tenant_id = p_tenant and id = p_hostel;
  if not found then return false; end if;
  if private.hst_is_admin(p_tenant, p_actor) then return private.hst_covers(p_tenant, p_actor, h.campus_id); end if;
  if p_cap = 'manage' then return false; end if;
  for s in select st.role, st.can_decide from public.hst_staff st join public.tenant_memberships m on m.tenant_id = st.tenant_id and m.user_id = st.user_id and m.status = 'active'
            where st.tenant_id = p_tenant and st.hostel_id = p_hostel and st.user_id = p_actor and st.status = 'active' and (st.valid_to is null or st.valid_to >= current_date) and m.role::text not in ('parent', 'student') loop
    if p_cap = 'view' then return true; end if;
    if p_cap = 'operate' and s.role in ('warden', 'assistant_warden', 'matron', 'security') then return true; end if;
    if p_cap = 'incident' and s.role in ('warden', 'assistant_warden', 'matron') then return true; end if;
    if p_cap = 'decide' and (s.role = 'warden' or (s.role = 'assistant_warden' and s.can_decide)) then return true; end if;
  end loop;
  return false;
end $$;
create function private.hst_need(p_tenant uuid, p_actor uuid, p_hostel uuid, p_cap text) returns public.hst_hostels language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_hostel(p_tenant, p_hostel);
begin
  if not private.hst_can(p_tenant, p_actor, p_hostel, p_cap) then raise exception 'not allowed' using errcode = '42501'; end if;
  return h;
end $$;
-- Hostels this person may see for a capability (for lists and reports).
create function private.hst_hostels_for(p_tenant uuid, p_actor uuid, p_cap text) returns setof public.hst_hostels language sql stable security definer set search_path = '' as $$
  select h.* from public.hst_hostels h where h.tenant_id = p_tenant and private.hst_can(p_tenant, p_actor, h.id, p_cap)
$$;
-- A person is a family member of a student (M4's rule decides: verified link, no custody restriction, category granted).
create function private.hst_family_ok(p_tenant uuid, p_actor uuid, p_student uuid, p_category text default 'basic') returns boolean language sql stable security definer set search_path = '' as $$
  select private.family_ok(p_tenant, p_actor, p_student, p_category)
$$;
create function private.hst_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if;
  return p;
end $$;
-- Guardian users of a student (in-app notices go to them; M18 delivers anything beyond in-app from the domain event).
create function private.hst_notify_guardians(p_tenant uuid, p_student uuid, p_title text, p_body text) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; g record;
begin
  for g in select distinct gu.user_id from public.student_guardians sg join public.guardians gu on gu.tenant_id = sg.tenant_id and gu.id = sg.guardian_id
            where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.receives_alerts and gu.user_id is not null loop
    if private.family_ok(p_tenant, g.user_id, p_student, 'communications') then perform private.notify(p_tenant, g.user_id, 'system', p_title, p_body, null); n := n + 1; end if;
  end loop;
  return n;
end $$;
create function private.hst_notify_staff(p_tenant uuid, p_hostel uuid, p_roles text[], p_title text, p_body text) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; s record;
begin
  for s in select distinct st.user_id from public.hst_staff st where st.tenant_id = p_tenant and st.hostel_id = p_hostel and st.status = 'active' and st.role = any(p_roles) loop
    perform private.notify(p_tenant, s.user_id, 'system', p_title, p_body, null); n := n + 1;
  end loop;
  return n;
end $$;
-- The campus a student currently belongs to (M28 placement), or null.
create function private.hst_student_campus(p_tenant uuid, p_student uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_to is null
$$;
-- May this student live in this hostel and room? Gender, campus and class rules; the student must be an active, unerased student.
create function private.hst_eligible(p_tenant uuid, p_student uuid, p_hostel uuid, p_room uuid default null) returns void language plpgsql stable security definer set search_path = '' as $$
declare s public.students; h public.hst_hostels; r public.hst_rooms; v_campus uuid;
begin
  select * into s from public.students where tenant_id = p_tenant and id = p_student;
  if not found or s.erased_at is not null then raise exception 'student not found' using errcode = 'P0404'; end if;
  if s.status <> 'active' then raise exception 'only an active student can be placed in a hostel' using errcode = '22023'; end if;
  select * into h from public.hst_hostels where tenant_id = p_tenant and id = p_hostel;
  if h.status <> 'active' then raise exception 'this hostel is closed' using errcode = 'P0409'; end if;
  if h.kind <> 'mixed' and (s.gender is null or (h.kind = 'boys' and s.gender <> 'male') or (h.kind = 'girls' and s.gender <> 'female')) then raise exception 'this hostel is not open to this student' using errcode = '22023'; end if;
  v_campus := private.hst_student_campus(p_tenant, p_student);
  if h.campus_id is not null and v_campus is not null and v_campus <> h.campus_id then raise exception 'the student belongs to a different campus' using errcode = '22023'; end if;
  if p_room is not null then
    select * into r from public.hst_rooms where tenant_id = p_tenant and id = p_room;
    if r.status <> 'active' then raise exception 'this room is not available' using errcode = 'P0409'; end if;
    if r.gender is not null and (s.gender is distinct from r.gender) then raise exception 'this room is not open to this student' using errcode = '22023'; end if;
    if cardinality(r.class_labels) > 0 and not (s.class_label = any(r.class_labels)) then raise exception 'this room is not open to this class' using errcode = '22023'; end if;
  end if;
end $$;

-- ===========================================================================
-- 4. Occupancy (one definition, used by lists, dashboards and reports)
-- ===========================================================================
create function private.hst_occupancy(p_tenant uuid, p_hostel uuid, p_on date default current_date) returns jsonb language sql stable security definer set search_path = '' as $$
  with beds as (
    select b.id from public.hst_beds b join public.hst_rooms r on r.tenant_id = b.tenant_id and r.id = b.room_id
     where b.tenant_id = p_tenant and r.hostel_id = p_hostel and b.status = 'active' and r.status = 'active'
  ), live as (
    select a.status, a.bed_id from public.hst_allocations a
     where a.tenant_id = p_tenant and a.hostel_id = p_hostel and a.status in ('offered', 'accepted', 'checked_in') and a.valid_from <= p_on and (a.valid_to is null or a.valid_to >= p_on)
  )
  select jsonb_build_object(
    'beds_total', (select count(*) from beds),
    'occupied', (select count(*) from live where status = 'checked_in'),
    'reserved', (select count(*) from live where status in ('offered', 'accepted')),
    'vacant', greatest((select count(*) from beds) - (select count(*) from live where bed_id in (select id from beds)), 0),
    'upcoming', (select count(*) from public.hst_allocations a where a.tenant_id = p_tenant and a.hostel_id = p_hostel and a.status in ('offered', 'accepted') and a.valid_from > p_on),
    'waitlisted', (select count(*) from public.hst_applications x where x.tenant_id = p_tenant and x.status = 'waitlisted' and (x.hostel_id = p_hostel or x.hostel_id is null)))
$$;

-- ===========================================================================
-- 5. Hostels, buildings, room types, rooms, beds
-- ===========================================================================
create function public.hst_hostel_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if not private.hst_is_admin(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if not private.hst_covers(p_tenant_id, p_actor_id, v_campus) then raise exception 'not allowed for this campus' using errcode = '42501'; end if;
  begin
    insert into public.hst_hostels (tenant_id, campus_id, code, name, kind, settings, created_by)
    values (p_tenant_id, v_campus, btrim(p->>'code'), btrim(p->>'name'), p->>'kind', coalesce(p->'settings', '{}'::jsonb), p_actor_id) returning * into h;
  exception when unique_violation then raise exception 'a hostel with this code already exists' using errcode = 'P0409';
            when check_violation or not_null_violation then raise exception 'a hostel value is missing or out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'hostel.created', h.id, null, 'hostel', h.id, jsonb_build_object('kind', h.kind));
  return to_jsonb(h) - 'tenant_id';
end $$;

create function public.hst_hostel_update_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'manage'); n public.hst_hostels;
begin
  if p_expected_version is not null and h.version <> p_expected_version then raise exception 'the hostel changed; reload it' using errcode = 'P0409'; end if;
  if p->>'status' = 'closed' and exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.status in ('offered', 'accepted', 'checked_in')) then
    raise exception 'a hostel with live allocations cannot be closed' using errcode = 'P0409'; end if;
  begin
    update public.hst_hostels set name = coalesce(nullif(btrim(p->>'name'), ''), name), status = coalesce(p->>'status', status), settings = coalesce(p->'settings', settings), version = version + 1, updated_at = now() where id = h.id returning * into n;
  exception when check_violation then raise exception 'a hostel value is out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'hostel.updated', h.id, null, 'hostel', h.id, jsonb_build_object('status', n.status));
  return to_jsonb(n) - 'tenant_id';
end $$;

create function public.hst_hostel_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((select jsonb_agg(to_jsonb(h) - 'tenant_id' || jsonb_build_object('occupancy', private.hst_occupancy(p_tenant_id, h.id), 'my_access', (select jsonb_agg(c) from (values ('manage'), ('decide'), ('operate'), ('incident'), ('view')) v(c) where private.hst_can(p_tenant_id, p_actor_id, h.id, c))) order by h.code)
    from private.hst_hostels_for(p_tenant_id, p_actor_id, 'view') h where (nullif(p->>'status', '') is null or h.status = p->>'status')), '[]'::jsonb);
end $$;

create function public.hst_hostel_get_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return to_jsonb(h) - 'tenant_id' || jsonb_build_object('occupancy', private.hst_occupancy(p_tenant_id, h.id),
    'buildings', coalesce((select jsonb_agg(to_jsonb(b) - 'tenant_id' order by b.code) from public.hst_buildings b where b.tenant_id = p_tenant_id and b.hostel_id = h.id), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_id', s.user_id, 'role', s.role, 'can_decide', s.can_decide, 'valid_from', s.valid_from, 'valid_to', s.valid_to) order by s.role) from public.hst_staff s where s.tenant_id = p_tenant_id and s.hostel_id = h.id and s.status = 'active'), '[]'::jsonb));
end $$;

create function public.hst_building_set_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'manage'); b public.hst_buildings;
begin
  begin
    insert into public.hst_buildings (tenant_id, hostel_id, code, name, floors) values (p_tenant_id, h.id, btrim(p->>'code'), btrim(p->>'name'), coalesce((p->>'floors')::int, 1))
    on conflict (tenant_id, hostel_id, code) do update set name = excluded.name, floors = excluded.floors, status = coalesce(p->>'status', public.hst_buildings.status) returning * into b;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'a building value is missing or out of range' using errcode = '22023'; end;
  if b.status = 'closed' and exists (select 1 from public.hst_allocations a join public.hst_rooms r on r.tenant_id = a.tenant_id and r.id = a.room_id where a.tenant_id = p_tenant_id and r.building_id = b.id and a.status in ('offered', 'accepted', 'checked_in')) then
    raise exception 'a building with live allocations cannot be closed' using errcode = 'P0409'; end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'building.saved', h.id, null, 'building', b.id, jsonb_build_object('status', b.status));
  return to_jsonb(b) - 'tenant_id';
end $$;

create function public.hst_room_type_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hst_room_types; v_fee uuid := nullif(p->>'fee_structure_id', '')::uuid;
begin
  if not private.hst_is_admin(p_tenant_id, p_actor_id) or not private.hst_covers(p_tenant_id, p_actor_id, null) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_fee is not null and not exists (select 1 from public.fee_structures f where f.tenant_id = p_tenant_id and f.id = v_fee) then raise exception 'fee structure not found' using errcode = 'P0404'; end if;
  begin
    insert into public.hst_room_types (tenant_id, code, name, bed_capacity, facilities, fee_structure_id, status)
    values (p_tenant_id, p->>'code', btrim(p->>'name'), (p->>'bed_capacity')::int, coalesce(array(select jsonb_array_elements_text(coalesce(p->'facilities', '[]'::jsonb))), '{}'), v_fee, coalesce(p->>'status', 'active'))
    on conflict (tenant_id, code) do update set name = excluded.name, bed_capacity = excluded.bed_capacity, facilities = excluded.facilities, fee_structure_id = excluded.fee_structure_id, status = excluded.status returning * into t;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'a room type value is missing or out of range' using errcode = '22023'; end;
  if exists (select 1 from public.hst_rooms r where r.tenant_id = p_tenant_id and r.room_type_id = t.id and (select count(*) from public.hst_beds b where b.tenant_id = r.tenant_id and b.room_id = r.id) > t.bed_capacity) then
    raise exception 'a room already has more beds than this capacity' using errcode = 'P0409'; end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'room_type.saved', null, null, 'room_type', t.id, jsonb_build_object('bed_capacity', t.bed_capacity));
  return to_jsonb(t) - 'tenant_id';
end $$;

create function public.hst_room_type_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hst_is_admin(p_tenant_id, p_actor_id) and not exists (select 1 from private.hst_hostels_for(p_tenant_id, p_actor_id, 'view')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) - 'tenant_id' order by t.code) from public.hst_room_types t where t.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;

create function public.hst_room_set_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'manage'); r public.hst_rooms; v_id uuid := nullif(p->>'id', '')::uuid; v_old public.hst_rooms;
        v_fac uuid := nullif(p->>'fac_location_id', '')::uuid; v_status text := p->>'status';
begin
  if not exists (select 1 from public.hst_buildings b where b.tenant_id = p_tenant_id and b.hostel_id = h.id and b.id = (p->>'building_id')::uuid) then raise exception 'building not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.hst_room_types t where t.tenant_id = p_tenant_id and t.id = (p->>'room_type_id')::uuid and t.status = 'active') then raise exception 'room type not found' using errcode = 'P0404'; end if;
  if v_fac is not null and not exists (select 1 from public.fac_locations l where l.tenant_id = p_tenant_id and l.id = v_fac) then raise exception 'facilities location not found' using errcode = 'P0404'; end if;
  if v_id is not null then
    select * into v_old from public.hst_rooms where tenant_id = p_tenant_id and id = v_id and hostel_id = h.id;
    if not found then raise exception 'room not found' using errcode = 'P0404'; end if;
    if v_status in ('maintenance', 'closed') and exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.room_id = v_id and a.status in ('offered', 'accepted', 'checked_in')) then
      raise exception 'a room with live allocations cannot be taken out of use' using errcode = 'P0409'; end if;
    update public.hst_rooms set room_type_id = (p->>'room_type_id')::uuid, floor_no = coalesce((p->>'floor_no')::int, floor_no), gender = case when p ? 'gender' then nullif(p->>'gender', '') else gender end,
      class_labels = case when p ? 'class_labels' then array(select jsonb_array_elements_text(p->'class_labels')) else class_labels end,
      facilities = case when p ? 'facilities' then array(select jsonb_array_elements_text(p->'facilities')) else facilities end,
      status = coalesce(v_status, status), fac_location_id = coalesce(v_fac, fac_location_id), version = version + 1, updated_at = now() where id = v_id returning * into r;
  else
    begin
      insert into public.hst_rooms (tenant_id, hostel_id, building_id, room_type_id, room_no, floor_no, gender, class_labels, facilities, status, fac_location_id)
      values (p_tenant_id, h.id, (p->>'building_id')::uuid, (p->>'room_type_id')::uuid, p->>'room_no', coalesce((p->>'floor_no')::int, 0), nullif(p->>'gender', ''),
              coalesce(array(select jsonb_array_elements_text(coalesce(p->'class_labels', '[]'::jsonb))), '{}'), coalesce(array(select jsonb_array_elements_text(coalesce(p->'facilities', '[]'::jsonb))), '{}'), coalesce(v_status, 'active'), v_fac) returning * into r;
    exception when unique_violation then raise exception 'this room number already exists in the building' using errcode = 'P0409'; end;
  end if;
  if h.kind = 'boys' and r.gender = 'female' or h.kind = 'girls' and r.gender = 'male' then raise exception 'the room gender conflicts with the hostel' using errcode = '22023'; end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'room.saved', h.id, null, 'room', r.id, jsonb_build_object('status', r.status));
  return to_jsonb(r) - 'tenant_id';
exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'a room value is missing or out of range' using errcode = '22023';
end $$;

-- Adds beds to a room up to its room type's capacity (A1, A2 ...). Safe to call again: it only adds what is missing.
create function public.hst_beds_generate_v1(p_tenant_id uuid, p_actor_id uuid, p_room_id uuid, p_count integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.hst_rooms; t public.hst_room_types; h public.hst_hostels; v_have integer; v_want integer; i integer;
begin
  select * into r from public.hst_rooms where tenant_id = p_tenant_id and id = p_room_id for update;
  if not found then raise exception 'room not found' using errcode = 'P0404'; end if;
  h := private.hst_need(p_tenant_id, p_actor_id, r.hostel_id, 'manage');
  select * into t from public.hst_room_types where tenant_id = p_tenant_id and id = r.room_type_id;
  select count(*) into v_have from public.hst_beds where tenant_id = p_tenant_id and room_id = r.id;
  v_want := coalesce(p_count, t.bed_capacity);
  if v_want > t.bed_capacity or v_want < 1 then raise exception 'a % room holds at most % beds', t.code, t.bed_capacity using errcode = '22023'; end if;
  for i in v_have + 1 .. v_want loop insert into public.hst_beds (tenant_id, room_id, bed_no) values (p_tenant_id, r.id, 'B' || i); end loop;
  perform private.hst_event(p_tenant_id, p_actor_id, 'beds.generated', h.id, null, 'room', r.id, jsonb_build_object('beds', greatest(v_want, v_have)));
  return jsonb_build_object('room_id', r.id, 'beds', (select count(*) from public.hst_beds where tenant_id = p_tenant_id and room_id = r.id));
end $$;

create function public.hst_bed_status_v1(p_tenant_id uuid, p_actor_id uuid, p_bed_id uuid, p_status text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare b public.hst_beds; r public.hst_rooms;
begin
  if p_status not in ('active', 'out_of_service') then raise exception 'status is active or out_of_service' using errcode = '22023'; end if;
  select * into b from public.hst_beds where tenant_id = p_tenant_id and id = p_bed_id for update;
  if not found then raise exception 'bed not found' using errcode = 'P0404'; end if;
  select * into r from public.hst_rooms where tenant_id = p_tenant_id and id = b.room_id;
  perform private.hst_need(p_tenant_id, p_actor_id, r.hostel_id, 'manage');
  if p_status = 'out_of_service' and exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.bed_id = b.id and a.status in ('offered', 'accepted', 'checked_in')) then
    raise exception 'a bed with a live allocation cannot be taken out of service' using errcode = 'P0409'; end if;
  update public.hst_beds set status = p_status where id = b.id;
  perform private.hst_event(p_tenant_id, p_actor_id, 'bed.status_changed', r.hostel_id, null, 'bed', b.id, jsonb_build_object('status', p_status));
  return jsonb_build_object('id', b.id, 'status', p_status);
end $$;

-- Rooms and beds of a hostel with who is in each bed today. Names are for people who run the hostel; this is a staff view.
create function public.hst_structure_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return jsonb_build_object('hostel_id', h.id, 'occupancy', private.hst_occupancy(p_tenant_id, h.id), 'rooms', coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'building_id', r.building_id, 'room_no', r.room_no, 'floor_no', r.floor_no, 'status', r.status, 'gender', r.gender, 'class_labels', r.class_labels, 'facilities', r.facilities, 'room_type', t.code, 'bed_capacity', t.bed_capacity,
      'beds', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'bed_no', b.bed_no, 'status', b.status,
          'allocation', (select jsonb_build_object('id', a.id, 'status', a.status, 'student_id', a.student_id, 'student_name', s.full_name, 'class_label', s.class_label)
                           from public.hst_allocations a join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id
                          where a.tenant_id = b.tenant_id and a.bed_id = b.id and a.status in ('offered', 'accepted', 'checked_in') and a.valid_from <= current_date and (a.valid_to is null or a.valid_to >= current_date) limit 1)) order by b.bed_no)
                         from public.hst_beds b where b.tenant_id = r.tenant_id and b.room_id = r.id), '[]'::jsonb)) order by r.room_no)
      from public.hst_rooms r join public.hst_room_types t on t.tenant_id = r.tenant_id and t.id = r.room_type_id where r.tenant_id = p_tenant_id and r.hostel_id = h.id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 6. Staff
-- ===========================================================================
create function public.hst_staff_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_user_id uuid, p_role text, p_can_decide boolean default false, p_valid_to date default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'manage'); s public.hst_staff; v_role text;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active';
  if v_role is null or v_role in ('parent', 'student') then raise exception 'only active school staff can be assigned to a hostel' using errcode = '22023'; end if;
  if h.campus_id is not null and not private.campus_allows_user(p_tenant_id, p_user_id, h.campus_id) then raise exception 'this staff member is not scoped to the hostel campus' using errcode = '22023'; end if;
  begin
    insert into public.hst_staff (tenant_id, hostel_id, user_id, role, can_decide, valid_to, assigned_by) values (p_tenant_id, h.id, p_user_id, p_role, coalesce(p_can_decide, false), p_valid_to, p_actor_id) returning * into s;
  exception when unique_violation then raise exception 'this person already has this role in the hostel' using errcode = 'P0409';
            when check_violation then raise exception 'a staff value is out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'staff.assigned', h.id, null, 'staff', s.id, jsonb_build_object('role', p_role, 'user_id', p_user_id));
  perform private.notify(p_tenant_id, p_user_id, 'system', 'Hostel duty assigned', 'You have been assigned to ' || h.name || ' as ' || replace(p_role, '_', ' ') || '.', null);
  return to_jsonb(s) - 'tenant_id';
end $$;

create function public.hst_staff_end_v1(p_tenant_id uuid, p_actor_id uuid, p_staff_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hst_staff;
begin
  select * into s from public.hst_staff where tenant_id = p_tenant_id and id = p_staff_id for update;
  if not found then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, s.hostel_id, 'manage');
  if s.status = 'ended' then return jsonb_build_object('id', s.id, 'status', 'ended'); end if;
  update public.hst_staff set status = 'ended', valid_to = least(coalesce(valid_to, current_date), current_date) where id = s.id;
  perform private.hst_event(p_tenant_id, p_actor_id, 'staff.ended', s.hostel_id, null, 'staff', s.id, jsonb_build_object('role', s.role, 'user_id', s.user_id));
  return jsonb_build_object('id', s.id, 'status', 'ended');
end $$;

create function public.hst_staff_list_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_id', s.user_id, 'role', s.role, 'can_decide', s.can_decide, 'status', s.status, 'valid_from', s.valid_from, 'valid_to', s.valid_to) order by s.status, s.role) from public.hst_staff s where s.tenant_id = p_tenant_id and s.hostel_id = h.id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 7. Domain events (M18 and M29 react to these; payloads carry ids and status only, never a reason, name or detail)
-- ===========================================================================
create function private.hst_emit(p_tenant uuid, p_type text, p_payload jsonb, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, p_payload, left(p_key, 200))
$$;

-- A decision the database refuses on purpose (deciding your own request) is returned as data, so its audit row survives; the service turns it into HTTP 403.
create function private.hst_denied(p_tenant uuid, p_actor uuid, p_hostel uuid, p_ref_type text, p_ref uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.hst_event(p_tenant, p_actor, 'security.' || p_reason, p_hostel, null, p_ref_type, p_ref, '{}'::jsonb);
  return jsonb_build_object('denied', p_reason);
end $$;

-- ===========================================================================
-- 8. Applications and the waitlist
-- ===========================================================================
create function public.hst_apply_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_student uuid := (p->>'student_id')::uuid; v_session uuid := (p->>'academic_session_id')::uuid; v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_type uuid := nullif(p->>'room_type_id', '')::uuid;
        v_key text := private.hst_idem(p->>'idempotency_key'); v_docs uuid[] := coalesce(array(select jsonb_array_elements_text(coalesce(p->'document_ids', '[]'::jsonb))::uuid), '{}'); v_role text; a public.hst_applications;
begin
  select * into a from public.hst_applications where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if a.requested_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(a) - 'tenant_id';
  end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_role in ('parent', 'student') then
    if not private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif v_hostel is null then
    if not private.hst_is_admin(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif not private.hst_can(p_tenant_id, p_actor_id, v_hostel, 'decide') then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.academic_sessions s where s.tenant_id = p_tenant_id and s.id = v_session and s.status <> 'archived') then raise exception 'academic session not found' using errcode = 'P0404'; end if;
  if v_hostel is not null then perform private.hst_eligible(p_tenant_id, v_student, v_hostel); else perform private.hst_eligible(p_tenant_id, v_student, (select h.id from public.hst_hostels h where h.tenant_id = p_tenant_id and h.status = 'active' and (h.kind = 'mixed' or h.kind = case (select s.gender from public.students s where s.tenant_id = p_tenant_id and s.id = v_student) when 'male' then 'boys' when 'female' then 'girls' end) limit 1)); end if;
  if v_type is not null and not exists (select 1 from public.hst_room_types t where t.tenant_id = p_tenant_id and t.id = v_type and t.status = 'active') then raise exception 'room type not found' using errcode = 'P0404'; end if;
  if cardinality(v_docs) > 0 and (select count(*) from public.documents d where d.tenant_id = p_tenant_id and d.id = any(v_docs) and d.subject_kind = 'student' and d.subject_id = v_student and d.status = 'active') <> cardinality(v_docs) then
    raise exception 'a supporting document was not found for this student' using errcode = 'P0404'; end if;
  if exists (select 1 from public.hst_allocations x where x.tenant_id = p_tenant_id and x.student_id = v_student and x.academic_session_id = v_session and x.status in ('offered', 'accepted', 'checked_in')) then raise exception 'this student already has a hostel place for the session' using errcode = 'P0409'; end if;
  begin
    insert into public.hst_applications (tenant_id, student_id, academic_session_id, hostel_id, room_type_id, note, document_ids, requested_by, requested_role, idempotency_key)
    values (p_tenant_id, v_student, v_session, v_hostel, v_type, nullif(btrim(p->>'note'), ''), v_docs, p_actor_id, v_role, v_key) returning * into a;
  exception when unique_violation then raise exception 'this student already has an open hostel application for the session' using errcode = 'P0409';
            when check_violation then raise exception 'an application value is out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'application.submitted', a.hostel_id, a.student_id, 'application', a.id, jsonb_build_object('session_id', v_session));
  perform private.hst_emit(p_tenant_id, 'hostel.application.submitted', jsonb_build_object('application_id', a.id, 'student_id', a.student_id, 'hostel_id', a.hostel_id), 'hst:app:' || a.id);
  if a.hostel_id is not null then perform private.hst_notify_staff(p_tenant_id, a.hostel_id, array['warden'], 'New hostel application', 'A hostel application is waiting for a decision.'); end if;
  return to_jsonb(a) - 'tenant_id';
end $$;

create function public.hst_application_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0); v_out jsonb;
begin
  if v_student is not null and private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'status', x.status, 'hostel_id', x.hostel_id, 'academic_session_id', x.academic_session_id, 'created_at', x.created_at, 'decided_at', x.decided_at, 'decision_note', x.decision_note) order by x.created_at desc)
      from public.hst_applications x where x.tenant_id = p_tenant_id and x.student_id = v_student), '[]'::jsonb);
  end if;
  if not private.hst_is_admin(p_tenant_id, p_actor_id) and not exists (select 1 from private.hst_hostels_for(p_tenant_id, p_actor_id, 'decide')) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(r order by (r->>'priority')::int desc, r->>'created_at'), '[]'::jsonb) into v_out from (
    select jsonb_build_object('id', x.id, 'student_id', x.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'gender', s.gender, 'academic_session_id', x.academic_session_id, 'hostel_id', x.hostel_id, 'room_type_id', x.room_type_id,
             'status', x.status, 'priority', x.priority, 'note', x.note, 'document_ids', x.document_ids, 'requested_by', x.requested_by, 'requested_role', x.requested_role, 'decided_by', x.decided_by, 'decided_at', x.decided_at, 'decision_note', x.decision_note, 'created_at', x.created_at,
             'waitlist_position', case when x.status = 'waitlisted' then (select count(*) + 1 from public.hst_applications w where w.tenant_id = x.tenant_id and w.status = 'waitlisted' and w.hostel_id is not distinct from x.hostel_id and (w.priority > x.priority or (w.priority = x.priority and w.created_at < x.created_at))) end) r
      from public.hst_applications x join public.students s on s.tenant_id = x.tenant_id and s.id = x.student_id
     where x.tenant_id = p_tenant_id and (v_student is null or x.student_id = v_student)
       and (nullif(p->>'status', '') is null or x.status = p->>'status') and (nullif(p->>'hostel_id', '') is null or x.hostel_id = (p->>'hostel_id')::uuid) and (nullif(p->>'academic_session_id', '') is null or x.academic_session_id = (p->>'academic_session_id')::uuid)
       and ((x.hostel_id is null and private.hst_is_admin(p_tenant_id, p_actor_id) and private.hst_covers(p_tenant_id, p_actor_id, private.hst_student_campus(p_tenant_id, x.student_id))) or (x.hostel_id is not null and private.hst_can(p_tenant_id, p_actor_id, x.hostel_id, 'decide')))
     order by x.priority desc, x.created_at limit v_limit offset v_off) q;
  return v_out;
end $$;

create function public.hst_application_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_application_id uuid, p_decision text, p_note text default null, p_priority integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hst_applications; v_new text;
begin
  if p_decision not in ('approve', 'waitlist', 'reject') then raise exception 'decision is approve, waitlist or reject' using errcode = '22023'; end if;
  select * into a from public.hst_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.hostel_id is not null then perform private.hst_need(p_tenant_id, p_actor_id, a.hostel_id, 'decide');
  elsif not (private.hst_is_admin(p_tenant_id, p_actor_id) and private.hst_covers(p_tenant_id, p_actor_id, private.hst_student_campus(p_tenant_id, a.student_id))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.requested_by = p_actor_id then return private.hst_denied(p_tenant_id, p_actor_id, a.hostel_id, 'application', a.id, 'self_decision'); end if;
  if a.status not in ('submitted', 'waitlisted', 'approved') or (a.status = 'approved' and p_decision = 'approve') then raise exception 'this application cannot be decided now' using errcode = 'P0409'; end if;
  if p_decision = 'reject' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  v_new := case p_decision when 'approve' then 'approved' when 'waitlist' then 'waitlisted' else 'rejected' end;
  update public.hst_applications set status = v_new, decided_by = p_actor_id, decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 500), priority = coalesce(p_priority, priority), updated_at = now() where id = a.id returning * into a;
  perform private.hst_event(p_tenant_id, p_actor_id, 'application.' || v_new, a.hostel_id, a.student_id, 'application', a.id, jsonb_build_object('priority', a.priority));
  perform private.hst_emit(p_tenant_id, 'hostel.application.decided', jsonb_build_object('application_id', a.id, 'student_id', a.student_id, 'decision', v_new), 'hst:appdec:' || a.id || ':' || v_new);
  perform private.hst_notify_guardians(p_tenant_id, a.student_id, 'Hostel application ' || v_new, 'Your hostel application has been ' || v_new || '.');
  return to_jsonb(a) - 'tenant_id';
end $$;

create function public.hst_application_withdraw_v1(p_tenant_id uuid, p_actor_id uuid, p_application_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hst_applications;
begin
  select * into a from public.hst_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if not (a.requested_by = p_actor_id or private.hst_family_ok(p_tenant_id, p_actor_id, a.student_id, 'basic') or (a.hostel_id is not null and private.hst_can(p_tenant_id, p_actor_id, a.hostel_id, 'decide')) or (a.hostel_id is null and private.hst_is_admin(p_tenant_id, p_actor_id))) then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status not in ('submitted', 'approved', 'waitlisted') then raise exception 'this application cannot be withdrawn now' using errcode = 'P0409'; end if;
  update public.hst_applications set status = 'withdrawn', updated_at = now() where id = a.id returning * into a;
  perform private.hst_event(p_tenant_id, p_actor_id, 'application.withdrawn', a.hostel_id, a.student_id, 'application', a.id);
  return to_jsonb(a) - 'tenant_id';
end $$;

-- ===========================================================================
-- 9. Offers, acceptance, check-in, check-out, cancellation, renewal
-- ===========================================================================
-- First free bed that fits the student (hostel kind, room gender and class rules, optional room type) for a session.
create function private.hst_pick_bed(p_tenant uuid, p_hostel uuid, p_student uuid, p_session uuid, p_type uuid) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v uuid;
begin
  -- skip locked: two people choosing a bed at the same moment get different beds instead of fighting over one
  select b.id into v from public.hst_beds b join public.hst_rooms r on r.tenant_id = b.tenant_id and r.id = b.room_id join public.hst_buildings bu on bu.tenant_id = r.tenant_id and bu.id = r.building_id, public.students s
   where b.tenant_id = p_tenant and r.hostel_id = p_hostel and s.tenant_id = p_tenant and s.id = p_student and b.status = 'active' and r.status = 'active' and bu.status = 'active'
     and (p_type is null or r.room_type_id = p_type) and (r.gender is null or r.gender = s.gender) and (cardinality(r.class_labels) = 0 or s.class_label = any(r.class_labels))
     and not exists (select 1 from public.hst_allocations a where a.tenant_id = b.tenant_id and a.bed_id = b.id and a.academic_session_id = p_session and a.status in ('offered', 'accepted', 'checked_in'))
   order by bu.code, r.room_no, b.bed_no limit 1 for update of b skip locked;
  return v;
end $$;

create function public.hst_offer_v1(p_tenant_id uuid, p_actor_id uuid, p_application_id uuid, p_bed_id uuid default null, p_valid_from date default null, p_valid_to date default null, p_expires_hours integer default 72) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hst_applications; v_bed uuid := p_bed_id; b public.hst_beds; r public.hst_rooms; sess public.academic_sessions; al public.hst_allocations; v_hostel uuid;
begin
  select * into a from public.hst_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status not in ('approved', 'waitlisted') then raise exception 'only an approved or waitlisted application can receive an offer' using errcode = 'P0409'; end if;
  select * into sess from public.academic_sessions where tenant_id = p_tenant_id and id = a.academic_session_id;
  v_hostel := coalesce(a.hostel_id, (select r2.hostel_id from public.hst_beds b2 join public.hst_rooms r2 on r2.tenant_id = b2.tenant_id and r2.id = b2.room_id where b2.tenant_id = p_tenant_id and b2.id = p_bed_id));
  if v_hostel is null then raise exception 'name a bed or a preferred hostel' using errcode = '22023'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'decide');
  if a.requested_by = p_actor_id and a.requested_role not in ('principal', 'super_admin') then return private.hst_denied(p_tenant_id, p_actor_id, v_hostel, 'application', a.id, 'self_decision'); end if;
  if v_bed is null then v_bed := private.hst_pick_bed(p_tenant_id, v_hostel, a.student_id, a.academic_session_id, a.room_type_id); end if;
  if v_bed is null then raise exception 'no bed is free for this student' using errcode = 'P0409'; end if;
  select * into b from public.hst_beds where tenant_id = p_tenant_id and id = v_bed for update;
  if not found then raise exception 'bed not found' using errcode = 'P0404'; end if;
  select * into r from public.hst_rooms where tenant_id = p_tenant_id and id = b.room_id;
  if r.hostel_id <> v_hostel then raise exception 'bed not found' using errcode = 'P0404'; end if;
  if b.status <> 'active' then raise exception 'this bed is out of service' using errcode = 'P0409'; end if;
  perform private.hst_eligible(p_tenant_id, a.student_id, v_hostel, r.id);
  begin
    insert into public.hst_allocations (tenant_id, student_id, application_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, valid_to, offered_by, offer_expires_at)
    values (p_tenant_id, a.student_id, a.id, a.academic_session_id, v_hostel, r.id, b.id, 'offered', coalesce(p_valid_from, greatest(sess.starts_on, current_date)), coalesce(p_valid_to, sess.ends_on), p_actor_id, now() + make_interval(hours => least(greatest(coalesce(p_expires_hours, 72), 1), 720))) returning * into al;
  exception when unique_violation then raise exception 'this bed or this student already has a place for the session' using errcode = 'P0409';
            when check_violation then raise exception 'the offer dates are not valid' using errcode = '22023'; end;
  update public.hst_applications set status = 'allocated', updated_at = now() where id = a.id;
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.offered', v_hostel, a.student_id, 'allocation', al.id, jsonb_build_object('bed_id', b.id));
  perform private.hst_emit(p_tenant_id, 'hostel.allocation.offered', jsonb_build_object('allocation_id', al.id, 'student_id', al.student_id, 'hostel_id', v_hostel), 'hst:offer:' || al.id);
  perform private.hst_notify_guardians(p_tenant_id, a.student_id, 'Hostel place offered', 'A hostel place has been offered. Please accept or decline before ' || to_char(al.offer_expires_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '.');
  return to_jsonb(al) - 'tenant_id';
end $$;

create function public.hst_offer_respond_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid, p_accept boolean) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  if not (private.hst_family_ok(p_tenant_id, p_actor_id, al.student_id, 'basic') or private.hst_can(p_tenant_id, p_actor_id, al.hostel_id, 'decide')) then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  if al.status <> 'offered' then raise exception 'this offer cannot be answered now' using errcode = 'P0409'; end if;
  if al.offer_expires_at is not null and al.offer_expires_at < now() then
    update public.hst_allocations set status = 'expired', end_reason = 'offer expired', updated_at = now() where id = al.id;
    update public.hst_applications set status = 'approved', updated_at = now() where tenant_id = p_tenant_id and id = al.application_id and status = 'allocated';
    raise exception 'this offer has expired' using errcode = 'P0409';
  end if;
  if p_accept then
    update public.hst_allocations set status = 'accepted', accepted_by = p_actor_id, accepted_at = now(), version = version + 1, updated_at = now() where id = al.id returning * into al;
  else
    update public.hst_allocations set status = 'cancelled', end_reason = 'offer declined', version = version + 1, updated_at = now() where id = al.id returning * into al;
    update public.hst_applications set status = 'approved', updated_at = now() where tenant_id = p_tenant_id and id = al.application_id and status = 'allocated';
  end if;
  perform private.hst_event(p_tenant_id, p_actor_id, case when p_accept then 'allocation.accepted' else 'allocation.declined' end, al.hostel_id, al.student_id, 'allocation', al.id);
  perform private.hst_emit(p_tenant_id, 'hostel.allocation.' || case when p_accept then 'accepted' else 'declined' end, jsonb_build_object('allocation_id', al.id, 'student_id', al.student_id), 'hst:resp:' || al.id);
  return to_jsonb(al) - 'tenant_id';
end $$;

-- A charge is an M11 invoice for the room type's fee structure, issued once per student, structure and period. It is never a second ledger.
create function private.hst_bill(p_tenant uuid, p_alloc uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations; v_fee uuid; v_period text; v_inv uuid; v_state text;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant and id = p_alloc;
  select t.fee_structure_id into v_fee from public.hst_rooms r join public.hst_room_types t on t.tenant_id = r.tenant_id and t.id = r.room_type_id where r.tenant_id = p_tenant and r.id = al.room_id;
  if v_fee is null then update public.hst_allocations set billing_state = 'not_required' where id = al.id; return jsonb_build_object('billing_state', 'not_required'); end if;
  select 'Hostel ' || s.name into v_period from public.academic_sessions s where s.tenant_id = p_tenant and s.id = al.academic_session_id;
  begin
    v_inv := public.fee_issue_invoice(p_tenant, al.student_id, v_fee, v_period, greatest(al.valid_from, current_date) + 15);
    v_state := 'billed';
  exception when others then v_inv := null; v_state := 'blocked'; end;
  update public.hst_allocations set billing_state = v_state, invoice_id = coalesce(v_inv, invoice_id) where id = al.id;
  return jsonb_build_object('billing_state', v_state, 'invoice_id', v_inv);
end $$;

create function public.hst_bill_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, al.hostel_id, 'decide');
  if al.status <> 'checked_in' then raise exception 'only a checked-in boarder is billed' using errcode = 'P0409'; end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.billing_retried', al.hostel_id, al.student_id, 'allocation', al.id);
  return private.hst_bill(p_tenant_id, al.id);
end $$;

create function public.hst_check_in_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations; b public.hst_beds; v_bill jsonb;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, al.hostel_id, 'operate');
  if al.status = 'checked_in' then return to_jsonb(al) - 'tenant_id'; end if;
  if al.status <> 'accepted' then raise exception 'only an accepted place can be checked in' using errcode = 'P0409'; end if;
  if al.valid_from > current_date then raise exception 'check-in opens on %', al.valid_from using errcode = 'P0409'; end if;
  select * into b from public.hst_beds where tenant_id = p_tenant_id and id = al.bed_id for update;
  if b.status <> 'active' then raise exception 'this bed is out of service' using errcode = 'P0409'; end if;
  perform private.hst_eligible(p_tenant_id, al.student_id, al.hostel_id, al.room_id);
  update public.hst_allocations set status = 'checked_in', check_in_at = now(), checked_in_by = p_actor_id, version = version + 1, updated_at = now() where id = al.id returning * into al;
  update public.hst_applications set status = 'allocated', updated_at = now() where tenant_id = p_tenant_id and id = al.application_id;
  v_bill := private.hst_bill(p_tenant_id, al.id);
  select * into al from public.hst_allocations where id = al.id;
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.checked_in', al.hostel_id, al.student_id, 'allocation', al.id, jsonb_build_object('billing_state', v_bill->>'billing_state'));
  perform private.hst_emit(p_tenant_id, 'hostel.boarder.checked_in', jsonb_build_object('allocation_id', al.id, 'student_id', al.student_id, 'hostel_id', al.hostel_id), 'hst:in:' || al.id);
  perform private.hst_notify_guardians(p_tenant_id, al.student_id, 'Checked in to the hostel', 'Your child has been checked in to the hostel.');
  return to_jsonb(al) - 'tenant_id';
end $$;

create function public.hst_check_out_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, al.hostel_id, 'decide');
  if al.status = 'checked_out' then return to_jsonb(al) - 'tenant_id'; end if;
  if al.status <> 'checked_in' then raise exception 'only a checked-in boarder can be checked out' using errcode = 'P0409'; end if;
  if exists (select 1 from public.hst_leaves l where l.tenant_id = p_tenant_id and l.allocation_id = al.id and l.status in ('departed', 'overdue', 'missing')) then raise exception 'resolve the open leave before check-out' using errcode = 'P0409'; end if;
  update public.hst_leaves set status = 'cancelled', decision_note = 'cancelled at check-out', updated_at = now() where tenant_id = p_tenant_id and allocation_id = al.id and status in ('requested', 'approved');
  update public.hst_visitors set status = 'cancelled' where tenant_id = p_tenant_id and student_id = al.student_id and hostel_id = al.hostel_id and status in ('requested', 'approved');
  update public.hst_allocations set status = 'checked_out', check_out_at = now(), checked_out_by = p_actor_id, valid_to = least(coalesce(valid_to, current_date), current_date), end_reason = left(btrim(p_reason), 300), version = version + 1, updated_at = now() where id = al.id returning * into al;
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.checked_out', al.hostel_id, al.student_id, 'allocation', al.id);
  perform private.hst_emit(p_tenant_id, 'hostel.boarder.checked_out', jsonb_build_object('allocation_id', al.id, 'student_id', al.student_id, 'hostel_id', al.hostel_id), 'hst:out:' || al.id);
  perform private.hst_notify_guardians(p_tenant_id, al.student_id, 'Checked out of the hostel', 'Your child has been checked out of the hostel.');
  return to_jsonb(al) - 'tenant_id';
end $$;

create function public.hst_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, al.hostel_id, 'decide');
  if al.status not in ('offered', 'accepted') then raise exception 'only an offer or an accepted place can be cancelled' using errcode = 'P0409'; end if;
  update public.hst_allocations set status = 'cancelled', end_reason = left(btrim(p_reason), 300), version = version + 1, updated_at = now() where id = al.id returning * into al;
  update public.hst_applications set status = 'approved', updated_at = now() where tenant_id = p_tenant_id and id = al.application_id and status = 'allocated';
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.cancelled', al.hostel_id, al.student_id, 'allocation', al.id);
  perform private.hst_emit(p_tenant_id, 'hostel.allocation.cancelled', jsonb_build_object('allocation_id', al.id, 'student_id', al.student_id), 'hst:cancel:' || al.id);
  return to_jsonb(al) - 'tenant_id';
end $$;

-- A boarder renews for a later session: an offer on the same bed if it is free that session.
create function public.hst_renew_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid, p_session_id uuid, p_expires_hours integer default 168) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations; n public.hst_allocations; sess public.academic_sessions;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id for update;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, al.hostel_id, 'decide');
  if al.status <> 'checked_in' then raise exception 'only a current boarder can renew' using errcode = 'P0409'; end if;
  select * into sess from public.academic_sessions where tenant_id = p_tenant_id and id = p_session_id and status <> 'archived';
  if not found or sess.id = al.academic_session_id then raise exception 'choose a later academic session' using errcode = '22023'; end if;
  perform private.hst_eligible(p_tenant_id, al.student_id, al.hostel_id, al.room_id);
  begin
    insert into public.hst_allocations (tenant_id, student_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, valid_to, offered_by, offer_expires_at, renewal_of)
    values (p_tenant_id, al.student_id, sess.id, al.hostel_id, al.room_id, al.bed_id, 'offered', sess.starts_on, sess.ends_on, p_actor_id, now() + make_interval(hours => least(greatest(coalesce(p_expires_hours, 168), 1), 720)), al.id) returning * into n;
  exception when unique_violation then raise exception 'the bed or the student already has a place in that session' using errcode = 'P0409'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'allocation.renewal_offered', al.hostel_id, al.student_id, 'allocation', n.id, jsonb_build_object('from', al.id));
  perform private.hst_notify_guardians(p_tenant_id, al.student_id, 'Hostel renewal offered', 'A hostel place for ' || sess.name || ' has been offered.');
  return to_jsonb(n) - 'tenant_id';
end $$;

-- ===========================================================================
-- 10. Allocation reads
-- ===========================================================================
create function public.hst_allocation_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0);
begin
  if v_student is not null and private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'hostel', h.name, 'room_no', r.room_no, 'bed_no', b.bed_no, 'valid_from', a.valid_from, 'valid_to', a.valid_to, 'offer_expires_at', a.offer_expires_at, 'check_in_at', a.check_in_at) order by a.created_at desc)
      from public.hst_allocations a join public.hst_hostels h on h.tenant_id = a.tenant_id and h.id = a.hostel_id join public.hst_rooms r on r.tenant_id = a.tenant_id and r.id = a.room_id join public.hst_beds b on b.tenant_id = a.tenant_id and b.id = a.bed_id where a.tenant_id = p_tenant_id and a.student_id = v_student), '[]'::jsonb);
  end if;
  if v_hostel is null then raise exception 'name a hostel' using errcode = case when v_student is not null then '42501' else '22023' end; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'view');
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (select jsonb_build_object('id', a.id, 'student_id', a.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'status', a.status, 'academic_session_id', a.academic_session_id, 'room_id', a.room_id, 'room_no', r.room_no, 'bed_id', a.bed_id, 'bed_no', b.bed_no,
      'valid_from', a.valid_from, 'valid_to', a.valid_to, 'offer_expires_at', a.offer_expires_at, 'check_in_at', a.check_in_at, 'check_out_at', a.check_out_at, 'billing_state', a.billing_state, 'invoice_id', a.invoice_id, 'created_at', a.created_at) x
      from public.hst_allocations a join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id join public.hst_rooms r on r.tenant_id = a.tenant_id and r.id = a.room_id join public.hst_beds b on b.tenant_id = a.tenant_id and b.id = a.bed_id
     where a.tenant_id = p_tenant_id and a.hostel_id = v_hostel and (v_student is null or a.student_id = v_student) and (nullif(p->>'status', '') is null or a.status = p->>'status')
       and (nullif(p->>'academic_session_id', '') is null or a.academic_session_id = (p->>'academic_session_id')::uuid) order by a.created_at desc limit v_limit offset v_off) q), '[]'::jsonb);
end $$;

create function public.hst_allocation_history_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hst_family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') and not (private.hst_is_admin(p_tenant_id, p_actor_id) and private.hst_covers(p_tenant_id, p_actor_id, private.hst_student_campus(p_tenant_id, p_student_id)))
     and not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = p_student_id and private.hst_can(p_tenant_id, p_actor_id, a.hostel_id, 'view')) then raise exception 'student not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('allocations', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'hostel_id', a.hostel_id, 'room_id', a.room_id, 'bed_id', a.bed_id, 'academic_session_id', a.academic_session_id, 'valid_from', a.valid_from, 'valid_to', a.valid_to,
      'check_in_at', a.check_in_at, 'check_out_at', a.check_out_at, 'end_reason', a.end_reason, 'renewal_of', a.renewal_of, 'transferred_from', a.transferred_from) order by a.created_at)
      from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = p_student_id and (private.hst_family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') or private.hst_can(p_tenant_id, p_actor_id, a.hostel_id, 'view'))), '[]'::jsonb),
    'transfers', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'status', t.status, 'to_bed_id', t.to_bed_id, 'created_at', t.created_at, 'decided_at', t.decided_at) order by t.created_at)
      from public.hst_transfers t join public.hst_allocations a on a.tenant_id = t.tenant_id and a.id = t.allocation_id where t.tenant_id = p_tenant_id and t.student_id = p_student_id and (private.hst_family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') or private.hst_can(p_tenant_id, p_actor_id, a.hostel_id, 'view'))), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 11. Transfers (maker-checker, atomic)
-- ===========================================================================
create function public.hst_transfer_request_v1(p_tenant_id uuid, p_actor_id uuid, p_allocation_id uuid, p_to_bed_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare al public.hst_allocations; b public.hst_beds; r public.hst_rooms; t public.hst_transfers;
begin
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and id = p_allocation_id;
  if not found then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  if not (private.hst_family_ok(p_tenant_id, p_actor_id, al.student_id, 'basic') or private.hst_can(p_tenant_id, p_actor_id, al.hostel_id, 'operate')) then raise exception 'allocation not found' using errcode = 'P0404'; end if;
  if al.status <> 'checked_in' then raise exception 'only a current boarder can be transferred' using errcode = 'P0409'; end if;
  select * into b from public.hst_beds where tenant_id = p_tenant_id and id = p_to_bed_id;
  if not found then raise exception 'bed not found' using errcode = 'P0404'; end if;
  select * into r from public.hst_rooms where tenant_id = p_tenant_id and id = b.room_id;
  if b.id = al.bed_id then raise exception 'the student is already in this bed' using errcode = '22023'; end if;
  perform private.hst_eligible(p_tenant_id, al.student_id, r.hostel_id, r.id);
  if b.status <> 'active' or exists (select 1 from public.hst_allocations x where x.tenant_id = p_tenant_id and x.bed_id = b.id and x.academic_session_id = al.academic_session_id and x.status in ('offered', 'accepted', 'checked_in')) then raise exception 'the destination bed is not free' using errcode = 'P0409'; end if;
  begin
    insert into public.hst_transfers (tenant_id, allocation_id, student_id, to_bed_id, reason, requested_by) values (p_tenant_id, al.id, al.student_id, b.id, btrim(p_reason), p_actor_id) returning * into t;
  exception when unique_violation then raise exception 'a transfer for this boarder is already waiting' using errcode = 'P0409';
            when check_violation then raise exception 'a reason of 3 to 300 characters is required' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'transfer.requested', al.hostel_id, al.student_id, 'transfer', t.id);
  perform private.hst_notify_staff(p_tenant_id, r.hostel_id, array['warden'], 'Hostel transfer request', 'A room transfer is waiting for a decision.');
  return to_jsonb(t) - 'tenant_id';
end $$;

create function public.hst_transfer_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_transfer_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hst_transfers; old public.hst_allocations; b public.hst_beds; r public.hst_rooms; n public.hst_allocations;
begin
  select * into t from public.hst_transfers where tenant_id = p_tenant_id and id = p_transfer_id for update;
  if not found then raise exception 'transfer not found' using errcode = 'P0404'; end if;
  select * into old from public.hst_allocations where tenant_id = p_tenant_id and id = t.allocation_id for update;
  select * into b from public.hst_beds where tenant_id = p_tenant_id and id = t.to_bed_id for update;
  select * into r from public.hst_rooms where tenant_id = p_tenant_id and id = b.room_id;
  perform private.hst_need(p_tenant_id, p_actor_id, old.hostel_id, 'decide');
  perform private.hst_need(p_tenant_id, p_actor_id, r.hostel_id, 'decide');
  if t.requested_by = p_actor_id then return private.hst_denied(p_tenant_id, p_actor_id, old.hostel_id, 'transfer', t.id, 'self_decision'); end if;
  if t.status <> 'pending' then raise exception 'this transfer was already decided' using errcode = 'P0409'; end if;
  if not p_approve then
    if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
    update public.hst_transfers set status = 'rejected', decided_by = p_actor_id, decided_at = now(), decision_note = left(btrim(p_note), 300) where id = t.id returning * into t;
    perform private.hst_event(p_tenant_id, p_actor_id, 'transfer.rejected', old.hostel_id, old.student_id, 'transfer', t.id);
    return to_jsonb(t) - 'tenant_id';
  end if;
  if old.status <> 'checked_in' then raise exception 'the boarder is no longer checked in' using errcode = 'P0409'; end if;
  if b.status <> 'active' then raise exception 'the destination bed is out of service' using errcode = 'P0409'; end if;
  perform private.hst_eligible(p_tenant_id, old.student_id, r.hostel_id, r.id);
  if exists (select 1 from public.hst_allocations x where x.tenant_id = p_tenant_id and x.bed_id = b.id and x.academic_session_id = old.academic_session_id and x.status in ('offered', 'accepted', 'checked_in')) then raise exception 'the destination bed is not free' using errcode = 'P0409'; end if;
  update public.hst_allocations set status = 'transferred', valid_to = current_date, end_reason = 'transferred', version = version + 1, updated_at = now() where id = old.id;
  begin
    insert into public.hst_allocations (tenant_id, student_id, application_id, academic_session_id, hostel_id, room_id, bed_id, status, valid_from, valid_to, offered_by, check_in_at, checked_in_by, invoice_id, billing_state, transferred_from)
    values (p_tenant_id, old.student_id, old.application_id, old.academic_session_id, r.hostel_id, r.id, b.id, 'checked_in', current_date, old.valid_to, p_actor_id, now(), p_actor_id, old.invoice_id, old.billing_state, old.id) returning * into n;
  exception when unique_violation then raise exception 'the destination bed was just taken' using errcode = 'P0409'; end;
  update public.hst_leaves set allocation_id = n.id, hostel_id = r.hostel_id, updated_at = now() where tenant_id = p_tenant_id and allocation_id = old.id and status in ('requested', 'approved', 'departed', 'overdue');
  update public.hst_transfers set status = 'completed', decided_by = p_actor_id, decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 300), new_allocation_id = n.id where id = t.id returning * into t;
  perform private.hst_event(p_tenant_id, p_actor_id, 'transfer.completed', old.hostel_id, old.student_id, 'transfer', t.id, jsonb_build_object('from_bed', old.bed_id, 'to_bed', b.id));
  perform private.hst_emit(p_tenant_id, 'hostel.boarder.transferred', jsonb_build_object('transfer_id', t.id, 'student_id', old.student_id, 'from_allocation_id', old.id, 'allocation_id', n.id), 'hst:xfer:' || t.id);
  perform private.hst_notify_guardians(p_tenant_id, old.student_id, 'Hostel room changed', 'Your child has been moved to a new hostel room.');
  return to_jsonb(t) - 'tenant_id';
end $$;

create function public.hst_transfer_list_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_status text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'student_id', t.student_id, 'student_name', s.full_name, 'allocation_id', t.allocation_id, 'to_bed_id', t.to_bed_id, 'reason', t.reason, 'status', t.status, 'requested_by', t.requested_by, 'decided_by', t.decided_by, 'decided_at', t.decided_at, 'decision_note', t.decision_note, 'created_at', t.created_at) order by t.created_at desc)
    from public.hst_transfers t join public.hst_allocations a on a.tenant_id = t.tenant_id and a.id = t.allocation_id join public.students s on s.tenant_id = t.tenant_id and s.id = t.student_id
   where t.tenant_id = p_tenant_id and (a.hostel_id = h.id or exists (select 1 from public.hst_beds b join public.hst_rooms r on r.tenant_id = b.tenant_id and r.id = b.room_id where b.id = t.to_bed_id and r.hostel_id = h.id)) and (p_status is null or t.status = p_status)), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 12. Leave and pass (request -> consent -> decision -> departure -> return; overdue and missing are set by the sweep)
-- ===========================================================================
create function public.hst_leave_request_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_student uuid := (p->>'student_id')::uuid; v_key text := private.hst_idem(p->>'idempotency_key'); al public.hst_allocations; l public.hst_leaves; v_role text; v_from timestamptz := (p->>'from_at')::timestamptz; v_to timestamptz := (p->>'to_at')::timestamptz; v_family boolean; v_guardian boolean;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if l.requested_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(l) - 'tenant_id';
  end if;
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and student_id = v_student and status = 'checked_in' order by created_at desc limit 1 for update;
  if not found then raise exception 'this student is not a current boarder' using errcode = 'P0404'; end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  v_family := private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic');
  if not v_family and not private.hst_can(p_tenant_id, p_actor_id, al.hostel_id, 'operate') then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_guardian := v_family and exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.student_id = v_student and g.user_id = p_actor_id);
  if v_from is null or v_to is null or v_to <= v_from or v_to - v_from > interval '60 days' then raise exception 'the leave window is not valid' using errcode = '22023'; end if;
  if v_from < now() - interval '1 hour' then raise exception 'a leave cannot start in the past' using errcode = '22023'; end if;
  if exists (select 1 from public.hst_leaves x where x.tenant_id = p_tenant_id and x.student_id = v_student and x.status in ('requested', 'approved', 'departed', 'overdue', 'missing') and tstzrange(x.from_at, x.to_at) && tstzrange(v_from, v_to)) then
    raise exception 'this student already has a leave in that period' using errcode = 'P0409'; end if;
  begin
    insert into public.hst_leaves (tenant_id, hostel_id, student_id, allocation_id, kind, from_at, to_at, reason, escort_name, requested_by, requested_role, guardian_confirmed_by, idempotency_key)
    values (p_tenant_id, al.hostel_id, v_student, al.id, p->>'kind', v_from, v_to, btrim(p->>'reason'), nullif(btrim(p->>'escort_name'), ''), p_actor_id, coalesce(v_role, 'unknown'), case when v_guardian then p_actor_id end, v_key) returning * into l;
  exception when check_violation or not_null_violation then raise exception 'a leave value is missing or out of range' using errcode = '22023';
            when unique_violation then raise exception 'this leave was already recorded' using errcode = 'P0409'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.requested', al.hostel_id, v_student, 'leave', l.id, jsonb_build_object('kind', l.kind));
  perform private.hst_notify_staff(p_tenant_id, al.hostel_id, array['warden', 'assistant_warden'], 'Hostel leave request', 'A leave request is waiting for a decision.');
  if not v_guardian then perform private.hst_notify_guardians(p_tenant_id, v_student, 'Hostel leave needs your consent', 'A leave was requested for your child. Please confirm it.'); end if;
  return to_jsonb(l) - 'tenant_id';
end $$;

-- A guardian (never the student) consents to a leave someone else requested.
create function public.hst_leave_consent_v1(p_tenant_id uuid, p_actor_id uuid, p_leave_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.hst_leaves;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and id = p_leave_id for update;
  if not found or not exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.student_id = l.student_id and g.user_id = p_actor_id) or not private.hst_family_ok(p_tenant_id, p_actor_id, l.student_id, 'basic') then
    raise exception 'leave not found' using errcode = 'P0404'; end if;
  if l.status <> 'requested' then raise exception 'this leave cannot take consent now' using errcode = 'P0409'; end if;
  if l.guardian_confirmed_by is not null then return to_jsonb(l) - 'tenant_id'; end if;
  update public.hst_leaves set guardian_confirmed_by = p_actor_id, updated_at = now() where id = l.id returning * into l;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.consented', l.hostel_id, l.student_id, 'leave', l.id);
  perform private.hst_notify_staff(p_tenant_id, l.hostel_id, array['warden', 'assistant_warden'], 'Guardian consent received', 'A guardian confirmed a leave request.');
  return to_jsonb(l) - 'tenant_id';
end $$;

create function public.hst_leave_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_leave_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.hst_leaves;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and id = p_leave_id for update;
  if not found then raise exception 'leave not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, l.hostel_id, 'decide');
  if l.requested_by = p_actor_id then return private.hst_denied(p_tenant_id, p_actor_id, l.hostel_id, 'leave', l.id, 'self_decision'); end if;
  if l.status <> 'requested' then raise exception 'this leave was already decided' using errcode = 'P0409'; end if;
  if p_approve and l.kind in ('weekend', 'home', 'medical') and l.guardian_confirmed_by is null then raise exception 'a guardian must consent to this leave first' using errcode = 'P0409'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.hst_leaves set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 300), updated_at = now() where id = l.id returning * into l;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.' || l.status, l.hostel_id, l.student_id, 'leave', l.id, jsonb_build_object('kind', l.kind));
  perform private.hst_emit(p_tenant_id, 'hostel.leave.decided', jsonb_build_object('leave_id', l.id, 'student_id', l.student_id, 'decision', l.status), 'hst:leave:' || l.id || ':' || l.status);
  perform private.hst_notify_guardians(p_tenant_id, l.student_id, 'Hostel leave ' || l.status, 'The leave request has been ' || l.status || '.');
  return to_jsonb(l) - 'tenant_id';
end $$;

create function public.hst_leave_depart_v1(p_tenant_id uuid, p_actor_id uuid, p_leave_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.hst_leaves;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and id = p_leave_id for update;
  if not found then raise exception 'leave not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, l.hostel_id, 'operate');
  if l.status = 'departed' then return to_jsonb(l) - 'tenant_id'; end if;
  if l.status <> 'approved' then raise exception 'only an approved leave can start' using errcode = 'P0409'; end if;
  if now() < l.from_at - interval '2 hours' then raise exception 'this leave starts later' using errcode = 'P0409'; end if;
  if now() > l.to_at then raise exception 'this leave has already ended' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.id = l.allocation_id and a.status = 'checked_in') then raise exception 'the student is no longer a current boarder' using errcode = 'P0409'; end if;
  update public.hst_leaves set status = 'departed', departed_at = now(), departed_recorded_by = p_actor_id, updated_at = now() where id = l.id returning * into l;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.departed', l.hostel_id, l.student_id, 'leave', l.id);
  perform private.hst_emit(p_tenant_id, 'hostel.leave.departed', jsonb_build_object('leave_id', l.id, 'student_id', l.student_id, 'hostel_id', l.hostel_id), 'hst:leave:dep:' || l.id);
  perform private.hst_notify_guardians(p_tenant_id, l.student_id, 'Left the hostel', 'Your child has left the hostel on approved leave.');
  return to_jsonb(l) - 'tenant_id';
end $$;

create function public.hst_leave_return_v1(p_tenant_id uuid, p_actor_id uuid, p_leave_id uuid, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.hst_leaves; v_late boolean;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and id = p_leave_id for update;
  if not found then raise exception 'leave not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, l.hostel_id, 'operate');
  if l.status = 'returned' then return to_jsonb(l) - 'tenant_id'; end if;
  if l.status not in ('departed', 'overdue', 'missing') then raise exception 'this leave has not started' using errcode = 'P0409'; end if;
  v_late := now() > l.to_at;
  update public.hst_leaves set status = 'returned', returned_at = now(), returned_recorded_by = p_actor_id, return_note = left(nullif(btrim(p_note), ''), 300), updated_at = now() where id = l.id returning * into l;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.returned', l.hostel_id, l.student_id, 'leave', l.id, jsonb_build_object('late', v_late));
  perform private.hst_emit(p_tenant_id, 'hostel.leave.returned', jsonb_build_object('leave_id', l.id, 'student_id', l.student_id, 'late', v_late), 'hst:leave:ret:' || l.id);
  perform private.hst_notify_guardians(p_tenant_id, l.student_id, 'Returned to the hostel', 'Your child has returned to the hostel.');
  return to_jsonb(l) - 'tenant_id';
end $$;

create function public.hst_leave_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_leave_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.hst_leaves;
begin
  select * into l from public.hst_leaves where tenant_id = p_tenant_id and id = p_leave_id for update;
  if not found then raise exception 'leave not found' using errcode = 'P0404'; end if;
  if not (l.requested_by = p_actor_id or private.hst_family_ok(p_tenant_id, p_actor_id, l.student_id, 'basic') or private.hst_can(p_tenant_id, p_actor_id, l.hostel_id, 'decide')) then raise exception 'leave not found' using errcode = 'P0404'; end if;
  if l.status = 'cancelled' then return to_jsonb(l) - 'tenant_id'; end if;
  if l.status not in ('requested', 'approved') then raise exception 'this leave can no longer be cancelled' using errcode = 'P0409'; end if;
  update public.hst_leaves set status = 'cancelled', updated_at = now() where id = l.id returning * into l;
  perform private.hst_event(p_tenant_id, p_actor_id, 'leave.cancelled', l.hostel_id, l.student_id, 'leave', l.id);
  return to_jsonb(l) - 'tenant_id';
end $$;

create function public.hst_leave_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0);
begin
  if v_student is not null and private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'from_at', l.from_at, 'to_at', l.to_at, 'status', l.status, 'reason', l.reason, 'guardian_confirmed', l.guardian_confirmed_by is not null, 'departed_at', l.departed_at, 'returned_at', l.returned_at, 'decision_note', l.decision_note) order by l.from_at desc)
      from (select * from public.hst_leaves where tenant_id = p_tenant_id and student_id = v_student order by from_at desc limit v_limit offset v_off) l), '[]'::jsonb);
  end if;
  if v_hostel is null then raise exception 'name a hostel' using errcode = case when v_student is not null then '42501' else '22023' end; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'view');
  return coalesce((select jsonb_agg(x order by x->>'from_at' desc) from (
    select jsonb_build_object('id', l.id, 'student_id', l.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'kind', l.kind, 'from_at', l.from_at, 'to_at', l.to_at, 'status', l.status,
        'reason', case when private.hst_can(p_tenant_id, p_actor_id, v_hostel, 'operate') then l.reason end, 'guardian_confirmed', l.guardian_confirmed_by is not null, 'requested_by', l.requested_by, 'decided_by', l.decided_by,
        'departed_at', l.departed_at, 'returned_at', l.returned_at, 'overdue_at', l.overdue_at, 'missing_at', l.missing_at) x
      from public.hst_leaves l join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id
     where l.tenant_id = p_tenant_id and l.hostel_id = v_hostel and (v_student is null or l.student_id = v_student) and (nullif(p->>'status', '') is null or l.status = p->>'status')
     order by l.from_at desc limit v_limit offset v_off) q), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 13. Roll-call
-- ===========================================================================
create function public.hst_rollcall_open_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_roll_date date, p_session text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'operate'); rc public.hst_rollcalls; v_n integer;
begin
  if p_session not in ('morning', 'evening', 'night') then raise exception 'session is morning, evening or night' using errcode = '22023'; end if;
  if p_roll_date is null or p_roll_date > current_date or p_roll_date < current_date - 1 then raise exception 'a roll-call is for today or yesterday' using errcode = '22023'; end if;
  select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and hostel_id = h.id and roll_date = p_roll_date and session = p_session;
  if not found then
    begin
      insert into public.hst_rollcalls (tenant_id, hostel_id, roll_date, session, taken_by) values (p_tenant_id, h.id, p_roll_date, p_session, p_actor_id) returning * into rc;
    exception when unique_violation then select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and hostel_id = h.id and roll_date = p_roll_date and session = p_session; end;
    insert into public.hst_rollcall_marks (tenant_id, rollcall_id, student_id, allocation_id, status)
      select p_tenant_id, rc.id, a.student_id, a.id,
             case when exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status in ('departed', 'overdue', 'missing') and l.departed_at::date <= p_roll_date) then 'on_leave' else 'unmarked' end
        from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.status = 'checked_in' and a.check_in_at::date <= p_roll_date
      on conflict (tenant_id, rollcall_id, student_id) do nothing;
    perform private.hst_event(p_tenant_id, p_actor_id, 'rollcall.opened', h.id, null, 'rollcall', rc.id, jsonb_build_object('session', p_session));
  end if;
  select count(*) into v_n from public.hst_rollcall_marks where tenant_id = p_tenant_id and rollcall_id = rc.id and status = 'unmarked';
  return to_jsonb(rc) - 'tenant_id' || jsonb_build_object('unmarked', v_n);
end $$;

create function public.hst_rollcall_mark_v1(p_tenant_id uuid, p_actor_id uuid, p_rollcall_id uuid, p_marks jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare rc public.hst_rollcalls; m jsonb; v_n integer := 0; v_status text; v_student uuid;
begin
  select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and id = p_rollcall_id for update;
  if not found then raise exception 'roll-call not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, rc.hostel_id, 'operate');
  if rc.status <> 'open' then raise exception 'this roll-call is finalized' using errcode = 'P0409'; end if;
  if jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) not between 1 and 500 then raise exception 'send 1 to 500 marks' using errcode = '22023'; end if;
  for m in select * from jsonb_array_elements(p_marks) loop
    v_status := m->>'status'; v_student := (m->>'student_id')::uuid;
    if v_status not in ('present', 'absent', 'late', 'medical_room', 'excused') then raise exception 'a mark is present, absent, late, medical_room or excused' using errcode = '22023'; end if;
    update public.hst_rollcall_marks set status = v_status, note = left(nullif(btrim(m->>'note'), ''), 200), marked_by = p_actor_id, marked_at = now()
     where tenant_id = p_tenant_id and rollcall_id = rc.id and student_id = v_student and status <> 'on_leave';
    if not found then raise exception 'a student in the marks is not on this roll-call or is on leave' using errcode = 'P0404'; end if;
    v_n := v_n + 1;
  end loop;
  perform private.hst_event(p_tenant_id, p_actor_id, 'rollcall.marked', rc.hostel_id, null, 'rollcall', rc.id, jsonb_build_object('count', v_n));
  return jsonb_build_object('rollcall_id', rc.id, 'marked', v_n, 'unmarked', (select count(*) from public.hst_rollcall_marks where tenant_id = p_tenant_id and rollcall_id = rc.id and status = 'unmarked'));
end $$;

create function public.hst_rollcall_finalize_v1(p_tenant_id uuid, p_actor_id uuid, p_rollcall_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare rc public.hst_rollcalls; v_unmarked integer; r record; v_abs integer := 0;
begin
  select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and id = p_rollcall_id for update;
  if not found then raise exception 'roll-call not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, rc.hostel_id, 'operate');
  if rc.status = 'finalized' then return to_jsonb(rc) - 'tenant_id'; end if;
  select count(*) into v_unmarked from public.hst_rollcall_marks where tenant_id = p_tenant_id and rollcall_id = rc.id and status = 'unmarked';
  if v_unmarked > 0 then raise exception '% students are not marked yet', v_unmarked using errcode = 'P0409'; end if;
  update public.hst_rollcalls set status = 'finalized', finalized_by = p_actor_id, finalized_at = now() where id = rc.id returning * into rc;
  for r in select student_id from public.hst_rollcall_marks where tenant_id = p_tenant_id and rollcall_id = rc.id and status = 'absent' loop
    v_abs := v_abs + 1;
    perform private.hst_notify_guardians(p_tenant_id, r.student_id, 'Not found at hostel roll-call', 'Your child was marked absent at the ' || rc.session || ' roll-call.');
  end loop;
  if v_abs > 0 then perform private.hst_notify_staff(p_tenant_id, rc.hostel_id, array['warden'], 'Absent at roll-call', v_abs || ' boarders were absent at the ' || rc.session || ' roll-call.'); end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'rollcall.finalized', rc.hostel_id, null, 'rollcall', rc.id, jsonb_build_object('absent', v_abs));
  perform private.hst_emit(p_tenant_id, 'hostel.rollcall.finalized', jsonb_build_object('rollcall_id', rc.id, 'hostel_id', rc.hostel_id, 'absent', v_abs), 'hst:rc:' || rc.id);
  return to_jsonb(rc) - 'tenant_id' || jsonb_build_object('absent', v_abs);
end $$;

create function public.hst_rollcall_get_v1(p_tenant_id uuid, p_actor_id uuid, p_rollcall_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rc public.hst_rollcalls;
begin
  select * into rc from public.hst_rollcalls where tenant_id = p_tenant_id and id = p_rollcall_id;
  if not found then raise exception 'roll-call not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, rc.hostel_id, 'view');
  return to_jsonb(rc) - 'tenant_id' || jsonb_build_object('marks', coalesce((select jsonb_agg(jsonb_build_object('student_id', k.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'status', k.status, 'note', k.note, 'marked_at', k.marked_at) order by s.full_name)
    from public.hst_rollcall_marks k join public.students s on s.tenant_id = k.tenant_id and s.id = k.student_id where k.tenant_id = p_tenant_id and k.rollcall_id = rc.id), '[]'::jsonb));
end $$;

create function public.hst_rollcall_list_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_from date default null, p_to date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'roll_date', r.roll_date, 'session', r.session, 'status', r.status,
      'present', (select count(*) from public.hst_rollcall_marks k where k.tenant_id = r.tenant_id and k.rollcall_id = r.id and k.status in ('present', 'late')),
      'absent', (select count(*) from public.hst_rollcall_marks k where k.tenant_id = r.tenant_id and k.rollcall_id = r.id and k.status = 'absent'),
      'on_leave', (select count(*) from public.hst_rollcall_marks k where k.tenant_id = r.tenant_id and k.rollcall_id = r.id and k.status = 'on_leave'),
      'unmarked', (select count(*) from public.hst_rollcall_marks k where k.tenant_id = r.tenant_id and k.rollcall_id = r.id and k.status = 'unmarked')) order by r.roll_date desc, r.session)
    from public.hst_rollcalls r where r.tenant_id = p_tenant_id and r.hostel_id = h.id and (p_from is null or r.roll_date >= p_from) and (p_to is null or r.roll_date <= p_to)), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 14. Incidents (restricted: only people with the incident capability; guardians see a summary only when it is flagged for them)
-- ===========================================================================
create function public.hst_incident_report_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'incident'); v_key text := private.hst_idem(p->>'idempotency_key'); i public.hst_incidents; s jsonb; v_sid uuid;
        v_ref text := nullif(p->>'welfare_ref', ''); v_disc uuid := nullif(p->>'discipline_record_id', '')::uuid;
begin
  select * into i from public.hst_incidents where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if i.reported_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(i) - 'tenant_id' - 'details';
  end if;
  if jsonb_typeof(coalesce(p->'students', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'students', '[]'::jsonb)) > 20 then raise exception 'name up to 20 students' using errcode = '22023'; end if;
  if v_disc is not null and not exists (select 1 from public.student_discipline_records d where d.tenant_id = p_tenant_id and d.id = v_disc) then raise exception 'discipline record not found' using errcode = 'P0404'; end if;
  begin
    insert into public.hst_incidents (tenant_id, hostel_id, kind, severity, occurred_at, summary, details, guardian_visible, welfare_ref, discipline_record_id, reported_by, idempotency_key)
    values (p_tenant_id, h.id, p->>'kind', p->>'severity', coalesce((p->>'occurred_at')::timestamptz, now()), btrim(p->>'summary'), nullif(btrim(p->>'details'), ''), coalesce((p->>'guardian_visible')::boolean, false), v_ref, v_disc, p_actor_id, v_key) returning * into i;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'an incident value is missing or out of range' using errcode = '22023'; end;
  for s in select * from jsonb_array_elements(coalesce(p->'students', '[]'::jsonb)) loop
    v_sid := (s->>'student_id')::uuid;
    if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.student_id = v_sid and a.status in ('accepted', 'checked_in', 'checked_out')) then raise exception 'a named student does not belong to this hostel' using errcode = 'P0404'; end if;
    insert into public.hst_incident_students (tenant_id, incident_id, student_id, role) values (p_tenant_id, i.id, v_sid, coalesce(s->>'role', 'involved')) on conflict do nothing;
  end loop;
  perform private.hst_event(p_tenant_id, p_actor_id, 'incident.reported', h.id, null, 'incident', i.id, jsonb_build_object('kind', i.kind, 'severity', i.severity));
  perform private.hst_emit(p_tenant_id, 'hostel.incident.reported', jsonb_build_object('incident_id', i.id, 'hostel_id', h.id, 'severity', i.severity), 'hst:inc:' || i.id);
  if i.severity in ('high', 'critical') then perform private.hst_notify_staff(p_tenant_id, h.id, array['warden'], 'Hostel incident', 'A ' || i.severity || ' incident was reported.'); end if;
  return to_jsonb(i) - 'tenant_id' - 'details';
end $$;

create function public.hst_incident_update_v1(p_tenant_id uuid, p_actor_id uuid, p_incident_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.hst_incidents; v_status text := p->>'status'; v_disc uuid := nullif(p->>'discipline_record_id', '')::uuid; v_stu record;
begin
  select * into i from public.hst_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, i.hostel_id, 'incident');
  if v_status in ('resolved', 'closed') then
    perform private.hst_need(p_tenant_id, p_actor_id, i.hostel_id, 'decide');
    if i.severity in ('high', 'critical') and i.reported_by = p_actor_id then return private.hst_denied(p_tenant_id, p_actor_id, i.hostel_id, 'incident', i.id, 'self_decision'); end if;
    if char_length(btrim(coalesce(p->>'resolution', i.resolution, ''))) < 3 then raise exception 'a resolution is required to close an incident' using errcode = '22023'; end if;
  end if;
  if i.status = 'closed' then raise exception 'a closed incident cannot change' using errcode = 'P0409'; end if;
  if v_disc is not null and not exists (select 1 from public.student_discipline_records d where d.tenant_id = p_tenant_id and d.id = v_disc) then raise exception 'discipline record not found' using errcode = 'P0404'; end if;
  begin
    update public.hst_incidents set status = coalesce(v_status, status), resolution = coalesce(nullif(btrim(p->>'resolution'), ''), resolution), guardian_visible = coalesce((p->>'guardian_visible')::boolean, guardian_visible),
      welfare_ref = coalesce(nullif(p->>'welfare_ref', ''), welfare_ref), discipline_record_id = coalesce(v_disc, discipline_record_id), reviewed_by = p_actor_id,
      closed_at = case when v_status = 'closed' then now() else closed_at end, updated_at = now() where id = i.id returning * into i;
  exception when check_violation then raise exception 'an incident value is out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'incident.updated', i.hostel_id, null, 'incident', i.id, jsonb_build_object('status', i.status));
  if i.guardian_visible and i.status in ('resolved', 'closed') then
    for v_stu in select student_id from public.hst_incident_students where tenant_id = p_tenant_id and incident_id = i.id loop
      perform private.hst_notify_guardians(p_tenant_id, v_stu.student_id, 'Hostel incident update', 'An incident involving your child at the hostel has been ' || i.status || '. Please contact the warden.');
    end loop;
  end if;
  return to_jsonb(i) - 'tenant_id' - 'details';
end $$;

create function public.hst_incident_list_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'incident'); v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'severity', x.severity, 'occurred_at', x.occurred_at, 'summary', x.summary, 'status', x.status, 'guardian_visible', x.guardian_visible, 'reported_by', x.reported_by, 'student_count', (select count(*) from public.hst_incident_students s where s.tenant_id = x.tenant_id and s.incident_id = x.id)) order by x.occurred_at desc)
    from (select * from public.hst_incidents i where i.tenant_id = p_tenant_id and i.hostel_id = h.id and (nullif(p->>'status', '') is null or i.status = p->>'status') and (nullif(p->>'severity', '') is null or i.severity = p->>'severity') order by i.occurred_at desc limit v_limit offset v_off) x), '[]'::jsonb);
end $$;

create function public.hst_incident_get_v1(p_tenant_id uuid, p_actor_id uuid, p_incident_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.hst_incidents;
begin
  select * into i from public.hst_incidents where tenant_id = p_tenant_id and id = p_incident_id;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, i.hostel_id, 'incident');
  perform private.hst_event(p_tenant_id, p_actor_id, 'incident.read', i.hostel_id, null, 'incident', i.id);
  return to_jsonb(i) - 'tenant_id' || jsonb_build_object('students', coalesce((select jsonb_agg(jsonb_build_object('student_id', s.student_id, 'role', s.role, 'student_name', st.full_name)) from public.hst_incident_students s join public.students st on st.tenant_id = s.tenant_id and st.id = s.student_id where s.tenant_id = p_tenant_id and s.incident_id = i.id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 15. Visitors (approval first; the visitor's phone is masked in lists)
-- ===========================================================================
create function public.hst_visitor_request_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_student uuid := (p->>'student_id')::uuid; v_key text := private.hst_idem(p->>'idempotency_key'); v public.hst_visitors; v_match boolean; v_phone text := btrim(p->>'phone');
begin
  select * into v from public.hst_visitors where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if v.requested_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(v) - 'tenant_id' - 'phone';
  end if;
  perform private.hst_hostel(p_tenant_id, p_hostel_id);
  if not (private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') or private.hst_can(p_tenant_id, p_actor_id, p_hostel_id, 'operate')) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = p_hostel_id and a.student_id = v_student and a.status = 'checked_in') then raise exception 'this student is not a current boarder of this hostel' using errcode = 'P0404'; end if;
  v_match := exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.student_id = v_student and g.phone is not null and right(regexp_replace(g.phone, '\D', '', 'g'), 10) = right(v_phone, 10));
  begin
    insert into public.hst_visitors (tenant_id, hostel_id, student_id, visitor_name, phone, relationship, id_proof_type, id_proof_last4, purpose, expected_at, guardian_match, requested_by, idempotency_key)
    values (p_tenant_id, p_hostel_id, v_student, btrim(p->>'visitor_name'), v_phone, btrim(p->>'relationship'), p->>'id_proof_type', nullif(btrim(p->>'id_proof_last4'), ''), btrim(p->>'purpose'), (p->>'expected_at')::timestamptz, v_match, p_actor_id, v_key) returning * into v;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'a visitor value is missing or out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'visitor.requested', p_hostel_id, v_student, 'visitor', v.id, jsonb_build_object('guardian_match', v_match));
  perform private.hst_notify_staff(p_tenant_id, p_hostel_id, array['warden'], 'Hostel visitor request', 'A visit is waiting for approval.');
  return to_jsonb(v) - 'tenant_id' - 'phone';
end $$;

create function public.hst_visitor_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_visitor_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.hst_visitors;
begin
  select * into v from public.hst_visitors where tenant_id = p_tenant_id and id = p_visitor_id for update;
  if not found then raise exception 'visitor not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v.hostel_id, 'decide');
  if v.requested_by = p_actor_id then return private.hst_denied(p_tenant_id, p_actor_id, v.hostel_id, 'visitor', v.id, 'self_decision'); end if;
  if v.status <> 'requested' then raise exception 'this visit was already decided' using errcode = 'P0409'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.hst_visitors set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 300) where id = v.id returning * into v;
  perform private.hst_event(p_tenant_id, p_actor_id, 'visitor.' || v.status, v.hostel_id, v.student_id, 'visitor', v.id);
  return to_jsonb(v) - 'tenant_id' - 'phone';
end $$;

create function public.hst_visitor_in_v1(p_tenant_id uuid, p_actor_id uuid, p_visitor_id uuid, p_gate_visitor_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.hst_visitors;
begin
  select * into v from public.hst_visitors where tenant_id = p_tenant_id and id = p_visitor_id for update;
  if not found then raise exception 'visitor not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v.hostel_id, 'operate');
  if v.status = 'checked_in' then return to_jsonb(v) - 'tenant_id' - 'phone'; end if;
  if v.status <> 'approved' then raise exception 'only an approved visitor can be checked in' using errcode = 'P0409'; end if;
  if now() < v.expected_at - interval '4 hours' or now() > v.expected_at + interval '24 hours' then raise exception 'this visit is not for now' using errcode = 'P0409'; end if;
  if p_gate_visitor_id is not null and not exists (select 1 from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_gate_visitor_id) then raise exception 'gate record not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = v.hostel_id and a.student_id = v.student_id and a.status = 'checked_in') then raise exception 'the student is no longer a current boarder' using errcode = 'P0409'; end if;
  update public.hst_visitors set status = 'checked_in', in_at = now(), gate_visitor_id = coalesce(p_gate_visitor_id, gate_visitor_id) where id = v.id returning * into v;
  perform private.hst_event(p_tenant_id, p_actor_id, 'visitor.checked_in', v.hostel_id, v.student_id, 'visitor', v.id);
  return to_jsonb(v) - 'tenant_id' - 'phone';
end $$;

create function public.hst_visitor_out_v1(p_tenant_id uuid, p_actor_id uuid, p_visitor_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.hst_visitors;
begin
  select * into v from public.hst_visitors where tenant_id = p_tenant_id and id = p_visitor_id for update;
  if not found then raise exception 'visitor not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v.hostel_id, 'operate');
  if v.status = 'checked_out' then return to_jsonb(v) - 'tenant_id' - 'phone'; end if;
  if v.status <> 'checked_in' then raise exception 'this visitor is not inside' using errcode = 'P0409'; end if;
  update public.hst_visitors set status = 'checked_out', out_at = now() where id = v.id returning * into v;
  perform private.hst_event(p_tenant_id, p_actor_id, 'visitor.checked_out', v.hostel_id, v.student_id, 'visitor', v.id);
  return to_jsonb(v) - 'tenant_id' - 'phone';
end $$;

create function public.hst_visitor_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0);
begin
  if v_student is not null and private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'visitor_name', v.visitor_name, 'relationship', v.relationship, 'purpose', v.purpose, 'expected_at', v.expected_at, 'status', v.status, 'decision_note', v.decision_note) order by v.expected_at desc)
      from (select * from public.hst_visitors where tenant_id = p_tenant_id and student_id = v_student order by expected_at desc limit v_limit offset v_off) v), '[]'::jsonb);
  end if;
  if v_hostel is null then raise exception 'name a hostel' using errcode = case when v_student is not null then '42501' else '22023' end; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'operate');
  return coalesce((select jsonb_agg(x order by x->>'expected_at' desc) from (select jsonb_build_object('id', v.id, 'student_id', v.student_id, 'student_name', s.full_name, 'visitor_name', v.visitor_name, 'phone_masked', '+91' || repeat('x', 6) || right(v.phone, 4), 'relationship', v.relationship, 'id_proof_type', v.id_proof_type, 'id_proof_last4', v.id_proof_last4,
      'purpose', v.purpose, 'expected_at', v.expected_at, 'status', v.status, 'guardian_match', v.guardian_match, 'in_at', v.in_at, 'out_at', v.out_at) x
      from public.hst_visitors v join public.students s on s.tenant_id = v.tenant_id and s.id = v.student_id where v.tenant_id = p_tenant_id and v.hostel_id = v_hostel and (v_student is null or v.student_id = v_student) and (nullif(p->>'status', '') is null or v.status = p->>'status')
      order by v.expected_at desc limit v_limit offset v_off) q), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 16. Complaints and maintenance (links to M23 facilities and the helpdesk; nothing is copied)
-- ===========================================================================
create function public.hst_request_create_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_key text := private.hst_idem(p->>'idempotency_key'); r public.hst_requests; v_student uuid := nullif(p->>'student_id', '')::uuid; v_room uuid := nullif(p->>'room_id', '')::uuid;
begin
  select * into r from public.hst_requests where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if r.raised_by <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(r) - 'tenant_id';
  end if;
  perform private.hst_hostel(p_tenant_id, p_hostel_id);
  if v_student is not null then
    if not (private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') or private.hst_can(p_tenant_id, p_actor_id, p_hostel_id, 'operate')) then raise exception 'student not found' using errcode = 'P0404'; end if;
    if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = p_hostel_id and a.student_id = v_student and a.status = 'checked_in') then raise exception 'this student is not a current boarder of this hostel' using errcode = 'P0404'; end if;
  elsif not private.hst_can(p_tenant_id, p_actor_id, p_hostel_id, 'operate') then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_room is not null and not exists (select 1 from public.hst_rooms x where x.tenant_id = p_tenant_id and x.id = v_room and x.hostel_id = p_hostel_id) then raise exception 'room not found' using errcode = 'P0404'; end if;
  begin
    insert into public.hst_requests (tenant_id, hostel_id, room_id, student_id, kind, title, description, raised_by, idempotency_key)
    values (p_tenant_id, p_hostel_id, v_room, v_student, p->>'kind', btrim(p->>'title'), nullif(btrim(p->>'description'), ''), p_actor_id, v_key) returning * into r;
  exception when check_violation or not_null_violation then raise exception 'a request value is missing or out of range' using errcode = '22023'; end;
  perform private.hst_event(p_tenant_id, p_actor_id, 'request.created', p_hostel_id, v_student, 'request', r.id, jsonb_build_object('kind', r.kind));
  perform private.hst_notify_staff(p_tenant_id, p_hostel_id, array['warden'], 'New hostel ' || r.kind, 'A hostel ' || r.kind || ' needs attention.');
  return to_jsonb(r) - 'tenant_id';
end $$;

create function public.hst_request_link_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_fac_request_id uuid default null, p_desk_ticket_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.hst_requests;
begin
  select * into r from public.hst_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, r.hostel_id, 'decide');
  if p_fac_request_id is null and p_desk_ticket_id is null then raise exception 'name a facilities request or a helpdesk ticket' using errcode = '22023'; end if;
  if p_fac_request_id is not null and not exists (select 1 from public.fac_requests f where f.tenant_id = p_tenant_id and f.id = p_fac_request_id) then raise exception 'facilities request not found' using errcode = 'P0404'; end if;
  update public.hst_requests set fac_request_id = coalesce(p_fac_request_id, fac_request_id), desk_ticket_id = coalesce(p_desk_ticket_id, desk_ticket_id), status = 'forwarded', updated_at = now() where id = r.id returning * into r;
  perform private.hst_event(p_tenant_id, p_actor_id, 'request.forwarded', r.hostel_id, r.student_id, 'request', r.id);
  return to_jsonb(r) - 'tenant_id';
end $$;

create function public.hst_request_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_status text, p_resolution text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.hst_requests;
begin
  if p_status not in ('resolved', 'closed') then raise exception 'status is resolved or closed' using errcode = '22023'; end if;
  select * into r from public.hst_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, r.hostel_id, 'decide');
  if r.status = 'closed' then raise exception 'this request is closed' using errcode = 'P0409'; end if;
  if char_length(btrim(coalesce(p_resolution, ''))) < 3 then raise exception 'a resolution is required' using errcode = '22023'; end if;
  update public.hst_requests set status = p_status, resolved_by = p_actor_id, resolution = left(btrim(p_resolution), 500), updated_at = now() where id = r.id returning * into r;
  perform private.hst_event(p_tenant_id, p_actor_id, 'request.' || p_status, r.hostel_id, r.student_id, 'request', r.id);
  if r.student_id is not null then perform private.hst_notify_guardians(p_tenant_id, r.student_id, 'Hostel request ' || p_status, 'Your hostel ' || r.kind || ' has been ' || p_status || '.'); end if;
  return to_jsonb(r) - 'tenant_id';
end $$;

create function public.hst_request_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid := nullif(p->>'student_id', '')::uuid; v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200);
begin
  if v_student is not null and private.hst_family_ok(p_tenant_id, p_actor_id, v_student, 'basic') then
    return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'status', r.status, 'created_at', r.created_at, 'resolution', r.resolution) order by r.created_at desc) from (select * from public.hst_requests where tenant_id = p_tenant_id and student_id = v_student order by created_at desc limit v_limit) r), '[]'::jsonb);
  end if;
  if v_hostel is null then raise exception 'name a hostel' using errcode = case when v_student is not null then '42501' else '22023' end; end if;
  perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'view');
  return coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' - 'idempotency_key' order by r.created_at desc) from (select * from public.hst_requests where tenant_id = p_tenant_id and hostel_id = v_hostel and (nullif(p->>'status', '') is null or status = p->>'status') and (nullif(p->>'kind', '') is null or kind = p->>'kind') order by created_at desc limit v_limit) r), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 17. Notices (no notice table: M18 owns delivery; this sends in-app notices and emits an event M18 can fan out)
-- ===========================================================================
create function public.hst_notice_publish_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_title text, p_body text, p_audience text default 'guardians') returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'decide'); v_n integer := 0; r record; v_id uuid := gen_random_uuid();
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 3 and 120 or char_length(btrim(coalesce(p_body, ''))) not between 3 and 1000 then raise exception 'a title of 3 to 120 and a message of 3 to 1000 characters are required' using errcode = '22023'; end if;
  if p_audience not in ('guardians', 'staff', 'both') then raise exception 'audience is guardians, staff or both' using errcode = '22023'; end if;
  if p_audience in ('guardians', 'both') then
    for r in select distinct a.student_id from public.hst_allocations a where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.status = 'checked_in' loop
      v_n := v_n + private.hst_notify_guardians(p_tenant_id, r.student_id, btrim(p_title), btrim(p_body));
    end loop;
  end if;
  if p_audience in ('staff', 'both') then v_n := v_n + private.hst_notify_staff(p_tenant_id, h.id, array['warden', 'assistant_warden', 'matron', 'security'], btrim(p_title), btrim(p_body)); end if;
  perform private.hst_event(p_tenant_id, p_actor_id, 'notice.published', h.id, null, 'notice', v_id, jsonb_build_object('audience', p_audience, 'recipients', v_n));
  perform private.hst_emit(p_tenant_id, 'hostel.notice.published', jsonb_build_object('notice_id', v_id, 'hostel_id', h.id, 'audience', p_audience, 'recipients', v_n), 'hst:notice:' || v_id);
  return jsonb_build_object('notice_id', v_id, 'recipients', v_n);
end $$;

-- ===========================================================================
-- 18. Dashboard, reports and audit (scoped to the hostels the person may see)
-- ===========================================================================
create function public.hst_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object('hostels', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'code', h.code, 'name', h.name, 'kind', h.kind, 'status', h.status, 'occupancy', private.hst_occupancy(p_tenant_id, h.id),
      'applications_waiting', (select count(*) from public.hst_applications x where x.tenant_id = h.tenant_id and x.hostel_id = h.id and x.status in ('submitted', 'approved') and private.hst_can(p_tenant_id, p_actor_id, h.id, 'decide')),
      'leaves_waiting', (select count(*) from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.status = 'requested'),
      'on_leave', (select count(*) from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.status = 'departed'),
      'overdue', (select count(*) from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.status = 'overdue'),
      'missing', (select count(*) from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.status = 'missing'),
      'transfers_waiting', (select count(*) from public.hst_transfers t join public.hst_allocations a on a.tenant_id = t.tenant_id and a.id = t.allocation_id where t.tenant_id = h.tenant_id and a.hostel_id = h.id and t.status = 'pending'),
      'visitors_waiting', (select count(*) from public.hst_visitors v where v.tenant_id = h.tenant_id and v.hostel_id = h.id and v.status = 'requested'),
      'visitors_inside', (select count(*) from public.hst_visitors v where v.tenant_id = h.tenant_id and v.hostel_id = h.id and v.status = 'checked_in'),
      'open_requests', (select count(*) from public.hst_requests r where r.tenant_id = h.tenant_id and r.hostel_id = h.id and r.status in ('open', 'forwarded')),
      'open_incidents', case when private.hst_can(p_tenant_id, p_actor_id, h.id, 'incident') then (select count(*) from public.hst_incidents i where i.tenant_id = h.tenant_id and i.hostel_id = h.id and i.status in ('open', 'under_review', 'escalated')) end,
      'billing_blocked', (select count(*) from public.hst_allocations a where a.tenant_id = h.tenant_id and a.hostel_id = h.id and a.billing_state = 'blocked' and a.status = 'checked_in')) order by h.code)
    from private.hst_hostels_for(p_tenant_id, p_actor_id, 'view') h), '[]'::jsonb));
end $$;

create function public.hst_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce(nullif(p->>'from', '')::date, current_date - 30); v_to date := coalesce(nullif(p->>'to', '')::date, current_date); v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_cap text; v_out jsonb;
begin
  if p_kind not in ('occupancy', 'allocations', 'leaves', 'attendance', 'incidents', 'visitors') then raise exception 'kind is occupancy, allocations, leaves, attendance, incidents or visitors' using errcode = '22023'; end if;
  if v_to - v_from > 366 then raise exception 'a report covers at most 366 days' using errcode = '22023'; end if;
  v_cap := case p_kind when 'incidents' then 'incident' when 'visitors' then 'operate' else 'view' end;
  if v_hostel is not null then perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, v_cap); end if;
  if p_kind = 'occupancy' then
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code, 'name', h.name, 'campus_id', h.campus_id) || private.hst_occupancy(p_tenant_id, h.id) order by h.code), '[]'::jsonb) into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  elsif p_kind = 'allocations' then
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code,
      'applications', (select jsonb_object_agg(s, c) from (select status s, count(*) c from public.hst_applications x where x.tenant_id = h.tenant_id and x.hostel_id = h.id and x.created_at::date between v_from and v_to group by status) q),
      'allocations', (select jsonb_object_agg(s, c) from (select status s, count(*) c from public.hst_allocations a where a.tenant_id = h.tenant_id and a.hostel_id = h.id and a.created_at::date between v_from and v_to group by status) q),
      'waitlisted_now', (select count(*) from public.hst_applications x where x.tenant_id = h.tenant_id and x.status = 'waitlisted' and x.hostel_id = h.id),
      'transfers', (select jsonb_object_agg(s, c) from (select t.status s, count(*) c from public.hst_transfers t join public.hst_allocations a on a.tenant_id = t.tenant_id and a.id = t.allocation_id where t.tenant_id = h.tenant_id and a.hostel_id = h.id and t.created_at::date between v_from and v_to group by t.status) q)) order by h.code), '[]'::jsonb)
      into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  elsif p_kind = 'leaves' then
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code, 'by_status', (select jsonb_object_agg(s, c) from (select status s, count(*) c from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.from_at::date between v_from and v_to group by status) q),
      'by_kind', (select jsonb_object_agg(k, c) from (select kind k, count(*) c from public.hst_leaves l where l.tenant_id = h.tenant_id and l.hostel_id = h.id and l.from_at::date between v_from and v_to group by kind) q)) order by h.code), '[]'::jsonb)
      into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  elsif p_kind = 'attendance' then
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code, 'rollcalls', (select count(*) from public.hst_rollcalls r where r.tenant_id = h.tenant_id and r.hostel_id = h.id and r.roll_date between v_from and v_to and r.status = 'finalized'),
      'marks', (select jsonb_object_agg(s, c) from (select k.status s, count(*) c from public.hst_rollcall_marks k join public.hst_rollcalls r on r.tenant_id = k.tenant_id and r.id = k.rollcall_id where r.tenant_id = h.tenant_id and r.hostel_id = h.id and r.roll_date between v_from and v_to and r.status = 'finalized' group by k.status) q),
      'open_rollcalls', (select count(*) from public.hst_rollcalls r where r.tenant_id = h.tenant_id and r.hostel_id = h.id and r.status = 'open' and r.roll_date < current_date)) order by h.code), '[]'::jsonb)
      into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  elsif p_kind = 'incidents' then
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code, 'by_severity', (select jsonb_object_agg(s, c) from (select severity s, count(*) c from public.hst_incidents i where i.tenant_id = h.tenant_id and i.hostel_id = h.id and i.occurred_at::date between v_from and v_to group by severity) q),
      'by_status', (select jsonb_object_agg(s, c) from (select status s, count(*) c from public.hst_incidents i where i.tenant_id = h.tenant_id and i.hostel_id = h.id and i.occurred_at::date between v_from and v_to group by status) q)) order by h.code), '[]'::jsonb)
      into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  else
    select coalesce(jsonb_agg(jsonb_build_object('hostel_id', h.id, 'code', h.code, 'by_status', (select jsonb_object_agg(s, c) from (select status s, count(*) c from public.hst_visitors v where v.tenant_id = h.tenant_id and v.hostel_id = h.id and v.expected_at::date between v_from and v_to group by status) q))order by h.code), '[]'::jsonb)
      into v_out from private.hst_hostels_for(p_tenant_id, p_actor_id, v_cap) h where v_hostel is null or h.id = v_hostel;
  end if;
  return jsonb_build_object('kind', p_kind, 'from', v_from, 'to', v_to, 'rows', v_out);
end $$;

-- The audit trail: administrators of the hostel only, newest first. Details live on the records; this shows who did what and when.
create function public.hst_events_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hostel uuid := nullif(p->>'hostel_id', '')::uuid; v_limit integer := least(greatest(coalesce((p->>'limit')::int, 100), 1), 500);
begin
  if v_hostel is not null then perform private.hst_need(p_tenant_id, p_actor_id, v_hostel, 'manage');
  elsif not private.hst_is_admin(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(e) - 'tenant_id' order by e.occurred_at desc) from (select * from public.hst_events ev where ev.tenant_id = p_tenant_id and (v_hostel is null or ev.hostel_id = v_hostel)
      and (v_hostel is not null or ev.hostel_id is null or private.hst_can(p_tenant_id, p_actor_id, ev.hostel_id, 'manage')) and (nullif(p->>'action', '') is null or ev.action like (p->>'action') || '%') order by ev.occurred_at desc limit v_limit) e), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 19. What a family may see (every part re-checks M4's family rule for the student)
-- ===========================================================================
create function public.hst_family_overview_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare al public.hst_allocations;
begin
  if not private.hst_family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic') then raise exception 'student not found' using errcode = 'P0404'; end if;
  select * into al from public.hst_allocations where tenant_id = p_tenant_id and student_id = p_student_id and status in ('offered', 'accepted', 'checked_in') order by (status = 'checked_in') desc, created_at desc limit 1;
  return jsonb_build_object('student_id', p_student_id,
    'allocation', case when al.id is null then null else jsonb_build_object('id', al.id, 'status', al.status, 'hostel', (select h.name from public.hst_hostels h where h.tenant_id = p_tenant_id and h.id = al.hostel_id), 'room_no', (select r.room_no from public.hst_rooms r where r.tenant_id = p_tenant_id and r.id = al.room_id),
      'bed_no', (select b.bed_no from public.hst_beds b where b.tenant_id = p_tenant_id and b.id = al.bed_id), 'valid_from', al.valid_from, 'valid_to', al.valid_to, 'offer_expires_at', al.offer_expires_at, 'billing_state', al.billing_state) end,
    'application', (select jsonb_build_object('id', x.id, 'status', x.status, 'created_at', x.created_at) from public.hst_applications x where x.tenant_id = p_tenant_id and x.student_id = p_student_id order by x.created_at desc limit 1),
    'open_leaves', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'status', l.status, 'from_at', l.from_at, 'to_at', l.to_at, 'guardian_confirmed', l.guardian_confirmed_by is not null) order by l.from_at) from public.hst_leaves l where l.tenant_id = p_tenant_id and l.student_id = p_student_id and l.status in ('requested', 'approved', 'departed', 'overdue', 'missing')), '[]'::jsonb),
    'recent_attendance', case when private.hst_family_ok(p_tenant_id, p_actor_id, p_student_id, 'attendance') then coalesce((select jsonb_agg(jsonb_build_object('date', r.roll_date, 'session', r.session, 'status', k.status) order by r.roll_date desc, r.session)
      from (select k2.* from public.hst_rollcall_marks k2 join public.hst_rollcalls r2 on r2.tenant_id = k2.tenant_id and r2.id = k2.rollcall_id where k2.tenant_id = p_tenant_id and k2.student_id = p_student_id and r2.status = 'finalized' order by r2.roll_date desc limit 14) k
      join public.hst_rollcalls r on r.tenant_id = k.tenant_id and r.id = k.rollcall_id), '[]'::jsonb) end,
    'visible_incidents', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'occurred_at', i.occurred_at, 'summary', i.summary, 'status', i.status) order by i.occurred_at desc) from public.hst_incident_students s join public.hst_incidents i on i.tenant_id = s.tenant_id and i.id = s.incident_id
      where s.tenant_id = p_tenant_id and s.student_id = p_student_id and i.guardian_visible and i.status in ('resolved', 'closed')), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 20. Contracts for other modules
-- ===========================================================================
-- M32 (mess): boarders to feed on a date. Names and class only; no medical, dietary or disciplinary data (M22 owns those, the mess asks M22 under its own rules).
create function public.hst_mess_roster_v1(p_tenant_id uuid, p_actor_id uuid, p_hostel_id uuid, p_on date default current_date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.hst_hostels := private.hst_need(p_tenant_id, p_actor_id, p_hostel_id, 'view');
begin
  return jsonb_build_object('hostel_id', h.id, 'on', p_on, 'boarders', coalesce((select jsonb_agg(jsonb_build_object('student_id', a.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'room_no', r.room_no,
      'away', exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status in ('departed', 'overdue', 'missing') and l.departed_at::date <= p_on)
              or exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status = 'approved' and p_on between l.from_at::date and l.to_at::date)) order by r.room_no, s.full_name)
    from public.hst_allocations a join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id join public.hst_rooms r on r.tenant_id = a.tenant_id and r.id = a.room_id
   where a.tenant_id = p_tenant_id and a.hostel_id = h.id and a.status = 'checked_in' and a.valid_from <= p_on and (a.valid_to is null or a.valid_to >= p_on)), '[]'::jsonb));
end $$;

-- M25 (no-dues): a boarder with a live place, an unreturned leave, a blocked charge or an open incident needs hostel clearance. Service role only, called from the certificate flow.
create function public.hst_clearance_v1(p_tenant_id uuid, p_student_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_live integer; v_away integer; v_blocked integer; v_unpaid integer;
begin
  select count(*) into v_live from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = p_student_id and a.status in ('offered', 'accepted', 'checked_in');
  select count(*) into v_away from public.hst_leaves l where l.tenant_id = p_tenant_id and l.student_id = p_student_id and l.status in ('departed', 'overdue', 'missing');
  select count(*) into v_blocked from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = p_student_id and a.billing_state = 'blocked';
  select count(*) into v_unpaid from public.hst_allocations a join public.student_invoices i on i.tenant_id = a.tenant_id and i.id = a.invoice_id where a.tenant_id = p_tenant_id and a.student_id = p_student_id and i.status not in ('paid', 'void');
  return jsonb_build_object('cleared', v_live = 0 and v_away = 0 and v_blocked = 0 and v_unpaid = 0, 'live_places', v_live, 'open_leaves', v_away, 'billing_blocked', v_blocked, 'unpaid_invoices', v_unpaid,
    'ever_boarded', exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = p_student_id and a.status in ('checked_in', 'checked_out', 'transferred')));
end $$;

-- ===========================================================================
-- 21. Sweep (cron): expire offers and visits, mark leaves overdue and missing, tell the warden and the guardians once
-- ===========================================================================
create function public.hst_sweep_v1(p_now timestamptz default now()) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_off integer := 0; v_over integer := 0; v_miss integer := 0; v_vis integer := 0; v_grace integer; v_after integer;
begin
  for r in select a.* from public.hst_allocations a where a.status = 'offered' and a.offer_expires_at < p_now for update skip locked loop
    update public.hst_allocations set status = 'expired', end_reason = 'offer expired', version = version + 1, updated_at = p_now where id = r.id;
    update public.hst_applications set status = 'approved', updated_at = p_now where tenant_id = r.tenant_id and id = r.application_id and status = 'allocated';
    perform private.hst_event(r.tenant_id, null, 'allocation.offer_expired', r.hostel_id, r.student_id, 'allocation', r.id);
    v_off := v_off + 1;
  end loop;
  for r in select l.*, coalesce((h.settings->>'overdue_grace_minutes')::int, 60) g, coalesce((h.settings->>'missing_after_hours')::int, 6) m from public.hst_leaves l join public.hst_hostels h on h.tenant_id = l.tenant_id and h.id = l.hostel_id
            where l.status in ('departed', 'overdue') and l.to_at + make_interval(mins => coalesce((h.settings->>'overdue_grace_minutes')::int, 60)) < p_now for update of l skip locked loop
    if r.status = 'departed' then
      update public.hst_leaves set status = 'overdue', overdue_at = p_now, updated_at = p_now where id = r.id;
      perform private.hst_notify_staff(r.tenant_id, r.hostel_id, array['warden', 'assistant_warden'], 'Boarder overdue', 'A boarder has not returned from leave.');
      perform private.hst_notify_guardians(r.tenant_id, r.student_id, 'Return from hostel leave is overdue', 'Your child has not returned to the hostel yet. Please contact the warden.');
      perform private.hst_event(r.tenant_id, null, 'leave.overdue', r.hostel_id, r.student_id, 'leave', r.id);
      perform private.hst_emit(r.tenant_id, 'hostel.leave.overdue', jsonb_build_object('leave_id', r.id, 'student_id', r.student_id, 'hostel_id', r.hostel_id), 'hst:leave:over:' || r.id);
      v_over := v_over + 1;
    elsif r.to_at + make_interval(hours => r.m) < p_now then
      update public.hst_leaves set status = 'missing', missing_at = p_now, updated_at = p_now where id = r.id;
      perform private.hst_notify_staff(r.tenant_id, r.hostel_id, array['warden', 'assistant_warden'], 'Boarder not accounted for', 'A boarder is still not back from leave. Follow the missing-student procedure.');
      perform private.hst_notify_guardians(r.tenant_id, r.student_id, 'Hostel cannot reach your child', 'Your child is still not back from leave. The school is following its procedure; please contact the warden at once.');
      perform private.hst_event(r.tenant_id, null, 'leave.missing', r.hostel_id, r.student_id, 'leave', r.id);
      perform private.hst_emit(r.tenant_id, 'hostel.leave.missing', jsonb_build_object('leave_id', r.id, 'student_id', r.student_id, 'hostel_id', r.hostel_id), 'hst:leave:miss:' || r.id);
      v_miss := v_miss + 1;
    end if;
  end loop;
  update public.hst_leaves set status = 'cancelled', decision_note = 'never started', updated_at = p_now where status in ('requested', 'approved') and to_at < p_now;
  update public.hst_visitors set status = 'expired' where status in ('requested', 'approved') and expected_at + interval '24 hours' < p_now;
  get diagnostics v_vis = row_count;
  return jsonb_build_object('offers_expired', v_off, 'leaves_overdue', v_over, 'leaves_missing', v_miss, 'visits_expired', v_vis);
end $$;

-- ===========================================================================
-- 19. Grants: the service role only
-- ===========================================================================
revoke all on function private.hst_events_immutable() from public, anon, authenticated;
grant execute on function private.hst_events_immutable() to service_role;
revoke all on function private.hst_events_no_truncate() from public, anon, authenticated;
grant execute on function private.hst_events_no_truncate() to service_role;
revoke all on function private.hst_rollcall_guard() from public, anon, authenticated;
grant execute on function private.hst_rollcall_guard() to service_role;
revoke all on function private.hst_event(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.hst_event(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.hst_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_is_admin(uuid,uuid) to service_role;
revoke all on function private.hst_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.hst_hostel(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_hostel(uuid,uuid) to service_role;
revoke all on function private.hst_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hst_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.hst_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hst_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.hst_hostels_for(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hst_hostels_for(uuid,uuid,text) to service_role;
revoke all on function private.hst_family_ok(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hst_family_ok(uuid,uuid,uuid,text) to service_role;
revoke all on function private.hst_idem(text) from public, anon, authenticated;
grant execute on function private.hst_idem(text) to service_role;
revoke all on function private.hst_notify_guardians(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function private.hst_notify_guardians(uuid,uuid,text,text) to service_role;
revoke all on function private.hst_notify_staff(uuid,uuid,text[],text,text) from public, anon, authenticated;
grant execute on function private.hst_notify_staff(uuid,uuid,text[],text,text) to service_role;
revoke all on function private.hst_student_campus(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_student_campus(uuid,uuid) to service_role;
revoke all on function private.hst_eligible(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_eligible(uuid,uuid,uuid,uuid) to service_role;
revoke all on function private.hst_occupancy(uuid,uuid,date) from public, anon, authenticated;
grant execute on function private.hst_occupancy(uuid,uuid,date) to service_role;
revoke all on function public.hst_hostel_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_hostel_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_hostel_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.hst_hostel_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.hst_hostel_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_hostel_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_hostel_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_hostel_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_building_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_building_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_room_type_set_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_room_type_set_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_room_type_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_room_type_list_v1(uuid,uuid) to service_role;
revoke all on function public.hst_room_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_room_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_beds_generate_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hst_beds_generate_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hst_bed_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_bed_status_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_structure_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_structure_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_staff_assign_v1(uuid,uuid,uuid,uuid,text,boolean,date) from public, anon, authenticated;
grant execute on function public.hst_staff_assign_v1(uuid,uuid,uuid,uuid,text,boolean,date) to service_role;
revoke all on function public.hst_staff_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_staff_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_staff_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_staff_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.hst_emit(uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function private.hst_emit(uuid,text,jsonb,text) to service_role;
revoke all on function private.hst_denied(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.hst_denied(uuid,uuid,uuid,text,uuid,text) to service_role;
revoke all on function public.hst_apply_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_apply_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_application_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_application_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_application_decide_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.hst_application_decide_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.hst_application_withdraw_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_application_withdraw_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.hst_pick_bed(uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_pick_bed(uuid,uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hst_offer_v1(uuid,uuid,uuid,uuid,date,date,integer) from public, anon, authenticated;
grant execute on function public.hst_offer_v1(uuid,uuid,uuid,uuid,date,date,integer) to service_role;
revoke all on function public.hst_offer_respond_v1(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.hst_offer_respond_v1(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.hst_bill(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hst_bill(uuid,uuid) to service_role;
revoke all on function public.hst_bill_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_bill_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_check_in_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_check_in_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_check_out_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_check_out_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_renew_v1(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hst_renew_v1(uuid,uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hst_allocation_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_allocation_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_allocation_history_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_allocation_history_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_transfer_request_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_transfer_request_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_transfer_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.hst_transfer_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.hst_transfer_list_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_transfer_list_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_leave_request_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_leave_request_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_leave_consent_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_leave_consent_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_leave_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.hst_leave_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.hst_leave_depart_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_leave_depart_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_leave_return_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hst_leave_return_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hst_leave_cancel_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_leave_cancel_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_leave_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_leave_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_rollcall_open_v1(uuid,uuid,uuid,date,text) from public, anon, authenticated;
grant execute on function public.hst_rollcall_open_v1(uuid,uuid,uuid,date,text) to service_role;
revoke all on function public.hst_rollcall_mark_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_rollcall_mark_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_rollcall_finalize_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_rollcall_finalize_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_rollcall_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_rollcall_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_rollcall_list_v1(uuid,uuid,uuid,date,date) from public, anon, authenticated;
grant execute on function public.hst_rollcall_list_v1(uuid,uuid,uuid,date,date) to service_role;
revoke all on function public.hst_incident_report_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_incident_report_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_incident_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_incident_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_incident_list_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_incident_list_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_incident_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_incident_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_visitor_request_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_visitor_request_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_visitor_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.hst_visitor_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.hst_visitor_in_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_visitor_in_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hst_visitor_out_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_visitor_out_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_visitor_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_visitor_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_request_create_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_request_create_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_request_link_v1(uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_request_link_v1(uuid,uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hst_request_resolve_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.hst_request_resolve_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.hst_request_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_request_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_notice_publish_v1(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.hst_notice_publish_v1(uuid,uuid,uuid,text,text,text) to service_role;
revoke all on function public.hst_dashboard_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_dashboard_v1(uuid,uuid) to service_role;
revoke all on function public.hst_report_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.hst_report_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.hst_events_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_events_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hst_family_overview_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_family_overview_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hst_mess_roster_v1(uuid,uuid,uuid,date) from public, anon, authenticated;
grant execute on function public.hst_mess_roster_v1(uuid,uuid,uuid,date) to service_role;
revoke all on function public.hst_clearance_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hst_clearance_v1(uuid,uuid) to service_role;
revoke all on function public.hst_sweep_v1(timestamptz) from public, anon, authenticated;
grant execute on function public.hst_sweep_v1(timestamptz) to service_role;
