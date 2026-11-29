-- DronaIQ Institutional AI / 037 — governed AI orchestration on top of the 034 school chatbot.
--
-- Additive only. Extends the 034 knowledge and chat tables (no duplicate chatbot, session or knowledge tables) and adds:
--   ai_tenant_quotas, ai_usage_logs, ai_agent_tasks, ai_action_proposals, chatbot_feedback.
-- Invariants:
--  * Clients are SELECT-only; every write is a SECURITY DEFINER RPC (search_path pinned) executable by service_role only.
--  * Usage logs are append-only. Task and proposal transitions are compare-and-set, so a double click cannot apply twice.
--  * An AI proposal is a draft until a person approves it; approving records the decision and publishes nothing by itself.
--  * The model never runs SQL: knowledge and context reach it only through the RPCs below, each scoped to one tenant.
-- SQLSTATEs: P0404 not found, P0409 wrong state, 42501 not allowed, 22023 invalid.

-- ---------------------------------------------------------------------------
-- Additive changes to 034
-- ---------------------------------------------------------------------------
alter table public.school_knowledge_docs add column source_type text check (source_type is null or source_type in ('announcement'));
alter table public.school_knowledge_docs add column source_id uuid;
alter table public.school_knowledge_docs add constraint school_knowledge_docs_source_pair check ((source_type is null) = (source_id is null));
create unique index school_knowledge_docs_source_key on public.school_knowledge_docs (tenant_id, source_type, source_id) where source_id is not null;
alter table public.chatbot_messages add constraint chatbot_messages_tenant_id_id unique (tenant_id, id);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.ai_tenant_quotas (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  monthly_request_cap  integer,
  monthly_token_cap    bigint,
  soft_warning_pct     smallint not null default 80,
  hard_cap_enabled     boolean not null default false,
  enabled_agent_keys   text[] not null default array['principal_intelligence', 'teacher_assistant', 'student_tutor', 'parent_concierge', 'admissions_public', 'finance_intelligence', 'operations_coordinator', 'compliance_reviewer'],
  updated_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ai_tenant_quotas_one_per_tenant unique (tenant_id),
  constraint ai_tenant_quotas_caps check ((monthly_request_cap is null or monthly_request_cap >= 0) and (monthly_token_cap is null or monthly_token_cap >= 0)),
  constraint ai_tenant_quotas_warning check (soft_warning_pct between 1 and 100)
);

create table public.ai_usage_logs (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  user_id       uuid,
  task_id       uuid,
  agent_key     text not null,
  feature_key   text not null,
  model_id      text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  latency_ms    integer not null default 0,
  pii_scrubbed  boolean not null default false,
  grounded      boolean not null default false,
  status        text not null,
  created_at    timestamptz not null default now(),
  constraint ai_usage_logs_status check (status in ('ok', 'fallback', 'refused', 'quota_exceeded', 'error')),
  constraint ai_usage_logs_counts check (input_tokens >= 0 and output_tokens >= 0 and latency_ms >= 0)
);
create index ai_usage_logs_tenant_time_idx on public.ai_usage_logs (tenant_id, created_at desc);
create index ai_usage_logs_agent_idx on public.ai_usage_logs (tenant_id, agent_key, created_at desc);

create function private.ai_usage_append_only()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_trigger_depth() < 2 then raise exception 'AI usage logs are append-only' using errcode = '42501'; end if;
  return old;
end $$;
revoke all on function private.ai_usage_append_only() from public, anon, authenticated;
create trigger ai_usage_logs_immutable before update or delete on public.ai_usage_logs for each row execute function private.ai_usage_append_only();

create table public.ai_agent_tasks (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  idempotency_key text not null,
  agent_key       text not null,
  status          text not null default 'created',
  language        text not null default 'en',
  prompt_text     text,
  plan_json       jsonb not null default '[]'::jsonb,
  result_json     jsonb not null default '{}'::jsonb,
  citations_json  jsonb not null default '[]'::jsonb,
  error_code      text,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  completed_at    timestamptz,
  constraint ai_agent_tasks_status check (status in ('created', 'planning', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'expired')),
  constraint ai_agent_tasks_agent check (agent_key in ('principal_intelligence', 'teacher_assistant', 'student_tutor', 'parent_concierge', 'admissions_public', 'finance_intelligence', 'operations_coordinator', 'compliance_reviewer')),
  constraint ai_agent_tasks_language check (language in ('en', 'hi')),
  constraint ai_agent_tasks_json check (jsonb_typeof(plan_json) = 'array' and jsonb_typeof(result_json) = 'object' and jsonb_typeof(citations_json) = 'array'),
  constraint ai_agent_tasks_idem_len check (length(idempotency_key) between 8 and 120),
  constraint ai_agent_tasks_idem_unique unique (tenant_id, created_by, idempotency_key),
  constraint ai_agent_tasks_tenant_id_id unique (tenant_id, id)
);
create index ai_agent_tasks_tenant_idx on public.ai_agent_tasks (tenant_id, created_by, created_at desc);
create index ai_agent_tasks_status_idx on public.ai_agent_tasks (tenant_id, status, created_at desc);

create table public.ai_action_proposals (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  task_id        uuid not null,
  proposal_type  text not null,
  title          text not null,
  body           text not null,
  payload_json   jsonb not null default '{}'::jsonb,
  citations_json jsonb not null default '[]'::jsonb,
  status         text not null default 'draft',
  created_by     uuid not null,
  reviewed_by    uuid,
  reviewed_at    timestamptz,
  review_note    text,
  created_at     timestamptz not null default now(),
  constraint ai_action_proposals_type check (proposal_type in ('executive_brief', 'circular_draft', 'parent_reply_draft', 'substitution_plan')),
  constraint ai_action_proposals_status check (status in ('draft', 'approved', 'dismissed')),
  constraint ai_action_proposals_review check ((status = 'draft') = (reviewed_at is null) and (status = 'draft' or reviewed_by is not null)),
  constraint ai_action_proposals_text check (length(btrim(title)) between 1 and 200 and length(btrim(body)) > 0),
  constraint ai_action_proposals_json check (jsonb_typeof(payload_json) = 'object' and jsonb_typeof(citations_json) = 'array'),
  constraint ai_action_proposals_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, task_id) references public.ai_agent_tasks (tenant_id, id) on delete cascade
);
create index ai_action_proposals_tenant_idx on public.ai_action_proposals (tenant_id, status, created_at desc);
create index ai_action_proposals_task_idx on public.ai_action_proposals (tenant_id, task_id);

create table public.chatbot_feedback (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  message_id uuid not null,
  user_id    uuid not null,
  rating     text not null,
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chatbot_feedback_rating check (rating in ('helpful', 'not_helpful')),
  constraint chatbot_feedback_note check (note is null or length(note) <= 500),
  constraint chatbot_feedback_one_per_user unique (tenant_id, message_id, user_id),
  foreign key (tenant_id, message_id) references public.chatbot_messages (tenant_id, id) on delete cascade
);
create index chatbot_feedback_tenant_idx on public.chatbot_feedback (tenant_id, rating, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS: select only
-- ---------------------------------------------------------------------------
alter table public.ai_tenant_quotas   enable row level security;
alter table public.ai_tenant_quotas   force  row level security;
alter table public.ai_usage_logs      enable row level security;
alter table public.ai_usage_logs      force  row level security;
alter table public.ai_agent_tasks     enable row level security;
alter table public.ai_agent_tasks     force  row level security;
alter table public.ai_action_proposals enable row level security;
alter table public.ai_action_proposals force  row level security;
alter table public.chatbot_feedback   enable row level security;
alter table public.chatbot_feedback   force  row level security;

revoke all on public.ai_tenant_quotas, public.ai_usage_logs, public.ai_agent_tasks, public.ai_action_proposals, public.chatbot_feedback from public, anon, authenticated;
grant select on public.ai_tenant_quotas, public.ai_usage_logs, public.ai_agent_tasks, public.ai_action_proposals, public.chatbot_feedback to authenticated;
grant select, insert, update, delete on public.ai_tenant_quotas, public.ai_action_proposals, public.ai_agent_tasks, public.chatbot_feedback to service_role;
grant select, insert on public.ai_usage_logs to service_role;

create policy ai_quotas_select_office on public.ai_tenant_quotas for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy ai_usage_select_office on public.ai_usage_logs for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy ai_usage_select_own on public.ai_usage_logs for select to authenticated using (user_id = (select auth.uid()) and private.is_tenant_member(tenant_id));
create policy ai_tasks_select_office on public.ai_agent_tasks for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy ai_tasks_select_own on public.ai_agent_tasks for select to authenticated using (created_by = (select auth.uid()) and private.is_tenant_member(tenant_id));
create policy ai_proposals_select_office on public.ai_action_proposals for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy ai_proposals_select_own on public.ai_action_proposals for select to authenticated using (created_by = (select auth.uid()) and private.is_tenant_member(tenant_id));
create policy chatbot_feedback_select_office on public.chatbot_feedback for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy chatbot_feedback_select_own on public.chatbot_feedback for select to authenticated using (user_id = (select auth.uid()) and private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
-- Who is asking, resolved from the database and never from the request: role, session, linked children, assigned sections.
create function public.ai_context(p_tenant_id uuid, p_user_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_role text; v_sess uuid; v_staff uuid; v_students jsonb := '[]'::jsonb; v_sections jsonb := '[]'::jsonb;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' limit 1;
  if v_role is null then raise exception 'not a member of this school' using errcode = '42501'; end if;
  select id into v_sess from public.academic_sessions where tenant_id = p_tenant_id and is_active limit 1;
  select id into v_staff from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_user_id limit 1;
  if v_role = 'parent' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class_id', e.class_id, 'section_id', e.section_id, 'academic_session_id', e.academic_session_id)), '[]'::jsonb) into v_students
      from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.erased_at is null
      left join public.student_enrollments e on e.tenant_id = s.tenant_id and e.student_id = s.id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')
     where g.tenant_id = p_tenant_id and g.user_id = p_user_id;
  elsif v_role = 'student' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class_id', e.class_id, 'section_id', e.section_id, 'academic_session_id', e.academic_session_id)), '[]'::jsonb) into v_students
      from public.students s left join public.student_enrollments e on e.tenant_id = s.tenant_id and e.student_id = s.id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')
     where s.tenant_id = p_tenant_id and s.user_id = p_user_id and s.erased_at is null;
  elsif v_role = 'teacher' and v_staff is not null then
    select coalesce(jsonb_agg(distinct ta.section_id), '[]'::jsonb) into v_sections from public.teacher_assignments ta where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff and ta.academic_session_id = v_sess;
  end if;
  return jsonb_build_object('role', v_role, 'academic_session_id', v_sess, 'staff_id', v_staff, 'students', v_students, 'section_ids', v_sections,
    'school_name', (select name from public.tenants where id = p_tenant_id));
end $$;

-- Knowledge the caller's audiences may read. The model never queries tables: it gets exactly these rows, for this school.
create function public.ai_knowledge_chunks(p_tenant_id uuid, p_audiences text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'doc_id', c.doc_id, 'title', d.title, 'category', d.category, 'audience', c.audience, 'content', c.content, 'status', d.status, 'expires_on', d.expires_on)), '[]'::jsonb)
    from (select * from public.school_knowledge_chunks where tenant_id = p_tenant_id and audience = any (p_audiences) limit 4000) c
    join public.school_knowledge_docs d on d.tenant_id = c.tenant_id and d.id = c.doc_id and d.status = 'active' and d.audience = c.audience
   where d.expires_on is null or d.expires_on >= current_date;
$$;

create function public.ai_quota_get(p_tenant_id uuid, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare q public.ai_tenant_quotas%rowtype; v_from timestamptz := date_trunc('month', p_now); v_req bigint; v_tok bigint;
begin
  select * into q from public.ai_tenant_quotas where tenant_id = p_tenant_id;
  -- one 'task' row is written per admitted request; model calls add token rows under their own feature keys
  select count(*) filter (where feature_key = 'task'), coalesce(sum(input_tokens + output_tokens), 0) into v_req, v_tok from public.ai_usage_logs where tenant_id = p_tenant_id and created_at >= v_from and status in ('ok', 'fallback');
  return jsonb_build_object('configured', q.id is not null, 'monthly_request_cap', q.monthly_request_cap, 'monthly_token_cap', q.monthly_token_cap, 'soft_warning_pct', coalesce(q.soft_warning_pct, 80),
    'hard_cap_enabled', coalesce(q.hard_cap_enabled, false), 'enabled_agent_keys', coalesce(to_jsonb(q.enabled_agent_keys), 'null'::jsonb), 'used_requests', v_req, 'used_tokens', v_tok, 'period_start', v_from);
end $$;

create function public.ai_quota_check(p_tenant_id uuid, p_agent_key text, p_now timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare q jsonb := public.ai_quota_get(p_tenant_id, p_now); v_req bigint := (q->>'used_requests')::bigint; v_tok bigint := (q->>'used_tokens')::bigint;
        v_rc integer := (q->>'monthly_request_cap')::integer; v_tc bigint := (q->>'monthly_token_cap')::bigint; v_pct integer := (q->>'soft_warning_pct')::integer;
        v_agent_ok boolean := true; v_over boolean; v_soft boolean;
begin
  if (q->>'configured')::boolean and jsonb_typeof(q->'enabled_agent_keys') = 'array' then v_agent_ok := (q->'enabled_agent_keys') ? p_agent_key; end if;
  v_over := (v_rc is not null and v_req >= v_rc) or (v_tc is not null and v_tok >= v_tc);
  v_soft := (v_rc is not null and v_req * 100 >= v_rc::bigint * v_pct) or (v_tc is not null and v_tok * 100 >= v_tc * v_pct);
  return jsonb_build_object('allowed', v_agent_ok and not (v_over and (q->>'hard_cap_enabled')::boolean), 'agent_enabled', v_agent_ok, 'over_cap', v_over, 'hard_cap', (q->>'hard_cap_enabled')::boolean,
    'soft_warning', v_soft, 'used_requests', v_req, 'used_tokens', v_tok, 'monthly_request_cap', v_rc, 'monthly_token_cap', v_tc);
end $$;

create function public.ai_quota_set(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  insert into public.ai_tenant_quotas (tenant_id, monthly_request_cap, monthly_token_cap, soft_warning_pct, hard_cap_enabled, enabled_agent_keys, updated_by)
  values (p_tenant_id, nullif(p_data->>'monthly_request_cap', '')::integer, nullif(p_data->>'monthly_token_cap', '')::bigint, coalesce((p_data->>'soft_warning_pct')::smallint, 80),
          coalesce((p_data->>'hard_cap_enabled')::boolean, false),
          coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'enabled_agent_keys') x), array['principal_intelligence', 'teacher_assistant', 'student_tutor', 'parent_concierge', 'admissions_public', 'finance_intelligence', 'operations_coordinator', 'compliance_reviewer']), p_actor)
  on conflict (tenant_id) do update set
    monthly_request_cap = case when p_data ? 'monthly_request_cap' then nullif(p_data->>'monthly_request_cap', '')::integer else public.ai_tenant_quotas.monthly_request_cap end,
    monthly_token_cap   = case when p_data ? 'monthly_token_cap' then nullif(p_data->>'monthly_token_cap', '')::bigint else public.ai_tenant_quotas.monthly_token_cap end,
    soft_warning_pct    = coalesce((p_data->>'soft_warning_pct')::smallint, public.ai_tenant_quotas.soft_warning_pct),
    hard_cap_enabled    = coalesce((p_data->>'hard_cap_enabled')::boolean, public.ai_tenant_quotas.hard_cap_enabled),
    enabled_agent_keys  = coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'enabled_agent_keys') x), public.ai_tenant_quotas.enabled_agent_keys),
    updated_by = p_actor, updated_at = now();
  perform private.audit(p_tenant_id, 'ai.quota_updated', 'ai_tenant_quota', p_tenant_id::text, p_data, p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.ai_quota_get(p_tenant_id, now());
end $$;

create function public.ai_usage_record(p_tenant_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.ai_usage_logs (tenant_id, user_id, task_id, agent_key, feature_key, model_id, input_tokens, output_tokens, latency_ms, pii_scrubbed, grounded, status)
  values (p_tenant_id, nullif(p_data->>'user_id', '')::uuid, nullif(p_data->>'task_id', '')::uuid, p_data->>'agent_key', p_data->>'feature_key', p_data->>'model_id',
          coalesce((p_data->>'input_tokens')::integer, 0), coalesce((p_data->>'output_tokens')::integer, 0), coalesce((p_data->>'latency_ms')::integer, 0),
          coalesce((p_data->>'pii_scrubbed')::boolean, false), coalesce((p_data->>'grounded')::boolean, false), p_data->>'status') returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

create function public.ai_usage_summary(p_tenant_id uuid, p_actor uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  return jsonb_build_object(
    'totals', (select jsonb_build_object('requests', count(*), 'input_tokens', coalesce(sum(input_tokens), 0), 'output_tokens', coalesce(sum(output_tokens), 0), 'avg_latency_ms', coalesce(round(avg(latency_ms)), 0),
                  'fallbacks', count(*) filter (where status = 'fallback'), 'refused', count(*) filter (where status in ('refused', 'quota_exceeded')), 'errors', count(*) filter (where status = 'error'))
                 from public.ai_usage_logs where tenant_id = p_tenant_id and created_at >= p_from and created_at < p_to),
    'by_agent', coalesce((select jsonb_agg(x) from (select agent_key, count(*) requests, coalesce(sum(input_tokens + output_tokens), 0) tokens from public.ai_usage_logs
                where tenant_id = p_tenant_id and created_at >= p_from and created_at < p_to group by agent_key order by agent_key) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(x) from (select created_at::date as day, count(*) requests, coalesce(sum(input_tokens + output_tokens), 0) tokens from public.ai_usage_logs
                where tenant_id = p_tenant_id and created_at >= p_from and created_at < p_to group by 1 order by 1) x), '[]'::jsonb));
end $$;

-- Idempotent: the same key from the same person returns the same task and does not run it twice.
create function public.ai_task_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.ai_agent_tasks%rowtype;
begin
  insert into public.ai_agent_tasks (tenant_id, idempotency_key, agent_key, language, prompt_text, created_by)
  values (p_tenant_id, p_data->>'idempotency_key', p_data->>'agent_key', coalesce(p_data->>'language', 'en'), left(p_data->>'prompt_text', 2000), p_actor)
  on conflict (tenant_id, created_by, idempotency_key) do nothing returning * into t;
  if t.id is not null then return jsonb_build_object('created', true, 'task', to_jsonb(t)); end if;
  select * into t from public.ai_agent_tasks where tenant_id = p_tenant_id and created_by = p_actor and idempotency_key = p_data->>'idempotency_key';
  return jsonb_build_object('created', false, 'task', to_jsonb(t));
end $$;

create function public.ai_task_transition(p_tenant_id uuid, p_task_id uuid, p_from text[], p_to text, p_patch jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.ai_agent_tasks%rowtype;
begin
  update public.ai_agent_tasks set status = p_to, updated_at = now(),
         plan_json = coalesce(p_patch->'plan_json', plan_json), result_json = coalesce(p_patch->'result_json', result_json), citations_json = coalesce(p_patch->'citations_json', citations_json),
         error_code = case when p_patch ? 'error_code' then p_patch->>'error_code' else error_code end,
         completed_at = case when p_to in ('completed', 'failed', 'cancelled', 'expired') then now() else completed_at end
   where tenant_id = p_tenant_id and id = p_task_id and status = any (p_from) returning * into t;
  if t.id is null then raise exception 'task is not in a state that allows this change' using errcode = 'P0409'; end if;
  return to_jsonb(t);
end $$;

create function public.ai_tasks_list(p_tenant_id uuid, p_actor uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_role text := private.fin_actor_role(p_tenant_id, p_actor); v_all boolean; f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
  v_all := v_role in ('super_admin', 'principal', 'admin_staff');
  -- a draft nobody reviewed for a week goes stale rather than lingering forever
  update public.ai_agent_tasks set status = 'expired', updated_at = now(), completed_at = now() where tenant_id = p_tenant_id and status = 'awaiting_approval' and updated_at < now() - interval '7 days';
  update public.ai_action_proposals p set status = 'dismissed', reviewed_by = p.created_by, reviewed_at = now(), review_note = 'expired without review'
   where p.tenant_id = p_tenant_id and p.status = 'draft' and exists (select 1 from public.ai_agent_tasks t where t.tenant_id = p.tenant_id and t.id = p.task_id and t.status = 'expired');
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select t.* from public.ai_agent_tasks t where t.tenant_id = p_tenant_id and (v_all or t.created_by = p_actor) and (not f ? 'status' or t.status = f->>'status') and (not f ? 'agent_key' or t.agent_key = f->>'agent_key')
     order by t.created_at desc, t.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.ai_task_get(p_tenant_id uuid, p_actor uuid, p_task_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_role text := private.fin_actor_role(p_tenant_id, p_actor); t public.ai_agent_tasks%rowtype;
begin
  select * into t from public.ai_agent_tasks where tenant_id = p_tenant_id and id = p_task_id;
  -- someone else's task looks exactly like one that does not exist
  if t.id is null or v_role is null or not (t.created_by = p_actor or v_role in ('super_admin', 'principal', 'admin_staff')) then raise exception 'task not found' using errcode = 'P0404'; end if;
  return to_jsonb(t) || jsonb_build_object('proposals', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from public.ai_action_proposals p where p.tenant_id = p_tenant_id and p.task_id = t.id), '[]'::jsonb));
end $$;

create function public.ai_proposal_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v jsonb;
begin
  if not exists (select 1 from public.ai_agent_tasks where tenant_id = p_tenant_id and id = (p_data->>'task_id')::uuid and created_by = p_actor) then raise exception 'task not found' using errcode = 'P0404'; end if;
  insert into public.ai_action_proposals (tenant_id, task_id, proposal_type, title, body, payload_json, citations_json, created_by)
  values (p_tenant_id, (p_data->>'task_id')::uuid, p_data->>'proposal_type', left(btrim(p_data->>'title'), 200), p_data->>'body', coalesce(p_data->'payload_json', '{}'::jsonb), coalesce(p_data->'citations_json', '[]'::jsonb), p_actor)
  returning to_jsonb(ai_action_proposals.*) into v;
  perform private.audit(p_tenant_id, 'ai.proposal_created', 'ai_action_proposal', v->>'id', jsonb_build_object('type', v->'proposal_type'), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v;
end $$;

create function public.ai_proposals_list(p_tenant_id uuid, p_actor uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_role text := private.fin_actor_role(p_tenant_id, p_actor); v_all boolean; f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
  v_all := v_role in ('super_admin', 'principal', 'admin_staff');
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select p.* from public.ai_action_proposals p where p.tenant_id = p_tenant_id and (v_all or p.created_by = p_actor) and (not f ? 'status' or p.status = f->>'status') and (not f ? 'proposal_type' or p.proposal_type = f->>'proposal_type')
     order by p.created_at desc, p.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- Compare-and-set: only a draft can be decided, once. Approving records the decision; it never publishes, pays or sends anything.
create function public.ai_proposal_decide(p_tenant_id uuid, p_actor uuid, p_proposal_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_role text := private.fin_actor_role(p_tenant_id, p_actor); p public.ai_action_proposals%rowtype;
begin
  if p_decision not in ('approve', 'dismiss') then raise exception 'decision must be approve or dismiss' using errcode = '22023'; end if;
  select * into p from public.ai_action_proposals where tenant_id = p_tenant_id and id = p_proposal_id;
  if p.id is null then raise exception 'proposal not found' using errcode = 'P0404'; end if;
  -- reviewers are the school office; a teacher may decide the reply drafted for their own parent conversation
  if v_role is null or not (v_role in ('super_admin', 'principal', 'admin_staff') or (p.proposal_type = 'parent_reply_draft' and p.created_by = p_actor)) then raise exception 'not allowed to review this proposal' using errcode = '42501'; end if;
  update public.ai_action_proposals set status = case when p_decision = 'approve' then 'approved' else 'dismissed' end, reviewed_by = p_actor, reviewed_at = now(), review_note = left(btrim(coalesce(p_note, '')), 500)
   where tenant_id = p_tenant_id and id = p_proposal_id and status = 'draft' returning * into p;
  if p.id is null then raise exception 'proposal has already been decided' using errcode = 'P0409'; end if;
  update public.ai_agent_tasks set status = 'completed', updated_at = now(), completed_at = now() where tenant_id = p_tenant_id and id = p.task_id and status = 'awaiting_approval';
  perform private.audit(p_tenant_id, 'ai.proposal_' || p_decision, 'ai_action_proposal', p.id::text, jsonb_build_object('type', p.proposal_type), p_actor, v_role);
  return to_jsonb(p);
end $$;

-- Circulars the school has published, next to the knowledge documents already derived from them.
create function public.ai_announcements_for_sync(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  return jsonb_build_object(
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'audience_roles', a.audience_roles, 'status', a.status, 'publish_at', a.publish_at, 'expires_at', a.expires_at))
                                 from public.school_announcements a where a.tenant_id = p_tenant_id), '[]'::jsonb),
    'docs', coalesce((select jsonb_agg(jsonb_build_object('source_id', d.source_id, 'doc_id', d.id, 'content_sha256', d.content_sha256, 'audience', d.audience, 'status', d.status, 'title', d.title, 'expires_on', d.expires_on))
                        from public.school_knowledge_docs d where d.tenant_id = p_tenant_id and d.source_type = 'announcement'), '[]'::jsonb));
end $$;

create function public.ai_knowledge_apply(p_tenant_id uuid, p_actor uuid, p_upserts jsonb, p_archive_source_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare u jsonb; v_doc uuid; v_created integer := 0; v_updated integer := 0; v_archived integer := 0; v_n integer; c jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  for u in select * from jsonb_array_elements(coalesce(p_upserts, '[]'::jsonb)) loop
    select id into v_doc from public.school_knowledge_docs where tenant_id = p_tenant_id and source_type = 'announcement' and source_id = (u->>'source_id')::uuid;
    if v_doc is null then
      insert into public.school_knowledge_docs (tenant_id, title, category, audience, raw_content, content_sha256, status, expires_on, created_by, source_type, source_id)
      values (p_tenant_id, left(u->>'title', 240), 'circular', u->>'audience', u->>'raw_content', u->>'content_sha256', 'active', nullif(u->>'expires_on', '')::date, p_actor, 'announcement', (u->>'source_id')::uuid) returning id into v_doc;
      v_created := v_created + 1;
    else
      update public.school_knowledge_docs set title = left(u->>'title', 240), audience = u->>'audience', raw_content = u->>'raw_content', content_sha256 = u->>'content_sha256', status = 'active',
             expires_on = nullif(u->>'expires_on', '')::date, updated_at = now() where tenant_id = p_tenant_id and id = v_doc;
      v_updated := v_updated + 1;
      delete from public.school_knowledge_chunks where tenant_id = p_tenant_id and doc_id = v_doc;
    end if;
    for c in select * from jsonb_array_elements(u->'chunks') loop
      insert into public.school_knowledge_chunks (tenant_id, doc_id, chunk_index, audience, content, token_estimate)
      values (p_tenant_id, v_doc, (c->>'chunk_index')::integer, u->>'audience', c->>'content', greatest((c->>'token_estimate')::integer, 1));
    end loop;
  end loop;
  update public.school_knowledge_docs set status = 'archived', updated_at = now() where tenant_id = p_tenant_id and source_type = 'announcement' and source_id = any (coalesce(p_archive_source_ids, array[]::uuid[])) and status <> 'archived';
  get diagnostics v_n = row_count; v_archived := v_n;
  perform private.audit(p_tenant_id, 'ai.knowledge_synced', 'school_knowledge_docs', p_tenant_id::text, jsonb_build_object('created', v_created, 'updated', v_updated, 'archived', v_archived), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('created', v_created, 'updated', v_updated, 'archived', v_archived);
end $$;

-- A person can rate an answer they were given, once, and change their mind. Not someone else's answer, never a public-site one.
create function public.chatbot_feedback_record(p_tenant_id uuid, p_user_id uuid, p_message_id uuid, p_rating text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_rating not in ('helpful', 'not_helpful', 'cleared') then raise exception 'rating must be helpful, not_helpful or cleared' using errcode = '22023'; end if;
  if not exists (select 1 from public.chatbot_messages m join public.chatbot_sessions s on s.tenant_id = m.tenant_id and s.id = m.session_id
                  where m.tenant_id = p_tenant_id and m.id = p_message_id and m.role = 'assistant' and s.scope = 'authenticated_portal' and s.user_id = p_user_id) then
    raise exception 'message not found' using errcode = 'P0404';
  end if;
  if p_rating = 'cleared' then
    delete from public.chatbot_feedback where tenant_id = p_tenant_id and message_id = p_message_id and user_id = p_user_id;
    return jsonb_build_object('message_id', p_message_id, 'rating', null);
  end if;
  insert into public.chatbot_feedback (tenant_id, message_id, user_id, rating, note) values (p_tenant_id, p_message_id, p_user_id, p_rating, left(btrim(p_note), 500))
  on conflict (tenant_id, message_id, user_id) do update set rating = excluded.rating, note = excluded.note, updated_at = now();
  return jsonb_build_object('message_id', p_message_id, 'rating', p_rating);
end $$;

-- Audit trail for AI actions (tool calls, refusals, quota blocks). Only ai.* actions, so this cannot be used to forge other events.
create function public.ai_audit(p_tenant_id uuid, p_actor uuid, p_action text, p_resource_type text, p_resource_id text, p_metadata jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_action not like 'ai.%' then raise exception 'only ai.* actions may be recorded here' using errcode = '22023'; end if;
  perform private.audit(p_tenant_id, p_action, p_resource_type, p_resource_id, coalesce(p_metadata, '{}'::jsonb), p_actor, case when p_actor is null then 'system' else coalesce(private.fin_actor_role(p_tenant_id, p_actor), 'system') end);
end $$;

-- Exam terms and whether results are out; the AI reports this, it never publishes anything.
create function public.ai_exam_publication_status(p_tenant_id uuid, p_session_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'term_code', t.term_code, 'status', t.status, 'published_at', t.published_at, 'ends_on', t.ends_on) order by t.starts_on nulls last, t.name), '[]'::jsonb)
    from public.exam_terms t where t.tenant_id = p_tenant_id and (p_session_id is null or t.academic_session_id = p_session_id);
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.ai_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_knowledge_chunks(uuid, text[]) from public, anon, authenticated;
revoke all on function public.ai_quota_get(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_quota_check(uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_quota_set(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ai_usage_record(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ai_usage_summary(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_task_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ai_task_transition(uuid, uuid, text[], text, jsonb) from public, anon, authenticated;
revoke all on function public.ai_tasks_list(uuid, uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.ai_task_get(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_proposal_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ai_proposals_list(uuid, uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.ai_proposal_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.ai_announcements_for_sync(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_knowledge_apply(uuid, uuid, jsonb, uuid[]) from public, anon, authenticated;
revoke all on function public.chatbot_feedback_record(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ai_context(uuid, uuid) to service_role;
grant execute on function public.ai_knowledge_chunks(uuid, text[]) to service_role;
grant execute on function public.ai_quota_get(uuid, timestamptz) to service_role;
grant execute on function public.ai_quota_check(uuid, text, timestamptz) to service_role;
grant execute on function public.ai_quota_set(uuid, uuid, jsonb) to service_role;
grant execute on function public.ai_usage_record(uuid, jsonb) to service_role;
grant execute on function public.ai_usage_summary(uuid, uuid, timestamptz, timestamptz) to service_role;
grant execute on function public.ai_task_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.ai_task_transition(uuid, uuid, text[], text, jsonb) to service_role;
grant execute on function public.ai_tasks_list(uuid, uuid, jsonb, integer, integer) to service_role;
grant execute on function public.ai_task_get(uuid, uuid, uuid) to service_role;
grant execute on function public.ai_proposal_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.ai_proposals_list(uuid, uuid, jsonb, integer, integer) to service_role;
grant execute on function public.ai_proposal_decide(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.ai_announcements_for_sync(uuid, uuid) to service_role;
grant execute on function public.ai_knowledge_apply(uuid, uuid, jsonb, uuid[]) to service_role;
grant execute on function public.chatbot_feedback_record(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.ai_audit(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.ai_exam_publication_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_audit(uuid, uuid, text, text, text, jsonb) to service_role;
grant execute on function public.ai_exam_publication_status(uuid, uuid) to service_role;
