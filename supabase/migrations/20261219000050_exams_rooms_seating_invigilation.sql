-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000050
-- Slice 3: examination venues and capacity, room assignment with conflict detection, deterministic seating plans
-- (versioned, reproducible, with audited manual overrides) and invigilation duties with eligibility, workload and conflict rules.
--
-- Depends on 20261219000049 (exam_sessions, exam_session_candidates). Additive; the slice-2 conflict functions are replaced by
-- supersets that also report room and invigilator conflicts.
--
-- Pending external contracts (documented, not faked):
--  * Facilities & Maintenance (Module 23) would own rooms; until it exists, exam_venues is Module 9's exam-hall registry.
--  * Special Education (Module 34) owns accommodations; exam_seating_needs is the Module 9 ingestion table, written only by
--    approved accommodations (approved_by required) and never inferred.
--  * HR (Module 14) owns leave. The single read seam is private.exam_staff_on_leave(); Timetable (Module 7) availability is not
--    consulted (its slots are period-based, not clock-based) and remains a pending contract.

-- ===========================================================================
-- A. Additive columns
-- ===========================================================================
alter table public.exam_terms add column max_duties_per_staff integer check (max_duties_per_staff is null or max_duties_per_staff > 0);

-- ===========================================================================
-- B. Venues and room assignment
-- ===========================================================================
create table public.exam_venues (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  code              text not null,
  name              text not null,
  capacity          integer not null check (capacity > 0 and capacity <= 2000),
  seat_columns      integer check (seat_columns is null or seat_columns between 1 and 100),
  accessible_seats  integer not null default 0,
  is_active         boolean not null default true,
  notes             text,
  created_at        timestamptz not null default now(),
  constraint exam_venues_code_format check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  constraint exam_venues_name_not_blank check (length(btrim(name)) > 0),
  constraint exam_venues_accessible_within check (accessible_seats between 0 and capacity),
  constraint exam_venues_unique_code unique (tenant_id, code),
  constraint exam_venues_tenant_id_id unique (tenant_id, id)
);

create table public.exam_session_rooms (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  session_id             uuid not null,
  venue_id               uuid not null,
  required_invigilators  integer not null default 1 check (required_invigilators between 0 and 10),
  status                 text not null default 'active' check (status in ('active','removed')),
  assigned_by            uuid not null,
  assigned_at            timestamptz not null default now(),
  removed_reason         text,
  constraint exam_session_rooms_removal check ((status = 'removed') = (length(btrim(coalesce(removed_reason, ''))) >= 5)),
  constraint exam_session_rooms_unique unique (tenant_id, session_id, venue_id),
  constraint exam_session_rooms_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, venue_id)   references public.exam_venues (tenant_id, id) on delete restrict
);
create index exam_session_rooms_venue_idx on public.exam_session_rooms (tenant_id, venue_id) where status = 'active';

-- ===========================================================================
-- C. Seating: needs, plans (versioned), allocations, overrides
-- ===========================================================================
create table public.exam_seating_needs (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  student_id   uuid not null,
  need_kind    text not null check (need_kind in ('accessible_seat','front_row')),
  source_module text not null default 'special_education',
  source_ref   text not null,
  approved_by  uuid not null,
  approved_at  timestamptz not null default now(),
  valid_from   date,
  valid_to     date,
  constraint exam_seating_needs_dates check (valid_to is null or valid_from is null or valid_to >= valid_from),
  constraint exam_seating_needs_unique unique (tenant_id, student_id, need_kind, source_ref),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index exam_seating_needs_student_idx on public.exam_seating_needs (tenant_id, student_id);

create table public.exam_seating_plans (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  session_id          uuid not null,
  version             integer not null check (version >= 1),
  strategy            text not null check (strategy in ('sequential','alternate_section')),
  status              text not null default 'draft' check (status in ('draft','published','superseded')),
  input_snapshot_json jsonb not null,
  input_sha256        text not null,
  candidate_count     integer not null,
  generated_by        uuid not null,
  generated_at        timestamptz not null default now(),
  published_at        timestamptz,
  constraint exam_seating_plans_unique unique (tenant_id, session_id, version),
  constraint exam_seating_plans_tenant_id_id unique (tenant_id, id),
  constraint exam_seating_plans_snapshot_object check (jsonb_typeof(input_snapshot_json) = 'object'),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade
);
create index exam_seating_plans_session_idx on public.exam_seating_plans (tenant_id, session_id, status);

create table public.exam_seat_allocations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  plan_id       uuid not null,
  session_id    uuid not null,
  venue_id      uuid not null,
  student_id    uuid not null,
  seat_no       integer not null check (seat_no >= 1),
  seat_row      integer not null,
  seat_col      integer not null,
  source        text not null default 'generated' check (source in ('generated','manual')),
  reason        text not null,
  override_reason text,
  constraint exam_seat_allocations_one_seat unique (tenant_id, plan_id, venue_id, seat_no),
  constraint exam_seat_allocations_one_candidate unique (tenant_id, plan_id, student_id),
  foreign key (tenant_id, plan_id)    references public.exam_seating_plans (tenant_id, id) on delete cascade,
  foreign key (tenant_id, venue_id)   references public.exam_venues (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index exam_seat_allocations_student_idx on public.exam_seat_allocations (tenant_id, student_id);

create table public.exam_seat_overrides (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  plan_id     uuid not null,
  student_id  uuid not null,
  from_venue_id uuid not null,
  from_seat_no  integer not null,
  to_venue_id   uuid not null,
  to_seat_no    integer not null,
  reason      text not null,
  overridden_by uuid not null,
  overridden_at timestamptz not null default now(),
  constraint exam_seat_overrides_reason check (length(btrim(reason)) >= 5),
  foreign key (tenant_id, plan_id) references public.exam_seating_plans (tenant_id, id) on delete cascade
);
create index exam_seat_overrides_plan_idx on public.exam_seat_overrides (tenant_id, plan_id, overridden_at);

-- ===========================================================================
-- D. Invigilation duties (never deleted: replaced / declined / cancelled keep their rows)
-- ===========================================================================
create table public.exam_invigilation_duties (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  session_id       uuid not null,
  venue_id         uuid not null,
  staff_id         uuid not null,
  duty_role        text not null default 'invigilator' check (duty_role in ('chief','invigilator','relief')),
  status           text not null default 'assigned' check (status in ('assigned','confirmed','declined','replaced','cancelled')),
  buffer_before_min integer not null default 30 check (buffer_before_min between 0 and 180),
  buffer_after_min  integer not null default 15 check (buffer_after_min between 0 and 180),
  assigned_by      uuid not null,
  assigned_at      timestamptz not null default now(),
  responded_at     timestamptz,
  status_reason    text,
  replaces_duty_id uuid,
  constraint exam_invigilation_duties_reason check (status in ('assigned','confirmed') or length(btrim(coalesce(status_reason, ''))) >= 5),
  constraint exam_invigilation_duties_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, venue_id)   references public.exam_venues (tenant_id, id) on delete restrict,
  foreign key (tenant_id, staff_id)   references public.staff_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, replaces_duty_id) references public.exam_invigilation_duties (tenant_id, id)
);
create unique index exam_invigilation_one_live_duty on public.exam_invigilation_duties (tenant_id, session_id, staff_id) where status in ('assigned','confirmed');
create index exam_invigilation_staff_idx on public.exam_invigilation_duties (tenant_id, staff_id) where status in ('assigned','confirmed');

-- ===========================================================================
-- E. RLS
-- ===========================================================================
alter table public.exam_venues enable row level security;
alter table public.exam_venues force  row level security;
revoke all on public.exam_venues from public, anon, authenticated, service_role;
grant select on public.exam_venues to authenticated;
alter table public.exam_session_rooms enable row level security;
alter table public.exam_session_rooms force  row level security;
revoke all on public.exam_session_rooms from public, anon, authenticated, service_role;
grant select on public.exam_session_rooms to authenticated;
alter table public.exam_seating_needs enable row level security;
alter table public.exam_seating_needs force  row level security;
revoke all on public.exam_seating_needs from public, anon, authenticated, service_role;
grant select on public.exam_seating_needs to authenticated;
alter table public.exam_seating_plans enable row level security;
alter table public.exam_seating_plans force  row level security;
revoke all on public.exam_seating_plans from public, anon, authenticated, service_role;
grant select on public.exam_seating_plans to authenticated;
alter table public.exam_seat_allocations enable row level security;
alter table public.exam_seat_allocations force  row level security;
revoke all on public.exam_seat_allocations from public, anon, authenticated, service_role;
grant select on public.exam_seat_allocations to authenticated;
alter table public.exam_seat_overrides enable row level security;
alter table public.exam_seat_overrides force  row level security;
revoke all on public.exam_seat_overrides from public, anon, authenticated, service_role;
grant select on public.exam_seat_overrides to authenticated;
alter table public.exam_invigilation_duties enable row level security;
alter table public.exam_invigilation_duties force  row level security;
revoke all on public.exam_invigilation_duties from public, anon, authenticated, service_role;
grant select on public.exam_invigilation_duties to authenticated;
grant select, insert, update, delete on public.exam_venues, public.exam_session_rooms, public.exam_seating_needs, public.exam_seating_plans,
  public.exam_seat_allocations, public.exam_invigilation_duties to service_role;
grant select, insert on public.exam_seat_overrides to service_role;   -- append-only

create function private.is_my_staff_profile(p_tenant_id uuid, p_staff_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = p_staff_id and s.user_id = (select auth.uid())) $$;
revoke all on function private.is_my_staff_profile(uuid, uuid) from public, anon;
grant execute on function private.is_my_staff_profile(uuid, uuid) to authenticated, service_role;

create function private.my_published_seat_exists(p_tenant_id uuid, p_plan_id uuid, p_student_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.exam_seating_plans p where p.tenant_id = p_tenant_id and p.id = p_plan_id and p.status = 'published')
     and (private.is_guardian_of(p_tenant_id, p_student_id)
          or exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = (select auth.uid())))
$$;
revoke all on function private.my_published_seat_exists(uuid, uuid, uuid) from public, anon;
grant execute on function private.my_published_seat_exists(uuid, uuid, uuid) to authenticated, service_role;

create policy exam_venues_select_staff on public.exam_venues for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
create policy exam_session_rooms_select_staff on public.exam_session_rooms for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
create policy exam_seating_needs_select_admin on public.exam_seating_needs for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_seating_plans_select_admin on public.exam_seating_plans for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_seat_allocations_select_admin on public.exam_seat_allocations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_seat_allocations_select_own on public.exam_seat_allocations for select to authenticated
  using (private.my_published_seat_exists(tenant_id, plan_id, student_id));
create policy exam_seat_overrides_select_admin on public.exam_seat_overrides for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_invigilation_select_admin on public.exam_invigilation_duties for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_invigilation_select_own on public.exam_invigilation_duties for select to authenticated
  using (private.is_my_staff_profile(tenant_id, staff_id));

create function private.exam_seat_overrides_immutable() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'seat override history is append-only' using errcode = 'P0414';
end $$;
revoke all on function private.exam_seat_overrides_immutable() from public, anon, authenticated;
create trigger exam_seat_overrides_no_change before update or delete on public.exam_seat_overrides
  for each row execute function private.exam_seat_overrides_immutable();

-- ===========================================================================
-- F. Conflict detection (rooms, invigilators) and the superset check function
-- ===========================================================================
create function private.exam_room_conflicts(p_tenant_id uuid, p_session_id uuid, p_starts timestamptz, p_ends timestamptz)
returns table (venue_id uuid, other_session_id uuid)
language sql stable security definer set search_path = ''
as $$
  select r.venue_id, o.id
    from public.exam_session_rooms r
    join public.exam_session_rooms orr on orr.tenant_id = r.tenant_id and orr.venue_id = r.venue_id and orr.status = 'active' and orr.session_id <> r.session_id
    join public.exam_sessions o on o.tenant_id = orr.tenant_id and o.id = orr.session_id and o.status <> 'cancelled'
   where r.tenant_id = p_tenant_id and r.session_id = p_session_id and r.status = 'active'
     and tstzrange(o.starts_at, o.ends_at) && tstzrange(p_starts, p_ends)
$$;
revoke all on function private.exam_room_conflicts(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create function private.exam_invigilator_conflicts(p_tenant_id uuid, p_session_id uuid, p_starts timestamptz, p_ends timestamptz)
returns table (staff_id uuid, other_session_id uuid)
language sql stable security definer set search_path = ''
as $$
  select d.staff_id, o.id
    from public.exam_invigilation_duties d
    join public.exam_invigilation_duties od on od.tenant_id = d.tenant_id and od.staff_id = d.staff_id and od.status in ('assigned','confirmed') and od.session_id <> d.session_id
    join public.exam_sessions o on o.tenant_id = od.tenant_id and o.id = od.session_id and o.status <> 'cancelled'
   where d.tenant_id = p_tenant_id and d.session_id = p_session_id and d.status in ('assigned','confirmed')
     and tstzrange(o.starts_at - make_interval(mins => od.buffer_before_min), o.ends_at + make_interval(mins => od.buffer_after_min))
      && tstzrange(p_starts - make_interval(mins => d.buffer_before_min), p_ends + make_interval(mins => d.buffer_after_min))
$$;
revoke all on function private.exam_invigilator_conflicts(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.check_exam_session_conflicts(p_tenant_id uuid, p_session_id uuid, p_starts_at timestamptz default null, p_ends_at timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; v_s timestamptz; v_e timestamptz; v_required integer; v_available integer;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  v_s := coalesce(p_starts_at, ses.starts_at); v_e := coalesce(p_ends_at, ses.ends_at);
  select count(*) into v_required from public.exam_session_candidates where tenant_id = p_tenant_id and session_id = p_session_id and status = 'active';
  select coalesce(sum(v.capacity), 0) into v_available from public.exam_session_rooms r join public.exam_venues v on v.tenant_id = r.tenant_id and v.id = r.venue_id
   where r.tenant_id = p_tenant_id and r.session_id = p_session_id and r.status = 'active';
  return jsonb_build_object(
    'candidate_conflicts', coalesce((select jsonb_agg(jsonb_build_object('student_id', student_id, 'conflicting_session_id', other_session_id, 'starts_at', other_starts_at, 'ends_at', other_ends_at))
                                       from private.exam_candidate_conflicts(p_tenant_id, p_session_id, v_s, v_e)), '[]'::jsonb),
    'room_conflicts', coalesce((select jsonb_agg(jsonb_build_object('venue_id', venue_id, 'conflicting_session_id', other_session_id)) from private.exam_room_conflicts(p_tenant_id, p_session_id, v_s, v_e)), '[]'::jsonb),
    'invigilator_conflicts', coalesce((select jsonb_agg(jsonb_build_object('staff_id', staff_id, 'conflicting_session_id', other_session_id)) from private.exam_invigilator_conflicts(p_tenant_id, p_session_id, v_s, v_e)), '[]'::jsonb),
    'capacity', jsonb_build_object('candidates', v_required, 'seats', v_available, 'exceeded', v_available > 0 and v_required > v_available));
end $$;

-- A session move must not create a room or invigilator clash by any path (extends the slice-2 candidate guard).
create or replace function private.record_exam_session_version() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (new.starts_at, new.ends_at, new.status, new.batch_label) is not distinct from (old.starts_at, old.ends_at, old.status, old.batch_label) then return new; end if;
    if (new.starts_at, new.ends_at) is distinct from (old.starts_at, old.ends_at) and new.status <> 'cancelled' then
      if exists (select 1 from private.exam_candidate_conflicts(new.tenant_id, new.id, new.starts_at, new.ends_at)) then
        raise exception 'the new window overlaps another examination for an allocated candidate' using errcode = 'P0409';
      end if;
      if exists (select 1 from private.exam_room_conflicts(new.tenant_id, new.id, new.starts_at, new.ends_at)) then
        raise exception 'the new window overlaps another examination in an assigned room' using errcode = 'P0409';
      end if;
      if exists (select 1 from private.exam_invigilator_conflicts(new.tenant_id, new.id, new.starts_at, new.ends_at)) then
        raise exception 'the new window overlaps another duty of an assigned invigilator' using errcode = 'P0409';
      end if;
    end if;
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- Reschedule now refuses any of the three conflict kinds (candidate, room, invigilator).
create or replace function public.reschedule_exam_session(
  p_tenant_id uuid, p_session_id uuid, p_actor_user_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_reason text, p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; s public.exam_schedules%rowtype; t public.exam_terms%rowtype; v_conf jsonb; v_day date;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'rescheduling needs a reason' using errcode = '22023'; end if;
  if p_ends_at <= p_starts_at or p_ends_at - p_starts_at > interval '12 hours' then raise exception 'invalid session window' using errcode = '22023'; end if;
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.version <> p_expected_version then raise exception 'the session changed (now version %)', ses.version using errcode = 'P0409'; end if;
  if ses.status = 'cancelled' then raise exception 'a cancelled session cannot be rescheduled' using errcode = 'P0409'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = ses.exam_schedule_id;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  if private.exam_schedule_has_marks(p_tenant_id, s.id) then raise exception 'marks already exist for this examination; it cannot be rescheduled' using errcode = 'P0414'; end if;
  if s.duration_minutes is not null and p_ends_at - p_starts_at < make_interval(mins => s.duration_minutes) then
    raise exception 'the session window is shorter than the examination duration' using errcode = '22023';
  end if;
  v_day := (p_starts_at at time zone 'Asia/Kolkata')::date;
  if (t.starts_on is not null and v_day < t.starts_on) or (t.ends_on is not null and v_day > t.ends_on) then
    raise exception 'the session falls outside the examination term dates' using errcode = '22023';
  end if;
  v_conf := public.check_exam_session_conflicts(p_tenant_id, ses.id, p_starts_at, p_ends_at);
  if jsonb_array_length(v_conf->'candidate_conflicts') + jsonb_array_length(v_conf->'room_conflicts') + jsonb_array_length(v_conf->'invigilator_conflicts') > 0 then
    return jsonb_build_object('status', 'rejected', 'version', ses.version, 'conflicts', v_conf);
  end if;
  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.session_change', 'rescheduled', true);
  perform set_config('exam.session_reason', btrim(p_reason), true);
  update public.exam_sessions set starts_at = p_starts_at, ends_at = p_ends_at where id = ses.id returning version into ses.version;
  perform private.audit(p_tenant_id, 'exams.session.rescheduled', 'exam_session', ses.id::text, jsonb_build_object('reason', btrim(p_reason), 'version', ses.version), p_actor_user_id, 'staff');
  if ses.status = 'published' then
    perform public.emit_domain_event(p_tenant_id, 'examination.schedule.changed',
      jsonb_build_object('schema_version', 1, 'session_id', ses.id, 'exam_schedule_id', ses.exam_schedule_id, 'change', 'rescheduled', 'version', ses.version,
                         'previous_starts_at', ses.starts_at, 'starts_at', p_starts_at, 'ends_at', p_ends_at),
      'examination.schedule.changed:' || ses.id::text || ':' || ses.version::text);
  end if;
  return jsonb_build_object('status', 'applied', 'version', ses.version, 'conflicts', '{"candidate_conflicts":[],"room_conflicts":[],"invigilator_conflicts":[]}'::jsonb);
end $$;

-- Backstops
create function private.guard_exam_room_overlap() returns trigger language plpgsql security definer set search_path = ''
as $$
declare s public.exam_sessions%rowtype;
begin
  if new.status <> 'active' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || ':room:' || new.venue_id::text, 0));
  select * into s from public.exam_sessions where tenant_id = new.tenant_id and id = new.session_id;
  if s.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  if not (select is_active from public.exam_venues where tenant_id = new.tenant_id and id = new.venue_id) then
    raise exception 'the venue is not active' using errcode = 'P0409';
  end if;
  if exists (select 1 from public.exam_session_rooms orr join public.exam_sessions o on o.tenant_id = orr.tenant_id and o.id = orr.session_id
              where orr.tenant_id = new.tenant_id and orr.venue_id = new.venue_id and orr.status = 'active' and orr.session_id <> new.session_id
                and o.status <> 'cancelled' and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)) then
    raise exception 'the room is already assigned to an overlapping examination' using errcode = 'P0409';
  end if;
  return new;
end $$;
revoke all on function private.guard_exam_room_overlap() from public, anon, authenticated;
create trigger exam_session_rooms_overlap before insert or update on public.exam_session_rooms
  for each row execute function private.guard_exam_room_overlap();

create function private.guard_exam_duty_overlap() returns trigger language plpgsql security definer set search_path = ''
as $$
declare s public.exam_sessions%rowtype;
begin
  if new.status not in ('assigned','confirmed') then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || ':duty:' || new.staff_id::text, 0));
  select * into s from public.exam_sessions where tenant_id = new.tenant_id and id = new.session_id;
  if s.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  if exists (select 1 from public.exam_invigilation_duties od join public.exam_sessions o on o.tenant_id = od.tenant_id and o.id = od.session_id
              where od.tenant_id = new.tenant_id and od.staff_id = new.staff_id and od.status in ('assigned','confirmed') and od.id <> new.id and od.session_id <> new.session_id
                and o.status <> 'cancelled'
                and tstzrange(o.starts_at - make_interval(mins => od.buffer_before_min), o.ends_at + make_interval(mins => od.buffer_after_min))
                 && tstzrange(s.starts_at - make_interval(mins => new.buffer_before_min), s.ends_at + make_interval(mins => new.buffer_after_min))) then
    raise exception 'the invigilator already has an overlapping duty' using errcode = 'P0409';
  end if;
  return new;
end $$;
revoke all on function private.guard_exam_duty_overlap() from public, anon, authenticated;
create trigger exam_invigilation_overlap before insert or update on public.exam_invigilation_duties
  for each row execute function private.guard_exam_duty_overlap();

-- Seat integrity on every write path: seat inside the room, room assigned to the session, holder is an active candidate,
-- row/column derived from the layout, and an approved accessible-seat need always lands on an accessible seat.
create function private.guard_exam_seat() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v public.exam_venues%rowtype; p public.exam_seating_plans%rowtype; v_cols integer; v_day date;
begin
  select * into p from public.exam_seating_plans where tenant_id = new.tenant_id and id = new.plan_id;
  if new.session_id <> p.session_id then raise exception 'allocation does not match the plan''s session' using errcode = '22023'; end if;
  select * into v from public.exam_venues where tenant_id = new.tenant_id and id = new.venue_id;
  if new.seat_no > v.capacity then raise exception 'seat % is beyond the room capacity of %', new.seat_no, v.capacity using errcode = 'P0409'; end if;
  if not exists (select 1 from public.exam_session_rooms where tenant_id = new.tenant_id and session_id = new.session_id and venue_id = new.venue_id and status = 'active') then
    raise exception 'the room is not assigned to this session' using errcode = 'P0409';
  end if;
  if not exists (select 1 from public.exam_session_candidates where tenant_id = new.tenant_id and session_id = new.session_id and student_id = new.student_id and status = 'active') then
    raise exception 'the student is not an active candidate of this session' using errcode = 'P0409';
  end if;
  select (starts_at at time zone 'Asia/Kolkata')::date into v_day from public.exam_sessions where tenant_id = new.tenant_id and id = new.session_id;
  if new.seat_no > v.accessible_seats and exists (select 1 from public.exam_seating_needs n where n.tenant_id = new.tenant_id and n.student_id = new.student_id and n.need_kind = 'accessible_seat'
        and (n.valid_from is null or n.valid_from <= v_day) and (n.valid_to is null or n.valid_to >= v_day)) then
    raise exception 'an approved accessible-seat need requires an accessible seat' using errcode = 'P0409';
  end if;
  v_cols := coalesce(v.seat_columns, 0);
  if v_cols > 0 then new.seat_row := ((new.seat_no - 1) / v_cols) + 1; new.seat_col := ((new.seat_no - 1) % v_cols) + 1;
  else new.seat_row := 1; new.seat_col := new.seat_no; end if;
  return new;
end $$;
revoke all on function private.guard_exam_seat() from public, anon, authenticated;
create trigger exam_seat_allocations_guard before insert or update on public.exam_seat_allocations
  for each row execute function private.guard_exam_seat();

-- ===========================================================================
-- G. Deterministic seating computation (a pure function of the stored snapshot)
-- ===========================================================================
create function private.exam_seat_pool(p_snapshot jsonb)
returns table (venue_id uuid, ro integer, seat_no integer, acc boolean)
language sql immutable set search_path = ''
as $$
  select r.venue_id, r.ro, g.n, g.n <= r.accessible_seats
    from (select x.venue_id, x.capacity, x.accessible_seats, (row_number() over (order by x.code, x.venue_id))::int as ro
            from jsonb_to_recordset(p_snapshot->'rooms') as x(venue_id uuid, code text, capacity int, accessible_seats int)) r
    cross join lateral generate_series(1, r.capacity) as g(n)
$$;
revoke all on function private.exam_seat_pool(jsonb) from public, anon, authenticated;

create function private.exam_seat_candidates(p_snapshot jsonb, p_strategy text)
returns table (student_id uuid, prio integer, ord bigint, is_acc boolean)
language sql immutable set search_path = ''
as $$
  select c.student_id,
         case when c.needs ? 'accessible_seat' then 0 when c.needs ? 'front_row' then 1 else 2 end,
         row_number() over (order by case when p_strategy = 'alternate_section' then c.rank_in_section else 0 end, c.section_name, c.roll_no nulls last, c.student_id),
         c.needs ? 'accessible_seat'
    from (select x.student_id, x.section_name, x.roll_no, coalesce(x.needs, '[]'::jsonb) as needs,
                 (row_number() over (partition by x.section_name order by x.roll_no nulls last, x.student_id))::int as rank_in_section
            from jsonb_to_recordset(p_snapshot->'candidates') as x(student_id uuid, section_name text, roll_no int, needs jsonb)) c
$$;
revoke all on function private.exam_seat_candidates(jsonb, text) from public, anon, authenticated;

create function private.compute_exam_seating(p_snapshot jsonb, p_strategy text)
returns table (student_id uuid, venue_id uuid, seat_no integer, reason text)
language plpgsql immutable set search_path = ''
as $$
declare v_acc_need integer; v_acc_seats integer; v_cands integer; v_pool integer;
begin
  select count(*) filter (where is_acc), count(*) into v_acc_need, v_cands from private.exam_seat_candidates(p_snapshot, p_strategy);
  select count(*) filter (where acc), count(*) into v_acc_seats, v_pool from private.exam_seat_pool(p_snapshot);
  if v_acc_need > v_acc_seats then
    raise exception 'insufficient accessible seats: % candidates need one but the assigned rooms provide %', v_acc_need, v_acc_seats using errcode = 'P0422';
  end if;
  if v_cands > v_pool then
    raise exception 'insufficient capacity: % candidates but only % seats in the assigned rooms', v_cands, v_pool using errcode = 'P0422';
  end if;
  return query
  with acc_c as (select sc.student_id, row_number() over (order by sc.prio, sc.ord) n from private.exam_seat_candidates(p_snapshot, p_strategy) sc where sc.is_acc),
       acc_s as (select sp.venue_id, sp.seat_no, row_number() over (order by sp.ro, sp.seat_no) n from private.exam_seat_pool(p_snapshot) sp where sp.acc),
       placed_acc as (select a.student_id, s.venue_id, s.seat_no, 'accessible seat for an approved need'::text as why from acc_c a join acc_s s using (n)),
       rest_s as (select sp.venue_id, sp.seat_no, row_number() over (order by sp.ro, sp.seat_no) n from private.exam_seat_pool(p_snapshot) sp
                   where not exists (select 1 from placed_acc pa where pa.venue_id = sp.venue_id and pa.seat_no = sp.seat_no)),
       rest_c as (select sc.student_id, sc.prio, row_number() over (order by sc.prio, sc.ord) n from private.exam_seat_candidates(p_snapshot, p_strategy) sc where not sc.is_acc)
  select pa.student_id, pa.venue_id, pa.seat_no, pa.why from placed_acc pa
  union all
  select rc.student_id, rs.venue_id, rs.seat_no,
         case when rc.prio = 1 then 'front-row priority for an approved need' else format('%s order, position %s', p_strategy, rc.n) end
    from rest_c rc join rest_s rs using (n);
end $$;
revoke all on function private.compute_exam_seating(jsonb, text) from public, anon, authenticated;

-- ===========================================================================
-- H. Venue, room, needs, plan RPCs
-- ===========================================================================
create function public.upsert_exam_venue(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_name text, p_capacity integer, p_seat_columns integer default null,
  p_accessible_seats integer default 0, p_is_active boolean default true, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_used integer;
begin
  select id into v_id from public.exam_venues where tenant_id = p_tenant_id and code = p_code for update;
  if v_id is null then
    insert into public.exam_venues (tenant_id, code, name, capacity, seat_columns, accessible_seats, is_active, notes)
    values (p_tenant_id, p_code, p_name, p_capacity, p_seat_columns, p_accessible_seats, p_is_active, p_notes) returning id into v_id;
  else
    -- shrinking a room below seats already allocated in a live plan would silently break the plan
    select coalesce(max(a.seat_no), 0) into v_used from public.exam_seat_allocations a join public.exam_seating_plans pl on pl.tenant_id = a.tenant_id and pl.id = a.plan_id and pl.status <> 'superseded'
     where a.tenant_id = p_tenant_id and a.venue_id = v_id;
    if p_capacity < v_used then raise exception 'seat % is already allocated; capacity cannot drop below it', v_used using errcode = 'P0409'; end if;
    update public.exam_venues set name = p_name, capacity = p_capacity, seat_columns = p_seat_columns, accessible_seats = p_accessible_seats, is_active = p_is_active, notes = p_notes where id = v_id;
  end if;
  perform private.audit(p_tenant_id, 'exams.venue.saved', 'exam_venue', v_id::text, jsonb_build_object('code', p_code, 'capacity', p_capacity), p_actor_user_id, 'staff');
  return jsonb_build_object('venue_id', v_id);
end $$;
revoke all on function public.upsert_exam_venue(uuid, uuid, text, text, integer, integer, integer, boolean, text) from public, anon, authenticated;
grant execute on function public.upsert_exam_venue(uuid, uuid, text, text, integer, integer, integer, boolean, text) to service_role;

create function public.assign_exam_room(p_tenant_id uuid, p_session_id uuid, p_venue_id uuid, p_actor_user_id uuid, p_required_invigilators integer default 1) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; v_id uuid; v_conf jsonb;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.exam_venues where tenant_id = p_tenant_id and id = p_venue_id) then raise exception 'venue not found' using errcode = 'P0404'; end if;
  if exists (select 1 from public.exam_session_rooms where tenant_id = p_tenant_id and session_id = p_session_id and venue_id = p_venue_id and status = 'active') then
    return jsonb_build_object('status', 'applied', 'replayed', true);
  end if;
  select jsonb_agg(jsonb_build_object('conflicting_session_id', o.id)) into v_conf
    from public.exam_session_rooms orr join public.exam_sessions o on o.tenant_id = orr.tenant_id and o.id = orr.session_id
   where orr.tenant_id = p_tenant_id and orr.venue_id = p_venue_id and orr.status = 'active' and orr.session_id <> p_session_id and o.status <> 'cancelled'
     and tstzrange(o.starts_at, o.ends_at) && tstzrange(ses.starts_at, ses.ends_at);
  if v_conf is not null then return jsonb_build_object('status', 'rejected', 'conflicts', v_conf); end if;
  insert into public.exam_session_rooms (tenant_id, session_id, venue_id, required_invigilators, assigned_by)
  values (p_tenant_id, p_session_id, p_venue_id, p_required_invigilators, p_actor_user_id)
  on conflict (tenant_id, session_id, venue_id) do update set status = 'active', removed_reason = null, required_invigilators = excluded.required_invigilators, assigned_by = excluded.assigned_by
  returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.room.assigned', 'exam_session', p_session_id::text, jsonb_build_object('venue_id', p_venue_id), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'session_room_id', v_id, 'replayed', false);
end $$;
revoke all on function public.assign_exam_room(uuid, uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.assign_exam_room(uuid, uuid, uuid, uuid, integer) to service_role;

create function public.remove_exam_room(p_tenant_id uuid, p_session_id uuid, p_venue_id uuid, p_actor_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'removing a room needs a reason' using errcode = '22023'; end if;
  if exists (select 1 from public.exam_seat_allocations a join public.exam_seating_plans pl on pl.tenant_id = a.tenant_id and pl.id = a.plan_id and pl.status <> 'superseded'
              where a.tenant_id = p_tenant_id and a.session_id = p_session_id and a.venue_id = p_venue_id) then
    raise exception 'seats in this room are allocated in a live seating plan; regenerate the plan first' using errcode = 'P0409';
  end if;
  if exists (select 1 from public.exam_invigilation_duties where tenant_id = p_tenant_id and session_id = p_session_id and venue_id = p_venue_id and status in ('assigned','confirmed')) then
    raise exception 'invigilators are assigned to this room; reassign them first' using errcode = 'P0409';
  end if;
  update public.exam_session_rooms set status = 'removed', removed_reason = btrim(p_reason) where tenant_id = p_tenant_id and session_id = p_session_id and venue_id = p_venue_id and status = 'active';
  if not found then raise exception 'room is not assigned to this session' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'exams.room.removed', 'exam_session', p_session_id::text, jsonb_build_object('venue_id', p_venue_id, 'reason', btrim(p_reason)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'removed');
end $$;
revoke all on function public.remove_exam_room(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.remove_exam_room(uuid, uuid, uuid, uuid, text) to service_role;

create function public.record_exam_seating_need(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_need_kind text, p_source_ref text,
  p_source_module text default 'special_education', p_valid_from date default null, p_valid_to date default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if length(btrim(coalesce(p_source_ref, ''))) < 3 then raise exception 'an approved accommodation reference is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  insert into public.exam_seating_needs (tenant_id, student_id, need_kind, source_module, source_ref, approved_by, valid_from, valid_to)
  values (p_tenant_id, p_student_id, p_need_kind, p_source_module, btrim(p_source_ref), p_actor_user_id, p_valid_from, p_valid_to)
  on conflict (tenant_id, student_id, need_kind, source_ref) do update set valid_from = excluded.valid_from, valid_to = excluded.valid_to
  returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.seating_need.recorded', 'student', p_student_id::text, jsonb_build_object('need_kind', p_need_kind), p_actor_user_id, 'staff');
  return jsonb_build_object('need_id', v_id);
end $$;
revoke all on function public.record_exam_seating_need(uuid, uuid, uuid, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.record_exam_seating_need(uuid, uuid, uuid, text, text, text, date, date) to service_role;

create function public.generate_exam_seating_plan(p_tenant_id uuid, p_session_id uuid, p_actor_user_id uuid, p_strategy text default 'sequential') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  ses public.exam_sessions%rowtype; s public.exam_schedules%rowtype; t public.exam_terms%rowtype;
  v_snap jsonb; v_sha text; v_ver integer; v_plan uuid; v_day date; v_n integer;
begin
  if p_strategy not in ('sequential','alternate_section') then raise exception 'unknown seating strategy' using errcode = '22023'; end if;
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = ses.exam_schedule_id;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  v_day := (ses.starts_at at time zone 'Asia/Kolkata')::date;

  select jsonb_build_object(
    'strategy', p_strategy,
    'session_id', ses.id,
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('venue_id', v.id, 'code', v.code, 'capacity', v.capacity, 'accessible_seats', v.accessible_seats) order by v.code, v.id)
                         from public.exam_session_rooms r join public.exam_venues v on v.tenant_id = r.tenant_id and v.id = r.venue_id
                        where r.tenant_id = p_tenant_id and r.session_id = ses.id and r.status = 'active'), '[]'::jsonb),
    'candidates', coalesce((select jsonb_agg(jsonb_build_object('student_id', c.student_id, 'section_id', c.section_id, 'section_name', sc.name, 'roll_no', e.roll_no,
        'needs', coalesce((select jsonb_agg(distinct n.need_kind order by n.need_kind) from public.exam_seating_needs n
                            where n.tenant_id = c.tenant_id and n.student_id = c.student_id and (n.valid_from is null or n.valid_from <= v_day) and (n.valid_to is null or n.valid_to >= v_day)), '[]'::jsonb))
        order by sc.name, e.roll_no nulls last, c.student_id)
        from public.exam_session_candidates c
        join public.sections sc on sc.tenant_id = c.tenant_id and sc.id = c.section_id
        left join public.student_enrollments e on e.tenant_id = c.tenant_id and e.student_id = c.student_id and e.academic_session_id = t.academic_session_id
       where c.tenant_id = p_tenant_id and c.session_id = ses.id and c.status = 'active'), '[]'::jsonb)) into v_snap;
  if jsonb_array_length(v_snap->'rooms') = 0 then raise exception 'assign at least one room before generating a seating plan' using errcode = 'P0422'; end if;
  if jsonb_array_length(v_snap->'candidates') = 0 then raise exception 'the session has no candidates' using errcode = 'P0422'; end if;
  v_sha := encode(sha256(convert_to(v_snap::text, 'utf8')), 'hex');

  select coalesce(max(version), 0) + 1 into v_ver from public.exam_seating_plans where tenant_id = p_tenant_id and session_id = ses.id;
  -- compute first: a capacity or accessibility failure raises before anything is written
  perform 1 from private.compute_exam_seating(v_snap, p_strategy) limit 1;
  update public.exam_seating_plans set status = 'superseded' where tenant_id = p_tenant_id and session_id = ses.id and status = 'draft';
  insert into public.exam_seating_plans (tenant_id, session_id, version, strategy, input_snapshot_json, input_sha256, candidate_count, generated_by)
  values (p_tenant_id, ses.id, v_ver, p_strategy, v_snap, v_sha, jsonb_array_length(v_snap->'candidates'), p_actor_user_id) returning id into v_plan;
  insert into public.exam_seat_allocations (tenant_id, plan_id, session_id, venue_id, student_id, seat_no, seat_row, seat_col, reason)
  select p_tenant_id, v_plan, ses.id, x.venue_id, x.student_id, x.seat_no, 0, 0, x.reason from private.compute_exam_seating(v_snap, p_strategy) x;
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant_id, 'exams.seating.generated', 'exam_session', ses.id::text, jsonb_build_object('plan_id', v_plan, 'version', v_ver, 'strategy', p_strategy, 'seated', v_n), p_actor_user_id, 'staff');
  return jsonb_build_object('plan_id', v_plan, 'version', v_ver, 'seated', v_n, 'input_sha256', v_sha, 'status', 'draft');
end $$;
revoke all on function public.generate_exam_seating_plan(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.generate_exam_seating_plan(uuid, uuid, uuid, text) to service_role;

-- A plan is reproducible when recomputing it from its stored snapshot gives the same untouched allocations.
create function public.verify_exam_seating_plan(p_tenant_id uuid, p_plan_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare p public.exam_seating_plans%rowtype; v_mismatch integer; v_sha text;
begin
  select * into p from public.exam_seating_plans where tenant_id = p_tenant_id and id = p_plan_id;
  if not found then raise exception 'seating plan not found' using errcode = 'P0404'; end if;
  v_sha := encode(sha256(convert_to(p.input_snapshot_json::text, 'utf8')), 'hex');
  select count(*) into v_mismatch
    from public.exam_seat_allocations a
    left join private.compute_exam_seating(p.input_snapshot_json, p.strategy) c on c.student_id = a.student_id
   where a.tenant_id = p_tenant_id and a.plan_id = p.id and a.source = 'generated'
     and (c.student_id is null or c.venue_id <> a.venue_id or c.seat_no <> a.seat_no);
  return jsonb_build_object('reproducible', v_mismatch = 0 and v_sha = p.input_sha256, 'mismatches', v_mismatch, 'snapshot_intact', v_sha = p.input_sha256,
    'manual_overrides', (select count(*) from public.exam_seat_allocations where tenant_id = p_tenant_id and plan_id = p.id and source = 'manual'));
end $$;
revoke all on function public.verify_exam_seating_plan(uuid, uuid) from public, anon, authenticated;
grant execute on function public.verify_exam_seating_plan(uuid, uuid) to service_role;

create function public.override_exam_seat(p_tenant_id uuid, p_plan_id uuid, p_student_id uuid, p_venue_id uuid, p_seat_no integer, p_actor_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.exam_seating_plans%rowtype; a public.exam_seat_allocations%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a seat override needs a reason' using errcode = '22023'; end if;
  select * into p from public.exam_seating_plans where tenant_id = p_tenant_id and id = p_plan_id for update;
  if not found then raise exception 'seating plan not found' using errcode = 'P0404'; end if;
  if p.status = 'superseded' then raise exception 'a superseded plan cannot be changed' using errcode = 'P0409'; end if;
  select * into a from public.exam_seat_allocations where tenant_id = p_tenant_id and plan_id = p.id and student_id = p_student_id for update;
  if not found then raise exception 'the student has no seat in this plan' using errcode = 'P0404'; end if;
  if exists (select 1 from public.exam_seat_allocations where tenant_id = p_tenant_id and plan_id = p.id and venue_id = p_venue_id and seat_no = p_seat_no) then
    return jsonb_build_object('status', 'rejected', 'reason', 'the target seat is already taken');
  end if;
  update public.exam_seat_allocations set venue_id = p_venue_id, seat_no = p_seat_no, source = 'manual', override_reason = btrim(p_reason), reason = 'manual override' where id = a.id;
  insert into public.exam_seat_overrides (tenant_id, plan_id, student_id, from_venue_id, from_seat_no, to_venue_id, to_seat_no, reason, overridden_by)
  values (p_tenant_id, p.id, p_student_id, a.venue_id, a.seat_no, p_venue_id, p_seat_no, btrim(p_reason), p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.seating.overridden', 'exam_seating_plan', p.id::text, jsonb_build_object('student_id', p_student_id, 'to_seat', p_seat_no, 'reason', btrim(p_reason)), p_actor_user_id, 'staff');
  if p.status = 'published' then
    perform public.emit_domain_event(p_tenant_id, 'examination.seating.changed', jsonb_build_object('schema_version', 1, 'plan_id', p.id, 'session_id', p.session_id, 'student_id', p_student_id),
      'examination.seating.changed:' || p.id::text || ':' || p_student_id::text || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.override_exam_seat(uuid, uuid, uuid, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.override_exam_seat(uuid, uuid, uuid, uuid, integer, uuid, text) to service_role;

create function public.publish_exam_seating_plan(p_tenant_id uuid, p_plan_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.exam_seating_plans%rowtype; v_missing integer;
begin
  select * into p from public.exam_seating_plans where tenant_id = p_tenant_id and id = p_plan_id for update;
  if not found then raise exception 'seating plan not found' using errcode = 'P0404'; end if;
  if p.status = 'published' then return jsonb_build_object('status', 'published', 'replayed', true); end if;
  if p.status = 'superseded' then raise exception 'a superseded plan cannot be published' using errcode = 'P0409'; end if;
  select count(*) into v_missing from public.exam_session_candidates c
   where c.tenant_id = p_tenant_id and c.session_id = p.session_id and c.status = 'active'
     and not exists (select 1 from public.exam_seat_allocations a where a.tenant_id = c.tenant_id and a.plan_id = p.id and a.student_id = c.student_id);
  if v_missing > 0 then return jsonb_build_object('status', 'rejected', 'unseated_candidates', v_missing); end if;
  update public.exam_seating_plans set status = 'superseded' where tenant_id = p_tenant_id and session_id = p.session_id and status = 'published';
  update public.exam_seating_plans set status = 'published', published_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'exams.seating.published', 'exam_seating_plan', p.id::text, jsonb_build_object('version', p.version), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.seating.published', jsonb_build_object('schema_version', 1, 'plan_id', p.id, 'session_id', p.session_id, 'version', p.version),
    'examination.seating.published:' || p.id::text);
  return jsonb_build_object('status', 'published', 'replayed', false);
end $$;
revoke all on function public.publish_exam_seating_plan(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_exam_seating_plan(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- I. Invigilation
-- ===========================================================================
-- The single read seam into HR leave (approved leave covering the examination day).
create function private.exam_staff_on_leave(p_tenant_id uuid, p_staff_id uuid, p_day date) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.staff_leave_requests l where l.tenant_id = p_tenant_id and l.staff_id = p_staff_id and l.status = 'approved' and p_day between l.starts_on and l.ends_on) $$;
revoke all on function private.exam_staff_on_leave(uuid, uuid, date) from public, anon, authenticated;

create function private.exam_invigilator_problems(p_tenant_id uuid, p_session_id uuid, p_staff_id uuid, p_ignore_duty uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; t public.exam_terms%rowtype; st public.staff_profiles%rowtype; v_p jsonb := '[]'::jsonb; v_n integer; v_day date;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id;
  select t2.* into t from public.exam_terms t2 join public.exam_schedules s on s.tenant_id = t2.tenant_id and s.exam_term_id = t2.id where s.tenant_id = p_tenant_id and s.id = ses.exam_schedule_id;
  select * into st from public.staff_profiles where tenant_id = p_tenant_id and id = p_staff_id;
  if not found then return jsonb_build_array(jsonb_build_object('code', 'staff_not_found', 'message', 'staff member not found')); end if;
  v_day := (ses.starts_at at time zone 'Asia/Kolkata')::date;
  if st.status <> 'active' then v_p := v_p || jsonb_build_object('code', 'staff_inactive', 'message', 'the staff member is not active'); end if;
  if private.exam_staff_on_leave(p_tenant_id, p_staff_id, v_day) then v_p := v_p || jsonb_build_object('code', 'on_approved_leave', 'message', 'the staff member is on approved leave that day'); end if;
  if exists (select 1 from public.exam_invigilation_duties od join public.exam_sessions o on o.tenant_id = od.tenant_id and o.id = od.session_id
              where od.tenant_id = p_tenant_id and od.staff_id = p_staff_id and od.status in ('assigned','confirmed') and od.session_id <> p_session_id and o.status <> 'cancelled'
                and (p_ignore_duty is null or od.id <> p_ignore_duty)
                and tstzrange(o.starts_at - make_interval(mins => od.buffer_before_min), o.ends_at + make_interval(mins => od.buffer_after_min))
                 && tstzrange(ses.starts_at - interval '30 minutes', ses.ends_at + interval '15 minutes')) then
    v_p := v_p || jsonb_build_object('code', 'duty_conflict', 'message', 'the staff member has an overlapping duty');
  end if;
  if t.max_duties_per_staff is not null then
    select count(*) into v_n from public.exam_invigilation_duties d join public.exam_sessions o on o.tenant_id = d.tenant_id and o.id = d.session_id
      join public.exam_schedules s on s.tenant_id = o.tenant_id and s.id = o.exam_schedule_id
     where d.tenant_id = p_tenant_id and d.staff_id = p_staff_id and d.status in ('assigned','confirmed') and s.exam_term_id = t.id and o.status <> 'cancelled' and (p_ignore_duty is null or d.id <> p_ignore_duty);
    if v_n >= t.max_duties_per_staff then v_p := v_p || jsonb_build_object('code', 'workload_limit', 'message', format('the staff member already has %s of the allowed %s duties', v_n, t.max_duties_per_staff)); end if;
  end if;
  return v_p;
end $$;
revoke all on function private.exam_invigilator_problems(uuid, uuid, uuid, uuid) from public, anon, authenticated;

create function public.assign_exam_invigilator(p_tenant_id uuid, p_session_id uuid, p_venue_id uuid, p_staff_id uuid, p_actor_user_id uuid, p_role text default 'invigilator') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_problems jsonb; v_id uuid; ses public.exam_sessions%rowtype;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.exam_session_rooms where tenant_id = p_tenant_id and session_id = p_session_id and venue_id = p_venue_id and status = 'active') then
    raise exception 'the room is not assigned to this session' using errcode = 'P0409';
  end if;
  if exists (select 1 from public.exam_invigilation_duties where tenant_id = p_tenant_id and session_id = p_session_id and staff_id = p_staff_id and status in ('assigned','confirmed')) then
    return jsonb_build_object('status', 'rejected', 'problems', jsonb_build_array(jsonb_build_object('code', 'already_assigned', 'message', 'the staff member already has a duty in this session')));
  end if;
  v_problems := private.exam_invigilator_problems(p_tenant_id, p_session_id, p_staff_id);
  if jsonb_array_length(v_problems) > 0 then return jsonb_build_object('status', 'rejected', 'problems', v_problems); end if;
  insert into public.exam_invigilation_duties (tenant_id, session_id, venue_id, staff_id, duty_role, assigned_by)
  values (p_tenant_id, p_session_id, p_venue_id, p_staff_id, p_role, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.invigilator.assigned', 'exam_session', p_session_id::text, jsonb_build_object('duty_id', v_id, 'staff_id', p_staff_id), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.invigilation.assigned', jsonb_build_object('schema_version', 1, 'duty_id', v_id, 'session_id', p_session_id, 'staff_id', p_staff_id),
    'examination.invigilation.assigned:' || v_id::text);
  return jsonb_build_object('status', 'applied', 'duty_id', v_id);
end $$;
revoke all on function public.assign_exam_invigilator(uuid, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.assign_exam_invigilator(uuid, uuid, uuid, uuid, uuid, text) to service_role;

-- The invigilator confirms or declines their own duty; management may act on their behalf (flagged and audited).
create function public.respond_exam_duty(p_tenant_id uuid, p_duty_id uuid, p_actor_user_id uuid, p_response text, p_reason text default null, p_as_manager boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.exam_invigilation_duties%rowtype;
begin
  if p_response not in ('confirm','decline') then raise exception 'response must be confirm or decline' using errcode = '22023'; end if;
  if p_response = 'decline' and length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'declining needs a reason' using errcode = '22023'; end if;
  select * into d from public.exam_invigilation_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if not p_as_manager and not exists (select 1 from public.staff_profiles where tenant_id = p_tenant_id and id = d.staff_id and user_id = p_actor_user_id) then
    raise exception 'only the assigned invigilator can respond to a duty' using errcode = '42501';
  end if;
  if d.status not in ('assigned','confirmed') then raise exception 'the duty is already %', d.status using errcode = 'P0409'; end if;
  update public.exam_invigilation_duties set status = case p_response when 'confirm' then 'confirmed' else 'declined' end, responded_at = now(), status_reason = nullif(btrim(coalesce(p_reason, '')), '') where id = d.id;
  perform private.audit(p_tenant_id, 'exams.duty.' || p_response, 'exam_invigilation_duty', d.id::text, jsonb_build_object('as_manager', p_as_manager, 'reason', p_reason), p_actor_user_id, 'staff');
  return jsonb_build_object('status', case p_response when 'confirm' then 'confirmed' else 'declined' end);
end $$;
revoke all on function public.respond_exam_duty(uuid, uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.respond_exam_duty(uuid, uuid, uuid, text, text, boolean) to service_role;

-- Replacement keeps the old duty (status 'replaced', with a reason) and links the new one to it, atomically.
create function public.replace_exam_invigilator(p_tenant_id uuid, p_duty_id uuid, p_new_staff_id uuid, p_actor_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.exam_invigilation_duties%rowtype; v_problems jsonb; v_new uuid;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a replacement needs a reason' using errcode = '22023'; end if;
  select * into d from public.exam_invigilation_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if d.status not in ('assigned','confirmed','declined') then raise exception 'the duty is already %', d.status using errcode = 'P0409'; end if;
  if p_new_staff_id = d.staff_id then raise exception 'the replacement must be a different staff member' using errcode = '22023'; end if;
  v_problems := private.exam_invigilator_problems(p_tenant_id, d.session_id, p_new_staff_id);
  if jsonb_array_length(v_problems) > 0 then return jsonb_build_object('status', 'rejected', 'problems', v_problems); end if;
  update public.exam_invigilation_duties set status = 'replaced', status_reason = btrim(p_reason), responded_at = now() where id = d.id;
  insert into public.exam_invigilation_duties (tenant_id, session_id, venue_id, staff_id, duty_role, assigned_by, replaces_duty_id, buffer_before_min, buffer_after_min)
  values (p_tenant_id, d.session_id, d.venue_id, p_new_staff_id, d.duty_role, p_actor_user_id, d.id, d.buffer_before_min, d.buffer_after_min) returning id into v_new;
  perform private.audit(p_tenant_id, 'exams.invigilator.replaced', 'exam_invigilation_duty', d.id::text, jsonb_build_object('new_duty_id', v_new, 'reason', btrim(p_reason)), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.invigilation.assigned', jsonb_build_object('schema_version', 1, 'duty_id', v_new, 'session_id', d.session_id, 'staff_id', p_new_staff_id, 'replaces', d.id),
    'examination.invigilation.assigned:' || v_new::text);
  return jsonb_build_object('status', 'applied', 'new_duty_id', v_new);
end $$;
revoke all on function public.replace_exam_invigilator(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.replace_exam_invigilator(uuid, uuid, uuid, uuid, text) to service_role;

create function public.exam_invigilation_coverage(p_tenant_id uuid, p_session_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('venue_id', r.venue_id, 'required', r.required_invigilators,
           'assigned', (select count(*) from public.exam_invigilation_duties d where d.tenant_id = r.tenant_id and d.session_id = r.session_id and d.venue_id = r.venue_id and d.status in ('assigned','confirmed')),
           'confirmed', (select count(*) from public.exam_invigilation_duties d where d.tenant_id = r.tenant_id and d.session_id = r.session_id and d.venue_id = r.venue_id and d.status = 'confirmed'))
         order by r.venue_id), '[]'::jsonb)
    from public.exam_session_rooms r where r.tenant_id = p_tenant_id and r.session_id = p_session_id and r.status = 'active'
$$;
revoke all on function public.exam_invigilation_coverage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.exam_invigilation_coverage(uuid, uuid) to service_role;
