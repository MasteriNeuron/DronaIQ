-- DronaIQ Phase 2 / 028 — Academic Intelligence: curriculum graph, explainable competency snapshots, learning-evidence pipeline,
-- educator-only gap detection, human-approved interventions, holistic observations and a teacher-approved AI grading scaffold.
--
-- Safeguards (same conventions as 021-027): tenant-scoped composite foreign keys and tenant-leading indexes, ENABLE + FORCE RLS,
-- (select auth.uid()), clients are SELECT-only, every SECURITY DEFINER function pins search_path = '' and is service_role only.
--
-- Minor-data rules enforced here:
--  * Learning gaps, interventions, evidence, teacher notes and AI grading material have NO parent or student policy at all.
--  * A parent or student can read only snapshots and observations a teacher has explicitly published (is_published_to_parent), and the
--    snapshot's explanation_json (evidence ids, internal rationale) is never granted to clients.
--  * AI grading suggestions are drafts. Nothing in this migration writes exam_marks or homework_submissions; approval records the
--    decision and the teacher's final marks on the suggestion rows only.
-- SQLSTATEs: P0404 not found, P0409 wrong state, 22023 invalid, 42501 not allowed.

-- ---------------------------------------------------------------------------
-- A. Curriculum and competency graph
-- ---------------------------------------------------------------------------
create table public.curriculum_frameworks (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  name          text not null,
  board_code    text not null,
  version_label text not null,
  is_active     boolean not null default true,
  metadata_json jsonb not null default '{}'::jsonb,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint curriculum_frameworks_unique unique (tenant_id, board_code, version_label),
  constraint curriculum_frameworks_tenant_id_id unique (tenant_id, id),
  constraint curriculum_frameworks_name check (length(btrim(name)) > 0),
  constraint curriculum_frameworks_metadata check (jsonb_typeof(metadata_json) = 'object')
);

create table public.curriculum_chapters (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  framework_id uuid not null,
  class_id     uuid not null,
  subject_id   uuid not null,
  chapter_no   smallint not null,
  title        text not null,
  title_hi     text,
  sort_order   smallint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint curriculum_chapters_no check (chapter_no > 0),
  constraint curriculum_chapters_unique unique (tenant_id, framework_id, class_id, subject_id, chapter_no),
  constraint curriculum_chapters_tenant_id_id unique (tenant_id, id),
  constraint curriculum_chapters_title check (length(btrim(title)) > 0),
  foreign key (tenant_id, framework_id) references public.curriculum_frameworks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id)     references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id)   references public.subjects (tenant_id, id) on delete restrict
);
create index curriculum_chapters_lookup_idx on public.curriculum_chapters (tenant_id, class_id, subject_id, sort_order);

create table public.curriculum_topics (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  chapter_id            uuid not null,
  topic_code            text not null,
  title                 text not null,
  title_hi              text,
  prerequisite_topic_id uuid,
  sort_order            smallint not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint curriculum_topics_code unique (tenant_id, chapter_id, topic_code),
  constraint curriculum_topics_tenant_id_id unique (tenant_id, id),
  constraint curriculum_topics_not_self check (prerequisite_topic_id is null or prerequisite_topic_id <> id),
  constraint curriculum_topics_title check (length(btrim(title)) > 0),
  foreign key (tenant_id, chapter_id) references public.curriculum_chapters (tenant_id, id) on delete cascade,
  foreign key (tenant_id, prerequisite_topic_id) references public.curriculum_topics (tenant_id, id) on delete set null (prerequisite_topic_id)
);
create index curriculum_topics_chapter_idx on public.curriculum_topics (tenant_id, chapter_id, sort_order);
create index curriculum_topics_prereq_idx on public.curriculum_topics (tenant_id, prerequisite_topic_id);

-- A prerequisite chain may never loop back on itself.
create function private.acad_topic_cycle_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_cur uuid := new.prerequisite_topic_id; v_depth integer := 0;
begin
  while v_cur is not null loop
    if v_cur = new.id then raise exception 'prerequisite chain would loop back to the topic itself' using errcode = '22023'; end if;
    v_depth := v_depth + 1;
    if v_depth > 100 then raise exception 'prerequisite chain is too deep' using errcode = '22023'; end if;
    select t.prerequisite_topic_id into v_cur from public.curriculum_topics t where t.tenant_id = new.tenant_id and t.id = v_cur;
  end loop;
  return new;
end $$;
revoke all on function private.acad_topic_cycle_guard() from public, anon, authenticated;
create trigger curriculum_topics_cycle_guard before insert or update of prerequisite_topic_id on public.curriculum_topics
  for each row execute function private.acad_topic_cycle_guard();

create table public.competencies (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  framework_id           uuid not null,
  class_id               uuid not null,
  subject_id             uuid not null,
  topic_id               uuid,
  code                   text not null,
  title                  text not null,
  title_hi               text,
  description            text,
  domain                 text not null default 'academic',
  bloom_level            text not null default 'understand',
  descriptor_levels_json jsonb not null,
  version                smallint not null default 1,
  is_active              boolean not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint competencies_code unique (tenant_id, framework_id, code),
  constraint competencies_tenant_id_id unique (tenant_id, id),
  constraint competencies_domain check (domain in ('academic', 'cognitive', 'social_emotional', 'physical', 'creative_cultural')),
  constraint competencies_bloom check (bloom_level in ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')),
  constraint competencies_levels_array check (jsonb_typeof(descriptor_levels_json) = 'array' and jsonb_array_length(descriptor_levels_json) between 2 and 10),
  constraint competencies_title check (length(btrim(title)) > 0),
  foreign key (tenant_id, framework_id) references public.curriculum_frameworks (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id)     references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id)   references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, topic_id)     references public.curriculum_topics (tenant_id, id) on delete set null (topic_id)
);
create index competencies_scope_idx on public.competencies (tenant_id, class_id, subject_id, is_active);
create index competencies_topic_idx on public.competencies (tenant_id, topic_id);

create table public.assessment_competency_mappings (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  source_type   text not null,
  source_id     uuid not null,
  question_ref  text not null default 'overall',
  competency_id uuid not null,
  weight        numeric(4,2) not null default 1.0,
  difficulty    text not null default 'medium',
  max_marks     numeric(6,2),
  created_at    timestamptz not null default now(),
  constraint assessment_competency_mappings_source check (source_type in ('exam_schedule', 'homework_assignment', 'quiz', 'class_activity')),
  constraint assessment_competency_mappings_weight check (weight > 0),
  constraint assessment_competency_mappings_difficulty check (difficulty in ('easy', 'medium', 'hard')),
  constraint assessment_competency_mappings_max_marks check (max_marks is null or max_marks > 0),
  constraint assessment_competency_mappings_unique unique (tenant_id, source_type, source_id, question_ref, competency_id),
  foreign key (tenant_id, competency_id) references public.competencies (tenant_id, id) on delete cascade
);
create index assessment_competency_mappings_source_idx on public.assessment_competency_mappings (tenant_id, source_type, source_id);
create index assessment_competency_mappings_competency_idx on public.assessment_competency_mappings (tenant_id, competency_id);

-- ---------------------------------------------------------------------------
-- B. Evidence and explainable snapshots
-- ---------------------------------------------------------------------------
create table public.student_competency_evidence (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  student_id          uuid not null,
  section_id          uuid not null,
  competency_id       uuid not null,
  evidence_type       text not null,
  source_id           uuid,
  score_pct           numeric(5,2),
  descriptor_level    text,
  reliability_weight  numeric(4,2) not null default 1.0,
  observed_at         timestamptz not null default now(),
  notes               text,
  recorded_by         uuid,
  created_at          timestamptz not null default now(),
  constraint student_competency_evidence_type check (evidence_type in ('exam', 'homework', 'quiz', 'class_activity', 'teacher_observation', 'self_reflection', 'peer_feedback', 'parent_feedback')),
  constraint student_competency_evidence_score check (score_pct is null or (score_pct >= 0 and score_pct <= 100)),
  constraint student_competency_evidence_weight check (reliability_weight > 0 and reliability_weight <= 5.0),
  constraint student_competency_evidence_has_signal check (score_pct is not null or descriptor_level is not null),
  constraint student_competency_evidence_notes_len check (notes is null or length(notes) <= 2000),
  constraint student_competency_evidence_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, competency_id)       references public.competencies (tenant_id, id) on delete cascade
);
create index student_competency_evidence_student_idx on public.student_competency_evidence (tenant_id, academic_session_id, student_id, competency_id, observed_at desc);
create index student_competency_evidence_section_idx on public.student_competency_evidence (tenant_id, academic_session_id, section_id, competency_id);

create table public.competency_progress_snapshots (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  academic_session_id   uuid not null,
  student_id            uuid not null,
  section_id            uuid not null,
  competency_id         uuid not null,
  estimated_mastery_pct numeric(5,2) not null,
  status                text not null,
  confidence            text not null,
  evidence_count        integer not null default 0,
  algorithm_version     text not null default 'v1_recency_weighted',
  explanation_json      jsonb not null,
  is_published_to_parent boolean not null default false,
  calculated_at         timestamptz not null default now(),
  constraint competency_progress_snapshots_unique unique (tenant_id, academic_session_id, student_id, competency_id),
  constraint competency_progress_snapshots_mastery check (estimated_mastery_pct >= 0 and estimated_mastery_pct <= 100),
  constraint competency_progress_snapshots_status check (status in ('needs_support', 'developing', 'secure', 'exemplary')),
  constraint competency_progress_snapshots_confidence check (confidence in ('low', 'medium', 'high')),
  constraint competency_progress_snapshots_count check (evidence_count >= 0),
  -- A single piece of evidence can never justify "high" confidence.
  constraint competency_progress_snapshots_high_needs_evidence check (confidence <> 'high' or evidence_count >= 4),
  constraint competency_progress_snapshots_explanation check (jsonb_typeof(explanation_json) = 'object'),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, competency_id)       references public.competencies (tenant_id, id) on delete cascade
);
create index competency_progress_snapshots_section_idx on public.competency_progress_snapshots (tenant_id, academic_session_id, section_id, competency_id);
create index competency_progress_snapshots_student_idx on public.competency_progress_snapshots (tenant_id, student_id, is_published_to_parent);

-- ---------------------------------------------------------------------------
-- C. Holistic observations
-- ---------------------------------------------------------------------------
create table public.holistic_observations (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  academic_session_id    uuid not null,
  student_id             uuid not null,
  section_id             uuid not null,
  competency_id          uuid,
  domain                 text not null,
  voice                  text not null,
  descriptor_level       text not null,
  observation_text       text not null,
  is_published_to_parent boolean not null default false,
  recorded_by            uuid not null,
  observed_at            timestamptz not null default now(),
  created_at             timestamptz not null default now(),
  constraint holistic_observations_domain check (domain in ('academic', 'cognitive', 'social_emotional', 'physical', 'creative_cultural')),
  constraint holistic_observations_voice check (voice in ('teacher', 'self', 'peer', 'parent')),
  constraint holistic_observations_text check (length(btrim(observation_text)) between 1 and 2000),
  constraint holistic_observations_level check (length(btrim(descriptor_level)) between 1 and 60),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, competency_id)       references public.competencies (tenant_id, id) on delete set null (competency_id)
);
create index holistic_observations_student_idx on public.holistic_observations (tenant_id, academic_session_id, student_id, domain, observed_at desc);

-- ---------------------------------------------------------------------------
-- D. Gap detection and interventions (educator-only)
-- ---------------------------------------------------------------------------
create table public.learning_gap_detections (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  academic_session_id    uuid not null,
  section_id             uuid not null,
  student_id             uuid,
  competency_id          uuid not null,
  scope                  text not null,
  gap_type               text not null,
  severity               text not null,
  affected_student_count integer not null default 1,
  evidence_summary_json  jsonb not null,
  status                 text not null default 'open',
  detected_at            timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint learning_gap_detections_scope check (scope in ('student', 'section')),
  constraint learning_gap_detections_scope_student check ((scope = 'student' and student_id is not null) or (scope = 'section' and student_id is null)),
  constraint learning_gap_detections_type check (gap_type in ('concept_gap', 'prerequisite_gap', 'assessment_mismatch', 'recurring_struggle')),
  constraint learning_gap_detections_severity check (severity in ('watch', 'moderate', 'priority')),
  constraint learning_gap_detections_count check (affected_student_count >= 1),
  constraint learning_gap_detections_status check (status in ('open', 'acknowledged', 'in_intervention', 'resolved', 'dismissed')),
  constraint learning_gap_detections_summary check (jsonb_typeof(evidence_summary_json) = 'object'),
  constraint learning_gap_detections_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, competency_id)       references public.competencies (tenant_id, id) on delete cascade
);
create index learning_gap_detections_section_idx on public.learning_gap_detections (tenant_id, academic_session_id, section_id, status);
create unique index learning_gap_student_active_key on public.learning_gap_detections (tenant_id, academic_session_id, student_id, competency_id)
  where scope = 'student' and status in ('open', 'acknowledged', 'in_intervention');
create unique index learning_gap_section_active_key on public.learning_gap_detections (tenant_id, academic_session_id, section_id, competency_id)
  where scope = 'section' and status in ('open', 'acknowledged', 'in_intervention');

create table public.academic_interventions (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  academic_session_id     uuid not null,
  section_id              uuid not null,
  competency_id           uuid not null,
  gap_detection_id        uuid,
  student_ids             uuid[] not null,
  intervention_type       text not null,
  title                   text not null,
  action_plan             text not null,
  status                  text not null default 'recommended',
  recommended_by_system   boolean not null default false,
  approved_by_staff_id    uuid,
  approved_by_user_id     uuid,
  baseline_mastery_pct    numeric(5,2),
  post_mastery_pct        numeric(5,2),
  outcome_summary         text,
  due_on                  date,
  completed_at            timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint academic_interventions_students check (cardinality(student_ids) between 1 and 60),
  constraint academic_interventions_type check (intervention_type in ('targeted_worksheet', 'revision_session', 'small_group', 'one_on_one', 'peer_pairing', 'parent_sync')),
  constraint academic_interventions_status check (status in ('recommended', 'approved', 'in_progress', 'completed', 'dismissed')),
  constraint academic_interventions_title check (length(btrim(title)) between 1 and 200),
  constraint academic_interventions_plan check (length(btrim(action_plan)) between 1 and 4000),
  constraint academic_interventions_baseline check (baseline_mastery_pct is null or (baseline_mastery_pct >= 0 and baseline_mastery_pct <= 100)),
  constraint academic_interventions_post check (post_mastery_pct is null or (post_mastery_pct >= 0 and post_mastery_pct <= 100)),
  -- A system recommendation is a draft until a person approves it.
  constraint academic_interventions_human_approval check (not recommended_by_system or status in ('recommended', 'dismissed') or approved_by_user_id is not null),
  constraint academic_interventions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, competency_id)       references public.competencies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, gap_detection_id)    references public.learning_gap_detections (tenant_id, id) on delete set null (gap_detection_id),
  foreign key (tenant_id, approved_by_staff_id) references public.staff_profiles (tenant_id, id) on delete set null (approved_by_staff_id)
);
create index academic_interventions_section_idx on public.academic_interventions (tenant_id, academic_session_id, section_id, status);
create index academic_interventions_gap_idx on public.academic_interventions (tenant_id, gap_detection_id);

-- ---------------------------------------------------------------------------
-- E. AI grading scaffold (drafts only)
-- ---------------------------------------------------------------------------
create table public.ai_grading_jobs (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  academic_session_id     uuid not null,
  exam_schedule_id        uuid,
  homework_assignment_id  uuid,
  section_id              uuid not null,
  student_id              uuid not null,
  submission_storage_key  text not null,
  rubric_json             jsonb not null,
  status                  text not null default 'queued',
  provider_name           text,
  error_message           text,
  created_by              uuid not null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint ai_grading_jobs_one_source check (num_nonnulls(exam_schedule_id, homework_assignment_id) = 1),
  constraint ai_grading_jobs_status check (status in ('queued', 'processing', 'suggestions_ready', 'approved', 'rejected', 'failed')),
  constraint ai_grading_jobs_rubric check (jsonb_typeof(rubric_json) in ('object', 'array')),
  constraint ai_grading_jobs_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id)   references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, exam_schedule_id)      references public.exam_schedules (tenant_id, id) on delete restrict,
  foreign key (tenant_id, homework_assignment_id) references public.homework_assignments (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)            references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)            references public.students (tenant_id, id) on delete cascade
);
create index ai_grading_jobs_section_idx on public.ai_grading_jobs (tenant_id, academic_session_id, section_id, status);
create index ai_grading_jobs_student_idx on public.ai_grading_jobs (tenant_id, student_id, created_at desc);

-- The stored submission is an internal object key: no URL, no absolute path, no traversal.
create function private.acad_grading_job_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.submission_storage_key ~ '^[a-zA-Z][a-zA-Z0-9+.-]*:' or new.submission_storage_key ~ '^[/\\]' or new.submission_storage_key like '%..%'
     or new.submission_storage_key ~ '[\\\x00-\x1f]' or length(new.submission_storage_key) not between 3 and 500 then
    raise exception 'submission_storage_key must be an internal object key' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.acad_grading_job_guard() from public, anon, authenticated;
create trigger ai_grading_jobs_guard before insert or update of submission_storage_key on public.ai_grading_jobs
  for each row execute function private.acad_grading_job_guard();

create table public.ai_grading_suggestions (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  grading_job_id         uuid not null,
  question_ref           text not null,
  extracted_text         text,
  suggested_marks        numeric(6,2) not null,
  max_marks              numeric(6,2) not null,
  confidence             numeric(4,3),
  is_uncertain           boolean not null default false,
  suggested_feedback     text,
  rubric_breakdown_json  jsonb not null default '[]'::jsonb,
  final_marks            numeric(6,2),
  final_feedback         text,
  created_at             timestamptz not null default now(),
  constraint ai_grading_suggestions_suggested check (suggested_marks >= 0 and suggested_marks <= max_marks),
  constraint ai_grading_suggestions_max check (max_marks > 0),
  constraint ai_grading_suggestions_final check (final_marks is null or (final_marks >= 0 and final_marks <= max_marks)),
  constraint ai_grading_suggestions_confidence check (confidence is null or (confidence >= 0 and confidence <= 1)),
  constraint ai_grading_suggestions_breakdown check (jsonb_typeof(rubric_breakdown_json) = 'array'),
  constraint ai_grading_suggestions_question unique (tenant_id, grading_job_id, question_ref),
  foreign key (tenant_id, grading_job_id) references public.ai_grading_jobs (tenant_id, id) on delete cascade
);
create index ai_grading_suggestions_job_idx on public.ai_grading_suggestions (tenant_id, grading_job_id);

create table public.teacher_approval_records (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  grading_job_id       uuid not null,
  approved_by_staff_id uuid not null,
  decision             text not null,
  total_suggested_marks numeric(6,2),
  total_final_marks    numeric(6,2),
  review_note          text,
  approved_at          timestamptz not null default now(),
  constraint teacher_approval_records_decision check (decision in ('approved', 'approved_with_edits', 'rejected')),
  constraint teacher_approval_records_one_per_job unique (tenant_id, grading_job_id),
  foreign key (tenant_id, grading_job_id)       references public.ai_grading_jobs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, approved_by_staff_id) references public.staff_profiles (tenant_id, id) on delete restrict
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
create function private.acad_section_ok(p_tenant_id uuid, p_user_id uuid, p_role text, p_section_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_role in ('super_admin', 'principal', 'admin_staff') then exists (select 1 from public.sections s where s.tenant_id = p_tenant_id and s.id = p_section_id)
    when p_role = 'teacher' then exists (
      select 1 from public.teacher_assignments ta
        join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
        join public.academic_sessions a on a.tenant_id = ta.tenant_id and a.id = ta.academic_session_id and a.is_active
       where ta.tenant_id = p_tenant_id and ta.section_id = p_section_id and sp.user_id = p_user_id)
    else false end;
$$;
revoke all on function private.acad_section_ok(uuid, uuid, text, uuid) from public, anon, authenticated;

create function private.acad_staff_reads(p_tenant_id uuid, p_section_id uuid, p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.member_role_in(p_tenant_id, array['super_admin', 'principal', 'admin_staff']) or private.teaches_section(p_tenant_id, p_section_id, p_session_id);
$$;
revoke all on function private.acad_staff_reads(uuid, uuid, uuid) from public, anon;
grant execute on function private.acad_staff_reads(uuid, uuid, uuid) to authenticated, service_role;

create function private.acad_can_read_job(p_tenant_id uuid, p_job_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.ai_grading_jobs j where j.tenant_id = p_tenant_id and j.id = p_job_id
                   and private.acad_staff_reads(j.tenant_id, j.section_id, j.academic_session_id));
$$;
revoke all on function private.acad_can_read_job(uuid, uuid) from public, anon;
grant execute on function private.acad_can_read_job(uuid, uuid) to authenticated, service_role;

alter table public.curriculum_frameworks          enable row level security;
alter table public.curriculum_frameworks          force  row level security;
alter table public.curriculum_chapters            enable row level security;
alter table public.curriculum_chapters            force  row level security;
alter table public.curriculum_topics              enable row level security;
alter table public.curriculum_topics              force  row level security;
alter table public.competencies                   enable row level security;
alter table public.competencies                   force  row level security;
alter table public.assessment_competency_mappings enable row level security;
alter table public.assessment_competency_mappings force  row level security;
alter table public.student_competency_evidence   enable row level security;
alter table public.student_competency_evidence   force  row level security;
alter table public.competency_progress_snapshots enable row level security;
alter table public.competency_progress_snapshots force  row level security;
alter table public.holistic_observations         enable row level security;
alter table public.holistic_observations         force  row level security;
alter table public.learning_gap_detections       enable row level security;
alter table public.learning_gap_detections       force  row level security;
alter table public.academic_interventions        enable row level security;
alter table public.academic_interventions        force  row level security;
alter table public.ai_grading_jobs               enable row level security;
alter table public.ai_grading_jobs               force  row level security;
alter table public.ai_grading_suggestions        enable row level security;
alter table public.ai_grading_suggestions        force  row level security;
alter table public.teacher_approval_records      enable row level security;
alter table public.teacher_approval_records      force  row level security;

revoke all on public.curriculum_frameworks, public.curriculum_chapters, public.curriculum_topics, public.competencies, public.assessment_competency_mappings,
              public.student_competency_evidence, public.competency_progress_snapshots, public.holistic_observations, public.learning_gap_detections,
              public.academic_interventions, public.ai_grading_jobs, public.ai_grading_suggestions, public.teacher_approval_records from public, anon, authenticated;
grant select on public.curriculum_frameworks, public.curriculum_chapters, public.curriculum_topics, public.competencies, public.assessment_competency_mappings,
                public.student_competency_evidence, public.holistic_observations, public.learning_gap_detections, public.academic_interventions,
                public.ai_grading_jobs, public.ai_grading_suggestions, public.teacher_approval_records to authenticated;
-- The internal explanation (evidence ids and rationale) is for the API's staff view only.
grant select (id, tenant_id, academic_session_id, student_id, section_id, competency_id, estimated_mastery_pct, status, confidence, evidence_count,
              algorithm_version, is_published_to_parent, calculated_at) on public.competency_progress_snapshots to authenticated;
grant select, insert, update, delete on public.curriculum_frameworks, public.curriculum_chapters, public.curriculum_topics, public.competencies, public.assessment_competency_mappings,
                                         public.student_competency_evidence, public.competency_progress_snapshots, public.holistic_observations, public.learning_gap_detections,
                                         public.academic_interventions, public.ai_grading_jobs, public.ai_grading_suggestions, public.teacher_approval_records to service_role;

-- Curriculum structure is not sensitive: every member of the school can read it.
create policy curriculum_frameworks_select on public.curriculum_frameworks for select to authenticated using (private.is_tenant_member(tenant_id));
create policy curriculum_chapters_select on public.curriculum_chapters for select to authenticated using (private.is_tenant_member(tenant_id));
create policy curriculum_topics_select on public.curriculum_topics for select to authenticated using (private.is_tenant_member(tenant_id));
create policy competencies_select on public.competencies for select to authenticated using (private.is_tenant_member(tenant_id));
create policy assessment_mappings_select_staff on public.assessment_competency_mappings for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'teacher']));

-- Educator-only material: no parent or student policy exists on any of these tables.
create policy student_evidence_select_staff on public.student_competency_evidence for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy learning_gaps_select_staff on public.learning_gap_detections for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy interventions_select_staff on public.academic_interventions for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy ai_grading_jobs_select_staff on public.ai_grading_jobs for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy ai_grading_suggestions_select_staff on public.ai_grading_suggestions for select to authenticated
  using (private.acad_can_read_job(tenant_id, grading_job_id));
create policy teacher_approvals_select_staff on public.teacher_approval_records for select to authenticated
  using (private.acad_can_read_job(tenant_id, grading_job_id));

-- Snapshots and observations: staff always; a family only after a teacher has published them.
create policy snapshots_select_staff on public.competency_progress_snapshots for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy snapshots_select_parent on public.competency_progress_snapshots for select to authenticated
  using (is_published_to_parent and private.is_guardian_of(tenant_id, student_id));
create policy snapshots_select_self on public.competency_progress_snapshots for select to authenticated
  using (is_published_to_parent and private.member_role_in(tenant_id, array['student'])
         and exists (select 1 from public.students s where s.tenant_id = competency_progress_snapshots.tenant_id and s.id = competency_progress_snapshots.student_id and s.user_id = (select auth.uid())));

create policy observations_select_staff on public.holistic_observations for select to authenticated
  using (private.acad_staff_reads(tenant_id, section_id, academic_session_id));
create policy observations_select_parent on public.holistic_observations for select to authenticated
  using (is_published_to_parent and private.is_guardian_of(tenant_id, student_id));
create policy observations_select_self on public.holistic_observations for select to authenticated
  using (is_published_to_parent and private.member_role_in(tenant_id, array['student'])
         and exists (select 1 from public.students s where s.tenant_id = holistic_observations.tenant_id and s.id = holistic_observations.student_id and s.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- RPCs: curriculum
-- ---------------------------------------------------------------------------
create function public.acad_curriculum_upsert(p_tenant_id uuid, p_actor uuid, p_kind text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_data->>'id', '')::uuid; v_row jsonb; v_event text;
begin
  if p_kind = 'framework' then
    if v_id is not null then
      update public.curriculum_frameworks f set name = coalesce(p_data->>'name', f.name), is_active = coalesce((p_data->>'is_active')::boolean, f.is_active),
             metadata_json = coalesce(p_data->'metadata_json', f.metadata_json), updated_at = now()
       where f.id = v_id and f.tenant_id = p_tenant_id returning to_jsonb(f.*) into v_row;
    else
      insert into public.curriculum_frameworks (tenant_id, name, board_code, version_label, metadata_json, created_by)
      values (p_tenant_id, p_data->>'name', p_data->>'board_code', p_data->>'version_label', coalesce(p_data->'metadata_json', '{}'::jsonb), p_actor)
      returning to_jsonb(curriculum_frameworks.*) into v_row;
    end if;
  elsif p_kind = 'chapter' then
    if v_id is not null then
      update public.curriculum_chapters c set title = coalesce(p_data->>'title', c.title), title_hi = case when p_data ? 'title_hi' then p_data->>'title_hi' else c.title_hi end,
             sort_order = coalesce((p_data->>'sort_order')::smallint, c.sort_order), updated_at = now()
       where c.id = v_id and c.tenant_id = p_tenant_id returning to_jsonb(c.*) into v_row;
    else
      insert into public.curriculum_chapters (tenant_id, framework_id, class_id, subject_id, chapter_no, title, title_hi, sort_order)
      values (p_tenant_id, (p_data->>'framework_id')::uuid, (p_data->>'class_id')::uuid, (p_data->>'subject_id')::uuid, (p_data->>'chapter_no')::smallint,
              p_data->>'title', p_data->>'title_hi', coalesce((p_data->>'sort_order')::smallint, 0)) returning to_jsonb(curriculum_chapters.*) into v_row;
    end if;
  elsif p_kind = 'topic' then
    if v_id is not null then
      update public.curriculum_topics t set title = coalesce(p_data->>'title', t.title), title_hi = case when p_data ? 'title_hi' then p_data->>'title_hi' else t.title_hi end,
             prerequisite_topic_id = case when p_data ? 'prerequisite_topic_id' then nullif(p_data->>'prerequisite_topic_id', '')::uuid else t.prerequisite_topic_id end,
             sort_order = coalesce((p_data->>'sort_order')::smallint, t.sort_order), updated_at = now()
       where t.id = v_id and t.tenant_id = p_tenant_id returning to_jsonb(t.*) into v_row;
    else
      insert into public.curriculum_topics (tenant_id, chapter_id, topic_code, title, title_hi, prerequisite_topic_id, sort_order)
      values (p_tenant_id, (p_data->>'chapter_id')::uuid, p_data->>'topic_code', p_data->>'title', p_data->>'title_hi', nullif(p_data->>'prerequisite_topic_id', '')::uuid,
              coalesce((p_data->>'sort_order')::smallint, 0)) returning to_jsonb(curriculum_topics.*) into v_row;
    end if;
  elsif p_kind = 'competency' then
    if v_id is not null then
      update public.competencies c set title = coalesce(p_data->>'title', c.title), title_hi = case when p_data ? 'title_hi' then p_data->>'title_hi' else c.title_hi end,
             description = case when p_data ? 'description' then p_data->>'description' else c.description end,
             descriptor_levels_json = coalesce(p_data->'descriptor_levels_json', c.descriptor_levels_json),
             version = case when p_data ? 'descriptor_levels_json' then c.version + 1 else c.version end,
             is_active = coalesce((p_data->>'is_active')::boolean, c.is_active), updated_at = now()
       where c.id = v_id and c.tenant_id = p_tenant_id returning to_jsonb(c.*) into v_row;
    else
      insert into public.competencies (tenant_id, framework_id, class_id, subject_id, topic_id, code, title, title_hi, description, domain, bloom_level, descriptor_levels_json)
      values (p_tenant_id, (p_data->>'framework_id')::uuid, (p_data->>'class_id')::uuid, (p_data->>'subject_id')::uuid, nullif(p_data->>'topic_id', '')::uuid,
              p_data->>'code', p_data->>'title', p_data->>'title_hi', p_data->>'description', coalesce(p_data->>'domain', 'academic'), coalesce(p_data->>'bloom_level', 'understand'),
              p_data->'descriptor_levels_json') returning to_jsonb(competencies.*) into v_row;
    end if;
  elsif p_kind = 'mapping' then
    if p_data->>'source_type' = 'exam_schedule' then perform 1 from public.exam_schedules where id = (p_data->>'source_id')::uuid and tenant_id = p_tenant_id;
    elsif p_data->>'source_type' = 'homework_assignment' then perform 1 from public.homework_assignments where id = (p_data->>'source_id')::uuid and tenant_id = p_tenant_id;
    else perform 1; end if;
    if not found then raise exception 'assessment source not found' using errcode = 'P0404'; end if;
    insert into public.assessment_competency_mappings (tenant_id, source_type, source_id, question_ref, competency_id, weight, difficulty, max_marks)
    values (p_tenant_id, p_data->>'source_type', (p_data->>'source_id')::uuid, coalesce(p_data->>'question_ref', 'overall'), (p_data->>'competency_id')::uuid,
            coalesce((p_data->>'weight')::numeric, 1.0), coalesce(p_data->>'difficulty', 'medium'), nullif(p_data->>'max_marks', '')::numeric)
    on conflict (tenant_id, source_type, source_id, question_ref, competency_id) do update
      set weight = excluded.weight, difficulty = excluded.difficulty, max_marks = excluded.max_marks
    returning to_jsonb(assessment_competency_mappings.*) into v_row;
  else
    raise exception 'unknown curriculum kind %', p_kind using errcode = '22023';
  end if;
  if v_row is null then raise exception '% not found', p_kind using errcode = 'P0404'; end if;
  v_event := 'academic.' || p_kind || case when v_id is null then '.created' else '.updated' end;
  perform private.audit(p_tenant_id, v_event, 'academic_' || p_kind, v_row->>'id', '{}'::jsonb, p_actor, 'staff');
  return v_row;
end $$;

create function public.acad_curriculum_list(p_tenant_id uuid, p_kind text, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_lim integer := greatest(least(coalesce(p_limit, 100), 500), 1); v_off integer := greatest(coalesce(p_offset, 0), 0); v_items jsonb; v_total bigint;
begin
  if p_kind = 'framework' then
    select count(*) into v_total from public.curriculum_frameworks where tenant_id = p_tenant_id;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.curriculum_frameworks where tenant_id = p_tenant_id order by name, version_label limit v_lim offset v_off) x;
  elsif p_kind = 'chapter' then
    select count(*) into v_total from public.curriculum_chapters c where c.tenant_id = p_tenant_id and (not f ? 'framework_id' or c.framework_id = (f->>'framework_id')::uuid)
       and (not f ? 'class_id' or c.class_id = (f->>'class_id')::uuid) and (not f ? 'subject_id' or c.subject_id = (f->>'subject_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select c.* from public.curriculum_chapters c where c.tenant_id = p_tenant_id and (not f ? 'framework_id' or c.framework_id = (f->>'framework_id')::uuid)
       and (not f ? 'class_id' or c.class_id = (f->>'class_id')::uuid) and (not f ? 'subject_id' or c.subject_id = (f->>'subject_id')::uuid) order by c.sort_order, c.chapter_no limit v_lim offset v_off) x;
  elsif p_kind = 'topic' then
    select count(*) into v_total from public.curriculum_topics t where t.tenant_id = p_tenant_id and (not f ? 'chapter_id' or t.chapter_id = (f->>'chapter_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select t.* from public.curriculum_topics t where t.tenant_id = p_tenant_id and (not f ? 'chapter_id' or t.chapter_id = (f->>'chapter_id')::uuid) order by t.sort_order, t.topic_code limit v_lim offset v_off) x;
  elsif p_kind = 'competency' then
    select count(*) into v_total from public.competencies c where c.tenant_id = p_tenant_id and (not f ? 'class_id' or c.class_id = (f->>'class_id')::uuid)
       and (not f ? 'subject_id' or c.subject_id = (f->>'subject_id')::uuid) and (not f ? 'topic_id' or c.topic_id = (f->>'topic_id')::uuid) and (not f ? 'framework_id' or c.framework_id = (f->>'framework_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select c.* from public.competencies c where c.tenant_id = p_tenant_id and (not f ? 'class_id' or c.class_id = (f->>'class_id')::uuid)
       and (not f ? 'subject_id' or c.subject_id = (f->>'subject_id')::uuid) and (not f ? 'topic_id' or c.topic_id = (f->>'topic_id')::uuid) and (not f ? 'framework_id' or c.framework_id = (f->>'framework_id')::uuid)
       order by c.code limit v_lim offset v_off) x;
  else
    raise exception 'unknown curriculum kind %', p_kind using errcode = '22023';
  end if;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: evidence pipeline
-- ---------------------------------------------------------------------------
-- Everything the pure engines need to recalculate one student's snapshot and the section's gaps.
create function public.acad_gap_context(p_tenant_id uuid, p_actor uuid, p_role text, p_session_id uuid, p_section_id uuid, p_student_id uuid, p_competency_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare comp public.competencies%rowtype; v_prereq_topic uuid;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, p_section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  select * into comp from public.competencies where id = p_competency_id and tenant_id = p_tenant_id;
  if not found then raise exception 'competency not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = p_student_id and e.section_id = p_section_id
                    and e.academic_session_id = p_session_id and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'student is not enrolled in this section for this session' using errcode = 'P0415';
  end if;
  select t.prerequisite_topic_id into v_prereq_topic from public.curriculum_topics t where t.tenant_id = p_tenant_id and t.id = comp.topic_id;
  return jsonb_build_object(
    'competency', jsonb_build_object('id', comp.id, 'code', comp.code, 'title', comp.title, 'topic_id', comp.topic_id, 'class_id', comp.class_id, 'subject_id', comp.subject_id, 'descriptor_levels_json', comp.descriptor_levels_json),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.observed_at) from (
        select id, evidence_type, score_pct, descriptor_level, reliability_weight, observed_at from public.student_competency_evidence
         where tenant_id = p_tenant_id and academic_session_id = p_session_id and student_id = p_student_id and competency_id = p_competency_id
         order by observed_at desc limit 200) e), '[]'::jsonb),
    'section_snapshots', coalesce((select jsonb_agg(jsonb_build_object('student_id', s.student_id, 'mastery_pct', s.estimated_mastery_pct, 'status', s.status))
        from public.competency_progress_snapshots s where s.tenant_id = p_tenant_id and s.academic_session_id = p_session_id and s.section_id = p_section_id and s.competency_id = p_competency_id), '[]'::jsonb),
    'roster_count', (select count(*) from public.student_enrollments e where e.tenant_id = p_tenant_id and e.section_id = p_section_id and e.academic_session_id = p_session_id and e.enrollment_status not in ('transferred', 'withdrawn')),
    'prerequisite_topic_id', v_prereq_topic,
    'prerequisite_by_student', coalesce((select jsonb_object_agg(x.student_id::text, x.pct) from (
        select s.student_id, round(avg(s.estimated_mastery_pct), 2) as pct from public.competency_progress_snapshots s
          join public.competencies pc on pc.tenant_id = s.tenant_id and pc.id = s.competency_id and pc.topic_id = v_prereq_topic
         where s.tenant_id = p_tenant_id and s.academic_session_id = p_session_id and s.section_id = p_section_id group by s.student_id) x), '{}'::jsonb),
    'previous_resolved_gaps', (select count(*) from public.learning_gap_detections g where g.tenant_id = p_tenant_id and g.academic_session_id = p_session_id and g.student_id = p_student_id
                                 and g.competency_id = p_competency_id and g.status = 'resolved'));
end $$;

-- Atomic: the evidence row, the recalculated snapshot and the gap changes land together or not at all.
create function public.acad_commit_evidence(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sess uuid := (p_data->>'academic_session_id')::uuid; v_sec uuid := (p_data->>'section_id')::uuid;
  v_stu uuid := (p_data->>'student_id')::uuid; v_comp uuid := (p_data->>'competency_id')::uuid;
  ev jsonb := p_data->'evidence'; sn jsonb := p_data->'snapshot'; v_evidence uuid; v_snapshot jsonb; v_gap jsonb; v_gaps jsonb := '[]'::jsonb;
  g jsonb; v_existing uuid;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_sec) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if not exists (select 1 from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = v_stu and e.section_id = v_sec
                    and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'student is not enrolled in this section for this session' using errcode = 'P0415';
  end if;
  insert into public.student_competency_evidence (tenant_id, academic_session_id, student_id, section_id, competency_id, evidence_type, source_id, score_pct,
                                                  descriptor_level, reliability_weight, observed_at, notes, recorded_by)
  values (p_tenant_id, v_sess, v_stu, v_sec, v_comp, ev->>'evidence_type', nullif(ev->>'source_id', '')::uuid, nullif(ev->>'score_pct', '')::numeric, nullif(ev->>'descriptor_level', ''),
          coalesce((ev->>'reliability_weight')::numeric, 1.0), coalesce((ev->>'observed_at')::timestamptz, now()), ev->>'notes', p_actor)
  returning id into v_evidence;

  insert into public.competency_progress_snapshots (tenant_id, academic_session_id, student_id, section_id, competency_id, estimated_mastery_pct, status, confidence,
                                                    evidence_count, algorithm_version, explanation_json, calculated_at)
  values (p_tenant_id, v_sess, v_stu, v_sec, v_comp, (sn->>'estimated_mastery_pct')::numeric, sn->>'status', sn->>'confidence', (sn->>'evidence_count')::int,
          coalesce(sn->>'algorithm_version', 'v1_recency_weighted'), sn->'explanation_json', now())
  on conflict (tenant_id, academic_session_id, student_id, competency_id) do update
    set estimated_mastery_pct = excluded.estimated_mastery_pct, status = excluded.status, confidence = excluded.confidence, evidence_count = excluded.evidence_count,
        algorithm_version = excluded.algorithm_version, explanation_json = excluded.explanation_json, section_id = excluded.section_id, calculated_at = now()
  returning to_jsonb(competency_progress_snapshots.*) - 'explanation_json' into v_snapshot;

  -- student-level gap
  g := p_data->'student_gap';
  select id into v_existing from public.learning_gap_detections where tenant_id = p_tenant_id and academic_session_id = v_sess and student_id = v_stu and competency_id = v_comp
     and scope = 'student' and status in ('open', 'acknowledged', 'in_intervention');
  if g is not null and jsonb_typeof(g) = 'object' then
    if v_existing is null then
      insert into public.learning_gap_detections (tenant_id, academic_session_id, section_id, student_id, competency_id, scope, gap_type, severity, evidence_summary_json)
      values (p_tenant_id, v_sess, v_sec, v_stu, v_comp, 'student', g->>'gap_type', g->>'severity', coalesce(g->'evidence_summary_json', '{}'::jsonb)) returning to_jsonb(learning_gap_detections.*) into v_gap;
    else
      update public.learning_gap_detections set gap_type = g->>'gap_type', severity = g->>'severity', evidence_summary_json = coalesce(g->'evidence_summary_json', '{}'::jsonb), updated_at = now()
       where id = v_existing returning to_jsonb(learning_gap_detections.*) into v_gap;
    end if;
    v_gaps := v_gaps || jsonb_build_array(v_gap);
  elsif v_existing is not null then
    -- recovered: close a gap nobody has started working on (one in an intervention is closed by that intervention's outcome)
    update public.learning_gap_detections set status = 'resolved', updated_at = now() where id = v_existing and status in ('open', 'acknowledged');
  end if;

  -- section-level gap
  g := p_data->'section_gap';
  select id into v_existing from public.learning_gap_detections where tenant_id = p_tenant_id and academic_session_id = v_sess and section_id = v_sec and competency_id = v_comp
     and scope = 'section' and status in ('open', 'acknowledged', 'in_intervention');
  if g is not null and jsonb_typeof(g) = 'object' then
    if v_existing is null then
      insert into public.learning_gap_detections (tenant_id, academic_session_id, section_id, competency_id, scope, gap_type, severity, affected_student_count, evidence_summary_json)
      values (p_tenant_id, v_sess, v_sec, v_comp, 'section', g->>'gap_type', g->>'severity', greatest((g->>'affected_student_count')::int, 1), coalesce(g->'evidence_summary_json', '{}'::jsonb)) returning to_jsonb(learning_gap_detections.*) into v_gap;
    else
      update public.learning_gap_detections set gap_type = g->>'gap_type', severity = g->>'severity', affected_student_count = greatest((g->>'affected_student_count')::int, 1),
             evidence_summary_json = coalesce(g->'evidence_summary_json', '{}'::jsonb), updated_at = now() where id = v_existing returning to_jsonb(learning_gap_detections.*) into v_gap;
    end if;
    v_gaps := v_gaps || jsonb_build_array(v_gap);
  elsif v_existing is not null then
    update public.learning_gap_detections set status = 'resolved', updated_at = now() where id = v_existing and status in ('open', 'acknowledged');
  end if;

  perform private.audit(p_tenant_id, 'academic.evidence_recorded', 'student_competency_evidence', v_evidence::text,
    jsonb_build_object('student_id', v_stu, 'competency_id', v_comp, 'evidence_type', ev->>'evidence_type'), p_actor, p_role);
  return jsonb_build_object('evidence_id', v_evidence, 'snapshot', v_snapshot, 'gaps', v_gaps);
end $$;

create function public.acad_record_observation(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_sec uuid := (p_data->>'section_id')::uuid; v_sess uuid := (p_data->>'academic_session_id')::uuid; v_stu uuid := (p_data->>'student_id')::uuid; v_row jsonb;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_sec) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if not exists (select 1 from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = v_stu and e.section_id = v_sec and e.academic_session_id = v_sess
                    and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'student is not enrolled in this section for this session' using errcode = 'P0415';
  end if;
  insert into public.holistic_observations (tenant_id, academic_session_id, student_id, section_id, competency_id, domain, voice, descriptor_level, observation_text,
                                            is_published_to_parent, recorded_by, observed_at)
  values (p_tenant_id, v_sess, v_stu, v_sec, nullif(p_data->>'competency_id', '')::uuid, p_data->>'domain', p_data->>'voice', btrim(p_data->>'descriptor_level'), btrim(p_data->>'observation_text'),
          coalesce((p_data->>'is_published_to_parent')::boolean, false), p_actor, coalesce((p_data->>'observed_at')::timestamptz, now()))
  returning to_jsonb(holistic_observations.*) into v_row;
  perform private.audit(p_tenant_id, 'academic.observation_recorded', 'holistic_observation', v_row->>'id', jsonb_build_object('student_id', v_stu, 'voice', p_data->>'voice'), p_actor, p_role);
  return v_row;
end $$;

-- Teacher decides what a family sees.
create function public.acad_publish(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_sec uuid := (p_data->>'section_id')::uuid; v_sess uuid := (p_data->>'academic_session_id')::uuid; v_flag boolean := coalesce((p_data->>'publish')::boolean, true); v_n integer; v_stu uuid := nullif(p_data->>'student_id', '')::uuid;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_sec) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if p_data->>'kind' = 'snapshots' then
    update public.competency_progress_snapshots set is_published_to_parent = v_flag where tenant_id = p_tenant_id and academic_session_id = v_sess and section_id = v_sec and (v_stu is null or student_id = v_stu);
  elsif p_data->>'kind' = 'observations' then
    update public.holistic_observations set is_published_to_parent = v_flag where tenant_id = p_tenant_id and academic_session_id = v_sess and section_id = v_sec and (v_stu is null or student_id = v_stu)
       and (nullif(p_data->>'observation_id', '') is null or id = (p_data->>'observation_id')::uuid);
  else
    raise exception 'kind must be snapshots or observations' using errcode = '22023';
  end if;
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant_id, 'academic.published_to_parent', 'academic_progress', v_sec::text, jsonb_build_object('kind', p_data->>'kind', 'publish', v_flag, 'rows', v_n, 'student_id', v_stu), p_actor, p_role);
  return jsonb_build_object('updated', v_n, 'published', v_flag);
end $$;

-- One student's picture. Staff get the full explainable view; a family only gets what a teacher published, with a gentle label and nothing internal.
create function public.acad_student_competencies(p_tenant_id uuid, p_actor uuid, p_role text, p_student_id uuid, p_session_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid := coalesce(p_session_id, (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active)); v_section uuid; v_family boolean; st public.students%rowtype;
begin
  select * into st from public.students where id = p_student_id and tenant_id = p_tenant_id and erased_at is null;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_role = 'parent' then
    if not exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                    where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := true;
  elsif p_role = 'student' then
    if st.user_id is distinct from p_actor then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := true;
  else
    select e.section_id into v_section from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = p_student_id and e.academic_session_id = v_sess;
    if v_section is null or not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_section) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := false;
  end if;
  return jsonb_build_object(
    'student', jsonb_build_object('id', st.id, 'full_name', st.full_name, 'class', st.class_label, 'section', st.section), 'academic_session_id', v_sess, 'audience', case when v_family then 'family' else 'staff' end,
    'competencies', coalesce((select jsonb_agg(case when v_family then
          jsonb_build_object('competency_id', c.id, 'code', c.code, 'title', c.title, 'title_hi', c.title_hi, 'domain', c.domain, 'mastery_pct', s.estimated_mastery_pct,
            'label', case s.status when 'needs_support' then 'Building foundations' when 'developing' then 'Developing' when 'secure' then 'Secure' else 'Exemplary' end, 'updated_at', s.calculated_at)
        else jsonb_build_object('competency_id', c.id, 'code', c.code, 'title', c.title, 'domain', c.domain, 'mastery_pct', s.estimated_mastery_pct, 'status', s.status, 'confidence', s.confidence,
            'evidence_count', s.evidence_count, 'algorithm_version', s.algorithm_version, 'explanation', s.explanation_json, 'is_published_to_parent', s.is_published_to_parent, 'updated_at', s.calculated_at) end
        order by c.code)
        from public.competency_progress_snapshots s join public.competencies c on c.tenant_id = s.tenant_id and c.id = s.competency_id
       where s.tenant_id = p_tenant_id and s.student_id = p_student_id and s.academic_session_id = v_sess and (not v_family or s.is_published_to_parent)), '[]'::jsonb),
    'recent_evidence', case when v_family then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(e)) from (
        select ev.id, ev.competency_id, ev.evidence_type, ev.score_pct, ev.descriptor_level, ev.observed_at, ev.notes from public.student_competency_evidence ev
         where ev.tenant_id = p_tenant_id and ev.student_id = p_student_id and ev.academic_session_id = v_sess order by ev.observed_at desc limit 20) e), '[]'::jsonb) end,
    'observations', coalesce((select jsonb_agg(to_jsonb(o) order by o.observed_at desc) from (
        select ob.id, ob.domain, ob.voice, ob.descriptor_level, ob.observation_text, ob.observed_at, case when v_family then null else ob.is_published_to_parent end as is_published_to_parent
          from public.holistic_observations ob
         where ob.tenant_id = p_tenant_id and ob.student_id = p_student_id and ob.academic_session_id = v_sess and (not v_family or ob.is_published_to_parent)
         order by ob.observed_at desc limit 50) o), '[]'::jsonb));
end $$;

create function public.acad_class_gaps(p_tenant_id uuid, p_actor uuid, p_role text, p_section_id uuid, p_session_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid := coalesce(p_session_id, (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active));
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, p_section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  return jsonb_build_object('academic_session_id', v_sess, 'section_id', p_section_id, 'gaps', coalesce((select jsonb_agg(to_jsonb(x) order by x.severity_rank desc, x.detected_at desc) from (
    select g.id, g.scope, g.student_id, st.full_name as student_name, g.competency_id, c.code as competency_code, c.title as competency_title, g.gap_type, g.severity,
           case g.severity when 'priority' then 3 when 'moderate' then 2 else 1 end as severity_rank, g.affected_student_count, g.evidence_summary_json, g.status, g.detected_at,
           pt.id as prerequisite_topic_id, pt.title as prerequisite_topic_title
      from public.learning_gap_detections g
      join public.competencies c on c.tenant_id = g.tenant_id and c.id = g.competency_id
      left join public.students st on st.tenant_id = g.tenant_id and st.id = g.student_id
      left join public.curriculum_topics t on t.tenant_id = c.tenant_id and t.id = c.topic_id
      left join public.curriculum_topics pt on pt.tenant_id = t.tenant_id and pt.id = t.prerequisite_topic_id
     where g.tenant_id = p_tenant_id and g.academic_session_id = v_sess and g.section_id = p_section_id and g.status in ('open', 'acknowledged', 'in_intervention')) x), '[]'::jsonb));
end $$;

create function public.acad_section_roster(p_tenant_id uuid, p_actor uuid, p_role text, p_section_id uuid, p_session_id uuid, p_competency_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, p_section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  -- the students who currently need support on this competency (capped to what one intervention may cover)
  return jsonb_build_object('student_ids', coalesce((select jsonb_agg(x.student_id) from (
    select s.student_id from public.competency_progress_snapshots s
     where s.tenant_id = p_tenant_id and s.academic_session_id = p_session_id and s.section_id = p_section_id and s.competency_id = p_competency_id and s.status = 'needs_support'
     order by s.estimated_mastery_pct, s.student_id limit 60) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: interventions
-- ---------------------------------------------------------------------------
create function public.acad_intervention_create(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sec uuid := (p_data->>'section_id')::uuid; v_sess uuid := (p_data->>'academic_session_id')::uuid; v_comp uuid := (p_data->>'competency_id')::uuid;
  v_students uuid[]; v_system boolean := coalesce((p_data->>'recommended_by_system')::boolean, false); v_staff uuid; v_baseline numeric; v_row jsonb; v_status text;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_sec) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  select array_agg(x::uuid) into v_students from jsonb_array_elements_text(p_data->'student_ids') x;
  if v_students is null or cardinality(v_students) not between 1 and 60 then raise exception 'student_ids must list 1 to 60 students' using errcode = '22023'; end if;
  if (select count(*) from public.student_enrollments e where e.tenant_id = p_tenant_id and e.section_id = v_sec and e.academic_session_id = v_sess
         and e.student_id = any (v_students) and e.enrollment_status not in ('transferred', 'withdrawn')) <> cardinality(v_students) then
    raise exception 'every student must be enrolled in this section for this session' using errcode = 'P0415';
  end if;
  perform 1 from public.competencies where id = v_comp and tenant_id = p_tenant_id;
  if not found then raise exception 'competency not found' using errcode = 'P0404'; end if;
  if nullif(p_data->>'gap_detection_id', '') is not null then
    perform 1 from public.learning_gap_detections where id = (p_data->>'gap_detection_id')::uuid and tenant_id = p_tenant_id and section_id = v_sec;
    if not found then raise exception 'gap not found in this section' using errcode = 'P0404'; end if;
  end if;
  select avg(s.estimated_mastery_pct) into v_baseline from public.competency_progress_snapshots s
   where s.tenant_id = p_tenant_id and s.academic_session_id = v_sess and s.competency_id = v_comp and s.student_id = any (v_students);
  select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor;
  -- A person authoring a plan has approved it; a system recommendation waits for a human.
  v_status := case when v_system then 'recommended' else 'approved' end;
  insert into public.academic_interventions (tenant_id, academic_session_id, section_id, competency_id, gap_detection_id, student_ids, intervention_type, title, action_plan, status,
                                             recommended_by_system, approved_by_staff_id, approved_by_user_id, baseline_mastery_pct, due_on)
  values (p_tenant_id, v_sess, v_sec, v_comp, nullif(p_data->>'gap_detection_id', '')::uuid, v_students, p_data->>'intervention_type', btrim(p_data->>'title'), btrim(p_data->>'action_plan'), v_status,
          v_system, case when v_system then null else v_staff end, case when v_system then null else p_actor end, round(v_baseline, 2), nullif(p_data->>'due_on', '')::date)
  returning to_jsonb(academic_interventions.*) into v_row;
  if not v_system and nullif(p_data->>'gap_detection_id', '') is not null then
    update public.learning_gap_detections set status = 'in_intervention', updated_at = now() where id = (p_data->>'gap_detection_id')::uuid and status in ('open', 'acknowledged');
  end if;
  perform private.audit(p_tenant_id, 'academic.intervention_created', 'academic_intervention', v_row->>'id', jsonb_build_object('students', cardinality(v_students), 'system', v_system), p_actor, p_role);
  return v_row;
end $$;

create function public.acad_intervention_decide(p_tenant_id uuid, p_actor uuid, p_role text, p_id uuid, p_decision text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.academic_interventions%rowtype; v_staff uuid; v_row jsonb;
begin
  select * into i from public.academic_interventions where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'intervention not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, i.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if i.status <> 'recommended' then raise exception 'intervention is already %', i.status using errcode = 'P0409'; end if;
  if p_decision = 'approve' then
    select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor;
    update public.academic_interventions set status = 'approved', approved_by_staff_id = v_staff, approved_by_user_id = p_actor, updated_at = now() where id = i.id returning to_jsonb(academic_interventions.*) into v_row;
    if i.gap_detection_id is not null then
      update public.learning_gap_detections set status = 'in_intervention', updated_at = now() where id = i.gap_detection_id and status in ('open', 'acknowledged');
    end if;
  elsif p_decision = 'dismiss' then
    update public.academic_interventions set status = 'dismissed', updated_at = now() where id = i.id returning to_jsonb(academic_interventions.*) into v_row;
  else
    raise exception 'decision must be approve or dismiss' using errcode = '22023';
  end if;
  perform private.audit(p_tenant_id, 'academic.intervention_' || p_decision, 'academic_intervention', i.id::text, '{}'::jsonb, p_actor, p_role);
  return v_row;
end $$;

create function public.acad_intervention_evidence(p_tenant_id uuid, p_actor uuid, p_role text, p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare i public.academic_interventions%rowtype;
begin
  select * into i from public.academic_interventions where id = p_id and tenant_id = p_tenant_id;
  if not found then raise exception 'intervention not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, i.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  return jsonb_build_object('intervention', to_jsonb(i),
    'descriptor_levels_json', (select descriptor_levels_json from public.competencies where tenant_id = p_tenant_id and id = i.competency_id),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.observed_at) from (
        select id, student_id, evidence_type, score_pct, descriptor_level, reliability_weight, observed_at from public.student_competency_evidence
         where tenant_id = p_tenant_id and academic_session_id = i.academic_session_id and competency_id = i.competency_id and student_id = any (i.student_ids)
           and observed_at >= i.updated_at - interval '0 seconds' and observed_at >= (select coalesce(min(created_at), i.created_at) from public.academic_interventions where id = i.id)
         order by observed_at limit 500) e), '[]'::jsonb));
end $$;

create function public.acad_intervention_complete(p_tenant_id uuid, p_actor uuid, p_role text, p_id uuid, p_post_mastery_pct numeric, p_outcome_summary text, p_resolve_gap boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.academic_interventions%rowtype; v_row jsonb;
begin
  select * into i from public.academic_interventions where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'intervention not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, i.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if i.status not in ('approved', 'in_progress') then raise exception 'only an approved intervention can be completed (status is %)', i.status using errcode = 'P0409'; end if;
  update public.academic_interventions set status = 'completed', post_mastery_pct = p_post_mastery_pct, outcome_summary = left(btrim(coalesce(p_outcome_summary, '')), 2000),
         completed_at = now(), updated_at = now() where id = i.id returning to_jsonb(academic_interventions.*) into v_row;
  if p_resolve_gap and i.gap_detection_id is not null then
    update public.learning_gap_detections set status = 'resolved', updated_at = now() where id = i.gap_detection_id and status in ('open', 'acknowledged', 'in_intervention');
  elsif i.gap_detection_id is not null then
    update public.learning_gap_detections set status = 'open', updated_at = now() where id = i.gap_detection_id and status = 'in_intervention';
  end if;
  perform private.audit(p_tenant_id, 'academic.intervention_completed', 'academic_intervention', i.id::text,
    jsonb_build_object('baseline', i.baseline_mastery_pct, 'post', p_post_mastery_pct, 'gap_resolved', p_resolve_gap and i.gap_detection_id is not null), p_actor, p_role);
  return v_row;
end $$;

create function public.acad_interventions_list(p_tenant_id uuid, p_actor uuid, p_role text, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_all boolean := p_role in ('super_admin', 'principal', 'admin_staff');
begin
  if not v_all and p_role <> 'teacher' then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.* from public.academic_interventions i
     where i.tenant_id = p_tenant_id and (v_all or private.acad_section_ok(p_tenant_id, p_actor, p_role, i.section_id))
       and (not f ? 'status' or i.status = f->>'status') and (not f ? 'section_id' or i.section_id = (f->>'section_id')::uuid)
       and (not f ? 'academic_session_id' or i.academic_session_id = (f->>'academic_session_id')::uuid)
     order by i.created_at desc, i.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- Raw rows for the analytics engine, scoped to what the caller may see.
create function public.acad_analytics_data(p_tenant_id uuid, p_actor uuid, p_role text, p_session_id uuid, p_section_id uuid, p_subject_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_sess uuid := coalesce(p_session_id, (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active)); v_all boolean := p_role in ('super_admin', 'principal', 'admin_staff');
begin
  if not v_all and p_role <> 'teacher' then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_section_id is not null and not private.acad_section_ok(p_tenant_id, p_actor, p_role, p_section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  return jsonb_build_object('academic_session_id', v_sess,
    'snapshots', coalesce((select jsonb_agg(jsonb_build_object('student_id', s.student_id, 'section_id', s.section_id, 'section_label', c1.name || ' ' || sec.name, 'subject_id', c.subject_id, 'subject_name', sub.name,
          'competency_id', s.competency_id, 'mastery_pct', s.estimated_mastery_pct, 'status', s.status, 'calculated_at', s.calculated_at))
        from (select * from public.competency_progress_snapshots where tenant_id = p_tenant_id and academic_session_id = v_sess and (p_section_id is null or section_id = p_section_id) limit 20000) s
        join public.competencies c on c.tenant_id = s.tenant_id and c.id = s.competency_id and (p_subject_id is null or c.subject_id = p_subject_id)
        join public.subjects sub on sub.tenant_id = c.tenant_id and sub.id = c.subject_id
        join public.sections sec on sec.tenant_id = s.tenant_id and sec.id = s.section_id join public.classes c1 on c1.tenant_id = sec.tenant_id and c1.id = sec.class_id
       where v_all or private.acad_section_ok(p_tenant_id, p_actor, p_role, s.section_id)), '[]'::jsonb),
    'gaps', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'scope', g.scope, 'status', g.status, 'severity', g.severity, 'gap_type', g.gap_type, 'section_id', g.section_id, 'competency_id', g.competency_id))
        from public.learning_gap_detections g where g.tenant_id = p_tenant_id and g.academic_session_id = v_sess and (p_section_id is null or g.section_id = p_section_id)
         and (v_all or private.acad_section_ok(p_tenant_id, p_actor, p_role, g.section_id))), '[]'::jsonb),
    'interventions', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'baseline_mastery_pct', i.baseline_mastery_pct, 'post_mastery_pct', i.post_mastery_pct, 'section_id', i.section_id))
        from public.academic_interventions i where i.tenant_id = p_tenant_id and i.academic_session_id = v_sess and (p_section_id is null or i.section_id = p_section_id)
         and (v_all or private.acad_section_ok(p_tenant_id, p_actor, p_role, i.section_id))), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: AI grading scaffold (drafts only; nothing here writes exam_marks or homework_submissions)
-- ---------------------------------------------------------------------------
create function public.acad_grading_create(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_sec uuid := (p_data->>'section_id')::uuid; v_sess uuid := (p_data->>'academic_session_id')::uuid; v_stu uuid := (p_data->>'student_id')::uuid; v_row jsonb;
begin
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_sec) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if not exists (select 1 from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = v_stu and e.section_id = v_sec and e.academic_session_id = v_sess
                    and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'student is not enrolled in this section for this session' using errcode = 'P0415';
  end if;
  insert into public.ai_grading_jobs (tenant_id, academic_session_id, exam_schedule_id, homework_assignment_id, section_id, student_id, submission_storage_key, rubric_json, provider_name, created_by)
  values (p_tenant_id, v_sess, nullif(p_data->>'exam_schedule_id', '')::uuid, nullif(p_data->>'homework_assignment_id', '')::uuid, v_sec, v_stu, p_data->>'submission_storage_key',
          p_data->'rubric_json', p_data->>'provider_name', p_actor) returning to_jsonb(ai_grading_jobs.*) into v_row;
  perform private.audit(p_tenant_id, 'academic.grading_job_created', 'ai_grading_job', v_row->>'id', jsonb_build_object('student_id', v_stu), p_actor, p_role);
  return v_row;
end $$;

create function public.acad_grading_attach(p_tenant_id uuid, p_actor uuid, p_role text, p_job_id uuid, p_suggestions jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare j public.ai_grading_jobs%rowtype; v_n integer;
begin
  select * into j from public.ai_grading_jobs where id = p_job_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'grading job not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, j.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  if j.status not in ('queued', 'processing', 'suggestions_ready') then raise exception 'job is already %', j.status using errcode = 'P0409'; end if;
  if jsonb_typeof(p_suggestions) <> 'array' or jsonb_array_length(p_suggestions) not between 1 and 100 then raise exception 'suggestions must list 1 to 100 questions' using errcode = '22023'; end if;
  delete from public.ai_grading_suggestions where tenant_id = p_tenant_id and grading_job_id = j.id;
  insert into public.ai_grading_suggestions (tenant_id, grading_job_id, question_ref, extracted_text, suggested_marks, max_marks, confidence, is_uncertain, suggested_feedback, rubric_breakdown_json)
  select p_tenant_id, j.id, x.question_ref, x.extracted_text, x.suggested_marks, x.max_marks, x.confidence, coalesce(x.is_uncertain, false) or coalesce(x.confidence < 0.6, false), x.suggested_feedback, coalesce(x.rubric_breakdown_json, '[]'::jsonb)
    from jsonb_to_recordset(p_suggestions) as x(question_ref text, extracted_text text, suggested_marks numeric, max_marks numeric, confidence numeric, is_uncertain boolean, suggested_feedback text, rubric_breakdown_json jsonb);
  get diagnostics v_n = row_count;
  update public.ai_grading_jobs set status = 'suggestions_ready', updated_at = now() where id = j.id;
  perform private.audit(p_tenant_id, 'academic.grading_suggestions_attached', 'ai_grading_job', j.id::text, jsonb_build_object('questions', v_n), p_actor, p_role);
  return jsonb_build_object('job_id', j.id, 'status', 'suggestions_ready', 'suggestions', v_n);
end $$;

create function public.acad_grading_get(p_tenant_id uuid, p_actor uuid, p_role text, p_job_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare j public.ai_grading_jobs%rowtype;
begin
  select * into j from public.ai_grading_jobs where id = p_job_id and tenant_id = p_tenant_id;
  if not found then raise exception 'grading job not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, j.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  return jsonb_build_object('job', to_jsonb(j),
    'suggestions', coalesce((select jsonb_agg(to_jsonb(s) order by s.question_ref) from public.ai_grading_suggestions s where s.tenant_id = p_tenant_id and s.grading_job_id = j.id), '[]'::jsonb),
    'approval', (select to_jsonb(a) from public.teacher_approval_records a where a.tenant_id = p_tenant_id and a.grading_job_id = j.id));
end $$;

create function public.acad_grading_list(p_tenant_id uuid, p_actor uuid, p_role text, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_all boolean := p_role in ('super_admin', 'principal', 'admin_staff');
begin
  if not v_all and p_role <> 'teacher' then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select j.id, j.academic_session_id, j.exam_schedule_id, j.homework_assignment_id, j.section_id, j.student_id, j.status, j.provider_name, j.created_at, j.updated_at
      from public.ai_grading_jobs j
     where j.tenant_id = p_tenant_id and (v_all or private.acad_section_ok(p_tenant_id, p_actor, p_role, j.section_id))
       and (not f ? 'status' or j.status = f->>'status') and (not f ? 'section_id' or j.section_id = (f->>'section_id')::uuid)
     order by j.created_at desc, j.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- The only place a draft becomes a decision, and it records the decision only: marks are never written to exam_marks / homework_submissions here.
create function public.acad_grading_approve(p_tenant_id uuid, p_actor uuid, p_role text, p_job_id uuid, p_decision text, p_edits jsonb, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare j public.ai_grading_jobs%rowtype; v_staff uuid; v_edited boolean := false; v_sug numeric; v_fin numeric; v_decision text; e jsonb; s public.ai_grading_suggestions%rowtype; v_row jsonb;
begin
  if p_role <> 'teacher' then raise exception 'only the teacher can approve grading' using errcode = '42501'; end if;
  select * into j from public.ai_grading_jobs where id = p_job_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'grading job not found' using errcode = 'P0404'; end if;
  if not private.acad_section_ok(p_tenant_id, p_actor, p_role, j.section_id) then raise exception 'not allowed for this section' using errcode = '42501'; end if;
  select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor and sp.status = 'active';
  if v_staff is null then raise exception 'no staff profile linked to this login' using errcode = '42501'; end if;
  if j.status <> 'suggestions_ready' then raise exception 'job is %, not ready for review', j.status using errcode = 'P0409'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;

  if p_decision = 'approve' then
    for e in select * from jsonb_array_elements(coalesce(p_edits, '[]'::jsonb)) loop
      select * into s from public.ai_grading_suggestions where tenant_id = p_tenant_id and grading_job_id = j.id and question_ref = e->>'question_ref';
      if not found then raise exception 'unknown question %', e->>'question_ref' using errcode = 'P0404'; end if;
      if (e->>'final_marks')::numeric < 0 or (e->>'final_marks')::numeric > s.max_marks then raise exception 'final marks for % must be between 0 and %', s.question_ref, s.max_marks using errcode = '22023'; end if;
      update public.ai_grading_suggestions set final_marks = (e->>'final_marks')::numeric, final_feedback = coalesce(e->>'final_feedback', final_feedback) where id = s.id;
    end loop;
    -- anything the teacher did not touch is accepted as suggested, explicitly
    update public.ai_grading_suggestions set final_marks = suggested_marks, final_feedback = coalesce(final_feedback, suggested_feedback) where tenant_id = p_tenant_id and grading_job_id = j.id and final_marks is null;
    select exists (select 1 from public.ai_grading_suggestions where tenant_id = p_tenant_id and grading_job_id = j.id and final_marks is distinct from suggested_marks) into v_edited;
    v_decision := case when v_edited then 'approved_with_edits' else 'approved' end;
  else
    v_decision := 'rejected';
  end if;
  select coalesce(sum(suggested_marks), 0), case when v_decision = 'rejected' then null else coalesce(sum(final_marks), 0) end into v_sug, v_fin
    from public.ai_grading_suggestions where tenant_id = p_tenant_id and grading_job_id = j.id;
  insert into public.teacher_approval_records (tenant_id, grading_job_id, approved_by_staff_id, decision, total_suggested_marks, total_final_marks, review_note)
  values (p_tenant_id, j.id, v_staff, v_decision, v_sug, v_fin, left(btrim(coalesce(p_note, '')), 1000)) returning to_jsonb(teacher_approval_records.*) into v_row;
  update public.ai_grading_jobs set status = case when v_decision = 'rejected' then 'rejected' else 'approved' end, updated_at = now() where id = j.id;
  perform private.audit(p_tenant_id, 'academic.grading_' || v_decision, 'ai_grading_job', j.id::text,
    jsonb_build_object('suggested_total', v_sug, 'final_total', v_fin, 'student_id', j.student_id), p_actor, p_role);
  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.acad_curriculum_upsert(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_curriculum_list(uuid, text, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.acad_gap_context(uuid, uuid, text, uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.acad_commit_evidence(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_record_observation(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_publish(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_student_competencies(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.acad_class_gaps(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.acad_section_roster(uuid, uuid, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.acad_intervention_create(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_intervention_decide(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.acad_intervention_evidence(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.acad_intervention_complete(uuid, uuid, text, uuid, numeric, text, boolean) from public, anon, authenticated;
revoke all on function public.acad_interventions_list(uuid, uuid, text, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.acad_analytics_data(uuid, uuid, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.acad_grading_create(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.acad_grading_attach(uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.acad_grading_get(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.acad_grading_list(uuid, uuid, text, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.acad_grading_approve(uuid, uuid, text, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.acad_curriculum_upsert(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_curriculum_list(uuid, text, jsonb, integer, integer) to service_role;
grant execute on function public.acad_gap_context(uuid, uuid, text, uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.acad_commit_evidence(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_record_observation(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_publish(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_student_competencies(uuid, uuid, text, uuid, uuid) to service_role;
grant execute on function public.acad_class_gaps(uuid, uuid, text, uuid, uuid) to service_role;
grant execute on function public.acad_section_roster(uuid, uuid, text, uuid, uuid, uuid) to service_role;
grant execute on function public.acad_intervention_create(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_intervention_decide(uuid, uuid, text, uuid, text) to service_role;
grant execute on function public.acad_intervention_evidence(uuid, uuid, text, uuid) to service_role;
grant execute on function public.acad_intervention_complete(uuid, uuid, text, uuid, numeric, text, boolean) to service_role;
grant execute on function public.acad_interventions_list(uuid, uuid, text, jsonb, integer, integer) to service_role;
grant execute on function public.acad_analytics_data(uuid, uuid, text, uuid, uuid, uuid) to service_role;
grant execute on function public.acad_grading_create(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.acad_grading_attach(uuid, uuid, text, uuid, jsonb) to service_role;
grant execute on function public.acad_grading_get(uuid, uuid, text, uuid) to service_role;
grant execute on function public.acad_grading_list(uuid, uuid, text, jsonb, integer, integer) to service_role;
grant execute on function public.acad_grading_approve(uuid, uuid, text, uuid, text, jsonb, text) to service_role;
