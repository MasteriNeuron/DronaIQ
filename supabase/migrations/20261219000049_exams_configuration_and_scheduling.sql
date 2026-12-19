-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000049
-- Slice 2: assessment components and configuration validation, examination sessions (sittings) with versioned scheduling,
-- candidate allocation with candidate time-conflict detection, publication, rescheduling and cancellation.
--
-- Depends on 20261129000026 (exam_terms, exam_schedules, exam_marks) and 20261219000048 (locks, marks). Additive only.
-- Room and invigilator conflict detection arrive with their tables in slice 3 (20261219000050).
-- Legacy exam_schedules.exam_date/start_time/duration_minutes stay as informational columns; sessions are the scheduling source of truth.

-- ===========================================================================
-- A. Weightage policy on the term
-- ===========================================================================
alter table public.exam_terms
  add column weightage_policy text not null default 'sum_100' check (weightage_policy in ('sum_100','max_100','none'));

-- ===========================================================================
-- B. Assessment components (theory, practical, internal, project ...)
-- ===========================================================================
create table public.exam_components (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id uuid not null,
  code             text not null,
  name             text not null,
  component_type   text not null check (component_type in ('theory','practical','internal','project','assignment','oral','other')),
  max_marks        numeric(6,2) not null check (max_marks > 0),
  pass_marks       numeric(6,2) not null default 0 check (pass_marks >= 0),
  weightage_pct    numeric(5,2) not null default 0 check (weightage_pct >= 0 and weightage_pct <= 100),
  is_mandatory     boolean not null default true,
  sort_order       integer not null default 0,
  instructions     text,
  created_at       timestamptz not null default now(),
  constraint exam_components_code_format check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  constraint exam_components_name_not_blank check (length(btrim(name)) > 0),
  constraint exam_components_pass_within_max check (pass_marks <= max_marks),
  constraint exam_components_unique_code unique (tenant_id, exam_schedule_id, code),
  constraint exam_components_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create index exam_components_schedule_idx on public.exam_components (tenant_id, exam_schedule_id, sort_order);

-- ===========================================================================
-- C. Sessions (sittings), their versions, and candidates
-- ===========================================================================
create table public.exam_sessions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id uuid not null,
  batch_label      text not null default 'main',
  session_type     text not null default 'written' check (session_type in ('written','practical','oral','online')),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  status           text not null default 'draft' check (status in ('draft','published','cancelled')),
  version          integer not null default 1 check (version >= 1),
  instructions     text,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint exam_sessions_window check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours'),
  constraint exam_sessions_batch_not_blank check (length(btrim(batch_label)) > 0),
  constraint exam_sessions_unique_batch unique (tenant_id, exam_schedule_id, batch_label),
  constraint exam_sessions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete cascade
);
create index exam_sessions_window_idx on public.exam_sessions (tenant_id, starts_at, ends_at) where status <> 'cancelled';

create table public.exam_session_versions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  session_id  uuid not null,
  version     integer not null,
  change_kind text not null check (change_kind in ('created','published','rescheduled','cancelled')),
  batch_label text not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  status      text not null,
  prev_starts_at timestamptz,
  prev_ends_at   timestamptz,
  reason      text,
  changed_by  uuid,
  changed_at  timestamptz not null default now(),
  constraint exam_session_versions_unique unique (tenant_id, session_id, version, change_kind),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade
);
create index exam_session_versions_session_idx on public.exam_session_versions (tenant_id, session_id, version);

create table public.exam_session_candidates (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  session_id   uuid not null,
  student_id   uuid not null,
  section_id   uuid not null,
  status       text not null default 'active' check (status in ('active','removed')),
  removed_reason text,
  removed_by   uuid,
  removed_at   timestamptz,
  allocated_by uuid not null,
  allocated_at timestamptz not null default now(),
  constraint exam_session_candidates_unique unique (tenant_id, session_id, student_id),
  constraint exam_session_candidates_tenant_id_id unique (tenant_id, id),
  constraint exam_session_candidates_removal check ((status = 'removed') = (removed_by is not null and length(btrim(coalesce(removed_reason, ''))) >= 5)),
  foreign key (tenant_id, session_id) references public.exam_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id) references public.sections (tenant_id, id) on delete restrict
);
create index exam_session_candidates_student_idx on public.exam_session_candidates (tenant_id, student_id) where status = 'active';

-- append-only versions
create function private.exam_session_versions_immutable() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'exam session versions are append-only' using errcode = 'P0414';
end $$;
revoke all on function private.exam_session_versions_immutable() from public, anon, authenticated;
create trigger exam_session_versions_no_change before update or delete on public.exam_session_versions
  for each row execute function private.exam_session_versions_immutable();

-- ===========================================================================
-- D. RLS
-- ===========================================================================
alter table public.exam_components enable row level security;
alter table public.exam_components force  row level security;
revoke all on public.exam_components from public, anon, authenticated, service_role;
grant select on public.exam_components to authenticated;
alter table public.exam_sessions enable row level security;
alter table public.exam_sessions force  row level security;
revoke all on public.exam_sessions from public, anon, authenticated, service_role;
grant select on public.exam_sessions to authenticated;
alter table public.exam_session_versions enable row level security;
alter table public.exam_session_versions force  row level security;
revoke all on public.exam_session_versions from public, anon, authenticated, service_role;
grant select on public.exam_session_versions to authenticated;
alter table public.exam_session_candidates enable row level security;
alter table public.exam_session_candidates force  row level security;
revoke all on public.exam_session_candidates from public, anon, authenticated, service_role;
grant select on public.exam_session_candidates to authenticated;
grant select, insert, update, delete on public.exam_components, public.exam_sessions, public.exam_session_candidates to service_role;
grant select, insert on public.exam_session_versions to service_role;   -- append-only

create policy exam_components_select_staff on public.exam_components for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
-- Staff see every session; a student or guardian sees only a published session they are an active candidate of.
-- The two "own" policies look at each other's table, so each goes through a SECURITY DEFINER helper (no RLS recursion).
create function private.exam_session_is_visible_to_me(p_tenant_id uuid, p_session_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.exam_session_candidates c
     where c.tenant_id = p_tenant_id and c.session_id = p_session_id and c.status = 'active'
       and (private.is_guardian_of(c.tenant_id, c.student_id)
            or exists (select 1 from public.students s where s.tenant_id = c.tenant_id and s.id = c.student_id and s.user_id = (select auth.uid()))))
$$;
create function private.exam_session_is_published(p_tenant_id uuid, p_session_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.exam_sessions x where x.tenant_id = p_tenant_id and x.id = p_session_id and x.status <> 'draft') $$;
revoke all on function private.exam_session_is_visible_to_me(uuid, uuid) from public, anon;
revoke all on function private.exam_session_is_published(uuid, uuid) from public, anon;
grant execute on function private.exam_session_is_visible_to_me(uuid, uuid) to authenticated, service_role;
grant execute on function private.exam_session_is_published(uuid, uuid) to authenticated, service_role;

create policy exam_sessions_select_staff on public.exam_sessions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
create policy exam_sessions_select_own on public.exam_sessions for select to authenticated
  using (status <> 'draft' and private.exam_session_is_visible_to_me(tenant_id, id));
create policy exam_session_versions_select_staff on public.exam_session_versions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher','trustee']));
create policy exam_session_candidates_select_admin on public.exam_session_candidates for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_session_candidates_select_own on public.exam_session_candidates for select to authenticated
  using (status = 'active' and private.exam_session_is_published(tenant_id, session_id)
         and (private.is_guardian_of(tenant_id, student_id)
              or exists (select 1 from public.students s where s.tenant_id = exam_session_candidates.tenant_id and s.id = exam_session_candidates.student_id and s.user_id = (select auth.uid()))));

-- ===========================================================================
-- E. Configuration history guard: once marks exist, the assessment structure is frozen
-- ===========================================================================
create function private.exam_schedule_has_marks(p_tenant_id uuid, p_schedule_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.exam_marks where tenant_id = p_tenant_id and exam_schedule_id = p_schedule_id) $$;
revoke all on function private.exam_schedule_has_marks(uuid, uuid) from public, anon, authenticated;

create function private.freeze_exam_components() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_tenant uuid := coalesce(new.tenant_id, old.tenant_id); v_sched uuid := coalesce(new.exam_schedule_id, old.exam_schedule_id);
begin
  -- A cascading delete of the whole schedule is not a configuration edit.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  if private.exam_schedule_has_marks(v_tenant, v_sched) then
    raise exception 'assessment components cannot change once marks have been recorded' using errcode = 'P0414';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function private.freeze_exam_components() from public, anon, authenticated;
create trigger exam_components_freeze before insert or update or delete on public.exam_components
  for each row execute function private.freeze_exam_components();

create function private.freeze_exam_schedule_limits() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if (new.max_theory_marks, new.max_internal_marks, new.pass_marks, new.mark_decimal_places)
     is distinct from (old.max_theory_marks, old.max_internal_marks, old.pass_marks, old.mark_decimal_places)
     and private.exam_schedule_has_marks(old.tenant_id, old.id) then
    raise exception 'maximum marks cannot change once marks have been recorded' using errcode = 'P0414';
  end if;
  return new;
end $$;
revoke all on function private.freeze_exam_schedule_limits() from public, anon, authenticated;
create trigger exam_schedules_freeze_limits before update on public.exam_schedules
  for each row execute function private.freeze_exam_schedule_limits();

-- ===========================================================================
-- F. Configuration validation and component replacement
-- ===========================================================================
create function public.validate_exam_configuration(p_tenant_id uuid, p_schedule_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.exam_schedules%rowtype; t public.exam_terms%rowtype;
  v_errors jsonb := '[]'::jsonb; v_n integer; v_wsum numeric; v_msum numeric;
begin
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if not exists (select 1 from public.sections where tenant_id = p_tenant_id and class_id = s.class_id) then
    v_errors := v_errors || jsonb_build_object('code', 'class_has_no_sections', 'message', 'the class has no sections');
  end if;
  -- the subject must be offered by the class in the term's session (only enforced where the class has any subject mapping)
  if exists (select 1 from public.class_subjects where tenant_id = p_tenant_id and academic_session_id = t.academic_session_id and class_id = s.class_id)
     and not exists (select 1 from public.class_subjects where tenant_id = p_tenant_id and academic_session_id = t.academic_session_id and class_id = s.class_id and subject_id = s.subject_id) then
    v_errors := v_errors || jsonb_build_object('code', 'subject_not_in_class', 'message', 'the subject is not offered by this class in the term''s session');
  end if;
  select count(*), coalesce(sum(weightage_pct), 0), coalesce(sum(max_marks), 0) into v_n, v_wsum, v_msum
    from public.exam_components where tenant_id = p_tenant_id and exam_schedule_id = s.id;
  if v_n > 0 then
    if v_msum <> s.max_theory_marks + s.max_internal_marks then
      v_errors := v_errors || jsonb_build_object('code', 'component_marks_mismatch', 'message', format('components total %s marks but the examination is configured for %s', v_msum, s.max_theory_marks + s.max_internal_marks));
    end if;
    if t.weightage_policy = 'sum_100' and v_wsum <> 100 then
      v_errors := v_errors || jsonb_build_object('code', 'weightage_not_100', 'message', format('component weightage totals %s, the term policy needs exactly 100', v_wsum));
    elsif t.weightage_policy = 'max_100' and v_wsum > 100 then
      v_errors := v_errors || jsonb_build_object('code', 'weightage_over_100', 'message', format('component weightage totals %s, the term policy allows at most 100', v_wsum));
    end if;
  end if;
  return jsonb_build_object('valid', jsonb_array_length(v_errors) = 0, 'errors', v_errors, 'component_count', v_n, 'weightage_total', v_wsum, 'marks_total', v_msum);
end $$;
revoke all on function public.validate_exam_configuration(uuid, uuid) from public, anon, authenticated;
grant execute on function public.validate_exam_configuration(uuid, uuid) to service_role;

create function public.configure_exam_components(p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_components jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.exam_schedules%rowtype; t public.exam_terms%rowtype; c jsonb; v_before jsonb; v_codes text[] := '{}'; v_code text; v_result jsonb; i integer := 0;
begin
  if jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) > 20 then raise exception 'components must be a list of at most 20' using errcode = '22023'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id for update;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  if private.exam_schedule_has_marks(p_tenant_id, s.id) then raise exception 'assessment components cannot change once marks have been recorded' using errcode = 'P0414'; end if;
  if private.exam_lock_level(p_tenant_id, t.id, s.id) is not null then raise exception 'the examination is locked' using errcode = 'P0414'; end if;
  for c in select * from jsonb_array_elements(p_components) loop
    v_code := c->>'code';
    if v_code is null or v_code = any(v_codes) then raise exception 'component code % is missing or duplicated', coalesce(v_code, '(none)') using errcode = '22023'; end if;
    v_codes := v_codes || v_code;
  end loop;
  select coalesce(jsonb_agg(to_jsonb(x) - 'id' - 'tenant_id' - 'created_at'), '[]'::jsonb) into v_before from public.exam_components x where tenant_id = p_tenant_id and exam_schedule_id = s.id;
  delete from public.exam_components where tenant_id = p_tenant_id and exam_schedule_id = s.id;
  for c in select * from jsonb_array_elements(p_components) loop
    i := i + 1;
    insert into public.exam_components (tenant_id, exam_schedule_id, code, name, component_type, max_marks, pass_marks, weightage_pct, is_mandatory, sort_order, instructions)
    values (p_tenant_id, s.id, c->>'code', c->>'name', c->>'component_type', (c->>'max_marks')::numeric, coalesce((c->>'pass_marks')::numeric, 0),
            coalesce((c->>'weightage_pct')::numeric, 0), coalesce((c->>'is_mandatory')::boolean, true), coalesce((c->>'sort_order')::integer, i), nullif(c->>'instructions', ''));
  end loop;
  v_result := public.validate_exam_configuration(p_tenant_id, s.id);
  if not (v_result->>'valid')::boolean and jsonb_array_length(p_components) > 0 then
    -- reject the whole replacement: configuration that fails the term's policy is never stored
    raise exception 'invalid examination configuration: %', v_result->'errors' using errcode = 'P0422';
  end if;
  perform private.audit(p_tenant_id, 'exams.components.configured', 'exam_schedule', s.id::text, jsonb_build_object('before', v_before, 'after_count', i), p_actor_user_id, 'staff');
  return v_result;
end $$;
revoke all on function public.configure_exam_components(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.configure_exam_components(uuid, uuid, uuid, jsonb) to service_role;

-- ===========================================================================
-- G. Candidate conflicts and the session-version trigger
-- ===========================================================================
-- Returns one row per (student, other session) that overlaps the given session's window.
create function private.exam_candidate_conflicts(p_tenant_id uuid, p_session_id uuid, p_starts timestamptz, p_ends timestamptz, p_student_ids uuid[] default null)
returns table (student_id uuid, other_session_id uuid, other_starts_at timestamptz, other_ends_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.student_id, o.id, o.starts_at, o.ends_at
    from public.exam_session_candidates c
    join public.exam_session_candidates oc on oc.tenant_id = c.tenant_id and oc.student_id = c.student_id and oc.status = 'active' and oc.session_id <> c.session_id
    join public.exam_sessions o on o.tenant_id = oc.tenant_id and o.id = oc.session_id and o.status <> 'cancelled'
   where c.tenant_id = p_tenant_id and c.session_id = p_session_id and c.status = 'active'
     and (p_student_ids is null or c.student_id = any(p_student_ids))
     and tstzrange(o.starts_at, o.ends_at) && tstzrange(p_starts, p_ends)
$$;
revoke all on function private.exam_candidate_conflicts(uuid, uuid, timestamptz, timestamptz, uuid[]) from public, anon, authenticated;

-- Backstop for every write path: an active candidate can never sit two overlapping live sessions.
create function private.guard_exam_candidate_overlap() returns trigger language plpgsql security definer set search_path = ''
as $$
declare s public.exam_sessions%rowtype;
begin
  if new.status <> 'active' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || ':cand:' || new.student_id::text, 0));
  select * into s from public.exam_sessions where tenant_id = new.tenant_id and id = new.session_id;
  if s.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  if exists (select 1 from public.exam_session_candidates oc join public.exam_sessions o on o.tenant_id = oc.tenant_id and o.id = oc.session_id
              where oc.tenant_id = new.tenant_id and oc.student_id = new.student_id and oc.status = 'active' and oc.session_id <> new.session_id
                and o.status <> 'cancelled' and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)) then
    raise exception 'candidate is already scheduled for an overlapping examination' using errcode = 'P0409';
  end if;
  return new;
end $$;
revoke all on function private.guard_exam_candidate_overlap() from public, anon, authenticated;
create trigger exam_session_candidates_overlap before insert or update on public.exam_session_candidates
  for each row execute function private.guard_exam_candidate_overlap();

create function private.record_exam_session_version() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (new.starts_at, new.ends_at, new.status, new.batch_label) is not distinct from (old.starts_at, old.ends_at, old.status, old.batch_label) then return new; end if;
    if (new.starts_at, new.ends_at) is distinct from (old.starts_at, old.ends_at) and new.status <> 'cancelled'
       and exists (select 1 from private.exam_candidate_conflicts(new.tenant_id, new.id, new.starts_at, new.ends_at)) then
      raise exception 'the new window overlaps another examination for an allocated candidate' using errcode = 'P0409';
    end if;
    new.version := old.version + 1;
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke all on function private.record_exam_session_version() from public, anon, authenticated;
create trigger exam_sessions_version before update on public.exam_sessions
  for each row execute function private.record_exam_session_version();

create function private.write_exam_session_version() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_kind text := coalesce(nullif(current_setting('exam.session_change', true), ''), 'created');
begin
  if tg_op = 'UPDATE' and new.version = old.version then return new; end if;
  insert into public.exam_session_versions (tenant_id, session_id, version, change_kind, batch_label, starts_at, ends_at, status, prev_starts_at, prev_ends_at, reason, changed_by)
  values (new.tenant_id, new.id, new.version, case when tg_op = 'INSERT' then 'created' else v_kind end, new.batch_label, new.starts_at, new.ends_at, new.status,
          case when tg_op = 'UPDATE' then old.starts_at end, case when tg_op = 'UPDATE' then old.ends_at end,
          nullif(current_setting('exam.session_reason', true), ''), coalesce(nullif(current_setting('exam.actor', true), '')::uuid, new.created_by));
  return new;
end $$;
revoke all on function private.write_exam_session_version() from public, anon, authenticated;
create trigger exam_sessions_version_log after insert or update on public.exam_sessions
  for each row execute function private.write_exam_session_version();

-- ===========================================================================
-- H. Session lifecycle RPCs
-- ===========================================================================
create function public.create_exam_session(
  p_tenant_id uuid, p_schedule_id uuid, p_actor_user_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_batch_label text default 'main', p_session_type text default 'written', p_instructions text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.exam_schedules%rowtype; t public.exam_terms%rowtype; v_id uuid; v_day date;
begin
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  if p_ends_at <= p_starts_at then raise exception 'the session must end after it starts' using errcode = '22023'; end if;
  if s.duration_minutes is not null and p_ends_at - p_starts_at < make_interval(mins => s.duration_minutes) then
    raise exception 'the session window is shorter than the examination duration of % minutes', s.duration_minutes using errcode = '22023';
  end if;
  v_day := (p_starts_at at time zone 'Asia/Kolkata')::date;
  if (t.starts_on is not null and v_day < t.starts_on) or (t.ends_on is not null and v_day > t.ends_on) then
    raise exception 'the session falls outside the examination term dates' using errcode = '22023';
  end if;
  perform set_config('exam.actor', p_actor_user_id::text, true);
  insert into public.exam_sessions (tenant_id, exam_schedule_id, batch_label, session_type, starts_at, ends_at, instructions, created_by)
  values (p_tenant_id, s.id, coalesce(nullif(btrim(p_batch_label), ''), 'main'), p_session_type, p_starts_at, p_ends_at, p_instructions, p_actor_user_id)
  returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.session.created', 'exam_session', v_id::text, jsonb_build_object('schedule_id', s.id, 'starts_at', p_starts_at), p_actor_user_id, 'staff');
  return jsonb_build_object('session_id', v_id, 'version', 1, 'status', 'draft');
exception when unique_violation then
  raise exception 'a session with batch label % already exists for this examination', p_batch_label using errcode = 'P0409';
end $$;
revoke all on function public.create_exam_session(uuid, uuid, uuid, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.create_exam_session(uuid, uuid, uuid, timestamptz, timestamptz, text, text, text) to service_role;

-- All-or-nothing candidate allocation: reports every conflicting student and writes nothing if there is any.
create function public.allocate_exam_candidates(
  p_tenant_id uuid, p_session_id uuid, p_actor_user_id uuid, p_student_ids uuid[] default null, p_section_ids uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  ses public.exam_sessions%rowtype; s public.exam_schedules%rowtype; t public.exam_terms%rowtype;
  r record; v_conflicts jsonb := '[]'::jsonb; v_added integer := 0; v_already integer := 0; v_alloc jsonb; v_total integer;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.status = 'cancelled' then raise exception 'the session is cancelled' using errcode = 'P0409'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = ses.exam_schedule_id;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('student_id', e.student_id, 'section_id', e.section_id) order by e.student_id), '[]'::jsonb) into v_alloc
    from public.student_enrollments e
    join public.sections sc on sc.tenant_id = e.tenant_id and sc.id = e.section_id
   where e.tenant_id = p_tenant_id and e.academic_session_id = t.academic_session_id and sc.class_id = s.class_id
     and e.enrollment_status not in ('transferred','withdrawn')
     and (p_student_ids is null or e.student_id = any(p_student_ids))
     and (p_section_ids is null or e.section_id = any(p_section_ids));
  v_total := jsonb_array_length(v_alloc);
  if p_student_ids is not null and v_total <> cardinality(p_student_ids) then
    raise exception 'some students are not enrolled in this examination''s class' using errcode = '22023';
  end if;

  for r in select a.student_id, o.id as other_id, o.starts_at as o_start, o.ends_at as o_end
             from jsonb_to_recordset(v_alloc) as a(student_id uuid, section_id uuid)
             join public.exam_session_candidates oc on oc.tenant_id = p_tenant_id and oc.student_id = a.student_id and oc.status = 'active' and oc.session_id <> ses.id
             join public.exam_sessions o on o.tenant_id = oc.tenant_id and o.id = oc.session_id and o.status <> 'cancelled'
            where tstzrange(o.starts_at, o.ends_at) && tstzrange(ses.starts_at, ses.ends_at) loop
    v_conflicts := v_conflicts || jsonb_build_object('student_id', r.student_id, 'conflicting_session_id', r.other_id, 'starts_at', r.o_start, 'ends_at', r.o_end);
  end loop;
  if jsonb_array_length(v_conflicts) > 0 then
    return jsonb_build_object('status', 'rejected', 'allocated', 0, 'conflicts', v_conflicts);
  end if;

  insert into public.exam_session_candidates (tenant_id, session_id, student_id, section_id, allocated_by)
  select p_tenant_id, ses.id, a.student_id, a.section_id, p_actor_user_id from jsonb_to_recordset(v_alloc) as a(student_id uuid, section_id uuid)
  on conflict (tenant_id, session_id, student_id) do nothing;
  get diagnostics v_added = row_count;
  v_already := v_total - v_added;
  perform private.audit(p_tenant_id, 'exams.candidates.allocated', 'exam_session', ses.id::text, jsonb_build_object('added', v_added), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'allocated', v_added, 'already_allocated', v_already, 'conflicts', '[]'::jsonb);
end $$;
revoke all on function public.allocate_exam_candidates(uuid, uuid, uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.allocate_exam_candidates(uuid, uuid, uuid, uuid[], uuid[]) to service_role;

-- Removal is a status change with a reason, never a delete: a student is never silently dropped from a roster.
create function public.remove_exam_candidate(p_tenant_id uuid, p_session_id uuid, p_student_id uuid, p_actor_user_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.exam_session_candidates%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'removing a candidate needs a reason' using errcode = '22023'; end if;
  select * into c from public.exam_session_candidates where tenant_id = p_tenant_id and session_id = p_session_id and student_id = p_student_id for update;
  if not found then raise exception 'candidate not found in this session' using errcode = 'P0404'; end if;
  if c.status = 'removed' then return jsonb_build_object('status', 'removed', 'replayed', true); end if;
  if exists (select 1 from public.exam_marks m join public.exam_sessions x on x.tenant_id = m.tenant_id and x.exam_schedule_id = m.exam_schedule_id
              where m.tenant_id = p_tenant_id and x.id = p_session_id and m.student_id = p_student_id) then
    raise exception 'a candidate with recorded marks cannot be removed' using errcode = 'P0414';
  end if;
  update public.exam_session_candidates set status = 'removed', removed_by = p_actor_user_id, removed_reason = btrim(p_reason), removed_at = now() where id = c.id;
  perform private.audit(p_tenant_id, 'exams.candidate.removed', 'exam_session', p_session_id::text, jsonb_build_object('student_id', p_student_id, 'reason', btrim(p_reason)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'removed', 'replayed', false);
end $$;
revoke all on function public.remove_exam_candidate(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.remove_exam_candidate(uuid, uuid, uuid, uuid, text) to service_role;

create function public.check_exam_session_conflicts(p_tenant_id uuid, p_session_id uuid, p_starts_at timestamptz default null, p_ends_at timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype;
begin
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('candidate_conflicts', coalesce((
    select jsonb_agg(jsonb_build_object('student_id', student_id, 'conflicting_session_id', other_session_id, 'starts_at', other_starts_at, 'ends_at', other_ends_at))
      from private.exam_candidate_conflicts(p_tenant_id, p_session_id, coalesce(p_starts_at, ses.starts_at), coalesce(p_ends_at, ses.ends_at))), '[]'::jsonb));
end $$;
revoke all on function public.check_exam_session_conflicts(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.check_exam_session_conflicts(uuid, uuid, timestamptz, timestamptz) to service_role;

create function public.publish_exam_sessions(p_tenant_id uuid, p_term_id uuid, p_actor_user_id uuid, p_schedule_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; v_blockers jsonb := '[]'::jsonb; v_cfg jsonb; v_n integer := 0; v_batch uuid := gen_random_uuid(); v_ids uuid[] := '{}';
begin
  if not exists (select 1 from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) then raise exception 'exam term not found' using errcode = 'P0404'; end if;
  if (select status from public.exam_terms where tenant_id = p_tenant_id and id = p_term_id) = 'locked' then raise exception 'the examination term is locked' using errcode = 'P0414'; end if;
  for ses in select x.* from public.exam_sessions x join public.exam_schedules s on s.tenant_id = x.tenant_id and s.id = x.exam_schedule_id
              where x.tenant_id = p_tenant_id and s.exam_term_id = p_term_id and x.status = 'draft' and (p_schedule_id is null or s.id = p_schedule_id) order by x.id for update of x loop
    v_cfg := public.validate_exam_configuration(p_tenant_id, ses.exam_schedule_id);
    if not (v_cfg->>'valid')::boolean then
      v_blockers := v_blockers || jsonb_build_object('session_id', ses.id, 'code', 'invalid_configuration', 'details', v_cfg->'errors');
    end if;
    if not exists (select 1 from public.exam_session_candidates where tenant_id = p_tenant_id and session_id = ses.id and status = 'active') then
      v_blockers := v_blockers || jsonb_build_object('session_id', ses.id, 'code', 'no_candidates');
    end if;
    if exists (select 1 from private.exam_candidate_conflicts(p_tenant_id, ses.id, ses.starts_at, ses.ends_at)) then
      v_blockers := v_blockers || jsonb_build_object('session_id', ses.id, 'code', 'candidate_conflict');
    end if;
    v_ids := v_ids || ses.id;
  end loop;
  if cardinality(v_ids) = 0 then raise exception 'there are no draft sessions to publish' using errcode = 'P0422'; end if;
  if jsonb_array_length(v_blockers) > 0 then return jsonb_build_object('status', 'rejected', 'published', 0, 'blockers', v_blockers); end if;
  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.session_change', 'published', true);
  update public.exam_sessions set status = 'published' where tenant_id = p_tenant_id and id = any(v_ids);
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant_id, 'exams.schedule.published', 'exam_term', p_term_id::text, jsonb_build_object('sessions', v_n), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'examination.schedule.published',
    jsonb_build_object('schema_version', 1, 'exam_term_id', p_term_id, 'session_ids', to_jsonb(v_ids), 'sessions', v_n), 'examination.schedule.published:' || v_batch::text);
  return jsonb_build_object('status', 'published', 'published', v_n, 'blockers', '[]'::jsonb, 'session_ids', to_jsonb(v_ids));
end $$;
revoke all on function public.publish_exam_sessions(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_exam_sessions(uuid, uuid, uuid, uuid) to service_role;

create function public.reschedule_exam_session(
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
  if jsonb_array_length(v_conf->'candidate_conflicts') > 0 then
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
  return jsonb_build_object('status', 'applied', 'version', ses.version, 'conflicts', '{"candidate_conflicts":[]}'::jsonb);
end $$;
revoke all on function public.reschedule_exam_session(uuid, uuid, uuid, timestamptz, timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.reschedule_exam_session(uuid, uuid, uuid, timestamptz, timestamptz, text, integer) to service_role;

create function public.cancel_exam_session(p_tenant_id uuid, p_session_id uuid, p_actor_user_id uuid, p_reason text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ses public.exam_sessions%rowtype; v_was text;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'cancelling needs a reason' using errcode = '22023'; end if;
  select * into ses from public.exam_sessions where tenant_id = p_tenant_id and id = p_session_id for update;
  if not found then raise exception 'exam session not found' using errcode = 'P0404'; end if;
  if ses.status = 'cancelled' then return jsonb_build_object('status', 'cancelled', 'version', ses.version, 'replayed', true); end if;
  if ses.version <> p_expected_version then raise exception 'the session changed (now version %)', ses.version using errcode = 'P0409'; end if;
  if (select status from public.exam_terms t join public.exam_schedules s on s.tenant_id = t.tenant_id and s.exam_term_id = t.id where s.tenant_id = p_tenant_id and s.id = ses.exam_schedule_id) = 'locked' then
    raise exception 'the examination term is locked' using errcode = 'P0414';
  end if;
  if private.exam_schedule_has_marks(p_tenant_id, ses.exam_schedule_id) then raise exception 'marks already exist for this examination; it cannot be cancelled' using errcode = 'P0414'; end if;
  v_was := ses.status;
  perform set_config('exam.actor', p_actor_user_id::text, true);
  perform set_config('exam.session_change', 'cancelled', true);
  perform set_config('exam.session_reason', btrim(p_reason), true);
  update public.exam_sessions set status = 'cancelled' where id = ses.id returning version into ses.version;
  perform private.audit(p_tenant_id, 'exams.session.cancelled', 'exam_session', ses.id::text, jsonb_build_object('reason', btrim(p_reason), 'was', v_was), p_actor_user_id, 'staff');
  if v_was = 'published' then
    perform public.emit_domain_event(p_tenant_id, 'examination.schedule.changed',
      jsonb_build_object('schema_version', 1, 'session_id', ses.id, 'exam_schedule_id', ses.exam_schedule_id, 'change', 'cancelled', 'version', ses.version),
      'examination.schedule.changed:' || ses.id::text || ':' || ses.version::text);
  end if;
  return jsonb_build_object('status', 'cancelled', 'version', ses.version, 'replayed', false);
end $$;
revoke all on function public.cancel_exam_session(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.cancel_exam_session(uuid, uuid, uuid, text, integer) to service_role;
