-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000053
-- Slice 6a: examination attendance, incidents, malpractice cases, rubrics and evaluations, re-evaluation / retotalling,
-- results-handoff holds and the demoted-candidate sitting cleanup.
--
-- Ownership: marks remain owned by the Slice 1 ledger. Every mark change made here (rubric application, re-evaluation, malpractice penalty)
-- goes through public.submit_exam_marks, so locks, versioning, history and verification reset all still apply. Module 10's
-- exam-results-handoff.v1 contract is unchanged; this migration only adds a guard that refuses a handoff while a malpractice case is open.
-- Additive only. Depends on 20261219000048..052.

-- ===========================================================================
-- A. Shared helpers
-- ===========================================================================
create function private.exam_immutable_row() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception '% is append-only evidence', tg_table_name using errcode = 'P0414';
end $$;
revoke all on function private.exam_immutable_row() from public, anon, authenticated;

-- True when p_user is the student, or one of the student's guardians holding the parent role. Parameterised by user (no auth.uid()), so it
-- works from service-role RPCs; RLS callers use the (select auth.uid()) form of it.
create function private.exam_acts_for_student(p_tenant_id uuid, p_student_id uuid, p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user_id is not null and (
    exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = p_user_id
              and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.role = 'student' and m.status = 'active'))
    or exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_user_id
                  and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.role = 'parent' and m.status = 'active')))
$$;
revoke all on function private.exam_acts_for_student(uuid, uuid, uuid) from public, anon;
grant execute on function private.exam_acts_for_student(uuid, uuid, uuid) to authenticated, service_role;

create function private.exam_safe_text(p text, p_min integer, p_max integer) returns boolean language sql immutable set search_path = ''
as $$ select p is not null and length(btrim(p)) between p_min and p_max and not private.exam_text_unsafe(p) $$;
revoke all on function private.exam_safe_text(text, integer, integer) from public, anon, authenticated;

-- The one place that changes a mark on behalf of a workflow: it keeps the other component, then calls the ledger's own submit function.
create function private.exam_change_marks(p_tenant_id uuid, p_schedule_id uuid, p_student_id uuid, p_theory numeric, p_internal numeric, p_actor uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m public.exam_marks%rowtype; v_res jsonb;
begin
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id;
  if not found then raise exception 'no mark exists for this candidate; enter marks first' using errcode = 'P0422'; end if;
  if m.attendance_flag <> 'present' then raise exception 'the candidate is recorded as %; correct attendance through the marks exception process', m.attendance_flag using errcode = 'P0422'; end if;
  v_res := public.submit_exam_marks(p_tenant_id, p_schedule_id, p_actor, null, p_key,
    jsonb_build_array(jsonb_build_object('student_id', p_student_id, 'section_id', m.section_id, 'theory_marks', coalesce(p_theory, m.theory_marks), 'internal_marks', coalesce(p_internal, m.internal_marks),
      'attendance_flag', 'present', 'remarks', 'workflow correction')), null, false);
  if v_res->>'status' <> 'applied' then raise exception 'the marks ledger refused the change: %', v_res->'errors' using errcode = 'P0422'; end if;
  return v_res;
end $$;
revoke all on function private.exam_change_marks(uuid, uuid, uuid, numeric, numeric, uuid, text) from public, anon, authenticated;

-- ===========================================================================
-- B. Attendance
-- ===========================================================================
create table public.exam_attendance_sheets (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  session_id    uuid not null,
  status        text not null default 'open' check (status in ('open','finalised')),
  finalised_by  uuid,
  finalised_at  timestamptz,
  present_count integer,
  absent_count  integer,
  constraint exam_attendance_sheets_unique unique (tenant_id, session_id),
  constraint exam_attendance_sheets_final check ((status = 'finalised') = (finalised_by is not null and finalised_at is not null)),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade
);
create table public.exam_attendance (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  session_id    uuid not null,
  student_id    uuid not null,
  status        text not null check (status in ('present','absent','late','left_early','withdrawn')),
  arrival_at    timestamptz,
  departure_at  timestamptz,
  note          text,
  version       integer not null default 1,
  marked_by     uuid not null,
  marked_at     timestamptz not null default now(),
  updated_by    uuid not null,
  updated_at    timestamptz not null default now(),
  constraint exam_attendance_unique unique (tenant_id, session_id, student_id),
  constraint exam_attendance_tenant_id_id unique (tenant_id, id),
  constraint exam_attendance_times check (departure_at is null or arrival_at is null or departure_at >= arrival_at),
  constraint exam_attendance_note check (note is null or private.exam_safe_text(note, 1, 500)),
  -- only a candidate who is on this sitting can have attendance
  foreign key (tenant_id, session_id, student_id) references public.exam_session_candidates (tenant_id, session_id, student_id) on delete restrict
);
create table public.exam_attendance_events (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  attendance_id uuid not null,
  seq           bigint generated always as identity,
  event_kind    text not null check (event_kind in ('marked','corrected')),
  from_status   text,
  to_status     text not null,
  reason        text,
  actor_user_id uuid not null,
  at            timestamptz not null default now(),
  foreign key (tenant_id, attendance_id) references public.exam_attendance (tenant_id, id) on delete cascade
);
create index exam_attendance_events_idx on public.exam_attendance_events (tenant_id, attendance_id, seq);
create trigger exam_attendance_events_immutable before update or delete on public.exam_attendance_events for each row execute function private.exam_immutable_row();

create function public.mark_exam_attendance(p_tenant_id uuid, p_actor_user_id uuid, p_session_id uuid, p_rows jsonb, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.exam_sessions%rowtype; es public.exam_schedules%rowtype; sh public.exam_attendance_sheets%rowtype; r jsonb; v_student uuid; v_status text; a public.exam_attendance%rowtype;
  v_new integer := 0; v_chg integer := 0; v_same integer := 0; v_arr timestamptz; v_dep timestamptz; v_corr boolean; v_errors jsonb := '[]'::jsonb; i integer := 0;
begin
  if private.jt(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'rows must be a list of 1 to 500 entries' using errcode = '22023'; end if;
  select * into s from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for share;
  if not found then raise exception 'sitting not found' using errcode = 'P0404'; end if;
  if s.status <> 'published' then raise exception 'attendance is recorded only for a published sitting' using errcode = 'P0422'; end if;
  if now() < s.starts_at - interval '1 hour' then raise exception 'attendance opens one hour before the sitting' using errcode = 'P0422'; end if;
  select * into es from public.exam_schedules where id = s.exam_schedule_id;
  if private.exam_lock_level(p_tenant_id, es.exam_term_id, es.id) is not null then raise exception 'marks are locked for this examination; attendance can no longer change' using errcode = 'P0414'; end if;
  insert into public.exam_attendance_sheets (tenant_id, session_id) values (p_tenant_id, p_session_id) on conflict (tenant_id, session_id) do nothing;
  select * into sh from public.exam_attendance_sheets where tenant_id = p_tenant_id and session_id = p_session_id for update;
  v_corr := sh.status = 'finalised';
  if v_corr and not private.exam_safe_text(p_reason, 5, 500) then raise exception 'a correction after finalisation needs a reason' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      v_student := (r->>'student_id')::uuid; v_status := r->>'status'; v_arr := nullif(r->>'arrival_at', '')::timestamptz; v_dep := nullif(r->>'departure_at', '')::timestamptz;
    exception when others then v_errors := v_errors || jsonb_build_object('row', i, 'code', 'invalid_value'); continue; end;
    if v_status not in ('present','absent','late','left_early','withdrawn') then v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'invalid_status'); continue; end if;
    if not exists (select 1 from public.exam_session_candidates c where c.tenant_id = p_tenant_id and c.session_id = p_session_id and c.student_id = v_student and c.status = 'active') then
      v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'not_a_candidate'); continue;
    end if;
    if v_status in ('absent') and (v_arr is not null or v_dep is not null) then v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'absent_with_times'); continue; end if;
    if v_dep is not null and v_arr is not null and v_dep < v_arr then v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'departure_before_arrival'); continue; end if;
    if r->>'note' is not null and not private.exam_safe_text(r->>'note', 1, 500) then v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'invalid_note'); continue; end if;
  end loop;
  if jsonb_array_length(v_errors) > 0 then return jsonb_build_object('status', 'rejected', 'errors', v_errors); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_student := (r->>'student_id')::uuid; v_status := r->>'status';
    select * into a from public.exam_attendance where tenant_id = p_tenant_id and session_id = p_session_id and student_id = v_student for update;
    if not found then
      insert into public.exam_attendance (tenant_id, session_id, student_id, status, arrival_at, departure_at, note, marked_by, updated_by)
      values (p_tenant_id, p_session_id, v_student, v_status, nullif(r->>'arrival_at', '')::timestamptz, nullif(r->>'departure_at', '')::timestamptz, nullif(btrim(coalesce(r->>'note', '')), ''), p_actor_user_id, p_actor_user_id) returning * into a;
      insert into public.exam_attendance_events (tenant_id, attendance_id, event_kind, to_status, reason, actor_user_id) values (p_tenant_id, a.id, case when v_corr then 'corrected' else 'marked' end, v_status, case when v_corr then btrim(p_reason) end, p_actor_user_id);
      v_new := v_new + 1;
    elsif a.status = v_status and a.arrival_at is not distinct from nullif(r->>'arrival_at', '')::timestamptz and a.departure_at is not distinct from nullif(r->>'departure_at', '')::timestamptz then
      v_same := v_same + 1;
    else
      if v_corr or a.status <> v_status then null; end if;
      update public.exam_attendance set status = v_status, arrival_at = nullif(r->>'arrival_at', '')::timestamptz, departure_at = nullif(r->>'departure_at', '')::timestamptz,
        note = coalesce(nullif(btrim(coalesce(r->>'note', '')), ''), note), version = version + 1, updated_by = p_actor_user_id, updated_at = now() where id = a.id;
      insert into public.exam_attendance_events (tenant_id, attendance_id, event_kind, from_status, to_status, reason, actor_user_id)
      values (p_tenant_id, a.id, case when v_corr then 'corrected' else 'marked' end, a.status, v_status, nullif(btrim(coalesce(p_reason, '')), ''), p_actor_user_id);
      v_chg := v_chg + 1;
    end if;
  end loop;
  perform private.audit(p_tenant_id, 'exams.attendance.marked', 'exam_session', p_session_id::text, jsonb_build_object('new', v_new, 'changed', v_chg, 'corrected', v_corr), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'new', v_new, 'changed', v_chg, 'unchanged', v_same, 'correction', v_corr);
end $$;
revoke all on function public.mark_exam_attendance(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.mark_exam_attendance(uuid, uuid, uuid, jsonb, text) to service_role;

create function public.finalise_exam_attendance(p_tenant_id uuid, p_actor_user_id uuid, p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sh public.exam_attendance_sheets%rowtype; v_missing integer; v_pres integer; v_abs integer;
begin
  select * into sh from public.exam_attendance_sheets where tenant_id = p_tenant_id and session_id = p_session_id for update;
  if not found then raise exception 'no attendance has been recorded for this sitting' using errcode = 'P0422'; end if;
  if sh.status = 'finalised' then return jsonb_build_object('status', 'finalised', 'replayed', true, 'present', sh.present_count, 'absent', sh.absent_count); end if;
  select count(*) into v_missing from public.exam_session_candidates c where c.tenant_id = p_tenant_id and c.session_id = p_session_id and c.status = 'active'
     and not exists (select 1 from public.exam_attendance a where a.tenant_id = c.tenant_id and a.session_id = c.session_id and a.student_id = c.student_id);
  if v_missing > 0 then raise exception '% candidate(s) have no attendance recorded', v_missing using errcode = 'P0422'; end if;
  select count(*) filter (where a.status <> 'absent'), count(*) filter (where a.status = 'absent') into v_pres, v_abs
    from public.exam_attendance a join public.exam_session_candidates c on c.tenant_id = a.tenant_id and c.session_id = a.session_id and c.student_id = a.student_id and c.status = 'active'
   where a.tenant_id = p_tenant_id and a.session_id = p_session_id;
  update public.exam_attendance_sheets set status = 'finalised', finalised_by = p_actor_user_id, finalised_at = now(), present_count = v_pres, absent_count = v_abs where id = sh.id;
  perform private.audit(p_tenant_id, 'exams.attendance.finalised', 'exam_session', p_session_id::text, jsonb_build_object('present', v_pres, 'absent', v_abs), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.attendance.finalised', jsonb_build_object('schema_version', 1, 'session_id', p_session_id, 'present', v_pres, 'absent', v_abs), 'examination.attendance.finalised:' || sh.id::text);
  return jsonb_build_object('status', 'finalised', 'replayed', false, 'present', v_pres, 'absent', v_abs);
end $$;
revoke all on function public.finalise_exam_attendance(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.finalise_exam_attendance(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- C. Incidents
-- ===========================================================================
create table public.exam_incidents (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  code         text not null,
  session_id   uuid not null,
  student_id   uuid,
  kind         text not null check (kind in ('medical','disruption','late_arrival','paper_issue','facility','invigilator','suspected_malpractice','other')),
  severity     text not null check (severity in ('low','medium','high','critical')),
  description  text not null,
  status       text not null default 'open' check (status in ('open','under_review','resolved','escalated')),
  reported_by  uuid not null,
  reported_at  timestamptz not null default now(),
  resolved_by  uuid,
  resolved_at  timestamptz,
  resolution   text,
  constraint exam_incidents_code unique (tenant_id, code),
  constraint exam_incidents_tenant_id_id unique (tenant_id, id),
  constraint exam_incidents_description check (private.exam_safe_text(description, 5, 2000)),
  constraint exam_incidents_resolution check ((status = 'resolved') = (resolved_by is not null and resolution is not null) and (resolution is null or private.exam_safe_text(resolution, 5, 1000))),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index exam_incidents_session_idx on public.exam_incidents (tenant_id, session_id, status);
create table public.exam_incident_events (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  incident_id uuid not null,
  seq         bigint generated always as identity,
  event_kind  text not null check (event_kind in ('reported','note','status_changed','resolved','escalated')),
  details     text,
  actor_user_id uuid not null,
  at          timestamptz not null default now(),
  constraint exam_incident_events_details check (details is null or private.exam_safe_text(details, 1, 2000)),
  foreign key (tenant_id, incident_id) references public.exam_incidents (tenant_id, id) on delete cascade
);
create index exam_incident_events_idx on public.exam_incident_events (tenant_id, incident_id, seq);
create trigger exam_incident_events_immutable before update or delete on public.exam_incident_events for each row execute function private.exam_immutable_row();

create function public.report_exam_incident(p_tenant_id uuid, p_actor_user_id uuid, p_session_id uuid, p_student_id uuid, p_kind text, p_severity text, p_description text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer; v_code text; v_id uuid;
begin
  if not exists (select 1 from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id) then raise exception 'sitting not found' using errcode = 'P0404'; end if;
  if p_student_id is not null and not exists (select 1 from public.exam_session_candidates where tenant_id = p_tenant_id and session_id = p_session_id and student_id = p_student_id) then
    raise exception 'the student is not a candidate of this sitting' using errcode = '22023';
  end if;
  if not private.exam_safe_text(p_description, 5, 2000) then raise exception 'description must be 5 to 2000 safe characters' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_inc:' || p_tenant_id::text, 0));
  select coalesce(max((substring(code from '[0-9]+$'))::integer), 0) + 1 into v_n from public.exam_incidents where tenant_id = p_tenant_id;
  v_code := 'INC-' || lpad(v_n::text, 6, '0');
  insert into public.exam_incidents (tenant_id, code, session_id, student_id, kind, severity, description, reported_by) values (p_tenant_id, v_code, p_session_id, p_student_id, p_kind, p_severity, btrim(p_description), p_actor_user_id) returning id into v_id;
  insert into public.exam_incident_events (tenant_id, incident_id, event_kind, actor_user_id) values (p_tenant_id, v_id, 'reported', p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.incident.reported', 'exam_incident', v_id::text, jsonb_build_object('code', v_code, 'kind', p_kind, 'severity', p_severity), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.incident.reported', jsonb_build_object('schema_version', 1, 'incident_id', v_id, 'session_id', p_session_id, 'kind', p_kind, 'severity', p_severity), 'examination.incident.reported:' || v_id::text);
  return jsonb_build_object('status', 'applied', 'incident_id', v_id, 'code', v_code);
end $$;
revoke all on function public.report_exam_incident(uuid, uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.report_exam_incident(uuid, uuid, uuid, uuid, text, text, text) to service_role;

-- Add a note, start a review or resolve. High and critical incidents cannot be resolved by whoever reported them.
create function public.update_exam_incident(p_tenant_id uuid, p_actor_user_id uuid, p_incident_id uuid, p_action text, p_text text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.exam_incidents%rowtype;
begin
  if p_action not in ('note','review','resolve') then raise exception 'action must be note, review or resolve' using errcode = '22023'; end if;
  if not private.exam_safe_text(p_text, 5, 2000) then raise exception 'text must be 5 to 2000 safe characters' using errcode = '22023'; end if;
  select * into i from public.exam_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  if i.status in ('resolved') then
    if p_action = 'resolve' and i.resolved_by = p_actor_user_id then return jsonb_build_object('status', 'resolved', 'replayed', true); end if;
    raise exception 'the incident is already resolved' using errcode = 'P0414';
  end if;
  if p_action = 'note' then
    insert into public.exam_incident_events (tenant_id, incident_id, event_kind, details, actor_user_id) values (p_tenant_id, i.id, 'note', btrim(p_text), p_actor_user_id);
  elsif p_action = 'review' then
    update public.exam_incidents set status = 'under_review' where id = i.id;
    insert into public.exam_incident_events (tenant_id, incident_id, event_kind, details, actor_user_id) values (p_tenant_id, i.id, 'status_changed', btrim(p_text), p_actor_user_id);
  else
    if i.severity in ('high','critical') and i.reported_by = p_actor_user_id then raise exception 'a % incident cannot be resolved by its reporter', i.severity using errcode = '42501'; end if;
    update public.exam_incidents set status = 'resolved', resolved_by = p_actor_user_id, resolved_at = now(), resolution = btrim(p_text) where id = i.id;
    insert into public.exam_incident_events (tenant_id, incident_id, event_kind, details, actor_user_id) values (p_tenant_id, i.id, 'resolved', btrim(p_text), p_actor_user_id);
  end if;
  perform private.audit(p_tenant_id, 'exams.incident.' || p_action, 'exam_incident', i.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', case p_action when 'resolve' then 'resolved' when 'review' then 'under_review' else i.status end, 'replayed', false);
end $$;
revoke all on function public.update_exam_incident(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.update_exam_incident(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- D. Malpractice
-- ===========================================================================
create table public.exam_malpractice_cases (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  code             text not null,
  session_id       uuid not null,
  exam_schedule_id uuid not null,
  student_id       uuid not null,
  incident_id      uuid,
  allegation_kind  text not null check (allegation_kind in ('copying','impersonation','unauthorised_material','communication','disruption','paper_leak','other')),
  summary          text not null,
  status           text not null default 'reported' check (status in ('reported','under_investigation','decided','appealed','closed')),
  reported_by      uuid not null,
  reported_at      timestamptz not null default now(),
  investigator_id  uuid,
  decision         text check (decision in ('dismissed','warning','marks_deduction','paper_cancelled','term_disqualified')),
  penalty_marks    numeric(6,2),
  decision_reason  text,
  decided_by       uuid,
  decided_at       timestamptz,
  decision_version integer not null default 0,
  appeal_reason    text,
  penalty_applied_by uuid,
  penalty_applied_at timestamptz,
  closed_by        uuid,
  closed_at        timestamptz,
  constraint exam_malpractice_cases_code unique (tenant_id, code),
  constraint exam_malpractice_cases_tenant_id_id unique (tenant_id, id),
  constraint exam_malpractice_cases_summary check (private.exam_safe_text(summary, 5, 2000)),
  constraint exam_malpractice_investigator check (investigator_id is null or investigator_id <> reported_by),
  constraint exam_malpractice_decider check (decided_by is null or (decided_by <> reported_by and decided_by is distinct from investigator_id)),
  constraint exam_malpractice_penalty check ((decision = 'marks_deduction') = (penalty_marks is not null) and (penalty_marks is null or penalty_marks > 0)),
  constraint exam_malpractice_decided check ((status in ('decided','appealed','closed') and decision_version > 0) = (decision is not null) or status = 'appealed'),
  constraint exam_malpractice_reason check (decision_reason is null or private.exam_safe_text(decision_reason, 5, 2000)),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, incident_id) references public.exam_incidents (tenant_id, id) on delete restrict
);
create unique index exam_malpractice_one_open on public.exam_malpractice_cases (tenant_id, exam_schedule_id, student_id) where status <> 'closed';
create index exam_malpractice_schedule_idx on public.exam_malpractice_cases (tenant_id, exam_schedule_id, status);
create table public.exam_malpractice_evidence (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  case_id      uuid not null,
  kind         text not null check (kind in ('note','statement','artifact')),
  body         text,
  artifact_ref text,
  sha256       text not null,
  added_by     uuid not null,
  added_at     timestamptz not null default now(),
  constraint exam_malpractice_evidence_body check (body is null or private.exam_safe_text(body, 1, 4000)),
  constraint exam_malpractice_evidence_content check (body is not null or artifact_ref is not null),
  constraint exam_malpractice_evidence_private check (artifact_ref is null or (artifact_ref !~* '^https?://' and length(artifact_ref) <= 300)),
  foreign key (tenant_id, case_id) references public.exam_malpractice_cases (tenant_id, id) on delete restrict
);
create index exam_malpractice_evidence_idx on public.exam_malpractice_evidence (tenant_id, case_id, added_at);
create trigger exam_malpractice_evidence_immutable before update or delete on public.exam_malpractice_evidence for each row execute function private.exam_immutable_row();
create table public.exam_malpractice_events (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  case_id     uuid not null,
  seq         bigint generated always as identity,
  event_kind  text not null,
  from_status text,
  to_status   text,
  details     jsonb not null default '{}'::jsonb,
  actor_user_id uuid not null,
  at          timestamptz not null default now(),
  foreign key (tenant_id, case_id) references public.exam_malpractice_cases (tenant_id, id) on delete restrict
);
create index exam_malpractice_events_idx on public.exam_malpractice_events (tenant_id, case_id, seq);
create trigger exam_malpractice_events_immutable before update or delete on public.exam_malpractice_events for each row execute function private.exam_immutable_row();

create function private.exam_malpractice_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'malpractice cases are never deleted' using errcode = 'P0414'; end if;
  if new.tenant_id <> old.tenant_id or new.code <> old.code or new.session_id <> old.session_id or new.exam_schedule_id <> old.exam_schedule_id or new.student_id <> old.student_id
     or new.reported_by <> old.reported_by or new.allegation_kind <> old.allegation_kind or new.summary <> old.summary or new.incident_id is distinct from old.incident_id then
    raise exception 'the identity of a malpractice case is immutable' using errcode = 'P0414';
  end if;
  if old.status = 'closed' then raise exception 'a closed case cannot change' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'reported' and new.status = 'under_investigation') or (old.status = 'under_investigation' and new.status = 'decided')
          or (old.status = 'decided' and new.status in ('appealed','closed')) or (old.status = 'appealed' and new.status = 'decided')) then
    raise exception 'invalid malpractice transition % to %', old.status, new.status using errcode = 'P0414';
  end if;
  return new;
end $$;
revoke all on function private.exam_malpractice_guard() from public, anon, authenticated;
create trigger exam_malpractice_cases_guard before update or delete on public.exam_malpractice_cases for each row execute function private.exam_malpractice_guard();

-- While a case is open the school cannot hand the marks of that examination to Results.
create function private.exam_handoff_hold_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_code text;
begin
  select code into v_code from public.exam_malpractice_cases where tenant_id = new.tenant_id and exam_schedule_id = new.exam_schedule_id and status <> 'closed' order by code limit 1;
  if v_code is not null then raise exception 'malpractice case % is still open for this examination; close it before handing results over', v_code using errcode = 'P0422'; end if;
  return new;
end $$;
revoke all on function private.exam_handoff_hold_guard() from public, anon, authenticated;
create trigger exam_results_handoffs_hold before insert on public.exam_results_handoffs for each row execute function private.exam_handoff_hold_guard();

create function private.exam_mp_event(p_tenant uuid, p_case uuid, p_kind text, p_from text, p_to text, p_details jsonb, p_actor uuid) returns void
language sql security definer set search_path = ''
as $$ insert into public.exam_malpractice_events (tenant_id, case_id, event_kind, from_status, to_status, details, actor_user_id) values (p_tenant, p_case, p_kind, p_from, p_to, p_details, p_actor) $$;
revoke all on function private.exam_mp_event(uuid, uuid, text, text, text, jsonb, uuid) from public, anon, authenticated;

create function public.open_exam_malpractice_case(p_tenant_id uuid, p_actor_user_id uuid, p_session_id uuid, p_student_id uuid, p_allegation_kind text, p_summary text, p_incident_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.exam_sessions%rowtype; v_n integer; v_code text; v_id uuid; v_existing public.exam_malpractice_cases%rowtype;
begin
  select * into s from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id;
  if not found then raise exception 'sitting not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.exam_session_candidates where tenant_id = p_tenant_id and session_id = p_session_id and student_id = p_student_id) then raise exception 'the student is not a candidate of this sitting' using errcode = '22023'; end if;
  if p_incident_id is not null and not exists (select 1 from public.exam_incidents where tenant_id = p_tenant_id and id = p_incident_id and session_id = p_session_id) then raise exception 'incident not found for this sitting' using errcode = 'P0404'; end if;
  select * into v_existing from public.exam_malpractice_cases where tenant_id = p_tenant_id and exam_schedule_id = s.exam_schedule_id and student_id = p_student_id and status <> 'closed';
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'case_id', v_existing.id, 'code', v_existing.code); end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_mp:' || p_tenant_id::text, 0));
  select coalesce(max((substring(code from '[0-9]+$'))::integer), 0) + 1 into v_n from public.exam_malpractice_cases where tenant_id = p_tenant_id;
  v_code := 'MP-' || lpad(v_n::text, 6, '0');
  insert into public.exam_malpractice_cases (tenant_id, code, session_id, exam_schedule_id, student_id, incident_id, allegation_kind, summary, reported_by)
  values (p_tenant_id, v_code, p_session_id, s.exam_schedule_id, p_student_id, p_incident_id, p_allegation_kind, btrim(p_summary), p_actor_user_id) returning id into v_id;
  perform private.exam_mp_event(p_tenant_id, v_id, 'reported', null, 'reported', jsonb_build_object('allegation_kind', p_allegation_kind), p_actor_user_id);
  if p_incident_id is not null then
    update public.exam_incidents set status = 'escalated' where id = p_incident_id and status in ('open','under_review');
    insert into public.exam_incident_events (tenant_id, incident_id, event_kind, details, actor_user_id) values (p_tenant_id, p_incident_id, 'escalated', 'escalated to case ' || v_code, p_actor_user_id);
  end if;
  perform private.audit(p_tenant_id, 'exams.malpractice.opened', 'exam_malpractice_case', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.malpractice.opened', jsonb_build_object('schema_version', 1, 'case_id', v_id, 'exam_schedule_id', s.exam_schedule_id), 'examination.malpractice.opened:' || v_id::text);
  return jsonb_build_object('status', 'applied', 'replayed', false, 'case_id', v_id, 'code', v_code);
end $$;
revoke all on function public.open_exam_malpractice_case(uuid, uuid, uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.open_exam_malpractice_case(uuid, uuid, uuid, uuid, text, text, uuid) to service_role;

create function public.assign_exam_malpractice_investigator(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_investigator_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype;
begin
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'under_investigation' and c.investigator_id = p_investigator_user_id then return jsonb_build_object('status', c.status, 'replayed', true); end if;
  if c.status <> 'reported' then raise exception 'the case is %', c.status using errcode = 'P0409'; end if;
  if p_investigator_user_id = c.reported_by then raise exception 'the reporter cannot investigate their own report' using errcode = '42501'; end if;
  if not exists (select 1 from public.tenant_memberships where tenant_id = p_tenant_id and user_id = p_investigator_user_id and status = 'active' and role in ('super_admin','principal','admin_staff','teacher')) then raise exception 'the investigator must be an active staff member' using errcode = '22023'; end if;
  update public.exam_malpractice_cases set status = 'under_investigation', investigator_id = p_investigator_user_id where id = c.id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'investigator_assigned', 'reported', 'under_investigation', '{}'::jsonb, p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.malpractice.investigation_started', 'exam_malpractice_case', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'under_investigation', 'replayed', false);
end $$;
revoke all on function public.assign_exam_malpractice_investigator(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_exam_malpractice_investigator(uuid, uuid, uuid, uuid) to service_role;

create function public.add_exam_malpractice_evidence(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_kind text, p_body text, p_artifact_ref text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype; v_sha text; v_id uuid;
begin
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'closed' then raise exception 'the case is closed' using errcode = 'P0414'; end if;
  if p_artifact_ref is not null and btrim(p_artifact_ref) ~* '^https?://' then raise exception 'an evidence artifact must be a private storage key, never a URL' using errcode = '22023'; end if;
  v_sha := private.exam_sha_text(coalesce(p_kind, '') || '|' || coalesce(p_body, '') || '|' || coalesce(p_artifact_ref, ''));
  insert into public.exam_malpractice_evidence (tenant_id, case_id, kind, body, artifact_ref, sha256, added_by) values (p_tenant_id, c.id, p_kind, nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_artifact_ref, '')), ''), v_sha, p_actor_user_id) returning id into v_id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'evidence_added', c.status, c.status, jsonb_build_object('evidence_id', v_id, 'kind', p_kind), p_actor_user_id);
  return jsonb_build_object('status', 'applied', 'evidence_id', v_id, 'sha256', v_sha);
end $$;
revoke all on function public.add_exam_malpractice_evidence(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.add_exam_malpractice_evidence(uuid, uuid, uuid, text, text, text) to service_role;

-- The decider is neither the reporter nor the investigator; on appeal also not anyone who decided before. Any penalty needs evidence on file.
create function public.decide_exam_malpractice_case(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_decision text, p_penalty_marks numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype; v_ev integer; v_prior boolean;
begin
  if p_decision not in ('dismissed','warning','marks_deduction','paper_cancelled','term_disqualified') then raise exception 'unsupported decision' using errcode = '22023'; end if;
  if not private.exam_safe_text(p_reason, 5, 2000) then raise exception 'a decision needs a reason' using errcode = '22023'; end if;
  if (p_decision = 'marks_deduction') <> (p_penalty_marks is not null) then raise exception 'penalty_marks is required for, and only for, a marks deduction' using errcode = '22023'; end if;
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status not in ('under_investigation','appealed') then
    if c.status = 'decided' and c.decided_by = p_actor_user_id and c.decision = p_decision then return jsonb_build_object('status', 'decided', 'replayed', true); end if;
    raise exception 'the case is %', c.status using errcode = 'P0409';
  end if;
  if p_actor_user_id in (c.reported_by, c.investigator_id) then raise exception 'the reporter and the investigator cannot decide the case' using errcode = '42501'; end if;
  select exists (select 1 from public.exam_malpractice_events where case_id = c.id and event_kind = 'decided' and actor_user_id = p_actor_user_id) into v_prior;
  if v_prior then raise exception 'an appeal must be decided by someone who did not decide before' using errcode = '42501'; end if;
  select count(*) into v_ev from public.exam_malpractice_evidence where case_id = c.id;
  if p_decision not in ('dismissed') and v_ev = 0 then raise exception 'a penalty needs evidence on file' using errcode = 'P0422'; end if;
  update public.exam_malpractice_cases set status = 'decided', decision = p_decision, penalty_marks = p_penalty_marks, decision_reason = btrim(p_reason), decided_by = p_actor_user_id, decided_at = now(),
    decision_version = decision_version + 1, penalty_applied_by = null, penalty_applied_at = null where id = c.id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'decided', c.status, 'decided', jsonb_build_object('decision', p_decision, 'version', c.decision_version + 1), p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.malpractice.decided', 'exam_malpractice_case', c.id::text, jsonb_build_object('decision', p_decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'decided', 'replayed', false, 'decision_version', c.decision_version + 1);
end $$;
revoke all on function public.decide_exam_malpractice_case(uuid, uuid, uuid, text, numeric, text) from public, anon, authenticated;
grant execute on function public.decide_exam_malpractice_case(uuid, uuid, uuid, text, numeric, text) to service_role;

-- The candidate (or guardian) may appeal a decision once its penalty has not been closed out. p_as_candidate makes the database check identity.
create function public.appeal_exam_malpractice_decision(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_reason text, p_as_candidate boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype;
begin
  if not private.exam_safe_text(p_reason, 10, 2000) then raise exception 'an appeal needs a reason of 10 to 2000 safe characters' using errcode = '22023'; end if;
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if p_as_candidate and not private.exam_acts_for_student(p_tenant_id, c.student_id, p_actor_user_id) then raise exception 'not your case' using errcode = 'P0404'; end if;
  if c.status = 'appealed' then return jsonb_build_object('status', 'appealed', 'replayed', true); end if;
  if c.status <> 'decided' then raise exception 'only a decided case can be appealed' using errcode = 'P0409'; end if;
  if c.penalty_applied_at is not null then raise exception 'the penalty has been applied to the marks; the case can only be reopened through the marks exception process' using errcode = 'P0414'; end if;
  update public.exam_malpractice_cases set status = 'appealed', appeal_reason = btrim(p_reason) where id = c.id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'appealed', 'decided', 'appealed', '{}'::jsonb, p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.malpractice.appealed', 'exam_malpractice_case', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'appealed', 'replayed', false);
end $$;
revoke all on function public.appeal_exam_malpractice_decision(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.appeal_exam_malpractice_decision(uuid, uuid, uuid, text, boolean) to service_role;

-- Penalties that change marks are applied through the marks ledger (versioned, lock-aware). A locked scope refuses: reopen it first.
create function public.apply_exam_malpractice_penalty(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype; m public.exam_marks%rowtype; v_theory numeric;
begin
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status <> 'decided' then raise exception 'only a decided case has a penalty to apply' using errcode = 'P0409'; end if;
  if c.penalty_applied_at is not null then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  if p_actor_user_id = c.decided_by then raise exception 'the decider cannot also apply the penalty' using errcode = '42501'; end if;
  if c.decision in ('paper_cancelled','marks_deduction') then
    select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = c.exam_schedule_id and student_id = c.student_id;
    if not found then raise exception 'no marks exist for this candidate; enter marks before applying the penalty' using errcode = 'P0422'; end if;
      v_theory := case c.decision when 'paper_cancelled' then 0 else greatest(coalesce(m.theory_marks, 0) - c.penalty_marks, 0) end;
      perform private.exam_change_marks(p_tenant_id, c.exam_schedule_id, c.student_id, v_theory, null, p_actor_user_id, 'mp-penalty:' || c.id::text || ':' || c.decision_version);
  end if;
  update public.exam_malpractice_cases set penalty_applied_by = p_actor_user_id, penalty_applied_at = now() where id = c.id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'penalty_applied', 'decided', 'decided', jsonb_build_object('decision', c.decision), p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.malpractice.penalty_applied', 'exam_malpractice_case', c.id::text, jsonb_build_object('decision', c.decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false);
end $$;
revoke all on function public.apply_exam_malpractice_penalty(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_exam_malpractice_penalty(uuid, uuid, uuid) to service_role;

create function public.close_exam_malpractice_case(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_malpractice_cases%rowtype;
begin
  select * into c from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'closed' then return jsonb_build_object('status', 'closed', 'replayed', true); end if;
  if c.status <> 'decided' then raise exception 'only a decided case can be closed' using errcode = 'P0409'; end if;
  if c.decision in ('paper_cancelled','marks_deduction') and c.penalty_applied_at is null then raise exception 'apply the penalty to the marks before closing the case' using errcode = 'P0422'; end if;
  update public.exam_malpractice_cases set status = 'closed', closed_by = p_actor_user_id, closed_at = now() where id = c.id;
  perform private.exam_mp_event(p_tenant_id, c.id, 'closed', 'decided', 'closed', '{}'::jsonb, p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.malpractice.closed', 'exam_malpractice_case', c.id::text, jsonb_build_object('decision', c.decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'closed', 'replayed', false);
end $$;
revoke all on function public.close_exam_malpractice_case(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.close_exam_malpractice_case(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- E. Rubrics and evaluations
-- ===========================================================================
create function private.exam_rubric_check(p_cfg jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare c jsonb; v_codes text[] := '{}'; l jsonb; v_prev numeric; v_mode text;
begin
  if private.jt(p_cfg) <> 'object' then return 'configuration must be an object'; end if;
  v_mode := coalesce(p_cfg->>'scoring_mode', 'free');
  if v_mode not in ('free','levels') then return 'scoring_mode must be free or levels'; end if;
  if private.jt(p_cfg->'criteria') <> 'array' or jsonb_array_length(p_cfg->'criteria') not between 1 and 20 then return 'a rubric needs 1 to 20 criteria'; end if;
  for c in select * from jsonb_array_elements(p_cfg->'criteria') loop
    if private.jt(c) <> 'object' or coalesce(c->>'code', '') !~ '^[A-Z0-9_]{1,12}$' or (c->>'code') = any(v_codes) then return 'criterion codes must be unique, upper-case, up to 12 characters'; end if;
    v_codes := v_codes || (c->>'code');
    if not private.exam_safe_text(c->>'title', 1, 120) then return 'criterion ' || (c->>'code') || ' needs a safe title'; end if;
    if private.jt(c->'max_marks') <> 'number' or (c->>'max_marks')::numeric <= 0 or (c->>'max_marks')::numeric > 100 then return 'criterion ' || (c->>'code') || ' needs max_marks between 0 and 100'; end if;
    if v_mode = 'levels' then
      if private.jt(c->'levels') <> 'array' or jsonb_array_length(c->'levels') not between 2 and 8 then return 'criterion ' || (c->>'code') || ' needs 2 to 8 levels'; end if;
      v_prev := -1;
      for l in select * from jsonb_array_elements(c->'levels') loop
        if private.jt(l->'marks') <> 'number' or (l->>'marks')::numeric <= v_prev or (l->>'marks')::numeric > (c->>'max_marks')::numeric or not private.exam_safe_text(l->>'label', 1, 60) then
          return 'criterion ' || (c->>'code') || ' levels must have safe labels and strictly increasing marks up to max_marks';
        end if;
        v_prev := (l->>'marks')::numeric;
      end loop;
      if v_prev <> (c->>'max_marks')::numeric then return 'criterion ' || (c->>'code') || ' top level must equal max_marks'; end if;
    end if;
  end loop;
  return null;
end $$;
revoke all on function private.exam_rubric_check(jsonb) from public, anon, authenticated;

create table public.exam_rubrics (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  code       text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  name       text not null check (length(btrim(name)) between 1 and 120),
  subject_id uuid not null,
  class_id   uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint exam_rubrics_unique unique (tenant_id, code),
  constraint exam_rubrics_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete restrict
);
create table public.exam_rubric_versions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  rubric_id    uuid not null,
  version      integer not null check (version >= 1),
  status       text not null default 'draft' check (status in ('draft','approved','retired')),
  config       jsonb not null,
  total_marks  numeric(7,2),
  config_sha   text,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  approved_by  uuid,
  approved_at  timestamptz,
  constraint exam_rubric_versions_unique unique (tenant_id, rubric_id, version),
  constraint exam_rubric_versions_tenant_id_id unique (tenant_id, id),
  constraint exam_rubric_versions_checker check (approved_by is null or approved_by <> created_by),
  constraint exam_rubric_versions_approved check ((status = 'approved') <= (approved_by is not null and config_sha is not null)),
  foreign key (tenant_id, rubric_id) references public.exam_rubrics (tenant_id, id) on delete restrict
);
create unique index exam_rubric_versions_one_open on public.exam_rubric_versions (tenant_id, rubric_id) where status = 'draft';
create unique index exam_rubric_versions_one_approved on public.exam_rubric_versions (tenant_id, rubric_id) where status = 'approved';
create function private.exam_rubric_version_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'rubric versions are never deleted' using errcode = 'P0414'; end if;
  if old.status <> 'draft' and (new.config <> old.config or new.total_marks is distinct from old.total_marks or new.config_sha is distinct from old.config_sha) then raise exception 'an approved rubric version is immutable' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'draft' and new.status = 'approved') or (old.status = 'approved' and new.status = 'retired')) then raise exception 'invalid rubric transition' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_rubric_version_guard() from public, anon, authenticated;
create trigger exam_rubric_versions_guard before update or delete on public.exam_rubric_versions for each row execute function private.exam_rubric_version_guard();

create table public.exam_rubric_evaluations (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id uuid not null,
  student_id       uuid not null,
  rubric_version_id uuid not null,
  revision         integer not null default 1,
  scores           jsonb not null,
  total            numeric(7,2) not null check (total >= 0),
  comment          text,
  evaluator_id     uuid not null,
  evaluated_at     timestamptz not null default now(),
  applied_revision integer,
  applied_by       uuid,
  applied_at       timestamptz,
  applied_mark_version integer,
  constraint exam_rubric_evaluations_unique unique (tenant_id, exam_schedule_id, student_id, rubric_version_id),
  constraint exam_rubric_evaluations_tenant_id_id unique (tenant_id, id),
  constraint exam_rubric_evaluations_comment check (comment is null or private.exam_safe_text(comment, 1, 1000)),
  constraint exam_rubric_evaluations_applier check (applied_by is null or applied_by <> evaluator_id),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, rubric_version_id) references public.exam_rubric_versions (tenant_id, id) on delete restrict
);
create table public.exam_rubric_evaluation_revisions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  evaluation_id uuid not null,
  revision      integer not null,
  scores        jsonb not null,
  total         numeric(7,2) not null,
  evaluator_id  uuid not null,
  idempotency_key text,
  at            timestamptz not null default now(),
  constraint exam_rubric_evaluation_revisions_unique unique (tenant_id, evaluation_id, revision),
  foreign key (tenant_id, evaluation_id) references public.exam_rubric_evaluations (tenant_id, id) on delete restrict
);
create unique index exam_rubric_evaluation_revisions_idem on public.exam_rubric_evaluation_revisions (tenant_id, idempotency_key) where idempotency_key is not null;
create trigger exam_rubric_evaluation_revisions_immutable before update or delete on public.exam_rubric_evaluation_revisions for each row execute function private.exam_immutable_row();

create function public.create_exam_rubric(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_name text, p_subject_id uuid, p_class_id uuid, p_config jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_err text; r public.exam_rubrics%rowtype; v_id uuid;
begin
  v_err := private.exam_rubric_check(p_config);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  insert into public.exam_rubrics (tenant_id, code, name, subject_id, class_id, created_by) values (p_tenant_id, p_code, p_name, p_subject_id, p_class_id, p_actor_user_id) returning * into r;
  insert into public.exam_rubric_versions (tenant_id, rubric_id, version, config, created_by) values (p_tenant_id, r.id, 1, p_config, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.rubric.created', 'exam_rubric', r.id::text, jsonb_build_object('code', p_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'rubric_id', r.id, 'version_id', v_id, 'version', 1);
end $$;
revoke all on function public.create_exam_rubric(uuid, uuid, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_exam_rubric(uuid, uuid, text, text, uuid, uuid, jsonb) to service_role;

create function public.revise_exam_rubric(p_tenant_id uuid, p_actor_user_id uuid, p_rubric_id uuid, p_config jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_err text; last public.exam_rubric_versions%rowtype; v_id uuid;
begin
  v_err := private.exam_rubric_check(p_config);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  perform 1 from public.exam_rubrics where tenant_id = p_tenant_id and id = p_rubric_id for update;
  if not found then raise exception 'rubric not found' using errcode = 'P0404'; end if;
  select * into last from public.exam_rubric_versions where tenant_id = p_tenant_id and rubric_id = p_rubric_id order by version desc limit 1;
  if last.status = 'draft' then
    if last.created_by <> p_actor_user_id then raise exception 'only the author can edit a draft' using errcode = '42501'; end if;
    update public.exam_rubric_versions set config = p_config where id = last.id;
    return jsonb_build_object('status', 'applied', 'version_id', last.id, 'version', last.version, 'new_version', false);
  end if;
  insert into public.exam_rubric_versions (tenant_id, rubric_id, version, config, created_by) values (p_tenant_id, p_rubric_id, last.version + 1, p_config, p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'applied', 'version_id', v_id, 'version', last.version + 1, 'new_version', true);
end $$;
revoke all on function public.revise_exam_rubric(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.revise_exam_rubric(uuid, uuid, uuid, jsonb) to service_role;

create function public.approve_exam_rubric_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_rubric_versions%rowtype; v_total numeric; v_err text;
begin
  select * into v from public.exam_rubric_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'rubric version not found' using errcode = 'P0404'; end if;
  if v.status = 'approved' and v.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if v.status <> 'draft' then raise exception 'the version is %', v.status using errcode = 'P0409'; end if;
  if v.created_by = p_actor_user_id then raise exception 'the author cannot approve their own rubric' using errcode = '42501'; end if;
  v_err := private.exam_rubric_check(v.config);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  select sum((c->>'max_marks')::numeric) into v_total from jsonb_array_elements(v.config->'criteria') c;
  update public.exam_rubric_versions set status = 'retired' where tenant_id = p_tenant_id and rubric_id = v.rubric_id and status = 'approved';
  update public.exam_rubric_versions set status = 'approved', approved_by = p_actor_user_id, approved_at = now(), total_marks = v_total, config_sha = private.exam_sha_text(v.config::text) where id = v.id;
  perform private.audit(p_tenant_id, 'exams.rubric.approved', 'exam_rubric_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved', 'replayed', false, 'total_marks', v_total);
end $$;
revoke all on function public.approve_exam_rubric_version(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_exam_rubric_version(uuid, uuid, uuid) to service_role;

create function public.submit_exam_rubric_evaluation(p_tenant_id uuid, p_actor_user_id uuid, p_schedule_id uuid, p_student_id uuid, p_rubric_version_id uuid, p_scores jsonb, p_comment text, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.exam_rubric_versions%rowtype; rb public.exam_rubrics%rowtype; es public.exam_schedules%rowtype; e public.exam_rubric_evaluations%rowtype; c jsonb; v_total numeric := 0; v_mode text; v_score numeric; v_prev public.exam_rubric_evaluation_revisions%rowtype;
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  select * into v_prev from public.exam_rubric_evaluation_revisions where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'evaluation_id', v_prev.evaluation_id, 'revision', v_prev.revision, 'total', v_prev.total); end if;
  select * into v from public.exam_rubric_versions where tenant_id = p_tenant_id and id = p_rubric_version_id;
  if not found then raise exception 'rubric version not found' using errcode = 'P0404'; end if;
  if v.status <> 'approved' then raise exception 'only an approved rubric version can be used' using errcode = 'P0422'; end if;
  select * into rb from public.exam_rubrics where id = v.rubric_id;
  select * into es from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  if es.subject_id <> rb.subject_id or (rb.class_id is not null and es.class_id <> rb.class_id) then raise exception 'the rubric is for a different subject or class' using errcode = '22023'; end if;
  if not exists (select 1 from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id) and
     not exists (select 1 from public.student_enrollments en join public.exam_terms t on t.academic_session_id = en.academic_session_id where en.tenant_id = p_tenant_id and en.student_id = p_student_id and en.class_id = es.class_id and t.id = es.exam_term_id) then
    raise exception 'the student is not on this examination roster' using errcode = '22023';
  end if;
  if private.jt(p_scores) <> 'object' then raise exception 'scores must be an object keyed by criterion code' using errcode = '22023'; end if;
  if (select count(*) from jsonb_object_keys(p_scores)) <> jsonb_array_length(v.config->'criteria') then raise exception 'every criterion must be scored exactly once' using errcode = '22023'; end if;
  v_mode := coalesce(v.config->>'scoring_mode', 'free');
  for c in select * from jsonb_array_elements(v.config->'criteria') loop
    if private.jt(p_scores->(c->>'code')) <> 'number' then raise exception 'criterion % needs a numeric score', c->>'code' using errcode = '22023'; end if;
    v_score := (p_scores->>(c->>'code'))::numeric;
    if v_score < 0 or v_score > (c->>'max_marks')::numeric or v_score <> round(v_score, 2) then raise exception 'criterion % score is out of range', c->>'code' using errcode = '22003'; end if;
    if v_mode = 'levels' and not exists (select 1 from jsonb_array_elements(c->'levels') l where (l->>'marks')::numeric = v_score) then raise exception 'criterion % score must match a level', c->>'code' using errcode = '22023'; end if;
    v_total := v_total + v_score;
  end loop;
  if p_comment is not null and not private.exam_safe_text(p_comment, 1, 1000) then raise exception 'invalid comment' using errcode = '22023'; end if;
  insert into public.exam_rubric_evaluations (tenant_id, exam_schedule_id, student_id, rubric_version_id, scores, total, comment, evaluator_id)
  values (p_tenant_id, p_schedule_id, p_student_id, v.id, p_scores, v_total, nullif(btrim(coalesce(p_comment, '')), ''), p_actor_user_id)
  on conflict (tenant_id, exam_schedule_id, student_id, rubric_version_id) do nothing returning * into e;
  if found then
    insert into public.exam_rubric_evaluation_revisions (tenant_id, evaluation_id, revision, scores, total, evaluator_id, idempotency_key) values (p_tenant_id, e.id, 1, p_scores, v_total, p_actor_user_id, p_idempotency_key);
    return jsonb_build_object('status', 'applied', 'replayed', false, 'evaluation_id', e.id, 'revision', 1, 'total', v_total);
  end if;
  select * into e from public.exam_rubric_evaluations where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id and rubric_version_id = v.id for update;
  update public.exam_rubric_evaluations set revision = revision + 1, scores = p_scores, total = v_total, comment = nullif(btrim(coalesce(p_comment, '')), ''), evaluator_id = p_actor_user_id, evaluated_at = now() where id = e.id;
  insert into public.exam_rubric_evaluation_revisions (tenant_id, evaluation_id, revision, scores, total, evaluator_id, idempotency_key) values (p_tenant_id, e.id, e.revision + 1, p_scores, v_total, p_actor_user_id, p_idempotency_key);
  return jsonb_build_object('status', 'applied', 'replayed', false, 'evaluation_id', e.id, 'revision', e.revision + 1, 'total', v_total);
end $$;
revoke all on function public.submit_exam_rubric_evaluation(uuid, uuid, uuid, uuid, uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.submit_exam_rubric_evaluation(uuid, uuid, uuid, uuid, uuid, jsonb, text, text) to service_role;

-- Applying an evaluation to the marks ledger is a second person's act. The rubric total must fit the component maximum.
create function public.apply_exam_rubric_evaluation(p_tenant_id uuid, p_actor_user_id uuid, p_evaluation_id uuid, p_component text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare e public.exam_rubric_evaluations%rowtype; es public.exam_schedules%rowtype; v_res jsonb; v_ver integer;
begin
  if p_component not in ('theory','internal') then raise exception 'component must be theory or internal' using errcode = '22023'; end if;
  select * into e from public.exam_rubric_evaluations where tenant_id = p_tenant_id and id = p_evaluation_id for update;
  if not found then raise exception 'evaluation not found' using errcode = 'P0404'; end if;
  if e.applied_revision = e.revision then return jsonb_build_object('status', 'applied', 'replayed', true, 'mark_version', e.applied_mark_version); end if;
  if e.evaluator_id = p_actor_user_id then raise exception 'the evaluator cannot apply their own evaluation' using errcode = '42501'; end if;
  select * into es from public.exam_schedules where id = e.exam_schedule_id;
  if e.total > (case p_component when 'theory' then es.max_theory_marks else es.max_internal_marks end) then raise exception 'the rubric total exceeds the maximum for this component' using errcode = '22003'; end if;
  v_res := private.exam_change_marks(p_tenant_id, e.exam_schedule_id, e.student_id, case when p_component = 'theory' then e.total end, case when p_component = 'internal' then e.total end, p_actor_user_id, 'rubric:' || e.id::text || ':' || e.revision || ':' || p_component);
  select version into v_ver from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = e.exam_schedule_id and student_id = e.student_id;
  update public.exam_rubric_evaluations set applied_revision = e.revision, applied_by = p_actor_user_id, applied_at = now(), applied_mark_version = v_ver where id = e.id;
  perform private.audit(p_tenant_id, 'exams.rubric.applied', 'exam_rubric_evaluation', e.id::text, jsonb_build_object('component', p_component), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'mark_version', v_ver);
end $$;
revoke all on function public.apply_exam_rubric_evaluation(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.apply_exam_rubric_evaluation(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- F. Re-evaluation, retotalling, verification of scripts
-- ===========================================================================
create table public.exam_reevaluation_policies (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  exam_term_id  uuid not null,
  opens_at      timestamptz not null,
  closes_at     timestamptz not null,
  max_requests_per_student integer not null default 3 check (max_requests_per_student between 1 and 20),
  allowed_kinds text[] not null default array['retotal','reevaluation','script_verification'],
  fee_reference_required boolean not null default false,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  constraint exam_reevaluation_policies_unique unique (tenant_id, exam_term_id),
  constraint exam_reevaluation_policies_window check (closes_at > opens_at),
  constraint exam_reevaluation_policies_kinds check (allowed_kinds <@ array['retotal','reevaluation','script_verification'] and cardinality(allowed_kinds) > 0),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict
);
create table public.exam_reevaluation_requests (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  code             text not null,
  exam_schedule_id uuid not null,
  student_id       uuid not null,
  kind             text not null check (kind in ('retotal','reevaluation','script_verification')),
  reason           text not null,
  status           text not null default 'requested' check (status in ('requested','accepted','rejected','evaluated','applied','withdrawn')),
  requested_by     uuid not null,
  requested_by_candidate boolean not null default false,
  requested_at     timestamptz not null default now(),
  fee_reference    text,
  original_theory  numeric(6,2),
  original_internal numeric(6,2),
  original_total   numeric(6,2),
  original_mark_version integer not null,
  original_marker  uuid,
  assignee_id      uuid,
  accepted_by      uuid,
  accepted_at      timestamptz,
  new_theory       numeric(6,2),
  new_internal     numeric(6,2),
  evaluation_reason text,
  evaluated_by     uuid,
  evaluated_at     timestamptz,
  approved_by      uuid,
  approved_at      timestamptz,
  applied_by       uuid,
  applied_at       timestamptz,
  applied_mark_version integer,
  outcome          text check (outcome in ('increased','decreased','unchanged')),
  decision_note    text,
  constraint exam_reevaluation_requests_code unique (tenant_id, code),
  constraint exam_reevaluation_requests_tenant_id_id unique (tenant_id, id),
  constraint exam_reevaluation_requests_reason check (private.exam_safe_text(reason, 5, 1000)),
  constraint exam_reevaluation_requests_notes check ((evaluation_reason is null or private.exam_safe_text(evaluation_reason, 5, 1000)) and (decision_note is null or private.exam_safe_text(decision_note, 5, 1000))),
  constraint exam_reevaluation_requests_fee check (fee_reference is null or private.exam_safe_text(fee_reference, 3, 80)),
  constraint exam_reevaluation_requests_assignee check (assignee_id is null or assignee_id <> requested_by),
  constraint exam_reevaluation_requests_evaluator check (evaluated_by is null or (evaluated_by <> requested_by and (kind <> 'reevaluation' or evaluated_by is distinct from original_marker))),
  constraint exam_reevaluation_requests_approver check (approved_by is null or (approved_by <> requested_by and approved_by is distinct from evaluated_by)),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict
);
create unique index exam_reevaluation_one_live on public.exam_reevaluation_requests (tenant_id, exam_schedule_id, student_id, kind) where status in ('requested','accepted','evaluated');
create index exam_reevaluation_student_idx on public.exam_reevaluation_requests (tenant_id, student_id, status);
create table public.exam_reevaluation_events (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  request_id  uuid not null,
  seq         bigint generated always as identity,
  event_kind  text not null,
  from_status text,
  to_status   text,
  details     jsonb not null default '{}'::jsonb,
  actor_user_id uuid not null,
  at          timestamptz not null default now(),
  foreign key (tenant_id, request_id) references public.exam_reevaluation_requests (tenant_id, id) on delete restrict
);
create index exam_reevaluation_events_tenant_req on public.exam_reevaluation_events (tenant_id, request_id, seq);
create trigger exam_reevaluation_events_immutable before update or delete on public.exam_reevaluation_events for each row execute function private.exam_immutable_row();
create function private.exam_reevaluation_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'requests are never deleted' using errcode = 'P0414'; end if;
  if new.tenant_id <> old.tenant_id or new.code <> old.code or new.exam_schedule_id <> old.exam_schedule_id or new.student_id <> old.student_id or new.kind <> old.kind or new.reason <> old.reason
     or new.requested_by <> old.requested_by or new.original_mark_version <> old.original_mark_version or new.original_total is distinct from old.original_total then
    raise exception 'the original request and the marks it was raised against are immutable' using errcode = 'P0414';
  end if;
  if old.status in ('rejected','applied','withdrawn') then raise exception 'a % request cannot change', old.status using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'requested' and new.status in ('accepted','rejected','withdrawn')) or (old.status = 'accepted' and new.status in ('evaluated','withdrawn'))
          or (old.status = 'evaluated' and new.status in ('applied','rejected'))) then raise exception 'invalid request transition % to %', old.status, new.status using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_reevaluation_guard() from public, anon, authenticated;
create trigger exam_reevaluation_requests_guard before update or delete on public.exam_reevaluation_requests for each row execute function private.exam_reevaluation_guard();
create function private.exam_re_event(p_tenant uuid, p_req uuid, p_kind text, p_from text, p_to text, p_details jsonb, p_actor uuid) returns void
language sql security definer set search_path = ''
as $$ insert into public.exam_reevaluation_events (tenant_id, request_id, event_kind, from_status, to_status, details, actor_user_id) values (p_tenant, p_req, p_kind, p_from, p_to, p_details, p_actor) $$;
revoke all on function private.exam_re_event(uuid, uuid, text, text, text, jsonb, uuid) from public, anon, authenticated;

create function public.set_exam_reevaluation_policy(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_opens_at timestamptz, p_closes_at timestamptz, p_max integer, p_kinds text[], p_fee_required boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'examination term not found' using errcode = 'P0404'; end if;
  insert into public.exam_reevaluation_policies (tenant_id, exam_term_id, opens_at, closes_at, max_requests_per_student, allowed_kinds, fee_reference_required, created_by)
  values (p_tenant_id, p_term_id, p_opens_at, p_closes_at, coalesce(p_max, 3), coalesce(p_kinds, array['retotal','reevaluation','script_verification']), coalesce(p_fee_required, false), p_actor_user_id)
  on conflict (tenant_id, exam_term_id) do update set opens_at = excluded.opens_at, closes_at = excluded.closes_at, max_requests_per_student = excluded.max_requests_per_student, allowed_kinds = excluded.allowed_kinds, fee_reference_required = excluded.fee_reference_required;
  perform private.audit(p_tenant_id, 'exams.reevaluation.policy_set', 'exam_term', p_term_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_exam_reevaluation_policy(uuid, uuid, uuid, timestamptz, timestamptz, integer, text[], boolean) from public, anon, authenticated;
grant execute on function public.set_exam_reevaluation_policy(uuid, uuid, uuid, timestamptz, timestamptz, integer, text[], boolean) to service_role;

create function public.request_exam_reevaluation(p_tenant_id uuid, p_actor_user_id uuid, p_schedule_id uuid, p_student_id uuid, p_kind text, p_reason text, p_fee_reference text default null, p_as_candidate boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare es public.exam_schedules%rowtype; pol public.exam_reevaluation_policies%rowtype; m public.exam_marks%rowtype; v_n integer; v_code text; v_id uuid; ex public.exam_reevaluation_requests%rowtype; v_cnt integer;
begin
  if p_as_candidate and not private.exam_acts_for_student(p_tenant_id, p_student_id, p_actor_user_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not private.exam_safe_text(p_reason, 5, 1000) then raise exception 'a request needs a reason of 5 to 1000 safe characters' using errcode = '22023'; end if;
  select * into es from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into pol from public.exam_reevaluation_policies where tenant_id = p_tenant_id and exam_term_id = es.exam_term_id;
  if not found then raise exception 're-evaluation is not open for this examination' using errcode = 'P0422'; end if;
  if now() not between pol.opens_at and pol.closes_at then raise exception 'the re-evaluation window is closed' using errcode = 'P0422'; end if;
  if not (p_kind = any(pol.allowed_kinds)) then raise exception '% is not allowed for this examination', p_kind using errcode = 'P0422'; end if;
  if pol.fee_reference_required and not private.exam_safe_text(p_fee_reference, 3, 80) then raise exception 'a fee reference is required' using errcode = 'P0422'; end if;
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id;
  if not found then raise exception 'no marks exist for this candidate and paper' using errcode = 'P0404'; end if;
  if m.attendance_flag <> 'present' then raise exception 'the candidate was not marked present' using errcode = 'P0422'; end if;
  select * into ex from public.exam_reevaluation_requests where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id and kind = p_kind and status in ('requested','accepted','evaluated');
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'request_id', ex.id, 'code', ex.code); end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_re:' || p_tenant_id::text || ':' || p_student_id::text, 0));
  select count(*) into v_cnt from public.exam_reevaluation_requests r join public.exam_schedules x on x.tenant_id = r.tenant_id and x.id = r.exam_schedule_id
   where r.tenant_id = p_tenant_id and r.student_id = p_student_id and x.exam_term_id = es.exam_term_id and r.status <> 'withdrawn';
  if v_cnt >= pol.max_requests_per_student then raise exception 'the limit of % requests per student has been reached', pol.max_requests_per_student using errcode = 'P0422'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_rev:' || p_tenant_id::text, 0));
  select coalesce(max((substring(code from '[0-9]+$'))::integer), 0) + 1 into v_n from public.exam_reevaluation_requests where tenant_id = p_tenant_id;
  v_code := 'RV-' || lpad(v_n::text, 6, '0');
  insert into public.exam_reevaluation_requests (tenant_id, code, exam_schedule_id, student_id, kind, reason, requested_by, requested_by_candidate, fee_reference, original_theory, original_internal, original_total, original_mark_version, original_marker)
  values (p_tenant_id, v_code, p_schedule_id, p_student_id, p_kind, btrim(p_reason), p_actor_user_id, p_as_candidate, nullif(btrim(coalesce(p_fee_reference, '')), ''), m.theory_marks, m.internal_marks, m.total_marks, m.version, m.entered_by_user_id) returning id into v_id;
  perform private.exam_re_event(p_tenant_id, v_id, 'requested', null, 'requested', jsonb_build_object('kind', p_kind, 'by_candidate', p_as_candidate), p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.reevaluation.requested', 'exam_reevaluation_request', v_id::text, jsonb_build_object('code', v_code, 'kind', p_kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'request_id', v_id, 'code', v_code);
end $$;
revoke all on function public.request_exam_reevaluation(uuid, uuid, uuid, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.request_exam_reevaluation(uuid, uuid, uuid, uuid, text, text, text, boolean) to service_role;

create function public.accept_exam_reevaluation(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_assignee_user_id uuid, p_reject boolean default false, p_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_reevaluation_requests%rowtype;
begin
  select * into r from public.exam_reevaluation_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'accepted' and not p_reject and r.assignee_id = p_assignee_user_id then return jsonb_build_object('status', 'accepted', 'replayed', true); end if;
  if r.status <> 'requested' then raise exception 'the request is %', r.status using errcode = 'P0409'; end if;
  if p_reject then
    if not private.exam_safe_text(p_note, 5, 1000) then raise exception 'rejecting needs a note' using errcode = '22023'; end if;
    update public.exam_reevaluation_requests set status = 'rejected', decision_note = btrim(p_note) where id = r.id;
    perform private.exam_re_event(p_tenant_id, r.id, 'rejected', 'requested', 'rejected', '{}'::jsonb, p_actor_user_id);
    return jsonb_build_object('status', 'rejected', 'replayed', false);
  end if;
  if p_assignee_user_id = r.requested_by then raise exception 'the requester cannot evaluate their own request' using errcode = '42501'; end if;
  if r.kind = 'reevaluation' and p_assignee_user_id is not distinct from r.original_marker then raise exception 'a re-evaluation must be done by someone other than the original marker' using errcode = '42501'; end if;
  if not exists (select 1 from public.tenant_memberships where tenant_id = p_tenant_id and user_id = p_assignee_user_id and status = 'active' and role in ('super_admin','principal','admin_staff','teacher')) then raise exception 'the assignee must be an active staff member' using errcode = '22023'; end if;
  update public.exam_reevaluation_requests set status = 'accepted', assignee_id = p_assignee_user_id, accepted_by = p_actor_user_id, accepted_at = now() where id = r.id;
  perform private.exam_re_event(p_tenant_id, r.id, 'accepted', 'requested', 'accepted', '{}'::jsonb, p_actor_user_id);
  return jsonb_build_object('status', 'accepted', 'replayed', false);
end $$;
revoke all on function public.accept_exam_reevaluation(uuid, uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.accept_exam_reevaluation(uuid, uuid, uuid, uuid, boolean, text) to service_role;

create function public.evaluate_exam_reevaluation(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_new_theory numeric, p_new_internal numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_reevaluation_requests%rowtype; es public.exam_schedules%rowtype; m public.exam_marks%rowtype;
begin
  select * into r from public.exam_reevaluation_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'evaluated' and r.evaluated_by = p_actor_user_id then return jsonb_build_object('status', 'evaluated', 'replayed', true); end if;
  if r.status <> 'accepted' then raise exception 'the request is %', r.status using errcode = 'P0409'; end if;
  if r.assignee_id is distinct from p_actor_user_id then raise exception 'only the assigned evaluator can evaluate' using errcode = '42501'; end if;
  if not private.exam_safe_text(p_reason, 5, 1000) then raise exception 'an evaluation needs a reason' using errcode = '22023'; end if;
  select * into es from public.exam_schedules where id = r.exam_schedule_id;
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = r.exam_schedule_id and student_id = r.student_id;
  if m.version <> r.original_mark_version then raise exception 'the marks changed after this request was raised (version % to %); raise a fresh request', r.original_mark_version, m.version using errcode = 'P0409'; end if;
  if p_new_theory is null and p_new_internal is null then raise exception 'give the corrected theory or internal marks' using errcode = '22023'; end if;
  if p_new_theory is not null and (p_new_theory < 0 or p_new_theory > es.max_theory_marks) or p_new_internal is not null and (p_new_internal < 0 or p_new_internal > es.max_internal_marks) then raise exception 'marks must be between 0 and the configured maximum' using errcode = '22003'; end if;
  update public.exam_reevaluation_requests set status = 'evaluated', new_theory = p_new_theory, new_internal = p_new_internal, evaluation_reason = btrim(p_reason), evaluated_by = p_actor_user_id, evaluated_at = now(),
    outcome = case when coalesce(p_new_theory, m.theory_marks) + coalesce(p_new_internal, m.internal_marks) > m.total_marks then 'increased'
                   when coalesce(p_new_theory, m.theory_marks) + coalesce(p_new_internal, m.internal_marks) < m.total_marks then 'decreased' else 'unchanged' end where id = r.id;
  perform private.exam_re_event(p_tenant_id, r.id, 'evaluated', 'accepted', 'evaluated', '{}'::jsonb, p_actor_user_id);
  return jsonb_build_object('status', 'evaluated', 'replayed', false);
end $$;
revoke all on function public.evaluate_exam_reevaluation(uuid, uuid, uuid, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.evaluate_exam_reevaluation(uuid, uuid, uuid, numeric, numeric, text) to service_role;

-- A different, senior person approves and applies. Changes go through the ledger; the request records the new mark version.
create function public.apply_exam_reevaluation(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_reevaluation_requests%rowtype; m public.exam_marks%rowtype; v_ver integer;
begin
  select * into r from public.exam_reevaluation_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'applied' then return jsonb_build_object('status', 'applied', 'replayed', true, 'mark_version', r.applied_mark_version); end if;
  if r.status <> 'evaluated' then raise exception 'the request is %', r.status using errcode = 'P0409'; end if;
  if p_actor_user_id in (r.requested_by, r.evaluated_by) then raise exception 'the approver must be neither the requester nor the evaluator' using errcode = '42501'; end if;
  if not private.exam_safe_text(p_note, 5, 1000) then raise exception 'approval needs a note' using errcode = '22023'; end if;
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = r.exam_schedule_id and student_id = r.student_id;
  if m.version <> r.original_mark_version then raise exception 'the marks changed after this request was raised' using errcode = 'P0409'; end if;
  if r.outcome <> 'unchanged' then
    perform private.exam_change_marks(p_tenant_id, r.exam_schedule_id, r.student_id, r.new_theory, r.new_internal, p_actor_user_id, 'reeval:' || r.id::text);
  end if;
  select version into v_ver from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = r.exam_schedule_id and student_id = r.student_id;
  update public.exam_reevaluation_requests set status = 'applied', approved_by = p_actor_user_id, approved_at = now(), applied_by = p_actor_user_id, applied_at = now(), applied_mark_version = v_ver, decision_note = btrim(p_note) where id = r.id;
  perform private.exam_re_event(p_tenant_id, r.id, 'applied', 'evaluated', 'applied', jsonb_build_object('outcome', r.outcome, 'mark_version', v_ver), p_actor_user_id);
  perform private.audit(p_tenant_id, 'exams.reevaluation.applied', 'exam_reevaluation_request', r.id::text, jsonb_build_object('outcome', r.outcome), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.reevaluation.applied', jsonb_build_object('schema_version', 1, 'request_id', r.id, 'exam_schedule_id', r.exam_schedule_id, 'outcome', r.outcome), 'examination.reevaluation.applied:' || r.id::text);
  return jsonb_build_object('status', 'applied', 'replayed', false, 'mark_version', v_ver, 'outcome', r.outcome);
end $$;
revoke all on function public.apply_exam_reevaluation(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.apply_exam_reevaluation(uuid, uuid, uuid, text) to service_role;

create function public.withdraw_exam_reevaluation(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_as_candidate boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_reevaluation_requests%rowtype;
begin
  select * into r from public.exam_reevaluation_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if p_as_candidate and not private.exam_acts_for_student(p_tenant_id, r.student_id, p_actor_user_id) then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'withdrawn' then return jsonb_build_object('status', 'withdrawn', 'replayed', true); end if;
  if r.status not in ('requested','accepted') then raise exception 'a % request cannot be withdrawn', r.status using errcode = 'P0409'; end if;
  update public.exam_reevaluation_requests set status = 'withdrawn' where id = r.id;
  perform private.exam_re_event(p_tenant_id, r.id, 'withdrawn', r.status, 'withdrawn', '{}'::jsonb, p_actor_user_id);
  return jsonb_build_object('status', 'withdrawn', 'replayed', false);
end $$;
revoke all on function public.withdraw_exam_reevaluation(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.withdraw_exam_reevaluation(uuid, uuid, uuid, boolean) to service_role;

-- ===========================================================================
-- G. Results readiness (read-only view of what would block or follow a handoff)
-- ===========================================================================
create function public.exam_results_readiness(p_tenant_id uuid, p_schedule_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'open_malpractice_cases', (select coalesce(jsonb_agg(code order by code), '[]'::jsonb) from public.exam_malpractice_cases where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and status <> 'closed'),
    'unverified_marks', (select count(*) from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and verification_status in ('entered','rejected')),
    'pending_reevaluations', (select count(*) from public.exam_reevaluation_requests where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and status in ('requested','accepted','evaluated')),
    'unfinalised_sittings', (select count(*) from public.exam_sessions s where s.tenant_id = p_tenant_id and s.exam_schedule_id = p_schedule_id and s.status = 'published'
        and not exists (select 1 from public.exam_attendance_sheets a where a.tenant_id = s.tenant_id and a.session_id = s.id and a.status = 'finalised')))
$$;
revoke all on function public.exam_results_readiness(uuid, uuid) from public, anon, authenticated;
grant execute on function public.exam_results_readiness(uuid, uuid) to service_role;

-- ===========================================================================
-- H. Demoted candidates leave their sittings and seats (Slice 4 follow-up)
-- ===========================================================================
-- A candidate who loses eligibility on re-evaluation is removed from every sitting of the term. If marks already exist the removal is refused by the
-- roster rules; the demotion is then recorded as blocked so staff can see it. Re-promotion never re-adds a sitting: allocation is an explicit act.
create function private.exam_demotion_cleanup() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.eligibility_status = 'ineligible' and old.eligibility_status in ('eligible','excepted') and new.status in ('registered','confirmed') then
    begin
      perform private.exam_remove_candidate_rows(new.tenant_id, coalesce(new.updated_by, new.registered_by), new.student_id, new.exam_term_id, null, 'eligibility lost on re-evaluation');
      insert into public.exam_registration_events (tenant_id, registration_id, event_kind, from_eligibility, to_eligibility, details, actor_user_id) values (new.tenant_id, new.id, 'sittings_cleaned', old.eligibility_status, new.eligibility_status, '{}'::jsonb, new.updated_by);
    exception when sqlstate 'P0414' then
      insert into public.exam_registration_events (tenant_id, registration_id, event_kind, from_eligibility, to_eligibility, details, actor_user_id)
      values (new.tenant_id, new.id, 'sitting_cleanup_blocked', old.eligibility_status, new.eligibility_status, jsonb_build_object('reason', 'marks already recorded'), new.updated_by);
    end;
  end if;
  return new;
end $$;
revoke all on function private.exam_demotion_cleanup() from public, anon, authenticated;
create trigger exam_candidate_registrations_demotion after update of eligibility_status on public.exam_candidate_registrations for each row
  when (old.eligibility_status is distinct from new.eligibility_status) execute function private.exam_demotion_cleanup();

-- ===========================================================================
-- I. RLS
-- ===========================================================================
alter table public.exam_attendance_sheets enable row level security;     alter table public.exam_attendance_sheets force row level security;
alter table public.exam_attendance enable row level security;            alter table public.exam_attendance force row level security;
alter table public.exam_attendance_events enable row level security;     alter table public.exam_attendance_events force row level security;
alter table public.exam_incidents enable row level security;             alter table public.exam_incidents force row level security;
alter table public.exam_incident_events enable row level security;       alter table public.exam_incident_events force row level security;
alter table public.exam_malpractice_cases enable row level security;     alter table public.exam_malpractice_cases force row level security;
alter table public.exam_malpractice_evidence enable row level security;  alter table public.exam_malpractice_evidence force row level security;
alter table public.exam_malpractice_events enable row level security;    alter table public.exam_malpractice_events force row level security;
alter table public.exam_rubrics enable row level security;               alter table public.exam_rubrics force row level security;
alter table public.exam_rubric_versions enable row level security;       alter table public.exam_rubric_versions force row level security;
alter table public.exam_rubric_evaluations enable row level security;    alter table public.exam_rubric_evaluations force row level security;
alter table public.exam_rubric_evaluation_revisions enable row level security; alter table public.exam_rubric_evaluation_revisions force row level security;
alter table public.exam_reevaluation_policies enable row level security; alter table public.exam_reevaluation_policies force row level security;
alter table public.exam_reevaluation_requests enable row level security; alter table public.exam_reevaluation_requests force row level security;
alter table public.exam_reevaluation_events enable row level security;   alter table public.exam_reevaluation_events force row level security;

revoke all on public.exam_attendance_sheets, public.exam_attendance, public.exam_attendance_events, public.exam_incidents, public.exam_incident_events, public.exam_malpractice_cases, public.exam_malpractice_evidence,
  public.exam_malpractice_events, public.exam_rubrics, public.exam_rubric_versions, public.exam_rubric_evaluations, public.exam_rubric_evaluation_revisions, public.exam_reevaluation_policies,
  public.exam_reevaluation_requests, public.exam_reevaluation_events from public, anon, authenticated, service_role;
grant select on public.exam_attendance_sheets, public.exam_attendance, public.exam_attendance_events, public.exam_incidents, public.exam_incident_events, public.exam_malpractice_cases, public.exam_malpractice_evidence,
  public.exam_malpractice_events, public.exam_rubrics, public.exam_rubric_versions, public.exam_rubric_evaluations, public.exam_rubric_evaluation_revisions, public.exam_reevaluation_policies,
  public.exam_reevaluation_requests, public.exam_reevaluation_events to authenticated;
grant select, insert, update on public.exam_attendance_sheets, public.exam_attendance, public.exam_incidents, public.exam_malpractice_cases, public.exam_rubrics, public.exam_rubric_versions,
  public.exam_rubric_evaluations, public.exam_reevaluation_policies, public.exam_reevaluation_requests to service_role;
grant select, insert on public.exam_attendance_events, public.exam_incident_events, public.exam_malpractice_evidence, public.exam_malpractice_events, public.exam_rubric_evaluation_revisions, public.exam_reevaluation_events to service_role;

create policy exam_attendance_sheets_select on public.exam_attendance_sheets for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy exam_attendance_select on public.exam_attendance for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy exam_attendance_events_select on public.exam_attendance_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_incidents_select_mgmt on public.exam_incidents for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_incidents_select_reporter on public.exam_incidents for select to authenticated using (reported_by = (select auth.uid()) and private.member_role_in(tenant_id, array['teacher']));
create policy exam_incident_events_select on public.exam_incident_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
-- malpractice records are confidential to the principal and examination management; neither the candidate nor teachers read them
create policy exam_malpractice_cases_select on public.exam_malpractice_cases for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_malpractice_evidence_select on public.exam_malpractice_evidence for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy exam_malpractice_events_select on public.exam_malpractice_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_rubrics_select on public.exam_rubrics for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy exam_rubric_versions_select on public.exam_rubric_versions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or (status = 'approved' and private.member_role_in(tenant_id, array['teacher'])));
create policy exam_rubric_evaluations_select on public.exam_rubric_evaluations for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or evaluator_id = (select auth.uid()));
create policy exam_rubric_evaluation_revisions_select on public.exam_rubric_evaluation_revisions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_reevaluation_policies_select on public.exam_reevaluation_policies for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','student','parent']));
create policy exam_reevaluation_requests_select_mgmt on public.exam_reevaluation_requests for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_reevaluation_requests_select_mine on public.exam_reevaluation_requests for select to authenticated using (private.exam_acts_for_student(tenant_id, student_id, (select auth.uid())));
create policy exam_reevaluation_events_select on public.exam_reevaluation_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
