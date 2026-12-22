-- DronaIQ Module 24, completion: campus scope, visibility, ownership, schedule changes, reminders, resources, budgets, support and guests.
-- Builds on 20261219000047_events_activities_backend.sql and keeps its tables and functions. What was missing there:
--   * no campus on an event and no campus check anywhere (M28)
--   * any teacher could edit or cancel any event, and every approved event was visible to every parent and student
--   * a schedule change silently closed registration, never said so to the people registered, and lost the "registration open" state
--   * no reminders, no rooms or other resources, no budget, no guest list, no link to facilities, medical or reception
-- Other modules are reached only through their existing functions, and only when installed (checked at run time): M28 private.campus_allows_user,
-- M23 fac_locations and facility_request_submit_v1, M22 private.med_notify_staff, M21 reception_visit_create_v1, M16 library_books. When a module is absent the
-- action is recorded and says so; it is never reported as delivered.

-- ===========================================================================
-- 1. Columns
-- ===========================================================================
alter table public.school_events
  add column campus_id uuid,
  add column visibility text not null default 'school' check (visibility in ('school', 'eligible', 'staff')),
  add column reminder_days integer[] not null default '{1}' check (cardinality(reminder_days) <= 5 and reminder_days <@ array[0, 1, 2, 3, 5, 7, 14, 30]),
  add column schedule_version integer not null default 1,
  add column resume_status text check (resume_status is null or resume_status = 'registration_open'),
  add column budget_status text not null default 'none' check (budget_status in ('none', 'draft', 'submitted', 'approved', 'rejected')),
  add column budget_submitted_by uuid;

do $$
begin
  if to_regclass('public.campuses') is not null then
    alter table public.school_events add constraint school_events_campus_fk foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id);
  end if;
end $$;
create index school_events_campus_idx on public.school_events (tenant_id, campus_id, starts_on);

-- ===========================================================================
-- 2. New tables (locked: forced row level security, service role only)
-- ===========================================================================
create table public.event_resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('room', 'equipment', 'library', 'transport', 'refreshment', 'staff_support', 'other')),
  label text not null check (char_length(btrim(label)) between 2 and 160),
  quantity integer not null default 1 check (quantity between 1 and 100000),
  facility_location_id uuid,
  library_book_id uuid,
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'needs_review', 'rejected', 'released')),
  note text check (note is null or char_length(note) <= 500),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, library_book_id) references public.library_books (tenant_id, id),
  check (facility_location_id is null or kind = 'room'),
  check (library_book_id is null or kind = 'library')
);
create index event_resources_event_idx on public.event_resources (tenant_id, event_id);
create index event_resources_room_idx on public.event_resources (tenant_id, facility_location_id) where facility_location_id is not null and status = 'confirmed';

create table public.event_budget_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  category text not null check (category in ('venue', 'equipment', 'printing', 'refreshment', 'prizes', 'transport', 'honorarium', 'other')),
  description text check (description is null or char_length(description) <= 300),
  planned_paise bigint not null check (planned_paise >= 0),
  actual_paise bigint check (actual_paise is null or actual_paise >= 0),
  created_by uuid not null, updated_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade
);
create index event_budget_lines_event_idx on public.event_budget_lines (tenant_id, event_id);

create table public.event_support_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('facilities', 'medical')),
  note text check (note is null or char_length(note) <= 500),
  status text not null check (status in ('delivered', 'not_delivered')),
  delivered_ref text,
  detail text check (detail is null or char_length(detail) <= 300),
  requested_by uuid not null,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade
);
create index event_support_requests_event_idx on public.event_support_requests (tenant_id, event_id);

create table public.event_guests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 160),
  phone text not null check (char_length(phone) between 7 and 20),
  organisation text check (organisation is null or char_length(organisation) <= 160),
  purpose text check (purpose is null or char_length(purpose) <= 200),
  status text not null default 'invited' check (status in ('invited', 'cancelled')),
  reception_status text not null default 'not_delivered' check (reception_status in ('created', 'not_delivered')),
  reception_visit_id uuid,
  reception_detail text check (reception_detail is null or char_length(reception_detail) <= 300),
  invited_by uuid not null,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade
);
create index event_guests_event_idx on public.event_guests (tenant_id, event_id);

create table public.event_reminders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  participation_id uuid not null references public.event_participations(id) on delete cascade,
  days_before integer not null,
  sent_on date not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, participation_id, days_before),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade
);

alter table public.event_resources enable row level security; alter table public.event_resources force row level security;
alter table public.event_budget_lines enable row level security; alter table public.event_budget_lines force row level security;
alter table public.event_support_requests enable row level security; alter table public.event_support_requests force row level security;
alter table public.event_guests enable row level security; alter table public.event_guests force row level security;
alter table public.event_reminders enable row level security; alter table public.event_reminders force row level security;
revoke all on public.event_resources, public.event_budget_lines, public.event_support_requests, public.event_guests, public.event_reminders from public, anon, authenticated, service_role;
grant select on public.event_resources, public.event_budget_lines, public.event_support_requests, public.event_guests, public.event_reminders to service_role;

-- ===========================================================================
-- 3. Helpers (private)
-- ===========================================================================
-- M28 campus rule, when installed. A school with no campus module has one implicit campus and everyone passes.
create function private.m24_campus_ok(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v boolean;
begin
  if to_regprocedure('private.campus_allows_user(uuid,uuid,uuid)') is null then return true; end if;
  execute 'select private.campus_allows_user($1, $2, $3)' into v using p_tenant, p_user, p_campus;
  return coalesce(v, false);
end $$;
-- Reading: a school-wide event (no campus) is for everyone; a campus event is for people who cover that campus.
create function private.m24_campus_read(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select p_campus is null or private.m24_campus_ok(p_tenant, p_user, p_campus) $$;

create function private.m24_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;

create function private.m24_staff_user(p_tenant uuid, p_staff uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select s.user_id from public.staff_profiles s where s.tenant_id = p_tenant and s.id = p_staff
$$;

-- The campus a student is placed at today (M28), or null when the module is absent or the student has no placement.
create function private.m24_student_campus(p_tenant uuid, p_student uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  if to_regclass('public.student_campus_placements') is null then return null; end if;
  execute 'select pl.campus_id from public.student_campus_placements pl where pl.tenant_id = $1 and pl.student_id = $2 and pl.valid_from <= current_date and (pl.valid_to is null or pl.valid_to >= current_date) order by pl.valid_from desc limit 1' into v using p_tenant, p_student;
  return v;
end $$;

-- Principals, administrators and the event's own teacher organizers may change an event; the campus decides which events.
create function private.m24_can_manage(p_tenant uuid, p_user uuid, e public.school_events) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.m24_role(p_tenant, p_user);
begin
  if v_role is null then return false; end if;
  if v_role in ('super_admin', 'principal', 'admin_staff') then return private.m24_campus_ok(p_tenant, p_user, e.campus_id) or (e.campus_id is null and private.m24_campus_ok(p_tenant, p_user, null)); end if;
  if v_role = 'teacher' then
    return coalesce(e.created_by = p_user or private.m24_staff_user(p_tenant, e.organizer_staff_id) = p_user or private.m24_staff_user(p_tenant, e.coordinator_staff_id) = p_user, false)
       and private.m24_campus_read(p_tenant, p_user, e.campus_id);
  end if;
  return false;
end $$;

create function private.m24_student_eligible(p_tenant uuid, e public.school_events, p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_class uuid;
begin
  if e.eligibility_json ? 'student_ids' and not exists (select 1 from jsonb_array_elements_text(e.eligibility_json->'student_ids') x where x = p_student::text) then return false; end if;
  if e.eligibility_json ? 'class_ids' then
    select en.class_id into v_class from public.student_enrollments en where en.tenant_id = p_tenant and en.student_id = p_student and en.academic_session_id = e.academic_session_id and en.enrollment_status not in ('transferred', 'withdrawn') limit 1;
    if v_class is null or not exists (select 1 from jsonb_array_elements_text(e.eligibility_json->'class_ids') x where x = v_class::text) then return false; end if;
  end if;
  if e.eligibility_json ? 'section_ids' and not exists (
    select 1 from public.student_enrollments en join jsonb_array_elements_text(e.eligibility_json->'section_ids') a on a = en.section_id::text
     where en.tenant_id = p_tenant and en.student_id = p_student and en.academic_session_id = e.academic_session_id and en.enrollment_status not in ('transferred', 'withdrawn')) then return false; end if;
  return true;
end $$;

-- The children this person may act for: the student themself, or the children a guardian is linked to.
create function private.m24_my_students(p_tenant uuid, p_user uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select s.id from public.students s where s.tenant_id = p_tenant and s.user_id = p_user
    union select sg.student_id from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant and g.user_id = p_user) x
$$;

-- Can this person see the event, and how? 'manage', 'staff' (staff roles, read), 'family' (parent or student of an eligible child) or null.
create function private.m24_event_access(p_tenant uuid, p_user uuid, e public.school_events) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.m24_role(p_tenant, p_user); v_kids uuid[]; k uuid; v_pl uuid;
begin
  if v_role is null then return null; end if;
  if private.m24_can_manage(p_tenant, p_user, e) then return 'manage'; end if;
  if v_role in ('super_admin', 'principal', 'admin_staff', 'trustee', 'accountant') then
    return case when private.m24_campus_read(p_tenant, p_user, e.campus_id) then 'staff' else null end;
  end if;
  if v_role = 'teacher' then
    return case when private.m24_campus_read(p_tenant, p_user, e.campus_id) and (e.approval_status = 'approved' and e.status <> 'cancelled') then 'staff' else null end;
  end if;
  if v_role in ('parent', 'student') then
    if e.approval_status <> 'approved' or e.status in ('cancelled', 'draft') or e.visibility = 'staff' then return null; end if;
    if e.campus_id is not null then
      v_kids := private.m24_my_students(p_tenant, p_user);
      foreach k in array v_kids loop
        v_pl := private.m24_student_campus(p_tenant, k);
        if (v_pl is null or v_pl = e.campus_id) and (e.visibility = 'school' or private.m24_student_eligible(p_tenant, e, k)) then return 'family'; end if;
      end loop;
      return null;
    end if;
    if e.visibility = 'school' then return 'family'; end if;
    v_kids := private.m24_my_students(p_tenant, p_user);
    foreach k in array v_kids loop if private.m24_student_eligible(p_tenant, e, k) then return 'family'; end if; end loop;
    return null;
  end if;
  return null;
end $$;

-- The waitlist is numbered 1, 2, 3 in the order people joined, with no gaps after someone is promoted or leaves.
create function private.m24_renumber_waitlist(p_tenant uuid, p_event uuid) returns void
language sql volatile security definer set search_path = '' as $$
  update public.event_participations p set waitlist_position = r.n
    from (select id, row_number() over (order by waitlist_position nulls last, created_at, id)::integer as n
            from public.event_participations where tenant_id = p_tenant and event_id = p_event and status = 'waitlisted') r
   where p.id = r.id and p.waitlist_position is distinct from r.n
$$;

-- The same promotion as before, now closing the gaps it leaves in the waitlist numbers.
create or replace function private.m24_promote_waitlist_v1(p_tenant_id uuid, p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.school_events%rowtype;
  v_row public.event_participations%rowtype;
  v_active integer;
begin
  select * into v_event from public.school_events
   where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then return; end if;
  if v_event.status <> 'registration_open' or v_event.approval_status <> 'approved' then perform private.m24_renumber_waitlist(p_tenant_id, p_event_id); return; end if;

  select count(*) into v_active from public.event_participations
   where tenant_id = p_tenant_id and event_id = p_event_id
     and status in ('registered', 'pending_payment', 'checked_in');

  loop
    if v_event.max_participants is not null and v_active >= v_event.max_participants then exit; end if;
    select * into v_row from public.event_participations
     where tenant_id = p_tenant_id and event_id = p_event_id and status = 'waitlisted'
     order by waitlist_position, created_at, id limit 1 for update;
    if not found then exit; end if;

    if v_row.participant_type = 'student' and v_event.fee_amount_paise > 0 then
      update public.event_participations
         set status = 'pending_payment', waitlist_position = null, updated_at = now()
       where id = v_row.id;
      update public.event_participations set fee_collect_request_id = (private.m24_fee_request_v1(
        p_tenant_id, v_row.student_id, v_event.fee_amount_paise)->>'request_id')::uuid
       where id = v_row.id;
    else
      update public.event_participations
         set status = 'registered', waitlist_position = null, updated_at = now()
       where id = v_row.id;
    end if;
    v_active := v_active + 1;
    perform private.m24_notify_v1(p_tenant_id, 'activities.event.waitlist_promoted',
      jsonb_build_object('event_id', p_event_id, 'participation_id', v_row.id),
      'm24-promoted:' || v_row.id::text);
  end loop;
  perform private.m24_renumber_waitlist(p_tenant_id, p_event_id);
end $$;

-- Tell the people registered for an event (guardians through the M18 consumer) that something changed. One outbox row per registration and version.
create function private.m24_notify_registrants(p_tenant uuid, p_event uuid, p_type text, p_key text) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select p.id from public.event_participations p where p.tenant_id = p_tenant and p.event_id = p_event and p.status in ('pending_payment', 'registered', 'waitlisted', 'checked_in') loop
    perform private.m24_notify_v1(p_tenant, p_type, jsonb_build_object('event_id', p_event, 'participation_id', r.id), p_key || ':' || r.id::text);
    n := n + 1;
  end loop;
  return n;
end $$;

create function private.m24_audit(p_tenant uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant, p_actor, coalesce(private.m24_role(p_tenant, p_actor), 'unknown'), p_action, p_type, p_id::text, coalesce(p_meta, '{}'::jsonb))
$$;

-- Registration guard: the rules every registration must pass whoever writes it (campus, audience).
create function private.m24_registration_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_actor uuid := coalesce(new.updated_by, new.recorded_by); v_role text; v_pl uuid;
begin
  if tg_op = 'UPDATE' and not (old.status = 'cancelled' and new.status <> 'cancelled') then return new; end if;
  select * into e from public.school_events x where x.tenant_id = new.tenant_id and x.id = new.event_id;
  if not found then return new; end if;
  v_role := private.m24_role(new.tenant_id, v_actor);
  if e.visibility = 'staff' and new.participant_type = 'student' then raise exception 'this event is for staff only' using errcode = 'P0415'; end if;
  if e.campus_id is not null then
    if v_role in ('super_admin', 'principal', 'admin_staff', 'teacher', 'trustee', 'accountant') and not private.m24_campus_read(new.tenant_id, v_actor, e.campus_id) then
      raise exception 'event not found' using errcode = 'P0404';
    end if;
    if new.participant_type = 'student' then
      v_pl := private.m24_student_campus(new.tenant_id, new.student_id);
      if v_pl is not null and v_pl <> e.campus_id then raise exception 'this event is for another campus' using errcode = 'P0415'; end if;
    end if;
  end if;
  return new;
end $$;
create trigger event_participations_registration_guard before insert or update on public.event_participations for each row execute function private.m24_registration_guard();

-- ===========================================================================
-- 4. Access, listing
-- ===========================================================================
-- Used by every read path that is not already a function here: returns how the person relates to the event, or 'not found'.
create function public.activities_event_access_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_mode text default 'view') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_acc text;
begin
  select * into e from public.school_events x where x.tenant_id = p_tenant_id and x.id = p_event_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  v_acc := private.m24_event_access(p_tenant_id, p_actor_id, e);
  if v_acc is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if p_mode = 'manage' and v_acc <> 'manage' then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if p_mode = 'roster' and v_acc not in ('manage', 'staff') then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if p_mode = 'roster' and private.m24_role(p_tenant_id, p_actor_id) in ('trustee', 'accountant') and false then null; end if;
  return jsonb_build_object('access', v_acc, 'role', private.m24_role(p_tenant_id, p_actor_id), 'campus_id', e.campus_id);
end $$;

create function public.activities_event_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 200), 500);
begin
  if private.m24_role(p_tenant_id, p_actor_id) is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_on, x.created_at) from (
    select e.* from public.school_events e where e.tenant_id = p_tenant_id and private.m24_event_access(p_tenant_id, p_actor_id, e) is not null
       and (p->>'academic_session_id' is null or e.academic_session_id = (p->>'academic_session_id')::uuid) and (p->>'status' is null or e.status = p->>'status')
       and (p->>'approval_status' is null or e.approval_status = p->>'approval_status') and (p->>'calendar_type' is null or e.calendar_type = p->>'calendar_type')
       and (p->>'category' is null or e.category = p->>'category') and (p->>'campus_id' is null or e.campus_id = (p->>'campus_id')::uuid)
       and (p->>'from' is null or e.ends_on >= (p->>'from')::date) and (p->>'to' is null or e.starts_on <= (p->>'to')::date)
     order by e.starts_on, e.created_at limit v_limit) x), '[]'::jsonb);
end $$;

create function public.activities_event_get_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_acc text;
begin
  select * into e from public.school_events x where x.tenant_id = p_tenant_id and x.id = p_event_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  v_acc := private.m24_event_access(p_tenant_id, p_actor_id, e);
  if v_acc is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  return to_jsonb(e) || jsonb_build_object('access', v_acc,
    'registered', (select count(*) from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = e.id and p.status in ('pending_payment', 'registered', 'checked_in')),
    'waitlisted', (select count(*) from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = e.id and p.status = 'waitlisted'));
end $$;

-- ===========================================================================
-- 5. Event lifecycle, replaced with campus, ownership, and honest schedule changes
-- ===========================================================================
create or replace function public.activities_event_create_v1(p_tenant_id uuid, p_actor_id uuid, p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_event public.school_events%rowtype; v_campus uuid := nullif(p_input->>'campus_id', '')::uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if jsonb_typeof(p_input) <> 'object' then raise exception 'event input must be an object' using errcode = '22023'; end if;
  if not private.m24_campus_ok(p_tenant_id, p_actor_id, v_campus) then
    if v_campus is null then raise exception 'choose the campus this event is for' using errcode = '22023'; end if;
    raise exception 'campus not found' using errcode = 'P0404';
  end if;
  insert into public.school_events (
    tenant_id, academic_session_id, title, event_type, starts_on, ends_on, venue, status, coordinator_staff_id, created_by, calendar_type, category, description,
    eligibility_json, max_participants, waitlist_enabled, registration_opens_at, registration_closes_at, starts_at, ends_at, fee_amount_paise,
    requires_guardian_consent, organizer_staff_id, approval_status, updated_by, campus_id, visibility, reminder_days
  ) values (
    p_tenant_id, (p_input->>'academic_session_id')::uuid, p_input->>'title', p_input->>'event_type', (p_input->>'starts_on')::date, (p_input->>'ends_on')::date,
    p_input->>'venue', 'planned', nullif(p_input->>'coordinator_staff_id','')::uuid, p_actor_id, coalesce(p_input->>'calendar_type','cultural'), coalesce(p_input->>'category','other'),
    p_input->>'description', coalesce(p_input->'eligibility_json','{}'::jsonb), nullif(p_input->>'max_participants','')::integer, coalesce((p_input->>'waitlist_enabled')::boolean,true),
    nullif(p_input->>'registration_opens_at','')::timestamptz, nullif(p_input->>'registration_closes_at','')::timestamptz, nullif(p_input->>'starts_at','')::time, nullif(p_input->>'ends_at','')::time,
    coalesce(nullif(p_input->>'fee_amount_paise','')::bigint,0), coalesce((p_input->>'requires_guardian_consent')::boolean,true), nullif(p_input->>'organizer_staff_id','')::uuid, 'pending', p_actor_id,
    v_campus, coalesce(p_input->>'visibility', 'school'),
    coalesce(case when jsonb_typeof(p_input->'reminder_days') = 'array' then array(select jsonb_array_elements_text(p_input->'reminder_days')::integer) end, '{1}')
  ) returning * into v_event;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.created', 'school_events', v_event.id, jsonb_build_object('calendar_type', v_event.calendar_type, 'category', v_event.category, 'campus_id', v_event.campus_id));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.created', jsonb_build_object('event_id', v_event.id, 'approval_status', v_event.approval_status), 'm24-created:' || v_event.id::text);
  return to_jsonb(v_event);
end $$;

create or replace function public.activities_event_update_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_event public.school_events%rowtype; v_old public.school_events%rowtype; v_active integer; v_material boolean; v_when boolean; v_campus uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'event update must contain fields' using errcode = '22023'; end if;
  select * into v_old from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, v_old) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, v_old) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if v_old.status in ('cancelled','completed') then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  if nullif(p_patch->>'expected_version', '') is not null and (p_patch->>'expected_version')::integer <> v_old.schedule_version then
    raise exception 'the event was changed by someone else; reload and try again' using errcode = 'P0409';
  end if;
  if p_patch ? 'campus_id' then
    v_campus := nullif(p_patch->>'campus_id', '')::uuid;
    if v_campus is distinct from v_old.campus_id and (exists (select 1 from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.status in ('pending_payment','registered','checked_in','waitlisted'))
        or not private.m24_campus_ok(p_tenant_id, p_actor_id, v_campus)) then raise exception 'the campus of an event with registrations cannot be changed' using errcode = 'P0409'; end if;
  end if;
  if p_patch ? 'max_participants' and nullif(p_patch->>'max_participants','') is not null then
    select count(*) into v_active from public.event_participations where tenant_id = p_tenant_id and event_id = p_event_id and status in ('pending_payment','registered','checked_in');
    if (p_patch->>'max_participants')::integer < v_active then raise exception 'capacity cannot be less than active registrations' using errcode = 'P0413'; end if;
  end if;
  update public.school_events set
    title = case when p_patch ? 'title' then p_patch->>'title' else title end,
    event_type = case when p_patch ? 'event_type' then p_patch->>'event_type' else event_type end,
    calendar_type = case when p_patch ? 'calendar_type' then p_patch->>'calendar_type' else calendar_type end,
    category = case when p_patch ? 'category' then p_patch->>'category' else category end,
    starts_on = case when p_patch ? 'starts_on' then (p_patch->>'starts_on')::date else starts_on end,
    ends_on = case when p_patch ? 'ends_on' then (p_patch->>'ends_on')::date else ends_on end,
    starts_at = case when p_patch ? 'starts_at' then nullif(p_patch->>'starts_at','')::time else starts_at end,
    ends_at = case when p_patch ? 'ends_at' then nullif(p_patch->>'ends_at','')::time else ends_at end,
    venue = case when p_patch ? 'venue' then p_patch->>'venue' else venue end,
    description = case when p_patch ? 'description' then p_patch->>'description' else description end,
    eligibility_json = case when p_patch ? 'eligibility_json' then p_patch->'eligibility_json' else eligibility_json end,
    max_participants = case when p_patch ? 'max_participants' then nullif(p_patch->>'max_participants','')::integer else max_participants end,
    waitlist_enabled = case when p_patch ? 'waitlist_enabled' then (p_patch->>'waitlist_enabled')::boolean else waitlist_enabled end,
    registration_opens_at = case when p_patch ? 'registration_opens_at' then nullif(p_patch->>'registration_opens_at','')::timestamptz else registration_opens_at end,
    registration_closes_at = case when p_patch ? 'registration_closes_at' then nullif(p_patch->>'registration_closes_at','')::timestamptz else registration_closes_at end,
    fee_amount_paise = case when p_patch ? 'fee_amount_paise' then (p_patch->>'fee_amount_paise')::bigint else fee_amount_paise end,
    requires_guardian_consent = case when p_patch ? 'requires_guardian_consent' then (p_patch->>'requires_guardian_consent')::boolean else requires_guardian_consent end,
    coordinator_staff_id = case when p_patch ? 'coordinator_staff_id' then nullif(p_patch->>'coordinator_staff_id','')::uuid else coordinator_staff_id end,
    organizer_staff_id = case when p_patch ? 'organizer_staff_id' then nullif(p_patch->>'organizer_staff_id','')::uuid else organizer_staff_id end,
    campus_id = case when p_patch ? 'campus_id' then nullif(p_patch->>'campus_id','')::uuid else campus_id end,
    visibility = case when p_patch ? 'visibility' then p_patch->>'visibility' else visibility end,
    reminder_days = case when jsonb_typeof(p_patch->'reminder_days') = 'array' then array(select jsonb_array_elements_text(p_patch->'reminder_days')::integer) else reminder_days end,
    schedule_version = schedule_version + 1, updated_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  v_when := (v_event.starts_on, v_event.ends_on, v_event.starts_at, v_event.ends_at, v_event.venue) is distinct from (v_old.starts_on, v_old.ends_on, v_old.starts_at, v_old.ends_at, v_old.venue);
  v_material := v_when or (v_event.fee_amount_paise, v_event.max_participants, v_event.eligibility_json, v_event.campus_id, v_event.requires_guardian_consent, v_event.visibility, v_event.title)
                           is distinct from (v_old.fee_amount_paise, v_old.max_participants, v_old.eligibility_json, v_old.campus_id, v_old.requires_guardian_consent, v_old.visibility, v_old.title);
  -- Only a material change sends an approved event back for approval. Registration is paused until it is approved again, then resumes.
  if v_material and v_old.approval_status = 'approved' then
    update public.school_events set approval_status = 'pending', approved_by = null, approved_at = null, resume_status = case when v_old.status = 'registration_open' then 'registration_open' else resume_status end, status = 'planned'
     where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  elsif v_material and v_old.approval_status <> 'approved' then
    update public.school_events set approval_status = 'pending', status = case when v_old.status = 'registration_open' then 'planned' else v_old.status end,
           resume_status = case when v_old.status = 'registration_open' then 'registration_open' else resume_status end where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  end if;
  if v_when then
    update public.event_resources set status = 'needs_review', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and status = 'confirmed';
    perform private.m24_notify_registrants(p_tenant_id, p_event_id, 'activities.event.rescheduled', 'm24-resched:' || p_event_id::text || ':' || v_event.schedule_version::text);
  end if;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.updated', 'school_events', p_event_id, jsonb_build_object('material', v_material, 'schedule_changed', v_when, 'version', v_event.schedule_version));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.updated', jsonb_build_object('event_id', p_event_id, 'approval_status', v_event.approval_status),
    'm24-updated:' || p_event_id::text || ':' || v_event.schedule_version::text);
  return to_jsonb(v_event);
end $$;

create or replace function public.activities_event_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_decision text, p_comments text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_event public.school_events%rowtype; v_resume text;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'invalid approval decision' using errcode = '22023'; end if;
  if p_decision = 'rejected' and nullif(btrim(p_comments),'') is null then raise exception 'rejection comments are required' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, v_event) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, v_event) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if v_event.status in ('cancelled','completed') then raise exception 'event cannot be approved in its current state' using errcode = 'P0409'; end if;
  if v_event.approval_status <> 'pending' then raise exception 'event is not awaiting approval' using errcode = 'P0409'; end if;
  v_resume := v_event.resume_status;
  update public.school_events set approval_status = p_decision, approved_by = case when p_decision = 'approved' then p_actor_id else null end,
    approved_at = case when p_decision = 'approved' then now() else null end,
    status = case when p_decision = 'approved' then coalesce(resume_status, 'planned') else 'draft' end,
    resume_status = case when p_decision = 'approved' then null else resume_status end, updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  insert into public.event_approvals (tenant_id, event_id, decision, actor_id, actor_role, comments) values (p_tenant_id, p_event_id, p_decision, p_actor_id, v_role, left(p_comments, 1000));
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.' || p_decision, 'school_events', p_event_id, jsonb_build_object('comments', p_comments));
  if p_decision = 'approved' and v_resume = 'registration_open' then perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id); end if;
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.' || p_decision, jsonb_build_object('event_id', p_event_id, 'decision', p_decision), 'm24-approval:' || p_event_id::text || ':' || v_event.updated_at::text);
  return to_jsonb(v_event);
end $$;

create or replace function public.activities_event_status_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if p_status is null or p_status not in ('registration_open','completed') then raise exception 'invalid event status transition' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, v_event) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, v_event) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if v_event.approval_status <> 'approved' or v_event.status in ('cancelled','completed') then raise exception 'approved event required' using errcode = 'P0409'; end if;
  if v_event.status = p_status then return to_jsonb(v_event); end if;
  if p_status = 'completed' and v_event.ends_on > current_date then raise exception 'event cannot be completed before its end date' using errcode = 'P0409'; end if;
  update public.school_events set status = p_status, updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  if p_status = 'registration_open' then perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id); end if;
  if p_status = 'completed' then update public.event_resources set status = 'released', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and status in ('requested', 'confirmed', 'needs_review'); end if;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.' || p_status, 'school_events', p_event_id);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.' || p_status, jsonb_build_object('event_id', p_event_id, 'status', p_status), 'm24-status:' || p_event_id::text || ':' || p_status || ':' || v_event.updated_at::text);
  return to_jsonb(v_event);
end $$;

create or replace function public.activities_event_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if nullif(btrim(p_reason),'') is null then raise exception 'cancellation reason is required' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, v_event) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, v_event) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if v_event.status = 'completed' then raise exception 'completed event cannot be cancelled' using errcode = 'P0409'; end if;
  if v_event.status = 'cancelled' then return to_jsonb(v_event); end if;
  update public.school_events set status = 'cancelled', cancellation_reason = left(btrim(p_reason),500), updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.cancelled', jsonb_build_object('event_id', p_event_id), 'm24-cancelled:' || p_event_id::text);
  perform private.m24_notify_registrants(p_tenant_id, p_event_id, 'activities.event.participation_event_cancelled', 'm24-event-cancelled-participation');
  update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and status in ('pending_payment','registered','waitlisted');
  update public.event_resources set status = 'released', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and status in ('requested', 'confirmed', 'needs_review');
  update public.event_guests set status = 'cancelled' where tenant_id = p_tenant_id and event_id = p_event_id and status = 'invited';
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.cancelled', 'school_events', p_event_id, jsonb_build_object('reason', left(btrim(p_reason),500)));
  return to_jsonb(v_event);
end $$;

-- The old notification list, plus the three new notices.
create or replace function public.activities_event_notification_v1(p_tenant_id uuid, p_event_id uuid, p_participation_id uuid, p_event_type text)
returns table (audience text, recipient_phone text, student_id uuid, target_key text, variables text[])
language plpgsql security definer set search_path = '' as $$
declare v_event public.school_events%rowtype;
begin
  if p_event_type not in (
    'activities.event.created', 'activities.event.updated', 'activities.event.approved', 'activities.event.rejected', 'activities.event.registration_open', 'activities.event.completed',
    'activities.event.cancelled', 'activities.event.participation_registered', 'activities.event.participation_cancelled', 'activities.event.participation_event_cancelled',
    'activities.event.attendance_recorded', 'activities.event.award_recorded', 'activities.event.fee_paid', 'activities.event.waitlist_promoted', 'activities.event.guardian_consent',
    'activities.event.guardian_consent.granted', 'activities.event.guardian_consent.revoked', 'activities.event.guardian_consent_revoked', 'activities.event.certificate_requested',
    'activities.event.certificate_failed', 'activities.event.reminder', 'activities.event.rescheduled'
  ) then raise exception 'unsupported event notification type' using errcode = '22023'; end if;
  select e.* into v_event from public.school_events e where e.tenant_id = p_tenant_id and e.id = p_event_id;
  if not found then return; end if;
  if p_participation_id is null then
    return query select 'principal'::text, null::text, null::uuid, 'principal'::text, array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type]
      union all select 'staff'::text, null::text, null::uuid, 'staff'::text, array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type];
    return;
  end if;
  return query select 'staff'::text, null::text, null::uuid, 'staff'::text, array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type];
  return query
    select 'parent'::text, g.phone, s.id, p.id::text || ':' || g.id::text, array[s.full_name, v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type]
    from public.event_participations p join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id
    join public.student_guardians sg on sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.receives_alerts
    join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.id = p_participation_id and g.phone is not null;
end $$;

-- Analytics only counts events the person may see.
create or replace function public.activities_event_analytics_v1(p_tenant_id uuid, p_actor_id uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_result jsonb;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  with selected_events as (
    select e.id, e.calendar_type, e.category, e.starts_on, e.max_participants from public.school_events e
     where e.tenant_id = p_tenant_id and e.approval_status = 'approved' and e.status <> 'cancelled' and private.m24_campus_read(p_tenant_id, p_actor_id, e.campus_id)
       and (p_from is null or e.starts_on >= p_from) and (p_to is null or e.starts_on <= p_to)
  ), per_event as (
    select e.id, e.calendar_type, e.category, e.starts_on, e.max_participants,
      count(p.id) filter (where p.status in ('registered','pending_payment','checked_in'))::integer as registered, count(p.id) filter (where p.status = 'checked_in')::integer as checked_in
      from selected_events e left join public.event_participations p on p.tenant_id = p_tenant_id and p.event_id = e.id
     group by e.id, e.calendar_type, e.category, e.starts_on, e.max_participants
  )
  select jsonb_build_object('total_events', count(*)::integer, 'total_participants', coalesce(sum(registered),0)::integer, 'checked_in', coalesce(sum(checked_in),0)::integer,
    'capacity_utilization', case when coalesce(sum(max_participants),0) = 0 then null else least(1::numeric, coalesce(sum(registered) filter (where max_participants is not null),0)::numeric / sum(max_participants) filter (where max_participants is not null)) end,
    'attendance_rate', case when coalesce(sum(registered),0) = 0 then 0 else sum(checked_in)::numeric / sum(registered) end,
    'trends', coalesce((select jsonb_agg(jsonb_build_object('month', month, 'events', event_count, 'registrations', registrations, 'checked_in', checkins) order by month)
      from (select to_char(starts_on,'YYYY-MM') as month, count(*)::integer as event_count, sum(registered)::integer as registrations, sum(checked_in)::integer as checkins from per_event group by to_char(starts_on,'YYYY-MM')) monthly), '[]'::jsonb),
    'by_calendar', coalesce((select jsonb_object_agg(calendar_type, total) from (select calendar_type, count(*)::integer as total from per_event group by calendar_type) calendars), '{}'::jsonb),
    'by_category', coalesce((select jsonb_object_agg(category, total) from (select category, count(*)::integer as total from per_event group by category) categories), '{}'::jsonb)
  ) into v_result from per_event;
  return v_result;
end $$;

-- ===========================================================================
-- 6. Reminders
-- ===========================================================================
-- The daily job. For each approved upcoming event, on the days it was asked to remind (default: the day before), every active registration is reminded once.
create function private.m24_run_reminders(p_tenant_id uuid, p_actor_id uuid, p_on date) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_on date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date); e public.school_events%rowtype; r record; v_days integer; v_sent integer := 0; v_events integer := 0; v_id uuid;
begin
  for e in select * from public.school_events x where x.tenant_id = p_tenant_id and x.approval_status = 'approved' and x.status in ('planned', 'registration_open') and x.starts_on >= v_on and (x.starts_on - v_on) = any (x.reminder_days) loop
    continue when p_actor_id is not null and not private.m24_campus_read(p_tenant_id, p_actor_id, e.campus_id);
    v_days := e.starts_on - v_on; v_events := v_events + 1;
    for r in select p.id from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = e.id and p.status in ('registered', 'checked_in', 'pending_payment') loop
      insert into public.event_reminders (tenant_id, event_id, participation_id, days_before, sent_on) values (p_tenant_id, e.id, r.id, v_days, v_on) on conflict (tenant_id, participation_id, days_before) do nothing returning id into v_id;
      if v_id is not null then
        perform private.m24_notify_v1(p_tenant_id, 'activities.event.reminder', jsonb_build_object('event_id', e.id, 'participation_id', r.id, 'days_before', v_days), 'm24-reminder:' || r.id::text || ':' || v_days::text);
        v_sent := v_sent + 1; v_id := null;
      end if;
    end loop;
  end loop;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, case when p_actor_id is null then 'system' else private.m24_role(p_tenant_id, p_actor_id) end, 'activities.reminders.run', 'school_events', p_tenant_id::text, jsonb_build_object('on', v_on, 'events', v_events, 'sent', v_sent));
  return jsonb_build_object('on', v_on, 'events', v_events, 'reminders_sent', v_sent);
end $$;

-- A person with the right role runs it for the events they can see.
create function public.activities_event_reminders_v1(p_tenant_id uuid, p_actor_id uuid, p_on date default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  return private.m24_run_reminders(p_tenant_id, p_actor_id, p_on);
end $$;

-- The daily job runs it for a whole school, with no person behind it.
create function public.activities_event_reminders_daily_v1(p_tenant_id uuid, p_on date default null) returns jsonb
language sql volatile security definer set search_path = '' as $$ select private.m24_run_reminders(p_tenant_id, null, p_on) $$;

-- ===========================================================================
-- 7. Resources: rooms (M23), library items (M16), equipment and the rest
-- ===========================================================================
create function private.m24_event_slot(e public.school_events) returns tstzrange language sql immutable set search_path = '' as $$
  select tstzrange((e.starts_on + coalesce(e.starts_at, time '00:00'))::timestamp at time zone 'Asia/Kolkata', (e.ends_on + coalesce(e.ends_at, time '23:59:59'))::timestamp at time zone 'Asia/Kolkata', '[)')
$$;

create function private.m24_resource_json(x public.event_resources) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'event_id', x.event_id, 'kind', x.kind, 'label', x.label, 'quantity', x.quantity, 'facility_location_id', x.facility_location_id, 'library_book_id', x.library_book_id, 'status', x.status, 'note', x.note, 'version', x.version)
$$;

create function public.activities_event_resource_save_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.school_events%rowtype; x public.event_resources%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_loc uuid := nullif(p->>'facility_location_id', '')::uuid; v_ok boolean; v_campus uuid;
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if e.status in ('cancelled', 'completed') then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  if v_loc is not null then
    if to_regclass('public.fac_locations') is null then raise exception 'the facilities module is not installed, so rooms cannot be chosen from it' using errcode = '22023'; end if;
    execute 'select true, campus_id from public.fac_locations where tenant_id = $1 and id = $2 and status = ''active''' into v_ok, v_campus using p_tenant_id, v_loc;
    if v_ok is not true or (e.campus_id is not null and v_campus is distinct from e.campus_id) then raise exception 'room not found' using errcode = 'P0404'; end if;
  end if;
  begin
    if v_id is null then
      insert into public.event_resources (tenant_id, event_id, kind, label, quantity, facility_location_id, library_book_id, note, requested_by)
      values (p_tenant_id, p_event_id, p->>'kind', btrim(p->>'label'), coalesce((p->>'quantity')::integer, 1), v_loc, nullif(p->>'library_book_id', '')::uuid, left(p->>'note', 500), p_actor_id) returning * into x;
    else
      select * into x from public.event_resources y where y.tenant_id = p_tenant_id and y.event_id = p_event_id and y.id = v_id for update;
      if not found then raise exception 'resource not found' using errcode = 'P0404'; end if;
      if nullif(p->>'expected_version', '') is not null and (p->>'expected_version')::integer <> x.version then raise exception 'the resource was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
      if x.status = 'released' then raise exception 'a released resource cannot be changed' using errcode = 'P0409'; end if;
      update public.event_resources set label = coalesce(btrim(p->>'label'), label), quantity = coalesce((p->>'quantity')::integer, quantity), note = case when p ? 'note' then left(p->>'note', 500) else note end,
        status = case when status = 'confirmed' then 'needs_review' else status end, version = version + 1, updated_at = now() where id = x.id returning * into x;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid resource values' using errcode = '22023';
         when foreign_key_violation then raise exception 'library item not found' using errcode = 'P0404'; end;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.resource_saved', 'event_resources', x.id, jsonb_build_object('event_id', p_event_id, 'kind', x.kind));
  return private.m24_resource_json(x);
end $$;

create function public.activities_event_resource_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_resource_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare x public.event_resources%rowtype; e public.school_events%rowtype; v_new text; v_clash boolean; v_blocked boolean := false; v_cond text; v_status text; v_role text;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into x from public.event_resources y where y.tenant_id = p_tenant_id and y.id = p_resource_id for update;
  if not found then raise exception 'resource not found' using errcode = 'P0404'; end if;
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = x.event_id for update;
  if private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'resource not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  v_new := case p_decision when 'confirm' then 'confirmed' when 'reject' then 'rejected' when 'release' then 'released' else null end;
  if v_new is null then raise exception 'decision must be confirm, reject or release' using errcode = '22023'; end if;
  if x.status = v_new then return private.m24_resource_json(x) || jsonb_build_object('replay', true); end if;
  if x.status in ('released', 'rejected') then raise exception 'the resource is already %', x.status using errcode = 'P0409'; end if;
  if v_new = 'rejected' and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required' using errcode = '22023'; end if;
  if v_new = 'confirmed' then
    if e.status in ('cancelled', 'completed') or e.approval_status <> 'approved' then raise exception 'resources are confirmed only for an approved, upcoming event' using errcode = 'P0409'; end if;
    if x.facility_location_id is not null then
      perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':m24room:' || x.facility_location_id::text, 24));
      select exists (select 1 from public.event_resources o join public.school_events oe on oe.tenant_id = o.tenant_id and oe.id = o.event_id
         where o.tenant_id = p_tenant_id and o.facility_location_id = x.facility_location_id and o.status = 'confirmed' and o.id <> x.id and oe.status not in ('cancelled', 'completed')
           and private.m24_event_slot(oe) && private.m24_event_slot(e)) into v_clash;
      if v_clash then raise exception 'the room is already booked for another event at that time' using errcode = 'P0409'; end if;
      execute 'select condition, status from public.fac_locations where tenant_id = $1 and id = $2' into v_cond, v_status using p_tenant_id, x.facility_location_id;
      if v_cond = 'unsafe' or v_status = 'closed' then raise exception 'the room is closed or marked unsafe' using errcode = 'P0409'; end if;
      if to_regclass('public.fac_downtime') is not null then
        execute 'select exists (select 1 from public.fac_downtime d where d.tenant_id = $1 and d.location_id = $2 and d.started_at < $3 and coalesce(d.ended_at, ''infinity''::timestamptz) > $4)' into v_blocked
          using p_tenant_id, x.facility_location_id, upper(private.m24_event_slot(e)), lower(private.m24_event_slot(e));
        if v_blocked then raise exception 'the room is out of service for maintenance at that time' using errcode = 'P0409'; end if;
      end if;
    end if;
  end if;
  update public.event_resources set status = v_new, decided_by = p_actor_id, decided_at = now(), note = coalesce(left(p_note, 500), note), version = version + 1, updated_at = now() where id = x.id returning * into x;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.resource_' || v_new, 'event_resources', x.id, jsonb_build_object('event_id', x.event_id));
  return private.m24_resource_json(x) || jsonb_build_object('replay', false);
end $$;

create function public.activities_event_resource_list_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_acc text;
begin
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id;
  v_acc := case when found then private.m24_event_access(p_tenant_id, p_actor_id, e) end;
  if v_acc is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_acc not in ('manage', 'staff') then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(private.m24_resource_json(x) order by x.created_at) from public.event_resources x where x.tenant_id = p_tenant_id and x.event_id = p_event_id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 8. Budget: planned lines, a principal's approval, actuals afterwards
-- ===========================================================================
create function public.activities_event_budget_save_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.school_events%rowtype; l public.event_budget_lines%rowtype; v_id uuid := nullif(p->>'id', '')::uuid;
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if e.status = 'cancelled' then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  begin
    if p ? 'actual_paise' and not (p ? 'planned_paise') and v_id is not null then
      -- actuals are recorded only once the plan is approved
      if e.budget_status <> 'approved' then raise exception 'actual spend is recorded only after the budget is approved' using errcode = 'P0409'; end if;
      update public.event_budget_lines set actual_paise = (p->>'actual_paise')::bigint, updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and id = v_id returning * into l;
    else
      if e.budget_status in ('submitted', 'approved') then raise exception 'the budget is %; it cannot be changed', e.budget_status using errcode = 'P0409'; end if;
      if v_id is null then
        insert into public.event_budget_lines (tenant_id, event_id, category, description, planned_paise, created_by) values (p_tenant_id, p_event_id, p->>'category', left(p->>'description', 300), (p->>'planned_paise')::bigint, p_actor_id) returning * into l;
      else
        update public.event_budget_lines set category = coalesce(p->>'category', category), description = case when p ? 'description' then left(p->>'description', 300) else description end,
          planned_paise = coalesce((p->>'planned_paise')::bigint, planned_paise), updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and event_id = p_event_id and id = v_id returning * into l;
      end if;
      update public.school_events set budget_status = 'draft' where tenant_id = p_tenant_id and id = p_event_id and budget_status in ('none', 'rejected');
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid budget values' using errcode = '22023'; end;
  if l.id is null then raise exception 'budget line not found' using errcode = 'P0404'; end if;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.budget_line_saved', 'event_budget_lines', l.id, jsonb_build_object('event_id', p_event_id, 'planned_paise', l.planned_paise, 'actual_paise', l.actual_paise));
  return jsonb_build_object('id', l.id, 'category', l.category, 'planned_paise', l.planned_paise, 'actual_paise', l.actual_paise);
end $$;

create function public.activities_event_budget_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_action text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_total bigint;
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id for update;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if p_action not in ('submit', 'approve', 'reject') then raise exception 'action must be submit, approve or reject' using errcode = '22023'; end if;
  if p_action = 'submit' then
    if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
    if e.budget_status = 'submitted' then return jsonb_build_object('budget_status', 'submitted', 'replay', true); end if;
    if e.budget_status not in ('draft', 'rejected') then raise exception 'the budget is %', e.budget_status using errcode = 'P0409'; end if;
    select coalesce(sum(planned_paise), 0) into v_total from public.event_budget_lines where tenant_id = p_tenant_id and event_id = p_event_id;
    if v_total = 0 then raise exception 'add at least one budget line first' using errcode = '22023'; end if;
    update public.school_events set budget_status = 'submitted', budget_submitted_by = p_actor_id where tenant_id = p_tenant_id and id = p_event_id;
    perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.budget_submitted', 'school_events', p_event_id, jsonb_build_object('planned_paise', v_total));
    return jsonb_build_object('budget_status', 'submitted', 'planned_paise', v_total, 'replay', false);
  end if;
  if private.m24_role(p_tenant_id, p_actor_id) not in ('super_admin', 'principal') or not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if e.budget_status = (select case p_action when 'approve' then 'approved' else 'rejected' end) then return jsonb_build_object('budget_status', e.budget_status, 'replay', true); end if;
  if e.budget_status <> 'submitted' then raise exception 'the budget is %, not waiting for approval', e.budget_status using errcode = 'P0409'; end if;
  if e.budget_submitted_by = p_actor_id then raise exception 'the person who submitted the budget cannot approve it' using errcode = 'P0409'; end if;
  if p_action = 'reject' and (p_note is null or char_length(btrim(p_note)) < 5) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.school_events set budget_status = case p_action when 'approve' then 'approved' else 'rejected' end where tenant_id = p_tenant_id and id = p_event_id returning * into e;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.budget_' || p_action, 'school_events', p_event_id, jsonb_build_object('note', left(p_note, 300)));
  return jsonb_build_object('budget_status', e.budget_status, 'replay', false);
end $$;

create function public.activities_event_budget_get_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_acc text;
begin
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id;
  v_acc := case when found then private.m24_event_access(p_tenant_id, p_actor_id, e) end;
  if v_acc is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_acc <> 'manage' and private.m24_role(p_tenant_id, p_actor_id) not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  return jsonb_build_object('budget_status', e.budget_status, 'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'category', l.category, 'description', l.description, 'planned_paise', l.planned_paise, 'actual_paise', l.actual_paise,
        'variance_paise', case when l.actual_paise is null then null else l.actual_paise - l.planned_paise end) order by l.created_at) from public.event_budget_lines l where l.tenant_id = p_tenant_id and l.event_id = p_event_id), '[]'::jsonb),
    'planned_paise', (select coalesce(sum(planned_paise), 0) from public.event_budget_lines l where l.tenant_id = p_tenant_id and l.event_id = p_event_id),
    'actual_paise', (select coalesce(sum(actual_paise), 0) from public.event_budget_lines l where l.tenant_id = p_tenant_id and l.event_id = p_event_id),
    'fee_income_paise', (select coalesce(count(*), 0) * e.fee_amount_paise from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.status in ('registered', 'checked_in') and p.participant_type = 'student'));
end $$;

-- ===========================================================================
-- 9. Support from other modules, and guests through reception
-- ===========================================================================
create function public.activities_event_support_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.school_events%rowtype; x public.event_support_requests%rowtype; v_key text := p->>'idempotency_key'; v_kind text := p->>'kind'; v_status text := 'not_delivered'; v_ref text; v_detail text; v_loc uuid := nullif(p->>'location_id', '')::uuid;
        v_res jsonb; v_n integer;
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  if v_kind not in ('facilities', 'medical') then raise exception 'kind must be facilities or medical' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':m24sup:' || v_key, 24));
  select * into x from public.event_support_requests y where y.tenant_id = p_tenant_id and y.idempotency_key = v_key;
  if found then
    if x.requested_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.status, 'delivered_ref', x.delivered_ref, 'detail', x.detail, 'replay', true);
  end if;
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if e.status in ('cancelled', 'completed') then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  if v_kind = 'facilities' then
    v_loc := coalesce(v_loc, (select r.facility_location_id from public.event_resources r where r.tenant_id = p_tenant_id and r.event_id = p_event_id and r.facility_location_id is not null and r.status <> 'released' order by r.created_at limit 1));
    if to_regprocedure('public.facility_request_submit_v1(uuid,uuid,jsonb)') is null then v_detail := 'the facilities module is not installed';
    elsif v_loc is null then v_detail := 'choose a room first';
    else
      begin
        execute 'select public.facility_request_submit_v1($1, $2, $3)' into v_res using p_tenant_id, p_actor_id,
          jsonb_build_object('idempotency_key', 'm24:' || v_key, 'location_id', v_loc, 'category', coalesce(p->>'category', 'other'), 'title', left('Event set-up: ' || e.title, 160), 'description', left(coalesce(p->>'note', ''), 1000));
        v_status := 'delivered'; v_ref := v_res->>'request_no';
      exception when others then v_detail := left('the facilities module refused the request: ' || sqlerrm, 300); end;
    end if;
  else
    if to_regprocedure('private.med_notify_staff(uuid,uuid,text[],text,text,text)') is null then v_detail := 'the medical module is not installed';
    else
      begin
        execute 'select private.med_notify_staff($1, $2, array[''medical''], $3, $4, $5)' into v_n using p_tenant_id, e.campus_id, 'Medical cover requested for an event', left(e.title || ' on ' || e.starts_on || coalesce(': ' || (p->>'note'), ''), 400), '/portal/medical';
        if coalesce(v_n, 0) > 0 then v_status := 'delivered'; v_ref := v_n || ' notified'; else v_detail := 'no medical staff are designated for this campus'; end if;
      exception when others then v_detail := left('the medical module refused the request: ' || sqlerrm, 300); end;
    end if;
  end if;
  insert into public.event_support_requests (tenant_id, event_id, kind, note, status, delivered_ref, detail, requested_by, idempotency_key) values (p_tenant_id, p_event_id, v_kind, left(p->>'note', 500), v_status, v_ref, v_detail, p_actor_id, v_key) returning * into x;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.support_requested', 'event_support_requests', x.id, jsonb_build_object('kind', v_kind, 'status', v_status));
  return jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.status, 'delivered_ref', x.delivered_ref, 'detail', x.detail, 'replay', false);
end $$;

create function public.activities_event_guest_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.school_events%rowtype; g public.event_guests%rowtype; v_key text := p->>'idempotency_key'; v_res jsonb; v_status text := 'not_delivered'; v_detail text; v_visit uuid; v_host uuid;
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':m24guest:' || v_key, 24));
  select * into g from public.event_guests y where y.tenant_id = p_tenant_id and y.idempotency_key = v_key;
  if found then
    if g.invited_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return jsonb_build_object('id', g.id, 'status', g.status, 'reception_status', g.reception_status, 'reception_visit_id', g.reception_visit_id, 'reception_detail', g.reception_detail, 'replay', true);
  end if;
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id;
  if not found or private.m24_event_access(p_tenant_id, p_actor_id, e) is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if not private.m24_can_manage(p_tenant_id, p_actor_id, e) then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  if e.status in ('cancelled', 'completed') then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  v_host := coalesce(e.coordinator_staff_id, e.organizer_staff_id);
  if to_regprocedure('public.reception_visit_create_v1(uuid,uuid,jsonb)') is null then v_detail := 'the reception module is not installed; the guest is on the list only';
  else
    begin
      execute 'select public.reception_visit_create_v1($1, $2, $3)' into v_res using p_tenant_id, p_actor_id, jsonb_strip_nulls(jsonb_build_object(
        'visit_kind', 'appointment', 'visitor_type', 'guest', 'visitor_name', p->>'full_name', 'phone', p->>'phone', 'purpose', left('Event: ' || e.title, 200), 'host_staff_id', v_host, 'campus_id', e.campus_id,
        'expected_start', ((e.starts_on + coalesce(e.starts_at, time '09:00'))::timestamp at time zone 'Asia/Kolkata'), 'expected_end', ((e.ends_on + coalesce(e.ends_at, time '17:00'))::timestamp at time zone 'Asia/Kolkata')));
      if coalesce((v_res->>'blocked')::boolean, false) then v_detail := 'reception declined this visitor; the guest is on the list only';
      else
        v_visit := nullif(coalesce(v_res->'visit'->>'id', v_res->>'id', v_res->>'visit_id'), '')::uuid;
        if v_visit is null then v_detail := 'reception did not return a visit; the guest is on the list only'; else v_status := 'created'; end if;
      end if;
    exception when others then v_detail := left('reception did not accept the visit (' || sqlerrm || '); the guest is on the list only', 300); end;
  end if;
  begin
    insert into public.event_guests (tenant_id, event_id, full_name, phone, organisation, purpose, reception_status, reception_visit_id, reception_detail, invited_by, idempotency_key)
    values (p_tenant_id, p_event_id, btrim(p->>'full_name'), btrim(p->>'phone'), left(p->>'organisation', 160), left(p->>'purpose', 200), v_status, v_visit, v_detail, p_actor_id, v_key) returning * into g;
  exception when check_violation or not_null_violation then raise exception 'invalid guest values' using errcode = '22023'; end;
  perform private.m24_audit(p_tenant_id, p_actor_id, 'activities.event.guest_invited', 'event_guests', g.id, jsonb_build_object('event_id', p_event_id, 'reception', v_status));
  return jsonb_build_object('id', g.id, 'status', g.status, 'reception_status', g.reception_status, 'reception_visit_id', g.reception_visit_id, 'reception_detail', g.reception_detail, 'replay', false);
end $$;

create function public.activities_event_extras_list_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e public.school_events%rowtype; v_acc text;
begin
  select * into e from public.school_events y where y.tenant_id = p_tenant_id and y.id = p_event_id;
  v_acc := case when found then private.m24_event_access(p_tenant_id, p_actor_id, e) end;
  if v_acc is null then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_acc <> 'manage' then raise exception 'role is not allowed for this event action' using errcode = '42501'; end if;
  return jsonb_build_object('support', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'status', s.status, 'delivered_ref', s.delivered_ref, 'detail', s.detail, 'note', s.note, 'created_at', s.created_at) order by s.created_at) from public.event_support_requests s where s.tenant_id = p_tenant_id and s.event_id = p_event_id), '[]'::jsonb),
    'guests', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'full_name', g.full_name, 'organisation', g.organisation, 'status', g.status, 'reception_status', g.reception_status, 'reception_detail', g.reception_detail) order by g.created_at) from public.event_guests g where g.tenant_id = p_tenant_id and g.event_id = p_event_id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 10. Audit history across events
-- ===========================================================================
create function public.activities_event_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 100), 500); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  perform private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select h.id, h.event_id, e.title, e.campus_id, h.participant_id, h.action, h.actor_id, h.actor_role, h.created_at
      from public.event_activity_history h join public.school_events e on e.tenant_id = h.tenant_id and e.id = h.event_id
     where h.tenant_id = p_tenant_id and private.m24_campus_read(p_tenant_id, p_actor_id, e.campus_id) and (p->>'event_id' is null or h.event_id = (p->>'event_id')::uuid)
       and (p->>'actor_id' is null or h.actor_id = (p->>'actor_id')::uuid) and (p->>'action' is null or h.action = p->>'action')
       and (p->>'from' is null or h.created_at >= (p->>'from')::timestamptz) and (p->>'to' is null or h.created_at < (p->>'to')::timestamptz)
     order by h.created_at desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 11. Privileges
-- helpers (private)
revoke all on function private.m24_run_reminders(uuid,uuid,date) from public, anon, authenticated;
grant execute on function private.m24_run_reminders(uuid,uuid,date) to service_role;
revoke all on function private.m24_renumber_waitlist(uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_renumber_waitlist(uuid,uuid) to service_role;
revoke all on function private.m24_campus_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_campus_ok(uuid,uuid,uuid) to service_role;
revoke all on function private.m24_campus_read(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_campus_read(uuid,uuid,uuid) to service_role;
revoke all on function private.m24_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_role(uuid,uuid) to service_role;
revoke all on function private.m24_staff_user(uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_staff_user(uuid,uuid) to service_role;
revoke all on function private.m24_student_campus(uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_student_campus(uuid,uuid) to service_role;
revoke all on function private.m24_can_manage(uuid,uuid,public.school_events) from public, anon, authenticated;
grant execute on function private.m24_can_manage(uuid,uuid,public.school_events) to service_role;
revoke all on function private.m24_student_eligible(uuid,public.school_events,uuid) from public, anon, authenticated;
grant execute on function private.m24_student_eligible(uuid,public.school_events,uuid) to service_role;
revoke all on function private.m24_my_students(uuid,uuid) from public, anon, authenticated;
grant execute on function private.m24_my_students(uuid,uuid) to service_role;
revoke all on function private.m24_event_access(uuid,uuid,public.school_events) from public, anon, authenticated;
grant execute on function private.m24_event_access(uuid,uuid,public.school_events) to service_role;
revoke all on function private.m24_notify_registrants(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function private.m24_notify_registrants(uuid,uuid,text,text) to service_role;
revoke all on function private.m24_audit(uuid,uuid,text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.m24_audit(uuid,uuid,text,text,uuid,jsonb) to service_role;
revoke all on function private.m24_registration_guard() from public, anon, authenticated;
grant execute on function private.m24_registration_guard() to service_role;
revoke all on function private.m24_event_slot(public.school_events) from public, anon, authenticated;
grant execute on function private.m24_event_slot(public.school_events) to service_role;
revoke all on function private.m24_resource_json(public.event_resources) from public, anon, authenticated;
grant execute on function private.m24_resource_json(public.event_resources) to service_role;
-- public functions
-- ===========================================================================
revoke all on function public.activities_event_access_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.activities_event_access_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.activities_event_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.activities_event_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.activities_event_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.activities_event_decide_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.activities_event_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.activities_event_status_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.activities_event_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.activities_event_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.activities_event_notification_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.activities_event_notification_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.activities_event_analytics_v1(uuid,uuid,date,date) from public, anon, authenticated;
grant execute on function public.activities_event_analytics_v1(uuid,uuid,date,date) to service_role;
revoke all on function public.activities_event_reminders_v1(uuid,uuid,date) from public, anon, authenticated;
grant execute on function public.activities_event_reminders_v1(uuid,uuid,date) to service_role;
revoke all on function public.activities_event_resource_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_resource_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_resource_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.activities_event_resource_decide_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.activities_event_resource_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.activities_event_resource_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.activities_event_budget_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_budget_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_budget_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.activities_event_budget_decide_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.activities_event_budget_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.activities_event_budget_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.activities_event_support_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_support_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_guest_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_guest_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_extras_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.activities_event_extras_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.activities_event_audit_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.activities_event_audit_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.activities_event_reminders_daily_v1(uuid,date) from public, anon, authenticated;
grant execute on function public.activities_event_reminders_daily_v1(uuid,date) to service_role;
