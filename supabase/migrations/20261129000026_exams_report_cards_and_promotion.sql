-- DronaIQ MVP Parallel Backend Track 3 / 20261129000026
-- Examinations, Marks & Gradebook Engine, Tamper-Evident Report Cards,
-- and Atomic Academic Session Promotion / Rollover.
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * Clients (authenticated) are SELECT-only; all writes go through service_role.

-- ===========================================================================
-- A. Grading Scales & Exam Definitions
-- ===========================================================================

create table public.grading_scales (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  name       text not null,
  is_default boolean not null default false,
  bands_json jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint grading_scales_name_not_blank check (length(btrim(name)) > 0),
  constraint grading_scales_bands_array check (jsonb_typeof(bands_json) = 'array'),
  constraint grading_scales_tenant_id_id unique (tenant_id, id)
);

create index grading_scales_tenant_default_idx
  on public.grading_scales (tenant_id, is_default);

alter table public.grading_scales enable row level security;
alter table public.grading_scales force  row level security;

revoke all on public.grading_scales from public, anon, authenticated, service_role;
grant select on public.grading_scales to authenticated;
grant select, insert, update, delete on public.grading_scales to service_role;

create policy grading_scales_select_member on public.grading_scales
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.exam_terms (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  grading_scale_id    uuid,
  name                text not null,
  term_code           text not null,
  weightage_pct       numeric(5,2) not null default 100 check (weightage_pct > 0 and weightage_pct <= 100),
  starts_on           date,
  ends_on             date,
  status              text not null default 'draft' check (status in ('draft','scheduled','marks_entry','moderated','published','locked')),
  published_at        timestamptz,
  locked_at           timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint exam_terms_name_not_blank check (length(btrim(name)) > 0),
  constraint exam_terms_code_not_blank check (length(btrim(term_code)) > 0),
  constraint exam_terms_dates_order check (ends_on is null or starts_on is null or ends_on >= starts_on),
  constraint exam_terms_tenant_session_code_unique unique (tenant_id, academic_session_id, term_code),
  constraint exam_terms_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, grading_scale_id)    references public.grading_scales (tenant_id, id) on delete set null (grading_scale_id)
);

create index exam_terms_tenant_session_idx
  on public.exam_terms (tenant_id, academic_session_id, status);

alter table public.exam_terms enable row level security;
alter table public.exam_terms force  row level security;

revoke all on public.exam_terms from public, anon, authenticated, service_role;
grant select on public.exam_terms to authenticated;
grant select, insert, update, delete on public.exam_terms to service_role;

create policy exam_terms_select_staff on public.exam_terms
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee', 'teacher', 'accountant']));

-- Parents/students see only published/locked terms
create policy exam_terms_select_published on public.exam_terms
  for select to authenticated
  using (
    private.is_tenant_member(tenant_id)
    and status in ('published', 'locked')
  );

-- ---------------------------------------------------------------------------

create table public.exam_schedules (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  exam_term_id       uuid not null,
  class_id           uuid not null,
  subject_id         uuid not null,
  exam_date          date,
  start_time         time,
  duration_minutes   integer check (duration_minutes is null or duration_minutes > 0),
  max_theory_marks   numeric(6,2) not null default 80 check (max_theory_marks >= 0),
  max_internal_marks numeric(6,2) not null default 20 check (max_internal_marks >= 0),
  pass_marks         numeric(6,2) not null default 33 check (pass_marks >= 0),
  is_graded_only     boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint exam_schedules_term_class_subject_unique unique (tenant_id, exam_term_id, class_id, subject_id),
  constraint exam_schedules_pass_marks_in_range check (pass_marks <= (max_theory_marks + max_internal_marks)),
  constraint exam_schedules_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id)     references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id)   references public.subjects (tenant_id, id) on delete restrict
);

create index exam_schedules_tenant_term_idx
  on public.exam_schedules (tenant_id, exam_term_id, class_id);

alter table public.exam_schedules enable row level security;
alter table public.exam_schedules force  row level security;

revoke all on public.exam_schedules from public, anon, authenticated, service_role;
grant select on public.exam_schedules to authenticated;
grant select, insert, update, delete on public.exam_schedules to service_role;

create policy exam_schedules_select_member on public.exam_schedules
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'trustee', 'teacher', 'accountant'])
    or (private.is_tenant_member(tenant_id)
        and exists (select 1 from public.exam_terms et where et.tenant_id = exam_schedules.tenant_id and et.id = exam_schedules.exam_term_id
                       and et.status in ('published', 'locked')))
  );

-- ===========================================================================
-- B. Marks Ledger
-- ===========================================================================

create table public.exam_marks (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id    uuid not null,
  section_id          uuid not null,
  student_id          uuid not null,
  theory_marks        numeric(6,2) check (theory_marks is null or theory_marks >= 0),
  internal_marks      numeric(6,2) check (internal_marks is null or internal_marks >= 0),
  total_marks         numeric(6,2) check (total_marks is null or total_marks >= 0),
  grade               text,
  attendance_flag     text not null default 'present' check (attendance_flag in ('present', 'absent', 'medical_exempt')),
  remarks             text,
  entered_by_staff_id uuid,
  is_locked           boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint exam_marks_student_schedule_unique unique (tenant_id, exam_schedule_id, student_id),
  foreign key (tenant_id, exam_schedule_id)   references public.exam_schedules (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)         references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)         references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, entered_by_staff_id) references public.staff_profiles (tenant_id, id) on delete set null (entered_by_staff_id)
);

-- Marks stay inside the schedule's maxima, and a locked row can never change again (whoever writes).
create function private.enforce_exam_marks()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare es public.exam_schedules%rowtype;
begin
  if tg_op = 'UPDATE' and old.is_locked then
    raise exception 'marks are locked' using errcode = 'P0414';
  end if;
  select * into es from public.exam_schedules where tenant_id = new.tenant_id and id = new.exam_schedule_id;
  if new.theory_marks is not null and new.theory_marks > es.max_theory_marks then
    raise exception 'theory marks % exceed the maximum %', new.theory_marks, es.max_theory_marks using errcode = '22003';
  end if;
  if new.internal_marks is not null and new.internal_marks > es.max_internal_marks then
    raise exception 'internal marks % exceed the maximum %', new.internal_marks, es.max_internal_marks using errcode = '22003';
  end if;
  if new.attendance_flag = 'absent' and (coalesce(new.theory_marks, 0) <> 0 or coalesce(new.internal_marks, 0) <> 0) then
    raise exception 'an absent student cannot have marks' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.enforce_exam_marks() from public, anon, authenticated;
create trigger exam_marks_enforce before insert or update on public.exam_marks
  for each row execute function private.enforce_exam_marks();

create index exam_marks_schedule_section_idx
  on public.exam_marks (tenant_id, exam_schedule_id, section_id);

alter table public.exam_marks enable row level security;
alter table public.exam_marks force  row level security;

revoke all on public.exam_marks from public, anon, authenticated, service_role;
grant select on public.exam_marks to authenticated;
grant select, insert, update, delete on public.exam_marks to service_role;

-- Principal & Admin Staff: full tenant read
create policy exam_marks_select_admin on public.exam_marks
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- Teacher: read only sections they teach
create policy exam_marks_select_teacher on public.exam_marks
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['teacher'])
    and exists (
      select 1
        from public.exam_schedules es
        join public.exam_terms et on et.id = es.exam_term_id and et.tenant_id = es.tenant_id
        join public.teacher_assignments ta
          on ta.tenant_id = es.tenant_id
         and ta.academic_session_id = et.academic_session_id
         and ta.section_id = exam_marks.section_id
        join public.staff_profiles sp
          on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
       where es.id = exam_marks.exam_schedule_id
         and es.tenant_id = exam_marks.tenant_id
         and sp.user_id = (select auth.uid())
    )
  );

-- Parent: read only their children's marks AND only when term is published/locked
create policy exam_marks_select_parent on public.exam_marks
  for select to authenticated
  using (
    private.is_guardian_of(tenant_id, student_id)
    and exists (
      select 1
        from public.exam_schedules es
        join public.exam_terms et on et.id = es.exam_term_id and et.tenant_id = es.tenant_id
       where es.id = exam_marks.exam_schedule_id
         and es.tenant_id = exam_marks.tenant_id
         and et.status in ('published', 'locked')
    )
  );

-- Student: read only own marks AND only when term is published/locked
create policy exam_marks_select_student on public.exam_marks
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['student'])
    and exists (
      select 1 from public.students s
       where s.tenant_id = exam_marks.tenant_id
         and s.id = exam_marks.student_id
         and s.user_id = (select auth.uid())
    )
    and exists (
      select 1
        from public.exam_schedules es
        join public.exam_terms et on et.id = es.exam_term_id and et.tenant_id = es.tenant_id
       where es.id = exam_marks.exam_schedule_id
         and es.tenant_id = exam_marks.tenant_id
         and et.status in ('published', 'locked')
    )
  );

-- ===========================================================================
-- C. Published Report Cards
-- ===========================================================================

create table public.report_cards (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  exam_term_id        uuid not null,
  student_id          uuid not null,
  section_id          uuid not null,
  verification_code   text unique,
  snapshot_json       jsonb not null,
  overall_pct         numeric(5,2),
  overall_grade       text,
  result_status       text not null check (result_status in ('pass', 'compartment', 'needs_improvement', 'promoted', 'withheld')),
  payload_sha256      text not null,
  status              text not null default 'draft' check (status in ('draft', 'published', 'revoked')),
  published_by        uuid,
  published_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint report_cards_term_student_unique unique (tenant_id, exam_term_id, student_id),
  constraint report_cards_snapshot_object check (jsonb_typeof(snapshot_json) = 'object'),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_term_id)        references public.exam_terms (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict
);

create index report_cards_term_section_status_idx
  on public.report_cards (tenant_id, exam_term_id, section_id, status);

alter table public.report_cards enable row level security;
alter table public.report_cards force  row level security;

revoke all on public.report_cards from public, anon, authenticated, service_role;
grant select on public.report_cards to authenticated;
grant select, insert, update, delete on public.report_cards to service_role;

create policy report_cards_select_admin on public.report_cards
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy report_cards_select_teacher on public.report_cards
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['teacher'])
    and exists (
      select 1
        from public.teacher_assignments ta
        join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
       where ta.tenant_id = report_cards.tenant_id
         and ta.section_id = report_cards.section_id
         and ta.academic_session_id = report_cards.academic_session_id
         and sp.user_id = (select auth.uid())
    )
  );

create policy report_cards_select_parent on public.report_cards
  for select to authenticated
  using (
    private.is_guardian_of(tenant_id, student_id)
    and status = 'published'
  );

create policy report_cards_select_student on public.report_cards
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['student'])
    and status = 'published'
    and exists (
      select 1 from public.students s
       where s.tenant_id = report_cards.tenant_id
         and s.id = report_cards.student_id
         and s.user_id = (select auth.uid())
    )
  );

-- ===========================================================================
-- D. Academic Session Promotion / Rollover Ledger
-- ===========================================================================

create table public.promotion_batches (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  from_session_id uuid not null,
  to_session_id   uuid not null,
  from_section_id uuid not null,
  total_students  integer not null default 0,
  promoted_count  integer not null default 0,
  detained_count  integer not null default 0,
  graduated_count integer not null default 0,
  summary_json    jsonb not null default '[]'::jsonb,
  executed_by     uuid,
  executed_at     timestamptz not null default now(),
  constraint promotion_batches_different_sessions check (from_session_id <> to_session_id),
  constraint promotion_batches_summary_array check (jsonb_typeof(summary_json) = 'array'),
  foreign key (tenant_id, from_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, to_session_id)   references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, from_section_id) references public.sections (tenant_id, id) on delete restrict
);

create index promotion_batches_tenant_sessions_idx
  on public.promotion_batches (tenant_id, from_session_id, to_session_id);

alter table public.promotion_batches enable row level security;
alter table public.promotion_batches force  row level security;

revoke all on public.promotion_batches from public, anon, authenticated, service_role;
grant select on public.promotion_batches to authenticated;
grant select, insert, update, delete on public.promotion_batches to service_role;

create policy promotion_batches_select_admin on public.promotion_batches
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- A graduating student's enrolment needs a terminal status of its own.
alter table public.student_enrollments drop constraint student_enrollments_status_check;
alter table public.student_enrollments add constraint student_enrollments_status_check
  check (enrollment_status in ('enrolled', 'promoted', 'detained', 'transferred', 'withdrawn', 'graduated'));

-- ---------------------------------------------------------------------------
-- Atomic promotion of one section. All-or-nothing: any bad decision (not enrolled, wrong class, roll clash) rolls the whole
-- batch back. Source enrolments are locked first, so two concurrent runs cannot both promote the same student.
-- ---------------------------------------------------------------------------
create function public.execute_section_promotion(
  p_tenant_id       uuid,
  p_from_session_id uuid,
  p_to_session_id   uuid,
  p_from_section_id uuid,
  p_decisions       jsonb,
  p_actor_user_id   uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d jsonb;
  v_student uuid; v_action text; v_class uuid; v_section uuid; v_roll integer;
  v_cname text; v_sname text; v_target_active boolean;
  v_promoted integer := 0; v_detained integer := 0; v_graduated integer := 0; v_total integer := 0;
  v_batch uuid;
begin
  if p_from_session_id = p_to_session_id then raise exception 'Cannot promote into the same academic session' using errcode = '22023'; end if;
  if jsonb_typeof(p_decisions) <> 'array' or jsonb_array_length(p_decisions) = 0 or jsonb_array_length(p_decisions) > 500 then
    raise exception 'decisions must be a list of 1 to 500 students' using errcode = '22023';
  end if;
  if not exists (select 1 from public.academic_sessions where id = p_from_session_id and tenant_id = p_tenant_id) then
    raise exception 'from_session_id not found in tenant' using errcode = 'P0404';
  end if;
  select is_active into v_target_active from public.academic_sessions where id = p_to_session_id and tenant_id = p_tenant_id;
  if v_target_active is null then raise exception 'to_session_id not found in tenant' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.sections where id = p_from_section_id and tenant_id = p_tenant_id) then
    raise exception 'from_section_id not found in tenant' using errcode = 'P0404';
  end if;
  if (select count(distinct (x->>'student_id')) from jsonb_array_elements(p_decisions) x) <> jsonb_array_length(p_decisions) then
    raise exception 'a student appears twice in the decisions' using errcode = '22023';
  end if;

  -- Serialise concurrent runs on the same source section.
  perform 1 from public.student_enrollments
   where tenant_id = p_tenant_id and academic_session_id = p_from_session_id and section_id = p_from_section_id for update;

  for d in select * from jsonb_array_elements(p_decisions) loop
    v_student := (d->>'student_id')::uuid;
    v_action := d->>'action';
    v_class := nullif(d->>'target_class_id', '')::uuid;
    v_section := nullif(d->>'target_section_id', '')::uuid;
    v_roll := nullif(d->>'new_roll_no', '')::integer;
    v_total := v_total + 1;

    if not exists (select 1 from public.student_enrollments where tenant_id = p_tenant_id and student_id = v_student
                      and academic_session_id = p_from_session_id and section_id = p_from_section_id and enrollment_status = 'enrolled') then
      raise exception 'Student % is not enrolled in the source section/session', v_student using errcode = 'P0404';
    end if;

    if v_action in ('promote', 'detain') then
      select c.name, s.name into v_cname, v_sname
        from public.sections s join public.classes c on c.tenant_id = s.tenant_id and c.id = s.class_id
       where s.tenant_id = p_tenant_id and s.id = v_section and c.id = v_class;
      if v_cname is null then raise exception 'target section does not belong to the target class' using errcode = '22023'; end if;

      update public.student_enrollments set enrollment_status = case v_action when 'promote' then 'promoted' else 'detained' end
       where tenant_id = p_tenant_id and student_id = v_student and academic_session_id = p_from_session_id;
      insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no, enrollment_status)
      values (p_tenant_id, v_student, p_to_session_id, v_class, v_section, v_roll, 'enrolled')
      on conflict (tenant_id, student_id, academic_session_id)
      do update set class_id = excluded.class_id, section_id = excluded.section_id, roll_no = excluded.roll_no, enrollment_status = 'enrolled';
      if v_target_active then
        update public.students set class_label = v_cname, section = v_sname, updated_at = now() where tenant_id = p_tenant_id and id = v_student;
      end if;
      if v_action = 'promote' then v_promoted := v_promoted + 1; else v_detained := v_detained + 1; end if;

    elsif v_action = 'graduate' then
      update public.student_enrollments set enrollment_status = 'graduated'
       where tenant_id = p_tenant_id and student_id = v_student and academic_session_id = p_from_session_id;
      update public.students set status = 'graduated', updated_at = now() where tenant_id = p_tenant_id and id = v_student;
      v_graduated := v_graduated + 1;
    else
      raise exception 'Invalid action: %', v_action using errcode = '22023';
    end if;
  end loop;

  insert into public.promotion_batches (tenant_id, from_session_id, to_session_id, from_section_id, total_students, promoted_count, detained_count, graduated_count, summary_json, executed_by)
  values (p_tenant_id, p_from_session_id, p_to_session_id, p_from_section_id, v_total, v_promoted, v_detained, v_graduated, p_decisions, p_actor_user_id)
  returning id into v_batch;

  perform private.audit(p_tenant_id, 'promotion.executed', 'promotion_batch', v_batch::text,
    jsonb_build_object('total', v_total, 'promoted', v_promoted, 'detained', v_detained, 'graduated', v_graduated), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'promotion.executed',
    jsonb_build_object('batch_id', v_batch, 'from_session_id', p_from_session_id, 'to_session_id', p_to_session_id, 'from_section_id', p_from_section_id, 'total', v_total),
    'promotion.executed:' || v_batch::text);

  return jsonb_build_object('batch_id', v_batch, 'total_students', v_total, 'promoted_count', v_promoted, 'detained_count', v_detained, 'graduated_count', v_graduated);
end;
$$;
revoke all on function public.execute_section_promotion(uuid, uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.execute_section_promotion(uuid, uuid, uuid, uuid, jsonb, uuid) to service_role;
