-- Module 19: parent and student portals.
--
-- One authorization rule for "may this person see this child, for this kind of information", used by every family read:
--   * a student sees only their own record;
--   * a parent sees a child only through a guardian link. When Module 4 is installed, Module 4's rule decides (verified link, no dispute,
--     not suspended, no custody restriction, category granted) and a failure of that rule denies. Without Module 4 the link row is all
--     there is, which is what the portals did before (no revocation or custody data exists to consult).
--   * the child comes from the server's resolution of the session, never from a trusted request field: every function re-checks it.
-- New: child-scoped timetable, exam schedule and overview reads, and a student leave-request workflow (a guardian asks, the school decides).
-- Existing sources of truth (students, guardians, attendance, exams, fees, homework) are only read, never copied.

-- ---------------------------------------------------------------------------
-- 1. The access rule
-- ---------------------------------------------------------------------------
create function private.family_access(p_tenant uuid, p_user uuid, p_student uuid, p_category text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_g uuid; v_reason text;
begin
  if p_user is null or p_student is null then return 'no_link'; end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active';
  if v_role is null then return 'no_membership'; end if;
  if v_role = 'student' then
    return case when exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.user_id = p_user and s.erased_at is null) then 'self' else 'no_link' end;
  end if;
  if v_role <> 'parent' then return 'not_family'; end if;
  select g.id into v_g from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
   where g.tenant_id = p_tenant and g.user_id = p_user and sg.student_id = p_student;
  if v_g is null then return 'no_link'; end if;
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null) then return 'no_link'; end if;
  if pg_catalog.to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null then
    begin
      execute 'select private.fam_access_reason($1,$2,$3,$4,$5)' into v_reason using p_tenant, p_student, v_g, p_category, 'access';
    exception when others then return 'access_check_failed';   -- fail closed
    end;
    return coalesce(v_reason, 'access_check_failed');
  end if;
  return 'allowed';
end $$;
revoke all on function private.family_access(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.family_access(uuid, uuid, uuid, text) to service_role;

create function private.family_ok(p_tenant uuid, p_user uuid, p_student uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.family_access(p_tenant, p_user, p_student, p_category) in ('allowed', 'self') $$;
revoke all on function private.family_ok(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.family_ok(uuid, uuid, uuid, text) to service_role;

-- Row-level security form (the signed-in person).
create function private.family_ok_rls(p_tenant uuid, p_student uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.family_ok(p_tenant, (select auth.uid()), p_student, p_category) $$;
revoke all on function private.family_ok_rls(uuid, uuid, text) from public, anon;
grant execute on function private.family_ok_rls(uuid, uuid, text) to authenticated, service_role;

create function private.family_require(p_tenant uuid, p_user uuid, p_student uuid, p_category text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text := private.family_access(p_tenant, p_user, p_student, p_category);
begin
  if v not in ('allowed', 'self') then raise exception 'family_access: %', v using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function private.family_require(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.family_require(uuid, uuid, uuid, text) to service_role;

create function private.family_categories() returns text[] language sql immutable set search_path = ''
as $$ select array['basic', 'attendance', 'timetable', 'homework', 'results', 'report_cards', 'fees', 'transport', 'communications'] $$;

-- ---------------------------------------------------------------------------
-- 2. Who are my children, and what may I see of each
-- ---------------------------------------------------------------------------
create function public.family_children_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_cats text[] := private.family_categories(); v_children jsonb; v_paused integer := 0; v_g record;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is null then raise exception 'family_access: no_membership' using errcode = '42501'; end if;
  if v_role not in ('parent', 'student') then raise exception 'family_access: not_family' using errcode = '42501'; end if;
  select g.id, g.full_name into v_g from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_id;

  with kids as (
    select s.id, s.full_name, s.admission_no, s.class_label, s.section,
           (select sg.relationship from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.guardian_id = v_g.id) as relationship,
           (select sg.is_primary from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.guardian_id = v_g.id) as is_primary,
           (select p.campus_id from public.student_campus_placements p where p.tenant_id = s.tenant_id and p.student_id = s.id and p.valid_to is null) as campus_id
      from public.students s
     where s.tenant_id = p_tenant_id and s.erased_at is null
       and ((v_role = 'student' and s.user_id = p_actor_id)
         or (v_role = 'parent' and exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.guardian_id = v_g.id)))
  ), shown as (select k.*, private.family_ok(p_tenant_id, p_actor_id, k.id, 'basic') as ok from kids k)
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', x.id, 'full_name', x.full_name, 'admission_no', x.admission_no, 'class_label', x.class_label, 'section', x.section,
           'relationship', x.relationship, 'is_primary', coalesce(x.is_primary, false), 'campus_id', x.campus_id,
           'campus_name', (select c.name from public.campuses c where c.id = x.campus_id),
           'access', (select jsonb_object_agg(c, private.family_ok(p_tenant_id, p_actor_id, x.id, c)) from unnest(v_cats) c)
         ) order by x.full_name, x.id) filter (where x.ok), '[]'::jsonb),
         count(*) filter (where not x.ok)
    into v_children, v_paused from shown x;
  return jsonb_build_object('role', v_role, 'guardian', case when v_g.id is null then null else jsonb_build_object('id', v_g.id, 'full_name', v_g.full_name) end,
                            'children', v_children, 'paused', v_paused);
end $$;

create function public.family_authorize_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_category text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if p_category <> all (private.family_categories()) then raise exception 'unknown category' using errcode = '22023'; end if;
  v := private.family_access(p_tenant_id, p_actor_id, p_student_id, p_category);
  return jsonb_build_object('allowed', v in ('allowed', 'self'), 'reason', case when v in ('allowed', 'self') then null else v end, 'mode', case v when 'self' then 'self' else 'guardian' end);
end $$;

-- ---------------------------------------------------------------------------
-- 3. Timetable, exam schedule, overview for one child
-- ---------------------------------------------------------------------------
create function private.family_section(p_tenant uuid, p_student uuid) returns table (session_id uuid, section_id uuid, class_id uuid, session_name text)
language sql stable security definer set search_path = '' as $$
  select a.id, e.section_id, e.class_id, a.name from public.academic_sessions a
    join public.student_enrollments e on e.tenant_id = a.tenant_id and e.academic_session_id = a.id and e.student_id = p_student and e.enrollment_status not in ('transferred', 'withdrawn')
   where a.tenant_id = p_tenant and a.is_active limit 1
$$;
revoke all on function private.family_section(uuid, uuid) from public, anon, authenticated;
grant execute on function private.family_section(uuid, uuid) to service_role;

create function public.family_timetable_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f record; v_today date := coalesce(p_today, (now() at time zone 'Asia/Kolkata')::date);
begin
  perform private.family_require(p_tenant_id, p_actor_id, p_student_id, 'timetable');
  select * into f from private.family_section(p_tenant_id, p_student_id);
  if f.section_id is null then return jsonb_build_object('enrolled', false, 'slots', '[]'::jsonb, 'substitutions', '[]'::jsonb, 'periods', '[]'::jsonb, 'today', v_today); end if;
  return jsonb_build_object('enrolled', true, 'session', f.session_name, 'today', v_today, 'day_of_week', extract(isodow from v_today)::int,
    'periods', coalesce((select b.periods_json from public.bell_schedules b where b.tenant_id = p_tenant_id and b.is_active order by b.wing_id nulls first, b.created_at limit 1), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'day_of_week', t.day_of_week, 'period_no', t.period_no, 'subject', sub.name, 'teacher', sp.full_name, 'room', t.room_label)
                         order by t.day_of_week, t.period_no)
                from public.timetable_slots t join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
                left join public.staff_profiles sp on sp.tenant_id = t.tenant_id and sp.id = t.staff_id
               where t.tenant_id = p_tenant_id and t.academic_session_id = f.session_id and t.section_id = f.section_id and t.is_active), '[]'::jsonb),
    'substitutions', coalesce((select jsonb_agg(jsonb_build_object('date', x.substitution_date, 'day_of_week', t.day_of_week, 'period_no', t.period_no, 'subject', sub.name, 'substitute', sp.full_name) order by x.substitution_date, t.period_no)
                from public.teacher_substitutions x join public.timetable_slots t on t.tenant_id = x.tenant_id and t.id = x.timetable_slot_id
                join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
                left join public.staff_profiles sp on sp.tenant_id = x.tenant_id and sp.id = x.substitute_staff_id
               where x.tenant_id = p_tenant_id and x.status <> 'cancelled' and t.section_id = f.section_id and t.academic_session_id = f.session_id
                 and x.substitution_date between v_today and v_today + 14), '[]'::jsonb));
end $$;

create function public.family_exams_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f record;
begin
  perform private.family_require(p_tenant_id, p_actor_id, p_student_id, 'timetable');
  select * into f from private.family_section(p_tenant_id, p_student_id);
  if f.class_id is null then return jsonb_build_object('enrolled', false, 'terms', '[]'::jsonb); end if;
  return jsonb_build_object('enrolled', true, 'terms', coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'starts_on', t.starts_on, 'ends_on', t.ends_on,
        'schedule', coalesce((select jsonb_agg(jsonb_build_object('subject', sub.name, 'exam_date', s.exam_date, 'start_time', s.start_time, 'duration_minutes', s.duration_minutes,
                                  'max_marks', s.max_theory_marks + s.max_internal_marks) order by s.exam_date nulls last, s.start_time nulls last, sub.name)
              from public.exam_schedules s join public.subjects sub on sub.tenant_id = s.tenant_id and sub.id = s.subject_id
             where s.tenant_id = t.tenant_id and s.exam_term_id = t.id and s.class_id = f.class_id), '[]'::jsonb)) order by t.starts_on nulls last, t.name)
      from public.exam_terms t where t.tenant_id = p_tenant_id and t.academic_session_id = f.session_id and t.status in ('scheduled', 'marks_entry', 'moderated', 'published', 'locked')), '[]'::jsonb));
end $$;

create function public.family_overview_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f record; v_today date := coalesce(p_today, (now() at time zone 'Asia/Kolkata')::date); v_att jsonb; v_hw jsonb; v_next jsonb; v_rc jsonb; v_tt jsonb; v_leave integer; v_s record;
begin
  perform private.family_require(p_tenant_id, p_actor_id, p_student_id, 'basic');
  select s.id, s.full_name, s.admission_no, s.class_label, s.section into v_s from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id;
  select * into f from private.family_section(p_tenant_id, p_student_id);
  if private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'attendance') then
    select jsonb_build_object('window_days', 30,
        'present', count(*) filter (where r.status in ('present', 'late')), 'half_day', count(*) filter (where r.status = 'half_day'),
        'absent', count(*) filter (where r.status = 'absent'), 'excused', count(*) filter (where r.status = 'excused'), 'late', count(*) filter (where r.status = 'late'),
        'pct', case when count(*) filter (where r.status <> 'excused') = 0 then null
               else round(100.0 * (count(*) filter (where r.status in ('present', 'late')) + 0.5 * count(*) filter (where r.status = 'half_day')) / count(*) filter (where r.status <> 'excused'), 1) end,
        'latest', (select jsonb_build_object('date', s2.attendance_date, 'status', r2.status) from public.student_attendance_records r2
                    join public.attendance_sessions s2 on s2.tenant_id = r2.tenant_id and s2.id = r2.attendance_session_id and s2.mode = 'daily' and s2.status in ('submitted', 'locked')
                   where r2.tenant_id = p_tenant_id and r2.student_id = p_student_id order by s2.attendance_date desc limit 1))
      into v_att
      from public.student_attendance_records r join public.attendance_sessions s on s.tenant_id = r.tenant_id and s.id = r.attendance_session_id and s.mode = 'daily' and s.status in ('submitted', 'locked')
     where r.tenant_id = p_tenant_id and r.student_id = p_student_id and s.attendance_date between v_today - 29 and v_today;
  end if;
  if private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'homework') and f.section_id is not null then
    select jsonb_build_object('pending', count(*), 'next_due', min(ha.due_at)) into v_hw from public.homework_assignments ha
     where ha.tenant_id = p_tenant_id and ha.section_id = f.section_id and ha.academic_session_id = f.session_id and ha.status = 'published' and ha.due_at > now()
       and not exists (select 1 from public.homework_submissions hs where hs.tenant_id = ha.tenant_id and hs.assignment_id = ha.id and hs.student_id = p_student_id);
  end if;
  if private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'timetable') and f.class_id is not null then
    select jsonb_build_object('subject', sub.name, 'exam_date', s.exam_date, 'term', t.name) into v_next
      from public.exam_schedules s join public.exam_terms t on t.tenant_id = s.tenant_id and t.id = s.exam_term_id and t.academic_session_id = f.session_id and t.status <> 'draft'
      join public.subjects sub on sub.tenant_id = s.tenant_id and sub.id = s.subject_id
     where s.tenant_id = p_tenant_id and s.class_id = f.class_id and s.exam_date >= v_today order by s.exam_date, s.start_time nulls last limit 1;
    select coalesce(jsonb_agg(jsonb_build_object('period_no', t.period_no, 'subject', sub.name, 'teacher', sp.full_name, 'room', t.room_label) order by t.period_no), '[]'::jsonb) into v_tt
      from public.timetable_slots t join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id left join public.staff_profiles sp on sp.tenant_id = t.tenant_id and sp.id = t.staff_id
     where t.tenant_id = p_tenant_id and t.academic_session_id = f.session_id and t.section_id = f.section_id and t.is_active and t.day_of_week = extract(isodow from v_today)::int;
  end if;
  if private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'report_cards') then
    select jsonb_build_object('id', rc.id, 'exam_term_id', rc.exam_term_id, 'overall_pct', rc.overall_pct, 'overall_grade', rc.overall_grade, 'result_status', rc.result_status, 'published_at', rc.published_at) into v_rc
      from public.report_cards rc where rc.tenant_id = p_tenant_id and rc.student_id = p_student_id and rc.status = 'published' order by rc.published_at desc nulls last limit 1;
  end if;
  select count(*) into v_leave from public.student_leave_requests l where l.tenant_id = p_tenant_id and l.student_id = p_student_id and l.status = 'pending';
  return jsonb_build_object('student', jsonb_build_object('student_id', v_s.id, 'full_name', v_s.full_name, 'admission_no', v_s.admission_no, 'class_label', v_s.class_label, 'section', v_s.section),
    'session', f.session_name, 'today', v_today, 'attendance', v_att, 'homework', v_hw, 'next_exam', v_next, 'timetable_today', v_tt, 'latest_report_card', v_rc,
    'pending_leave', v_leave, 'access', (select jsonb_object_agg(c, private.family_ok(p_tenant_id, p_actor_id, p_student_id, c)) from unnest(private.family_categories()) c));
end $$;

-- ---------------------------------------------------------------------------
-- 4. Student leave: a guardian asks, the school decides
-- ---------------------------------------------------------------------------
create table public.student_leave_requests (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  student_id    uuid not null,
  requested_by  uuid not null references auth.users(id) on delete restrict,
  from_date     date not null,
  to_date       date not null,
  reason        text not null,
  status        text not null default 'pending',
  decided_by    uuid references auth.users(id) on delete set null,
  decided_at    timestamptz,
  decision_note text,
  idempotency_key text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint student_leave_status check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  constraint student_leave_range check (to_date >= from_date and to_date - from_date <= 60),
  constraint student_leave_reason check (length(btrim(reason)) between 3 and 500),
  constraint student_leave_note check (decision_note is null or length(decision_note) <= 500),
  constraint student_leave_decided_pair check ((status in ('approved', 'rejected')) = (decided_at is not null)),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create unique index student_leave_idem on public.student_leave_requests (tenant_id, requested_by, idempotency_key) where idempotency_key is not null;
create index student_leave_student_idx on public.student_leave_requests (tenant_id, student_id, from_date desc);
create index student_leave_open_idx on public.student_leave_requests (tenant_id, status, from_date) where status = 'pending';

alter table public.student_leave_requests enable row level security;
alter table public.student_leave_requests force row level security;
revoke all on public.student_leave_requests from public, anon, authenticated, service_role;
grant select on public.student_leave_requests to authenticated;
grant select, insert, update on public.student_leave_requests to service_role;
-- A family member reads a request only while the school still lets them see that child's attendance.
create policy student_leave_select_family on public.student_leave_requests for select to authenticated
  using (private.family_ok_rls(tenant_id, student_id, 'attendance'));
create policy student_leave_select_office on public.student_leave_requests for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
         and private.campus_scope_allows(tenant_id, (select p.campus_id from public.student_campus_placements p where p.tenant_id = student_leave_requests.tenant_id and p.student_id = student_leave_requests.student_id and p.valid_to is null)));

create function private.family_leave_json(l public.student_leave_requests) returns jsonb language sql stable set search_path = ''
as $$ select jsonb_build_object('id', l.id, 'student_id', l.student_id, 'from_date', l.from_date, 'to_date', l.to_date, 'reason', l.reason, 'status', l.status,
  'decided_at', l.decided_at, 'decision_note', l.decision_note, 'created_at', l.created_at, 'days', l.to_date - l.from_date + 1) $$;

create function public.family_leave_create_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_from date, p_to date, p_reason text, p_idempotency_key text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_key text := nullif(btrim(p_idempotency_key), ''); l public.student_leave_requests; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is distinct from 'parent' then raise exception 'family_access: only a guardian may ask for leave' using errcode = '42501'; end if;
  perform private.family_require(p_tenant_id, p_actor_id, p_student_id, 'attendance');
  if p_from is null or p_to is null or p_to < p_from then raise exception 'the leave must end on or after the day it starts' using errcode = '22023'; end if;
  if p_to - p_from > 60 then raise exception 'leave can cover at most 61 days' using errcode = '22023'; end if;
  if p_from < v_today - 7 or p_from > v_today + 180 then raise exception 'the leave must start within the last 7 days or the next 6 months' using errcode = '22023'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 or length(btrim(p_reason)) > 500 then raise exception 'give a reason of 3 to 500 characters' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('leave:' || p_tenant_id::text || p_student_id::text, 0));
  if v_key is not null then
    select * into l from public.student_leave_requests where tenant_id = p_tenant_id and requested_by = p_actor_id and idempotency_key = v_key;
    if found then
      if l.student_id <> p_student_id or l.from_date <> p_from or l.to_date <> p_to then raise exception 'that idempotency key was used for a different request' using errcode = 'P0409'; end if;
      return private.family_leave_json(l) || jsonb_build_object('replayed', true);
    end if;
  end if;
  if exists (select 1 from public.student_leave_requests x where x.tenant_id = p_tenant_id and x.student_id = p_student_id and x.status in ('pending', 'approved') and x.from_date <= p_to and x.to_date >= p_from) then
    raise exception 'a leave request already covers some of these days' using errcode = 'P0409';
  end if;
  insert into public.student_leave_requests (tenant_id, student_id, requested_by, from_date, to_date, reason, idempotency_key)
    values (p_tenant_id, p_student_id, p_actor_id, p_from, p_to, btrim(p_reason), v_key) returning * into l;
  perform private.library_audit(p_tenant_id, p_actor_id, 'parent', 'family.leave.request', 'student_leave_request', l.id::text, jsonb_build_object('student_id', p_student_id, 'from', p_from, 'to', p_to));
  return private.family_leave_json(l) || jsonb_build_object('replayed', false);
end $$;

create function public.family_leave_list_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.family_require(p_tenant_id, p_actor_id, p_student_id, 'attendance');
  return jsonb_build_object('items', coalesce((select jsonb_agg(private.family_leave_json(l) order by l.from_date desc, l.created_at desc)
    from (select * from public.student_leave_requests where tenant_id = p_tenant_id and student_id = p_student_id order by from_date desc, created_at desc limit 100) l), '[]'::jsonb));
end $$;

create function public.family_leave_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.student_leave_requests;
begin
  select * into l from public.student_leave_requests where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'family_access: no_link' using errcode = '42501'; end if;
  if l.requested_by <> p_actor_id then raise exception 'family_access: only the person who asked may cancel' using errcode = '42501'; end if;
  perform private.family_require(p_tenant_id, p_actor_id, l.student_id, 'attendance');
  if l.status = 'cancelled' then return private.family_leave_json(l) || jsonb_build_object('replayed', true); end if;
  if l.status <> 'pending' then raise exception 'a decided request cannot be cancelled' using errcode = 'P0409'; end if;
  update public.student_leave_requests set status = 'cancelled', updated_at = now() where id = l.id returning * into l;
  perform private.library_audit(p_tenant_id, p_actor_id, 'parent', 'family.leave.cancel', 'student_leave_request', l.id::text, jsonb_build_object('student_id', l.student_id));
  return private.family_leave_json(l) || jsonb_build_object('replayed', false);
end $$;

-- The school's side: the office (within their campus scope), or the class teacher of that child's section.
create function private.family_staff_may_review(p_tenant uuid, p_user uuid, p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_campus uuid; f record;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active';
  if v_role is null then return false; end if;
  select p.campus_id into v_campus from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_to is null;
  if v_role in ('super_admin', 'principal', 'admin_staff') then return private.campus_allows_user(p_tenant, p_user, v_campus); end if;
  if v_role = 'teacher' then
    select * into f from private.family_section(p_tenant, p_student);
    return f.section_id is not null and exists (select 1 from public.teacher_assignments ta join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
      where ta.tenant_id = p_tenant and sp.user_id = p_user and ta.academic_session_id = f.session_id and ta.section_id = f.section_id and ta.is_class_teacher);
  end if;
  return false;
end $$;
revoke all on function private.family_staff_may_review(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.family_staff_may_review(uuid, uuid, uuid) to service_role;

create function public.family_leave_review_list_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default 'pending', p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_status is not null and p_status not in ('pending', 'approved', 'rejected', 'cancelled') then raise exception 'unknown status' using errcode = '22023'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(x.j order by x.from_date, x.created_at) from (
    select l.from_date, l.created_at, private.family_leave_json(l) || jsonb_build_object('student_name', s.full_name, 'admission_no', s.admission_no, 'class_label', s.class_label, 'section', s.section) as j
      from public.student_leave_requests l join public.students s on s.tenant_id = l.tenant_id and s.id = l.student_id
     where l.tenant_id = p_tenant_id and (p_status is null or l.status = p_status) and private.family_staff_may_review(p_tenant_id, p_actor_id, l.student_id)
     order by l.from_date, l.created_at limit greatest(least(coalesce(p_limit, 50), 200), 1)) x), '[]'::jsonb));
end $$;

create function public.family_leave_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.student_leave_requests; v_role text; v_campus uuid; v_name text;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'decision must be approved or rejected' using errcode = '22023'; end if;
  select * into l from public.student_leave_requests where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  if not private.family_staff_may_review(p_tenant_id, p_actor_id, l.student_id) then raise exception 'family_access: not_reviewer' using errcode = '42501'; end if;
  select p.campus_id into v_campus from public.student_campus_placements p where p.tenant_id = p_tenant_id and p.student_id = l.student_id and p.valid_to is null;
  if v_campus is not null and exists (select 1 from public.campuses c where c.id = v_campus and c.status = 'suspended') then raise exception 'campus_suspended' using errcode = 'P0409'; end if;
  if l.status = p_decision then return private.family_leave_json(l) || jsonb_build_object('replayed', true); end if;
  if l.status <> 'pending' then raise exception 'this request is already %', l.status using errcode = 'P0409'; end if;
  if p_note is not null and length(p_note) > 500 then raise exception 'the note is too long' using errcode = '22023'; end if;
  update public.student_leave_requests set status = p_decision, decided_by = p_actor_id, decided_at = now(), decision_note = nullif(btrim(p_note), ''), updated_at = now() where id = l.id returning * into l;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  select s.full_name into v_name from public.students s where s.tenant_id = p_tenant_id and s.id = l.student_id;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'family.leave.' || p_decision, 'student_leave_request', l.id::text, jsonb_build_object('student_id', l.student_id));
  -- Tell the person who asked, if the school still lets them see this child.
  if private.family_ok(p_tenant_id, l.requested_by, l.student_id, 'attendance') then
    perform private.notify(p_tenant_id, l.requested_by, 'attendance', 'Leave ' || p_decision || ' for ' || coalesce(v_name, 'your child'),
      'Leave from ' || l.from_date || ' to ' || l.to_date || ' was ' || p_decision || '.' || coalesce(' ' || l.decision_note, ''), '/portal/parent/leave');
  end if;
  return private.family_leave_json(l) || jsonb_build_object('replayed', false);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Privileges: the application's service role only (the application resolves the person from the session)
-- ---------------------------------------------------------------------------
revoke all on function public.family_children_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.family_children_v1(uuid, uuid) to service_role;
revoke all on function public.family_authorize_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.family_authorize_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.family_timetable_v1(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.family_timetable_v1(uuid, uuid, uuid, date) to service_role;
revoke all on function public.family_exams_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.family_exams_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.family_overview_v1(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.family_overview_v1(uuid, uuid, uuid, date) to service_role;
revoke all on function public.family_leave_create_v1(uuid, uuid, uuid, date, date, text, text) from public, anon, authenticated;
grant execute on function public.family_leave_create_v1(uuid, uuid, uuid, date, date, text, text) to service_role;
revoke all on function public.family_leave_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.family_leave_list_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.family_leave_cancel_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.family_leave_cancel_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.family_leave_review_list_v1(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.family_leave_review_list_v1(uuid, uuid, text, integer) to service_role;
revoke all on function public.family_leave_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.family_leave_decide_v1(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. The existing parent reads honour the same rule (category by category), so a custody restriction or a revoked link
--    reaches the dashboard, attendance, fees and transport and not only the new screens.
--    These are the original functions, changed only where they chose the children.
-- ---------------------------------------------------------------------------
drop function public.sis_children_for_user(uuid, uuid);
create function public.sis_children_for_user(p_tenant_id uuid, p_user_id uuid, p_category text default 'basic')
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(public.sis_get_student(p_tenant_id, x.student_id, false) order by x.student_id), '[]'::jsonb)
    from (select distinct sg.student_id
            from public.guardians g
            join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
           where g.tenant_id = p_tenant_id and g.user_id = p_user_id
             and private.family_ok(p_tenant_id, p_user_id, sg.student_id, p_category)) x;
$$;
revoke all on function public.sis_children_for_user(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.sis_children_for_user(uuid, uuid, text) to service_role;

-- The ids a person may see for a kind of information: a student's own, or a guardian's allowed children. For the services that filter their own rows.
create function public.family_student_ids_v1(p_tenant_id uuid, p_actor_id uuid, p_category text default 'basic') returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_category <> all (private.family_categories()) then raise exception 'unknown category' using errcode = '22023'; end if;
  return coalesce((select array_agg(s.id order by s.id) from public.students s
    where s.tenant_id = p_tenant_id and s.erased_at is null and private.family_ok(p_tenant_id, p_actor_id, s.id, p_category)
      and (s.user_id = p_actor_id or exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                                              where sg.tenant_id = s.tenant_id and sg.student_id = s.id and g.user_id = p_actor_id))), '{}'::uuid[]);
end $$;
revoke all on function public.family_student_ids_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.family_student_ids_v1(uuid, uuid, text) to service_role;

create or replace function public.attendance_my_summary(p_tenant_id uuid, p_user_id uuid, p_kind text, p_month text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_from date := (p_month || '-01')::date; v_to date; v_ids uuid[];
begin
  v_to := (v_from + interval '1 month')::date;
  if p_kind = 'parent' then
    select array_agg(distinct sg.student_id) into v_ids from public.guardians g
      join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant_id and g.user_id = p_user_id
         and private.family_ok(p_tenant_id, p_user_id, sg.student_id, 'attendance');
  elsif p_kind = 'student' then
    select array_agg(s.id) into v_ids from public.students s where s.tenant_id = p_tenant_id and s.user_id = p_user_id;
  else
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'student_id', st.id, 'full_name', st.full_name, 'month', p_month,
      'summary', (select jsonb_build_object('present', count(*) filter (where r.status = 'present'), 'late', count(*) filter (where r.status = 'late'),
                    'half_day', count(*) filter (where r.status = 'half_day'), 'absent', count(*) filter (where r.status = 'absent'), 'excused', count(*) filter (where r.status = 'excused'),
                    'attendance_pct', case when count(*) filter (where r.status <> 'excused') > 0
                       then round(100.0 * (count(*) filter (where r.status in ('present', 'late')) + 0.5 * count(*) filter (where r.status = 'half_day')) / count(*) filter (where r.status <> 'excused'), 1) end)
                   from public.attendance_sessions s join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id and r.student_id = st.id
                  where s.tenant_id = p_tenant_id and s.mode = 'daily' and s.attendance_date >= v_from and s.attendance_date < v_to and s.status in ('submitted', 'locked')),
      'days', coalesce((select jsonb_agg(jsonb_build_object('date', s.attendance_date, 'status', r.status, 'arrival_time', r.arrival_time, 'remarks', r.remarks) order by s.attendance_date)
                   from public.attendance_sessions s join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id and r.student_id = st.id
                  where s.tenant_id = p_tenant_id and s.mode = 'daily' and s.attendance_date >= v_from and s.attendance_date < v_to and s.status in ('submitted', 'locked')), '[]'::jsonb)
    ) order by st.full_name) from public.students st where st.tenant_id = p_tenant_id and st.id = any (coalesce(v_ids, '{}'::uuid[]))), '[]'::jsonb);
end $$;

create or replace function public.portal_parent(p_tenant_id uuid, p_user_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_children uuid[]; v_guardians uuid[]; v_now timestamptz := coalesce(p_now, now()); v_session uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
begin
  select array_agg(distinct sg.student_id), array_agg(distinct g.id) into v_children, v_guardians from public.guardians g
    join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant_id and g.user_id = p_user_id
    and private.family_ok(p_tenant_id, p_user_id, sg.student_id, 'basic');
  return jsonb_build_object(
    'children', coalesce((select jsonb_agg((jsonb_build_object(
        'student_id', st.id, 'full_name', st.full_name, 'class', st.class_label, 'section', st.section,
        'latest_attendance', (select jsonb_build_object('date', s.attendance_date, 'status', r.status) from public.student_attendance_records r
              join public.attendance_sessions s on s.tenant_id = r.tenant_id and s.id = r.attendance_session_id and s.mode = 'daily' and s.status in ('submitted', 'locked')
             where r.tenant_id = st.tenant_id and r.student_id = st.id order by s.attendance_date desc limit 1),
        'pending_homework', (select count(*) from public.homework_assignments ha join public.student_enrollments e on e.tenant_id = ha.tenant_id and e.section_id = ha.section_id
               and e.academic_session_id = ha.academic_session_id and e.student_id = st.id and e.enrollment_status not in ('transferred', 'withdrawn')
             where ha.tenant_id = st.tenant_id and ha.status = 'published' and ha.due_at > v_now
               and not exists (select 1 from public.homework_submissions hs where hs.tenant_id = ha.tenant_id and hs.assignment_id = ha.id and hs.student_id = st.id)),
        'latest_report_card', (select jsonb_build_object('id', rc.id, 'exam_term_id', rc.exam_term_id, 'overall_pct', rc.overall_pct, 'overall_grade', rc.overall_grade, 'result_status', rc.result_status, 'published_at', rc.published_at)
             from public.report_cards rc where rc.tenant_id = st.tenant_id and rc.student_id = st.id and rc.status = 'published' order by rc.published_at desc nulls last limit 1)
      ) - array_remove(array[case when not private.family_ok(p_tenant_id, p_user_id, st.id, 'attendance') then 'latest_attendance' end,
          case when not private.family_ok(p_tenant_id, p_user_id, st.id, 'homework') then 'pending_homework' end,
          case when not private.family_ok(p_tenant_id, p_user_id, st.id, 'report_cards') then 'latest_report_card' end]::text[], null)) order by st.full_name) from public.students st where st.tenant_id = p_tenant_id and st.id = any (coalesce(v_children, '{}')) and st.erased_at is null), '[]'::jsonb),
    'recent_announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'priority', a.priority, 'requires_acknowledgement', a.requires_acknowledgement, 'publish_at', a.publish_at,
              'acknowledged', exists (select 1 from public.announcement_receipts r where r.tenant_id = a.tenant_id and r.announcement_id = a.id and r.user_id = p_user_id and r.acknowledged_at is not null)))
        from (select * from public.school_announcements where tenant_id = p_tenant_id and status = 'published' and publish_at <= now() and (expires_at is null or expires_at > now())
                 and ('all' = any (audience_roles) or 'parent' = any (audience_roles)) order by is_pinned desc, publish_at desc limit 5) a), '[]'::jsonb),
    'unacknowledged_announcements', (select count(*) from public.school_announcements a where a.tenant_id = p_tenant_id and a.status = 'published' and a.publish_at <= now()
        and (a.expires_at is null or a.expires_at > now()) and a.requires_acknowledgement and ('all' = any (a.audience_roles) or 'parent' = any (a.audience_roles))
        and not exists (select 1 from public.announcement_receipts r where r.tenant_id = a.tenant_id and r.announcement_id = a.id and r.user_id = p_user_id and r.acknowledged_at is not null)),
    'unread_messages', (select count(*) from public.pt_messages m join public.pt_conversations cv on cv.tenant_id = m.tenant_id and cv.id = m.conversation_id
        where m.tenant_id = p_tenant_id and cv.guardian_id = any (coalesce(v_guardians, '{}')) and m.sender_role <> 'parent' and m.read_at is null),
    'unread_notifications', (select count(*) from public.in_app_notifications where tenant_id = p_tenant_id and user_id = p_user_id and not is_read));
end $$;

create or replace function public.transport_parent_summary(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_children jsonb;
  v_events jsonb;
  v_notices jsonb;
begin
  if not exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text = 'parent'
  ) then raise exception 'forbidden' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id', s.id, 'student_name', s.full_name, 'class_name', s.class_label, 'admission_no', s.admission_no,
    'assignment', case when a.id is null then null else jsonb_build_object(
      'id', a.id, 'route_id', a.route_id, 'route_code', r.route_code, 'route_name', r.name,
      'vehicle_reg_no', v.reg_no, 'pickup_stop_id', a.pickup_stop_id, 'pickup_stop_name', ps.name,
      'drop_stop_id', a.drop_stop_id, 'drop_stop_name', ds.name, 'effective_from', a.effective_from
    ) end,
    'route', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'route_code', r.route_code, 'name', r.name, 'vehicle_reg_no', v.reg_no,
      'stops', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', st.id, 'stop_order', st.stop_order, 'name', st.name, 'landmark', st.landmark,
          'scheduled_pickup_time', st.scheduled_pickup_time, 'scheduled_drop_time', st.scheduled_drop_time
        ) order by st.stop_order)
        from public.transport_stops st where st.tenant_id = r.tenant_id and st.route_id = r.id
      ), '[]'::jsonb),
      'trip', (
        select jsonb_build_object(
          'id', t.id, 'direction', t.direction, 'status', t.status, 'trip_date', t.trip_date,
          'last_stop_id', t.last_stop_id, 'last_ping_at', t.last_ping_at, 'delay_minutes', t.delay_minutes,
          'freshness_note', t.freshness_note
        )
        from public.transport_trips t
        where t.tenant_id = r.tenant_id and t.route_id = r.id and t.status in ('scheduled', 'in_progress')
        order by t.started_at desc nulls last limit 1
      )
    ) end,
    'latest_event', case when a.id is null then null else (
      select jsonb_build_object(
        'id', e.id, 'event_type', e.event_type, 'recorded_at', e.recorded_at,
        'stop_name', es.name, 'trip_id', e.trip_id
      )
      from public.transport_boarding_events e
      join public.transport_trips t
        on t.tenant_id = e.tenant_id and t.id = e.trip_id and t.route_id = a.route_id
      left join public.transport_stops es
        on es.tenant_id = e.tenant_id and es.id = e.stop_id
      where e.tenant_id = s.tenant_id and e.student_id = s.id
      order by e.recorded_at desc limit 1
    ) end
  ) order by s.full_name), '[]'::jsonb) into v_children
  from public.guardians g
  join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
  join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id
  left join lateral (
    select a0.* from public.student_transport_assignments a0
    where a0.tenant_id = s.tenant_id and a0.student_id = s.id and a0.status = 'active'
      and a0.effective_from <= current_date and (a0.effective_to is null or a0.effective_to >= current_date)
    order by a0.created_at desc limit 1
  ) a on true
  left join public.transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
  left join public.transport_vehicles v on v.tenant_id = r.tenant_id and v.id = r.vehicle_id
  left join public.transport_stops ps on ps.tenant_id = a.tenant_id and ps.id = a.pickup_stop_id
  left join public.transport_stops ds on ds.tenant_id = a.tenant_id and ds.id = a.drop_stop_id
  where g.tenant_id = p_tenant_id and g.user_id = p_actor and s.erased_at is null
    and private.family_ok(g.tenant_id, g.user_id, s.id, 'transport');

  select coalesce(jsonb_agg(to_jsonb(e) - 'tenant_id' order by e.recorded_at desc), '[]'::jsonb) into v_events
  from public.transport_boarding_events e
  join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id and s.erased_at is null
  join public.student_guardians sg on sg.tenant_id = e.tenant_id and sg.student_id = e.student_id
  join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
  join public.student_transport_assignments a
    on a.tenant_id = e.tenant_id and a.student_id = e.student_id
  join public.transport_trips t
    on t.tenant_id = e.tenant_id and t.id = e.trip_id and t.route_id = a.route_id
  where e.tenant_id = p_tenant_id and g.user_id = p_actor and private.family_ok(e.tenant_id, g.user_id, e.student_id, 'transport')
    and a.status = 'active' and a.effective_from <= current_date
    and (a.effective_to is null or a.effective_to >= current_date);

  select coalesce(jsonb_agg(to_jsonb(n) - 'tenant_id' order by n.created_at desc), '[]'::jsonb) into v_notices
  from public.transport_notices n
  where n.tenant_id = p_tenant_id and n.expires_at > now()
    and (
      n.route_id is null
      or exists (
        select 1 from public.student_transport_assignments a
        join public.student_guardians sg on sg.tenant_id = a.tenant_id and sg.student_id = a.student_id
        join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
        where a.tenant_id = n.tenant_id and a.route_id = n.route_id and g.user_id = p_actor
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
      )
    )
    and (
      n.route_id is not null or exists (
        select 1 from public.student_transport_assignments a
        join public.student_guardians sg on sg.tenant_id = a.tenant_id and sg.student_id = a.student_id
        join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
        where a.tenant_id = n.tenant_id and g.user_id = p_actor
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
      )
    );

  return jsonb_build_object('children', v_children, 'boarding_events', v_events, 'notices', v_notices);
end $$;
