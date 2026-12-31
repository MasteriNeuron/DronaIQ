-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000054
-- Slice 6b: supplementary and improvement examinations, OMR ingestion and scoring, board export batches, versioned fail-safe adapters with a
-- reliable request outbox, and idempotent consumers of other modules' domain events.
--
-- Honesty notes:
--   * OMR: this module scores bubble data that has ALREADY been extracted from a sheet. It contains no image processing and no scanner integration.
--   * Board exports: canonical, frozen, hashed rows for a profile the school configures. No board portal or format is claimed, and nothing is submitted.
--   * Adapters (Modules 25, 28 and 34): contracts are not published, so each adapter is 'unavailable' until an operator marks it available with a contract
--     version; requests are then queued and retried, never faked.
-- Additive only. Depends on 20261219000048..053.

-- ===========================================================================
-- A. Supplementary and improvement examinations
-- ===========================================================================
create table public.exam_supplementary_policies (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  source_term_id uuid not null,
  target_term_id uuid not null,
  kind           text not null check (kind in ('supplementary','improvement')),
  marks_policy   text not null check (marks_policy in ('replace','best_of','cap_at_pass')),
  max_attempts   integer not null default 1 check (max_attempts between 1 and 5),
  opens_at       timestamptz not null,
  closes_at      timestamptz not null,
  status         text not null default 'draft' check (status in ('draft','active','closed')),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  activated_by   uuid,
  activated_at   timestamptz,
  constraint exam_supplementary_policies_unique unique (tenant_id, source_term_id, target_term_id, kind),
  constraint exam_supplementary_policies_tenant_id_id unique (tenant_id, id),
  constraint exam_supplementary_policies_terms check (source_term_id <> target_term_id),
  constraint exam_supplementary_policies_window check (closes_at > opens_at),
  constraint exam_supplementary_policies_checker check (activated_by is null or activated_by <> created_by),
  constraint exam_supplementary_policies_active check ((status = 'draft') = (activated_by is null)),
  constraint exam_supplementary_policies_cap check (marks_policy <> 'cap_at_pass' or kind = 'supplementary'),
  foreign key (tenant_id, source_term_id) references public.exam_terms (tenant_id, id) on delete restrict,
  foreign key (tenant_id, target_term_id) references public.exam_terms (tenant_id, id) on delete restrict
);
create table public.exam_supplementary_candidates (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  policy_id          uuid not null,
  student_id         uuid not null,
  source_schedule_id uuid not null,
  target_schedule_id uuid not null,
  registration_id    uuid,
  attempt_no         integer not null check (attempt_no >= 1),
  source_total       numeric(6,2),
  source_mark_version integer not null,
  source_flag        text not null,
  status             text not null default 'registered' check (status in ('registered','withdrawn','outcome_recorded')),
  final_total        numeric(6,2),
  outcome            text check (outcome in ('passed','failed','improved','not_improved','absent')),
  registered_by      uuid not null,
  registered_at      timestamptz not null default now(),
  outcome_by         uuid,
  outcome_at         timestamptz,
  constraint exam_supplementary_candidates_attempt unique (tenant_id, policy_id, student_id, source_schedule_id, attempt_no),
  constraint exam_supplementary_candidates_tenant_id_id unique (tenant_id, id),
  constraint exam_supplementary_candidates_outcome check ((status = 'outcome_recorded') = (outcome is not null and outcome_by is not null)),
  foreign key (tenant_id, policy_id) references public.exam_supplementary_policies (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, source_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, target_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict
);
create unique index exam_supplementary_candidates_live on public.exam_supplementary_candidates (tenant_id, policy_id, student_id, source_schedule_id) where status = 'registered';
create index exam_supplementary_candidates_target on public.exam_supplementary_candidates (tenant_id, target_schedule_id, status);

create function private.exam_supplementary_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'supplementary records are never deleted' using errcode = 'P0414'; end if;
  if tg_table_name = 'exam_supplementary_candidates' then
    if new.policy_id <> old.policy_id or new.student_id <> old.student_id or new.source_schedule_id <> old.source_schedule_id or new.target_schedule_id <> old.target_schedule_id or new.source_total is distinct from old.source_total or new.source_mark_version <> old.source_mark_version then
      raise exception 'the source marks a supplementary attempt was granted on are immutable' using errcode = 'P0414';
    end if;
    if old.status <> 'registered' and (new.status <> old.status or new.final_total is distinct from old.final_total) then raise exception 'a % attempt cannot change', old.status using errcode = 'P0414'; end if;
  else
    if new.source_term_id <> old.source_term_id or new.target_term_id <> old.target_term_id or new.kind <> old.kind or new.marks_policy <> old.marks_policy or new.max_attempts <> old.max_attempts then raise exception 'a supplementary policy''s terms are immutable' using errcode = 'P0414'; end if;
  end if;
  return new;
end $$;
revoke all on function private.exam_supplementary_guard() from public, anon, authenticated;
create trigger exam_supplementary_policies_guard before update or delete on public.exam_supplementary_policies for each row execute function private.exam_supplementary_guard();
create trigger exam_supplementary_candidates_guard before update or delete on public.exam_supplementary_candidates for each row execute function private.exam_supplementary_guard();

create function public.create_exam_supplementary_policy(p_tenant_id uuid, p_actor_user_id uuid, p_source_term uuid, p_target_term uuid, p_kind text, p_marks_policy text, p_max_attempts integer, p_opens_at timestamptz, p_closes_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_source_term) or not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_target_term) then raise exception 'examination term not found' using errcode = 'P0404'; end if;
  insert into public.exam_supplementary_policies (tenant_id, source_term_id, target_term_id, kind, marks_policy, max_attempts, opens_at, closes_at, created_by)
  values (p_tenant_id, p_source_term, p_target_term, p_kind, p_marks_policy, coalesce(p_max_attempts, 1), p_opens_at, p_closes_at, p_actor_user_id)
  on conflict (tenant_id, source_term_id, target_term_id, kind) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.exam_supplementary_policies where tenant_id = p_tenant_id and source_term_id = p_source_term and target_term_id = p_target_term and kind = p_kind; return jsonb_build_object('status', 'applied', 'replayed', true, 'policy_id', v_id); end if;
  perform private.audit(p_tenant_id, 'exams.supplementary.policy_created', 'exam_supplementary_policy', v_id::text, jsonb_build_object('kind', p_kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'policy_id', v_id);
end $$;
revoke all on function public.create_exam_supplementary_policy(uuid, uuid, uuid, uuid, text, text, integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.create_exam_supplementary_policy(uuid, uuid, uuid, uuid, text, text, integer, timestamptz, timestamptz) to service_role;

create function public.activate_exam_supplementary_policy(p_tenant_id uuid, p_actor_user_id uuid, p_policy_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.exam_supplementary_policies%rowtype;
begin
  select * into p from public.exam_supplementary_policies where tenant_id = p_tenant_id and id = p_policy_id for update;
  if not found then raise exception 'policy not found' using errcode = 'P0404'; end if;
  if p.status = 'active' then return jsonb_build_object('status', 'active', 'replayed', true); end if;
  if p.status <> 'draft' then raise exception 'the policy is %', p.status using errcode = 'P0409'; end if;
  if p.created_by = p_actor_user_id then raise exception 'the author cannot activate their own policy' using errcode = '42501'; end if;
  update public.exam_supplementary_policies set status = 'active', activated_by = p_actor_user_id, activated_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'exams.supplementary.policy_activated', 'exam_supplementary_policy', p.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'active', 'replayed', false);
end $$;
revoke all on function public.activate_exam_supplementary_policy(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.activate_exam_supplementary_policy(uuid, uuid, uuid) to service_role;

create function public.register_exam_supplementary_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_policy_id uuid, p_student_id uuid, p_source_schedule_id uuid, p_target_schedule_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.exam_supplementary_policies%rowtype; src public.exam_schedules%rowtype; tgt public.exam_schedules%rowtype; m public.exam_marks%rowtype; ex public.exam_supplementary_candidates%rowtype;
  v_n integer; v_id uuid; v_reg jsonb; v_regid uuid; v_subjects jsonb;
begin
  select * into p from public.exam_supplementary_policies where tenant_id = p_tenant_id and id = p_policy_id;
  if not found then raise exception 'policy not found' using errcode = 'P0404'; end if;
  if p.status <> 'active' then raise exception 'the policy is not active' using errcode = 'P0422'; end if;
  if now() not between p.opens_at and p.closes_at then raise exception 'registration for this examination is closed' using errcode = 'P0422'; end if;
  select * into src from public.exam_schedules where tenant_id = p_tenant_id and id = p_source_schedule_id;
  select * into tgt from public.exam_schedules where tenant_id = p_tenant_id and id = p_target_schedule_id;
  if src.id is null or tgt.id is null then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  if src.exam_term_id <> p.source_term_id or tgt.exam_term_id <> p.target_term_id then raise exception 'the schedules do not belong to the policy''s terms' using errcode = '22023'; end if;
  if src.class_id <> tgt.class_id or src.subject_id <> tgt.subject_id then raise exception 'the supplementary paper must be for the same class and subject' using errcode = '22023'; end if;
  select * into ex from public.exam_supplementary_candidates where tenant_id = p_tenant_id and policy_id = p.id and student_id = p_student_id and source_schedule_id = src.id and status = 'registered';
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'candidate_id', ex.id, 'attempt_no', ex.attempt_no); end if;
  if private.exam_lock_level(p_tenant_id, src.exam_term_id, src.id) is distinct from 'final' then raise exception 'the original marks must be finally locked first' using errcode = 'P0422'; end if;
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = src.id and student_id = p_student_id;
  if not found then raise exception 'the student has no recorded result for the original paper' using errcode = 'P0422'; end if;
  if src.pass_marks is null then raise exception 'the original paper has no pass mark configured' using errcode = 'P0422'; end if;
  if p.kind = 'supplementary' and not (m.attendance_flag = 'absent' or coalesce(m.total_marks, 0) < src.pass_marks) then raise exception 'only a candidate who failed or was absent can take the supplementary paper' using errcode = 'P0422'; end if;
  if p.kind = 'improvement' and not (m.attendance_flag = 'present' and coalesce(m.total_marks, 0) >= src.pass_marks) then raise exception 'improvement is for a candidate who passed' using errcode = 'P0422'; end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_sup:' || p_tenant_id::text || ':' || p_student_id::text || ':' || src.id::text, 0));
  select count(*) into v_n from public.exam_supplementary_candidates where tenant_id = p_tenant_id and policy_id = p.id and student_id = p_student_id and source_schedule_id = src.id and status <> 'withdrawn';
  if v_n >= p.max_attempts then raise exception 'the limit of % attempt(s) has been reached', p.max_attempts using errcode = 'P0422'; end if;
  -- term-level registration (roll number, eligibility) is the Slice 4 workflow; supplementary candidates use it, they do not bypass it
  v_reg := public.register_exam_candidate(p_tenant_id, p_actor_user_id, p.target_term_id, p_student_id, 'admin', jsonb_build_array(jsonb_build_object('exam_schedule_id', tgt.id)));
  v_regid := (v_reg->>'registration_id')::uuid;
  if not exists (select 1 from public.exam_registration_subjects where tenant_id = p_tenant_id and registration_id = v_regid and exam_schedule_id = tgt.id and status = 'registered') then
    select coalesce(jsonb_agg(jsonb_build_object('exam_schedule_id', rs.exam_schedule_id)), '[]'::jsonb) || jsonb_build_array(jsonb_build_object('exam_schedule_id', tgt.id)) into v_subjects
      from public.exam_registration_subjects rs where rs.tenant_id = p_tenant_id and rs.registration_id = v_regid and rs.status = 'registered';
    perform public.set_exam_registration_subjects(p_tenant_id, p_actor_user_id, v_regid, v_subjects, 'supplementary paper added');
  end if;
  insert into public.exam_supplementary_candidates (tenant_id, policy_id, student_id, source_schedule_id, target_schedule_id, registration_id, attempt_no, source_total, source_mark_version, source_flag, registered_by)
  values (p_tenant_id, p.id, p_student_id, src.id, tgt.id, v_regid, v_n + 1, m.total_marks, m.version, m.attendance_flag, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.supplementary.registered', 'exam_supplementary_candidate', v_id::text, jsonb_build_object('kind', p.kind, 'attempt', v_n + 1), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'candidate_id', v_id, 'attempt_no', v_n + 1, 'registration_id', v_regid);
end $$;
revoke all on function public.register_exam_supplementary_candidate(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.register_exam_supplementary_candidate(uuid, uuid, uuid, uuid, uuid, uuid) to service_role;

-- Computes the policy's final mark once the sitting's marks are verified. Module 10 owns the official result; this records what the policy yields.
create function public.record_exam_supplementary_outcome(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_supplementary_candidates%rowtype; p public.exam_supplementary_policies%rowtype; tgt public.exam_schedules%rowtype; m public.exam_marks%rowtype; v_final numeric; v_out text;
begin
  select * into c from public.exam_supplementary_candidates where tenant_id = p_tenant_id and id = p_candidate_id for update;
  if not found then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if c.status = 'outcome_recorded' then return jsonb_build_object('status', 'outcome_recorded', 'replayed', true, 'final_total', c.final_total, 'outcome', c.outcome); end if;
  if c.status <> 'registered' then raise exception 'the attempt is %', c.status using errcode = 'P0409'; end if;
  select * into p from public.exam_supplementary_policies where id = c.policy_id;
  select * into tgt from public.exam_schedules where id = c.target_schedule_id;
  select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = tgt.id and student_id = c.student_id;
  if not found or m.verification_status <> 'verified' then raise exception 'the sitting''s marks must be entered and verified first' using errcode = 'P0422'; end if;
  if m.attendance_flag = 'absent' then
    v_final := c.source_total; v_out := 'absent';
  else
    v_final := case p.marks_policy when 'replace' then m.total_marks when 'best_of' then greatest(coalesce(c.source_total, 0), m.total_marks) else (case when m.total_marks >= tgt.pass_marks then tgt.pass_marks else m.total_marks end) end;
    v_out := case p.kind when 'supplementary' then (case when m.total_marks >= tgt.pass_marks then 'passed' else 'failed' end) else (case when v_final > coalesce(c.source_total, 0) then 'improved' else 'not_improved' end) end;
  end if;
  update public.exam_supplementary_candidates set status = 'outcome_recorded', final_total = v_final, outcome = v_out, outcome_by = p_actor_user_id, outcome_at = now() where id = c.id;
  perform private.audit(p_tenant_id, 'exams.supplementary.outcome', 'exam_supplementary_candidate', c.id::text, jsonb_build_object('outcome', v_out), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.supplementary.outcome_recorded', jsonb_build_object('schema_version', 1, 'candidate_id', c.id, 'outcome', v_out), 'examination.supplementary.outcome_recorded:' || c.id::text);
  return jsonb_build_object('status', 'outcome_recorded', 'replayed', false, 'final_total', v_final, 'outcome', v_out);
end $$;
revoke all on function public.record_exam_supplementary_outcome(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_exam_supplementary_outcome(uuid, uuid, uuid) to service_role;

create function public.withdraw_exam_supplementary_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_supplementary_candidates%rowtype;
begin
  if not private.exam_safe_text(p_reason, 5, 500) then raise exception 'withdrawal needs a reason' using errcode = '22023'; end if;
  select * into c from public.exam_supplementary_candidates where tenant_id = p_tenant_id and id = p_candidate_id for update;
  if not found then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if c.status = 'withdrawn' then return jsonb_build_object('status', 'withdrawn', 'replayed', true); end if;
  if c.status <> 'registered' then raise exception 'the attempt is %', c.status using errcode = 'P0409'; end if;
  update public.exam_supplementary_candidates set status = 'withdrawn' where id = c.id;
  perform private.audit(p_tenant_id, 'exams.supplementary.withdrawn', 'exam_supplementary_candidate', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'withdrawn', 'replayed', false);
end $$;
revoke all on function public.withdraw_exam_supplementary_candidate(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_exam_supplementary_candidate(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- B. OMR: templates, batches, sheets, scores (bubble data in, marks out; no image processing)
-- ===========================================================================
create table public.exam_omr_templates (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  version     integer not null check (version >= 1),
  status      text not null default 'draft' check (status in ('draft','approved','retired')),
  config      jsonb not null,
  created_by  uuid not null,
  approved_by uuid,
  created_at  timestamptz not null default now(),
  constraint exam_omr_templates_unique unique (tenant_id, code, version),
  constraint exam_omr_templates_tenant_id_id unique (tenant_id, id),
  constraint exam_omr_templates_checker check (approved_by is null or approved_by <> created_by),
  constraint exam_omr_templates_approved check ((status = 'approved') <= (approved_by is not null))
);
create function private.exam_omr_template_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'templates are never deleted' using errcode = 'P0414'; end if;
  if old.status <> 'draft' and new.config <> old.config then raise exception 'an approved template is immutable' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'draft' and new.status = 'approved') or (old.status = 'approved' and new.status = 'retired')) then raise exception 'invalid template transition' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_omr_template_guard() from public, anon, authenticated;
create trigger exam_omr_templates_guard before update or delete on public.exam_omr_templates for each row execute function private.exam_omr_template_guard();

create table public.exam_omr_batches (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id uuid not null,
  paper_revision_id uuid not null,
  template_id      uuid not null,
  idempotency_key  text not null,
  source_ref       text,
  source_sha256    text not null,
  status           text not null default 'ingested' check (status in ('ingested','scored','applied')),
  sheet_count      integer not null,
  flagged_count    integer not null,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  scored_by        uuid,
  scored_at        timestamptz,
  applied_by       uuid,
  applied_at       timestamptz,
  constraint exam_omr_batches_idem unique (tenant_id, idempotency_key),
  constraint exam_omr_batches_tenant_id_id unique (tenant_id, id),
  constraint exam_omr_batches_source check (source_ref is null or (source_ref !~* '^https?://' and length(source_ref) <= 300)),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, paper_revision_id) references public.exam_paper_revisions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, template_id) references public.exam_omr_templates (tenant_id, id) on delete restrict
);
create table public.exam_omr_sheets (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  batch_id    uuid not null,
  seq         integer not null,
  roll_number text,
  student_id  uuid,
  set_label   text,
  responses   jsonb not null,
  flags       text[] not null default '{}',
  status      text not null default 'ok' check (status in ('ok','flagged','resolved','rejected')),
  resolved_by uuid,
  resolved_at timestamptz,
  resolution_note text,
  constraint exam_omr_sheets_unique unique (tenant_id, batch_id, seq),
  constraint exam_omr_sheets_tenant_id_id unique (tenant_id, id),
  constraint exam_omr_sheets_resolution check ((status in ('resolved','rejected')) = (resolved_by is not null)),
  foreign key (tenant_id, batch_id) references public.exam_omr_batches (tenant_id, id) on delete restrict
);
create unique index exam_omr_sheets_student on public.exam_omr_sheets (tenant_id, batch_id, student_id) where student_id is not null and status in ('ok','resolved');
create table public.exam_omr_scores (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  sheet_id   uuid not null,
  student_id uuid not null,
  score      numeric(7,2) not null check (score >= 0),
  max_score  numeric(7,2) not null,
  correct    integer not null,
  wrong      integer not null,
  unattempted integer not null,
  detail     jsonb not null,
  scored_at  timestamptz not null default now(),
  constraint exam_omr_scores_sheet unique (tenant_id, sheet_id),
  foreign key (tenant_id, sheet_id) references public.exam_omr_sheets (tenant_id, id) on delete restrict
);
create function private.exam_omr_sheet_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_status text;
begin
  if tg_op = 'DELETE' then raise exception 'OMR evidence is never deleted' using errcode = 'P0414'; end if;
  select status into v_status from public.exam_omr_batches where id = new.batch_id;
  if v_status = 'applied' then raise exception 'the batch has been applied to marks; its sheets are frozen' using errcode = 'P0414'; end if;
  if new.batch_id <> old.batch_id or new.seq <> old.seq or new.roll_number is distinct from old.roll_number then raise exception 'sheet identity is immutable' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_omr_sheet_guard() from public, anon, authenticated;
create trigger exam_omr_sheets_guard before update or delete on public.exam_omr_sheets for each row execute function private.exam_omr_sheet_guard();

create function public.approve_exam_omr_template(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_config jsonb, p_template_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.exam_omr_templates%rowtype; v_ver integer; v_id uuid; o jsonb;
begin
  if p_template_id is null then
    if private.jt(p_config) <> 'object' or private.jt(p_config->'questions') <> 'number' or (p_config->>'questions')::int not between 1 and 300 or private.jt(p_config->'options') <> 'array' or jsonb_array_length(p_config->'options') not between 2 and 8 then
      raise exception 'a template needs questions (1 to 300) and options (2 to 8 letters)' using errcode = '22023';
    end if;
    for o in select * from jsonb_array_elements(p_config->'options') loop if private.jt(o) <> 'string' or (o #>> '{}') !~ '^[A-H]$' then raise exception 'options must be letters A to H' using errcode = '22023'; end if; end loop;
    select coalesce(max(version), 0) + 1 into v_ver from public.exam_omr_templates where tenant_id = p_tenant_id and code = p_code;
    insert into public.exam_omr_templates (tenant_id, code, version, config, created_by) values (p_tenant_id, p_code, v_ver, p_config, p_actor_user_id) returning id into v_id;
    return jsonb_build_object('status', 'draft', 'template_id', v_id, 'version', v_ver);
  end if;
  select * into t from public.exam_omr_templates where tenant_id = p_tenant_id and id = p_template_id for update;
  if not found then raise exception 'template not found' using errcode = 'P0404'; end if;
  if t.status = 'approved' and t.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if t.status <> 'draft' then raise exception 'the template is %', t.status using errcode = 'P0409'; end if;
  if t.created_by = p_actor_user_id then raise exception 'the author cannot approve their own template' using errcode = '42501'; end if;
  update public.exam_omr_templates set status = 'retired' where tenant_id = p_tenant_id and code = t.code and status = 'approved';
  update public.exam_omr_templates set status = 'approved', approved_by = p_actor_user_id where id = t.id;
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_exam_omr_template(uuid, uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.approve_exam_omr_template(uuid, uuid, text, jsonb, uuid) to service_role;

-- Objective items of one paper set, in OMR order. Internal choice cannot be read from a bubble sheet, so such a paper is refused.
create function private.exam_omr_items(p_tenant_id uuid, p_revision_id uuid, p_set text) returns table (omr_no integer, item_id uuid, version_id uuid, qtype text, marks numeric, neg numeric, scoring jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.exam_paper_items i join public.exam_paper_sets s on s.tenant_id = i.tenant_id and s.id = i.set_id where s.tenant_id = p_tenant_id and s.revision_id = p_revision_id and i.alternative > 0) then
    raise exception 'a paper with internal choice cannot be scored from a bubble sheet' using errcode = 'P0422';
  end if;
  return query select (row_number() over (order by i.section_code, i.question_number))::integer, i.id, i.question_version_id, v.question_type, i.marks, i.negative_marks, i.scoring
    from public.exam_paper_items i join public.exam_paper_sets s on s.tenant_id = i.tenant_id and s.id = i.set_id join public.exam_question_versions v on v.tenant_id = i.tenant_id and v.id = i.question_version_id
   where s.tenant_id = p_tenant_id and s.revision_id = p_revision_id and s.set_label = p_set and v.question_type in ('mcq','msq','true_false') order by 1;
end $$;
revoke all on function private.exam_omr_items(uuid, uuid, text) from public, anon, authenticated;

create function private.exam_omr_flags(p_cfg jsonb, p_items integer, p_responses jsonb, p_types text[]) returns text[]
language plpgsql immutable set search_path = ''
as $$
declare k text; v jsonb; v_flags text[] := '{}'; v_opts text[]; v_blank integer := 0; n integer; x text;
begin
  select array_agg(o) into v_opts from jsonb_array_elements_text(p_cfg->'options') o;
  if private.jt(p_responses) <> 'object' then return array['malformed_responses']; end if;
  for n in 1..p_items loop
    k := n::text; v := p_responses->k;
    if v is null or private.jt(v) = 'null' then v_blank := v_blank + 1; continue; end if;
    if private.jt(v) = 'string' then
      if not ((v #>> '{}') = any(v_opts)) then v_flags := v_flags || ('invalid_option:' || k); end if;
    elsif private.jt(v) = 'array' then
      for x in select jsonb_array_elements_text(v) loop if not (x = any(v_opts)) then v_flags := v_flags || ('invalid_option:' || k); exit; end if; end loop;
      if jsonb_array_length(v) = 0 then v_blank := v_blank + 1;
      elsif p_types[n] <> 'msq' and jsonb_array_length(v) > 1 then v_flags := v_flags || ('multiple_marks:' || k); end if;
    else v_flags := v_flags || ('malformed_response:' || k); end if;
  end loop;
  if exists (select 1 from jsonb_object_keys(p_responses) kk where kk !~ '^[0-9]+$' or kk::bigint < 1 or kk::bigint > p_items) then v_flags := v_flags || 'unknown_question'::text; end if;
  if v_blank = p_items then v_flags := v_flags || 'blank_sheet'::text; end if;
  return v_flags;
end $$;
revoke all on function private.exam_omr_flags(jsonb, integer, jsonb, text[]) from public, anon, authenticated;

create function public.ingest_exam_omr_batch(p_tenant_id uuid, p_actor_user_id uuid, p_schedule_id uuid, p_revision_id uuid, p_template_id uuid, p_idempotency_key text, p_source_ref text, p_sheets jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.exam_schedules%rowtype; rv public.exam_paper_revisions%rowtype; t public.exam_omr_templates%rowtype; b public.exam_omr_batches%rowtype; v_sha text; v_n integer := 0; sh jsonb; v_types text[]; v_cnt integer;
  v_roll text; v_set text; v_student uuid; v_flags text[]; v_status text; v_flagged integer := 0; v_id uuid; v_seen text[] := '{}'; v_sheets_sets text[];
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  if private.jt(p_sheets) <> 'array' or jsonb_array_length(p_sheets) not between 1 and 2000 then raise exception 'sheets must be a list of 1 to 2000' using errcode = '22023'; end if;
  if p_source_ref is not null and btrim(p_source_ref) ~* '^https?://' then raise exception 'the source must be a private storage key, never a URL' using errcode = '22023'; end if;
  v_sha := private.exam_sha_text(p_sheets::text);
  perform pg_advisory_xact_lock(hashtextextended('omr:' || p_tenant_id::text || ':' || p_idempotency_key, 0));
  select * into b from public.exam_omr_batches where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if b.source_sha256 <> v_sha or b.exam_schedule_id <> p_schedule_id then raise exception 'the idempotency key was used with different sheets' using errcode = 'P0409'; end if;
    return jsonb_build_object('status', 'ingested', 'replayed', true, 'batch_id', b.id, 'sheets', b.sheet_count, 'flagged', b.flagged_count);
  end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into rv from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  if rv.status <> 'published' then raise exception 'only a published paper can be scored' using errcode = 'P0422'; end if;
  if not exists (select 1 from public.exam_papers where id = rv.paper_id and exam_schedule_id = s.id) then raise exception 'the paper belongs to a different examination' using errcode = '22023'; end if;
  select * into t from public.exam_omr_templates where tenant_id = p_tenant_id and id = p_template_id;
  if not found or t.status <> 'approved' then raise exception 'an approved OMR template is required' using errcode = 'P0422'; end if;
  select array_agg(set_label) into v_sheets_sets from public.exam_paper_sets where tenant_id = p_tenant_id and revision_id = rv.id;
  insert into public.exam_omr_batches (tenant_id, exam_schedule_id, paper_revision_id, template_id, idempotency_key, source_ref, source_sha256, sheet_count, flagged_count, created_by)
  values (p_tenant_id, s.id, rv.id, t.id, p_idempotency_key, nullif(btrim(coalesce(p_source_ref, '')), ''), v_sha, jsonb_array_length(p_sheets), 0, p_actor_user_id) returning * into b;
  for sh in select * from jsonb_array_elements(p_sheets) loop
    v_n := v_n + 1; v_roll := nullif(btrim(coalesce(sh->>'roll_number', '')), ''); v_set := coalesce(nullif(sh->>'set_label', ''), 'A'); v_student := null; v_flags := '{}';
    if v_set <> all(v_sheets_sets) then v_flags := v_flags || 'unknown_set'::text; v_set := null; end if;
    if v_roll is null then v_flags := v_flags || 'missing_roll'::text;
    else
      select r.student_id into v_student from public.exam_candidate_registrations r where r.tenant_id = p_tenant_id and r.exam_term_id = s.exam_term_id and r.roll_number = v_roll and r.status in ('registered','confirmed') and r.eligibility_status in ('eligible','excepted');
      if v_student is null then v_flags := v_flags || 'unknown_roll'::text;
      elsif v_roll = any(v_seen) then v_flags := v_flags || 'duplicate_roll'::text; v_student := null;
      end if;
      v_seen := v_seen || v_roll;
    end if;
    if v_set is not null then
      select array_agg(qtype order by omr_no), count(*) into v_types, v_cnt from private.exam_omr_items(p_tenant_id, rv.id, v_set);
      if coalesce(v_cnt, 0) <> (t.config->>'questions')::int then raise exception 'the template has % questions but set % has % scorable questions', t.config->>'questions', v_set, coalesce(v_cnt, 0) using errcode = 'P0422'; end if;
      v_flags := v_flags || private.exam_omr_flags(t.config, v_cnt, coalesce(sh->'responses', 'null'::jsonb), v_types);
    end if;
    v_status := case when cardinality(v_flags) > 0 then 'flagged' else 'ok' end;
    if v_status = 'flagged' then v_flagged := v_flagged + 1; end if;
    insert into public.exam_omr_sheets (tenant_id, batch_id, seq, roll_number, student_id, set_label, responses, flags, status)
    values (p_tenant_id, b.id, v_n, v_roll, v_student, v_set, coalesce(sh->'responses', '{}'::jsonb), v_flags, v_status);
  end loop;
  update public.exam_omr_batches set flagged_count = v_flagged where id = b.id;
  perform private.audit(p_tenant_id, 'exams.omr.ingested', 'exam_omr_batch', b.id::text, jsonb_build_object('sheets', v_n, 'flagged', v_flagged), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'ingested', 'replayed', false, 'batch_id', b.id, 'sheets', v_n, 'flagged', v_flagged);
end $$;
revoke all on function public.ingest_exam_omr_batch(uuid, uuid, uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_exam_omr_batch(uuid, uuid, uuid, uuid, uuid, text, text, jsonb) to service_role;

-- A human corrects or rejects a flagged sheet. The corrector is not the person who ingested the batch.
create function public.resolve_exam_omr_sheet(p_tenant_id uuid, p_actor_user_id uuid, p_sheet_id uuid, p_action text, p_roll_number text, p_responses jsonb, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sh public.exam_omr_sheets%rowtype; b public.exam_omr_batches%rowtype; t public.exam_omr_templates%rowtype; s public.exam_schedules%rowtype; v_student uuid; v_types text[]; v_cnt integer; v_flags text[]; v_roll text;
begin
  if p_action not in ('correct','reject') then raise exception 'action must be correct or reject' using errcode = '22023'; end if;
  if not private.exam_safe_text(p_note, 5, 500) then raise exception 'a resolution needs a note' using errcode = '22023'; end if;
  select * into sh from public.exam_omr_sheets where tenant_id = p_tenant_id and id = p_sheet_id for update;
  if not found then raise exception 'sheet not found' using errcode = 'P0404'; end if;
  select * into b from public.exam_omr_batches where id = sh.batch_id;
  if b.status = 'applied' then raise exception 'the batch has been applied' using errcode = 'P0414'; end if;
  if b.created_by = p_actor_user_id then raise exception 'the person who ingested a batch cannot resolve its flagged sheets' using errcode = '42501'; end if;
  if sh.status in ('resolved','rejected') then return jsonb_build_object('status', sh.status, 'replayed', true); end if;
  if sh.status = 'ok' then raise exception 'the sheet is not flagged' using errcode = 'P0409'; end if;
  if p_action = 'reject' then
    update public.exam_omr_sheets set status = 'rejected', resolved_by = p_actor_user_id, resolved_at = now(), resolution_note = btrim(p_note) where id = sh.id;
    return jsonb_build_object('status', 'rejected', 'replayed', false);
  end if;
  select * into t from public.exam_omr_templates where id = b.template_id;
  select * into s from public.exam_schedules where id = b.exam_schedule_id;
  v_roll := coalesce(nullif(btrim(coalesce(p_roll_number, '')), ''), sh.roll_number);
  select r.student_id into v_student from public.exam_candidate_registrations r where r.tenant_id = p_tenant_id and r.exam_term_id = s.exam_term_id and r.roll_number = v_roll and r.status in ('registered','confirmed') and r.eligibility_status in ('eligible','excepted');
  if v_student is null then raise exception 'the roll number does not match an eligible registered candidate' using errcode = '22023'; end if;
  if exists (select 1 from public.exam_omr_sheets x where x.batch_id = b.id and x.student_id = v_student and x.status in ('ok','resolved') and x.id <> sh.id) then raise exception 'another sheet in this batch is already accepted for that candidate' using errcode = 'P0409'; end if;
  select array_agg(qtype order by omr_no), count(*) into v_types, v_cnt from private.exam_omr_items(p_tenant_id, b.paper_revision_id, coalesce(sh.set_label, 'A'));
  v_flags := private.exam_omr_flags(t.config, v_cnt, coalesce(p_responses, sh.responses), v_types);
  if cardinality(v_flags) > 0 and not (v_flags <@ array['blank_sheet']) then raise exception 'the corrected sheet still has problems: %', v_flags using errcode = '22023'; end if;
  update public.exam_omr_sheets set status = 'resolved', student_id = v_student, responses = coalesce(p_responses, responses), flags = v_flags, resolved_by = p_actor_user_id, resolved_at = now(), resolution_note = btrim(p_note) where id = sh.id;
  perform private.audit(p_tenant_id, 'exams.omr.sheet_resolved', 'exam_omr_sheet', sh.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'resolved', 'replayed', false);
end $$;
revoke all on function public.resolve_exam_omr_sheet(uuid, uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.resolve_exam_omr_sheet(uuid, uuid, uuid, text, text, jsonb, text) to service_role;

-- Scoring reads the answer keys inside the database and returns totals only; keys never leave it.
create function public.score_exam_omr_batch(p_tenant_id uuid, p_actor_user_id uuid, p_batch_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b public.exam_omr_batches%rowtype; sh record; it record; k jsonb; sel text[]; cor text[]; v_score numeric; v_ok integer; v_bad integer; v_none integer; v_award numeric; v_detail jsonb; v_right integer; v_wrong integer; v_pol text; v_n integer := 0; v_max numeric;
begin
  select * into b from public.exam_omr_batches where tenant_id = p_tenant_id and id = p_batch_id for update;
  if not found then raise exception 'batch not found' using errcode = 'P0404'; end if;
  if b.status = 'applied' then raise exception 'the batch has been applied' using errcode = 'P0414'; end if;
  if exists (select 1 from public.exam_omr_sheets where batch_id = b.id and status = 'flagged') then raise exception 'resolve or reject the flagged sheets first' using errcode = 'P0422'; end if;
  delete from public.exam_omr_scores where tenant_id = p_tenant_id and sheet_id in (select id from public.exam_omr_sheets where batch_id = b.id);
  for sh in select * from public.exam_omr_sheets where batch_id = b.id and status in ('ok','resolved') and student_id is not null order by seq loop
    v_score := 0; v_ok := 0; v_bad := 0; v_none := 0; v_detail := '[]'::jsonb; v_max := 0;
    for it in select * from private.exam_omr_items(p_tenant_id, b.paper_revision_id, coalesce(sh.set_label, 'A')) order by omr_no loop
      select answer into k from public.exam_question_answer_keys where tenant_id = p_tenant_id and version_id = it.version_id;
      v_max := v_max + it.marks;
      if it.qtype = 'true_false' then cor := array[case when (k->>'value')::boolean then 'A' else 'B' end]; else select coalesce(array_agg(x), '{}') into cor from jsonb_array_elements_text(k->'keys') x; end if;
      k := sh.responses->(it.omr_no::text);
      if k is null or private.jt(k) = 'null' or (private.jt(k) = 'array' and jsonb_array_length(k) = 0) then sel := '{}'; elsif private.jt(k) = 'string' then sel := array[k #>> '{}']; else select array_agg(x) into sel from jsonb_array_elements_text(k) x; end if;
      v_award := 0;
      if cardinality(sel) = 0 then v_none := v_none + 1;
      elsif it.qtype <> 'msq' then
        if sel[1] = cor[1] then v_award := it.marks; v_ok := v_ok + 1; else v_award := -it.neg; v_bad := v_bad + 1; end if;
      else
        select count(*) into v_right from unnest(sel) x where x = any(cor); select count(*) into v_wrong from unnest(sel) x where not (x = any(cor));
        v_pol := coalesce(it.scoring->'partial_credit'->>'msq', 'none');
        if v_pol = 'proportional' then v_award := round(it.marks * greatest(v_right - v_wrong, 0) / cardinality(cor), 2);
        elsif v_pol = 'proportional_no_wrong' then v_award := case when v_wrong > 0 then -it.neg else round(it.marks * v_right / cardinality(cor), 2) end;
        else v_award := case when v_right = cardinality(cor) and v_wrong = 0 then it.marks when v_wrong > 0 then -it.neg else 0 end; end if;
        if v_award = it.marks then v_ok := v_ok + 1; elsif v_award < 0 or (v_award = 0 and v_wrong > 0) then v_bad := v_bad + 1; end if;
      end if;
      v_score := v_score + v_award; v_detail := v_detail || jsonb_build_object('q', it.omr_no, 'marks', v_award);
    end loop;
    insert into public.exam_omr_scores (tenant_id, sheet_id, student_id, score, max_score, correct, wrong, unattempted, detail) values (p_tenant_id, sh.id, sh.student_id, greatest(v_score, 0), v_max, v_ok, v_bad, v_none, v_detail);
    v_n := v_n + 1;
  end loop;
  update public.exam_omr_batches set status = 'scored', scored_by = p_actor_user_id, scored_at = now() where id = b.id;
  perform private.audit(p_tenant_id, 'exams.omr.scored', 'exam_omr_batch', b.id::text, jsonb_build_object('sheets', v_n), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'scored', 'sheets_scored', v_n);
end $$;
revoke all on function public.score_exam_omr_batch(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.score_exam_omr_batch(uuid, uuid, uuid) to service_role;

-- Writes the scores to the marks ledger. Only allowed for a paper that is fully objective, by someone other than the person who scored.
create function public.apply_exam_omr_batch(p_tenant_id uuid, p_actor_user_id uuid, p_batch_id uuid) returns jsonb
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
  select jsonb_agg(jsonb_build_object('student_id', sc.student_id, 'section_id', en.section_id, 'theory_marks', sc.score, 'attendance_flag', 'present', 'remarks', 'omr batch')), count(*) into v_rows, v_n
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
revoke all on function public.apply_exam_omr_batch(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_exam_omr_batch(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- C. Board export batches (canonical, frozen, hashed; nothing is submitted anywhere)
-- ===========================================================================
create table public.exam_board_export_profiles (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null check (code ~ '^[a-z0-9][a-z0-9_.-]{0,40}$'),
  board_code     text not null check (length(btrim(board_code)) between 1 and 40),
  format_version text not null check (length(btrim(format_version)) between 1 and 40),
  columns        jsonb not null,
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  constraint exam_board_export_profiles_unique unique (tenant_id, code),
  constraint exam_board_export_profiles_columns check (private.jt(columns) = 'array' and jsonb_array_length(columns) between 1 and 40)
);
create table public.exam_board_exports (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  exam_term_id  uuid not null,
  profile_code  text not null,
  idempotency_key text not null,
  status        text not null default 'draft' check (status in ('draft','frozen','superseded')),
  errors        jsonb not null default '[]'::jsonb,
  row_count     integer not null default 0,
  payload_sha256 text,
  artifact_ref  text,
  submission_status text not null default 'not_submitted' check (submission_status in ('not_submitted','adapter_unavailable')),
  built_by      uuid not null,
  built_at      timestamptz not null default now(),
  frozen_by     uuid,
  frozen_at     timestamptz,
  constraint exam_board_exports_idem unique (tenant_id, idempotency_key),
  constraint exam_board_exports_tenant_id_id unique (tenant_id, id),
  constraint exam_board_exports_checker check (frozen_by is null or frozen_by <> built_by),
  constraint exam_board_exports_frozen check ((status in ('frozen','superseded')) = (frozen_by is not null and payload_sha256 is not null)),
  constraint exam_board_exports_private check (artifact_ref is null or (artifact_ref !~* '^https?://' and length(artifact_ref) <= 300)),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete restrict
);
create unique index exam_board_exports_one_frozen on public.exam_board_exports (tenant_id, exam_term_id, profile_code) where status = 'frozen';
create table public.exam_board_export_rows (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  export_id uuid not null,
  seq       integer not null,
  row       jsonb not null,
  constraint exam_board_export_rows_unique unique (tenant_id, export_id, seq),
  foreign key (tenant_id, export_id) references public.exam_board_exports (tenant_id, id) on delete restrict
);
create function private.exam_board_export_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' then raise exception 'exports are never deleted' using errcode = 'P0414'; end if;
  if tg_table_name = 'exam_board_export_rows' then
    if tg_op = 'UPDATE' or (select status from public.exam_board_exports where id = new.export_id) <> 'draft' then raise exception 'export rows are written once while the export is a draft' using errcode = 'P0414'; end if;
    return new;
  end if;
  if old.status <> 'draft' and (new.row_count <> old.row_count or new.payload_sha256 is distinct from old.payload_sha256 or new.errors <> old.errors or new.exam_term_id <> old.exam_term_id or new.profile_code <> old.profile_code) then raise exception 'a frozen export is immutable' using errcode = 'P0414'; end if;
  if old.artifact_ref is not null and new.artifact_ref is distinct from old.artifact_ref then raise exception 'the artifact reference is set once' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'draft' and new.status = 'frozen') or (old.status = 'frozen' and new.status = 'superseded')) then raise exception 'invalid export transition' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_board_export_guard() from public, anon, authenticated;
create trigger exam_board_exports_guard before update or delete on public.exam_board_exports for each row execute function private.exam_board_export_guard();
create trigger exam_board_export_rows_guard before insert or update or delete on public.exam_board_export_rows for each row execute function private.exam_board_export_guard();

create function public.upsert_exam_board_export_profile(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_board_code text, p_format_version text, p_columns jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if private.jt(p_columns) <> 'array' or exists (select 1 from jsonb_array_elements_text(p_columns) c where c not in ('roll_number','admission_no','full_name','class_id','subject_code','theory_marks','internal_marks','total_marks','attendance_flag')) then
    raise exception 'columns must be drawn from roll_number, admission_no, full_name, class_id, subject_code, theory_marks, internal_marks, total_marks, attendance_flag' using errcode = '22023';
  end if;
  insert into public.exam_board_export_profiles (tenant_id, code, board_code, format_version, columns, created_by) values (p_tenant_id, p_code, p_board_code, p_format_version, p_columns, p_actor_user_id)
  on conflict (tenant_id, code) do update set board_code = excluded.board_code, format_version = excluded.format_version, columns = excluded.columns;
  perform private.audit(p_tenant_id, 'exams.board_export.profile_set', 'exam_board_export_profile', p_code, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.upsert_exam_board_export_profile(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_exam_board_export_profile(uuid, uuid, text, text, text, jsonb) to service_role;

create function public.build_exam_board_export(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_profile_code text, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  pr public.exam_board_export_profiles%rowtype; e public.exam_board_exports%rowtype; v_errors jsonb := '[]'::jsonb; reg record; sub record; v_rows jsonb; v_row jsonb; v_subj jsonb; v_seq integer := 0; m public.exam_marks%rowtype; v_cols text[];
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  select * into e from public.exam_board_exports where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if e.exam_term_id <> p_term_id or e.profile_code <> p_profile_code then raise exception 'the idempotency key was used for a different export' using errcode = 'P0409'; end if;
    return jsonb_build_object('status', e.status, 'replayed', true, 'export_id', e.id, 'errors', e.errors, 'row_count', e.row_count);
  end if;
  select * into pr from public.exam_board_export_profiles where tenant_id = p_tenant_id and code = p_profile_code;
  if not found then raise exception 'export profile not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'examination term not found' using errcode = 'P0404'; end if;
  select array_agg(c) into v_cols from jsonb_array_elements_text(pr.columns) c;
  insert into public.exam_board_exports (tenant_id, exam_term_id, profile_code, idempotency_key, built_by) values (p_tenant_id, p_term_id, p_profile_code, p_idempotency_key, p_actor_user_id) returning * into e;
  for reg in select r.*, st.admission_no, st.full_name from public.exam_candidate_registrations r join public.students st on st.tenant_id = r.tenant_id and st.id = r.student_id
              where r.tenant_id = p_tenant_id and r.exam_term_id = p_term_id and r.status in ('registered','confirmed') order by r.roll_number loop
    if reg.eligibility_status not in ('eligible','excepted') then v_errors := v_errors || jsonb_build_object('roll_number', reg.roll_number, 'code', 'not_eligible', 'message', 'the candidate is not eligible'); continue; end if;
    for sub in select rs.exam_schedule_id, sj.code as subject_code, es.exam_term_id, es.id as sid from public.exam_registration_subjects rs join public.exam_schedules es on es.tenant_id = rs.tenant_id and es.id = rs.exam_schedule_id
                 join public.subjects sj on sj.tenant_id = es.tenant_id and sj.id = es.subject_id where rs.tenant_id = p_tenant_id and rs.registration_id = reg.id and rs.status = 'registered' order by sj.code loop
      if private.exam_lock_level(p_tenant_id, p_term_id, sub.sid) is distinct from 'final' then v_errors := v_errors || jsonb_build_object('roll_number', reg.roll_number, 'subject', sub.subject_code, 'code', 'marks_not_final', 'message', 'marks are not finally locked'); continue; end if;
      select * into m from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = sub.sid and student_id = reg.student_id;
      if not found then v_errors := v_errors || jsonb_build_object('roll_number', reg.roll_number, 'subject', sub.subject_code, 'code', 'missing_marks', 'message', 'no marks recorded'); continue; end if;
      if m.verification_status <> 'verified' then v_errors := v_errors || jsonb_build_object('roll_number', reg.roll_number, 'subject', sub.subject_code, 'code', 'unverified_marks', 'message', 'marks are not verified'); continue; end if;
      if exists (select 1 from public.exam_malpractice_cases c where c.tenant_id = p_tenant_id and c.exam_schedule_id = sub.sid and c.student_id = reg.student_id and c.status <> 'closed') then v_errors := v_errors || jsonb_build_object('roll_number', reg.roll_number, 'subject', sub.subject_code, 'code', 'malpractice_open', 'message', 'a malpractice case is open'); continue; end if;
      v_row := jsonb_build_object('roll_number', reg.roll_number, 'admission_no', reg.admission_no, 'full_name', reg.full_name, 'class_id', reg.class_id, 'subject_code', sub.subject_code,
        'theory_marks', m.theory_marks, 'internal_marks', m.internal_marks, 'total_marks', m.total_marks, 'attendance_flag', m.attendance_flag);
      select jsonb_object_agg(k, v_row->k) into v_row from unnest(v_cols) k;
      v_rows := coalesce(v_rows, '[]'::jsonb) || jsonb_build_array(v_row);
    end loop;
  end loop;
  if jsonb_array_length(v_errors) > 0 or v_rows is null then
    update public.exam_board_exports set errors = case when v_rows is null and jsonb_array_length(v_errors) = 0 then jsonb_build_array(jsonb_build_object('code', 'no_rows', 'message', 'there are no candidates to export')) else v_errors end where id = e.id;
    return jsonb_build_object('status', 'draft', 'replayed', false, 'export_id', e.id, 'errors', (select errors from public.exam_board_exports where id = e.id), 'row_count', 0);
  end if;
  for v_row in select * from jsonb_array_elements(v_rows) loop v_seq := v_seq + 1; insert into public.exam_board_export_rows (tenant_id, export_id, seq, row) values (p_tenant_id, e.id, v_seq, v_row); end loop;
  update public.exam_board_exports set row_count = v_seq where id = e.id;
  perform private.audit(p_tenant_id, 'exams.board_export.built', 'exam_board_export', e.id::text, jsonb_build_object('rows', v_seq), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'draft', 'replayed', false, 'export_id', e.id, 'errors', '[]'::jsonb, 'row_count', v_seq);
end $$;
revoke all on function public.build_exam_board_export(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.build_exam_board_export(uuid, uuid, uuid, text, text) to service_role;

create function public.freeze_exam_board_export(p_tenant_id uuid, p_actor_user_id uuid, p_export_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare e public.exam_board_exports%rowtype; v_sha text; v_n integer;
begin
  select * into e from public.exam_board_exports where tenant_id = p_tenant_id and id = p_export_id for update;
  if not found then raise exception 'export not found' using errcode = 'P0404'; end if;
  if e.status = 'frozen' and e.frozen_by = p_actor_user_id then return jsonb_build_object('status', 'frozen', 'replayed', true, 'payload_sha256', e.payload_sha256); end if;
  if e.status <> 'draft' then raise exception 'the export is %', e.status using errcode = 'P0409'; end if;
  if jsonb_array_length(e.errors) > 0 or e.row_count = 0 then raise exception 'an export with validation errors cannot be frozen' using errcode = 'P0422'; end if;
  if e.built_by = p_actor_user_id then raise exception 'the person who built the export cannot freeze it' using errcode = '42501'; end if;
  select count(*) into v_n from public.exam_board_export_rows where export_id = e.id;
  if v_n <> e.row_count then raise exception 'the export rows are incomplete' using errcode = 'P0422'; end if;
  select private.exam_sha_text(string_agg(row::text, '|' order by seq)) into v_sha from public.exam_board_export_rows where export_id = e.id;
  update public.exam_board_exports set status = 'superseded' where tenant_id = p_tenant_id and exam_term_id = e.exam_term_id and profile_code = e.profile_code and status = 'frozen';
  update public.exam_board_exports set status = 'frozen', frozen_by = p_actor_user_id, frozen_at = now(), payload_sha256 = v_sha, submission_status = 'adapter_unavailable' where id = e.id;
  perform private.audit(p_tenant_id, 'exams.board_export.frozen', 'exam_board_export', e.id::text, jsonb_build_object('rows', v_n), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.board_export.frozen', jsonb_build_object('schema_version', 1, 'export_id', e.id, 'exam_term_id', e.exam_term_id, 'rows', v_n, 'payload_sha256', v_sha), 'examination.board_export.frozen:' || e.id::text);
  return jsonb_build_object('status', 'frozen', 'replayed', false, 'payload_sha256', v_sha, 'rows', v_n);
end $$;
revoke all on function public.freeze_exam_board_export(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.freeze_exam_board_export(uuid, uuid, uuid) to service_role;

create function public.read_exam_board_export(p_tenant_id uuid, p_actor_user_id uuid, p_export_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare e public.exam_board_exports%rowtype; v_rows jsonb;
begin
  select * into e from public.exam_board_exports where tenant_id = p_tenant_id and id = p_export_id;
  if not found then raise exception 'export not found' using errcode = 'P0404'; end if;
  select coalesce(jsonb_agg(row order by seq), '[]'::jsonb) into v_rows from public.exam_board_export_rows where export_id = e.id;
  perform private.audit(p_tenant_id, 'exams.board_export.read', 'exam_board_export', e.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('export_id', e.id, 'status', e.status, 'profile_code', e.profile_code, 'row_count', e.row_count, 'payload_sha256', e.payload_sha256, 'submission_status', e.submission_status, 'rows', v_rows);
end $$;
revoke all on function public.read_exam_board_export(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.read_exam_board_export(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- D. Adapters (Modules 25, 28, 34) and the reliable request outbox
-- ===========================================================================
create table public.exam_external_adapters (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  adapter_code     text not null check (adapter_code in ('documents.m25','campus.m28','module.m34')),
  contract_version text,
  status           text not null default 'unavailable' check (status in ('unavailable','available')),
  updated_by       uuid not null,
  updated_at       timestamptz not null default now(),
  constraint exam_external_adapters_unique unique (tenant_id, adapter_code),
  constraint exam_external_adapters_contract check ((status = 'available') <= (contract_version is not null and length(btrim(contract_version)) > 0))
);
create table public.exam_adapter_requests (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  adapter_code    text not null check (adapter_code in ('documents.m25','campus.m28','module.m34')),
  operation       text not null check (operation ~ '^[a-z][a-z_]{2,40}$'),
  entity_type     text not null check (entity_type in ('admit_card_version','paper_revision','board_export','venue','notification_batch')),
  entity_id       uuid not null,
  payload         jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  status          text not null default 'pending' check (status in ('pending','unavailable','in_flight','succeeded','retry','dead')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_by       text,
  locked_until    timestamptz,
  response_ref    text,
  last_error      text,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  completed_at    timestamptz,
  constraint exam_adapter_requests_idem unique (tenant_id, idempotency_key),
  constraint exam_adapter_requests_tenant_id_id unique (tenant_id, id),
  constraint exam_adapter_requests_payload check (private.jt(payload) = 'object' and length(payload::text) <= 4000 and payload::text !~* '(answer|explanation|"keys"|"body"|"options"|model_answer)'),
  constraint exam_adapter_requests_response check (response_ref is null or (response_ref !~* '^https?://' and length(response_ref) <= 300))
);
create index exam_adapter_requests_claim on public.exam_adapter_requests (tenant_id, adapter_code, next_attempt_at) where status in ('pending','unavailable','retry','in_flight');

create function public.set_exam_adapter(p_tenant_id uuid, p_actor_user_id uuid, p_adapter_code text, p_status text, p_contract_version text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('available','unavailable') then raise exception 'status must be available or unavailable' using errcode = '22023'; end if;
  insert into public.exam_external_adapters (tenant_id, adapter_code, status, contract_version, updated_by) values (p_tenant_id, p_adapter_code, p_status, nullif(btrim(coalesce(p_contract_version, '')), ''), p_actor_user_id)
  on conflict (tenant_id, adapter_code) do update set status = excluded.status, contract_version = excluded.contract_version, updated_by = excluded.updated_by, updated_at = now();
  if p_status = 'available' then
    update public.exam_adapter_requests set status = 'pending', next_attempt_at = now() where tenant_id = p_tenant_id and adapter_code = p_adapter_code and status = 'unavailable';
  end if;
  perform private.audit(p_tenant_id, 'exams.adapter.set', 'exam_adapter', p_adapter_code, jsonb_build_object('status', p_status, 'contract', p_contract_version), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_status);
end $$;
revoke all on function public.set_exam_adapter(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.set_exam_adapter(uuid, uuid, text, text, text) to service_role;

-- Never fabricates: with no available adapter the request is stored as 'unavailable' and waits.
create function public.enqueue_exam_adapter_request(p_tenant_id uuid, p_actor_user_id uuid, p_adapter_code text, p_operation text, p_entity_type text, p_entity_id uuid, p_payload jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.exam_external_adapters%rowtype; r public.exam_adapter_requests%rowtype; v_status text;
begin
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  select * into r from public.exam_adapter_requests where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if r.adapter_code <> p_adapter_code or r.operation <> p_operation or r.entity_id <> p_entity_id then raise exception 'the idempotency key was used for a different request' using errcode = 'P0409'; end if;
    return jsonb_build_object('status', r.status, 'replayed', true, 'request_id', r.id);
  end if;
  select * into a from public.exam_external_adapters where tenant_id = p_tenant_id and adapter_code = p_adapter_code;
  v_status := case when found and a.status = 'available' then 'pending' else 'unavailable' end;
  insert into public.exam_adapter_requests (tenant_id, adapter_code, operation, entity_type, entity_id, payload, idempotency_key, status, created_by)
  values (p_tenant_id, p_adapter_code, p_operation, p_entity_type, p_entity_id, coalesce(p_payload, '{}'::jsonb), p_idempotency_key, v_status, p_actor_user_id) returning * into r;
  perform private.audit(p_tenant_id, 'exams.adapter.enqueued', 'exam_adapter_request', r.id::text, jsonb_build_object('adapter', p_adapter_code, 'status', v_status), p_actor_user_id, 'staff');
  return jsonb_build_object('status', v_status, 'replayed', false, 'request_id', r.id);
end $$;
revoke all on function public.enqueue_exam_adapter_request(uuid, uuid, text, text, text, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.enqueue_exam_adapter_request(uuid, uuid, text, text, text, uuid, jsonb, text) to service_role;

-- A worker claims due requests; FOR UPDATE SKIP LOCKED means parallel workers never take the same request. An abandoned claim expires.
create function public.claim_exam_adapter_requests(p_tenant_id uuid, p_adapter_code text, p_worker text, p_limit integer default 10) returns setof public.exam_adapter_requests
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.exam_external_adapters where tenant_id = p_tenant_id and adapter_code = p_adapter_code and status = 'available') then return; end if;
  return query
    with due as (select id from public.exam_adapter_requests where tenant_id = p_tenant_id and adapter_code = p_adapter_code
                   and ((status in ('pending','retry') and next_attempt_at <= now()) or (status = 'in_flight' and locked_until < now()))
                 order by next_attempt_at, created_at limit least(greatest(p_limit, 1), 100) for update skip locked)
    update public.exam_adapter_requests r set status = 'in_flight', attempts = r.attempts + 1, locked_by = p_worker, locked_until = now() + interval '5 minutes'
      from due where r.id = due.id returning r.*;
end $$;
revoke all on function public.claim_exam_adapter_requests(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_exam_adapter_requests(uuid, text, text, integer) to service_role;

create function public.ack_exam_adapter_request(p_tenant_id uuid, p_request_id uuid, p_worker text, p_outcome text, p_response_ref text, p_error text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_adapter_requests%rowtype; v_next text;
begin
  if p_outcome not in ('succeeded','failed') then raise exception 'outcome must be succeeded or failed' using errcode = '22023'; end if;
  select * into r from public.exam_adapter_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'succeeded' then return jsonb_build_object('status', 'succeeded', 'replayed', true); end if;
  if r.status <> 'in_flight' or r.locked_by is distinct from p_worker then raise exception 'the request is not claimed by this worker' using errcode = 'P0409'; end if;
  if p_outcome = 'succeeded' then
    update public.exam_adapter_requests set status = 'succeeded', response_ref = nullif(btrim(coalesce(p_response_ref, '')), ''), completed_at = now(), locked_by = null, locked_until = null, last_error = null where id = r.id;
    return jsonb_build_object('status', 'succeeded', 'replayed', false);
  end if;
  v_next := case when r.attempts >= 5 then 'dead' else 'retry' end;
  update public.exam_adapter_requests set status = v_next, last_error = left(coalesce(p_error, 'failed'), 500), next_attempt_at = now() + (power(2, r.attempts) * interval '1 minute'), locked_by = null, locked_until = null where id = r.id;
  return jsonb_build_object('status', v_next, 'replayed', false, 'attempts', r.attempts);
end $$;
revoke all on function public.ack_exam_adapter_request(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ack_exam_adapter_request(uuid, uuid, text, text, text, text) to service_role;

-- A successful documents.m25 'store_private_artifact' request attaches the returned private key to its entity, set once.
create function public.complete_exam_artifact_request(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_artifact_ref text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_adapter_requests%rowtype;
begin
  select * into r from public.exam_adapter_requests where tenant_id = p_tenant_id and id = p_request_id;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.adapter_code <> 'documents.m25' or r.operation <> 'store_private_artifact' then raise exception 'not an artifact request' using errcode = '22023'; end if;
  if r.status <> 'succeeded' then raise exception 'the adapter has not confirmed the artifact' using errcode = 'P0422'; end if;
  if r.entity_type = 'admit_card_version' then return public.attach_exam_admit_card_artifact(p_tenant_id, p_actor_user_id, r.entity_id, p_artifact_ref);
  elsif r.entity_type = 'paper_revision' then return public.attach_exam_paper_artifact(p_tenant_id, p_actor_user_id, r.entity_id, p_artifact_ref);
  elsif r.entity_type = 'board_export' then
    if btrim(p_artifact_ref) ~* '^https?://' then raise exception 'the artifact reference must be a private storage key' using errcode = '22023'; end if;
    update public.exam_board_exports set artifact_ref = btrim(p_artifact_ref) where tenant_id = p_tenant_id and id = r.entity_id and (artifact_ref is null or artifact_ref = btrim(p_artifact_ref));
    if not found then raise exception 'the export already has a different artifact' using errcode = 'P0414'; end if;
    return jsonb_build_object('status', 'applied');
  end if;
  raise exception 'this entity type has no artifact' using errcode = '22023';
end $$;
revoke all on function public.complete_exam_artifact_request(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_exam_artifact_request(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- E. Event consumers (inbox pattern over the shared domain_events outbox)
-- ===========================================================================
create table public.exam_event_inbox (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  handler     text not null check (handler ~ '^[a-z][a-z_.]{2,40}$'),
  event_id    uuid not null references public.domain_events(id) on delete cascade,
  event_type  text not null,
  status      text not null check (status in ('processed','failed','dead')),
  attempts    integer not null default 1,
  last_error  text,
  processed_at timestamptz not null default now(),
  constraint exam_event_inbox_unique unique (handler, event_id)
);
create index exam_event_inbox_tenant_idx on public.exam_event_inbox (tenant_id, handler, status);
create table public.exam_reeval_queue (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  registration_id uuid not null,
  source_event_id uuid,
  reason          text not null,
  status          text not null default 'pending' check (status in ('pending','done','skipped')),
  queued_at       timestamptz not null default now(),
  done_at         timestamptz,
  foreign key (tenant_id, registration_id) references public.exam_candidate_registrations (tenant_id, id) on delete cascade
);
create unique index exam_reeval_queue_pending on public.exam_reeval_queue (tenant_id, registration_id) where status = 'pending';

-- Handles one event. Returns void; raising marks the event failed for that handler only.
create function private.exam_handle_event(p_event public.domain_events) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_student uuid;
begin
  if p_event.event_type in ('attendance.absent_marked','fee.payment.received') then
    begin v_student := (p_event.payload->>'student_id')::uuid; exception when others then raise exception 'event has no valid student_id'; end;
    insert into public.exam_reeval_queue (tenant_id, registration_id, source_event_id, reason)
    select r.tenant_id, r.id, p_event.id, p_event.event_type from public.exam_candidate_registrations r join public.exam_terms t on t.tenant_id = r.tenant_id and t.id = r.exam_term_id
     where r.tenant_id = p_event.tenant_id and r.student_id = v_student and r.status in ('registered','confirmed') and t.status <> 'locked'
    on conflict do nothing;
  elsif p_event.event_type = 'dpdp.erasure.notice' then
    null;  -- examination evidence (marks, malpractice, papers) is retained under the school's statutory record-keeping; the notice is acknowledged, not acted on
  end if;
end $$;
revoke all on function private.exam_handle_event(public.domain_events) from public, anon, authenticated;

create function public.consume_exam_events(p_tenant_id uuid, p_handler text, p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ev public.domain_events%rowtype; v_ok integer := 0; v_fail integer := 0; v_dead integer := 0; v_err text; v_prev public.exam_event_inbox%rowtype;
begin
  for ev in select e.* from public.domain_events e
             where e.tenant_id = p_tenant_id and e.event_type in ('attendance.absent_marked','fee.payment.received','dpdp.erasure.notice')
               and not exists (select 1 from public.exam_event_inbox i where i.handler = p_handler and i.event_id = e.id and i.status in ('processed','dead'))
             order by e.created_at, e.id limit least(greatest(p_limit, 1), 500) for update of e skip locked loop
    select * into v_prev from public.exam_event_inbox where handler = p_handler and event_id = ev.id;
    begin
      perform private.exam_handle_event(ev);
      insert into public.exam_event_inbox (tenant_id, handler, event_id, event_type, status) values (p_tenant_id, p_handler, ev.id, ev.event_type, 'processed')
      on conflict (handler, event_id) do update set status = 'processed', attempts = public.exam_event_inbox.attempts + 1, last_error = null, processed_at = now();
      v_ok := v_ok + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      insert into public.exam_event_inbox (tenant_id, handler, event_id, event_type, status, last_error) values (p_tenant_id, p_handler, ev.id, ev.event_type, 'failed', left(v_err, 300))
      on conflict (handler, event_id) do update set attempts = public.exam_event_inbox.attempts + 1, last_error = left(v_err, 300),
        status = case when public.exam_event_inbox.attempts + 1 >= 5 then 'dead' else 'failed' end, processed_at = now();
      if (select status from public.exam_event_inbox where handler = p_handler and event_id = ev.id) = 'dead' then v_dead := v_dead + 1; else v_fail := v_fail + 1; end if;
    end;
  end loop;
  return jsonb_build_object('processed', v_ok, 'failed', v_fail, 'dead', v_dead);
end $$;
revoke all on function public.consume_exam_events(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.consume_exam_events(uuid, text, integer) to service_role;

-- Runs the queued re-evaluations as a named service actor. A candidate whose sittings were already cleaned will show up as skipped, never as an error.
create function public.run_exam_reeval_queue(p_tenant_id uuid, p_actor_user_id uuid, p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q record; v_done integer := 0; v_skip integer := 0;
begin
  for q in select * from public.exam_reeval_queue where tenant_id = p_tenant_id and status = 'pending' order by queued_at limit least(greatest(p_limit, 1), 200) for update skip locked loop
    begin
      perform public.evaluate_exam_registration(p_tenant_id, p_actor_user_id, q.registration_id);
      update public.exam_reeval_queue set status = 'done', done_at = now() where id = q.id; v_done := v_done + 1;
    exception when others then
      update public.exam_reeval_queue set status = 'skipped', done_at = now() where id = q.id; v_skip := v_skip + 1;
    end;
  end loop;
  return jsonb_build_object('evaluated', v_done, 'skipped', v_skip);
end $$;
revoke all on function public.run_exam_reeval_queue(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.run_exam_reeval_queue(uuid, uuid, integer) to service_role;

-- ===========================================================================
-- F. RLS
-- ===========================================================================
alter table public.exam_supplementary_policies enable row level security;   alter table public.exam_supplementary_policies force row level security;
alter table public.exam_supplementary_candidates enable row level security; alter table public.exam_supplementary_candidates force row level security;
alter table public.exam_omr_templates enable row level security;            alter table public.exam_omr_templates force row level security;
alter table public.exam_omr_batches enable row level security;              alter table public.exam_omr_batches force row level security;
alter table public.exam_omr_sheets enable row level security;               alter table public.exam_omr_sheets force row level security;
alter table public.exam_omr_scores enable row level security;               alter table public.exam_omr_scores force row level security;
alter table public.exam_board_export_profiles enable row level security;    alter table public.exam_board_export_profiles force row level security;
alter table public.exam_board_exports enable row level security;            alter table public.exam_board_exports force row level security;
alter table public.exam_board_export_rows enable row level security;        alter table public.exam_board_export_rows force row level security;
alter table public.exam_external_adapters enable row level security;        alter table public.exam_external_adapters force row level security;
alter table public.exam_adapter_requests enable row level security;         alter table public.exam_adapter_requests force row level security;
alter table public.exam_event_inbox enable row level security;              alter table public.exam_event_inbox force row level security;
alter table public.exam_reeval_queue enable row level security;             alter table public.exam_reeval_queue force row level security;

revoke all on public.exam_supplementary_policies, public.exam_supplementary_candidates, public.exam_omr_templates, public.exam_omr_batches, public.exam_omr_sheets, public.exam_omr_scores,
  public.exam_board_export_profiles, public.exam_board_exports, public.exam_board_export_rows, public.exam_external_adapters, public.exam_adapter_requests, public.exam_event_inbox, public.exam_reeval_queue
  from public, anon, authenticated, service_role;
grant select on public.exam_supplementary_policies, public.exam_supplementary_candidates, public.exam_omr_templates, public.exam_omr_batches, public.exam_omr_sheets, public.exam_omr_scores,
  public.exam_board_export_profiles, public.exam_board_exports, public.exam_board_export_rows, public.exam_external_adapters, public.exam_adapter_requests, public.exam_event_inbox, public.exam_reeval_queue to authenticated;
grant select, insert, update on public.exam_supplementary_policies, public.exam_supplementary_candidates, public.exam_omr_templates, public.exam_omr_batches, public.exam_omr_sheets,
  public.exam_board_export_profiles, public.exam_board_exports, public.exam_external_adapters, public.exam_adapter_requests, public.exam_event_inbox, public.exam_reeval_queue to service_role;
grant select, insert, delete on public.exam_omr_scores to service_role;
grant select, insert on public.exam_board_export_rows to service_role;

create policy exam_supplementary_policies_select on public.exam_supplementary_policies for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_supplementary_candidates_select_mgmt on public.exam_supplementary_candidates for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_supplementary_candidates_select_mine on public.exam_supplementary_candidates for select to authenticated using (private.exam_acts_for_student(tenant_id, student_id, (select auth.uid())));
create policy exam_omr_templates_select on public.exam_omr_templates for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_omr_batches_select on public.exam_omr_batches for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_omr_sheets_select on public.exam_omr_sheets for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_omr_scores_select on public.exam_omr_scores for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_board_export_profiles_select on public.exam_board_export_profiles for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_board_exports_select on public.exam_board_exports for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_board_export_rows_select on public.exam_board_export_rows for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy exam_external_adapters_select on public.exam_external_adapters for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy exam_adapter_requests_select on public.exam_adapter_requests for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy exam_event_inbox_select on public.exam_event_inbox for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy exam_reeval_queue_select on public.exam_reeval_queue for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
