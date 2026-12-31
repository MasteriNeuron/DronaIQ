-- Module 20: Teacher portal.
-- One database rule for "which classes, students and campuses may this teacher work with", shared by the new teacher
-- screens and by the existing homework and marks-entry services (which only checked the section, not the subject).
-- Also adds the missing lesson-plan workflow. Nothing here replaces another module's table or function.

-- ---------------------------------------------------------------------------
-- 1. The rule
-- ---------------------------------------------------------------------------
-- The teacher's staff profile, only while the login is an active teacher membership and the profile is not exited.
create function private.teacher_staff(p_tenant uuid, p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select sp.id from public.staff_profiles sp
   where sp.tenant_id = p_tenant and sp.user_id = p_user and sp.status <> 'exited'
     and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.role::text = 'teacher')
   limit 1
$$;
revoke all on function private.teacher_staff(uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_staff(uuid, uuid) to service_role;

create function private.teacher_require(p_tenant uuid, p_user uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.teacher_staff(p_tenant, p_user);
begin
  if v is null then raise exception 'teacher_access: not_teacher' using errcode = '42501'; end if;
  return v;
end $$;
revoke all on function private.teacher_require(uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_require(uuid, uuid) to service_role;

create function private.teacher_active_session(p_tenant uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.academic_sessions where tenant_id = p_tenant and is_active limit 1
$$;
revoke all on function private.teacher_active_session(uuid) from public, anon, authenticated;
grant execute on function private.teacher_active_session(uuid) to service_role;

-- May this teacher work with this section (and, when given, this subject) in this session?
-- An assignment with no subject (the class teacher, or an older all-subjects row) covers every subject of the section;
-- an assignment for one subject covers only that subject.
create function private.teacher_may_teach(p_tenant uuid, p_user uuid, p_session uuid, p_section uuid, p_subject uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_assignments ta
    where ta.tenant_id = p_tenant and ta.staff_id = private.teacher_staff(p_tenant, p_user)
      and ta.academic_session_id = p_session and ta.section_id = p_section
      and (p_subject is null or ta.subject_id is null or ta.subject_id = p_subject))
$$;
revoke all on function private.teacher_may_teach(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_may_teach(uuid, uuid, uuid, uuid, uuid) to service_role;

create function private.teacher_is_class_teacher(p_tenant uuid, p_user uuid, p_session uuid, p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teacher_assignments ta
    where ta.tenant_id = p_tenant and ta.staff_id = private.teacher_staff(p_tenant, p_user) and ta.academic_session_id = p_session and ta.section_id = p_section and ta.is_class_teacher)
$$;
revoke all on function private.teacher_is_class_teacher(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_is_class_teacher(uuid, uuid, uuid, uuid) to service_role;

-- A student's campus must be one this teacher works at (Module 28). No placement counts as "no campus": school-wide teachers only.
create function private.teacher_campus_ok(p_tenant uuid, p_user uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.campus_allows_user(p_tenant, p_user, (select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_to is null limit 1))
$$;
revoke all on function private.teacher_campus_ok(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_campus_ok(uuid, uuid, uuid) to service_role;

-- A student this teacher may see: enrolled this session in a section the teacher teaches, at a campus the teacher works at.
create function private.teacher_sees_student(p_tenant uuid, p_user uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.student_enrollments e
    where e.tenant_id = p_tenant and e.student_id = p_student and e.academic_session_id = private.teacher_active_session(p_tenant)
      and e.enrollment_status not in ('transferred', 'withdrawn')
      and private.teacher_may_teach(p_tenant, p_user, e.academic_session_id, e.section_id, null))
    and private.teacher_campus_ok(p_tenant, p_user, p_student)
$$;
revoke all on function private.teacher_sees_student(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.teacher_sees_student(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Classes, roster, student record, timetable, marks progress
-- ---------------------------------------------------------------------------
create function public.teacher_classes_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); v_session uuid := private.teacher_active_session(p_tenant_id);
begin
  return jsonb_build_object('session_id', v_session, 'items', coalesce((select jsonb_agg(to_jsonb(y) order by y.label) from (
    select sec.id as section_id, c.id as class_id, c.name || ' ' || sec.name as label, sec.room_label, bool_or(ta.is_class_teacher) as is_class_teacher,
           coalesce(jsonb_agg(distinct jsonb_build_object('subject_id', sub.id, 'name', sub.name)) filter (where sub.id is not null), '[]'::jsonb) as subjects,
           (select count(*) from public.student_enrollments e join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id and s.erased_at is null
             where e.tenant_id = p_tenant_id and e.section_id = sec.id and e.academic_session_id = v_session and e.enrollment_status not in ('transferred', 'withdrawn')
               and private.teacher_campus_ok(p_tenant_id, p_actor_id, e.student_id)) as student_count
      from public.teacher_assignments ta
      join public.sections sec on sec.tenant_id = ta.tenant_id and sec.id = ta.section_id
      join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
      left join public.subjects sub on sub.tenant_id = ta.tenant_id and sub.id = ta.subject_id
     where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff and ta.academic_session_id = v_session
     group by sec.id, c.id, c.name, sec.name, sec.room_label) y), '[]'::jsonb));
end $$;

create function public.teacher_roster_v1(p_tenant_id uuid, p_actor_id uuid, p_section_id uuid, p_on date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_session uuid := private.teacher_active_session(p_tenant_id); v_day date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date); v_ct boolean;
begin
  perform private.teacher_require(p_tenant_id, p_actor_id);
  if not private.teacher_may_teach(p_tenant_id, p_actor_id, v_session, p_section_id, null) then raise exception 'teacher_access: not_your_class' using errcode = '42501'; end if;
  v_ct := private.teacher_is_class_teacher(p_tenant_id, p_actor_id, v_session, p_section_id);
  return jsonb_build_object('section_id', p_section_id, 'date', v_day, 'is_class_teacher', v_ct, 'items', coalesce((select jsonb_agg(to_jsonb(r) order by r.roll_no nulls last, r.full_name) from (
    select s.id as student_id, s.full_name, s.admission_no, e.roll_no,
           -- the day's roll call, if it has been taken
           (select a.status from public.student_attendance_records a join public.attendance_sessions x on x.tenant_id = a.tenant_id and x.id = a.attendance_session_id
             where a.tenant_id = p_tenant_id and a.student_id = s.id and x.section_id = p_section_id and x.attendance_date = v_day and x.mode = 'daily' limit 1) as attendance_today,
           exists (select 1 from public.student_leave_requests l where l.tenant_id = p_tenant_id and l.student_id = s.id and l.status = 'approved' and v_day between l.from_date and l.to_date) as on_approved_leave,
           case when v_ct then s.guardian_name end as guardian_name, case when v_ct then s.guardian_phone end as guardian_phone
      from public.student_enrollments e join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id and s.erased_at is null
     where e.tenant_id = p_tenant_id and e.section_id = p_section_id and e.academic_session_id = v_session and e.enrollment_status not in ('transferred', 'withdrawn')
       and private.teacher_campus_ok(p_tenant_id, p_actor_id, s.id)) r), '[]'::jsonb));
end $$;

create function public.teacher_student_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_session uuid := private.teacher_active_session(p_tenant_id); e record; s record; v_ct boolean; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform private.teacher_require(p_tenant_id, p_actor_id);
  if not private.teacher_sees_student(p_tenant_id, p_actor_id, p_student_id) then raise exception 'teacher_access: not_your_student' using errcode = '42501'; end if;
  select * into s from public.students where tenant_id = p_tenant_id and id = p_student_id and erased_at is null;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  select e2.* into e from public.student_enrollments e2 where e2.tenant_id = p_tenant_id and e2.student_id = p_student_id and e2.academic_session_id = v_session and e2.enrollment_status not in ('transferred', 'withdrawn') limit 1;
  v_ct := private.teacher_is_class_teacher(p_tenant_id, p_actor_id, v_session, e.section_id);
  -- Basic record only: no fee, medical or custody data. Contact details are for the class teacher.
  return jsonb_build_object(
    'student', jsonb_build_object('student_id', s.id, 'full_name', s.full_name, 'admission_no', s.admission_no, 'class_label', s.class_label, 'section', s.section, 'roll_no', e.roll_no, 'section_id', e.section_id,
                                  'guardian_name', case when v_ct then s.guardian_name end, 'guardian_phone', case when v_ct then s.guardian_phone end),
    'is_class_teacher', v_ct,
    'attendance_30d', (select jsonb_build_object('present', count(*) filter (where a.status in ('present', 'late', 'half_day')), 'absent', count(*) filter (where a.status = 'absent'), 'excused', count(*) filter (where a.status = 'excused'), 'marked', count(*))
        from public.student_attendance_records a join public.attendance_sessions x on x.tenant_id = a.tenant_id and x.id = a.attendance_session_id
       where a.tenant_id = p_tenant_id and a.student_id = p_student_id and x.mode = 'daily' and x.attendance_date > v_today - 30 and x.attendance_date <= v_today),
    -- Marks: a class teacher sees every subject of the class; a subject teacher only their own subjects.
    'marks', coalesce((select jsonb_agg(jsonb_build_object('term', t.name, 'subject', sub.name, 'theory', m.theory_marks, 'internal', m.internal_marks, 'total', m.total_marks, 'grade', m.grade, 'flag', m.attendance_flag) order by t.starts_on nulls last, sub.name)
        from public.exam_marks m join public.exam_schedules xs on xs.tenant_id = m.tenant_id and xs.id = m.exam_schedule_id
        join public.exam_terms t on t.tenant_id = xs.tenant_id and t.id = xs.exam_term_id and t.academic_session_id = v_session
        join public.subjects sub on sub.tenant_id = xs.tenant_id and sub.id = xs.subject_id
       where m.tenant_id = p_tenant_id and m.student_id = p_student_id and (v_ct or private.teacher_may_teach(p_tenant_id, p_actor_id, v_session, m.section_id, xs.subject_id))), '[]'::jsonb),
    'open_leave', coalesce((select jsonb_agg(jsonb_build_object('from_date', l.from_date, 'to_date', l.to_date, 'status', l.status, 'reason', l.reason) order by l.from_date)
        from public.student_leave_requests l where l.tenant_id = p_tenant_id and l.student_id = p_student_id and l.status in ('pending', 'approved') and l.to_date >= v_today), '[]'::jsonb));
end $$;

-- The teacher's own week, with the periods they cover for someone else and the ones someone covers for them.
create function public.teacher_timetable_v1(p_tenant_id uuid, p_actor_id uuid, p_on date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); v_session uuid := private.teacher_active_session(p_tenant_id);
        v_day date := coalesce(p_on, (now() at time zone 'Asia/Kolkata')::date); v_mon date; v_sun date;
begin
  v_mon := v_day - (extract(isodow from v_day)::int - 1); v_sun := v_mon + 6;
  return jsonb_build_object('date', v_day, 'week_start', v_mon,
    'periods', coalesce((select b.periods_json from public.bell_schedules b where b.tenant_id = p_tenant_id and b.is_active order by b.wing_id nulls first, b.created_at limit 1), '[]'::jsonb),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('slot_id', t.id, 'day_of_week', t.day_of_week, 'period_no', t.period_no, 'section_id', t.section_id, 'section', c.name || ' ' || sec.name, 'subject', sub.name, 'room', coalesce(t.room_label, sec.room_label)) order by t.day_of_week, t.period_no)
        from public.timetable_slots t join public.sections sec on sec.tenant_id = t.tenant_id and sec.id = t.section_id join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
        join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
       where t.tenant_id = p_tenant_id and t.academic_session_id = v_session and t.staff_id = v_staff and t.is_active), '[]'::jsonb),
    'cover_given', coalesce((select jsonb_agg(jsonb_build_object('date', s.substitution_date, 'day_of_week', t.day_of_week, 'period_no', t.period_no, 'section', c.name || ' ' || sec.name, 'subject', sub.name) order by s.substitution_date, t.period_no)
        from public.teacher_substitutions s join public.timetable_slots t on t.tenant_id = s.tenant_id and t.id = s.timetable_slot_id
        join public.sections sec on sec.tenant_id = t.tenant_id and sec.id = t.section_id join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id join public.subjects sub on sub.tenant_id = t.tenant_id and sub.id = t.subject_id
       where s.tenant_id = p_tenant_id and s.substitute_staff_id = v_staff and s.status <> 'cancelled' and s.substitution_date between v_mon and v_sun), '[]'::jsonb),
    'covered_by_other', coalesce((select jsonb_agg(jsonb_build_object('date', s.substitution_date, 'period_no', t.period_no, 'substitute', sp.full_name) order by s.substitution_date, t.period_no)
        from public.teacher_substitutions s join public.timetable_slots t on t.tenant_id = s.tenant_id and t.id = s.timetable_slot_id
        join public.staff_profiles sp on sp.tenant_id = s.tenant_id and sp.id = s.substitute_staff_id
       where s.tenant_id = p_tenant_id and s.absent_staff_id = v_staff and s.status <> 'cancelled' and s.substitution_date between v_mon and v_sun), '[]'::jsonb));
end $$;

-- Marks-entry progress for the subjects and sections this teacher teaches.
create function public.teacher_marks_status_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); v_session uuid := private.teacher_active_session(p_tenant_id);
begin
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(z) order by z.exam_date nulls last, z.term, z.label) from (
    select xs.id as exam_schedule_id, t.id as exam_term_id, t.name as term, t.status as term_status, sub.name as subject, xs.exam_date, sec.id as section_id, c.name || ' ' || sec.name as label,
           xs.max_theory_marks + xs.max_internal_marks as max_marks,
           (select count(*) from public.student_enrollments e where e.tenant_id = p_tenant_id and e.section_id = sec.id and e.academic_session_id = v_session and e.enrollment_status not in ('transferred', 'withdrawn')) as students,
           (select count(*) from public.exam_marks m where m.tenant_id = p_tenant_id and m.exam_schedule_id = xs.id and m.section_id = sec.id) as entered,
           (select count(*) from public.exam_marks m where m.tenant_id = p_tenant_id and m.exam_schedule_id = xs.id and m.section_id = sec.id and m.is_locked) as locked
      from public.exam_schedules xs join public.exam_terms t on t.tenant_id = xs.tenant_id and t.id = xs.exam_term_id and t.academic_session_id = v_session and t.status in ('scheduled', 'marks_entry', 'moderated')
      join public.subjects sub on sub.tenant_id = xs.tenant_id and sub.id = xs.subject_id
      join public.sections sec on sec.tenant_id = xs.tenant_id and sec.class_id = xs.class_id
      join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
     where xs.tenant_id = p_tenant_id and private.teacher_may_teach(p_tenant_id, p_actor_id, v_session, sec.id, xs.subject_id)) z), '[]'::jsonb));
end $$;

-- Used by the homework and marks-entry services before they write. Answers only yes or no.
create function public.teacher_authorize_v1(p_tenant_id uuid, p_actor_id uuid, p_session_id uuid, p_section_id uuid, p_subject_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('allowed', private.teacher_staff(p_tenant_id, p_actor_id) is not null and private.teacher_may_teach(p_tenant_id, p_actor_id, p_session_id, p_section_id, p_subject_id))
$$;

-- Which of these students may this teacher NOT work with (not in their sections, or at a campus they do not work at)? Used before marks are saved.
create function public.teacher_blocked_students_v1(p_tenant_id uuid, p_actor_id uuid, p_student_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(coalesce(p_student_ids, '{}'::uuid[])) as x
   where private.teacher_staff(p_tenant_id, p_actor_id) is null or not private.teacher_sees_student(p_tenant_id, p_actor_id, x)
$$;

-- ---------------------------------------------------------------------------
-- 3. Lesson plans (new: no module had them)
-- ---------------------------------------------------------------------------
create table public.lesson_plans (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  section_id          uuid not null,
  subject_id          uuid not null,
  staff_id            uuid not null,
  plan_date           date not null,
  period_no           smallint check (period_no is null or period_no between 1 and 12),
  title               text not null,
  objectives          text not null,
  activities          text,
  resources           text,
  homework_note       text,
  status              text not null default 'draft',
  version             integer not null default 1,
  submitted_at        timestamptz,
  reviewed_by         uuid references auth.users(id) on delete set null,
  reviewed_at         timestamptz,
  review_note         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint lesson_plans_status check (status in ('draft', 'submitted', 'approved', 'returned')),
  constraint lesson_plans_title check (length(btrim(title)) between 3 and 200),
  constraint lesson_plans_objectives check (length(btrim(objectives)) between 3 and 4000),
  constraint lesson_plans_text_len check (coalesce(length(activities), 0) <= 8000 and coalesce(length(resources), 0) <= 4000 and coalesce(length(homework_note), 0) <= 2000 and coalesce(length(review_note), 0) <= 1000),
  constraint lesson_plans_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade
);
create index lesson_plans_staff_idx on public.lesson_plans (tenant_id, staff_id, plan_date desc);
create index lesson_plans_review_idx on public.lesson_plans (tenant_id, status, plan_date) where status = 'submitted';

alter table public.lesson_plans enable row level security;
alter table public.lesson_plans force row level security;
revoke all on public.lesson_plans from public, anon, authenticated, service_role;
grant select on public.lesson_plans to authenticated;
grant select, insert, update, delete on public.lesson_plans to service_role;

create policy lesson_plans_select_own on public.lesson_plans for select to authenticated
  using (private.is_tenant_member(tenant_id) and staff_id in (select sp.id from public.staff_profiles sp where sp.tenant_id = lesson_plans.tenant_id and sp.user_id = (select auth.uid())));
create policy lesson_plans_select_office on public.lesson_plans for select to authenticated
  using (private.is_tenant_member(tenant_id) and exists (select 1 from public.tenant_memberships m where m.tenant_id = lesson_plans.tenant_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff')));

create function private.lesson_plan_json(l public.lesson_plans) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'section_id', l.section_id, 'subject_id', l.subject_id, 'plan_date', l.plan_date, 'period_no', l.period_no, 'title', l.title, 'objectives', l.objectives,
    'activities', l.activities, 'resources', l.resources, 'homework_note', l.homework_note, 'status', l.status, 'version', l.version, 'submitted_at', l.submitted_at, 'reviewed_at', l.reviewed_at, 'review_note', l.review_note, 'updated_at', l.updated_at)
$$;

-- May this office user review plans of this section? A school-wide office may; a campus-scoped one needs a student of the section at their campus.
create function private.lesson_plan_office_ok(p_tenant uuid, p_user uuid, p_section uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff') then return false; end if;
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' then return false; end if;
  return exists (select 1 from public.student_enrollments e join public.student_campus_placements p on p.tenant_id = e.tenant_id and p.student_id = e.student_id and p.valid_to is null
    where e.tenant_id = p_tenant and e.section_id = p_section and e.academic_session_id = private.teacher_active_session(p_tenant) and (v->'campus_ids') ? p.campus_id::text);
end $$;
revoke all on function private.lesson_plan_office_ok(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.lesson_plan_office_ok(uuid, uuid, uuid) to service_role;

create function public.teacher_lesson_plan_save_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_section_id uuid, p_subject_id uuid, p_plan_date date, p_period_no integer,
  p_title text, p_objectives text, p_activities text, p_resources text, p_homework_note text, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); v_session uuid := private.teacher_active_session(p_tenant_id); l public.lesson_plans;
begin
  if v_session is null then raise exception 'there is no active academic session' using errcode = '22023'; end if;
  if p_plan_date is null then raise exception 'choose the lesson date' using errcode = '22023'; end if;
  if p_plan_date < (now() at time zone 'Asia/Kolkata')::date - 30 or p_plan_date > (now() at time zone 'Asia/Kolkata')::date + 180 then raise exception 'the lesson date must be within the last 30 days and the next 6 months' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_title, ''))) < 3 then raise exception 'add a title' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_objectives, ''))) < 3 then raise exception 'add the learning objectives' using errcode = '22023'; end if;
  if p_period_no is not null and p_period_no not between 1 and 12 then raise exception 'period must be between 1 and 12' using errcode = '22023'; end if;
  -- Only a section AND subject this teacher teaches.
  if p_subject_id is null or not private.teacher_may_teach(p_tenant_id, p_actor_id, v_session, p_section_id, p_subject_id) then raise exception 'teacher_access: not_your_class' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.lesson_plans (tenant_id, academic_session_id, section_id, subject_id, staff_id, plan_date, period_no, title, objectives, activities, resources, homework_note)
    values (p_tenant_id, v_session, p_section_id, p_subject_id, v_staff, p_plan_date, p_period_no, btrim(p_title), btrim(p_objectives), nullif(btrim(p_activities), ''), nullif(btrim(p_resources), ''), nullif(btrim(p_homework_note), '')) returning * into l;
    perform private.library_audit(p_tenant_id, p_actor_id, 'teacher', 'teacher.lesson_plan.create', 'lesson_plan', l.id::text, jsonb_build_object('section_id', p_section_id, 'subject_id', p_subject_id));
    return private.lesson_plan_json(l);
  end if;
  select * into l from public.lesson_plans where tenant_id = p_tenant_id and id = p_id for update;
  if not found or l.staff_id <> v_staff then raise exception 'not found' using errcode = 'P0404'; end if;
  if l.status not in ('draft', 'returned') then raise exception 'a % lesson plan cannot be edited', l.status using errcode = 'P0409'; end if;
  if p_expected_version is not null and p_expected_version <> l.version then raise exception 'this plan was changed elsewhere; reload it' using errcode = 'P0409'; end if;
  update public.lesson_plans set section_id = p_section_id, subject_id = p_subject_id, plan_date = p_plan_date, period_no = p_period_no, title = btrim(p_title), objectives = btrim(p_objectives),
         activities = nullif(btrim(p_activities), ''), resources = nullif(btrim(p_resources), ''), homework_note = nullif(btrim(p_homework_note), ''), version = version + 1, updated_at = now()
   where id = l.id returning * into l;
  return private.lesson_plan_json(l);
end $$;

create function public.teacher_lesson_plan_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); l public.lesson_plans;
begin
  select * into l from public.lesson_plans where tenant_id = p_tenant_id and id = p_id for update;
  if not found or l.staff_id <> v_staff then raise exception 'not found' using errcode = 'P0404'; end if;
  if l.status = 'submitted' then return private.lesson_plan_json(l); end if;
  if l.status not in ('draft', 'returned') then raise exception 'a % lesson plan cannot be submitted', l.status using errcode = 'P0409'; end if;
  if not private.teacher_may_teach(p_tenant_id, p_actor_id, l.academic_session_id, l.section_id, l.subject_id) then raise exception 'teacher_access: not_your_class' using errcode = '42501'; end if;
  update public.lesson_plans set status = 'submitted', submitted_at = now(), review_note = null, version = version + 1, updated_at = now() where id = l.id returning * into l;
  perform private.library_audit(p_tenant_id, p_actor_id, 'teacher', 'teacher.lesson_plan.submit', 'lesson_plan', l.id::text, '{}'::jsonb);
  return private.lesson_plan_json(l);
end $$;

create function public.teacher_lesson_plan_delete_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id); l public.lesson_plans;
begin
  select * into l from public.lesson_plans where tenant_id = p_tenant_id and id = p_id for update;
  if not found or l.staff_id <> v_staff then raise exception 'not found' using errcode = 'P0404'; end if;
  if l.status <> 'draft' then raise exception 'only a draft can be deleted' using errcode = 'P0409'; end if;
  delete from public.lesson_plans where id = l.id;
  perform private.library_audit(p_tenant_id, p_actor_id, 'teacher', 'teacher.lesson_plan.delete', 'lesson_plan', l.id::text, '{}'::jsonb);
  return jsonb_build_object('deleted', true);
end $$;

create function public.teacher_lesson_plan_list_v1(p_tenant_id uuid, p_actor_id uuid, p_from date default null, p_to date default null, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff uuid := private.teacher_require(p_tenant_id, p_actor_id);
begin
  if p_status is not null and p_status not in ('draft', 'submitted', 'approved', 'returned') then raise exception 'unknown status' using errcode = '22023'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(x.j order by x.plan_date desc, x.created_at desc) from (
    select l.plan_date, l.created_at, private.lesson_plan_json(l) || jsonb_build_object('section', c.name || ' ' || sec.name, 'subject', sub.name) as j
      from public.lesson_plans l join public.sections sec on sec.tenant_id = l.tenant_id and sec.id = l.section_id join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
      join public.subjects sub on sub.tenant_id = l.tenant_id and sub.id = l.subject_id
     where l.tenant_id = p_tenant_id and l.staff_id = v_staff and (p_from is null or l.plan_date >= p_from) and (p_to is null or l.plan_date <= p_to) and (p_status is null or l.status = p_status)
     order by l.plan_date desc, l.created_at desc limit 200) x), '[]'::jsonb));
end $$;

create function public.lesson_plan_review_list_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default 'submitted') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_status not in ('submitted', 'approved', 'returned') then raise exception 'unknown status' using errcode = '22023'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(x.j order by x.plan_date, x.created_at) from (
    select l.plan_date, l.created_at, private.lesson_plan_json(l) || jsonb_build_object('section', c.name || ' ' || sec.name, 'subject', sub.name, 'teacher', sp.full_name) as j
      from public.lesson_plans l join public.sections sec on sec.tenant_id = l.tenant_id and sec.id = l.section_id join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
      join public.subjects sub on sub.tenant_id = l.tenant_id and sub.id = l.subject_id join public.staff_profiles sp on sp.tenant_id = l.tenant_id and sp.id = l.staff_id
     where l.tenant_id = p_tenant_id and l.status = p_status and private.lesson_plan_office_ok(p_tenant_id, p_actor_id, l.section_id)
     order by l.plan_date, l.created_at limit 200) x), '[]'::jsonb));
end $$;

create function public.lesson_plan_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lesson_plans; v_role text; v_user uuid;
begin
  if p_decision not in ('approved', 'returned') then raise exception 'decision must be approved or returned' using errcode = '22023'; end if;
  if p_note is not null and length(p_note) > 1000 then raise exception 'the note is too long' using errcode = '22023'; end if;
  if p_decision = 'returned' and length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'say what needs to change' using errcode = '22023'; end if;
  select * into l from public.lesson_plans where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'not found' using errcode = 'P0404'; end if;
  if not private.lesson_plan_office_ok(p_tenant_id, p_actor_id, l.section_id) then raise exception 'teacher_access: not_reviewer' using errcode = '42501'; end if;
  if l.status = p_decision then return private.lesson_plan_json(l); end if;
  if l.status <> 'submitted' then raise exception 'this plan is %', l.status using errcode = 'P0409'; end if;
  update public.lesson_plans set status = p_decision, reviewed_by = p_actor_id, reviewed_at = now(), review_note = nullif(btrim(p_note), ''), version = version + 1, updated_at = now() where id = l.id returning * into l;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  select sp.user_id into v_user from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = l.staff_id;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'lesson_plan.' || p_decision, 'lesson_plan', l.id::text, jsonb_build_object('section_id', l.section_id));
  perform private.notify(p_tenant_id, v_user, 'system', 'Lesson plan ' || p_decision, '"' || l.title || '" was ' || p_decision || '.' || coalesce(' ' || l.review_note, ''), '/portal/teacher/lesson-plans');
  return private.lesson_plan_json(l);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Privileges: the application's service role only
-- ---------------------------------------------------------------------------
revoke all on function public.teacher_classes_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_classes_v1(uuid, uuid) to service_role;
revoke all on function public.teacher_roster_v1(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.teacher_roster_v1(uuid, uuid, uuid, date) to service_role;
revoke all on function public.teacher_student_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_student_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.teacher_timetable_v1(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.teacher_timetable_v1(uuid, uuid, date) to service_role;
revoke all on function public.teacher_marks_status_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_marks_status_v1(uuid, uuid) to service_role;
revoke all on function public.teacher_authorize_v1(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_authorize_v1(uuid, uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.teacher_blocked_students_v1(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.teacher_blocked_students_v1(uuid, uuid, uuid[]) to service_role;
revoke all on function public.teacher_lesson_plan_save_v1(uuid, uuid, uuid, uuid, uuid, date, integer, text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.teacher_lesson_plan_save_v1(uuid, uuid, uuid, uuid, uuid, date, integer, text, text, text, text, text, integer) to service_role;
revoke all on function public.teacher_lesson_plan_submit_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_lesson_plan_submit_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.teacher_lesson_plan_delete_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.teacher_lesson_plan_delete_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.teacher_lesson_plan_list_v1(uuid, uuid, date, date, text) from public, anon, authenticated;
grant execute on function public.teacher_lesson_plan_list_v1(uuid, uuid, date, date, text) to service_role;
revoke all on function public.lesson_plan_review_list_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lesson_plan_review_list_v1(uuid, uuid, text) to service_role;
revoke all on function public.lesson_plan_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.lesson_plan_decide_v1(uuid, uuid, uuid, text, text) to service_role;
