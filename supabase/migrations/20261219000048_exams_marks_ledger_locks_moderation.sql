-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000048
-- Slice 1: marks version ledger, examination locks and reopening, idempotent atomic batch submission,
-- dual-control verification, moderation and the versioned Results (Module 10) handoff.
--
-- Additive and backwards compatible: nothing from 20261129000026 is dropped. The legacy service path
-- (upsert into exam_marks) keeps working and now also gets history, versioning and lock enforcement from triggers.
-- Report cards and section promotion are untouched (they are owned by Module 10 / Module 5 outside this slice).
--
-- Invariants (same as 000026):
--  * tenant_id uuid not null references tenants + tenant-leading index on every table.
--  * ENABLE and FORCE row level security on every new table; clients (authenticated) are SELECT-only.
--  * Writes go only through service_role (and SECURITY DEFINER functions granted only to service_role).
--  * auth.uid() is always wrapped as (select auth.uid()).
-- NOTE: the repository has no campus table yet, so campus scoping is a documented pending dependency, not enforced here.

-- ===========================================================================
-- A. Additive columns on existing tables
-- ===========================================================================

alter table public.exam_terms
  add column exam_category text not null default 'term'
    check (exam_category in ('unit_test','periodic_test','term','half_yearly','pre_board','annual','practical','supplementary','custom')),
  add column marks_dual_control boolean not null default false,
  add column moderation_variance_pct numeric(5,2) not null default 15 check (moderation_variance_pct >= 0 and moderation_variance_pct <= 100);

alter table public.exam_schedules
  add column mark_decimal_places smallint not null default 2 check (mark_decimal_places between 0 and 2);

alter table public.exam_marks
  add column version integer not null default 1 check (version >= 1),
  add column verification_status text not null default 'entered' check (verification_status in ('entered','verified','moderated','rejected')),
  add column entered_by_user_id uuid,
  add column verified_by_user_id uuid,
  add column verified_at timestamptz,
  add column submission_id uuid,
  add column absent_exception_reason text,
  add column absent_exception_by uuid,
  add constraint exam_marks_tenant_id_id unique (tenant_id, id),
  add constraint exam_marks_absent_exception_pair check ((absent_exception_reason is null) = (absent_exception_by is null));

-- ===========================================================================
-- B. Locks (and reopening). A lock is never deleted: reopening or superseding keeps the row.
-- ===========================================================================

create table public.exam_locks (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_term_id     uuid not null,
  exam_schedule_id uuid,
  lock_level       text not null check (lock_level in ('marks_submission','verification','final')),
  status           text not null default 'active' check (status in ('active','superseded','reopened')),
  locked_by        uuid not null,
  locked_at        timestamptz not null default now(),
  reason           text,
  reopened_by      uuid,
  reopened_at      timestamptz,
  reopen_reason    text,
  constraint exam_locks_reopen_complete check (
    status <> 'reopened' or (reopened_by is not null and reopened_at is not null and length(btrim(coalesce(reopen_reason, ''))) >= 10)),
  constraint exam_locks_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_term_id)     references public.exam_terms (tenant_id, id) on delete cascade,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create unique index exam_locks_one_active_per_scope
  on public.exam_locks (tenant_id, exam_term_id, coalesce(exam_schedule_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'active';
create index exam_locks_term_idx on public.exam_locks (tenant_id, exam_term_id, status);

-- ===========================================================================
-- C. Batch submissions (idempotency + outcome record)
-- ===========================================================================

create table public.exam_mark_submissions (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id   uuid not null,
  idempotency_key    text not null,
  request_sha256     text not null,
  submitted_by_user_id uuid not null,
  row_count          integer not null check (row_count > 0),
  inserted_count     integer not null default 0,
  updated_count      integer not null default 0,
  result_json        jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  constraint exam_mark_submissions_key_len check (length(btrim(idempotency_key)) >= 8),
  constraint exam_mark_submissions_idem unique (tenant_id, idempotency_key),
  constraint exam_mark_submissions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create index exam_mark_submissions_schedule_idx on public.exam_mark_submissions (tenant_id, exam_schedule_id, created_at desc);

-- ===========================================================================
-- D. Marks history: every version of every mark, append-only
-- ===========================================================================

create table public.exam_marks_history (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  exam_mark_id        uuid not null,
  exam_schedule_id    uuid not null,
  student_id          uuid not null,
  version             integer not null,
  theory_marks        numeric(6,2),
  internal_marks      numeric(6,2),
  total_marks         numeric(6,2),
  attendance_flag     text not null,
  verification_status text not null,
  remarks             text,
  change_kind         text not null check (change_kind in ('entry','verification','moderation','reopened_edit','reevaluation','system')),
  change_reason       text,
  changed_by_user_id  uuid,
  submission_id       uuid,
  recorded_at         timestamptz not null default now(),
  constraint exam_marks_history_version_unique unique (tenant_id, exam_mark_id, version),
  foreign key (tenant_id, exam_mark_id) references public.exam_marks (tenant_id, id) on delete cascade
);
create index exam_marks_history_schedule_idx on public.exam_marks_history (tenant_id, exam_schedule_id, student_id, version);

create function private.exam_marks_history_immutable()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Cascade deletes from a removed schedule/tenant are the only permitted removal path (pg_trigger_depth() > 1).
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'exam marks history is append-only' using errcode = 'P0414';
end $$;
revoke all on function private.exam_marks_history_immutable() from public, anon, authenticated;
create trigger exam_marks_history_no_update before update or delete on public.exam_marks_history
  for each row execute function private.exam_marks_history_immutable();

-- ===========================================================================
-- E. Moderation proposals
-- ===========================================================================

create table public.exam_mark_moderations (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  exam_mark_id      uuid not null,
  exam_schedule_id  uuid not null,
  base_version      integer not null,
  original_theory   numeric(6,2),
  original_internal numeric(6,2),
  original_total    numeric(6,2),
  proposed_theory   numeric(6,2),
  proposed_internal numeric(6,2),
  proposed_total    numeric(6,2),
  variance_pct      numeric(7,2) not null default 0,
  exceeds_variance  boolean not null default false,
  reason            text not null,
  status            text not null default 'proposed' check (status in ('proposed','approved','rejected','superseded')),
  proposed_by       uuid not null,
  proposed_at       timestamptz not null default now(),
  decided_by        uuid,
  decided_at        timestamptz,
  decision_reason   text,
  applied_version   integer,
  constraint exam_mark_moderations_reason check (length(btrim(reason)) >= 5),
  constraint exam_mark_moderations_separation check (decided_by is null or decided_by <> proposed_by),
  constraint exam_mark_moderations_decided check ((status in ('approved','rejected')) = (decided_by is not null)),
  constraint exam_mark_moderations_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_mark_id)     references public.exam_marks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create unique index exam_mark_moderations_one_open on public.exam_mark_moderations (tenant_id, exam_mark_id) where status = 'proposed';
create index exam_mark_moderations_schedule_idx on public.exam_mark_moderations (tenant_id, exam_schedule_id, status);

-- ===========================================================================
-- F. Results handoff (Module 10 contract: exam-results-handoff.v1)
-- ===========================================================================

create table public.exam_results_handoffs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_term_id     uuid not null,
  exam_schedule_id uuid not null,
  contract_version text not null default 'exam-results-handoff.v1',
  source_version   integer not null check (source_version >= 1),
  payload_json     jsonb not null,
  payload_sha256   text not null,
  idempotency_key  text not null,
  status           text not null default 'pending' check (status in ('pending','delivered','acknowledged','failed','superseded')),
  attempts         integer not null default 0,
  last_error       text,
  requested_by     uuid not null,
  created_at       timestamptz not null default now(),
  acknowledged_at  timestamptz,
  constraint exam_results_handoffs_payload_object check (jsonb_typeof(payload_json) = 'object'),
  constraint exam_results_handoffs_idem unique (tenant_id, idempotency_key),
  constraint exam_results_handoffs_version unique (tenant_id, exam_schedule_id, source_version),
  foreign key (tenant_id, exam_term_id)     references public.exam_terms (tenant_id, id) on delete cascade,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create index exam_results_handoffs_status_idx on public.exam_results_handoffs (tenant_id, status, created_at);

-- ===========================================================================
-- G. RLS: privileged staff may read; nobody but service_role writes. Students, parents and unknown roles see nothing here.
-- ===========================================================================

alter table public.exam_locks enable row level security;
alter table public.exam_locks force  row level security;
revoke all on public.exam_locks from public, anon, authenticated, service_role;
grant select on public.exam_locks to authenticated;
alter table public.exam_mark_submissions enable row level security;
alter table public.exam_mark_submissions force  row level security;
revoke all on public.exam_mark_submissions from public, anon, authenticated, service_role;
grant select on public.exam_mark_submissions to authenticated;
alter table public.exam_marks_history enable row level security;
alter table public.exam_marks_history force  row level security;
revoke all on public.exam_marks_history from public, anon, authenticated, service_role;
grant select on public.exam_marks_history to authenticated;
alter table public.exam_mark_moderations enable row level security;
alter table public.exam_mark_moderations force  row level security;
revoke all on public.exam_mark_moderations from public, anon, authenticated, service_role;
grant select on public.exam_mark_moderations to authenticated;
alter table public.exam_results_handoffs enable row level security;
alter table public.exam_results_handoffs force  row level security;
revoke all on public.exam_results_handoffs from public, anon, authenticated, service_role;
grant select on public.exam_results_handoffs to authenticated;
grant select, insert, update, delete on public.exam_locks, public.exam_mark_submissions, public.exam_mark_moderations, public.exam_results_handoffs to service_role;
grant select, insert on public.exam_marks_history to service_role;   -- append-only: no update/delete even for service_role

create policy exam_locks_select_staff on public.exam_locks for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
create policy exam_mark_submissions_select_admin on public.exam_mark_submissions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or submitted_by_user_id = (select auth.uid()));
create policy exam_marks_history_select_admin on public.exam_marks_history for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_mark_moderations_select_admin on public.exam_mark_moderations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_results_handoffs_select_admin on public.exam_results_handoffs for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

-- ===========================================================================
-- H. Lock level lookup and the strengthened marks trigger
-- ===========================================================================

create function private.exam_lock_level(p_tenant_id uuid, p_term_id uuid, p_schedule_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select case max(case lock_level when 'final' then 3 when 'verification' then 2 else 1 end)
           when 3 then 'final' when 2 then 'verification' when 1 then 'marks_submission' end
    from public.exam_locks
   where tenant_id = p_tenant_id and exam_term_id = p_term_id and status = 'active'
     and (exam_schedule_id is null or exam_schedule_id = p_schedule_id);
$$;
revoke all on function private.exam_lock_level(uuid, uuid, uuid) from public, anon, authenticated;

-- Replaces the 000026 trigger function (same name, so the existing trigger keeps firing). Superset of the old rules:
-- maxima, absent-without-marks (now with an authorised exception), locked rows, plus term/schedule locks, versioning and
-- automatic reset of verification when a score changes outside moderation.
create or replace function private.enforce_exam_marks()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  es public.exam_schedules%rowtype;
  v_term_status text;
  v_level text;
  v_kind text := coalesce(nullif(current_setting('exam.change_kind', true), ''), 'entry');
  v_scores_changed boolean := false;
begin
  if tg_op = 'UPDATE' and old.is_locked then
    raise exception 'marks are locked' using errcode = 'P0414';
  end if;
  select * into es from public.exam_schedules where tenant_id = new.tenant_id and id = new.exam_schedule_id;
  select status into v_term_status from public.exam_terms where tenant_id = es.tenant_id and id = es.exam_term_id;
  if v_term_status = 'locked' then
    raise exception 'the examination term is locked' using errcode = 'P0414';
  end if;

  if tg_op = 'UPDATE' then
    v_scores_changed := (new.theory_marks, new.internal_marks, new.total_marks, new.attendance_flag, new.remarks)
      is distinct from (old.theory_marks, old.internal_marks, old.total_marks, old.attendance_flag, old.remarks);
  end if;

  v_level := private.exam_lock_level(new.tenant_id, es.exam_term_id, es.id);
  if v_level is not null then
    if v_level in ('verification','final') then
      raise exception 'marks are locked at level %', v_level using errcode = 'P0414';
    elsif tg_op = 'INSERT' or (v_scores_changed and v_kind <> 'moderation') then
      raise exception 'marks submission is closed for this examination' using errcode = 'P0414';
    end if;
  end if;

  if new.theory_marks is not null and new.theory_marks > es.max_theory_marks then
    raise exception 'theory marks % exceed the maximum %', new.theory_marks, es.max_theory_marks using errcode = '22003';
  end if;
  if new.internal_marks is not null and new.internal_marks > es.max_internal_marks then
    raise exception 'internal marks % exceed the maximum %', new.internal_marks, es.max_internal_marks using errcode = '22003';
  end if;
  if new.attendance_flag = 'absent' and (coalesce(new.theory_marks, 0) <> 0 or coalesce(new.internal_marks, 0) <> 0)
     and new.absent_exception_reason is null then
    raise exception 'an absent student cannot have marks without an authorised exception' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    if v_scores_changed or new.verification_status is distinct from old.verification_status
       or new.verified_by_user_id is distinct from old.verified_by_user_id then
      new.version := old.version + 1;
    end if;
    if v_scores_changed and v_kind not in ('moderation') then
      new.verification_status := 'entered';
      new.verified_by_user_id := null;
      new.verified_at := null;
    end if;
  end if;
  return new;
end $$;

create function private.record_exam_marks_history()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text := coalesce(nullif(current_setting('exam.change_kind', true), ''), 'entry');
begin
  if tg_op = 'UPDATE' and new.version = old.version then return new; end if;
  insert into public.exam_marks_history (tenant_id, exam_mark_id, exam_schedule_id, student_id, version, theory_marks, internal_marks, total_marks,
    attendance_flag, verification_status, remarks, change_kind, change_reason, changed_by_user_id, submission_id)
  values (new.tenant_id, new.id, new.exam_schedule_id, new.student_id, new.version, new.theory_marks, new.internal_marks, new.total_marks,
    new.attendance_flag, new.verification_status, new.remarks,
    case when v_kind in ('entry','verification','moderation','reopened_edit','reevaluation','system') then v_kind else 'entry' end,
    nullif(current_setting('exam.change_reason', true), ''),
    coalesce(nullif(current_setting('exam.actor', true), '')::uuid, new.entered_by_user_id), new.submission_id);
  return new;
end $$;
revoke all on function private.record_exam_marks_history() from public, anon, authenticated;
create trigger exam_marks_history_record after insert or update on public.exam_marks
  for each row execute function private.record_exam_marks_history();

-- ===========================================================================
-- I. submit_exam_marks: atomic, idempotent batch entry with row-level validation
-- ===========================================================================

create function public.submit_exam_marks(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_actor_staff_id uuid,
  p_idempotency_key text, p_rows jsonb,
  p_allowed_section_ids uuid[] default null,
  p_allow_absent_exception boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched public.exam_schedules%rowtype;
  v_term  public.exam_terms%rowtype;
  v_sha text;
  v_prev public.exam_mark_submissions%rowtype;
  v_sub uuid := gen_random_uuid();
  v_errors jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  r jsonb; i integer := 0;
  v_student uuid; v_section uuid; v_flag text; v_theory numeric; v_internal numeric; v_total numeric; v_exc text; v_class uuid;
  v_ins integer := 0; v_upd integer := 0; v_inserted boolean;
  v_result jsonb; v_level text;
  v_places integer;
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then
    raise exception 'idempotency key must be at least 8 characters' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'rows must be a list of 1 to 500 marks' using errcode = '22023';
  end if;
  select * into v_sched from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into v_term from public.exam_terms where tenant_id = p_tenant_id and id = v_sched.exam_term_id;

  v_sha := encode(sha256(convert_to(p_rows::text, 'utf8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || p_idempotency_key, 0));
  select * into v_prev from public.exam_mark_submissions where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_prev.request_sha256 <> v_sha or v_prev.exam_schedule_id <> p_schedule_id then
      raise exception 'idempotency key was already used with a different request' using errcode = 'P0409';
    end if;
    return v_prev.result_json || jsonb_build_object('replayed', true);
  end if;

  if v_term.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  v_level := private.exam_lock_level(p_tenant_id, v_term.id, v_sched.id);
  if v_level is not null then raise exception 'marks are locked at level %', v_level using errcode = 'P0414'; end if;
  v_places := v_sched.mark_decimal_places;

  -- Validation pass: collect every row-level failure, write nothing.
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      v_student := (r->>'student_id')::uuid; v_section := (r->>'section_id')::uuid;
      v_theory := nullif(r->>'theory_marks', '')::numeric; v_internal := nullif(r->>'internal_marks', '')::numeric;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', i, 'code', 'invalid_value', 'message', 'student_id, section_id and marks must be valid');
      continue;
    end;
    v_flag := coalesce(r->>'attendance_flag', 'present');
    v_exc := nullif(btrim(coalesce(r->>'absent_exception_reason', '')), '');
    if v_flag not in ('present','absent','medical_exempt') then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'invalid_flag', 'message', 'attendance_flag is not valid'); continue;
    end if;
    if v_student = any(v_seen) then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'duplicate_row', 'message', 'student appears twice in the batch'); continue;
    end if;
    v_seen := v_seen || v_student;
    if p_allowed_section_ids is not null and not (v_section = any(p_allowed_section_ids)) then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'forbidden_section', 'message', 'not permitted to enter marks for this section'); continue;
    end if;
    select class_id into v_class from public.sections where tenant_id = p_tenant_id and id = v_section;
    if v_class is distinct from v_sched.class_id then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'wrong_class', 'message', 'section does not belong to this examination''s class'); continue;
    end if;
    if not exists (select 1 from public.student_enrollments e
                    where e.tenant_id = p_tenant_id and e.student_id = v_student and e.section_id = v_section
                      and e.academic_session_id = v_term.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')) then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'student_not_enrolled', 'message', 'student is not on this examination roster'); continue;
    end if;
    if (v_theory is not null and (v_theory < 0 or v_theory > v_sched.max_theory_marks))
       or (v_internal is not null and (v_internal < 0 or v_internal > v_sched.max_internal_marks)) then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'marks_out_of_range', 'message', 'marks must be between 0 and the configured maximum'); continue;
    end if;
    if (v_theory is not null and v_theory <> round(v_theory, v_places)) or (v_internal is not null and v_internal <> round(v_internal, v_places)) then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'invalid_precision', 'message', format('marks allow at most %s decimal places', v_places)); continue;
    end if;
    if v_flag <> 'present' and (coalesce(v_theory, 0) <> 0 or coalesce(v_internal, 0) <> 0) then
      if v_exc is null or not p_allow_absent_exception then
        v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'absent_with_marks', 'message', 'an absent candidate cannot have marks without an authorised exception'); continue;
      end if;
    end if;
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object('status', 'rejected', 'applied', 0, 'errors', v_errors, 'replayed', false);
  end if;

  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.change_kind', 'entry', true);
  i := 0;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_student := (r->>'student_id')::uuid; v_section := (r->>'section_id')::uuid;
    v_flag := coalesce(r->>'attendance_flag', 'present');
    v_exc := nullif(btrim(coalesce(r->>'absent_exception_reason', '')), '');
    v_theory := nullif(r->>'theory_marks', '')::numeric; v_internal := nullif(r->>'internal_marks', '')::numeric;
    if v_flag = 'present' then
      v_theory := coalesce(v_theory, 0); v_internal := coalesce(v_internal, 0); v_total := v_theory + v_internal;
    elsif v_exc is null then
      v_theory := null; v_internal := null; v_total := null;
    else
      v_total := coalesce(v_theory, 0) + coalesce(v_internal, 0);
    end if;
    -- Row-level lock + upsert; a concurrent writer on the same candidate serialises here and bumps the version.
    insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id, theory_marks, internal_marks, total_marks, attendance_flag,
      remarks, entered_by_staff_id, entered_by_user_id, submission_id, absent_exception_reason, absent_exception_by)
    values (p_tenant_id, p_schedule_id, v_section, v_student, v_theory, v_internal, v_total, v_flag, nullif(btrim(coalesce(r->>'remarks','')), ''),
      p_actor_staff_id, p_actor_user_id, v_sub, v_exc, case when v_exc is null then null else p_actor_user_id end)
    on conflict (tenant_id, exam_schedule_id, student_id) do update set
      section_id = excluded.section_id, theory_marks = excluded.theory_marks, internal_marks = excluded.internal_marks, total_marks = excluded.total_marks,
      attendance_flag = excluded.attendance_flag, remarks = excluded.remarks, entered_by_staff_id = excluded.entered_by_staff_id,
      entered_by_user_id = excluded.entered_by_user_id, submission_id = excluded.submission_id,
      absent_exception_reason = excluded.absent_exception_reason, absent_exception_by = excluded.absent_exception_by, updated_at = now()
    returning (xmax = 0) into v_inserted;
    if v_inserted then v_ins := v_ins + 1; else v_upd := v_upd + 1; end if;
  end loop;

  v_result := jsonb_build_object('status', 'applied', 'submission_id', v_sub, 'applied', v_ins + v_upd, 'inserted', v_ins, 'updated', v_upd, 'errors', '[]'::jsonb, 'replayed', false);
  insert into public.exam_mark_submissions (id, tenant_id, exam_schedule_id, idempotency_key, request_sha256, submitted_by_user_id, row_count, inserted_count, updated_count, result_json)
  values (v_sub, p_tenant_id, p_schedule_id, p_idempotency_key, v_sha, p_actor_user_id, i, v_ins, v_upd, v_result);

  perform private.audit(p_tenant_id, 'exams.marks.submitted', 'exam_schedule', p_schedule_id::text,
    jsonb_build_object('submission_id', v_sub, 'rows', i, 'inserted', v_ins, 'updated', v_upd), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.marks.submitted',
    jsonb_build_object('schema_version', 1, 'submission_id', v_sub, 'exam_schedule_id', p_schedule_id, 'exam_term_id', v_term.id, 'rows', i),
    'examination.marks.submitted:' || v_sub::text);
  return v_result;
end $$;
revoke all on function public.submit_exam_marks(uuid, uuid, uuid, uuid, text, jsonb, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.submit_exam_marks(uuid, uuid, uuid, uuid, text, jsonb, uuid[], boolean) to service_role;

-- ===========================================================================
-- J. Verification (dual control)
-- ===========================================================================

create function public.verify_exam_marks(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_decision text, p_reason text default null,
  p_mark_ids uuid[] default null, p_allowed_section_ids uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched public.exam_schedules%rowtype; v_term public.exam_terms%rowtype;
  v_level text; v_count integer := 0; m public.exam_marks%rowtype;
begin
  if p_decision not in ('verify','reject') then raise exception 'decision must be verify or reject' using errcode = '22023'; end if;
  if p_decision = 'reject' and length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a rejection needs a reason' using errcode = '22023'; end if;
  select * into v_sched from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into v_term from public.exam_terms where tenant_id = p_tenant_id and id = v_sched.exam_term_id;
  v_level := private.exam_lock_level(p_tenant_id, v_term.id, v_sched.id);
  if v_level in ('verification','final') then raise exception 'marks are locked at level %', v_level using errcode = 'P0414'; end if;

  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.change_kind', 'verification', true);
  perform set_config('exam.change_reason', coalesce(p_reason, ''), true);
  for m in select * from public.exam_marks
            where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and verification_status in ('entered','rejected')
              and (p_mark_ids is null or id = any(p_mark_ids))
              and (p_allowed_section_ids is null or section_id = any(p_allowed_section_ids))
            order by id for update loop
    if p_decision = 'verify' and v_term.marks_dual_control and m.entered_by_user_id is not null and m.entered_by_user_id = p_actor_user_id then
      raise exception 'dual control: marks cannot be verified by the user who entered them' using errcode = '42501';
    end if;
    update public.exam_marks set verification_status = case p_decision when 'verify' then 'verified' else 'rejected' end,
           verified_by_user_id = p_actor_user_id, verified_at = now(), updated_at = now()
     where id = m.id and tenant_id = m.tenant_id;
    v_count := v_count + 1;
  end loop;
  perform private.audit(p_tenant_id, 'exams.marks.' || p_decision, 'exam_schedule', p_schedule_id::text,
    jsonb_build_object('count', v_count, 'reason', p_reason), p_actor_user_id, 'staff');
  if v_count > 0 then
    perform public.emit_domain_event(p_tenant_id, 'examination.marks.verified',
      jsonb_build_object('schema_version', 1, 'exam_schedule_id', p_schedule_id, 'decision', p_decision, 'count', v_count),
      'examination.marks.verified:' || p_schedule_id::text || ':' || p_decision || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('decision', p_decision, 'count', v_count);
end $$;
revoke all on function public.verify_exam_marks(uuid, uuid, uuid, text, text, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.verify_exam_marks(uuid, uuid, uuid, text, text, uuid[], uuid[]) to service_role;

-- ===========================================================================
-- K. Moderation: propose (never changes marks) then a different user decides
-- ===========================================================================

create function public.propose_exam_moderation(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_adjustments jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched public.exam_schedules%rowtype; v_term public.exam_terms%rowtype; v_level text;
  a jsonb; m public.exam_marks%rowtype; v_theory numeric; v_internal numeric; v_total numeric; v_var numeric; v_ids uuid[] := '{}'; v_id uuid; v_max numeric;
begin
  if jsonb_typeof(p_adjustments) <> 'array' or jsonb_array_length(p_adjustments) = 0 or jsonb_array_length(p_adjustments) > 500 then
    raise exception 'adjustments must be a list of 1 to 500 items' using errcode = '22023';
  end if;
  select * into v_sched from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into v_term from public.exam_terms where tenant_id = p_tenant_id and id = v_sched.exam_term_id;
  v_level := private.exam_lock_level(p_tenant_id, v_term.id, v_sched.id);
  if v_level in ('verification','final') or v_term.status = 'locked' then raise exception 'marks are locked at level %', coalesce(v_level, 'term') using errcode = 'P0414'; end if;
  v_max := v_sched.max_theory_marks + v_sched.max_internal_marks;

  for a in select * from jsonb_array_elements(p_adjustments) loop
    select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and id = (a->>'mark_id')::uuid;
    if not found then raise exception 'mark % not found in this examination', a->>'mark_id' using errcode = 'P0404'; end if;
    if m.attendance_flag <> 'present' then raise exception 'only marks of present candidates can be moderated' using errcode = '22023'; end if;
    v_theory := coalesce(nullif(a->>'theory_marks','')::numeric, m.theory_marks);
    v_internal := coalesce(nullif(a->>'internal_marks','')::numeric, m.internal_marks);
    if v_theory < 0 or v_theory > v_sched.max_theory_marks or v_internal < 0 or v_internal > v_sched.max_internal_marks then
      raise exception 'proposed marks are outside the configured maximum' using errcode = '22003';
    end if;
    if length(btrim(coalesce(a->>'reason',''))) < 5 then raise exception 'every adjustment needs a reason' using errcode = '22023'; end if;
    v_total := v_theory + v_internal;
    v_var := case when v_max > 0 then abs(v_total - coalesce(m.total_marks, 0)) / v_max * 100 else 0 end;
    update public.exam_mark_moderations set status = 'superseded' where tenant_id = p_tenant_id and exam_mark_id = m.id and status = 'proposed';
    insert into public.exam_mark_moderations (tenant_id, exam_mark_id, exam_schedule_id, base_version, original_theory, original_internal, original_total,
      proposed_theory, proposed_internal, proposed_total, variance_pct, exceeds_variance, reason, proposed_by)
    values (p_tenant_id, m.id, p_schedule_id, m.version, m.theory_marks, m.internal_marks, m.total_marks,
      v_theory, v_internal, v_total, round(v_var, 2), v_var > v_term.moderation_variance_pct, btrim(a->>'reason'), p_actor_user_id)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  perform private.audit(p_tenant_id, 'exams.moderation.proposed', 'exam_schedule', p_schedule_id::text, jsonb_build_object('count', cardinality(v_ids)), p_actor_user_id, 'staff');
  return jsonb_build_object('moderation_ids', to_jsonb(v_ids));
end $$;
revoke all on function public.propose_exam_moderation(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.propose_exam_moderation(uuid, uuid, uuid, jsonb) to service_role;

create function public.decide_exam_moderation(
  p_tenant_id uuid, p_moderation_id uuid, p_actor_user_id uuid, p_decision text, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  mod public.exam_mark_moderations%rowtype; m public.exam_marks%rowtype; v_term_id uuid; v_level text;
begin
  if p_decision not in ('approve','reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  select * into mod from public.exam_mark_moderations where tenant_id = p_tenant_id and id = p_moderation_id for update;
  if not found then raise exception 'moderation not found' using errcode = 'P0404'; end if;
  if mod.status <> 'proposed' then raise exception 'moderation is already %', mod.status using errcode = 'P0409'; end if;
  if mod.proposed_by = p_actor_user_id then raise exception 'separation of duties: the proposer cannot decide their own adjustment' using errcode = '42501'; end if;

  if p_decision = 'reject' then
    update public.exam_mark_moderations set status = 'rejected', decided_by = p_actor_user_id, decided_at = now(), decision_reason = p_reason where id = mod.id;
    perform private.audit(p_tenant_id, 'exams.moderation.rejected', 'exam_mark', mod.exam_mark_id::text, jsonb_build_object('moderation_id', mod.id), p_actor_user_id, 'staff');
    return jsonb_build_object('status', 'rejected', 'moderation_id', mod.id);
  end if;

  select * into m from public.exam_marks where tenant_id = p_tenant_id and id = mod.exam_mark_id for update;
  if m.version <> mod.base_version then raise exception 'the mark changed after this adjustment was proposed' using errcode = 'P0409'; end if;
  select exam_term_id into v_term_id from public.exam_schedules where tenant_id = p_tenant_id and id = m.exam_schedule_id;
  v_level := private.exam_lock_level(p_tenant_id, v_term_id, m.exam_schedule_id);
  if v_level in ('verification','final') then raise exception 'marks are locked at level %', v_level using errcode = 'P0414'; end if;

  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.change_kind', 'moderation', true);
  perform set_config('exam.change_reason', mod.reason, true);
  update public.exam_marks set theory_marks = mod.proposed_theory, internal_marks = mod.proposed_internal, total_marks = mod.proposed_total,
         verification_status = 'moderated', verified_by_user_id = p_actor_user_id, verified_at = now(), updated_at = now()
   where id = m.id and tenant_id = m.tenant_id returning version into m.version;
  update public.exam_mark_moderations set status = 'approved', decided_by = p_actor_user_id, decided_at = now(), decision_reason = p_reason, applied_version = m.version where id = mod.id;
  perform private.audit(p_tenant_id, 'exams.moderation.approved', 'exam_mark', mod.exam_mark_id::text,
    jsonb_build_object('moderation_id', mod.id, 'from', mod.original_total, 'to', mod.proposed_total), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.marks.moderated',
    jsonb_build_object('schema_version', 1, 'exam_schedule_id', m.exam_schedule_id, 'exam_mark_id', m.id, 'moderation_id', mod.id, 'version', m.version),
    'examination.marks.moderated:' || mod.id::text);
  return jsonb_build_object('status', 'approved', 'moderation_id', mod.id, 'version', m.version);
end $$;
revoke all on function public.decide_exam_moderation(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_exam_moderation(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- L. Locking and reopening
-- ===========================================================================

create function public.lock_exam_scope(
  p_tenant_id uuid, p_term_id uuid, p_schedule_id uuid, p_level text, p_actor_user_id uuid, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_pending integer; v_total integer;
begin
  if p_level not in ('marks_submission','verification','final') then raise exception 'invalid lock level' using errcode = '22023'; end if;
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'exam term not found' using errcode = 'P0404'; end if;
  if p_schedule_id is not null and not exists (select 1 from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id and exam_term_id = p_term_id) then
    raise exception 'exam schedule not found in this term' using errcode = 'P0404';
  end if;
  if p_level in ('verification','final') then
    select count(*) filter (where m.verification_status in ('entered','rejected')), count(*) into v_pending, v_total
      from public.exam_marks m join public.exam_schedules s on s.tenant_id = m.tenant_id and s.id = m.exam_schedule_id
     where m.tenant_id = p_tenant_id and s.exam_term_id = p_term_id and (p_schedule_id is null or s.id = p_schedule_id);
    if v_total = 0 then raise exception 'there are no marks to lock' using errcode = 'P0422'; end if;
    if v_pending > 0 then raise exception '% mark(s) are not yet verified', v_pending using errcode = 'P0422'; end if;
  end if;
  update public.exam_locks set status = 'superseded'
   where tenant_id = p_tenant_id and exam_term_id = p_term_id and status = 'active' and exam_schedule_id is not distinct from p_schedule_id;
  insert into public.exam_locks (tenant_id, exam_term_id, exam_schedule_id, lock_level, locked_by, reason)
  values (p_tenant_id, p_term_id, p_schedule_id, p_level, p_actor_user_id, p_reason) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.locked', 'exam_term', p_term_id::text, jsonb_build_object('lock_id', v_id, 'level', p_level, 'schedule_id', p_schedule_id), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.marks.locked',
    jsonb_build_object('schema_version', 1, 'lock_id', v_id, 'exam_term_id', p_term_id, 'exam_schedule_id', p_schedule_id, 'level', p_level),
    'examination.marks.locked:' || v_id::text);
  return jsonb_build_object('lock_id', v_id, 'level', p_level);
end $$;
revoke all on function public.lock_exam_scope(uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.lock_exam_scope(uuid, uuid, uuid, text, uuid, text) to service_role;

create function public.reopen_exam_lock(p_tenant_id uuid, p_lock_id uuid, p_actor_user_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare l public.exam_locks%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reopening needs a reason of at least 10 characters' using errcode = '22023'; end if;
  select * into l from public.exam_locks where tenant_id = p_tenant_id and id = p_lock_id for update;
  if not found then raise exception 'lock not found' using errcode = 'P0404'; end if;
  if l.status <> 'active' then raise exception 'lock is already %', l.status using errcode = 'P0409'; end if;
  update public.exam_locks set status = 'reopened', reopened_by = p_actor_user_id, reopened_at = now(), reopen_reason = btrim(p_reason) where id = l.id;
  perform private.audit(p_tenant_id, 'exams.reopened', 'exam_term', l.exam_term_id::text,
    jsonb_build_object('lock_id', l.id, 'level', l.lock_level, 'reason', btrim(p_reason)), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.reopened',
    jsonb_build_object('schema_version', 1, 'lock_id', l.id, 'exam_term_id', l.exam_term_id, 'exam_schedule_id', l.exam_schedule_id),
    'examination.reopened:' || l.id::text);
  return jsonb_build_object('lock_id', l.id, 'status', 'reopened');
end $$;
revoke all on function public.reopen_exam_lock(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reopen_exam_lock(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- M. Results handoff (contract exam-results-handoff.v1)
-- ===========================================================================

create function public.request_exam_results_handoff(p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.exam_schedules%rowtype; t public.exam_terms%rowtype; l public.exam_locks%rowtype;
  v_payload jsonb; v_sha text; v_prev public.exam_results_handoffs%rowtype; v_ver integer; v_id uuid; v_unverified integer;
begin
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  select * into l from public.exam_locks where tenant_id = p_tenant_id and exam_term_id = t.id and status = 'active'
     and lock_level = 'final' and (exam_schedule_id is null or exam_schedule_id = s.id) order by locked_at desc limit 1;
  if not found then raise exception 'marks must be finally locked before handoff to Results' using errcode = 'P0422'; end if;
  select count(*) into v_unverified from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = s.id and verification_status in ('entered','rejected');
  if v_unverified > 0 then raise exception '% mark(s) are not verified', v_unverified using errcode = 'P0422'; end if;

  select jsonb_build_object(
    'contract', 'exam-results-handoff.v1', 'tenant_id', p_tenant_id, 'exam_term_id', t.id, 'term_code', t.term_code, 'exam_category', t.exam_category,
    'academic_session_id', t.academic_session_id, 'grading_scale_id', t.grading_scale_id, 'exam_schedule_id', s.id, 'class_id', s.class_id, 'subject_id', s.subject_id,
    'max_theory_marks', s.max_theory_marks, 'max_internal_marks', s.max_internal_marks, 'pass_marks', s.pass_marks, 'is_graded_only', s.is_graded_only,
    'lock', jsonb_build_object('lock_id', l.id, 'level', l.lock_level),
    'candidates', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', m.student_id, 'section_id', m.section_id, 'theory_marks', m.theory_marks, 'internal_marks', m.internal_marks, 'total_marks', m.total_marks,
        'attendance_flag', m.attendance_flag, 'mark_version', m.version, 'verification_status', m.verification_status,
        'moderation_ids', coalesce((select jsonb_agg(x.id order by x.id) from public.exam_mark_moderations x where x.tenant_id = m.tenant_id and x.exam_mark_id = m.id and x.status = 'approved'), '[]'::jsonb)
      ) order by m.student_id) from public.exam_marks m where m.tenant_id = p_tenant_id and m.exam_schedule_id = s.id), '[]'::jsonb)
  ) into v_payload;
  v_sha := encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex');

  select * into v_prev from public.exam_results_handoffs where tenant_id = p_tenant_id and exam_schedule_id = s.id and status <> 'superseded' order by source_version desc limit 1;
  if found and v_prev.payload_sha256 = v_sha and v_prev.status <> 'failed' then
    return jsonb_build_object('handoff_id', v_prev.id, 'source_version', v_prev.source_version, 'status', v_prev.status, 'payload_sha256', v_sha, 'replayed', true);
  end if;
  select coalesce(max(source_version), 0) + 1 into v_ver from public.exam_results_handoffs where tenant_id = p_tenant_id and exam_schedule_id = s.id;
  update public.exam_results_handoffs set status = 'superseded' where tenant_id = p_tenant_id and exam_schedule_id = s.id and status in ('pending','delivered','acknowledged');
  insert into public.exam_results_handoffs (tenant_id, exam_term_id, exam_schedule_id, source_version, payload_json, payload_sha256, idempotency_key, requested_by)
  values (p_tenant_id, t.id, s.id, v_ver, v_payload, v_sha, 'exam-handoff:' || s.id::text || ':' || v_sha, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.results.handoff_requested', 'exam_schedule', s.id::text, jsonb_build_object('handoff_id', v_id, 'source_version', v_ver), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.results.handoff_requested',
    jsonb_build_object('schema_version', 1, 'handoff_id', v_id, 'exam_schedule_id', s.id, 'source_version', v_ver, 'payload_sha256', v_sha, 'contract', 'exam-results-handoff.v1'),
    'examination.results.handoff_requested:' || v_id::text);
  return jsonb_build_object('handoff_id', v_id, 'source_version', v_ver, 'status', 'pending', 'payload_sha256', v_sha, 'replayed', false);
end $$;
revoke all on function public.request_exam_results_handoff(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_exam_results_handoff(uuid, uuid, uuid) to service_role;

-- Module 10 (or its adapter) reports the outcome; attempts and errors are kept for retry and reconciliation.
create function public.ack_exam_results_handoff(p_tenant_id uuid, p_handoff_id uuid, p_outcome text, p_error text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.exam_results_handoffs%rowtype;
begin
  if p_outcome not in ('delivered','acknowledged','failed') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into h from public.exam_results_handoffs where tenant_id = p_tenant_id and id = p_handoff_id for update;
  if not found then raise exception 'handoff not found' using errcode = 'P0404'; end if;
  if h.status = 'superseded' then raise exception 'handoff was superseded by a newer source version' using errcode = 'P0409'; end if;
  if h.status = 'acknowledged' then return jsonb_build_object('handoff_id', h.id, 'status', h.status, 'replayed', true); end if;
  update public.exam_results_handoffs set status = p_outcome, attempts = attempts + 1, last_error = case when p_outcome = 'failed' then left(p_error, 500) else null end,
         acknowledged_at = case when p_outcome = 'acknowledged' then now() else acknowledged_at end where id = h.id;
  if p_outcome = 'acknowledged' then
    perform public.emit_domain_event(p_tenant_id, 'examination.results.handoff_completed',
      jsonb_build_object('schema_version', 1, 'handoff_id', h.id, 'exam_schedule_id', h.exam_schedule_id, 'source_version', h.source_version),
      'examination.results.handoff_completed:' || h.id::text);
  end if;
  return jsonb_build_object('handoff_id', h.id, 'status', p_outcome, 'replayed', false);
end $$;
revoke all on function public.ack_exam_results_handoff(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ack_exam_results_handoff(uuid, uuid, text, text) to service_role;
