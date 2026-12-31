-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000051
-- Slice 4: exam-specific candidate registration, subject registration, a configurable eligibility engine, a dual-control exception
-- workflow, and versioned admit cards. Registration is the authoritative candidate roster for Module 9; it does NOT duplicate SIS
-- students or enrolments (it references them) and it does not own attendance or fees.
--
-- Depends on 20261129000026 (exam_terms, exam_schedules), 20261219000049 (sessions, candidates) and 20261219000050 (seating). Additive only.
--
-- Cross-module contracts (read-only seams, flagged for the integration owner):
--   * Module 3 (SIS): students, student_enrollments are read; registration stores references plus a class/section snapshot.
--   * Module 5 (Academic structure): class_subjects (mandatory/elective per session and class) are read.
--   * Module 8 (Attendance): read only through private.exam_attendance_summary().
--   * Module 11 (Fees): read only through private.exam_fee_outstanding().
--   * Module 25 (Documents): admit_card_versions.artifact_ref is an opaque PRIVATE storage key set via attach_exam_admit_card_artifact().
--     http(s) URLs are refused; no permanent public link is ever stored. Rendering/storage by Module 25 is a pending contract.
--   * Module 34 (Special education) and Governance (approvals) are pending: needs arrive via exam_seating_needs; admin_approval and
--     special_permission rules are satisfied only by a recorded, dual-controlled exception.
-- There is NO universal attendance or fee rule: nothing is enforced until a rule exists, and a blocking rule must be verified by a
-- second person against a stated policy reference first.

-- ===========================================================================
-- A. Term-level configuration
-- ===========================================================================
alter table public.exam_terms
  add column registration_closes_at timestamptz,
  add column require_registration boolean not null default false,
  add column admit_card_instructions text;

-- ===========================================================================
-- B. Eligibility rules (configurable per examination)
-- ===========================================================================
create table public.exam_eligibility_rules (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_term_id     uuid not null,
  rule_code        text not null,
  rule_kind        text not null check (rule_kind in ('attendance','fee','prior_exam','admin_approval','special_permission')),
  enforcement      text not null default 'warn' check (enforcement in ('off','warn','block')),
  params           jsonb not null default '{}'::jsonb,
  description      text,
  policy_reference text,
  created_by       uuid not null,
  updated_by       uuid not null,
  verified_by      uuid,
  verified_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint exam_eligibility_rules_code check (rule_code ~ '^[A-Z][A-Z0-9_]{1,39}$' and rule_code not in ('ENROLMENT','SUBJECTS','LATE_REGISTRATION')),
  constraint exam_eligibility_rules_params_object check (jsonb_typeof(params) = 'object'),
  constraint exam_eligibility_rules_unique unique (tenant_id, exam_term_id, rule_code),
  constraint exam_eligibility_rules_tenant_id_id unique (tenant_id, id),
  -- enforcement needs a stated policy and a verifier who is not the last editor
  constraint exam_eligibility_rules_block_verified check (enforcement <> 'block' or (verified_by is not null and verified_at is not null and length(btrim(coalesce(policy_reference, ''))) >= 3)),
  constraint exam_eligibility_rules_verifier_differs check (verified_by is null or verified_by <> updated_by),
  foreign key (tenant_id, exam_term_id) references public.exam_terms (tenant_id, id) on delete cascade
);

-- ===========================================================================
-- C. Candidate registrations, subject registrations, change history
-- ===========================================================================
create table public.exam_candidate_registrations (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  exam_term_id        uuid not null,
  student_id          uuid not null,
  enrollment_id       uuid not null references public.student_enrollments(id),
  academic_session_id uuid not null,
  class_id            uuid not null,
  section_id          uuid not null,
  roll_number         text not null,
  status              text not null default 'registered' check (status in ('registered','confirmed','withdrawn','cancelled')),
  eligibility_status  text not null default 'unevaluated' check (eligibility_status in ('unevaluated','eligible','excepted','ineligible')),
  registration_source text not null default 'admin' check (registration_source in ('admin','bulk','import','request')),
  is_late             boolean not null default false,
  registered_by       uuid not null,
  registered_at       timestamptz not null default now(),
  confirmed_by        uuid,
  confirmed_at        timestamptz,
  status_reason       text,
  last_run_id         uuid,
  evaluated_at        timestamptz,
  updated_by          uuid not null,
  updated_at          timestamptz not null default now(),
  constraint exam_candidate_registrations_tenant_id_id unique (tenant_id, id),
  constraint exam_candidate_registrations_terminal_reason check (status in ('registered','confirmed') or length(btrim(coalesce(status_reason, ''))) >= 5),
  constraint exam_candidate_registrations_confirmed_eligible check (status <> 'confirmed' or (eligibility_status in ('eligible','excepted') and confirmed_by is not null)),
  foreign key (tenant_id, exam_term_id)        references public.exam_terms (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id),
  foreign key (tenant_id, class_id)            references public.classes (tenant_id, id),
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id)
);
-- one live registration per student per examination; rolls are unique among live registrations
create unique index exam_registrations_one_live on public.exam_candidate_registrations (tenant_id, exam_term_id, student_id) where status in ('registered','confirmed');
create unique index exam_registrations_roll_live on public.exam_candidate_registrations (tenant_id, exam_term_id, roll_number) where status in ('registered','confirmed');
create index exam_registrations_term_idx on public.exam_candidate_registrations (tenant_id, exam_term_id, status, eligibility_status);
create index exam_registrations_student_idx on public.exam_candidate_registrations (tenant_id, student_id);

create table public.exam_registration_subjects (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  registration_id  uuid not null,
  exam_schedule_id uuid not null,
  component_ids    uuid[],
  is_mandatory     boolean not null default false,
  status           text not null default 'registered' check (status in ('registered','withdrawn')),
  withdrawn_reason text,
  withdrawn_at     timestamptz,
  created_at       timestamptz not null default now(),
  constraint exam_registration_subjects_unique unique (tenant_id, registration_id, exam_schedule_id),
  constraint exam_registration_subjects_withdrawn check ((status = 'withdrawn') = (length(btrim(coalesce(withdrawn_reason, ''))) >= 5)),
  foreign key (tenant_id, registration_id)  references public.exam_candidate_registrations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict
);
create index exam_registration_subjects_schedule_idx on public.exam_registration_subjects (tenant_id, exam_schedule_id) where status = 'registered';

create table public.exam_registration_events (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  registration_id  uuid not null,
  seq              bigint generated always as identity,
  event_kind       text not null,
  from_status      text,
  to_status        text,
  from_eligibility text,
  to_eligibility   text,
  details          jsonb not null default '{}'::jsonb,
  actor_user_id    uuid,
  at               timestamptz not null default now(),
  foreign key (tenant_id, registration_id) references public.exam_candidate_registrations (tenant_id, id) on delete cascade
);
create index exam_registration_events_reg_idx on public.exam_registration_events (tenant_id, registration_id, seq);

-- ===========================================================================
-- D. Eligibility evaluations (append-only trace) and exceptions (dual control)
-- ===========================================================================
create table public.exam_eligibility_evaluations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  registration_id uuid not null,
  run_id          uuid not null,
  rule_code       text not null,
  rule_kind       text not null,
  result          text not null check (result in ('pass','fail','warn')),
  blocking        boolean not null,
  reason          text not null,
  source_module   text not null,
  source_ref      text,
  details         jsonb not null default '{}'::jsonb,
  excepted_by_exception_id uuid,
  evaluated_by    uuid,
  evaluated_at    timestamptz not null default now(),
  constraint exam_eligibility_evaluations_blocking check (blocking = (result = 'fail')),
  constraint exam_eligibility_evaluations_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, registration_id) references public.exam_candidate_registrations (tenant_id, id) on delete cascade
);
create index exam_eligibility_evaluations_run_idx on public.exam_eligibility_evaluations (tenant_id, registration_id, run_id);

create table public.exam_eligibility_exceptions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  registration_id  uuid not null,
  rule_code        text not null,
  exception_type   text not null check (exception_type in ('principal_override','medical','attendance','subject_registration','late_registration','other')),
  status           text not null default 'requested' check (status in ('requested','approved','rejected','revoked')),
  evaluation_id    uuid not null,
  original_result  jsonb not null,
  reason           text not null,
  supporting_ref   text not null,
  previous_status  text not null,
  new_status       text,
  requested_by     uuid not null,
  requested_at     timestamptz not null default now(),
  decided_by       uuid,
  decided_at       timestamptz,
  decision_reason  text,
  expires_at       timestamptz,
  revoked_by       uuid,
  revoked_at       timestamptz,
  revocation_reason text,
  constraint exam_eligibility_exceptions_tenant_id_id unique (tenant_id, id),
  constraint exam_eligibility_exceptions_reason check (length(btrim(reason)) >= 10 and length(btrim(supporting_ref)) >= 3),
  -- separation of duties: the requester can never decide their own exception
  constraint exam_eligibility_exceptions_separation check (decided_by is null or decided_by <> requested_by),
  constraint exam_eligibility_exceptions_decided check (status = 'requested' or decided_by is not null),
  constraint exam_eligibility_exceptions_revoked check ((status = 'revoked') = (revoked_by is not null and length(btrim(coalesce(revocation_reason, ''))) >= 5)),
  foreign key (tenant_id, registration_id) references public.exam_candidate_registrations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, evaluation_id)   references public.exam_eligibility_evaluations (tenant_id, id)
);
create unique index exam_eligibility_exceptions_one_open on public.exam_eligibility_exceptions (tenant_id, registration_id, rule_code) where status in ('requested','approved');
alter table public.exam_eligibility_evaluations
  add foreign key (tenant_id, excepted_by_exception_id) references public.exam_eligibility_exceptions (tenant_id, id);

-- ===========================================================================
-- E. Admit cards and their version history
-- ===========================================================================
create table public.exam_admit_cards (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  registration_id    uuid not null,
  status             text not null default 'draft' check (status in ('draft','released','suspended','withdrawn')),
  current_version_id uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint exam_admit_cards_one_per_registration unique (tenant_id, registration_id),
  constraint exam_admit_cards_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, registration_id) references public.exam_candidate_registrations (tenant_id, id) on delete cascade
);

create table public.exam_admit_card_versions (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  admit_card_id        uuid not null,
  version              integer not null check (version >= 1),
  snapshot_json        jsonb not null,
  snapshot_sha256      text not null,
  readiness_json       jsonb not null,
  status               text not null default 'generated' check (status in ('generated','released','superseded','revoked')),
  reissue_reason       text,
  supersedes_version_id uuid,
  artifact_ref         text,
  status_reason        text,
  generated_by         uuid not null,
  generated_at         timestamptz not null default now(),
  released_by          uuid,
  released_at          timestamptz,
  constraint exam_admit_card_versions_unique unique (tenant_id, admit_card_id, version),
  constraint exam_admit_card_versions_tenant_id_id unique (tenant_id, id),
  constraint exam_admit_card_versions_snapshot check (jsonb_typeof(snapshot_json) = 'object'),
  constraint exam_admit_card_versions_released check ((status = 'released') <= (released_by is not null and released_at is not null)),
  constraint exam_admit_card_versions_reissue check (reissue_reason is null or length(btrim(reissue_reason)) >= 5),
  -- Module 25 contract: an opaque private storage key, never a public URL
  constraint exam_admit_card_versions_private_ref check (artifact_ref is null or (artifact_ref !~* '^https?://' and length(artifact_ref) <= 300)),
  foreign key (tenant_id, admit_card_id) references public.exam_admit_cards (tenant_id, id) on delete cascade
);
create unique index exam_admit_card_one_released on public.exam_admit_card_versions (tenant_id, admit_card_id) where status = 'released';
alter table public.exam_admit_cards add foreign key (tenant_id, current_version_id) references public.exam_admit_card_versions (tenant_id, id);

-- ===========================================================================
-- F. Integrity triggers: immutability, append-only history, change log
-- ===========================================================================
create function private.exam_append_only() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception '% is append-only', tg_table_name using errcode = 'P0414';
end $$;
revoke all on function private.exam_append_only() from public, anon, authenticated;
create trigger exam_eligibility_evaluations_no_change before update or delete on public.exam_eligibility_evaluations for each row execute function private.exam_append_only();
create trigger exam_registration_events_no_change before update or delete on public.exam_registration_events for each row execute function private.exam_append_only();

create function private.exam_registration_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare e public.student_enrollments%rowtype;
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'registrations are never deleted; withdraw or cancel them' using errcode = 'P0414';
  end if;
  if tg_op = 'INSERT' then
    select * into e from public.student_enrollments where id = new.enrollment_id;
    if not found or e.tenant_id <> new.tenant_id or e.student_id <> new.student_id or e.academic_session_id <> new.academic_session_id
       or e.class_id <> new.class_id or e.section_id <> new.section_id then
      raise exception 'the registration does not match the student''s enrolment' using errcode = '22023';
    end if;
    return new;
  end if;
  if old.status in ('withdrawn','cancelled') then raise exception 'a % registration cannot change', old.status using errcode = 'P0414'; end if;
  if new.tenant_id <> old.tenant_id or new.exam_term_id <> old.exam_term_id or new.student_id <> old.student_id or new.enrollment_id <> old.enrollment_id
     or new.class_id <> old.class_id or new.section_id <> old.section_id or new.roll_number <> old.roll_number
     or new.registered_at <> old.registered_at or new.registered_by <> old.registered_by then
    raise exception 'registration identity fields are immutable' using errcode = 'P0414';
  end if;
  return new;
end $$;
revoke all on function private.exam_registration_guard() from public, anon, authenticated;
create trigger exam_registrations_guard before insert or update or delete on public.exam_candidate_registrations
  for each row execute function private.exam_registration_guard();

-- Every status or eligibility change is written to the history by the database itself, so it cannot be skipped.
create function private.exam_registration_log() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.exam_registration_events (tenant_id, registration_id, event_kind, to_status, to_eligibility, details, actor_user_id)
    values (new.tenant_id, new.id, 'registered', new.status, new.eligibility_status, jsonb_build_object('roll_number', new.roll_number, 'late', new.is_late, 'source', new.registration_source), new.registered_by);
  elsif new.status is distinct from old.status or new.eligibility_status is distinct from old.eligibility_status then
    insert into public.exam_registration_events (tenant_id, registration_id, event_kind, from_status, to_status, from_eligibility, to_eligibility, details, actor_user_id)
    values (new.tenant_id, new.id, case when new.status is distinct from old.status then 'status_' || new.status else 'eligibility_changed' end,
            old.status, new.status, old.eligibility_status, new.eligibility_status, jsonb_build_object('reason', new.status_reason), new.updated_by);
  end if;
  return null;
end $$;
revoke all on function private.exam_registration_log() from public, anon, authenticated;
create trigger exam_registrations_log after insert or update on public.exam_candidate_registrations
  for each row execute function private.exam_registration_log();

create function private.exam_exception_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'eligibility exceptions are never deleted' using errcode = 'P0414';
  end if;
  if new.tenant_id <> old.tenant_id or new.registration_id <> old.registration_id or new.rule_code <> old.rule_code or new.exception_type <> old.exception_type
     or new.evaluation_id <> old.evaluation_id or new.original_result <> old.original_result or new.reason <> old.reason or new.supporting_ref <> old.supporting_ref
     or new.previous_status <> old.previous_status or new.requested_by <> old.requested_by or new.requested_at <> old.requested_at then
    raise exception 'the original exception record is immutable' using errcode = 'P0414';
  end if;
  if not ((old.status = 'requested' and new.status in ('requested','approved','rejected'))
       or (old.status = 'approved' and new.status in ('approved','revoked'))
       or (old.status = new.status and old.status in ('rejected','revoked'))) then
    raise exception 'invalid exception transition % to %', old.status, new.status using errcode = 'P0414';
  end if;
  return new;
end $$;
revoke all on function private.exam_exception_guard() from public, anon, authenticated;
create trigger exam_eligibility_exceptions_guard before update or delete on public.exam_eligibility_exceptions
  for each row execute function private.exam_exception_guard();

create function private.exam_admit_card_version_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'admit card versions are never deleted' using errcode = 'P0414';
  end if;
  if new.snapshot_json <> old.snapshot_json or new.snapshot_sha256 <> old.snapshot_sha256 or new.version <> old.version or new.admit_card_id <> old.admit_card_id
     or new.generated_at <> old.generated_at or new.generated_by <> old.generated_by or new.readiness_json <> old.readiness_json then
    raise exception 'an admit card version is immutable once generated' using errcode = 'P0414';
  end if;
  if old.artifact_ref is not null and new.artifact_ref is distinct from old.artifact_ref then raise exception 'the artifact reference is set once' using errcode = 'P0414'; end if;
  if old.status in ('superseded','revoked') and new.status <> old.status then raise exception 'a % version cannot change', old.status using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_admit_card_version_guard() from public, anon, authenticated;
create trigger exam_admit_card_versions_guard before update or delete on public.exam_admit_card_versions
  for each row execute function private.exam_admit_card_version_guard();

-- Seating guard: on an examination that requires registration, only confirmed and eligible candidates registered for the subject can be a candidate.
create function private.exam_candidate_registration_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare t public.exam_terms%rowtype; s public.exam_schedules%rowtype;
begin
  select es.* into s from public.exam_sessions x join public.exam_schedules es on es.tenant_id = x.tenant_id and es.id = x.exam_schedule_id where x.tenant_id = new.tenant_id and x.id = new.session_id;
  select * into t from public.exam_terms where tenant_id = new.tenant_id and id = s.exam_term_id;
  if t.require_registration and not exists (
      select 1 from public.exam_candidate_registrations r
        join public.exam_registration_subjects rs on rs.tenant_id = r.tenant_id and rs.registration_id = r.id and rs.status = 'registered' and rs.exam_schedule_id = s.id
       where r.tenant_id = new.tenant_id and r.exam_term_id = t.id and r.student_id = new.student_id and r.status = 'confirmed' and r.eligibility_status in ('eligible','excepted')) then
    raise exception 'only confirmed, eligible candidates registered for this subject can sit this examination' using errcode = 'P0422';
  end if;
  return new;
end $$;
revoke all on function private.exam_candidate_registration_guard() from public, anon, authenticated;
create trigger exam_session_candidates_registration before insert on public.exam_session_candidates
  for each row execute function private.exam_candidate_registration_guard();

-- ===========================================================================
-- G. RLS: private by default. Staff read through administrative roles; a student or guardian sees only their own registration and
-- their own RELEASED admit card. Eligibility evidence (fees, attendance, exceptions) is never visible to students or guardians.
-- ===========================================================================
create function private.exam_registration_is_mine(p_tenant_id uuid, p_registration_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.exam_candidate_registrations r where r.tenant_id = p_tenant_id and r.id = p_registration_id
                   and (private.is_guardian_of(p_tenant_id, r.student_id)
                        or exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = r.student_id and s.user_id = (select auth.uid()))))
$$;
revoke all on function private.exam_registration_is_mine(uuid, uuid) from public, anon;
grant execute on function private.exam_registration_is_mine(uuid, uuid) to authenticated, service_role;

alter table public.exam_eligibility_rules enable row level security;           alter table public.exam_eligibility_rules force row level security;
alter table public.exam_candidate_registrations enable row level security;     alter table public.exam_candidate_registrations force row level security;
alter table public.exam_registration_subjects enable row level security;       alter table public.exam_registration_subjects force row level security;
alter table public.exam_registration_events enable row level security;         alter table public.exam_registration_events force row level security;
alter table public.exam_eligibility_evaluations enable row level security;     alter table public.exam_eligibility_evaluations force row level security;
alter table public.exam_eligibility_exceptions enable row level security;      alter table public.exam_eligibility_exceptions force row level security;
alter table public.exam_admit_cards enable row level security;                 alter table public.exam_admit_cards force row level security;
alter table public.exam_admit_card_versions enable row level security;         alter table public.exam_admit_card_versions force row level security;
revoke all on public.exam_eligibility_rules, public.exam_candidate_registrations, public.exam_registration_subjects, public.exam_registration_events,
  public.exam_eligibility_evaluations, public.exam_eligibility_exceptions, public.exam_admit_cards, public.exam_admit_card_versions
  from public, anon, authenticated, service_role;
grant select on public.exam_eligibility_rules, public.exam_candidate_registrations, public.exam_registration_subjects, public.exam_registration_events,
  public.exam_eligibility_evaluations, public.exam_eligibility_exceptions, public.exam_admit_cards, public.exam_admit_card_versions to authenticated;
grant select, insert, update, delete on public.exam_eligibility_rules, public.exam_candidate_registrations, public.exam_registration_subjects,
  public.exam_eligibility_exceptions, public.exam_admit_cards, public.exam_admit_card_versions to service_role;
grant select, insert on public.exam_registration_events, public.exam_eligibility_evaluations to service_role;   -- append-only

create policy exam_eligibility_rules_select_admin on public.exam_eligibility_rules for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_registrations_select_admin on public.exam_candidate_registrations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_registrations_select_own on public.exam_candidate_registrations for select to authenticated
  using (private.exam_registration_is_mine(tenant_id, id));
create policy exam_registration_subjects_select_admin on public.exam_registration_subjects for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_registration_subjects_select_own on public.exam_registration_subjects for select to authenticated
  using (private.exam_registration_is_mine(tenant_id, registration_id));
create policy exam_registration_events_select_admin on public.exam_registration_events for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_eligibility_evaluations_select_admin on public.exam_eligibility_evaluations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_eligibility_exceptions_select_admin on public.exam_eligibility_exceptions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_admit_cards_select_admin on public.exam_admit_cards for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_admit_cards_select_own on public.exam_admit_cards for select to authenticated
  using (status = 'released' and private.exam_registration_is_mine(tenant_id, registration_id));
create policy exam_admit_card_versions_select_admin on public.exam_admit_card_versions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_admit_card_versions_select_own on public.exam_admit_card_versions for select to authenticated
  using (status = 'released' and exists (select 1 from public.exam_admit_cards c where c.tenant_id = exam_admit_card_versions.tenant_id and c.id = exam_admit_card_versions.admit_card_id
                                           and c.status = 'released' and private.exam_registration_is_mine(c.tenant_id, c.registration_id)));

-- ===========================================================================
-- H. Read seams (Module 8 attendance, Module 11 fees) and helpers
-- ===========================================================================
create function private.exam_attendance_summary(p_tenant_id uuid, p_student_id uuid, p_session_id uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('days', count(*), 'attended', coalesce(sum(case r.status when 'present' then 1 when 'late' then 1 when 'excused' then 1 when 'half_day' then 0.5 else 0 end), 0))
    from public.student_attendance_records r
    join public.attendance_sessions s on s.tenant_id = r.tenant_id and s.id = r.attendance_session_id
   where r.tenant_id = p_tenant_id and r.student_id = p_student_id and s.academic_session_id = p_session_id and s.mode = 'daily'
     and (p_from is null or s.attendance_date >= p_from) and (p_to is null or s.attendance_date <= p_to)
$$;
revoke all on function private.exam_attendance_summary(uuid, uuid, uuid, date, date) from public, anon, authenticated;

create function private.exam_fee_outstanding(p_tenant_id uuid, p_student_id uuid, p_as_of date) returns bigint
language sql stable security definer set search_path = ''
as $$ select coalesce(sum(i.balance_paise), 0)::bigint from public.student_invoices i
        where i.tenant_id = p_tenant_id and i.student_id = p_student_id and i.status in ('open','partial') and i.due_date <= p_as_of $$;
revoke all on function private.exam_fee_outstanding(uuid, uuid, date) from public, anon, authenticated;

create function private.exam_sha(p_doc jsonb) returns text language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p_doc::text, 'utf8')), 'hex') $$;
revoke all on function private.exam_sha(jsonb) from public, anon, authenticated;

-- Normalises and validates a requested subject set against the examination and the candidate's class.
create function private.exam_validate_subjects(p_tenant_id uuid, p_term_id uuid, p_session_id uuid, p_class_id uuid, p_subjects jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare el jsonb; s public.exam_schedules%rowtype; v_out jsonb := '[]'::jsonb; v_seen uuid[] := '{}'; v_comp uuid[]; v_sid uuid; v_cid text; v_mand boolean;
begin
  if p_subjects is null or jsonb_typeof(p_subjects) <> 'array' or jsonb_array_length(p_subjects) = 0 then
    raise exception 'at least one subject is required' using errcode = '22023';
  end if;
  for el in select * from jsonb_array_elements(p_subjects) loop
    begin v_sid := (el->>'exam_schedule_id')::uuid; exception when others then raise exception 'invalid exam_schedule_id' using errcode = '22023'; end;
    if v_sid = any(v_seen) then raise exception 'subject listed twice' using errcode = '22023'; end if;
    v_seen := v_seen || v_sid;
    select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = v_sid and exam_term_id = p_term_id and class_id = p_class_id;
    if not found then raise exception 'a subject is not part of this examination for the candidate''s class' using errcode = '22023'; end if;
    v_comp := null;
    if el->'component_ids' is not null and jsonb_typeof(el->'component_ids') = 'array' then
      v_comp := '{}';
      for v_cid in select jsonb_array_elements_text(el->'component_ids') loop v_comp := v_comp || v_cid::uuid; end loop;
      if exists (select 1 from unnest(v_comp) c where not exists (select 1 from public.exam_components x where x.tenant_id = p_tenant_id and x.id = c and x.exam_schedule_id = s.id)) then
        raise exception 'a component does not belong to the subject' using errcode = '22023';
      end if;
      if exists (select 1 from public.exam_components x where x.tenant_id = p_tenant_id and x.exam_schedule_id = s.id and x.is_mandatory and not (x.id = any(v_comp))) then
        raise exception 'every mandatory component of a subject must be registered' using errcode = '22023';
      end if;
    end if;
    select coalesce(bool_or(cs.is_mandatory), false) into v_mand from public.class_subjects cs
      where cs.tenant_id = p_tenant_id and cs.academic_session_id = p_session_id and cs.class_id = p_class_id and cs.subject_id = s.subject_id;
    v_out := v_out || jsonb_build_object('exam_schedule_id', s.id, 'component_ids', to_jsonb(v_comp), 'is_mandatory', v_mand);
  end loop;
  return v_out;
end $$;
revoke all on function private.exam_validate_subjects(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- Default subject set: the class's mandatory subjects that are examined in this examination. Electives are never assumed.
create function private.exam_default_subjects(p_tenant_id uuid, p_term_id uuid, p_session_id uuid, p_class_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('exam_schedule_id', es.id) order by es.id), '[]'::jsonb)
    from public.class_subjects cs
    join public.exam_schedules es on es.tenant_id = cs.tenant_id and es.exam_term_id = p_term_id and es.class_id = cs.class_id and es.subject_id = cs.subject_id
   where cs.tenant_id = p_tenant_id and cs.academic_session_id = p_session_id and cs.class_id = p_class_id and cs.is_mandatory
$$;
revoke all on function private.exam_default_subjects(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ===========================================================================
-- I. Configuration RPCs
-- ===========================================================================
create function public.set_exam_registration_policy(
  p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_registration_closes_at timestamptz, p_require_registration boolean, p_admit_card_instructions text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.exam_terms%rowtype;
begin
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id for update;
  if not found then raise exception 'examination not found' using errcode = 'P0404'; end if;
  if t.status = 'locked' then raise exception 'the examination is locked' using errcode = 'P0414'; end if;
  if t.require_registration and not p_require_registration and exists (select 1 from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id) then
    raise exception 'registration cannot be switched off once candidates are registered' using errcode = 'P0409';
  end if;
  update public.exam_terms set registration_closes_at = p_registration_closes_at, require_registration = p_require_registration,
         admit_card_instructions = nullif(btrim(coalesce(p_admit_card_instructions, '')), '') where id = t.id;
  perform private.audit(p_tenant_id, 'exams.registration.policy_set', 'exam_term', t.id::text,
    jsonb_build_object('closes_at', p_registration_closes_at, 'require_registration', p_require_registration), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_exam_registration_policy(uuid, uuid, uuid, timestamptz, boolean, text) from public, anon, authenticated;
grant execute on function public.set_exam_registration_policy(uuid, uuid, uuid, timestamptz, boolean, text) to service_role;

-- Authoring a rule never enforces it: it can be off or warn-only. Blocking enforcement needs enforce_exam_eligibility_rule (a second person).
create function public.upsert_exam_eligibility_rule(
  p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_rule_code text, p_rule_kind text, p_params jsonb, p_enforcement text, p_description text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.exam_terms%rowtype; v_id uuid; v_pct numeric; v_prior uuid;
begin
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id;
  if not found then raise exception 'examination not found' using errcode = 'P0404'; end if;
  if t.status = 'locked' then raise exception 'the examination is locked' using errcode = 'P0414'; end if;
  if p_enforcement not in ('off','warn') then raise exception 'a rule is authored as off or warn; blocking enforcement needs verification' using errcode = '22023'; end if;
  p_params := coalesce(p_params, '{}'::jsonb);
  if p_rule_kind = 'attendance' then
    begin v_pct := (p_params->>'min_pct')::numeric; exception when others then v_pct := null; end;
    if v_pct is null or v_pct < 0 or v_pct > 100 then raise exception 'an attendance rule needs min_pct between 0 and 100' using errcode = '22023'; end if;
  elsif p_rule_kind = 'fee' then
    if p_params ? 'max_outstanding_paise' and ((p_params->>'max_outstanding_paise') !~ '^[0-9]+$') then raise exception 'max_outstanding_paise must be a non-negative integer' using errcode = '22023'; end if;
  elsif p_rule_kind = 'prior_exam' then
    begin v_prior := (p_params->>'required_term_id')::uuid; exception when others then v_prior := null; end;
    if v_prior is null or not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = v_prior and id <> p_term_id) then
      raise exception 'a prior-examination rule needs a valid required_term_id' using errcode = '22023';
    end if;
  end if;
  -- an edit always clears verification and downgrades blocking back to warn: changed policy must be verified again
  insert into public.exam_eligibility_rules (tenant_id, exam_term_id, rule_code, rule_kind, enforcement, params, description, created_by, updated_by)
  values (p_tenant_id, p_term_id, p_rule_code, p_rule_kind, p_enforcement, p_params, p_description, p_actor_user_id, p_actor_user_id)
  on conflict (tenant_id, exam_term_id, rule_code) do update
    set rule_kind = excluded.rule_kind, params = excluded.params, enforcement = excluded.enforcement, description = excluded.description,
        updated_by = p_actor_user_id, updated_at = now(), verified_by = null, verified_at = null, policy_reference = null
  returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.eligibility.rule_saved', 'exam_eligibility_rule', v_id::text, jsonb_build_object('rule_code', p_rule_code, 'kind', p_rule_kind, 'enforcement', p_enforcement), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'rule_id', v_id);
end $$;
revoke all on function public.upsert_exam_eligibility_rule(uuid, uuid, uuid, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.upsert_exam_eligibility_rule(uuid, uuid, uuid, text, text, jsonb, text, text) to service_role;

create function public.enforce_exam_eligibility_rule(p_tenant_id uuid, p_actor_user_id uuid, p_rule_id uuid, p_policy_reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_eligibility_rules%rowtype;
begin
  select * into r from public.exam_eligibility_rules where tenant_id = p_tenant_id and id = p_rule_id for update;
  if not found then raise exception 'rule not found' using errcode = 'P0404'; end if;
  if length(btrim(coalesce(p_policy_reference, ''))) < 3 then raise exception 'enforcement needs the board or institution policy reference' using errcode = '22023'; end if;
  if r.updated_by = p_actor_user_id then raise exception 'the person who last edited a rule cannot verify it for enforcement' using errcode = '42501'; end if;
  if r.enforcement = 'block' and r.verified_by is not null then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  update public.exam_eligibility_rules set enforcement = 'block', verified_by = p_actor_user_id, verified_at = now(), policy_reference = btrim(p_policy_reference), updated_at = now() where id = r.id;
  perform private.audit(p_tenant_id, 'exams.eligibility.rule_enforced', 'exam_eligibility_rule', r.id::text, jsonb_build_object('rule_code', r.rule_code, 'policy_reference', btrim(p_policy_reference)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false);
end $$;
revoke all on function public.enforce_exam_eligibility_rule(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.enforce_exam_eligibility_rule(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- J. Evaluation engine
-- ===========================================================================
create function private.exam_eval_add(p_tenant_id uuid, p_actor uuid, p_reg_id uuid, p_run uuid, p_code text, p_kind text, p_result text, p_reason text, p_module text, p_ref text, p_details jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_exc uuid;
begin
  if p_result = 'fail' then
    select id into v_exc from public.exam_eligibility_exceptions
     where tenant_id = p_tenant_id and registration_id = p_reg_id and rule_code = p_code and status = 'approved' and (expires_at is null or expires_at > now()) limit 1;
  end if;
  insert into public.exam_eligibility_evaluations (tenant_id, registration_id, run_id, rule_code, rule_kind, result, blocking, reason, source_module, source_ref, details, excepted_by_exception_id, evaluated_by)
  values (p_tenant_id, p_reg_id, p_run, p_code, p_kind, p_result, p_result = 'fail', p_reason, p_module, p_ref, coalesce(p_details, '{}'::jsonb), v_exc, p_actor);
end $$;
revoke all on function private.exam_eval_add(uuid, uuid, uuid, uuid, text, text, text, text, text, text, jsonb) from public, anon, authenticated;

create function private.exam_admit_card_close(p_tenant_id uuid, p_reg_id uuid, p_card_status text, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_admit_cards%rowtype;
begin
  select * into c from public.exam_admit_cards where tenant_id = p_tenant_id and registration_id = p_reg_id for update;
  if not found then return; end if;
  update public.exam_admit_card_versions set status = 'revoked', status_reason = p_reason where tenant_id = p_tenant_id and admit_card_id = c.id and status in ('generated','released');
  update public.exam_admit_cards set status = p_card_status, updated_at = now() where id = c.id;
end $$;
revoke all on function private.exam_admit_card_close(uuid, uuid, text, text) from public, anon, authenticated;

create function private.exam_evaluate_core(p_tenant_id uuid, p_actor uuid, p_reg_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.exam_candidate_registrations%rowtype; t public.exam_terms%rowtype; e public.student_enrollments%rowtype; st public.students%rowtype; rule record;
  v_run uuid := gen_random_uuid(); v_bad text; v_missing text; v_sum jsonb; v_days numeric; v_pct numeric; v_min numeric; v_out bigint; v_max bigint; v_as_of date;
  v_violation text; v_unexc integer; v_exc integer; v_new text; v_fails jsonb; v_prior uuid; v_ok boolean;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_reg_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status in ('withdrawn','cancelled') then raise exception 'the registration is %', r.status using errcode = 'P0409'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = r.exam_term_id;
  select * into e from public.student_enrollments where tenant_id = p_tenant_id and student_id = r.student_id and academic_session_id = t.academic_session_id;
  select * into st from public.students where tenant_id = p_tenant_id and id = r.student_id;

  -- built-in structural checks (not policy): valid enrolment, a coherent subject set, and the registration window
  if e.id is null or e.enrollment_status in ('transferred','withdrawn') or e.class_id <> r.class_id or st.status <> 'active' then
    perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, 'ENROLMENT', 'enrolment', 'fail', 'the student does not hold a valid enrolment in this academic session and class', 'sis',
      'student_enrollments:' || coalesce(e.id::text, 'none'), jsonb_build_object('enrollment_status', e.enrollment_status, 'student_status', st.status));
  else
    perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, 'ENROLMENT', 'enrolment', 'pass', 'valid enrolment', 'sis', 'student_enrollments:' || e.id::text, '{}'::jsonb);
  end if;

  select string_agg(sub.code, ',' order by sub.code) into v_missing
    from public.class_subjects cs
    join public.exam_schedules es on es.tenant_id = cs.tenant_id and es.exam_term_id = r.exam_term_id and es.class_id = cs.class_id and es.subject_id = cs.subject_id
    join public.subjects sub on sub.tenant_id = es.tenant_id and sub.id = es.subject_id
   where cs.tenant_id = p_tenant_id and cs.academic_session_id = t.academic_session_id and cs.class_id = r.class_id and cs.is_mandatory
     and not exists (select 1 from public.exam_registration_subjects rs where rs.tenant_id = p_tenant_id and rs.registration_id = r.id and rs.exam_schedule_id = es.id and rs.status = 'registered');
  if not exists (select 1 from public.exam_registration_subjects where tenant_id = p_tenant_id and registration_id = r.id and status = 'registered') or v_missing is not null then
    perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, 'SUBJECTS', 'subject_registration', 'fail',
      case when v_missing is null then 'no subject is registered' else 'mandatory subjects are not registered: ' || v_missing end, 'academics', 'class_subjects:' || r.class_id::text,
      jsonb_build_object('missing_mandatory', v_missing));
  else
    perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, 'SUBJECTS', 'subject_registration', 'pass', 'subject registration is complete', 'academics', 'class_subjects:' || r.class_id::text, '{}'::jsonb);
  end if;

  if r.is_late then
    perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, 'LATE_REGISTRATION', 'late_registration', 'fail', 'registered after the registration window closed', 'examinations',
      'exam_terms:' || t.id::text, jsonb_build_object('registration_closes_at', t.registration_closes_at, 'registered_at', r.registered_at));
  end if;

  -- configurable policy rules: nothing here is universal; a rule exists only when the institution configured it
  for rule in select * from public.exam_eligibility_rules where tenant_id = p_tenant_id and exam_term_id = r.exam_term_id and enforcement <> 'off' order by rule_code loop
    v_violation := case rule.enforcement when 'block' then 'fail' else 'warn' end;
    if rule.rule_kind = 'attendance' then
      v_min := (rule.params->>'min_pct')::numeric;
      v_sum := private.exam_attendance_summary(p_tenant_id, r.student_id, t.academic_session_id, nullif(rule.params->>'from', '')::date, nullif(rule.params->>'to', '')::date);
      v_days := (v_sum->>'days')::numeric;
      if v_days = 0 then
        perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, rule.rule_code, rule.rule_kind, v_violation, 'no attendance records are available to evaluate the rule', 'attendance',
          'student_attendance_records:' || r.student_id::text, jsonb_build_object('min_pct', v_min, 'policy_reference', rule.policy_reference));
      else
        v_pct := round(((v_sum->>'attended')::numeric / v_days) * 100, 2);
        perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, rule.rule_code, rule.rule_kind, case when v_pct >= v_min then 'pass' else v_violation end,
          case when v_pct >= v_min then 'attendance meets the requirement' else 'attendance ' || v_pct || '% is below the required ' || v_min || '%' end, 'attendance',
          'student_attendance_records:' || r.student_id::text, jsonb_build_object('attendance_pct', v_pct, 'min_pct', v_min, 'days', v_days, 'policy_reference', rule.policy_reference));
      end if;
    elsif rule.rule_kind = 'fee' then
      v_max := coalesce((rule.params->>'max_outstanding_paise')::bigint, 0);
      v_as_of := coalesce(nullif(rule.params->>'as_of', '')::date, current_date);
      v_out := private.exam_fee_outstanding(p_tenant_id, r.student_id, v_as_of);
      perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, rule.rule_code, rule.rule_kind, case when v_out <= v_max then 'pass' else v_violation end,
        case when v_out <= v_max then 'fees are within the configured limit' else 'outstanding fees exceed the configured limit' end, 'fees',
        'student_invoices:' || r.student_id::text, jsonb_build_object('outstanding_paise', v_out, 'max_outstanding_paise', v_max, 'as_of', v_as_of, 'policy_reference', rule.policy_reference));
    elsif rule.rule_kind = 'prior_exam' then
      v_prior := (rule.params->>'required_term_id')::uuid;
      v_ok := exists (select 1 from public.exam_candidate_registrations x where x.tenant_id = p_tenant_id and x.exam_term_id = v_prior and x.student_id = r.student_id and x.status = 'confirmed');
      perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, rule.rule_code, rule.rule_kind, case when v_ok then 'pass' else v_violation end,
        case when v_ok then 'the prior examination requirement is met' else 'the prior examination requirement is not met' end, 'examinations',
        'exam_terms:' || v_prior::text, jsonb_build_object('required_term_id', v_prior, 'policy_reference', rule.policy_reference));
    else   -- admin_approval, special_permission: satisfied only by a recorded, dual-controlled exception
      perform private.exam_eval_add(p_tenant_id, p_actor, r.id, v_run, rule.rule_code, rule.rule_kind, v_violation, 'an authorised approval is required', 'governance',
        coalesce(rule.params->>'approval_ref', 'exam_eligibility_rules:' || rule.id::text), jsonb_build_object('policy_reference', rule.policy_reference));
    end if;
  end loop;

  select count(*) filter (where result = 'fail' and excepted_by_exception_id is null), count(*) filter (where result = 'fail' and excepted_by_exception_id is not null)
    into v_unexc, v_exc from public.exam_eligibility_evaluations where tenant_id = p_tenant_id and registration_id = r.id and run_id = v_run;
  v_new := case when v_unexc > 0 then 'ineligible' when v_exc > 0 then 'excepted' else 'eligible' end;
  select coalesce(jsonb_agg(jsonb_build_object('rule_code', rule_code, 'result', result, 'reason', reason, 'source_module', source_module, 'source_ref', source_ref,
           'excepted', excepted_by_exception_id is not null, 'evaluated_at', evaluated_at) order by rule_code), '[]'::jsonb) into v_fails
    from public.exam_eligibility_evaluations where tenant_id = p_tenant_id and registration_id = r.id and run_id = v_run and result <> 'pass';

  update public.exam_candidate_registrations
     set eligibility_status = v_new, last_run_id = v_run, evaluated_at = now(), updated_by = p_actor, updated_at = now(),
         status = case when status = 'confirmed' and v_new = 'ineligible' then 'registered' else status end,
         status_reason = case when status = 'confirmed' and v_new = 'ineligible' then 'eligibility lost on re-evaluation' else status_reason end,
         confirmed_by = case when status = 'confirmed' and v_new = 'ineligible' then null else confirmed_by end,
         confirmed_at = case when status = 'confirmed' and v_new = 'ineligible' then null else confirmed_at end
   where id = r.id;
  if r.status = 'confirmed' and v_new = 'ineligible' then
    perform private.exam_admit_card_close(p_tenant_id, r.id, 'suspended', 'eligibility lost on re-evaluation');
  end if;
  return jsonb_build_object('run_id', v_run, 'eligibility_status', v_new, 'findings', v_fails);
end $$;
revoke all on function private.exam_evaluate_core(uuid, uuid, uuid) from public, anon, authenticated;

create function public.evaluate_exam_registration(p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v jsonb;
begin
  v := private.exam_evaluate_core(p_tenant_id, p_actor_user_id, p_registration_id);
  perform private.audit(p_tenant_id, 'exams.eligibility.evaluated', 'exam_registration', p_registration_id::text, jsonb_build_object('eligibility', v->>'eligibility_status'), p_actor_user_id, 'staff');
  return v;
end $$;
revoke all on function public.evaluate_exam_registration(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.evaluate_exam_registration(uuid, uuid, uuid) to service_role;

create function public.evaluate_exam_term_registrations(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r record; v jsonb; v_counts jsonb := '{"eligible":0,"excepted":0,"ineligible":0}'::jsonb; v_n integer := 0;
begin
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'examination not found' using errcode = 'P0404'; end if;
  for r in select id from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id and status in ('registered','confirmed') order by roll_number loop
    v := private.exam_evaluate_core(p_tenant_id, p_actor_user_id, r.id);
    v_counts := jsonb_set(v_counts, array[v->>'eligibility_status'], to_jsonb((v_counts->>(v->>'eligibility_status'))::int + 1));
    v_n := v_n + 1;
  end loop;
  perform private.audit(p_tenant_id, 'exams.eligibility.term_evaluated', 'exam_term', p_term_id::text, v_counts || jsonb_build_object('evaluated', v_n), p_actor_user_id, 'staff');
  return jsonb_build_object('evaluated', v_n) || v_counts;
end $$;
revoke all on function public.evaluate_exam_term_registrations(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.evaluate_exam_term_registrations(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- K. Registration RPCs
-- ===========================================================================
create function private.exam_register_core(p_tenant_id uuid, p_actor uuid, p_term_id uuid, p_student_id uuid, p_source text, p_subjects jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.exam_terms%rowtype; e public.student_enrollments%rowtype; st public.students%rowtype; ex public.exam_candidate_registrations%rowtype;
  v_subjects jsonb; v_roll text; v_n integer; v_id uuid; v_late boolean; el jsonb;
begin
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id for update;
  if not found then raise exception 'examination not found' using errcode = 'P0404'; end if;
  if t.status not in ('draft','scheduled') then raise exception 'registration is closed for an examination in status %', t.status using errcode = 'P0409'; end if;
  select * into st from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  select * into ex from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id and student_id = p_student_id and status in ('registered','confirmed');
  if found then return jsonb_build_object('status', 'applied', 'replayed', true, 'registration_id', ex.id, 'roll_number', ex.roll_number); end if;
  select * into e from public.student_enrollments where tenant_id = p_tenant_id and student_id = p_student_id and academic_session_id = t.academic_session_id;
  if not found or e.enrollment_status in ('transferred','withdrawn') or st.status <> 'active' then
    raise exception 'the student does not hold a valid enrolment in this academic session' using errcode = '22023';
  end if;
  if not exists (select 1 from public.exam_schedules where tenant_id = p_tenant_id and exam_term_id = p_term_id and class_id = e.class_id) then
    raise exception 'this examination has no subjects for the student''s class' using errcode = '22023';
  end if;
  v_subjects := coalesce(p_subjects, private.exam_default_subjects(p_tenant_id, p_term_id, t.academic_session_id, e.class_id));
  v_subjects := private.exam_validate_subjects(p_tenant_id, p_term_id, t.academic_session_id, e.class_id, v_subjects);

  -- a roll number belongs to the candidate for this examination and is never reused for someone else
  select roll_number into v_roll from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id and student_id = p_student_id order by registered_at desc limit 1;
  if v_roll is null then
    perform pg_advisory_xact_lock(hashtextextended('exam_roll:' || p_term_id::text, 0));
    select coalesce(max((substring(roll_number from '[0-9]+$'))::integer), 0) + 1 into v_n from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id;
    v_roll := t.term_code || '-' || lpad(v_n::text, 4, '0');
  end if;
  v_late := t.registration_closes_at is not null and now() > t.registration_closes_at;
  insert into public.exam_candidate_registrations (tenant_id, exam_term_id, student_id, enrollment_id, academic_session_id, class_id, section_id, roll_number, registration_source, is_late, registered_by, updated_by)
  values (p_tenant_id, p_term_id, p_student_id, e.id, e.academic_session_id, e.class_id, e.section_id, v_roll, p_source, v_late, p_actor, p_actor) returning id into v_id;
  for el in select * from jsonb_array_elements(v_subjects) loop
    insert into public.exam_registration_subjects (tenant_id, registration_id, exam_schedule_id, component_ids, is_mandatory)
    values (p_tenant_id, v_id, (el->>'exam_schedule_id')::uuid, case when el->'component_ids' = 'null'::jsonb then null else (select array_agg(x::uuid) from jsonb_array_elements_text(el->'component_ids') x) end, (el->>'is_mandatory')::boolean);
  end loop;
  perform private.audit(p_tenant_id, 'exams.registration.created', 'exam_registration', v_id::text, jsonb_build_object('term_id', p_term_id, 'roll_number', v_roll, 'late', v_late, 'subjects', jsonb_array_length(v_subjects)), p_actor, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'registration_id', v_id, 'roll_number', v_roll, 'is_late', v_late);
end $$;
revoke all on function private.exam_register_core(uuid, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

create function public.register_exam_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_student_id uuid, p_source text default 'admin', p_subjects jsonb default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_source not in ('admin','import','request') then raise exception 'invalid registration source' using errcode = '22023'; end if;
  return private.exam_register_core(p_tenant_id, p_actor_user_id, p_term_id, p_student_id, p_source, p_subjects);
end $$;
revoke all on function public.register_exam_candidate(uuid, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.register_exam_candidate(uuid, uuid, uuid, uuid, text, jsonb) to service_role;

-- Candidate population: registers every enrolled student of a class that has papers in this examination, with their mandatory subjects.
create function public.populate_exam_registrations(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid, p_section_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.exam_terms%rowtype; r record; v jsonb; v_new integer := 0; v_already integer := 0; v_skipped jsonb := '[]'::jsonb;
begin
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id;
  if not found then raise exception 'examination not found' using errcode = 'P0404'; end if;
  for r in select e.student_id from public.student_enrollments e
            where e.tenant_id = p_tenant_id and e.academic_session_id = t.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')
              and exists (select 1 from public.exam_schedules es where es.tenant_id = p_tenant_id and es.exam_term_id = p_term_id and es.class_id = e.class_id)
              and (p_section_ids is null or e.section_id = any(p_section_ids))
            order by e.student_id loop
    begin
      v := private.exam_register_core(p_tenant_id, p_actor_user_id, p_term_id, r.student_id, 'bulk', null);
      if (v->>'replayed')::boolean then v_already := v_already + 1; else v_new := v_new + 1; end if;
    exception when others then
      v_skipped := v_skipped || jsonb_build_object('student_id', r.student_id, 'reason', sqlerrm);
    end;
  end loop;
  perform private.audit(p_tenant_id, 'exams.registration.populated', 'exam_term', p_term_id::text, jsonb_build_object('registered', v_new, 'already', v_already, 'skipped', jsonb_array_length(v_skipped)), p_actor_user_id, 'staff');
  return jsonb_build_object('registered', v_new, 'already_registered', v_already, 'skipped', v_skipped);
end $$;
revoke all on function public.populate_exam_registrations(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.populate_exam_registrations(uuid, uuid, uuid, uuid[]) to service_role;

create function private.exam_remove_candidate_rows(p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_term_id uuid, p_schedule_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare c record;
begin
  for c in select ec.session_id from public.exam_session_candidates ec
             join public.exam_sessions s on s.tenant_id = ec.tenant_id and s.id = ec.session_id
             join public.exam_schedules es on es.tenant_id = s.tenant_id and es.id = s.exam_schedule_id
            where ec.tenant_id = p_tenant_id and ec.student_id = p_student_id and ec.status = 'active' and es.exam_term_id = p_term_id
              and (p_schedule_id is null or es.id = p_schedule_id) loop
    perform public.remove_exam_candidate(p_tenant_id, c.session_id, p_student_id, p_actor, p_reason);
    perform public.emit_domain_event(p_tenant_id, 'examination.seating.changed',
      jsonb_build_object('schema_version', 1, 'session_id', c.session_id, 'student_id', p_student_id, 'change', 'candidate_removed'),
      'examination.seating.changed:' || c.session_id::text || ':' || p_student_id::text || ':removed');
  end loop;
end $$;
revoke all on function private.exam_remove_candidate_rows(uuid, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;

create function public.set_exam_registration_subjects(p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid, p_subjects jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.exam_candidate_registrations%rowtype; t public.exam_terms%rowtype; v_norm jsonb; el jsonb; v_added uuid[] := '{}'; v_removed uuid[] := '{}'; v_ids uuid[]; v_sch uuid; cur public.exam_registration_subjects%rowtype; v_eval jsonb;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'changing subjects needs a reason' using errcode = '22023'; end if;
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_registration_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status not in ('registered','confirmed') then raise exception 'the registration is %', r.status using errcode = 'P0409'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = r.exam_term_id;
  if t.status not in ('draft','scheduled') then raise exception 'subjects can no longer change for an examination in status %', t.status using errcode = 'P0409'; end if;
  v_norm := private.exam_validate_subjects(p_tenant_id, r.exam_term_id, r.academic_session_id, r.class_id, p_subjects);
  select array_agg((j->>'exam_schedule_id')::uuid) into v_ids from jsonb_array_elements(v_norm) j;
  -- removals
  for cur in select * from public.exam_registration_subjects where tenant_id = p_tenant_id and registration_id = r.id and status = 'registered' and not (exam_schedule_id = any(v_ids)) loop
    update public.exam_registration_subjects set status = 'withdrawn', withdrawn_reason = btrim(p_reason), withdrawn_at = now() where id = cur.id;
    perform private.exam_remove_candidate_rows(p_tenant_id, p_actor_user_id, r.student_id, r.exam_term_id, cur.exam_schedule_id, 'subject withdrawn: ' || btrim(p_reason));
    v_removed := v_removed || cur.exam_schedule_id;
  end loop;
  -- additions (not allowed once confirmed: the roster, seating and admit card were built on the confirmed set)
  for el in select * from jsonb_array_elements(v_norm) loop
    v_sch := (el->>'exam_schedule_id')::uuid;
    select * into cur from public.exam_registration_subjects where tenant_id = p_tenant_id and registration_id = r.id and exam_schedule_id = v_sch;
    if found and cur.status = 'registered' then
      update public.exam_registration_subjects set component_ids = case when el->'component_ids' = 'null'::jsonb then null else (select array_agg(c::uuid) from jsonb_array_elements_text(el->'component_ids') c) end where id = cur.id;
      continue;
    end if;
    if r.status = 'confirmed' then raise exception 'subjects cannot be added to a confirmed registration; cancel and register again' using errcode = 'P0409'; end if;
    if found then
      update public.exam_registration_subjects set status = 'registered', withdrawn_reason = null, withdrawn_at = null,
             component_ids = case when el->'component_ids' = 'null'::jsonb then null else (select array_agg(c::uuid) from jsonb_array_elements_text(el->'component_ids') c) end where id = cur.id;
    else
      insert into public.exam_registration_subjects (tenant_id, registration_id, exam_schedule_id, component_ids, is_mandatory)
      values (p_tenant_id, r.id, v_sch, case when el->'component_ids' = 'null'::jsonb then null else (select array_agg(c::uuid) from jsonb_array_elements_text(el->'component_ids') c) end, (el->>'is_mandatory')::boolean);
    end if;
    v_added := v_added || v_sch;
  end loop;
  insert into public.exam_registration_events (tenant_id, registration_id, event_kind, details, actor_user_id)
  values (p_tenant_id, r.id, 'subjects_changed', jsonb_build_object('added', to_jsonb(v_added), 'removed', to_jsonb(v_removed), 'reason', btrim(p_reason)), p_actor_user_id);
  v_eval := private.exam_evaluate_core(p_tenant_id, p_actor_user_id, r.id);
  perform private.audit(p_tenant_id, 'exams.registration.subjects_changed', 'exam_registration', r.id::text, jsonb_build_object('added', cardinality(v_added), 'removed', cardinality(v_removed)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'added', to_jsonb(v_added), 'removed', to_jsonb(v_removed), 'eligibility_status', v_eval->>'eligibility_status');
end $$;
revoke all on function public.set_exam_registration_subjects(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.set_exam_registration_subjects(uuid, uuid, uuid, jsonb, text) to service_role;

create function public.withdraw_exam_registration(p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid, p_kind text, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype;
begin
  if p_kind not in ('withdrawn','cancelled') then raise exception 'kind must be withdrawn or cancelled' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'withdrawal needs a reason' using errcode = '22023'; end if;
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_registration_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status in ('withdrawn','cancelled') then return jsonb_build_object('status', r.status, 'replayed', true); end if;
  -- a candidate with recorded marks cannot disappear from the roster (raises P0414 inside)
  perform private.exam_remove_candidate_rows(p_tenant_id, p_actor_user_id, r.student_id, r.exam_term_id, null, 'registration ' || p_kind || ': ' || btrim(p_reason));
  update public.exam_registration_subjects set status = 'withdrawn', withdrawn_reason = btrim(p_reason), withdrawn_at = now() where tenant_id = p_tenant_id and registration_id = r.id and status = 'registered';
  update public.exam_eligibility_exceptions set status = 'revoked', revoked_by = p_actor_user_id, revoked_at = now(), revocation_reason = 'registration ' || p_kind where tenant_id = p_tenant_id and registration_id = r.id and status = 'approved';
  update public.exam_candidate_registrations set status = p_kind, status_reason = btrim(p_reason), updated_by = p_actor_user_id, updated_at = now() where id = r.id;
  perform private.exam_admit_card_close(p_tenant_id, r.id, 'withdrawn', 'registration ' || p_kind);
  perform private.audit(p_tenant_id, 'exams.registration.' || p_kind, 'exam_registration', r.id::text, jsonb_build_object('reason', btrim(p_reason)), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.registration.withdrawn',
    jsonb_build_object('schema_version', 1, 'registration_id', r.id, 'exam_term_id', r.exam_term_id, 'student_id', r.student_id, 'kind', p_kind),
    'examination.registration.withdrawn:' || r.id::text);
  return jsonb_build_object('status', p_kind, 'replayed', false);
end $$;
revoke all on function public.withdraw_exam_registration(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.withdraw_exam_registration(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- L. Exceptions (request / decide) and confirmation
-- ===========================================================================
create function public.request_exam_eligibility_exception(
  p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid, p_rule_code text, p_type text, p_reason text, p_supporting_ref text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype; ev public.exam_eligibility_evaluations%rowtype; v_id uuid;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_registration_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status in ('withdrawn','cancelled') then raise exception 'the registration is %', r.status using errcode = 'P0409'; end if;
  if p_type not in ('principal_override','medical','attendance','subject_registration','late_registration','other') then raise exception 'invalid exception type' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 or length(btrim(coalesce(p_supporting_ref, ''))) < 3 then raise exception 'an exception needs a reason and a supporting reference' using errcode = '22023'; end if;
  select * into ev from public.exam_eligibility_evaluations where tenant_id = p_tenant_id and registration_id = r.id and run_id = r.last_run_id and rule_code = p_rule_code and result = 'fail';
  if not found then raise exception 'the latest evaluation has no failure for rule %', p_rule_code using errcode = 'P0422'; end if;
  if ev.excepted_by_exception_id is not null then raise exception 'the failure is already covered by an approved exception' using errcode = 'P0409'; end if;
  if (p_type = 'late_registration' and p_rule_code <> 'LATE_REGISTRATION') or (p_type = 'subject_registration' and p_rule_code <> 'SUBJECTS')
     or (p_type = 'attendance' and ev.rule_kind <> 'attendance') or (p_rule_code = 'ENROLMENT') then
    raise exception 'exception type % does not apply to rule %', p_type, p_rule_code using errcode = '22023';
  end if;
  if exists (select 1 from public.exam_eligibility_exceptions where tenant_id = p_tenant_id and registration_id = r.id and rule_code = p_rule_code and status in ('requested','approved')) then
    raise exception 'an exception is already open for this rule' using errcode = 'P0409';
  end if;
  insert into public.exam_eligibility_exceptions (tenant_id, registration_id, rule_code, exception_type, evaluation_id, original_result, reason, supporting_ref, previous_status, requested_by)
  values (p_tenant_id, r.id, p_rule_code, p_type, ev.id, to_jsonb(ev), btrim(p_reason), btrim(p_supporting_ref), r.eligibility_status, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.eligibility.exception_requested', 'exam_registration', r.id::text, jsonb_build_object('exception_id', v_id, 'rule_code', p_rule_code, 'type', p_type), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'requested', 'exception_id', v_id);
end $$;
revoke all on function public.request_exam_eligibility_exception(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.request_exam_eligibility_exception(uuid, uuid, uuid, text, text, text, text) to service_role;

create function public.decide_exam_eligibility_exception(p_tenant_id uuid, p_actor_user_id uuid, p_exception_id uuid, p_decision text, p_reason text, p_expires_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare x public.exam_eligibility_exceptions%rowtype; v_eval jsonb;
begin
  if p_decision not in ('approved','rejected','revoked') then raise exception 'decision must be approved, rejected or revoked' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a decision needs a reason' using errcode = '22023'; end if;
  select * into x from public.exam_eligibility_exceptions where tenant_id = p_tenant_id and id = p_exception_id for update;
  if not found then raise exception 'exception not found' using errcode = 'P0404'; end if;
  if x.status = p_decision then return jsonb_build_object('status', x.status, 'replayed', true, 'new_status', x.new_status); end if;
  if p_decision in ('approved','rejected') then
    if x.status <> 'requested' then raise exception 'the exception is already %', x.status using errcode = 'P0409'; end if;
    if x.requested_by = p_actor_user_id then raise exception 'the person who requested an exception cannot decide it' using errcode = '42501'; end if;
    if p_expires_at is not null and p_expires_at <= now() then raise exception 'the expiry must be in the future' using errcode = '22023'; end if;
    update public.exam_eligibility_exceptions set status = p_decision, decided_by = p_actor_user_id, decided_at = now(), decision_reason = btrim(p_reason), expires_at = case when p_decision = 'approved' then p_expires_at end where id = x.id;
  else
    if x.status <> 'approved' then raise exception 'only an approved exception can be revoked' using errcode = 'P0409'; end if;
    update public.exam_eligibility_exceptions set status = 'revoked', revoked_by = p_actor_user_id, revoked_at = now(), revocation_reason = btrim(p_reason) where id = x.id;
  end if;
  -- the original failure stays on record; a new evaluation run records the effect
  if exists (select 1 from public.exam_candidate_registrations where id = x.registration_id and status in ('registered','confirmed')) then
    v_eval := private.exam_evaluate_core(p_tenant_id, p_actor_user_id, x.registration_id);
    update public.exam_eligibility_exceptions set new_status = v_eval->>'eligibility_status' where id = x.id;
  end if;
  perform private.audit(p_tenant_id, 'exams.eligibility.exception_' || p_decision, 'exam_registration', x.registration_id::text, jsonb_build_object('exception_id', x.id, 'rule_code', x.rule_code, 'type', x.exception_type), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_decision, 'replayed', false, 'previous_status', x.previous_status, 'new_status', v_eval->>'eligibility_status');
end $$;
revoke all on function public.decide_exam_eligibility_exception(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.decide_exam_eligibility_exception(uuid, uuid, uuid, text, text, timestamptz) to service_role;

-- Confirmation re-evaluates first. A candidate who is not eligible is NOT removed or hidden: the call returns the findings and changes nothing.
create function public.confirm_exam_registration(p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype; v jsonb; t public.exam_terms%rowtype;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_registration_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status = 'confirmed' then return jsonb_build_object('status', 'confirmed', 'replayed', true); end if;
  if r.status <> 'registered' then raise exception 'the registration is %', r.status using errcode = 'P0409'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = r.exam_term_id;
  if t.status not in ('draft','scheduled') then raise exception 'registration is closed for an examination in status %', t.status using errcode = 'P0409'; end if;
  v := private.exam_evaluate_core(p_tenant_id, p_actor_user_id, r.id);
  if v->>'eligibility_status' = 'ineligible' then
    return jsonb_build_object('status', 'blocked', 'eligibility_status', 'ineligible', 'findings', v->'findings');
  end if;
  update public.exam_candidate_registrations set status = 'confirmed', confirmed_by = p_actor_user_id, confirmed_at = now(), status_reason = null, updated_by = p_actor_user_id, updated_at = now() where id = r.id;
  perform private.audit(p_tenant_id, 'exams.registration.confirmed', 'exam_registration', r.id::text, jsonb_build_object('eligibility', v->>'eligibility_status'), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'confirmed', 'replayed', false, 'eligibility_status', v->>'eligibility_status', 'findings', v->'findings');
end $$;
revoke all on function public.confirm_exam_registration(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_exam_registration(uuid, uuid, uuid) to service_role;

create function public.exam_registration_detail(p_tenant_id uuid, p_registration_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_registration_id;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  return jsonb_build_object(
    'registration', to_jsonb(r),
    'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at, s.id) from public.exam_registration_subjects s where s.tenant_id = p_tenant_id and s.registration_id = r.id), '[]'::jsonb),
    'latest_evaluation', coalesce((select jsonb_agg(to_jsonb(e) order by e.rule_code) from public.exam_eligibility_evaluations e where e.tenant_id = p_tenant_id and e.registration_id = r.id and e.run_id = r.last_run_id), '[]'::jsonb),
    'exceptions', coalesce((select jsonb_agg(to_jsonb(x) order by x.requested_at, x.id) from public.exam_eligibility_exceptions x where x.tenant_id = p_tenant_id and x.registration_id = r.id), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.seq) from public.exam_registration_events h where h.tenant_id = p_tenant_id and h.registration_id = r.id), '[]'::jsonb));
end $$;
revoke all on function public.exam_registration_detail(uuid, uuid) from public, anon, authenticated;
grant execute on function public.exam_registration_detail(uuid, uuid) to service_role;

-- ===========================================================================
-- M. Admit cards: deterministic snapshot, generation, reissue, release
-- ===========================================================================
create function private.exam_admit_card_snapshot(p_tenant_id uuid, p_reg_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype; t public.exam_terms%rowtype; st public.students%rowtype; v_subjects jsonb; v_session_name text; v_class text; v_section text;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_reg_id;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = r.exam_term_id;
  select * into st from public.students where tenant_id = p_tenant_id and id = r.student_id;
  select name into v_session_name from public.academic_sessions where tenant_id = p_tenant_id and id = t.academic_session_id;
  select name into v_class from public.classes where tenant_id = p_tenant_id and id = r.class_id;
  select name into v_section from public.sections where tenant_id = p_tenant_id and id = r.section_id;
  select coalesce(jsonb_agg(q.item order by q.sort_start nulls last, q.code), '[]'::jsonb) into v_subjects from (
    select sub.code, ses.starts_at as sort_start, jsonb_build_object(
        'exam_schedule_id', es.id, 'subject_code', sub.code, 'subject_name', sub.name,
        'component_codes', (select coalesce(jsonb_agg(c.code order by c.code), '[]'::jsonb) from public.exam_components c
                             where c.tenant_id = rs.tenant_id and c.exam_schedule_id = es.id and (rs.component_ids is null or c.id = any(rs.component_ids))),
        'session', case when ses.id is null then null else jsonb_build_object('session_id', ses.id, 'version', ses.version, 'status', ses.status, 'batch_label', ses.batch_label,
                      'session_type', ses.session_type, 'starts_at', ses.starts_at, 'ends_at', ses.ends_at, 'instructions', ses.instructions) end,
        'venue', case when seat.plan_id is null then null else jsonb_build_object('code', seat.vcode, 'name', seat.vname) end,
        'seat', case when seat.plan_id is null then null else jsonb_build_object('plan_id', seat.plan_id, 'plan_version', seat.plan_version, 'seat_no', seat.seat_no, 'row', seat.seat_row, 'column', seat.seat_col) end
      ) as item
      from public.exam_registration_subjects rs
      join public.exam_schedules es on es.tenant_id = rs.tenant_id and es.id = rs.exam_schedule_id
      join public.subjects sub on sub.tenant_id = es.tenant_id and sub.id = es.subject_id
      left join lateral (select s.* from public.exam_session_candidates ec join public.exam_sessions s on s.tenant_id = ec.tenant_id and s.id = ec.session_id
                          where ec.tenant_id = r.tenant_id and ec.student_id = r.student_id and ec.status = 'active' and s.exam_schedule_id = es.id and s.status <> 'cancelled'
                          order by s.starts_at, s.id limit 1) ses on true
      left join lateral (select a.plan_id, a.seat_no, a.seat_row, a.seat_col, p.version as plan_version, v.code as vcode, v.name as vname
                           from public.exam_seat_allocations a
                           join public.exam_seating_plans p on p.tenant_id = a.tenant_id and p.id = a.plan_id and p.status = 'published'
                           join public.exam_venues v on v.tenant_id = a.tenant_id and v.id = a.venue_id
                          where a.tenant_id = r.tenant_id and a.student_id = r.student_id and a.session_id = ses.id limit 1) seat on true
     where rs.tenant_id = p_tenant_id and rs.registration_id = r.id and rs.status = 'registered') q;
  return jsonb_build_object(
    'registration', jsonb_build_object('registration_id', r.id, 'roll_number', r.roll_number),
    'candidate', jsonb_build_object('student_id', st.id, 'admission_no', st.admission_no, 'full_name', st.full_name, 'class', v_class, 'section', v_section),
    'examination', jsonb_build_object('exam_term_id', t.id, 'name', t.name, 'term_code', t.term_code, 'academic_session', v_session_name),
    'subjects', v_subjects,
    'instructions', t.admit_card_instructions);
end $$;
revoke all on function private.exam_admit_card_snapshot(uuid, uuid) from public, anon, authenticated;

create function private.exam_admit_card_readiness(p_snapshot jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  with m as (
    select s->>'subject_code' as subject_code,
           case when s->'session' = 'null'::jsonb then 'no_session'
                when s->'session'->>'status' <> 'published' then 'session_not_published'
                when s->'seat' = 'null'::jsonb then 'no_published_seat' end as reason
      from jsonb_array_elements(p_snapshot->'subjects') s)
  select jsonb_build_object('ready', not exists (select 1 from m where reason is not null),
                            'missing', coalesce((select jsonb_agg(jsonb_build_object('subject_code', subject_code, 'reason', reason) order by subject_code) from m where reason is not null), '[]'::jsonb))
$$;
revoke all on function private.exam_admit_card_readiness(jsonb) from public, anon, authenticated;

create function private.exam_admit_card_generate_core(p_tenant_id uuid, p_actor uuid, p_reg_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_candidate_registrations%rowtype; c public.exam_admit_cards%rowtype; lv public.exam_admit_card_versions%rowtype; v_snap jsonb; v_sha text; v_ready jsonb; v_id uuid; v_ver integer; v_reissue boolean;
begin
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_reg_id for update;
  if not found then raise exception 'registration not found' using errcode = 'P0404'; end if;
  if r.status <> 'confirmed' or r.eligibility_status not in ('eligible','excepted') then
    raise exception 'an admit card needs a confirmed registration with eligibility cleared or excepted' using errcode = 'P0422';
  end if;
  v_snap := private.exam_admit_card_snapshot(p_tenant_id, r.id);
  v_sha := private.exam_sha(v_snap);
  v_ready := private.exam_admit_card_readiness(v_snap);
  insert into public.exam_admit_cards (tenant_id, registration_id) values (p_tenant_id, r.id) on conflict (tenant_id, registration_id) do nothing;
  select * into c from public.exam_admit_cards where tenant_id = p_tenant_id and registration_id = r.id for update;
  select * into lv from public.exam_admit_card_versions where tenant_id = p_tenant_id and admit_card_id = c.id order by version desc limit 1;
  -- idempotent: identical content to the live (generated or released) version is not a new version
  if found and lv.status in ('generated','released') and lv.snapshot_sha256 = v_sha then
    return jsonb_build_object('status', 'applied', 'replayed', true, 'version_id', lv.id, 'version', lv.version, 'readiness', v_ready);
  end if;
  v_ver := coalesce(lv.version, 0) + 1;
  v_reissue := exists (select 1 from public.exam_admit_card_versions where tenant_id = p_tenant_id and admit_card_id = c.id and released_at is not null);
  if v_reissue and length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'reissuing a released admit card needs a reason' using errcode = '22023'; end if;
  insert into public.exam_admit_card_versions (tenant_id, admit_card_id, version, snapshot_json, snapshot_sha256, readiness_json, reissue_reason, supersedes_version_id, generated_by)
  values (p_tenant_id, c.id, v_ver, v_snap, v_sha, v_ready, case when v_reissue then btrim(p_reason) end, lv.id, p_actor) returning id into v_id;
  -- an unreleased draft is replaced; a released version stays valid until its replacement is released
  update public.exam_admit_card_versions set status = 'superseded', status_reason = 'replaced by version ' || v_ver where tenant_id = p_tenant_id and admit_card_id = c.id and status = 'generated' and id <> v_id;
  if c.status in ('suspended') then update public.exam_admit_cards set status = 'draft', updated_at = now() where id = c.id; end if;
  update public.exam_admit_cards set current_version_id = v_id, updated_at = now() where id = c.id;
  perform private.audit(p_tenant_id, 'exams.admit_card.generated', 'exam_registration', r.id::text, jsonb_build_object('version', v_ver, 'ready', v_ready->'ready'), p_actor, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'version_id', v_id, 'version', v_ver, 'readiness', v_ready);
end $$;
revoke all on function private.exam_admit_card_generate_core(uuid, uuid, uuid, text) from public, anon, authenticated;

create function public.generate_exam_admit_card(p_tenant_id uuid, p_actor_user_id uuid, p_registration_id uuid, p_reason text default null) returns jsonb
language sql security definer set search_path = ''
as $$ select private.exam_admit_card_generate_core(p_tenant_id, p_actor_user_id, p_registration_id, p_reason) $$;
revoke all on function public.generate_exam_admit_card(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.generate_exam_admit_card(uuid, uuid, uuid, text) to service_role;

create function public.generate_exam_admit_cards(p_tenant_id uuid, p_actor_user_id uuid, p_term_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r record; v jsonb; v_new integer := 0; v_same integer := 0; v_skipped jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'examination not found' using errcode = 'P0404'; end if;
  for r in select id, student_id from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id and status = 'registered' and eligibility_status <> 'unevaluated' loop
    v_skipped := v_skipped || jsonb_build_object('registration_id', r.id, 'student_id', r.student_id, 'reason', 'registration is not confirmed');
  end loop;
  for r in select id, student_id, roll_number from public.exam_candidate_registrations where tenant_id = p_tenant_id and exam_term_id = p_term_id and status = 'confirmed' order by roll_number loop
    begin
      v := private.exam_admit_card_generate_core(p_tenant_id, p_actor_user_id, r.id, null);
      if (v->>'replayed')::boolean then v_same := v_same + 1; else v_new := v_new + 1; end if;
    exception when others then
      v_skipped := v_skipped || jsonb_build_object('registration_id', r.id, 'student_id', r.student_id, 'reason', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('generated', v_new, 'unchanged', v_same, 'skipped', v_skipped);
end $$;
revoke all on function public.generate_exam_admit_cards(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.generate_exam_admit_cards(uuid, uuid, uuid) to service_role;

create function public.release_exam_admit_card(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_admit_card_versions%rowtype; c public.exam_admit_cards%rowtype; r public.exam_candidate_registrations%rowtype; v_snap jsonb; v_ready jsonb; v_prev integer;
begin
  select * into v from public.exam_admit_card_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'admit card version not found' using errcode = 'P0404'; end if;
  select * into c from public.exam_admit_cards where tenant_id = p_tenant_id and id = v.admit_card_id for update;
  select * into r from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = c.registration_id for update;
  if v.status = 'released' then return jsonb_build_object('status', 'released', 'replayed', true, 'version', v.version); end if;
  if v.status <> 'generated' then raise exception 'a % version cannot be released', v.status using errcode = 'P0409'; end if;
  if r.status <> 'confirmed' or r.eligibility_status not in ('eligible','excepted') then
    raise exception 'an admit card cannot be released for a candidate who is not confirmed and eligible' using errcode = 'P0422';
  end if;
  v_snap := private.exam_admit_card_snapshot(p_tenant_id, r.id);
  if private.exam_sha(v_snap) <> v.snapshot_sha256 then raise exception 'the schedule, seat or registration changed since this version was generated; reissue it' using errcode = 'P0409'; end if;
  v_ready := private.exam_admit_card_readiness(v_snap);
  if not (v_ready->>'ready')::boolean then raise exception 'the admit card is not ready: %', v_ready->'missing' using errcode = 'P0422'; end if;
  select version into v_prev from public.exam_admit_card_versions where tenant_id = p_tenant_id and admit_card_id = c.id and status = 'released';
  update public.exam_admit_card_versions set status = 'superseded', status_reason = 'replaced by version ' || v.version where tenant_id = p_tenant_id and admit_card_id = c.id and status = 'released';
  update public.exam_admit_card_versions set status = 'released', released_by = p_actor_user_id, released_at = now() where id = v.id;
  update public.exam_admit_cards set status = 'released', current_version_id = v.id, updated_at = now() where id = c.id;
  perform private.audit(p_tenant_id, 'exams.admit_card.released', 'exam_registration', r.id::text, jsonb_build_object('version', v.version, 'reissue', v_prev is not null), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, case when v_prev is null then 'examination.admit_card.released' else 'examination.admit_card.reissued' end,
    jsonb_build_object('schema_version', 1, 'registration_id', r.id, 'exam_term_id', r.exam_term_id, 'student_id', r.student_id, 'version', v.version, 'replaces_version', v_prev),
    'examination.admit_card:' || v.id::text);
  return jsonb_build_object('status', 'released', 'replayed', false, 'version', v.version, 'replaced_version', v_prev);
end $$;
revoke all on function public.release_exam_admit_card(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_exam_admit_card(uuid, uuid, uuid) to service_role;

-- Released cards whose schedule, room or seat has since changed (a controlled reissue is then needed).
create function public.exam_admit_cards_stale(p_tenant_id uuid, p_term_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_out jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('registration_id', q.rid, 'student_id', q.sid, 'released_version', q.ver) order by q.roll), '[]'::jsonb) into v_out from (
    select r.id as rid, r.student_id as sid, v.version as ver, r.roll_number as roll, v.snapshot_sha256 as sha
      from public.exam_admit_card_versions v
      join public.exam_admit_cards c on c.tenant_id = v.tenant_id and c.id = v.admit_card_id
      join public.exam_candidate_registrations r on r.tenant_id = c.tenant_id and r.id = c.registration_id
     where v.tenant_id = p_tenant_id and r.exam_term_id = p_term_id and v.status = 'released' and r.status = 'confirmed') q
   where private.exam_sha(private.exam_admit_card_snapshot(p_tenant_id, q.rid)) <> q.sha;
  return v_out;
end $$;
revoke all on function public.exam_admit_cards_stale(uuid, uuid) from public, anon, authenticated;
grant execute on function public.exam_admit_cards_stale(uuid, uuid) to service_role;

create function public.attach_exam_admit_card_artifact(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid, p_artifact_ref text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_admit_card_versions%rowtype;
begin
  select * into v from public.exam_admit_card_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'admit card version not found' using errcode = 'P0404'; end if;
  if p_artifact_ref is null or length(btrim(p_artifact_ref)) < 3 or btrim(p_artifact_ref) ~* '^https?://' then
    raise exception 'the artifact reference must be a private storage key, never a public URL' using errcode = '22023';
  end if;
  if v.artifact_ref = btrim(p_artifact_ref) then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  if v.artifact_ref is not null then raise exception 'the artifact reference is already set' using errcode = 'P0414'; end if;
  update public.exam_admit_card_versions set artifact_ref = btrim(p_artifact_ref) where id = v.id;
  perform private.audit(p_tenant_id, 'exams.admit_card.artifact_attached', 'exam_admit_card_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false);
end $$;
revoke all on function public.attach_exam_admit_card_artifact(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.attach_exam_admit_card_artifact(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- N. Seating integration: allocation uses the official registered roster when the examination requires registration.
-- Superset of the slice-2 function: behaviour is unchanged when require_registration is false (the default).
-- Excluded students are reported with a reason, never silently dropped.
-- ===========================================================================
create or replace function public.allocate_exam_candidates(
  p_tenant_id uuid, p_session_id uuid, p_actor_user_id uuid, p_student_ids uuid[] default null, p_section_ids uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  ses public.exam_sessions%rowtype; s public.exam_schedules%rowtype; t public.exam_terms%rowtype;
  r record; v_conflicts jsonb := '[]'::jsonb; v_added integer := 0; v_already integer := 0; v_alloc jsonb; v_base jsonb; v_excluded jsonb := '[]'::jsonb; v_total integer;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = ses.exam_schedule_id;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('student_id', e.student_id, 'section_id', e.section_id) order by e.student_id), '[]'::jsonb) into v_base
    from public.student_enrollments e
    join public.sections sc on sc.tenant_id = e.tenant_id and sc.id = e.section_id
   where e.tenant_id = p_tenant_id and e.academic_session_id = t.academic_session_id and sc.class_id = s.class_id
     and e.enrollment_status not in ('transferred','withdrawn')
     and (p_student_ids is null or e.student_id = any(p_student_ids))
     and (p_section_ids is null or e.section_id = any(p_section_ids));
  v_total := jsonb_array_length(v_base);
  if p_student_ids is not null and v_total <> cardinality(p_student_ids) then
    raise exception 'some students are not enrolled in this examination''s class' using errcode = '22023';
  end if;

  if t.require_registration then
    select coalesce(jsonb_agg(jsonb_build_object('student_id', b.student_id, 'section_id', b.section_id) order by b.student_id) filter (where q.reason is null), '[]'::jsonb),
           coalesce(jsonb_agg(jsonb_build_object('student_id', b.student_id, 'reason', q.reason) order by b.student_id) filter (where q.reason is not null), '[]'::jsonb)
      into v_alloc, v_excluded
      from jsonb_to_recordset(v_base) as b(student_id uuid, section_id uuid)
      left join lateral (select x.* from public.exam_candidate_registrations x where x.tenant_id = p_tenant_id and x.exam_term_id = t.id and x.student_id = b.student_id order by x.registered_at desc limit 1) reg on true
      cross join lateral (select case when reg.id is null then 'not_registered'
                                      when reg.status <> 'confirmed' then 'registration_' || reg.status
                                      when reg.eligibility_status not in ('eligible','excepted') then 'ineligible'
                                      when not exists (select 1 from public.exam_registration_subjects rs where rs.tenant_id = p_tenant_id and rs.registration_id = reg.id and rs.exam_schedule_id = s.id and rs.status = 'registered') then 'subject_not_registered'
                                 end as reason) q;
  else
    v_alloc := v_base;
  end if;

  for r in select a.student_id, o.id as other_id, o.starts_at as o_start, o.ends_at as o_end
             from jsonb_to_recordset(v_alloc) as a(student_id uuid, section_id uuid)
             join public.exam_session_candidates oc on oc.tenant_id = p_tenant_id and oc.student_id = a.student_id and oc.status = 'active' and oc.session_id <> ses.id
             join public.exam_sessions o on o.tenant_id = oc.tenant_id and o.id = oc.session_id and o.status <> 'cancelled'
            where tstzrange(o.starts_at, o.ends_at) && tstzrange(ses.starts_at, ses.ends_at) loop
    v_conflicts := v_conflicts || jsonb_build_object('student_id', r.student_id, 'conflicting_session_id', r.other_id, 'starts_at', r.o_start, 'ends_at', r.o_end);
  end loop;
  if jsonb_array_length(v_conflicts) > 0 then
    return jsonb_build_object('status', 'rejected', 'allocated', 0, 'conflicts', v_conflicts, 'excluded', v_excluded);
  end if;

  insert into public.exam_session_candidates (tenant_id, session_id, student_id, section_id, allocated_by)
  select p_tenant_id, ses.id, a.student_id, a.section_id, p_actor_user_id from jsonb_to_recordset(v_alloc) as a(student_id uuid, section_id uuid)
  on conflict (tenant_id, session_id, student_id) do nothing;
  get diagnostics v_added = row_count;
  v_already := jsonb_array_length(v_alloc) - v_added;
  perform private.audit(p_tenant_id, 'exams.candidates.allocated', 'exam_session', ses.id::text, jsonb_build_object('added', v_added, 'excluded', jsonb_array_length(v_excluded)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'allocated', v_added, 'already_allocated', v_already, 'conflicts', '[]'::jsonb, 'excluded', v_excluded);
end $$;
revoke all on function public.allocate_exam_candidates(uuid, uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.allocate_exam_candidates(uuid, uuid, uuid, uuid[], uuid[]) to service_role;
