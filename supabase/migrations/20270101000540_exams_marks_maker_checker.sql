-- Module 9 marks: maker-checker (separation of duties), rejection-for-correction, and a reviewer queue.
--
-- The rule: a person who entered, re-entered, corrected or moderated a mark can never verify, reject or moderation-approve that same mark.
-- It is always on (the per-term marks_dual_control flag is kept for compatibility but no longer switches the rule off), it looks at the
-- whole history of the mark and not only the last entrant, and it is enforced in the verification function AND in the table trigger, so no
-- other write path can mark a mark verified. Marks whose author is not recorded fail closed.
--
-- Applied to local / test databases through `npm run db:migrate`. Do NOT apply to a live project without the owner's explicit approval.

alter table public.exam_marks
  add column if not exists rejection_reason text,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejected_by_user_id uuid;

comment on column public.exam_marks.rejection_reason is 'Why a reviewer sent this mark back for correction; cleared when the mark is corrected.';
comment on column public.exam_terms.marks_dual_control is 'Kept for compatibility. Maker-checker is always enforced.' ;


-- True when this user has ever entered, re-entered, corrected or (optionally) moderated the mark. Their own verification decisions never count.
create or replace function private.exam_mark_touched_by(p_tenant_id uuid, p_mark_id uuid, p_user_id uuid, p_count_moderation boolean default true)
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_user_id is not null and (
    exists (select 1 from public.exam_marks m where m.tenant_id = p_tenant_id and m.id = p_mark_id and m.entered_by_user_id = p_user_id)
    or exists (select 1 from public.exam_marks_history h
                where h.tenant_id = p_tenant_id and h.exam_mark_id = p_mark_id and h.changed_by_user_id = p_user_id
                  and h.change_kind <> 'verification' and (p_count_moderation or h.change_kind <> 'moderation'))
    -- People who shaped the mark without writing it: the one who proposed a moderation adjustment, who scored or ingested an OMR batch
    -- or resolved a flagged sheet, who evaluated a re-evaluation request, and who evaluated against a rubric. They are makers too.
    or (p_count_moderation and exists (select 1 from public.exam_mark_moderations mm
                where mm.tenant_id = p_tenant_id and mm.exam_mark_id = p_mark_id and mm.proposed_by = p_user_id))
    or exists (select 1 from public.exam_marks m
                join public.exam_reevaluation_requests r on r.tenant_id = m.tenant_id and r.exam_schedule_id = m.exam_schedule_id and r.student_id = m.student_id
               where m.tenant_id = p_tenant_id and m.id = p_mark_id and r.evaluated_by = p_user_id)
    or exists (select 1 from public.exam_marks m
                join public.exam_rubric_evaluations e on e.tenant_id = m.tenant_id and e.exam_schedule_id = m.exam_schedule_id and e.student_id = m.student_id
               where m.tenant_id = p_tenant_id and m.id = p_mark_id and e.evaluator_id = p_user_id)
    or exists (select 1 from public.exam_marks m
                join public.exam_omr_batches b on b.tenant_id = m.tenant_id and b.exam_schedule_id = m.exam_schedule_id
                join public.exam_omr_sheets sh on sh.tenant_id = b.tenant_id and sh.batch_id = b.id and sh.student_id = m.student_id
               where m.tenant_id = p_tenant_id and m.id = p_mark_id
                 and (b.created_by = p_user_id or b.scored_by = p_user_id or sh.resolved_by = p_user_id))
  )
$$;
revoke all on function private.exam_mark_touched_by(uuid, uuid, uuid, boolean) from public, anon, authenticated;

-- True when somebody is on record as having entered the mark.
create or replace function private.exam_mark_author_known(p_tenant_id uuid, p_mark_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.exam_marks m where m.tenant_id = p_tenant_id and m.id = p_mark_id and m.entered_by_user_id is not null)
      or exists (select 1 from public.exam_marks_history h
                  where h.tenant_id = p_tenant_id and h.exam_mark_id = p_mark_id and h.changed_by_user_id is not null and h.change_kind <> 'verification')
$$;
revoke all on function private.exam_mark_author_known(uuid, uuid) from public, anon, authenticated;

-- Table trigger: verification is only reachable through the workflow, by someone who did not touch the mark.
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
    -- A rejected mark goes back into the review queue only when somebody corrects it through the ledger.
    if old.verification_status = 'rejected' and new.verification_status = 'rejected' and v_kind = 'entry' then
      new.verification_status := 'entered';
    end if;
    -- Maker-checker, enforced where every writer has to pass: a mark becomes verified (or moderated) only through the
    -- verification or moderation workflow, by a recorded person who never entered or changed it.
    if new.verification_status in ('verified', 'moderated')
       and (old.verification_status is distinct from new.verification_status or new.verified_by_user_id is distinct from old.verified_by_user_id) then
      if v_kind not in ('verification', 'moderation') then
        raise exception 'marks can only be verified through the verification workflow' using errcode = '42501';
      end if;
      if new.verified_by_user_id is null then
        raise exception 'marks can only be verified with a recorded verifier' using errcode = '42501';
      end if;
      if private.exam_mark_touched_by(new.tenant_id, new.id, new.verified_by_user_id, new.verification_status <> 'moderated') then
        raise exception 'maker-checker: the person who entered or changed marks cannot verify them' using errcode = '42501';
      end if;
    end if;
    if new.verification_status = 'rejected' and old.verification_status is distinct from 'rejected'
       and length(btrim(coalesce(new.rejection_reason, ''))) < 5 then
      raise exception 'a rejection needs a reason' using errcode = '22023';
    end if;
    -- A mark that is back in the entered state carries no verifier from an earlier round.
    if new.verification_status = 'entered' then
      new.verified_by_user_id := null; new.verified_at := null;
    end if;
    if new.verification_status is distinct from old.verification_status and new.verification_status <> 'rejected' then
      new.rejection_reason := null; new.rejected_at := null; new.rejected_by_user_id := null;
    end if;
    if v_scores_changed or new.verification_status is distinct from old.verification_status
       or new.verified_by_user_id is distinct from old.verified_by_user_id then
      new.version := old.version + 1;
    end if;
    if v_scores_changed and v_kind not in ('moderation') then
      new.verification_status := 'entered';
      new.verified_by_user_id := null;
      new.verified_at := null;
      new.rejection_reason := null; new.rejected_at := null; new.rejected_by_user_id := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.verify_exam_marks(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_decision text, p_reason text default null,
  p_mark_ids uuid[] default null, p_allowed_section_ids uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sched public.exam_schedules%rowtype; v_term public.exam_terms%rowtype;
  v_level text; v_count integer := 0; m public.exam_marks%rowtype;
  v_reason text := btrim(coalesce(p_reason, '')); v_ids uuid[] := '{}';
begin
  if p_decision not in ('verify','reject') then raise exception 'decision must be verify or reject' using errcode = '22023'; end if;
  if p_actor_user_id is null then raise exception 'a verifier must be identified' using errcode = '42501'; end if;
  if p_decision = 'reject' and length(v_reason) < 5 then raise exception 'a rejection needs a reason' using errcode = '22023'; end if;
  select * into v_sched from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into v_term from public.exam_terms where tenant_id = p_tenant_id and id = v_sched.exam_term_id;
  v_level := private.exam_lock_level(p_tenant_id, v_term.id, v_sched.id);
  if v_level in ('verification','final') then raise exception 'marks are locked at level %', v_level using errcode = 'P0414'; end if;

  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.change_kind', 'verification', true);
  perform set_config('exam.change_reason', v_reason, true);
  -- Only marks waiting for review are decided here. A rejected mark must be corrected (which puts it back in the queue) before it can be verified.
  for m in select * from public.exam_marks
            where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and verification_status = 'entered'
              and (p_mark_ids is null or id = any(p_mark_ids))
              and (p_allowed_section_ids is null or section_id = any(p_allowed_section_ids))
            order by id for update loop
    if not private.exam_mark_author_known(p_tenant_id, m.id) then
      raise exception 'the author of these marks is not recorded, so they cannot be verified: enter them again through the marks ledger' using errcode = '42501';
    end if;
    if private.exam_mark_touched_by(p_tenant_id, m.id, p_actor_user_id) then
      raise exception 'maker-checker: you entered or changed these marks, so a different person must verify or reject them' using errcode = '42501';
    end if;
    update public.exam_marks set
           verification_status = case p_decision when 'verify' then 'verified' else 'rejected' end,
           verified_by_user_id = p_actor_user_id, verified_at = now(), updated_at = now(),
           rejection_reason = case when p_decision = 'reject' then v_reason else null end,
           rejected_at = case when p_decision = 'reject' then now() else null end,
           rejected_by_user_id = case when p_decision = 'reject' then p_actor_user_id else null end
     where id = m.id and tenant_id = m.tenant_id;
    v_count := v_count + 1; v_ids := v_ids || m.id;
  end loop;
  perform private.audit(p_tenant_id, 'exams.marks.' || p_decision, 'exam_schedule', p_schedule_id::text,
    jsonb_build_object('count', v_count, 'reason', v_reason, 'mark_ids', to_jsonb(v_ids)), p_actor_user_id, 'staff');
  if v_count > 0 then
    perform public.emit_domain_event(p_tenant_id, 'examination.marks.verified',
      jsonb_build_object('schema_version', 1, 'exam_schedule_id', p_schedule_id, 'decision', p_decision, 'count', v_count),
      'examination.marks.verified:' || p_schedule_id::text || ':' || p_decision || ':' || gen_random_uuid()::text);
  end if;
  return jsonb_build_object('decision', p_decision, 'count', v_count);
end $$;


-- submit_exam_marks: a rejected or already-verified mark can only be re-submitted with a correction note.
create or replace function public.submit_exam_marks(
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
  v_existing public.exam_marks%rowtype; v_nt numeric; v_ni numeric;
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
    -- A rejected mark comes back for correction, and a verified mark can only be changed with a stated reason.
    select * into v_existing from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = v_student;
    if found and v_existing.verification_status in ('rejected', 'verified', 'moderated') then
      if v_flag = 'present' then v_nt := coalesce(v_theory, 0); v_ni := coalesce(v_internal, 0);
      elsif v_exc is null then v_nt := null; v_ni := null;
      else v_nt := v_theory; v_ni := v_internal; end if;
      if v_existing.verification_status = 'rejected'
         or (v_nt, v_ni, v_flag) is distinct from (v_existing.theory_marks, v_existing.internal_marks, v_existing.attendance_flag) then
        if length(btrim(coalesce(r->>'correction_note', ''))) < 5 then
          v_errors := v_errors || jsonb_build_object('row', i, 'student_id', v_student, 'code', 'correction_note_required',
            'message', case when v_existing.verification_status = 'rejected' then 'this mark was rejected: say what was corrected (at least 5 characters)'
                            else 'these marks are already verified: say why they are being changed (at least 5 characters)' end);
          continue;
        end if;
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
    perform set_config('exam.change_reason', coalesce(nullif(btrim(r->>'correction_note'), ''), ''), true);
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

-- Workflows that change marks on someone's behalf (malpractice penalty, re-evaluation, rubric application, OMR scores) now say why.
create or replace function private.exam_change_marks(p_tenant_id uuid, p_schedule_id uuid, p_student_id uuid, p_theory numeric, p_internal numeric, p_actor uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m public.exam_marks%rowtype; v_res jsonb;
begin
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id and student_id = p_student_id;
  if not found then raise exception 'no mark exists for this candidate; enter marks first' using errcode = 'P0422'; end if;
  if m.attendance_flag <> 'present' then raise exception 'the candidate is recorded as %; correct attendance through the marks exception process', m.attendance_flag using errcode = 'P0422'; end if;
  v_res := public.submit_exam_marks(p_tenant_id, p_schedule_id, p_actor, null, p_key,
    jsonb_build_array(jsonb_build_object('student_id', p_student_id, 'section_id', m.section_id, 'theory_marks', coalesce(p_theory, m.theory_marks), 'internal_marks', coalesce(p_internal, m.internal_marks),
      'attendance_flag', 'present', 'remarks', 'workflow correction', 'correction_note', 'Applied by an examination workflow (' || p_key || ')')), null, false);
  if v_res->>'status' <> 'applied' then raise exception 'the marks ledger refused the change: %', v_res->'errors' using errcode = 'P0422'; end if;
  return v_res;
end $$;

create or replace function public.apply_exam_omr_batch(p_tenant_id uuid, p_actor_user_id uuid, p_batch_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.exam_omr_batches%rowtype; rv public.exam_paper_revisions%rowtype; s public.exam_schedules%rowtype; v_obj numeric; v_rows jsonb; v_res jsonb; v_n integer;
begin
  select * into b from public.exam_omr_batches where tenant_id = p_tenant_id and id = p_batch_id for update;
  if not found then raise exception 'batch not found' using errcode = 'P0404'; end if;
  if b.status = 'applied' then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  if b.status <> 'scored' then raise exception 'score the batch first' using errcode = 'P0422'; end if;
  if b.scored_by = p_actor_user_id then raise exception 'the person who scored the batch cannot apply it' using errcode = '42501'; end if;
  select * into rv from public.exam_paper_revisions where id = b.paper_revision_id;
  select * into s from public.exam_schedules where id = b.exam_schedule_id;
  select coalesce(sum(i.marks), 0) into v_obj from public.exam_paper_items i join public.exam_paper_sets st on st.tenant_id = i.tenant_id and st.id = i.set_id join public.exam_question_versions v on v.id = i.question_version_id
   where st.revision_id = rv.id and st.set_label = (select min(set_label) from public.exam_paper_sets where revision_id = rv.id) and v.question_type in ('mcq','msq','true_false');
  if v_obj <> rv.total_marks then raise exception 'the paper has non-objective sections; OMR scores cover only %/% marks and cannot be applied as the total', v_obj, rv.total_marks using errcode = 'P0422'; end if;
  select jsonb_agg(jsonb_build_object('student_id', sc.student_id, 'section_id', en.section_id, 'theory_marks', sc.score, 'attendance_flag', 'present', 'remarks', 'omr batch', 'correction_note', 'Scores applied from OMR batch ' || b.id::text)), count(*) into v_rows, v_n
    from public.exam_omr_scores sc join public.exam_omr_sheets sh on sh.tenant_id = sc.tenant_id and sh.id = sc.sheet_id
    join public.exam_terms t on t.id = s.exam_term_id
    join public.student_enrollments en on en.tenant_id = sc.tenant_id and en.student_id = sc.student_id and en.academic_session_id = t.academic_session_id and en.class_id = s.class_id
   where sh.batch_id = b.id;
  if v_n is null or v_n = 0 then raise exception 'there are no scored sheets to apply' using errcode = 'P0422'; end if;
  if v_n <> (select count(*) from public.exam_omr_scores sc join public.exam_omr_sheets sh on sh.tenant_id = sc.tenant_id and sh.id = sc.sheet_id where sh.batch_id = b.id) then raise exception 'a scored candidate has no enrolment for this class' using errcode = '22023'; end if;
  v_res := public.submit_exam_marks(p_tenant_id, s.id, p_actor_user_id, null, 'omr:' || b.id::text, v_rows, null, false);
  if v_res->>'status' <> 'applied' then raise exception 'the marks ledger refused the scores: %', v_res->'errors' using errcode = 'P0422'; end if;
  update public.exam_omr_batches set status = 'applied', applied_by = p_actor_user_id, applied_at = now() where id = b.id;
  perform private.audit(p_tenant_id, 'exams.omr.applied', 'exam_omr_batch', b.id::text, jsonb_build_object('rows', v_n), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'rows', v_n);
end $$;

-- Moderation: the decider must not have entered or changed the mark either.
create or replace function public.decide_exam_moderation(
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
  if p_decision = 'reject' and length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a rejection needs a reason' using errcode = '22023'; end if;
  if not private.exam_mark_author_known(p_tenant_id, mod.exam_mark_id) then
    raise exception 'maker-checker: nobody is on record as having entered this mark, so it cannot be moderated until it is entered again' using errcode = '42501';
  end if;
  if private.exam_mark_touched_by(p_tenant_id, mod.exam_mark_id, p_actor_user_id, false) then
    raise exception 'maker-checker: you entered or changed this mark, so a different person must decide its moderation' using errcode = '42501';
  end if;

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

-- The reviewer's view of a schedule's marks: status, who is waiting on whom, rejection reasons, and whether the caller is barred from deciding a row.
create or replace function public.exam_marks_review(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_allowed_section_ids uuid[] default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'student_id', m.student_id, 'section_id', m.section_id,
    'theory_marks', m.theory_marks, 'internal_marks', m.internal_marks, 'total_marks', m.total_marks,
    'attendance_flag', m.attendance_flag, 'remarks', m.remarks, 'verification_status', m.verification_status, 'version', m.version,
    'entered_by_user_id', m.entered_by_user_id, 'verified_by_user_id', m.verified_by_user_id, 'verified_at', m.verified_at,
    'rejection_reason', m.rejection_reason, 'rejected_at', m.rejected_at,
    'touched_by_me', private.exam_mark_touched_by(m.tenant_id, m.id, p_actor_user_id),
    'author_known', private.exam_mark_author_known(m.tenant_id, m.id)
  ) order by m.student_id), '[]'::jsonb)
  from public.exam_marks m
  where m.tenant_id = p_tenant_id and m.exam_schedule_id = p_schedule_id
    and (p_allowed_section_ids is null or m.section_id = any(p_allowed_section_ids))
$$;
revoke all on function public.exam_marks_review(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.exam_marks_review(uuid, uuid, uuid, uuid[]) to service_role;


grant execute on function public.verify_exam_marks(uuid, uuid, uuid, text, text, uuid[], uuid[]) to service_role;
grant execute on function public.submit_exam_marks(uuid, uuid, uuid, uuid, text, jsonb, uuid[], boolean) to service_role;
grant execute on function public.decide_exam_moderation(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.apply_exam_omr_batch(uuid, uuid, uuid) to service_role;
