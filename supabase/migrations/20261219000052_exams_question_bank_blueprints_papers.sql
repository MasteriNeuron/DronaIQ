-- DronaIQ Module 9 (Examinations & Assessments) / 20261219000052
-- Slice 5: a versioned, governed question bank; examination blueprints; deterministic, reproducible paper generation with immutable
-- published papers. Answer keys live in their own table with stricter RLS and are never copied into papers.
--
-- Depends on 20261129000021 (classes, subjects), 20261129000026 (exam_terms, exam_schedules), 20261129000028 (curriculum_topics,
-- competencies) and 20261219000049 (sessions). Additive only.
--
-- Ownership boundaries:
--   * Module 5 (Academic) owns subjects, classes, the curriculum hierarchy and learning outcomes. Questions REFERENCE curriculum_topics and
--     competencies (as learning outcomes); nothing is duplicated and nothing is written to them. There is no sub-topic table in Module 5:
--     a free-text subtopic label is stored on the question and is marked as pending a Module 5 contract.
--   * Module 25 (Documents) owns private artifacts. exam_paper_revisions.artifact_ref is an opaque private key set once; http(s) URLs are refused.
--   * Module 10 (Results) is untouched; the exam-results-handoff.v1 contract is not altered.

-- ===========================================================================
-- A. Content validation and helpers
-- ===========================================================================
create function private.jt(j jsonb) returns text language sql immutable set search_path = '' as $$ select coalesce(jsonb_typeof(j), 'null') $$;
revoke all on function private.jt(jsonb) from public, anon, authenticated;

create function private.exam_text_unsafe(p text) returns boolean language sql immutable set search_path = ''
as $$ select p ~* '(<\s*/?\s*(script|iframe|object|embed|style|link|meta|svg|img|form)\y|javascript\s*:|data\s*:\s*text/html|\yon[a-z]+\s*=)' or p ~ '[\x01-\x08\x0b\x0c\x0e-\x1f]' $$;
revoke all on function private.exam_text_unsafe(text) from public, anon, authenticated;

create function private.exam_sha_text(p text) returns text language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p, 'utf8')), 'hex') $$;
revoke all on function private.exam_sha_text(text) from public, anon, authenticated;

create function private.exam_question_fingerprint(p_type text, p_body jsonb) returns text language sql immutable set search_path = ''
as $$ select private.exam_sha_text(p_type || '|' || regexp_replace(lower(coalesce(p_body->>'text', '')), '[\s[:punct:]]+', '', 'g')) $$;
revoke all on function private.exam_question_fingerprint(text, jsonb) from public, anon, authenticated;

-- Raises 22023 for any malformed question. Math is data (LaTeX source), never markup; markup, scripts and control characters are refused.
create function private.exam_validate_question(
  p_type text, p_body jsonb, p_options jsonb, p_answer jsonb, p_marks numeric, p_neg numeric, p_difficulty text, p_bloom text, p_language text, p_source jsonb, p_tags text[]
) returns void
language plpgsql immutable set search_path = ''
as $$
declare o jsonb; k text; v_keys text[] := '{}'; v_text text; v_ids text[] := '{}'; m jsonb; v_n integer; v_ans text[]; v_left text[] := '{}'; v_right text[] := '{}'; t text; b jsonb;
begin
  if p_type not in ('mcq','msq','true_false','numerical','short_answer','long_answer','fill_blank','match_following') then raise exception 'unsupported question type' using errcode = '22023'; end if;
  if p_difficulty not in ('easy','medium','hard') then raise exception 'difficulty must be easy, medium or hard' using errcode = '22023'; end if;
  if p_bloom not in ('remember','understand','apply','analyze','evaluate','create') then raise exception 'invalid cognitive level' using errcode = '22023'; end if;
  if p_language !~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$' then raise exception 'invalid language code' using errcode = '22023'; end if;
  if p_marks is null or p_marks <= 0 or p_marks > 100 then raise exception 'marks must be between 0 and 100' using errcode = '22023'; end if;
  if p_neg is null or p_neg < 0 or p_neg > p_marks then raise exception 'negative marks must be between 0 and the question marks' using errcode = '22023'; end if;
  if p_neg > 0 and p_type not in ('mcq','msq','true_false','numerical') then raise exception 'negative marking is unsuitable for % questions', p_type using errcode = '22023'; end if;
  if p_tags is not null and (cardinality(p_tags) > 20 or exists (select 1 from unnest(p_tags) x where x !~ '^[[:alnum:] _.:-]{1,40}$' or private.exam_text_unsafe(x))) then raise exception 'tags: at most 20, each 1 to 40 safe characters' using errcode = '22023'; end if;
  if p_source is null or private.jt(p_source) <> 'object' or p_source->>'kind' not in ('original','textbook','board_paper','adapted','external') then raise exception 'source.kind must be original, textbook, board_paper, adapted or external' using errcode = '22023'; end if;
  if p_source->>'kind' <> 'original' and length(btrim(coalesce(p_source->>'attribution', ''))) < 3 then raise exception 'a non-original question needs source attribution' using errcode = '22023'; end if;
  if private.exam_text_unsafe(coalesce(p_source->>'attribution', '') || coalesce(p_source->>'reference', '')) or length(coalesce(p_source->>'attribution', '')) > 300 or length(coalesce(p_source->>'reference', '')) > 300 then raise exception 'unsafe or oversized source metadata' using errcode = '22023'; end if;

  if p_body is null or private.jt(p_body) <> 'object' or private.jt(p_body->'text') <> 'string' then raise exception 'question body needs a text string' using errcode = '22023'; end if;
  v_text := p_body->>'text';
  if length(btrim(v_text)) not between 1 and 8000 or private.exam_text_unsafe(v_text) then raise exception 'question text is empty, too long or unsafe' using errcode = '22023'; end if;
  if p_body->'math' is not null then
    if private.jt(p_body->'math') <> 'array' or jsonb_array_length(p_body->'math') > 20 then raise exception 'math must be an array of at most 20 expressions' using errcode = '22023'; end if;
    for m in select * from jsonb_array_elements(p_body->'math') loop
      if private.jt(m) <> 'object' or coalesce(m->>'id', '') !~ '^[a-z][a-z0-9_]{0,15}$' or m->>'format' <> 'latex' or length(coalesce(m->>'source', '')) not between 1 and 2000 or private.exam_text_unsafe(m->>'source') then
        raise exception 'invalid math expression (id, format latex, source up to 2000 safe characters)' using errcode = '22023';
      end if;
      if m->>'id' = any(v_ids) then raise exception 'duplicate math id' using errcode = '22023'; end if;
      v_ids := v_ids || (m->>'id');
    end loop;
  end if;
  for k in select (regexp_matches(v_text, '\{\{([a-z][a-z0-9_]*)\}\}', 'g'))[1] loop
    if not (k = any(v_ids)) then raise exception 'the text references an undefined math expression %', k using errcode = '22023'; end if;
  end loop;

  if p_answer is null or private.jt(p_answer) <> 'object' then raise exception 'an answer is required' using errcode = '22023'; end if;
  if p_type in ('mcq','msq') then
    if private.jt(p_options) <> 'array' or jsonb_array_length(p_options) not between 2 and 8 then raise exception 'choice questions need 2 to 8 options' using errcode = '22023'; end if;
    for o in select * from jsonb_array_elements(p_options) loop
      if private.jt(o) <> 'object' or coalesce(o->>'key', '') !~ '^[A-H]$' or length(btrim(coalesce(o->>'text', ''))) not between 1 and 1000 or private.exam_text_unsafe(o->>'text') then raise exception 'invalid option' using errcode = '22023'; end if;
      if o->>'key' = any(v_keys) then raise exception 'duplicate option key' using errcode = '22023'; end if;
      v_keys := v_keys || (o->>'key');
    end loop;
    if private.jt(p_answer->'keys') <> 'array' then raise exception 'the answer needs a keys array' using errcode = '22023'; end if;
    select array_agg(x) into v_ans from jsonb_array_elements_text(p_answer->'keys') x;
    v_n := coalesce(cardinality(v_ans), 0);
    if v_n = 0 or exists (select 1 from unnest(v_ans) x where not (x = any(v_keys))) or (select count(distinct x) from unnest(v_ans) x) <> v_n then raise exception 'the answer must be distinct option keys' using errcode = '22023'; end if;
    if p_type = 'mcq' and v_n <> 1 then raise exception 'a single-choice question has exactly one correct option' using errcode = '22023'; end if;
    if p_type = 'msq' and v_n < 1 then raise exception 'a multiple-select question needs a correct option' using errcode = '22023'; end if;
  elsif p_type = 'true_false' then
    if p_options is not null and p_options <> 'null'::jsonb then raise exception 'true/false questions take no options' using errcode = '22023'; end if;
    if private.jt(p_answer->'value') <> 'boolean' then raise exception 'the answer must be true or false' using errcode = '22023'; end if;
  elsif p_type = 'numerical' then
    if private.jt(p_answer->'value') <> 'number' or (p_answer->'tolerance' is not null and (private.jt(p_answer->'tolerance') <> 'number' or (p_answer->>'tolerance')::numeric < 0)) then raise exception 'a numerical answer needs a number and a non-negative tolerance' using errcode = '22023'; end if;
    if p_answer->'unit' is not null and (private.jt(p_answer->'unit') <> 'string' or length(p_answer->>'unit') > 20 or private.exam_text_unsafe(p_answer->>'unit')) then raise exception 'invalid unit' using errcode = '22023'; end if;
  elsif p_type = 'short_answer' then
    if private.jt(p_answer->'accepted') <> 'array' or jsonb_array_length(p_answer->'accepted') not between 1 and 20 or exists (select 1 from jsonb_array_elements(p_answer->'accepted') x where private.jt(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 300 or private.exam_text_unsafe(x #>> '{}')) then raise exception 'a short answer needs 1 to 20 accepted answers' using errcode = '22023'; end if;
  elsif p_type = 'long_answer' then
    if private.jt(p_answer->'model_answer') <> 'string' or length(btrim(p_answer->>'model_answer')) not between 1 and 8000 or private.exam_text_unsafe(p_answer->>'model_answer') then raise exception 'a long answer needs a model answer' using errcode = '22023'; end if;
  elsif p_type = 'fill_blank' then
    v_n := (length(v_text) - length(replace(v_text, '___', ''))) / 3;
    if v_n not between 1 and 10 then raise exception 'a fill-in-the-blank text needs 1 to 10 blanks written as ___' using errcode = '22023'; end if;
    if private.jt(p_answer->'blanks') <> 'array' or jsonb_array_length(p_answer->'blanks') <> v_n then raise exception 'the answer needs one entry per blank' using errcode = '22023'; end if;
    for b in select * from jsonb_array_elements(p_answer->'blanks') loop
      if private.jt(b) <> 'array' or jsonb_array_length(b) not between 1 and 10 or exists (select 1 from jsonb_array_elements(b) x where private.jt(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 200 or private.exam_text_unsafe(x #>> '{}')) then raise exception 'each blank needs 1 to 10 accepted answers' using errcode = '22023'; end if;
    end loop;
  elsif p_type = 'match_following' then
    if private.jt(p_options) <> 'object' or private.jt(p_options->'left') <> 'array' or private.jt(p_options->'right') <> 'array' or jsonb_array_length(p_options->'left') not between 2 and 10 or jsonb_array_length(p_options->'right') not between jsonb_array_length(p_options->'left') and 12 then raise exception 'a matching question needs 2 to 10 left items and at least as many right items' using errcode = '22023'; end if;
    for o in select * from jsonb_array_elements(p_options->'left') loop
      if coalesce(o->>'key', '') !~ '^[A-Za-z0-9]{1,4}$' or length(btrim(coalesce(o->>'text', ''))) not between 1 and 500 or private.exam_text_unsafe(o->>'text') or (o->>'key') = any(v_left) then raise exception 'invalid or duplicate left item' using errcode = '22023'; end if;
      v_left := v_left || (o->>'key');
    end loop;
    for o in select * from jsonb_array_elements(p_options->'right') loop
      if coalesce(o->>'key', '') !~ '^[A-Za-z0-9]{1,4}$' or length(btrim(coalesce(o->>'text', ''))) not between 1 and 500 or private.exam_text_unsafe(o->>'text') or (o->>'key') = any(v_right) or (o->>'key') = any(v_left) then raise exception 'invalid or duplicate right item' using errcode = '22023'; end if;
      v_right := v_right || (o->>'key');
    end loop;
    if private.jt(p_answer->'pairs') <> 'object' or (select count(*) from jsonb_object_keys(p_answer->'pairs')) <> cardinality(v_left) then raise exception 'every left item needs a match' using errcode = '22023'; end if;
    for k, t in select key, value #>> '{}' from jsonb_each(p_answer->'pairs') loop
      if not (k = any(v_left)) or t is null or not (t = any(v_right)) then raise exception 'invalid match' using errcode = '22023'; end if;
    end loop;
    if (select count(distinct value #>> '{}') from jsonb_each(p_answer->'pairs')) <> cardinality(v_left) then raise exception 'two items cannot share a match' using errcode = '22023'; end if;
  end if;
  if p_type not in ('mcq','msq','match_following') and p_type <> 'true_false' and p_options is not null and p_options <> 'null'::jsonb then raise exception '% questions take no options', p_type using errcode = '22023'; end if;
  if p_answer ? 'explanation' then raise exception 'put the explanation in the explanation field, not the answer' using errcode = '22023'; end if;
end $$;
revoke all on function private.exam_validate_question(text, jsonb, jsonb, jsonb, numeric, numeric, text, text, text, jsonb, text[]) from public, anon, authenticated;

-- ===========================================================================
-- B. Question bank tables
-- ===========================================================================
create table public.exam_questions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  code         text not null,
  subject_id   uuid not null,
  class_id     uuid not null,
  topic_id     uuid,
  subtopic     text,
  status       text not null default 'active' check (status in ('active','retired')),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  retired_by   uuid,
  retired_at   timestamptz,
  retired_reason text,
  constraint exam_questions_code_unique unique (tenant_id, code),
  constraint exam_questions_tenant_id_id unique (tenant_id, id),
  constraint exam_questions_subtopic_len check (subtopic is null or length(btrim(subtopic)) between 1 and 120),
  constraint exam_questions_retired check ((status = 'retired') = (retired_by is not null and length(btrim(coalesce(retired_reason, ''))) >= 5)),
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id)   references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, topic_id)   references public.curriculum_topics (tenant_id, id) on delete restrict
);
create index exam_questions_scope_idx on public.exam_questions (tenant_id, subject_id, class_id, status);

create table public.exam_question_versions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  question_id   uuid not null,
  version       integer not null check (version >= 1),
  status        text not null default 'draft' check (status in ('draft','in_review','approved','rejected','retired')),
  question_type text not null check (question_type in ('mcq','msq','true_false','numerical','short_answer','long_answer','fill_blank','match_following')),
  body          jsonb not null,
  options       jsonb,
  marks         numeric(6,2) not null check (marks > 0),
  negative_marks numeric(6,2) not null default 0 check (negative_marks >= 0),
  difficulty    text not null check (difficulty in ('easy','medium','hard')),
  bloom_level   text not null check (bloom_level in ('remember','understand','apply','analyze','evaluate','create')),
  language      text not null default 'en',
  source        jsonb not null default '{"kind":"original"}'::jsonb,
  tags          text[] not null default '{}',
  fingerprint   text not null,
  content_sha   text,
  change_note   text,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  review_note   text,
  approved_by   uuid,
  approved_at   timestamptz,
  rejected_by   uuid,
  rejected_at   timestamptz,
  decision_note text,
  retired_at    timestamptz,
  retired_reason text,
  constraint exam_question_versions_unique unique (tenant_id, question_id, version),
  constraint exam_question_versions_tenant_id_id unique (tenant_id, id),
  constraint exam_question_versions_neg check (negative_marks <= marks),
  -- maker-checker: neither the reviewer nor the approver may be the author, and they must differ
  constraint exam_question_versions_reviewer check (reviewed_by is null or reviewed_by <> created_by),
  constraint exam_question_versions_approver check (approved_by is null or (approved_by <> created_by and reviewed_by is not null and approved_by <> reviewed_by)),
  constraint exam_question_versions_approved check ((status = 'approved') <= (approved_by is not null and content_sha is not null)),
  constraint exam_question_versions_sealed check (status = 'draft' or content_sha is not null),
  foreign key (tenant_id, question_id) references public.exam_questions (tenant_id, id) on delete restrict
);
create unique index exam_question_versions_one_open on public.exam_question_versions (tenant_id, question_id) where status in ('draft','in_review');
create unique index exam_question_versions_one_approved on public.exam_question_versions (tenant_id, question_id) where status = 'approved';
create index exam_question_versions_pool_idx on public.exam_question_versions (tenant_id, status, question_type, marks);
create index exam_question_versions_fp_idx on public.exam_question_versions (tenant_id, fingerprint) where status in ('in_review','approved');

create table public.exam_question_answer_keys (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  version_id  uuid not null,
  answer      jsonb not null,
  explanation text,
  constraint exam_question_answer_keys_unique unique (tenant_id, version_id),
  constraint exam_question_answer_keys_explanation check (explanation is null or (length(explanation) <= 8000 and not private.exam_text_unsafe(explanation))),
  foreign key (tenant_id, version_id) references public.exam_question_versions (tenant_id, id) on delete restrict
);

create table public.exam_question_outcomes (
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  version_id    uuid not null,
  competency_id uuid not null,
  primary key (version_id, competency_id),
  foreign key (tenant_id, version_id)    references public.exam_question_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, competency_id) references public.competencies (tenant_id, id) on delete restrict
);
create index exam_question_outcomes_idx on public.exam_question_outcomes (tenant_id, competency_id);

-- ===========================================================================
-- C. Blueprints
-- ===========================================================================
create table public.exam_blueprints (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  code       text not null,
  name       text not null,
  subject_id uuid not null,
  class_id   uuid not null,
  status     text not null default 'active' check (status in ('active','retired')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint exam_blueprints_code check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  constraint exam_blueprints_name check (length(btrim(name)) between 1 and 120),
  constraint exam_blueprints_unique unique (tenant_id, code),
  constraint exam_blueprints_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, subject_id) references public.subjects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, class_id)   references public.classes (tenant_id, id) on delete restrict
);

create table public.exam_blueprint_versions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  blueprint_id uuid not null,
  version      integer not null check (version >= 1),
  status       text not null default 'draft' check (status in ('draft','in_review','approved','rejected','retired')),
  config       jsonb not null,
  config_sha   text,
  change_note  text,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  submitted_at timestamptz,
  approved_by  uuid,
  approved_at  timestamptz,
  rejected_by  uuid,
  rejected_at  timestamptz,
  decision_note text,
  retired_at   timestamptz,
  constraint exam_blueprint_versions_unique unique (tenant_id, blueprint_id, version),
  constraint exam_blueprint_versions_tenant_id_id unique (tenant_id, id),
  constraint exam_blueprint_versions_config check (jsonb_typeof(config) = 'object'),
  constraint exam_blueprint_versions_approver check (approved_by is null or approved_by <> created_by),
  constraint exam_blueprint_versions_sealed check (status = 'draft' or config_sha is not null),
  foreign key (tenant_id, blueprint_id) references public.exam_blueprints (tenant_id, id) on delete restrict
);
create unique index exam_blueprint_versions_one_open on public.exam_blueprint_versions (tenant_id, blueprint_id) where status in ('draft','in_review');
create unique index exam_blueprint_versions_one_approved on public.exam_blueprint_versions (tenant_id, blueprint_id) where status = 'approved';

-- ===========================================================================
-- D. Papers: a logical paper per examination paper (schedule), immutable revisions, sets and items
-- ===========================================================================
create table public.exam_papers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  exam_schedule_id uuid not null,
  title            text not null,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  constraint exam_papers_one_per_schedule unique (tenant_id, exam_schedule_id),
  constraint exam_papers_tenant_id_id unique (tenant_id, id),
  constraint exam_papers_title check (length(btrim(title)) between 1 and 160),
  foreign key (tenant_id, exam_schedule_id) references public.exam_schedules (tenant_id, id) on delete restrict
);

create table public.exam_paper_revisions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  paper_id            uuid not null,
  revision            integer not null check (revision >= 1),
  status              text not null default 'draft' check (status in ('draft','approved','published','superseded','withdrawn')),
  blueprint_version_id uuid not null,
  config_sha          text not null,
  seed                text not null,
  attempt             integer not null check (attempt >= 0),
  generator_version   text not null,
  set_count           integer not null check (set_count between 1 and 6),
  allow_overlap       boolean not null default false,
  input_snapshot      jsonb not null,
  input_sha256        text not null,
  generation_log      jsonb not null,
  total_marks         numeric(7,2) not null,
  duration_minutes    integer not null,
  revision_reason     text,
  idempotency_key     text,
  artifact_ref        text,
  status_reason       text,
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  approved_by         uuid,
  approved_at         timestamptz,
  published_by        uuid,
  published_at        timestamptz,
  constraint exam_paper_revisions_unique unique (tenant_id, paper_id, revision),
  constraint exam_paper_revisions_tenant_id_id unique (tenant_id, id),
  constraint exam_paper_revisions_maker_checker check (approved_by is null or approved_by <> created_by),
  constraint exam_paper_revisions_published check ((status = 'published') <= (published_by is not null and approved_by is not null)),
  constraint exam_paper_revisions_private_ref check (artifact_ref is null or (artifact_ref !~* '^https?://' and length(artifact_ref) <= 300)),
  foreign key (tenant_id, paper_id) references public.exam_papers (tenant_id, id) on delete restrict,
  foreign key (tenant_id, blueprint_version_id) references public.exam_blueprint_versions (tenant_id, id) on delete restrict
);
create unique index exam_paper_revisions_one_open on public.exam_paper_revisions (tenant_id, paper_id) where status in ('draft','approved');
create unique index exam_paper_revisions_one_published on public.exam_paper_revisions (tenant_id, paper_id) where status = 'published';
create unique index exam_paper_revisions_idem on public.exam_paper_revisions (tenant_id, paper_id, idempotency_key) where idempotency_key is not null;

create table public.exam_paper_sets (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  revision_id  uuid not null,
  set_label    text not null check (set_label ~ '^[A-F]$'),
  total_marks  numeric(7,2) not null,
  question_count integer not null,
  set_sha      text not null,
  constraint exam_paper_sets_unique unique (tenant_id, revision_id, set_label),
  constraint exam_paper_sets_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, revision_id) references public.exam_paper_revisions (tenant_id, id) on delete restrict
);

create table public.exam_paper_items (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  set_id             uuid not null,
  section_code       text not null,
  question_number    integer not null check (question_number >= 1),
  alternative        integer not null default 0 check (alternative between 0 and 2),
  slot_index         integer not null check (slot_index >= 1),
  question_id        uuid not null,
  question_version_id uuid not null,
  content_sha        text not null,
  marks              numeric(6,2) not null,
  negative_marks     numeric(6,2) not null default 0,
  scoring            jsonb not null,
  constraint exam_paper_items_position unique (tenant_id, set_id, section_code, question_number, alternative),
  -- a question can appear only once in a set, whatever its version
  constraint exam_paper_items_no_duplicate unique (tenant_id, set_id, question_id),
  foreign key (tenant_id, set_id) references public.exam_paper_sets (tenant_id, id) on delete restrict,
  foreign key (tenant_id, question_version_id) references public.exam_question_versions (tenant_id, id) on delete restrict
);
create index exam_paper_items_version_idx on public.exam_paper_items (tenant_id, question_version_id);

-- ===========================================================================
-- E. Integrity triggers
-- ===========================================================================
create function private.exam_qb_no_delete() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception '% rows are never deleted', tg_table_name using errcode = 'P0414';
end $$;
revoke all on function private.exam_qb_no_delete() from public, anon, authenticated;
create trigger exam_questions_no_delete before delete on public.exam_questions for each row execute function private.exam_qb_no_delete();
create trigger exam_question_versions_no_delete before delete on public.exam_question_versions for each row execute function private.exam_qb_no_delete();
create trigger exam_question_answer_keys_no_delete before delete on public.exam_question_answer_keys for each row execute function private.exam_qb_no_delete();
create trigger exam_blueprints_no_delete before delete on public.exam_blueprints for each row execute function private.exam_qb_no_delete();
create trigger exam_blueprint_versions_no_delete before delete on public.exam_blueprint_versions for each row execute function private.exam_qb_no_delete();
create trigger exam_papers_no_delete before delete on public.exam_papers for each row execute function private.exam_qb_no_delete();
create trigger exam_paper_revisions_no_delete before delete on public.exam_paper_revisions for each row execute function private.exam_qb_no_delete();
create trigger exam_paper_sets_no_delete before delete on public.exam_paper_sets for each row execute function private.exam_qb_no_delete();
create trigger exam_paper_items_no_delete before delete on public.exam_paper_items for each row execute function private.exam_qb_no_delete();

create function private.exam_question_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if new.tenant_id <> old.tenant_id or new.code <> old.code or new.subject_id <> old.subject_id or new.class_id <> old.class_id or new.created_by <> old.created_by then
    raise exception 'a question''s identity, subject and class are immutable' using errcode = 'P0414';
  end if;
  if old.status = 'retired' then raise exception 'a retired question cannot change' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_question_guard() from public, anon, authenticated;
create trigger exam_questions_guard before update on public.exam_questions for each row execute function private.exam_question_guard();

-- Content is mutable only while the version is a draft; afterwards only the governance columns move, along permitted transitions.
create function private.exam_question_version_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if new.tenant_id <> old.tenant_id or new.question_id <> old.question_id or new.version <> old.version or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'question version identity is immutable' using errcode = 'P0414';
  end if;
  if old.status <> 'draft' and (new.question_type <> old.question_type or new.body <> old.body or new.options is distinct from old.options or new.marks <> old.marks or new.negative_marks <> old.negative_marks
      or new.difficulty <> old.difficulty or new.bloom_level <> old.bloom_level or new.language <> old.language or new.source <> old.source or new.tags <> old.tags
      or new.fingerprint <> old.fingerprint or new.content_sha is distinct from old.content_sha or new.change_note is distinct from old.change_note) then
    raise exception 'a submitted question version is immutable; create a new version' using errcode = 'P0414';
  end if;
  if not (old.status = new.status
      or (old.status = 'draft' and new.status = 'in_review')
      or (old.status = 'in_review' and new.status in ('approved','rejected'))
      or (old.status = 'approved' and new.status = 'retired')) then
    raise exception 'invalid question transition % to %', old.status, new.status using errcode = 'P0414';
  end if;
  if old.status in ('rejected','retired') and (new.reviewed_by is distinct from old.reviewed_by or new.approved_by is distinct from old.approved_by) then raise exception 'closed versions cannot change' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_question_version_guard() from public, anon, authenticated;
create trigger exam_question_versions_guard before update on public.exam_question_versions for each row execute function private.exam_question_version_guard();

create function private.exam_question_children_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_status text; v_id uuid;
begin
  if tg_op = 'DELETE' then v_id := old.version_id; else v_id := new.version_id; end if;
  select status into v_status from public.exam_question_versions where id = v_id;
  if v_status is distinct from 'draft' then raise exception 'the answer key and outcomes of a submitted version are immutable' using errcode = 'P0414'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.exam_question_children_guard() from public, anon, authenticated;
create trigger exam_question_answer_keys_guard before update or delete on public.exam_question_answer_keys for each row execute function private.exam_question_children_guard();
create trigger exam_question_outcomes_guard before update or delete on public.exam_question_outcomes for each row execute function private.exam_question_children_guard();
create function private.exam_question_children_insert_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if (select status from public.exam_question_versions where id = new.version_id) is distinct from 'draft' then raise exception 'a submitted question version is immutable' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.exam_question_children_insert_guard() from public, anon, authenticated;
create trigger exam_question_answer_keys_insert_guard before insert on public.exam_question_answer_keys for each row execute function private.exam_question_children_insert_guard();
create trigger exam_question_outcomes_insert_guard before insert on public.exam_question_outcomes for each row execute function private.exam_question_children_insert_guard();

create function private.exam_blueprint_version_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if new.tenant_id <> old.tenant_id or new.blueprint_id <> old.blueprint_id or new.version <> old.version or new.created_by <> old.created_by then raise exception 'blueprint version identity is immutable' using errcode = 'P0414'; end if;
  if old.status <> 'draft' and (new.config <> old.config or new.config_sha is distinct from old.config_sha) then raise exception 'a submitted blueprint version is immutable; create a new version' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'draft' and new.status = 'in_review') or (old.status = 'in_review' and new.status in ('approved','rejected')) or (old.status = 'approved' and new.status = 'retired')) then
    raise exception 'invalid blueprint transition % to %', old.status, new.status using errcode = 'P0414';
  end if;
  return new;
end $$;
revoke all on function private.exam_blueprint_version_guard() from public, anon, authenticated;
create trigger exam_blueprint_versions_guard before update on public.exam_blueprint_versions for each row execute function private.exam_blueprint_version_guard();

-- Paper revisions: generation inputs and results are frozen at insert; only governance columns move; published is final.
create function private.exam_paper_revision_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_term_status text;
begin
  if new.tenant_id <> old.tenant_id or new.paper_id <> old.paper_id or new.revision <> old.revision or new.blueprint_version_id <> old.blueprint_version_id or new.config_sha <> old.config_sha
     or new.seed <> old.seed or new.attempt <> old.attempt or new.generator_version <> old.generator_version or new.set_count <> old.set_count or new.allow_overlap <> old.allow_overlap
     or new.input_snapshot <> old.input_snapshot or new.input_sha256 <> old.input_sha256 or new.generation_log <> old.generation_log or new.total_marks <> old.total_marks
     or new.duration_minutes <> old.duration_minutes or new.created_by <> old.created_by or new.created_at <> old.created_at or new.revision_reason is distinct from old.revision_reason or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'a paper revision''s generation record is immutable' using errcode = 'P0414';
  end if;
  if old.artifact_ref is not null and new.artifact_ref is distinct from old.artifact_ref then raise exception 'the artifact reference is set once' using errcode = 'P0414'; end if;
  if not (old.status = new.status or (old.status = 'draft' and new.status in ('approved','withdrawn')) or (old.status = 'approved' and new.status in ('published','withdrawn')) or (old.status = 'published' and new.status = 'superseded')) then
    raise exception 'invalid paper transition % to %', old.status, new.status using errcode = 'P0414';
  end if;
  if old.status in ('published','superseded','withdrawn') and (new.approved_by is distinct from old.approved_by or new.published_by is distinct from old.published_by or new.published_at is distinct from old.published_at) then
    raise exception 'a % paper cannot change', old.status using errcode = 'P0414';
  end if;
  if new.status in ('approved','published') and old.status <> new.status then
    select t.status into v_term_status from public.exam_papers p join public.exam_schedules s on s.tenant_id = p.tenant_id and s.id = p.exam_schedule_id join public.exam_terms t on t.tenant_id = s.tenant_id and t.id = s.exam_term_id where p.id = new.paper_id;
    if v_term_status = 'locked' then raise exception 'the examination is locked' using errcode = 'P0414'; end if;
  end if;
  return new;
end $$;
revoke all on function private.exam_paper_revision_guard() from public, anon, authenticated;
create trigger exam_paper_revisions_guard before update on public.exam_paper_revisions for each row execute function private.exam_paper_revision_guard();

create function private.exam_paper_content_guard() returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_rev uuid; v_status text;
begin
  if tg_table_name = 'exam_paper_sets' then v_rev := coalesce(new.revision_id, old.revision_id);
  else select revision_id into v_rev from public.exam_paper_sets where id = coalesce(new.set_id, old.set_id); end if;
  select status into v_status from public.exam_paper_revisions where id = v_rev;
  if tg_op = 'INSERT' and v_status = 'draft' then return new; end if;
  raise exception 'paper content is immutable once generated; create a new revision' using errcode = 'P0414';
end $$;
revoke all on function private.exam_paper_content_guard() from public, anon, authenticated;
create trigger exam_paper_sets_guard before insert or update on public.exam_paper_sets for each row execute function private.exam_paper_content_guard();
create trigger exam_paper_items_guard before insert or update on public.exam_paper_items for each row execute function private.exam_paper_content_guard();

-- ===========================================================================
-- F. RLS. Questions and papers are confidential: no student or guardian policy exists. Answer keys: principal-level or the author only.
-- ===========================================================================
alter table public.exam_questions enable row level security;            alter table public.exam_questions force row level security;
alter table public.exam_question_versions enable row level security;    alter table public.exam_question_versions force row level security;
alter table public.exam_question_answer_keys enable row level security; alter table public.exam_question_answer_keys force row level security;
alter table public.exam_question_outcomes enable row level security;    alter table public.exam_question_outcomes force row level security;
alter table public.exam_blueprints enable row level security;           alter table public.exam_blueprints force row level security;
alter table public.exam_blueprint_versions enable row level security;   alter table public.exam_blueprint_versions force row level security;
alter table public.exam_papers enable row level security;               alter table public.exam_papers force row level security;
alter table public.exam_paper_revisions enable row level security;      alter table public.exam_paper_revisions force row level security;
alter table public.exam_paper_sets enable row level security;           alter table public.exam_paper_sets force row level security;
alter table public.exam_paper_items enable row level security;          alter table public.exam_paper_items force row level security;
revoke all on public.exam_questions, public.exam_question_versions, public.exam_question_answer_keys, public.exam_question_outcomes, public.exam_blueprints, public.exam_blueprint_versions,
  public.exam_papers, public.exam_paper_revisions, public.exam_paper_sets, public.exam_paper_items from public, anon, authenticated, service_role;
grant select on public.exam_questions, public.exam_question_versions, public.exam_question_answer_keys, public.exam_question_outcomes, public.exam_blueprints, public.exam_blueprint_versions,
  public.exam_papers, public.exam_paper_revisions, public.exam_paper_sets, public.exam_paper_items to authenticated;
grant select, insert, update on public.exam_questions, public.exam_question_versions, public.exam_blueprints, public.exam_blueprint_versions, public.exam_papers, public.exam_paper_revisions to service_role;
grant select, insert, update on public.exam_question_answer_keys, public.exam_question_outcomes, public.exam_paper_sets, public.exam_paper_items to service_role;

create policy exam_questions_select_staff on public.exam_questions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','teacher']));
create policy exam_question_versions_select_admin on public.exam_question_versions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_question_versions_select_author on public.exam_question_versions for select to authenticated
  using (created_by = (select auth.uid()) and private.member_role_in(tenant_id, array['teacher']));
create policy exam_question_answer_keys_select_principal on public.exam_question_answer_keys for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal']));
create function private.exam_version_is_mine(p_tenant_id uuid, p_version_id uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.exam_question_versions v where v.tenant_id = p_tenant_id and v.id = p_version_id and v.created_by = (select auth.uid())) $$;
revoke all on function private.exam_version_is_mine(uuid, uuid) from public, anon;
grant execute on function private.exam_version_is_mine(uuid, uuid) to authenticated, service_role;
create policy exam_question_answer_keys_select_author on public.exam_question_answer_keys for select to authenticated
  using (private.member_role_in(tenant_id, array['teacher','admin_staff']) and private.exam_version_is_mine(tenant_id, version_id));
create policy exam_question_outcomes_select_admin on public.exam_question_outcomes for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']) or (private.member_role_in(tenant_id, array['teacher']) and private.exam_version_is_mine(tenant_id, version_id)));
create policy exam_blueprints_select_staff on public.exam_blueprints for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_blueprint_versions_select_staff on public.exam_blueprint_versions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy exam_papers_select_principal on public.exam_papers for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal']) or created_by = (select auth.uid()));
create function private.exam_revision_is_visible(p_tenant_id uuid, p_revision_id uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select private.member_role_in(p_tenant_id, array['super_admin','principal'])
          or exists (select 1 from public.exam_paper_revisions r where r.tenant_id = p_tenant_id and r.id = p_revision_id and r.created_by = (select auth.uid())) $$;
revoke all on function private.exam_revision_is_visible(uuid, uuid) from public, anon;
grant execute on function private.exam_revision_is_visible(uuid, uuid) to authenticated, service_role;
create policy exam_paper_revisions_select on public.exam_paper_revisions for select to authenticated using (private.exam_revision_is_visible(tenant_id, id));
create policy exam_paper_sets_select on public.exam_paper_sets for select to authenticated using (private.exam_revision_is_visible(tenant_id, revision_id));
create policy exam_paper_items_select on public.exam_paper_items for select to authenticated
  using (exists (select 1 from public.exam_paper_sets s where s.tenant_id = exam_paper_items.tenant_id and s.id = exam_paper_items.set_id and private.exam_revision_is_visible(s.tenant_id, s.revision_id)));

-- ===========================================================================
-- G. Question RPCs
-- ===========================================================================
create function private.exam_question_payload(p jsonb) returns jsonb language sql immutable set search_path = ''
as $$ select jsonb_build_object('question_type', p->>'question_type', 'body', p->'body', 'options', coalesce(p->'options', 'null'::jsonb), 'answer', p->'answer',
  'marks', (p->>'marks')::numeric, 'negative_marks', coalesce((p->>'negative_marks')::numeric, 0), 'difficulty', p->>'difficulty', 'bloom_level', p->>'bloom_level',
  'language', coalesce(p->>'language', 'en'), 'source', coalesce(p->'source', '{"kind":"original"}'::jsonb), 'tags', coalesce(p->'tags', '[]'::jsonb), 'explanation', p->>'explanation',
  'outcome_ids', coalesce(p->'outcome_ids', '[]'::jsonb)) $$;
revoke all on function private.exam_question_payload(jsonb) from public, anon, authenticated;

-- Writes (or replaces) the content of a DRAFT version, its answer key and outcome links, validating everything.
create function private.exam_write_question_draft(p_tenant_id uuid, p_version_id uuid, p_q public.exam_questions, p_payload jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare p jsonb := private.exam_question_payload(p_payload); v_tags text[]; v_oid text; n integer;
begin
  select coalesce(array_agg(x), '{}') into v_tags from jsonb_array_elements_text(p->'tags') x;
  if private.jt(p->'tags') <> 'array' then raise exception 'tags must be an array' using errcode = '22023'; end if;
  perform private.exam_validate_question(p->>'question_type', p->'body', nullif(p->'options', 'null'::jsonb), p->'answer', (p->>'marks')::numeric, (p->>'negative_marks')::numeric,
    p->>'difficulty', p->>'bloom_level', p->>'language', p->'source', v_tags);
  update public.exam_question_versions set question_type = p->>'question_type', body = p->'body', options = nullif(p->'options', 'null'::jsonb), marks = (p->>'marks')::numeric,
    negative_marks = (p->>'negative_marks')::numeric, difficulty = p->>'difficulty', bloom_level = p->>'bloom_level', language = p->>'language', source = p->'source', tags = v_tags,
    fingerprint = private.exam_question_fingerprint(p->>'question_type', p->'body'), change_note = nullif(btrim(coalesce(p_payload->>'change_note', '')), '')
   where id = p_version_id;
  insert into public.exam_question_answer_keys (tenant_id, version_id, answer, explanation) values (p_tenant_id, p_version_id, p->'answer', nullif(btrim(coalesce(p->>'explanation', '')), ''))
  on conflict (tenant_id, version_id) do update set answer = excluded.answer, explanation = excluded.explanation;
  delete from public.exam_question_outcomes where version_id = p_version_id;
  if private.jt(p->'outcome_ids') <> 'array' or jsonb_array_length(p->'outcome_ids') > 10 then raise exception 'at most 10 learning outcomes' using errcode = '22023'; end if;
  for v_oid in select jsonb_array_elements_text(p->'outcome_ids') loop
    select count(*) into n from public.competencies c where c.tenant_id = p_tenant_id and c.id = v_oid::uuid and c.subject_id = p_q.subject_id and c.class_id = p_q.class_id;
    if n = 0 then raise exception 'a learning outcome does not belong to this subject and class' using errcode = '22023'; end if;
    insert into public.exam_question_outcomes (tenant_id, version_id, competency_id) values (p_tenant_id, p_version_id, v_oid::uuid) on conflict do nothing;
  end loop;
end $$;
revoke all on function private.exam_write_question_draft(uuid, uuid, public.exam_questions, jsonb) from public, anon, authenticated;

create function public.create_exam_question(p_tenant_id uuid, p_actor_user_id uuid, p_subject_id uuid, p_class_id uuid, p_topic_id uuid, p_subtopic text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q public.exam_questions%rowtype; v_id uuid; v_n integer; v_code text;
begin
  if not exists (select 1 from public.subjects where tenant_id = p_tenant_id and id = p_subject_id) or not exists (select 1 from public.classes where tenant_id = p_tenant_id and id = p_class_id) then
    raise exception 'subject or class not found' using errcode = 'P0404';
  end if;
  if p_topic_id is not null and not exists (select 1 from public.curriculum_topics t join public.curriculum_chapters c on c.tenant_id = t.tenant_id and c.id = t.chapter_id
        where t.tenant_id = p_tenant_id and t.id = p_topic_id and c.subject_id = p_subject_id and c.class_id = p_class_id) then
    raise exception 'the topic does not belong to this subject and class in the curriculum' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('exam_q:' || p_tenant_id::text, 0));
  select coalesce(max((substring(code from '[0-9]+$'))::integer), 0) + 1 into v_n from public.exam_questions where tenant_id = p_tenant_id;
  v_code := 'Q-' || lpad(v_n::text, 6, '0');
  insert into public.exam_questions (tenant_id, code, subject_id, class_id, topic_id, subtopic, created_by) values (p_tenant_id, v_code, p_subject_id, p_class_id, p_topic_id, nullif(btrim(coalesce(p_subtopic, '')), ''), p_actor_user_id) returning * into q;
  -- placeholder content is replaced immediately; the draft must satisfy the full validation or the whole call fails
  insert into public.exam_question_versions (tenant_id, question_id, version, question_type, body, marks, difficulty, bloom_level, fingerprint, created_by)
  values (p_tenant_id, q.id, 1, 'short_answer', '{"text":"x"}'::jsonb, 1, 'easy', 'remember', 'pending', p_actor_user_id) returning id into v_id;
  perform private.exam_write_question_draft(p_tenant_id, v_id, q, p_payload);
  perform private.audit(p_tenant_id, 'exams.question.created', 'exam_question', q.id::text, jsonb_build_object('code', v_code, 'version', 1), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'question_id', q.id, 'code', v_code, 'version_id', v_id, 'version', 1);
end $$;
revoke all on function public.create_exam_question(uuid, uuid, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_exam_question(uuid, uuid, uuid, uuid, uuid, text, jsonb) to service_role;

-- A draft is edited in place by its author; an approved, rejected or retired version is never edited: a new draft version is created.
create function public.revise_exam_question(p_tenant_id uuid, p_actor_user_id uuid, p_question_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q public.exam_questions%rowtype; last public.exam_question_versions%rowtype; v_id uuid;
begin
  select * into q from public.exam_questions where tenant_id = p_tenant_id and id = p_question_id for update;
  if not found then raise exception 'question not found' using errcode = 'P0404'; end if;
  if q.status = 'retired' then raise exception 'a retired question cannot be revised' using errcode = 'P0414'; end if;
  select * into last from public.exam_question_versions where tenant_id = p_tenant_id and question_id = q.id order by version desc limit 1;
  if last.status = 'in_review' then raise exception 'the question is under review; wait for the decision' using errcode = 'P0409'; end if;
  if last.status = 'draft' then
    if last.created_by <> p_actor_user_id then raise exception 'only the author can edit a draft' using errcode = '42501'; end if;
    perform private.exam_write_question_draft(p_tenant_id, last.id, q, p_payload);
    return jsonb_build_object('status', 'applied', 'version_id', last.id, 'version', last.version, 'new_version', false);
  end if;
  if length(btrim(coalesce(p_payload->>'change_note', ''))) < 5 then raise exception 'a new version of a decided question needs a change_note' using errcode = '22023'; end if;
  insert into public.exam_question_versions (tenant_id, question_id, version, question_type, body, marks, difficulty, bloom_level, fingerprint, created_by)
  values (p_tenant_id, q.id, last.version + 1, 'short_answer', '{"text":"x"}'::jsonb, 1, 'easy', 'remember', 'pending', p_actor_user_id) returning id into v_id;
  perform private.exam_write_question_draft(p_tenant_id, v_id, q, p_payload);
  perform private.audit(p_tenant_id, 'exams.question.version_created', 'exam_question', q.id::text, jsonb_build_object('version', last.version + 1), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'version_id', v_id, 'version', last.version + 1, 'new_version', true);
end $$;
revoke all on function public.revise_exam_question(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.revise_exam_question(uuid, uuid, uuid, jsonb) to service_role;

create function public.submit_exam_question_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_question_versions%rowtype; k public.exam_question_answer_keys%rowtype; q public.exam_questions%rowtype; v_dup text; v_sha text; v_out text;
begin
  select * into v from public.exam_question_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'question version not found' using errcode = 'P0404'; end if;
  if v.status = 'in_review' then return jsonb_build_object('status', 'in_review', 'replayed', true); end if;
  if v.status <> 'draft' then raise exception 'only a draft can be submitted' using errcode = 'P0409'; end if;
  if v.created_by <> p_actor_user_id then raise exception 'only the author can submit a draft' using errcode = '42501'; end if;
  select * into q from public.exam_questions where id = v.question_id;
  select * into k from public.exam_question_answer_keys where tenant_id = p_tenant_id and version_id = v.id;
  select string_agg(x.code, ',') into v_dup from (select oq.code from public.exam_question_versions ov join public.exam_questions oq on oq.tenant_id = ov.tenant_id and oq.id = ov.question_id
     where ov.tenant_id = p_tenant_id and ov.fingerprint = v.fingerprint and ov.status in ('in_review','approved') and ov.question_id <> v.question_id and oq.subject_id = q.subject_id and oq.class_id = q.class_id order by oq.code limit 3) x;
  if v_dup is not null then raise exception 'this question duplicates existing question(s) %', v_dup using errcode = 'P0409'; end if;
  select string_agg(competency_id::text, ',' order by competency_id) into v_out from public.exam_question_outcomes where version_id = v.id;
  v_sha := private.exam_sha_text(jsonb_build_object('t', v.question_type, 'b', v.body, 'o', v.options, 'm', v.marks, 'n', v.negative_marks, 'd', v.difficulty, 'bl', v.bloom_level, 'l', v.language, 'a', k.answer, 'oc', coalesce(v_out, ''))::text);
  update public.exam_question_versions set status = 'in_review', submitted_at = now(), content_sha = v_sha where id = v.id;
  perform private.audit(p_tenant_id, 'exams.question.submitted', 'exam_question_version', v.id::text, jsonb_build_object('version', v.version), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'in_review', 'replayed', false, 'content_sha', v_sha);
end $$;
revoke all on function public.submit_exam_question_version(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_exam_question_version(uuid, uuid, uuid) to service_role;

-- Reviewer (peer): recommends or rejects. Cannot be the author.
create function public.review_exam_question_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_question_versions%rowtype;
begin
  if p_decision not in ('recommend','reject') then raise exception 'decision must be recommend or reject' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a review needs a note' using errcode = '22023'; end if;
  select * into v from public.exam_question_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'question version not found' using errcode = 'P0404'; end if;
  if v.status <> 'in_review' then raise exception 'the version is %', v.status using errcode = 'P0409'; end if;
  if v.created_by = p_actor_user_id then raise exception 'an author cannot review their own question' using errcode = '42501'; end if;
  if v.reviewed_by is not null then
    if v.reviewed_by = p_actor_user_id and p_decision = 'recommend' then return jsonb_build_object('status', 'in_review', 'replayed', true); end if;
    raise exception 'the version has already been reviewed' using errcode = 'P0409';
  end if;
  if p_decision = 'reject' then
    update public.exam_question_versions set status = 'rejected', rejected_by = p_actor_user_id, rejected_at = now(), decision_note = btrim(p_note), reviewed_by = null where id = v.id;
  else
    update public.exam_question_versions set reviewed_by = p_actor_user_id, reviewed_at = now(), review_note = btrim(p_note) where id = v.id;
  end if;
  perform private.audit(p_tenant_id, 'exams.question.reviewed', 'exam_question_version', v.id::text, jsonb_build_object('decision', p_decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', case when p_decision = 'reject' then 'rejected' else 'in_review' end, 'replayed', false);
end $$;
revoke all on function public.review_exam_question_version(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_exam_question_version(uuid, uuid, uuid, text, text) to service_role;

-- Approver: a third person (not the author, not the reviewer). Approving retires the previously approved version of the same question.
create function public.approve_exam_question_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_question_versions%rowtype;
begin
  if p_decision not in ('approve','reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a decision needs a note' using errcode = '22023'; end if;
  select * into v from public.exam_question_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'question version not found' using errcode = 'P0404'; end if;
  if v.status = 'approved' and v.approved_by = p_actor_user_id and p_decision = 'approve' then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if v.status <> 'in_review' then raise exception 'the version is %', v.status using errcode = 'P0409'; end if;
  if v.created_by = p_actor_user_id then raise exception 'an author cannot approve their own question' using errcode = '42501'; end if;
  if p_decision = 'reject' then
    update public.exam_question_versions set status = 'rejected', rejected_by = p_actor_user_id, rejected_at = now(), decision_note = btrim(p_note) where id = v.id;
    perform private.audit(p_tenant_id, 'exams.question.rejected', 'exam_question_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
    return jsonb_build_object('status', 'rejected', 'replayed', false);
  end if;
  if v.reviewed_by is null then raise exception 'the version needs a peer review before approval' using errcode = 'P0422'; end if;
  if v.reviewed_by = p_actor_user_id then raise exception 'the reviewer cannot also approve' using errcode = '42501'; end if;
  update public.exam_question_versions set status = 'retired', retired_at = now(), retired_reason = 'superseded by version ' || v.version
   where tenant_id = p_tenant_id and question_id = v.question_id and status = 'approved' and id <> v.id;
  update public.exam_question_versions set status = 'approved', approved_by = p_actor_user_id, approved_at = now(), decision_note = btrim(p_note) where id = v.id;
  perform private.audit(p_tenant_id, 'exams.question.approved', 'exam_question_version', v.id::text, jsonb_build_object('version', v.version), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_exam_question_version(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.approve_exam_question_version(uuid, uuid, uuid, text, text) to service_role;

-- Retiring keeps every version and every paper that used it.
create function public.retire_exam_question(p_tenant_id uuid, p_actor_user_id uuid, p_question_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q public.exam_questions%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'retiring needs a reason' using errcode = '22023'; end if;
  select * into q from public.exam_questions where tenant_id = p_tenant_id and id = p_question_id for update;
  if not found then raise exception 'question not found' using errcode = 'P0404'; end if;
  if q.status = 'retired' then return jsonb_build_object('status', 'retired', 'replayed', true); end if;
  update public.exam_question_versions set status = 'retired', retired_at = now(), retired_reason = btrim(p_reason) where tenant_id = p_tenant_id and question_id = q.id and status = 'approved';
  update public.exam_questions set status = 'retired', retired_by = p_actor_user_id, retired_at = now(), retired_reason = btrim(p_reason) where id = q.id;
  perform private.audit(p_tenant_id, 'exams.question.retired', 'exam_question', q.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'retired', 'replayed', false);
end $$;
revoke all on function public.retire_exam_question(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.retire_exam_question(uuid, uuid, uuid, text) to service_role;

-- Reads. Content never includes the answer key; the key is a separate, audited call.
create function public.get_exam_question_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid, p_include_key boolean default false, p_key_authorised boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_question_versions%rowtype; q public.exam_questions%rowtype; k public.exam_question_answer_keys%rowtype; v_out jsonb;
begin
  select * into v from public.exam_question_versions where tenant_id = p_tenant_id and id = p_version_id;
  if not found then raise exception 'question version not found' using errcode = 'P0404'; end if;
  select * into q from public.exam_questions where id = v.question_id;
  v_out := jsonb_build_object('question_id', q.id, 'code', q.code, 'subject_id', q.subject_id, 'class_id', q.class_id, 'topic_id', q.topic_id, 'subtopic', q.subtopic, 'version_id', v.id, 'version', v.version,
    'status', v.status, 'question_type', v.question_type, 'body', v.body, 'options', v.options, 'marks', v.marks, 'negative_marks', v.negative_marks, 'difficulty', v.difficulty, 'bloom_level', v.bloom_level,
    'language', v.language, 'source', v.source, 'tags', to_jsonb(v.tags), 'created_by', v.created_by, 'reviewed_by', v.reviewed_by, 'approved_by', v.approved_by, 'created_at', v.created_at,
    'submitted_at', v.submitted_at, 'reviewed_at', v.reviewed_at, 'approved_at', v.approved_at,
    'outcome_ids', coalesce((select jsonb_agg(competency_id order by competency_id) from public.exam_question_outcomes where version_id = v.id), '[]'::jsonb));
  if p_include_key then
    if not (p_key_authorised or v.created_by = p_actor_user_id) then raise exception 'not allowed to read answer keys' using errcode = '42501'; end if;
    select * into k from public.exam_question_answer_keys where tenant_id = p_tenant_id and version_id = v.id;
    v_out := v_out || jsonb_build_object('answer', k.answer, 'explanation', k.explanation);
    perform private.audit(p_tenant_id, 'exams.question.key_read', 'exam_question_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  end if;
  return v_out;
end $$;
revoke all on function public.get_exam_question_version(uuid, uuid, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.get_exam_question_version(uuid, uuid, uuid, boolean, boolean) to service_role;

create function public.search_exam_questions(p_tenant_id uuid, p_filters jsonb default '{}'::jsonb, p_limit integer default 50, p_offset integer default 0) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(r order by r->>'code', (r->>'version')::int), '[]'::jsonb) from (
    select jsonb_build_object('question_id', q.id, 'code', q.code, 'version_id', v.id, 'version', v.version, 'status', v.status, 'question_type', v.question_type, 'marks', v.marks,
             'difficulty', v.difficulty, 'bloom_level', v.bloom_level, 'language', v.language, 'subject_id', q.subject_id, 'class_id', q.class_id, 'topic_id', q.topic_id, 'tags', to_jsonb(v.tags),
             'preview', left(v.body->>'text', 120)) as r
      from public.exam_questions q join public.exam_question_versions v on v.tenant_id = q.tenant_id and v.question_id = q.id
     where q.tenant_id = p_tenant_id
       and (p_filters->>'subject_id' is null or q.subject_id = (p_filters->>'subject_id')::uuid)
       and (p_filters->>'class_id' is null or q.class_id = (p_filters->>'class_id')::uuid)
       and (p_filters->>'topic_id' is null or q.topic_id = (p_filters->>'topic_id')::uuid)
       and (p_filters->>'status' is null or v.status = p_filters->>'status')
       and (p_filters->>'question_type' is null or v.question_type = p_filters->>'question_type')
       and (p_filters->>'difficulty' is null or v.difficulty = p_filters->>'difficulty')
       and (p_filters->>'tag' is null or (p_filters->>'tag') = any(v.tags))
       and (p_filters->>'text' is null or v.body->>'text' ilike '%' || replace(replace(p_filters->>'text', '%', ''), '_', '') || '%')
     order by q.code, v.version limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) s
$$;
revoke all on function public.search_exam_questions(uuid, jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.search_exam_questions(uuid, jsonb, integer, integer) to service_role;

-- ===========================================================================
-- H. Blueprint validation, pool and coverage
-- ===========================================================================
create function private.exam_blueprint_check_inner(p_tenant_id uuid, p_subject_id uuid, p_class_id uuid, p_cfg jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_err jsonb := '[]'::jsonb; sec jsonb; slot jsonb; v_codes text[] := '{}'; v_total numeric := 0; v_sec numeric; v_qn integer; v_marks numeric[]; v_si integer; v_neg text; x text; v_cnt integer;
  v_objective text[] := array['mcq','msq','true_false','numerical']; v_types text[] := array['mcq','msq','true_false','numerical','short_answer','long_answer','fill_blank','match_following'];
  d jsonb; v_minsum numeric := 0;
  procedure_err text;
begin
  if private.jt(p_cfg) <> 'object' then return jsonb_build_array(jsonb_build_object('code', 'config_not_object', 'message', 'the blueprint configuration must be an object')); end if;
  if private.jt(p_cfg->'total_marks') <> 'number' or (p_cfg->>'total_marks')::numeric <= 0 or (p_cfg->>'total_marks')::numeric > 1000 then v_err := v_err || jsonb_build_object('code', 'total_marks', 'message', 'total_marks must be a number between 0 and 1000'); end if;
  if private.jt(p_cfg->'duration_minutes') <> 'number' or (p_cfg->>'duration_minutes')::numeric < 1 or (p_cfg->>'duration_minutes')::numeric > 480 or (p_cfg->>'duration_minutes')::numeric <> trunc((p_cfg->>'duration_minutes')::numeric) then v_err := v_err || jsonb_build_object('code', 'duration', 'message', 'duration_minutes must be a whole number of minutes between 1 and 480'); end if;
  if private.jt(p_cfg->'sections') <> 'array' or jsonb_array_length(p_cfg->'sections') not between 1 and 12 then
    return v_err || jsonb_build_object('code', 'sections', 'message', 'a blueprint needs 1 to 12 sections');
  end if;
  v_neg := coalesce(p_cfg->'negative_marking'->>'mode', 'none');
  if v_neg not in ('none','question','fixed') then v_err := v_err || jsonb_build_object('code', 'negative_mode', 'message', 'negative_marking.mode must be none, question or fixed'); end if;
  if v_neg = 'fixed' and (private.jt(p_cfg->'negative_marking'->'fraction') <> 'number' or (p_cfg->'negative_marking'->>'fraction')::numeric <= 0 or (p_cfg->'negative_marking'->>'fraction')::numeric > 1) then v_err := v_err || jsonb_build_object('code', 'negative_fraction', 'message', 'a fixed negative marking needs a fraction in (0, 1]'); end if;
  if coalesce(p_cfg->'partial_credit'->>'msq', 'none') not in ('none','proportional','proportional_no_wrong') or coalesce(p_cfg->'partial_credit'->>'match_following', 'none') not in ('none','proportional') then v_err := v_err || jsonb_build_object('code', 'partial_credit', 'message', 'unsupported partial-credit policy'); end if;
  if p_cfg->>'language' is not null and p_cfg->>'language' !~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$' then v_err := v_err || jsonb_build_object('code', 'language', 'message', 'invalid language code'); end if;

  for sec in select * from jsonb_array_elements(p_cfg->'sections') loop
    if coalesce(sec->>'code', '') !~ '^[A-Z][A-Z0-9]{0,5}$' or (sec->>'code') = any(v_codes) then v_err := v_err || jsonb_build_object('code', 'section_code', 'message', 'section codes must be unique, upper-case, up to 6 characters'); continue; end if;
    v_codes := v_codes || (sec->>'code');
    if private.jt(sec->'slots') <> 'array' or jsonb_array_length(sec->'slots') not between 1 and 12 then v_err := v_err || jsonb_build_object('code', 'slots', 'section', sec->>'code', 'message', 'a section needs 1 to 12 question slots'); continue; end if;
    v_sec := 0; v_qn := 0; v_marks := '{}'; v_si := 0;
    for slot in select * from jsonb_array_elements(sec->'slots') loop
      v_si := v_si + 1;
      if coalesce(slot->>'question_type', '') <> all(v_types) or private.jt(slot->'count') <> 'number' or (slot->>'count')::numeric not between 1 and 100 or (slot->>'count')::numeric <> trunc((slot->>'count')::numeric)
         or private.jt(slot->'marks_each') <> 'number' or (slot->>'marks_each')::numeric <= 0 or (slot->>'marks_each')::numeric > 100 then
        v_err := v_err || jsonb_build_object('code', 'slot_shape', 'section', sec->>'code', 'slot', v_si, 'message', 'a slot needs a supported question_type, a whole count of 1 to 100 and positive marks_each'); continue;
      end if;
      if coalesce((slot->>'alternatives')::integer, 1) not between 1 and 3 then v_err := v_err || jsonb_build_object('code', 'alternatives', 'section', sec->>'code', 'slot', v_si, 'message', 'alternatives (internal choice) must be 1 to 3'); end if;
      if slot->>'question_type' = any(v_objective) and (slot->>'marks_each')::numeric > 5 and slot->>'question_type' <> 'numerical' then v_err := v_err || jsonb_build_object('code', 'unsuitable_marks', 'section', sec->>'code', 'slot', v_si, 'message', 'an objective question worth more than 5 marks is an unsuitable combination'); end if;
      if slot->>'question_type' = 'true_false' and coalesce((slot->>'alternatives')::integer, 1) > 1 then v_err := v_err || jsonb_build_object('code', 'unsuitable_choice', 'section', sec->>'code', 'slot', v_si, 'message', 'internal choice is not meaningful for true/false questions'); end if;
      if v_neg <> 'none' and not (slot->>'question_type' = any(v_objective)) then v_err := v_err || jsonb_build_object('code', 'unsuitable_negative', 'section', sec->>'code', 'slot', v_si, 'message', 'negative marking is unsuitable for ' || (slot->>'question_type') || ' questions'); end if;
      if slot->'difficulty' is not null and (private.jt(slot->'difficulty') <> 'array' or exists (select 1 from jsonb_array_elements_text(slot->'difficulty') d2 where d2 not in ('easy','medium','hard'))) then v_err := v_err || jsonb_build_object('code', 'slot_difficulty', 'section', sec->>'code', 'slot', v_si, 'message', 'difficulty must be an array of easy, medium, hard'); end if;
      if slot->'bloom' is not null and (private.jt(slot->'bloom') <> 'array' or exists (select 1 from jsonb_array_elements_text(slot->'bloom') b2 where b2 not in ('remember','understand','apply','analyze','evaluate','create'))) then v_err := v_err || jsonb_build_object('code', 'slot_bloom', 'section', sec->>'code', 'slot', v_si, 'message', 'bloom must be an array of cognitive levels'); end if;
      if slot->'topic_ids' is not null then
        if private.jt(slot->'topic_ids') <> 'array' then v_err := v_err || jsonb_build_object('code', 'slot_topics', 'section', sec->>'code', 'slot', v_si, 'message', 'topic_ids must be an array');
        else
          for x in select jsonb_array_elements_text(slot->'topic_ids') loop
            begin select count(*) into v_cnt from public.curriculum_topics t join public.curriculum_chapters c on c.tenant_id = t.tenant_id and c.id = t.chapter_id where t.tenant_id = p_tenant_id and t.id = x::uuid and c.subject_id = p_subject_id and c.class_id = p_class_id;
            exception when others then v_cnt := 0; end;
            if v_cnt = 0 then v_err := v_err || jsonb_build_object('code', 'slot_topic_unknown', 'section', sec->>'code', 'slot', v_si, 'message', 'a topic does not belong to the blueprint''s subject and class'); end if;
          end loop;
        end if;
      end if;
      if slot->'outcome_ids' is not null then
        if private.jt(slot->'outcome_ids') <> 'array' then v_err := v_err || jsonb_build_object('code', 'slot_outcomes', 'section', sec->>'code', 'slot', v_si, 'message', 'outcome_ids must be an array');
        else
          for x in select jsonb_array_elements_text(slot->'outcome_ids') loop
            begin select count(*) into v_cnt from public.competencies c where c.tenant_id = p_tenant_id and c.id = x::uuid and c.subject_id = p_subject_id and c.class_id = p_class_id; exception when others then v_cnt := 0; end;
            if v_cnt = 0 then v_err := v_err || jsonb_build_object('code', 'slot_outcome_unknown', 'section', sec->>'code', 'slot', v_si, 'message', 'a learning outcome does not belong to the blueprint''s subject and class'); end if;
          end loop;
        end if;
      end if;
      v_qn := v_qn + (slot->>'count')::integer;
      v_sec := v_sec + (slot->>'count')::numeric * (slot->>'marks_each')::numeric;
      v_marks := v_marks || (slot->>'marks_each')::numeric;
    end loop;
    if sec->'attempt' is not null then
      if private.jt(sec->'attempt') <> 'number' or (sec->>'attempt')::numeric < 1 or (sec->>'attempt')::numeric > v_qn or (sec->>'attempt')::numeric <> trunc((sec->>'attempt')::numeric) then
        v_err := v_err || jsonb_build_object('code', 'attempt', 'section', sec->>'code', 'message', 'attempt must be a whole number from 1 to the number of questions in the section');
      elsif (select count(distinct m) from unnest(v_marks) m) <> 1 then
        v_err := v_err || jsonb_build_object('code', 'attempt_mixed_marks', 'section', sec->>'code', 'message', 'optional questions need the same marks for every question in the section');
      else v_sec := (sec->>'attempt')::numeric * v_marks[1]; end if;
    end if;
    if private.jt(sec->'marks') <> 'number' or (sec->>'marks')::numeric <> v_sec then
      v_err := v_err || jsonb_build_object('code', 'section_marks', 'section', sec->>'code', 'message', format('section %s is declared as %s marks but its questions total %s', sec->>'code', sec->>'marks', v_sec), 'declared', sec->'marks', 'computed', v_sec);
    end if;
    v_total := v_total + v_sec;
  end loop;
  if private.jt(p_cfg->'total_marks') = 'number' and (p_cfg->>'total_marks')::numeric <> v_total then
    v_err := v_err || jsonb_build_object('code', 'total_marks_mismatch', 'message', format('total_marks is %s but the sections total %s', p_cfg->>'total_marks', v_total), 'declared', p_cfg->'total_marks', 'computed', v_total);
  end if;
  d := p_cfg->'distribution';
  if d is not null then
    if private.jt(d) <> 'object' then v_err := v_err || jsonb_build_object('code', 'distribution', 'message', 'distribution must be an object');
    else
      for x in select unnest(array['difficulty','bloom']) loop
        if d->x is not null then
          if private.jt(d->x) <> 'object' or exists (select 1 from jsonb_each(d->x) e where private.jt(e.value) <> 'object' or coalesce((e.value->>'min_pct')::numeric, 0) < 0 or coalesce((e.value->>'max_pct')::numeric, 100) > 100 or coalesce((e.value->>'min_pct')::numeric, 0) > coalesce((e.value->>'max_pct')::numeric, 100)) then
            v_err := v_err || jsonb_build_object('code', 'distribution_' || x, 'message', x || ' distribution needs min_pct <= max_pct within 0..100');
          else
            select coalesce(sum(coalesce((e.value->>'min_pct')::numeric, 0)), 0) into v_minsum from jsonb_each(d->x) e;
            if v_minsum > 100 then v_err := v_err || jsonb_build_object('code', 'distribution_' || x || '_sum', 'message', x || ' minimum percentages exceed 100'); end if;
          end if;
        end if;
      end loop;
      if d->'topics' is not null and (private.jt(d->'topics') <> 'array' or exists (select 1 from jsonb_array_elements(d->'topics') e where private.jt(e) <> 'object' or coalesce((e->>'min_marks')::numeric, 0) > coalesce((e->>'max_marks')::numeric, 1000000))) then
        v_err := v_err || jsonb_build_object('code', 'distribution_topics', 'message', 'topic distribution needs min_marks <= max_marks');
      end if;
    end if;
  end if;
  return v_err;
end $$;
revoke all on function private.exam_blueprint_check_inner(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
create function private.exam_blueprint_check(p_tenant_id uuid, p_subject_id uuid, p_class_id uuid, p_cfg jsonb) returns jsonb language plpgsql stable security definer set search_path = ''
as $$ begin return private.exam_blueprint_check_inner(p_tenant_id, p_subject_id, p_class_id, p_cfg);
exception when others then return jsonb_build_array(jsonb_build_object('code', 'malformed', 'message', 'the blueprint configuration is malformed: ' || sqlerrm)); end $$;
revoke all on function private.exam_blueprint_check(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

create function private.exam_slot_pool(p_tenant_id uuid, p_subject_id uuid, p_class_id uuid, p_lang text, p_slot jsonb) returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(v.id order by v.id), '{}') from public.exam_question_versions v join public.exam_questions q on q.tenant_id = v.tenant_id and q.id = v.question_id
   where v.tenant_id = p_tenant_id and v.status = 'approved' and q.status = 'active' and q.subject_id = p_subject_id and q.class_id = p_class_id
     and v.question_type = p_slot->>'question_type' and v.marks = (p_slot->>'marks_each')::numeric and v.content_sha is not null
     and (p_lang is null or v.language = p_lang)
     and (p_slot->'difficulty' is null or v.difficulty in (select jsonb_array_elements_text(p_slot->'difficulty')))
     and (p_slot->'bloom' is null or v.bloom_level in (select jsonb_array_elements_text(p_slot->'bloom')))
     and (p_slot->'topic_ids' is null or q.topic_id::text in (select jsonb_array_elements_text(p_slot->'topic_ids')))
     and (p_slot->'outcome_ids' is null or exists (select 1 from public.exam_question_outcomes o where o.version_id = v.id and o.competency_id::text in (select jsonb_array_elements_text(p_slot->'outcome_ids'))))
$$;
revoke all on function private.exam_slot_pool(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

-- Builds the complete generation input (pools + question metadata). Selection is a pure function of this snapshot.
create function private.exam_paper_snapshot(p_tenant_id uuid, p_subject_id uuid, p_class_id uuid, p_cfg jsonb, p_sets integer, p_overlap boolean) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare sec jsonb; slot jsonb; v_si integer; v_pools jsonb := '{}'::jsonb; v_pool uuid[]; v_all uuid[] := '{}'; v_meta jsonb; v_labels jsonb;
begin
  for sec in select * from jsonb_array_elements(p_cfg->'sections') loop
    v_si := 0;
    for slot in select * from jsonb_array_elements(sec->'slots') loop
      v_si := v_si + 1;
      v_pool := private.exam_slot_pool(p_tenant_id, p_subject_id, p_class_id, p_cfg->>'language', slot);
      v_pools := v_pools || jsonb_build_object((sec->>'code') || ':' || v_si, to_jsonb(v_pool));
      v_all := v_all || v_pool;
    end loop;
  end loop;
  select coalesce(jsonb_object_agg(v.id::text, jsonb_build_object('q', v.question_id, 'fp', v.fingerprint, 'd', v.difficulty, 'b', v.bloom_level, 't', q.topic_id, 'm', v.marks, 'ty', v.question_type, 'sha', v.content_sha)), '{}'::jsonb) into v_meta
    from public.exam_question_versions v join public.exam_questions q on q.tenant_id = v.tenant_id and q.id = v.question_id where v.tenant_id = p_tenant_id and v.id = any(v_all);
  select jsonb_agg(chr(64 + i)) into v_labels from generate_series(1, p_sets) i;
  return jsonb_build_object('config', p_cfg, 'sets', p_sets, 'labels', v_labels, 'allow_overlap', p_overlap, 'pools', v_pools, 'questions', v_meta);
end $$;
revoke all on function private.exam_paper_snapshot(uuid, uuid, uuid, jsonb, integer, boolean) from public, anon, authenticated;

-- Coverage: per slot, and per (type, marks) group across slots that compete for the same pool. Actionable: names the slot and the shortfall.
create function private.exam_paper_coverage(p_snap jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare sec jsonb; slot jsonb; v_si integer; k text; v_need integer; v_have integer; v_rows jsonb := '[]'::jsonb; v_mult integer; v_g record; v_union integer;
begin
  v_mult := case when (p_snap->>'allow_overlap')::boolean then 1 else (p_snap->>'sets')::integer end;
  for sec in select * from jsonb_array_elements(p_snap->'config'->'sections') loop
    v_si := 0;
    for slot in select * from jsonb_array_elements(sec->'slots') loop
      v_si := v_si + 1; k := (sec->>'code') || ':' || v_si;
      v_need := (slot->>'count')::integer * coalesce((slot->>'alternatives')::integer, 1) * v_mult;
      v_have := jsonb_array_length(p_snap->'pools'->k);
      v_rows := v_rows || jsonb_build_object('section', sec->>'code', 'slot', v_si, 'question_type', slot->>'question_type', 'marks_each', slot->'marks_each', 'needed', v_need, 'available', v_have,
        'shortfall', greatest(v_need - v_have, 0), 'filters', slot - 'count' - 'marks_each' - 'question_type' - 'alternatives');
    end loop;
  end loop;
  for v_g in select r->>'question_type' as ty, r->>'marks_each' as m, sum((r->>'needed')::int) as need
               from jsonb_array_elements(v_rows) r group by 1, 2 loop
    select count(distinct vid) into v_union from (
      select jsonb_array_elements_text(p_snap->'pools'->((s->>'code') || ':' || i)) as vid
        from jsonb_array_elements(p_snap->'config'->'sections') s, lateral jsonb_array_elements(s->'slots') with ordinality as sl(slot, i)
       where sl.slot->>'question_type' = v_g.ty and (sl.slot->>'marks_each')::numeric = v_g.m::numeric) u;
    if v_g.need > v_union then
      v_rows := v_rows || jsonb_build_object('section', '*', 'slot', 0, 'question_type', v_g.ty, 'marks_each', v_g.m::numeric, 'needed', v_g.need, 'available', v_union, 'shortfall', v_g.need - v_union, 'filters', '{}'::jsonb, 'group', true);
    end if;
  end loop;
  return v_rows;
end $$;
revoke all on function private.exam_paper_coverage(jsonb) from public, anon, authenticated;

-- Deterministic selection. A pure function of (snapshot, seed, attempt): the same inputs always give the same paper. No unrecorded randomness.
create function private.exam_select_paper(p_snap jsonb, p_seed text, p_attempt integer) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_seed text := private.exam_sha_text(p_seed || '#' || p_attempt); lbl text; sec jsonb; slot jsonb; v_si integer; k text; v_sets jsonb := '[]'::jsonb; v_items jsonb; v_set_q uuid[]; v_set_fp text[];
  v_all_q uuid[] := '{}'; v_pick uuid; v_n integer; v_alts integer; v_cnt integer; v_pos integer; a integer; v_meta jsonb; v_overlap boolean := (p_snap->>'allow_overlap')::boolean;
  v_dist jsonb := p_snap->'config'->'distribution'; v_tot numeric; r record; v_have integer;
begin
  for lbl in select jsonb_array_elements_text(p_snap->'labels') loop
    v_items := '[]'::jsonb; v_set_q := '{}'; v_set_fp := '{}';
    for sec in select * from jsonb_array_elements(p_snap->'config'->'sections') loop
      v_si := 0; v_pos := 0;
      for slot in select * from jsonb_array_elements(sec->'slots') loop
        v_si := v_si + 1; k := (sec->>'code') || ':' || v_si; v_cnt := (slot->>'count')::integer; v_alts := coalesce((slot->>'alternatives')::integer, 1);
        for v_n in 1..v_cnt loop
          v_pos := v_pos + 1;
          for a in 0..v_alts - 1 loop
            select e.vid::uuid into v_pick from jsonb_array_elements_text(p_snap->'pools'->k) e(vid)
              where not ((p_snap->'questions'->e.vid->>'q')::uuid = any(v_set_q)) and not ((p_snap->'questions'->e.vid->>'fp') = any(v_set_fp))
                and (v_overlap or not ((p_snap->'questions'->e.vid->>'q')::uuid = any(v_all_q)))
              order by private.exam_sha_text(v_seed || ':' || lbl || ':' || k || ':' || e.vid), e.vid limit 1;
            if v_pick is null then
              select jsonb_array_length(p_snap->'pools'->k) into v_have;
              return jsonb_build_object('error', 'coverage', 'set', lbl, 'section', sec->>'code', 'slot', v_si, 'available', v_have, 'message', format('slot %s of section %s ran out of distinct eligible questions (set %s)', v_si, sec->>'code', lbl));
            end if;
            v_meta := p_snap->'questions'->(v_pick::text);
            v_set_q := v_set_q || (v_meta->>'q')::uuid; v_set_fp := v_set_fp || (v_meta->>'fp');
            v_items := v_items || jsonb_build_object('section', sec->>'code', 'slot', v_si, 'number', v_pos, 'alternative', a, 'version_id', v_pick, 'question_id', v_meta->>'q', 'marks', v_meta->'m');
          end loop;
        end loop;
      end loop;
    end loop;
    -- distribution constraints on the main (non-alternative) questions
    if v_dist is not null then
      select coalesce(sum((i->>'marks')::numeric), 0) into v_tot from jsonb_array_elements(v_items) i where (i->>'alternative')::int = 0;
      for r in select 'difficulty' as dim, p_snap->'questions'->(i->>'version_id')->>'d' as val, sum((i->>'marks')::numeric) as m from jsonb_array_elements(v_items) i where (i->>'alternative')::int = 0 group by 2
               union all select 'bloom', p_snap->'questions'->(i->>'version_id')->>'b', sum((i->>'marks')::numeric) from jsonb_array_elements(v_items) i where (i->>'alternative')::int = 0 group by 2 loop
        if v_dist->r.dim->r.val is not null and v_tot > 0 and (r.m * 100 / v_tot > coalesce((v_dist->r.dim->r.val->>'max_pct')::numeric, 100) + 0.0001) then
          return jsonb_build_object('error', 'distribution', 'set', lbl, 'message', format('%s "%s" is %s%% of the marks, above the allowed %s%%', r.dim, r.val, round(r.m * 100 / v_tot, 1), v_dist->r.dim->r.val->>'max_pct'));
        end if;
      end loop;
      for r in select e.key as dim, d.key as val, coalesce((d.value->>'min_pct')::numeric, 0) as mn
                 from jsonb_each(v_dist) e, lateral jsonb_each(case when e.key in ('difficulty','bloom') then e.value else '{}'::jsonb end) d loop
        if r.mn > 0 and v_tot > 0 and coalesce((select sum((i->>'marks')::numeric) from jsonb_array_elements(v_items) i
             where (i->>'alternative')::int = 0 and p_snap->'questions'->(i->>'version_id')->>(case r.dim when 'difficulty' then 'd' else 'b' end) = r.val), 0) * 100 / v_tot < r.mn - 0.0001 then
          return jsonb_build_object('error', 'distribution', 'set', lbl, 'message', format('%s "%s" is below the required %s%% of the marks', r.dim, r.val, r.mn));
        end if;
      end loop;
      if v_dist->'topics' is not null then
        for r in select e->>'topic_id' as tid, coalesce((e->>'min_marks')::numeric, 0) as mn, coalesce((e->>'max_marks')::numeric, 1000000) as mx from jsonb_array_elements(v_dist->'topics') e loop
          select coalesce(sum((i->>'marks')::numeric), 0) into v_tot from jsonb_array_elements(v_items) i where (i->>'alternative')::int = 0 and p_snap->'questions'->(i->>'version_id')->>'t' = r.tid;
          if v_tot < r.mn or v_tot > r.mx then return jsonb_build_object('error', 'distribution', 'set', lbl, 'message', format('topic %s carries %s marks, outside %s..%s', r.tid, v_tot, r.mn, r.mx)); end if;
        end loop;
      end if;
    end if;
    v_sets := v_sets || jsonb_build_object('label', lbl, 'items', v_items);
    if not v_overlap then v_all_q := v_all_q || v_set_q; end if;
  end loop;
  return jsonb_build_object('ok', true, 'sets', v_sets);
end $$;
revoke all on function private.exam_select_paper(jsonb, text, integer) from public, anon, authenticated;

-- ===========================================================================
-- I. Blueprint RPCs
-- ===========================================================================
create function public.create_exam_blueprint(p_tenant_id uuid, p_actor_user_id uuid, p_code text, p_name text, p_subject_id uuid, p_class_id uuid, p_config jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.exam_blueprints%rowtype; v_id uuid;
begin
  if not exists (select 1 from public.subjects where tenant_id = p_tenant_id and id = p_subject_id) or not exists (select 1 from public.classes where tenant_id = p_tenant_id and id = p_class_id) then raise exception 'subject or class not found' using errcode = 'P0404'; end if;
  if private.jt(p_config) <> 'object' then raise exception 'the configuration must be an object' using errcode = '22023'; end if;
  insert into public.exam_blueprints (tenant_id, code, name, subject_id, class_id, created_by) values (p_tenant_id, p_code, p_name, p_subject_id, p_class_id, p_actor_user_id) returning * into b;
  insert into public.exam_blueprint_versions (tenant_id, blueprint_id, version, config, created_by) values (p_tenant_id, b.id, 1, p_config, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'exams.blueprint.created', 'exam_blueprint', b.id::text, jsonb_build_object('code', p_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'blueprint_id', b.id, 'version_id', v_id, 'version', 1);
end $$;
revoke all on function public.create_exam_blueprint(uuid, uuid, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_exam_blueprint(uuid, uuid, text, text, uuid, uuid, jsonb) to service_role;

create function public.revise_exam_blueprint(p_tenant_id uuid, p_actor_user_id uuid, p_blueprint_id uuid, p_config jsonb, p_change_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.exam_blueprints%rowtype; last public.exam_blueprint_versions%rowtype; v_id uuid;
begin
  if private.jt(p_config) <> 'object' then raise exception 'the configuration must be an object' using errcode = '22023'; end if;
  select * into b from public.exam_blueprints where tenant_id = p_tenant_id and id = p_blueprint_id for update;
  if not found then raise exception 'blueprint not found' using errcode = 'P0404'; end if;
  if b.status = 'retired' then raise exception 'a retired blueprint cannot be revised' using errcode = 'P0414'; end if;
  select * into last from public.exam_blueprint_versions where tenant_id = p_tenant_id and blueprint_id = b.id order by version desc limit 1;
  if last.status = 'in_review' then raise exception 'the blueprint is under review' using errcode = 'P0409'; end if;
  if last.status = 'draft' then
    if last.created_by <> p_actor_user_id then raise exception 'only the author can edit a draft' using errcode = '42501'; end if;
    update public.exam_blueprint_versions set config = p_config where id = last.id;
    return jsonb_build_object('status', 'applied', 'version_id', last.id, 'version', last.version, 'new_version', false);
  end if;
  if length(btrim(coalesce(p_change_note, ''))) < 5 then raise exception 'a new version of a decided blueprint needs a change note' using errcode = '22023'; end if;
  insert into public.exam_blueprint_versions (tenant_id, blueprint_id, version, config, change_note, created_by) values (p_tenant_id, b.id, last.version + 1, p_config, btrim(p_change_note), p_actor_user_id) returning id into v_id;
  return jsonb_build_object('status', 'applied', 'version_id', v_id, 'version', last.version + 1, 'new_version', true);
end $$;
revoke all on function public.revise_exam_blueprint(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.revise_exam_blueprint(uuid, uuid, uuid, jsonb, text) to service_role;

create function public.validate_exam_blueprint(p_tenant_id uuid, p_version_id uuid, p_sets integer default 1, p_allow_overlap boolean default false) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v public.exam_blueprint_versions%rowtype; b public.exam_blueprints%rowtype; v_err jsonb; v_snap jsonb; v_cov jsonb;
begin
  if p_sets not between 1 and 6 then raise exception 'sets must be 1 to 6' using errcode = '22023'; end if;
  select * into v from public.exam_blueprint_versions where tenant_id = p_tenant_id and id = p_version_id;
  if not found then raise exception 'blueprint version not found' using errcode = 'P0404'; end if;
  select * into b from public.exam_blueprints where id = v.blueprint_id;
  v_err := private.exam_blueprint_check(p_tenant_id, b.subject_id, b.class_id, v.config);
  if jsonb_array_length(v_err) > 0 then return jsonb_build_object('valid', false, 'errors', v_err, 'coverage', '[]'::jsonb, 'sufficient', false); end if;
  v_snap := private.exam_paper_snapshot(p_tenant_id, b.subject_id, b.class_id, v.config, p_sets, p_allow_overlap);
  v_cov := private.exam_paper_coverage(v_snap);
  return jsonb_build_object('valid', true, 'errors', '[]'::jsonb, 'coverage', v_cov, 'sufficient', not exists (select 1 from jsonb_array_elements(v_cov) c where (c->>'shortfall')::int > 0),
    'total_marks', v.config->'total_marks', 'duration_minutes', v.config->'duration_minutes');
end $$;
revoke all on function public.validate_exam_blueprint(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.validate_exam_blueprint(uuid, uuid, integer, boolean) to service_role;

create function public.submit_exam_blueprint_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_blueprint_versions%rowtype; b public.exam_blueprints%rowtype; v_err jsonb;
begin
  select * into v from public.exam_blueprint_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'blueprint version not found' using errcode = 'P0404'; end if;
  if v.status = 'in_review' then return jsonb_build_object('status', 'in_review', 'replayed', true); end if;
  if v.status <> 'draft' then raise exception 'only a draft can be submitted' using errcode = 'P0409'; end if;
  if v.created_by <> p_actor_user_id then raise exception 'only the author can submit a draft' using errcode = '42501'; end if;
  select * into b from public.exam_blueprints where id = v.blueprint_id;
  v_err := private.exam_blueprint_check(p_tenant_id, b.subject_id, b.class_id, v.config);
  if jsonb_array_length(v_err) > 0 then return jsonb_build_object('status', 'rejected', 'errors', v_err); end if;
  update public.exam_blueprint_versions set status = 'in_review', submitted_at = now(), config_sha = private.exam_sha_text(v.config::text) where id = v.id;
  perform private.audit(p_tenant_id, 'exams.blueprint.submitted', 'exam_blueprint_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'in_review', 'replayed', false);
end $$;
revoke all on function public.submit_exam_blueprint_version(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.submit_exam_blueprint_version(uuid, uuid, uuid) to service_role;

create function public.decide_exam_blueprint_version(p_tenant_id uuid, p_actor_user_id uuid, p_version_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v public.exam_blueprint_versions%rowtype;
begin
  if p_decision not in ('approve','reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'a decision needs a note' using errcode = '22023'; end if;
  select * into v from public.exam_blueprint_versions where tenant_id = p_tenant_id and id = p_version_id for update;
  if not found then raise exception 'blueprint version not found' using errcode = 'P0404'; end if;
  if v.status = 'approved' and v.approved_by = p_actor_user_id and p_decision = 'approve' then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if v.status <> 'in_review' then raise exception 'the version is %', v.status using errcode = 'P0409'; end if;
  if v.created_by = p_actor_user_id then raise exception 'an author cannot approve their own blueprint' using errcode = '42501'; end if;
  if p_decision = 'reject' then
    update public.exam_blueprint_versions set status = 'rejected', rejected_by = p_actor_user_id, rejected_at = now(), decision_note = btrim(p_note) where id = v.id;
  else
    update public.exam_blueprint_versions set status = 'retired', retired_at = now() where tenant_id = p_tenant_id and blueprint_id = v.blueprint_id and status = 'approved';
    update public.exam_blueprint_versions set status = 'approved', approved_by = p_actor_user_id, approved_at = now(), decision_note = btrim(p_note) where id = v.id;
  end if;
  perform private.audit(p_tenant_id, 'exams.blueprint.' || case when p_decision = 'approve' then 'approved' else 'rejected' end, 'exam_blueprint_version', v.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', case when p_decision = 'approve' then 'approved' else 'rejected' end, 'replayed', false);
end $$;
revoke all on function public.decide_exam_blueprint_version(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_exam_blueprint_version(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- J. Paper generation, verification, approval, publication, reads
-- ===========================================================================
create function public.generate_exam_paper(
  p_tenant_id uuid, p_actor_user_id uuid, p_schedule_id uuid, p_blueprint_version_id uuid, p_sets integer default 1, p_seed text default null,
  p_allow_overlap boolean default false, p_title text default null, p_idempotency_key text default null, p_reason text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.exam_schedules%rowtype; t public.exam_terms%rowtype; bv public.exam_blueprint_versions%rowtype; b public.exam_blueprints%rowtype; p public.exam_papers%rowtype; ex public.exam_paper_revisions%rowtype;
  v_snap jsonb; v_cov jsonb; v_seed text; v_att integer; v_res jsonb; v_log jsonb := '[]'::jsonb; v_rev integer; v_id uuid; v_set uuid; st jsonb; it jsonb; v_expected numeric; v_min_window integer;
  v_i integer; v_cfg jsonb; v_neg text; v_mneg numeric; v_scoring jsonb; v_total numeric; v_in_sha text; v_ok boolean := false; v_has_prior boolean; v_n integer;
begin
  if p_sets not between 1 and 6 then raise exception 'sets must be 1 to 6' using errcode = '22023'; end if;
  select * into s from public.exam_schedules where tenant_id = p_tenant_id and id = p_schedule_id;
  if not found then raise exception 'exam schedule not found' using errcode = 'P0404'; end if;
  select * into t from public.exam_terms where tenant_id = p_tenant_id and id = s.exam_term_id;
  if t.status = 'locked' then raise exception 'the examination is locked' using errcode = 'P0414'; end if;
  select * into bv from public.exam_blueprint_versions where tenant_id = p_tenant_id and id = p_blueprint_version_id;
  if not found then raise exception 'blueprint version not found' using errcode = 'P0404'; end if;
  if bv.status <> 'approved' then raise exception 'only an approved blueprint version can generate a paper' using errcode = 'P0422'; end if;
  select * into b from public.exam_blueprints where id = bv.blueprint_id;
  if b.subject_id <> s.subject_id or b.class_id <> s.class_id then raise exception 'the blueprint is for a different subject or class than this paper' using errcode = '22023'; end if;
  v_cfg := bv.config;

  -- serialise generation and publication per paper
  insert into public.exam_papers (tenant_id, exam_schedule_id, title, created_by)
  values (p_tenant_id, s.id, coalesce(nullif(btrim(coalesce(p_title, '')), ''), 'Question paper'), p_actor_user_id) on conflict (tenant_id, exam_schedule_id) do nothing;
  select * into p from public.exam_papers where tenant_id = p_tenant_id and exam_schedule_id = s.id for update;
  if p_idempotency_key is not null then
    select * into ex from public.exam_paper_revisions where tenant_id = p_tenant_id and paper_id = p.id and idempotency_key = p_idempotency_key;
    if found then
      if ex.blueprint_version_id <> bv.id or ex.set_count <> p_sets or ex.allow_overlap <> p_allow_overlap or (p_seed is not null and ex.seed <> p_seed) then raise exception 'the idempotency key was used with different inputs' using errcode = 'P0409'; end if;
      return jsonb_build_object('status', 'applied', 'replayed', true, 'revision_id', ex.id, 'revision', ex.revision, 'seed', ex.seed);
    end if;
  end if;
  if exists (select 1 from public.exam_paper_revisions where tenant_id = p_tenant_id and paper_id = p.id and status in ('draft','approved')) then raise exception 'an unpublished revision is already open; publish or withdraw it first' using errcode = 'P0409'; end if;
  select exists (select 1 from public.exam_paper_revisions where tenant_id = p_tenant_id and paper_id = p.id) into v_has_prior;
  if v_has_prior and length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'a paper revision needs a reason' using errcode = '22023'; end if;

  -- marks and time limits must reconcile with the examination
  select max_marks into v_expected from public.exam_components where tenant_id = p_tenant_id and exam_schedule_id = s.id and component_type = 'theory' order by sort_order, id limit 1;
  v_expected := coalesce(v_expected, s.max_theory_marks);
  if (v_cfg->>'total_marks')::numeric <> v_expected then
    return jsonb_build_object('status', 'rejected', 'reason', 'marks_mismatch', 'message', format('the blueprint totals %s marks but this examination paper is configured for %s', v_cfg->>'total_marks', v_expected));
  end if;
  select min(floor(extract(epoch from (ends_at - starts_at)) / 60))::integer into v_min_window from public.exam_sessions where tenant_id = p_tenant_id and exam_schedule_id = s.id and status <> 'cancelled';
  if (v_min_window is not null and (v_cfg->>'duration_minutes')::integer > v_min_window) or (s.duration_minutes is not null and (v_cfg->>'duration_minutes')::integer > s.duration_minutes) then
    return jsonb_build_object('status', 'rejected', 'reason', 'duration_exceeds_sitting', 'message', format('the blueprint needs %s minutes but the sitting allows %s', v_cfg->>'duration_minutes', least(coalesce(v_min_window, 100000), coalesce(s.duration_minutes, 100000))));
  end if;

  v_snap := private.exam_paper_snapshot(p_tenant_id, s.subject_id, s.class_id, v_cfg, p_sets, p_allow_overlap);
  v_cov := private.exam_paper_coverage(v_snap);
  if exists (select 1 from jsonb_array_elements(v_cov) c where (c->>'shortfall')::int > 0) then
    return jsonb_build_object('status', 'rejected', 'reason', 'insufficient_coverage', 'coverage', v_cov,
      'message', 'the question bank does not hold enough approved, eligible questions; see coverage for the slots and shortfall');
  end if;

  v_seed := coalesce(nullif(btrim(coalesce(p_seed, '')), ''), gen_random_uuid()::text);   -- recorded below: never an unrecorded random
  for v_i in 0..9 loop
    v_att := v_i;
    v_res := private.exam_select_paper(v_snap, v_seed, v_att);
    v_log := v_log || jsonb_build_object('attempt', v_att, 'outcome', case when v_res ? 'ok' then 'ok' else v_res->>'error' end, 'detail', v_res->'message');
    if v_res ? 'ok' then v_ok := true; exit; end if;
    if v_res->>'error' = 'coverage' then exit; end if;
  end loop;
  if not v_ok then return jsonb_build_object('status', 'rejected', 'reason', coalesce(v_res->>'error', 'generation_failed'), 'message', v_res->>'message', 'attempts', v_log); end if;

  select coalesce(max(revision), 0) + 1 into v_rev from public.exam_paper_revisions where tenant_id = p_tenant_id and paper_id = p.id;
  v_in_sha := private.exam_sha_text(v_snap::text);
  insert into public.exam_paper_revisions (tenant_id, paper_id, revision, blueprint_version_id, config_sha, seed, attempt, generator_version, set_count, allow_overlap, input_snapshot, input_sha256, generation_log,
      total_marks, duration_minutes, revision_reason, idempotency_key, created_by)
  values (p_tenant_id, p.id, v_rev, bv.id, bv.config_sha, v_seed, v_att, 'v1', p_sets, p_allow_overlap, v_snap, v_in_sha, jsonb_build_object('attempts', v_log, 'coverage', v_cov),
      (v_cfg->>'total_marks')::numeric, (v_cfg->>'duration_minutes')::integer, case when v_has_prior then btrim(p_reason) end, p_idempotency_key, p_actor_user_id) returning id into v_id;

  v_neg := coalesce(v_cfg->'negative_marking'->>'mode', 'none');
  for st in select * from jsonb_array_elements(v_res->'sets') loop
    insert into public.exam_paper_sets (tenant_id, revision_id, set_label, total_marks, question_count, set_sha)
    values (p_tenant_id, v_id, st->>'label', (v_cfg->>'total_marks')::numeric, (select count(*) from jsonb_array_elements(st->'items') i where (i->>'alternative')::int = 0),
            private.exam_sha_text((st->'items')::text)) returning id into v_set;
    for it in select * from jsonb_array_elements(st->'items') loop
      v_mneg := case v_neg when 'none' then 0 when 'fixed' then round((it->>'marks')::numeric * (v_cfg->'negative_marking'->>'fraction')::numeric, 2)
                  else (select negative_marks from public.exam_question_versions where id = (it->>'version_id')::uuid) end;
      v_scoring := jsonb_build_object('negative_mode', v_neg, 'partial_credit', coalesce(v_cfg->'partial_credit', '{}'::jsonb), 'question_type', v_snap->'questions'->(it->>'version_id')->>'ty');
      insert into public.exam_paper_items (tenant_id, set_id, section_code, question_number, alternative, slot_index, question_id, question_version_id, content_sha, marks, negative_marks, scoring)
      values (p_tenant_id, v_set, it->>'section', (it->>'number')::int, (it->>'alternative')::int, (it->>'slot')::int, (it->>'question_id')::uuid, (it->>'version_id')::uuid,
              v_snap->'questions'->(it->>'version_id')->>'sha', (it->>'marks')::numeric, v_mneg, v_scoring);
    end loop;
  end loop;
  perform private.audit(p_tenant_id, 'exams.paper.generated', 'exam_paper', p.id::text, jsonb_build_object('revision', v_rev, 'sets', p_sets, 'attempt', v_att), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'paper_id', p.id, 'revision_id', v_id, 'revision', v_rev, 'seed', v_seed, 'attempt', v_att, 'sets', p_sets, 'input_sha256', v_in_sha);
end $$;
revoke all on function public.generate_exam_paper(uuid, uuid, uuid, uuid, integer, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.generate_exam_paper(uuid, uuid, uuid, uuid, integer, text, boolean, text, text, text) to service_role;

-- Re-derives the paper from the RECORDED input snapshot, seed and attempt, and proves the stored items, the snapshot and the question content are all intact.
create function public.verify_exam_paper_revision(p_tenant_id uuid, p_revision_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype; v_res jsonb; v_mis integer := 0; v_stored integer; v_derived integer; v_content integer;
begin
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  v_res := private.exam_select_paper(r.input_snapshot, r.seed, r.attempt);
  if not (v_res ? 'ok') then return jsonb_build_object('reproducible', false, 'mismatches', -1, 'snapshot_intact', private.exam_sha_text(r.input_snapshot::text) = r.input_sha256, 'content_intact', false, 'error', v_res->>'message'); end if;
  select count(*) into v_stored from public.exam_paper_items i join public.exam_paper_sets s on s.tenant_id = i.tenant_id and s.id = i.set_id where s.revision_id = r.id;
  select coalesce(sum(jsonb_array_length(x->'items')), 0) into v_derived from jsonb_array_elements(v_res->'sets') x;
  select count(*) into v_mis from (
    select x->>'label' as lbl, i->>'section' as sec, (i->>'number')::int as num, (i->>'alternative')::int as alt, (i->>'version_id')::uuid as vid from jsonb_array_elements(v_res->'sets') x, jsonb_array_elements(x->'items') i
    except
    select s.set_label, it.section_code, it.question_number, it.alternative, it.question_version_id from public.exam_paper_items it join public.exam_paper_sets s on s.tenant_id = it.tenant_id and s.id = it.set_id where s.revision_id = r.id) d;
  select count(*) into v_content from public.exam_paper_items it join public.exam_paper_sets s on s.tenant_id = it.tenant_id and s.id = it.set_id join public.exam_question_versions v on v.id = it.question_version_id
   where s.revision_id = r.id and (v.content_sha is distinct from it.content_sha or it.content_sha <> r.input_snapshot->'questions'->(it.question_version_id::text)->>'sha');
  return jsonb_build_object('reproducible', v_mis = 0 and v_stored = v_derived, 'mismatches', v_mis + abs(v_stored - v_derived), 'snapshot_intact', private.exam_sha_text(r.input_snapshot::text) = r.input_sha256,
    'content_intact', v_content = 0, 'items', v_stored);
end $$;
revoke all on function public.verify_exam_paper_revision(uuid, uuid) from public, anon, authenticated;
grant execute on function public.verify_exam_paper_revision(uuid, uuid) to service_role;

create function public.approve_exam_paper_revision(p_tenant_id uuid, p_actor_user_id uuid, p_revision_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype; v jsonb;
begin
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id for update;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  if r.status = 'approved' and r.approved_by = p_actor_user_id then return jsonb_build_object('status', 'approved', 'replayed', true); end if;
  if r.status <> 'draft' then raise exception 'the revision is %', r.status using errcode = 'P0409'; end if;
  if r.created_by = p_actor_user_id then raise exception 'the person who generated a paper cannot approve it' using errcode = '42501'; end if;
  v := public.verify_exam_paper_revision(p_tenant_id, r.id);
  if not ((v->>'reproducible')::boolean and (v->>'snapshot_intact')::boolean and (v->>'content_intact')::boolean) then raise exception 'the paper does not verify: %', v using errcode = 'P0422'; end if;
  update public.exam_paper_revisions set status = 'approved', approved_by = p_actor_user_id, approved_at = now() where id = r.id;
  perform private.audit(p_tenant_id, 'exams.paper.approved', 'exam_paper_revision', r.id::text, jsonb_build_object('revision', r.revision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved', 'replayed', false);
end $$;
revoke all on function public.approve_exam_paper_revision(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_exam_paper_revision(uuid, uuid, uuid) to service_role;

create function public.publish_exam_paper_revision(p_tenant_id uuid, p_actor_user_id uuid, p_revision_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype; p public.exam_papers%rowtype; prev public.exam_paper_revisions%rowtype; v jsonb; s public.exam_schedules%rowtype;
begin
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  select * into p from public.exam_papers where tenant_id = p_tenant_id and id = r.paper_id for update;   -- serialises publication per paper
  select * into r from public.exam_paper_revisions where id = p_revision_id for update;
  if r.status = 'published' then return jsonb_build_object('status', 'published', 'replayed', true, 'revision', r.revision); end if;
  if r.status <> 'approved' then raise exception 'only an approved revision can be published (it is %)', r.status using errcode = 'P0409'; end if;
  v := public.verify_exam_paper_revision(p_tenant_id, r.id);
  if not ((v->>'reproducible')::boolean and (v->>'snapshot_intact')::boolean and (v->>'content_intact')::boolean) then raise exception 'the paper does not verify: %', v using errcode = 'P0422'; end if;
  select * into prev from public.exam_paper_revisions where tenant_id = p_tenant_id and paper_id = p.id and status = 'published' for update;
  if found then
    if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'replacing a published paper needs a reason' using errcode = '22023'; end if;
    update public.exam_paper_revisions set status = 'superseded', status_reason = 'replaced by revision ' || r.revision || ': ' || btrim(p_reason) where id = prev.id;
  end if;
  update public.exam_paper_revisions set status = 'published', published_by = p_actor_user_id, published_at = now() where id = r.id;
  select * into s from public.exam_schedules where id = p.exam_schedule_id;
  perform private.audit(p_tenant_id, 'exams.paper.published', 'exam_paper_revision', r.id::text, jsonb_build_object('revision', r.revision, 'replaces', prev.revision), p_actor_user_id, 'staff');
  -- the event never carries questions or answers
  perform public.emit_domain_event(p_tenant_id, 'examination.paper.published', jsonb_build_object('schema_version', 1, 'paper_id', p.id, 'revision_id', r.id, 'revision', r.revision, 'exam_schedule_id', p.exam_schedule_id, 'replaces_revision', prev.revision),
    'examination.paper.published:' || r.id::text);
  return jsonb_build_object('status', 'published', 'replayed', false, 'revision', r.revision, 'replaced_revision', prev.revision);
end $$;
revoke all on function public.publish_exam_paper_revision(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.publish_exam_paper_revision(uuid, uuid, uuid, text) to service_role;

create function public.withdraw_exam_paper_revision(p_tenant_id uuid, p_actor_user_id uuid, p_revision_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'withdrawing needs a reason' using errcode = '22023'; end if;
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id for update;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  if r.status = 'withdrawn' then return jsonb_build_object('status', 'withdrawn', 'replayed', true); end if;
  if r.status not in ('draft','approved') then raise exception 'a % revision cannot be withdrawn; publish a replacement instead', r.status using errcode = 'P0414'; end if;
  update public.exam_paper_revisions set status = 'withdrawn', status_reason = btrim(p_reason) where id = r.id;
  perform private.audit(p_tenant_id, 'exams.paper.withdrawn', 'exam_paper_revision', r.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'withdrawn', 'replayed', false);
end $$;
revoke all on function public.withdraw_exam_paper_revision(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_exam_paper_revision(uuid, uuid, uuid, text) to service_role;

create function public.attach_exam_paper_artifact(p_tenant_id uuid, p_actor_user_id uuid, p_revision_id uuid, p_artifact_ref text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype;
begin
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id for update;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  if p_artifact_ref is null or length(btrim(p_artifact_ref)) < 3 or btrim(p_artifact_ref) ~* '^https?://' then raise exception 'the artifact reference must be a private storage key, never a public URL' using errcode = '22023'; end if;
  if r.artifact_ref = btrim(p_artifact_ref) then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  if r.artifact_ref is not null then raise exception 'the artifact reference is already set' using errcode = 'P0414'; end if;
  update public.exam_paper_revisions set artifact_ref = btrim(p_artifact_ref) where id = r.id;
  perform private.audit(p_tenant_id, 'exams.paper.artifact_attached', 'exam_paper_revision', r.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false);
end $$;
revoke all on function public.attach_exam_paper_artifact(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.attach_exam_paper_artifact(uuid, uuid, uuid, text) to service_role;

-- Reads the paper (questions, never keys unless the caller is authorised for keys). Every read is audited.
create function public.read_exam_paper(p_tenant_id uuid, p_actor_user_id uuid, p_revision_id uuid, p_set_label text default 'A', p_include_key boolean default false, p_key_authorised boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.exam_paper_revisions%rowtype; st public.exam_paper_sets%rowtype; v_out jsonb;
begin
  select * into r from public.exam_paper_revisions where tenant_id = p_tenant_id and id = p_revision_id;
  if not found then raise exception 'paper revision not found' using errcode = 'P0404'; end if;
  select * into st from public.exam_paper_sets where tenant_id = p_tenant_id and revision_id = r.id and set_label = p_set_label;
  if not found then raise exception 'paper set not found' using errcode = 'P0404'; end if;
  if p_include_key and not p_key_authorised then raise exception 'not allowed to read answer keys' using errcode = '42501'; end if;
  select jsonb_build_object('revision_id', r.id, 'revision', r.revision, 'status', r.status, 'set', st.set_label, 'total_marks', st.total_marks, 'duration_minutes', r.duration_minutes,
      'items', coalesce(jsonb_agg(jsonb_build_object('section', i.section_code, 'number', i.question_number, 'alternative', i.alternative, 'question_type', v.question_type, 'body', v.body, 'options', v.options,
        'marks', i.marks, 'negative_marks', i.negative_marks, 'scoring', i.scoring, 'version_id', v.id) || case when p_include_key then jsonb_build_object('answer', k.answer, 'explanation', k.explanation) else '{}'::jsonb end
        order by i.section_code, i.question_number, i.alternative), '[]'::jsonb))
    into v_out
    from public.exam_paper_items i join public.exam_question_versions v on v.tenant_id = i.tenant_id and v.id = i.question_version_id
    left join public.exam_question_answer_keys k on p_include_key and k.tenant_id = v.tenant_id and k.version_id = v.id
   where i.tenant_id = p_tenant_id and i.set_id = st.id;
  perform private.audit(p_tenant_id, case when p_include_key then 'exams.paper.key_read' else 'exams.paper.read' end, 'exam_paper_revision', r.id::text, jsonb_build_object('set', p_set_label), p_actor_user_id, 'staff');
  return v_out;
end $$;
revoke all on function public.read_exam_paper(uuid, uuid, uuid, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.read_exam_paper(uuid, uuid, uuid, text, boolean, boolean) to service_role;
