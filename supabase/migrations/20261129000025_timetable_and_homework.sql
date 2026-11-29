-- DronaIQ MVP Parallel Backend Track 2 / 20261129000025
-- Conflict-Free Timetable & Smart Substitution Engine + Bilingual Homework & Assignments Hub.
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * Clients (authenticated) are SELECT-only at the table privilege level; all writes go through
--    service_role or SECURITY DEFINER RPCs with SET search_path = '' and REVOKE ALL FROM PUBLIC, anon, authenticated.

-- ===========================================================================
-- A. Bell Schedules, Weekly Timetable & Smart Substitutions
-- ===========================================================================

create table public.bell_schedules (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  wing_id      uuid,
  name         text not null,
  is_active    boolean not null default true,
  periods_json jsonb not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint bell_schedules_name_not_blank check (length(btrim(name)) > 0),
  constraint bell_schedules_periods_array check (jsonb_typeof(periods_json) = 'array'),
  foreign key (tenant_id, wing_id) references public.academic_wings (tenant_id, id) on delete set null (wing_id)
);

create index bell_schedules_tenant_active_idx
  on public.bell_schedules (tenant_id, is_active, wing_id);

alter table public.bell_schedules enable row level security;
alter table public.bell_schedules force  row level security;

revoke all on public.bell_schedules from public, anon, authenticated, service_role;
grant select on public.bell_schedules to authenticated;
grant select, insert, update, delete on public.bell_schedules to service_role;

create policy bell_schedules_select_member on public.bell_schedules
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.timetable_slots (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  section_id          uuid not null,
  subject_id          uuid not null,
  staff_id            uuid not null,
  day_of_week         smallint not null check (day_of_week between 1 and 6),
  period_no           smallint not null check (period_no between 1 and 12),
  room_label          text,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint timetable_slots_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, subject_id)          references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, staff_id)            references public.staff_profiles (tenant_id, id) on delete restrict
);

-- 3 Conflict-Prevention Partial Unique Indexes (active slots only)
create unique index timetable_slots_section_conflict_idx
  on public.timetable_slots (tenant_id, academic_session_id, section_id, day_of_week, period_no)
  where is_active = true;

create unique index timetable_slots_teacher_conflict_idx
  on public.timetable_slots (tenant_id, academic_session_id, staff_id, day_of_week, period_no)
  where is_active = true;

create unique index timetable_slots_room_conflict_idx
  on public.timetable_slots (tenant_id, academic_session_id, room_label, day_of_week, period_no)
  where is_active = true and room_label is not null;

create index timetable_slots_tenant_session_day_idx
  on public.timetable_slots (tenant_id, academic_session_id, day_of_week, period_no);

alter table public.timetable_slots enable row level security;
alter table public.timetable_slots force  row level security;

revoke all on public.timetable_slots from public, anon, authenticated, service_role;
grant select on public.timetable_slots to authenticated;
grant select, insert, update, delete on public.timetable_slots to service_role;

create policy timetable_slots_select_member on public.timetable_slots
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.teacher_substitutions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  timetable_slot_id   uuid not null,
  substitution_date   date not null,
  absent_staff_id     uuid not null,
  substitute_staff_id uuid not null,
  reason              text,
  status              text not null default 'assigned' check (status in ('assigned', 'completed', 'cancelled')),
  assigned_by         uuid,
  created_at          timestamptz not null default now(),
  constraint teacher_substitutions_different_staff check (absent_staff_id <> substitute_staff_id),
  foreign key (tenant_id, timetable_slot_id)   references public.timetable_slots (tenant_id, id) on delete cascade,
  foreign key (tenant_id, absent_staff_id)     references public.staff_profiles (tenant_id, id) on delete restrict,
  foreign key (tenant_id, substitute_staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);

create unique index teacher_substitutions_slot_date_unique
  on public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date)
  where status <> 'cancelled';

create index teacher_substitutions_date_sub_idx
  on public.teacher_substitutions (tenant_id, substitution_date, substitute_staff_id);

alter table public.teacher_substitutions enable row level security;
alter table public.teacher_substitutions force  row level security;

revoke all on public.teacher_substitutions from public, anon, authenticated, service_role;
grant select on public.teacher_substitutions to authenticated;
grant select, insert, update, delete on public.teacher_substitutions to service_role;

create policy teacher_substitutions_select_staff on public.teacher_substitutions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'teacher', 'trustee']));

-- ===========================================================================
-- B. Bilingual Homework, Submissions & Grading Hub
-- ===========================================================================

create table public.homework_assignments (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  academic_session_id   uuid not null,
  section_id            uuid not null,
  subject_id            uuid not null,
  assigned_by_staff_id  uuid not null,
  title                 text not null,
  title_hi              text,
  instructions          text not null,
  instructions_hi       text,
  attachments_json      jsonb not null default '[]'::jsonb,
  assigned_on           date not null default (now() at time zone 'Asia/Kolkata')::date,
  due_at                timestamptz not null,
  max_marks             numeric(6,2) check (max_marks is null or max_marks >= 0),
  allow_late_submission boolean not null default true,
  status                text not null default 'published' check (status in ('draft', 'published', 'closed', 'archived')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint homework_assignments_title_not_blank check (length(btrim(title)) > 0),
  constraint homework_assignments_attachments_array check (jsonb_typeof(attachments_json) = 'array'),
  constraint homework_assignments_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, subject_id)          references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, assigned_by_staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);

create index homework_assignments_section_due_idx
  on public.homework_assignments (tenant_id, academic_session_id, section_id, due_at desc);

alter table public.homework_assignments enable row level security;
alter table public.homework_assignments force  row level security;

revoke all on public.homework_assignments from public, anon, authenticated, service_role;
grant select on public.homework_assignments to authenticated;
grant select, insert, update, delete on public.homework_assignments to service_role;

create policy homework_assignments_select_member on public.homework_assignments
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or private.teaches_section(tenant_id, section_id, academic_session_id)
    or (status in ('published', 'closed') and private.family_in_section(tenant_id, section_id, academic_session_id))
  );

-- ---------------------------------------------------------------------------

create table public.homework_submissions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  assignment_id       uuid not null,
  student_id          uuid not null,
  submission_text     text,
  attachments_json    jsonb not null default '[]'::jsonb,
  submitted_at        timestamptz not null default now(),
  is_late             boolean not null default false,
  status              text not null default 'submitted' check (status in ('submitted', 'graded', 'returned', 'resubmitted')),
  marks_awarded       numeric(6,2) check (marks_awarded is null or marks_awarded >= 0),
  teacher_feedback    text,
  graded_by_staff_id  uuid,
  graded_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint homework_submissions_unique unique (tenant_id, assignment_id, student_id),
  constraint homework_submissions_attachments_array check (jsonb_typeof(attachments_json) = 'array'),
  foreign key (tenant_id, assignment_id)      references public.homework_assignments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)         references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, graded_by_staff_id) references public.staff_profiles (tenant_id, id) on delete set null (graded_by_staff_id)
);

-- Marks can never exceed the assignment's maximum, whoever writes them.
create function private.enforce_homework_marks()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_max numeric;
begin
  if new.marks_awarded is not null then
    select max_marks into v_max from public.homework_assignments where tenant_id = new.tenant_id and id = new.assignment_id;
    if v_max is not null and new.marks_awarded > v_max then
      raise exception 'marks_awarded % exceeds max_marks %', new.marks_awarded, v_max using errcode = '22003';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.enforce_homework_marks() from public, anon, authenticated;
create trigger homework_submissions_marks_bound before insert or update on public.homework_submissions
  for each row execute function private.enforce_homework_marks();

create index homework_submissions_assignment_status_idx
  on public.homework_submissions (tenant_id, assignment_id, status);

alter table public.homework_submissions enable row level security;
alter table public.homework_submissions force  row level security;

revoke all on public.homework_submissions from public, anon, authenticated, service_role;
grant select on public.homework_submissions to authenticated;
grant select, insert, update, delete on public.homework_submissions to service_role;

-- Principal & Admin Staff: full tenant read
create policy homework_submissions_select_admin on public.homework_submissions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- Teachers: read & grade ONLY for sections assigned to them in teacher_assignments
create policy homework_submissions_select_teacher on public.homework_submissions
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['teacher'])
    and exists (
      select 1
        from public.homework_assignments ha
        join public.teacher_assignments ta
          on ta.tenant_id = ha.tenant_id
         and ta.academic_session_id = ha.academic_session_id
         and ta.section_id = ha.section_id
        join public.staff_profiles sp
          on sp.tenant_id = ta.tenant_id
         and sp.id = ta.staff_id
       where ha.tenant_id = homework_submissions.tenant_id
         and ha.id = homework_submissions.assignment_id
         and sp.user_id = (select auth.uid())
    )
  );

-- Students: read & submit ONLY where students.user_id = (select auth.uid())
create policy homework_submissions_select_student on public.homework_submissions
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['student'])
    and exists (
      select 1 from public.students s
       where s.tenant_id = homework_submissions.tenant_id
         and s.id = homework_submissions.student_id
         and s.user_id = (select auth.uid())
    )
  );

-- Parents: read-only ONLY for student_id linked via student_guardians -> guardians.user_id = (select auth.uid())
create policy homework_submissions_select_parent on public.homework_submissions
  for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));
