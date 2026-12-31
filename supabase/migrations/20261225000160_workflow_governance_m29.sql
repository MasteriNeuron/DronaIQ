-- Module 29: workflow automation and governance.
-- M29 owns orchestration and governance. Every business change a workflow makes goes through the owning module's own function (its own
-- authorization), every message through the M18 outbox, every event source is the existing domain_events outbox (read, never consumed),
-- and the approver, scope and rank checks reuse M27 (iam_*) and M28 (campus scope). Nothing here evaluates arbitrary SQL or code: a
-- definition is data (JSON) that this file interprets with a fixed set of step types, a fixed expression language and a fixed action list.

-- ===========================================================================
-- 1. Tables (service role only; forced RLS)
-- ===========================================================================
create table public.wf_definitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{2,59}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  description text check (description is null or char_length(description) <= 1000),
  kind text not null default 'workflow' check (kind in ('workflow', 'rule')),
  status text not null default 'draft' check (status in ('draft', 'active', 'suspended', 'archived')),
  current_version_id uuid,
  campus_ids uuid[] not null default '{}',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, key),
  unique (id, tenant_id)
);
create index wf_definitions_status_idx on public.wf_definitions (tenant_id, status);

create table public.wf_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  definition_id uuid not null,
  version integer not null check (version >= 1),
  spec jsonb not null check (jsonb_typeof(spec) = 'object'),
  spec_hash text not null,
  state text not null default 'draft' check (state in ('draft', 'submitted', 'published', 'rejected', 'retired')),
  run_as_user uuid not null,
  author uuid not null,
  submitted_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (definition_id, version),
  unique (id, tenant_id),
  foreign key (definition_id, tenant_id) references public.wf_definitions (id, tenant_id) on delete cascade
);
create index wf_versions_def_idx on public.wf_versions (tenant_id, definition_id, version desc);

create table public.wf_components (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{2,59}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  steps jsonb not null check (jsonb_typeof(steps) = 'object'),
  entry text not null,
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  unique (tenant_id, key)
);

create table public.wf_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  definition_id uuid not null,
  version_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'waiting', 'completed', 'failed', 'cancelled', 'dead')),
  trigger_type text not null check (trigger_type in ('event', 'schedule', 'manual', 'record_status')),
  trigger_ref text,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 300),
  context jsonb not null default '{}'::jsonb,
  campus_id uuid,
  maker_user_id uuid,
  started_by uuid,
  run_as_user uuid not null,
  requeues integer not null default 0,
  next_run_at timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, idempotency_key),
  unique (id, tenant_id),
  foreign key (definition_id, tenant_id) references public.wf_definitions (id, tenant_id) on delete cascade
);
create index wf_runs_due_idx on public.wf_runs (tenant_id, next_run_at) where status in ('pending', 'waiting');
create index wf_runs_status_idx on public.wf_runs (tenant_id, status, started_at desc);
create index wf_runs_def_idx on public.wf_runs (tenant_id, definition_id, started_at desc);

create table public.wf_run_steps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_id uuid not null,
  step_key text not null,
  token text not null default 'main',
  kind text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'waiting', 'done', 'failed', 'skipped', 'cancelled')),
  parallel_row_id uuid,
  attempt integer not null default 0,
  max_attempts integer not null default 3,
  next_attempt_at timestamptz not null default now(),
  output jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (run_id, step_key, token),
  unique (id, tenant_id),
  foreign key (run_id, tenant_id) references public.wf_runs (id, tenant_id) on delete cascade
);
create index wf_run_steps_run_idx on public.wf_run_steps (tenant_id, run_id, created_at);
create index wf_run_steps_open_idx on public.wf_run_steps (tenant_id, run_id) where status in ('pending', 'waiting');

create table public.wf_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_id uuid not null,
  step_row_id uuid not null,
  step_key text not null,
  level integer not null check (level >= 1),
  levels_total integer not null check (levels_total >= 1),
  mode text not null check (mode in ('any', 'all')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  title text not null,
  subject jsonb not null default '{}'::jsonb,
  campus_id uuid,
  maker_user_id uuid,
  window_minutes integer not null check (window_minutes between 5 and 43200),
  due_at timestamptz not null,
  escalation_level integer not null default 0,
  escalate_to_roles text[] not null default array['principal'],
  approver_spec jsonb not null default '{}'::jsonb,
  exclude_users uuid[] not null default '{}',
  reminded_at timestamptz,
  decided_at timestamptz,
  decision_reason text,
  created_at timestamptz not null default now(),
  unique (step_row_id, level),
  unique (id, tenant_id),
  foreign key (run_id, tenant_id) references public.wf_runs (id, tenant_id) on delete cascade
);
create index wf_approvals_open_idx on public.wf_approvals (tenant_id, due_at) where status = 'pending';
create index wf_approvals_run_idx on public.wf_approvals (tenant_id, run_id);

create table public.wf_approval_assignees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  approval_id uuid not null,
  user_id uuid not null,
  source text not null check (source in ('role', 'user', 'escalation')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'void')),
  decided_at timestamptz,
  decided_by uuid,
  on_behalf_of uuid,
  reason text,
  created_at timestamptz not null default now(),
  unique (approval_id, user_id),
  foreign key (approval_id, tenant_id) references public.wf_approvals (id, tenant_id) on delete cascade
);
create index wf_assignees_user_idx on public.wf_approval_assignees (tenant_id, user_id) where status = 'pending';

create table public.wf_delegations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  delegator_user_id uuid not null,
  delegate_user_id uuid not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  campus_id uuid,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  check (delegator_user_id <> delegate_user_id),
  check (ends_at > starts_at and ends_at <= starts_at + interval '90 days')
);
create index wf_delegations_idx on public.wf_delegations (tenant_id, delegate_user_id, ends_at);

create table public.wf_sla_policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{2,59}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  applies_to text not null check (applies_to in ('task', 'approval')),
  due_minutes integer not null check (due_minutes between 5 and 43200),
  remind_before_minutes integer not null default 60 check (remind_before_minutes between 0 and 10080),
  escalate_after_minutes integer[] not null default array[0, 1440],
  escalate_to_roles text[] not null default array['principal'],
  active boolean not null default true,
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  unique (tenant_id, key),
  unique (id, tenant_id)
);

create table public.wf_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_id uuid,
  step_row_id uuid,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  description text check (description is null or char_length(description) <= 2000),
  assignee_user_id uuid,
  assignee_role text,
  campus_id uuid,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'cancelled')),
  due_at timestamptz,
  sla_policy_id uuid,
  sla_state text not null default 'ok' check (sla_state in ('ok', 'at_risk', 'breached')),
  escalation_level integer not null default 0,
  escalate_to_roles text[] not null default array['principal'],
  escalate_after_minutes integer[] not null default array[0, 1440],
  remind_before_minutes integer not null default 60,
  reminded_at timestamptz,
  created_by uuid,
  completed_by uuid,
  completed_at timestamptz,
  completion_note text,
  created_at timestamptz not null default now(),
  check (assignee_user_id is not null or assignee_role is not null)
);
create index wf_tasks_assignee_idx on public.wf_tasks (tenant_id, assignee_user_id, status);
create index wf_tasks_sla_idx on public.wf_tasks (tenant_id, due_at) where status in ('open', 'in_progress');

create table public.wf_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  definition_id uuid not null,
  version_id uuid not null,
  kind text not null check (kind in ('interval', 'daily', 'weekly')),
  every_minutes integer check (every_minutes is null or every_minutes between 15 and 43200),
  at_time text check (at_time is null or at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekday integer check (weekday is null or weekday between 1 and 7),
  next_fire_at timestamptz not null,
  last_fired_at timestamptz,
  active boolean not null default true,
  unique (definition_id),
  foreign key (definition_id, tenant_id) references public.wf_definitions (id, tenant_id) on delete cascade
);
create index wf_schedules_due_idx on public.wf_schedules (tenant_id, next_fire_at) where active;

create table public.wf_policy (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  require_change_approval boolean not null default true,
  retention_days integer not null default 365 check (retention_days between 90 and 3650),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

create table public.wf_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  category text not null check (category in ('definition', 'version', 'run', 'step', 'approval', 'task', 'sla', 'delegation', 'policy', 'dead_letter', 'security')),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid,
  actor_role text,
  definition_id uuid,
  version_id uuid,
  run_id uuid,
  ref_id uuid,
  before jsonb,
  after jsonb,
  meta jsonb not null default '{}'::jsonb
);
create index wf_events_time_idx on public.wf_events (tenant_id, occurred_at desc);
create index wf_events_run_idx on public.wf_events (tenant_id, run_id, occurred_at);
create index wf_events_def_idx on public.wf_events (tenant_id, definition_id, occurred_at desc);

create table public.wf_event_cursor (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  last_created_at timestamptz not null default now(),
  last_id uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

alter table public.wf_definitions enable row level security;       alter table public.wf_definitions force row level security;
alter table public.wf_versions enable row level security;          alter table public.wf_versions force row level security;
alter table public.wf_components enable row level security;        alter table public.wf_components force row level security;
alter table public.wf_runs enable row level security;              alter table public.wf_runs force row level security;
alter table public.wf_run_steps enable row level security;         alter table public.wf_run_steps force row level security;
alter table public.wf_approvals enable row level security;         alter table public.wf_approvals force row level security;
alter table public.wf_approval_assignees enable row level security; alter table public.wf_approval_assignees force row level security;
alter table public.wf_delegations enable row level security;       alter table public.wf_delegations force row level security;
alter table public.wf_sla_policies enable row level security;      alter table public.wf_sla_policies force row level security;
alter table public.wf_tasks enable row level security;             alter table public.wf_tasks force row level security;
alter table public.wf_schedules enable row level security;         alter table public.wf_schedules force row level security;
alter table public.wf_policy enable row level security;            alter table public.wf_policy force row level security;
alter table public.wf_events enable row level security;            alter table public.wf_events force row level security;
alter table public.wf_event_cursor enable row level security;      alter table public.wf_event_cursor force row level security;

revoke all on public.wf_definitions, public.wf_versions, public.wf_components, public.wf_runs, public.wf_run_steps, public.wf_approvals, public.wf_approval_assignees,
  public.wf_delegations, public.wf_sla_policies, public.wf_tasks, public.wf_schedules, public.wf_policy, public.wf_events, public.wf_event_cursor from public, anon, authenticated;
grant select, insert, update, delete on public.wf_definitions, public.wf_versions, public.wf_components, public.wf_runs, public.wf_run_steps, public.wf_approvals, public.wf_approval_assignees,
  public.wf_delegations, public.wf_sla_policies, public.wf_tasks, public.wf_schedules, public.wf_policy, public.wf_event_cursor to service_role;
grant select, insert on public.wf_events to service_role;

-- ===========================================================================
-- 2. Immutability: the history of what ran, who approved and what a version said can never be rewritten
-- ===========================================================================
create function private.wf_events_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'the workflow event log cannot be changed' using errcode = '42501';
end $$;
create trigger wf_events_no_change before update or delete on public.wf_events for each row execute function private.wf_events_immutable();
create function private.wf_events_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'the workflow event log cannot be changed' using errcode = '42501'; end $$;
create trigger wf_events_no_truncate before truncate on public.wf_events for each statement execute function private.wf_events_no_truncate();

-- Once a version leaves draft its content is fixed; only its state and decision fields may move forward.
create function private.wf_versions_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.tenants t where t.id = old.tenant_id) or not exists (select 1 from public.wf_definitions d where d.id = old.definition_id) then return old; end if;
    raise exception 'a workflow version cannot be deleted' using errcode = '42501';
  end if;
  if old.state <> 'draft' and (new.spec is distinct from old.spec or new.spec_hash <> old.spec_hash or new.run_as_user <> old.run_as_user or new.version <> old.version or new.author <> old.author or new.definition_id <> old.definition_id) then
    raise exception 'a submitted workflow version cannot be edited; make a new version' using errcode = '42501';
  end if;
  if old.state in ('rejected', 'retired') and new.state <> old.state then raise exception 'this version is closed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger wf_versions_guard before update or delete on public.wf_versions for each row execute function private.wf_versions_guard();

-- Approval decisions are final: a decided assignee row and a decided approval never change again.
create function private.wf_assignee_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('approved', 'rejected') and (new.status is distinct from old.status or new.decided_by is distinct from old.decided_by or new.reason is distinct from old.reason) then
    raise exception 'a recorded approval decision cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger wf_assignee_guard before update on public.wf_approval_assignees for each row execute function private.wf_assignee_guard();
create function private.wf_approval_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status in ('approved', 'rejected', 'expired', 'cancelled') and new.status is distinct from old.status then raise exception 'this approval is already closed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger wf_approval_guard before update on public.wf_approvals for each row execute function private.wf_approval_guard();

-- A finished step is history: its status and output do not change.
create function private.wf_step_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'done' and (new.status <> 'done' or new.output is distinct from old.output) then raise exception 'a finished workflow step cannot be changed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger wf_step_guard before update on public.wf_run_steps for each row execute function private.wf_step_guard();

-- ===========================================================================
-- 3. Small helpers
-- ===========================================================================
create function private.wf_event(p_tenant uuid, p_actor uuid, p_category text, p_action text, p_def uuid, p_version uuid, p_run uuid, p_ref uuid, p_before jsonb, p_after jsonb, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.wf_events (tenant_id, category, action, actor_user_id, actor_role, definition_id, version_id, run_id, ref_id, before, after, meta)
  values (p_tenant, p_category, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor), p_def, p_version, p_run, p_ref, p_before, p_after, coalesce(p_meta, '{}'::jsonb))
$$;

create function private.wf_policy_row(p_tenant uuid) returns public.wf_policy language sql stable security definer set search_path = '' as $$
  select coalesce((select p from public.wf_policy p where p.tenant_id = p_tenant), row(p_tenant, true, 365, 3, 1, null, now())::public.wf_policy)
$$;

-- Administrators of workflows: principals and super admins without a narrowing designation (same bar as M27).
create function private.wf_admin(p_tenant uuid, p_actor uuid) returns public.tenant_memberships language sql volatile security definer set search_path = '' as $$
  select private.iam_actor(p_tenant, p_actor, array['super_admin', 'principal'])
$$;
-- Readers of the monitoring screens.
create function private.wf_viewer(p_tenant uuid, p_actor uuid) returns public.tenant_memberships language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant and x.user_id = p_actor and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff') and x.designation is null;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  return m;
end $$;

-- Can this person act on something that belongs to this campus (null = school level)?
create function private.wf_covers(p_tenant uuid, p_actor uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return p_campus::text in (select jsonb_array_elements_text(v->'campus_ids'));
end $$;
create function private.wf_covers_def(p_tenant uuid, p_actor uuid, p_campuses uuid[]) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or coalesce(cardinality(p_campuses), 0) = 0 then return false; end if;
  return not exists (select 1 from unnest(p_campuses) c where not (c::text in (select jsonb_array_elements_text(v->'campus_ids'))));
end $$;

-- ===========================================================================
-- 4. The expression language: no SQL, no code; paths into the run's data and a fixed set of comparisons
-- ===========================================================================
create function private.wf_path(p_ctx jsonb, p_path text) returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if p_path is null or p_path !~ '^[a-z_][a-z0-9_]*(\.[A-Za-z0-9_]+)*$' then return null; end if;
  return p_ctx #> string_to_array(p_path, '.');
end $$;

create function private.wf_eval(p_cond jsonb, p_ctx jsonb, p_depth integer default 0) returns boolean language plpgsql immutable set search_path = '' as $$
declare v jsonb; w jsonb; op text; c jsonb; a numeric; b numeric;
begin
  if p_cond is null or p_cond = '{}'::jsonb or p_cond = 'null'::jsonb then return true; end if;
  if jsonb_typeof(p_cond) <> 'object' or p_depth > 6 then raise exception 'invalid condition' using errcode = '22023'; end if;
  if p_cond ? 'all' then
    for c in select * from jsonb_array_elements(p_cond->'all') loop if not private.wf_eval(c, p_ctx, p_depth + 1) then return false; end if; end loop; return true;
  elsif p_cond ? 'any' then
    for c in select * from jsonb_array_elements(p_cond->'any') loop if private.wf_eval(c, p_ctx, p_depth + 1) then return true; end if; end loop; return false;
  elsif p_cond ? 'not' then
    return not private.wf_eval(p_cond->'not', p_ctx, p_depth + 1);
  end if;
  op := p_cond->>'op'; v := private.wf_path(p_ctx, p_cond->>'path'); w := p_cond->'value';
  if op is null or op not in ('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists') then raise exception 'unknown comparison %', op using errcode = '22023'; end if;
  if op = 'exists' then return v is not null and v <> 'null'::jsonb; end if;
  if v is null then return op = 'neq'; end if;
  if op = 'eq' then return v = w;
  elsif op = 'neq' then return v <> w;
  elsif op in ('gt', 'gte', 'lt', 'lte') then
    if jsonb_typeof(v) <> 'number' or jsonb_typeof(w) <> 'number' then return false; end if;
    a := (v #>> '{}')::numeric; b := (w #>> '{}')::numeric;
    return case op when 'gt' then a > b when 'gte' then a >= b when 'lt' then a < b else a <= b end;
  elsif op = 'in' then return jsonb_typeof(w) = 'array' and exists (select 1 from jsonb_array_elements(w) e where e = v);
  elsif op = 'contains' then
    if jsonb_typeof(v) = 'string' and jsonb_typeof(w) = 'string' then return position((w #>> '{}') in (v #>> '{}')) > 0; end if;
    return jsonb_typeof(v) = 'array' and exists (select 1 from jsonb_array_elements(v) e where e = w);
  end if;
  raise exception 'unknown comparison %', op using errcode = '22023';
end $$;

-- Fills "{{path}}" in the strings of a parameter object from the run's data. A string that is exactly one placeholder keeps its type.
create function private.wf_resolve(p_val jsonb, p_ctx jsonb, p_depth integer default 0) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; e jsonb; out jsonb; s text; m text[]; r jsonb;
begin
  if p_depth > 6 then raise exception 'parameters are nested too deeply' using errcode = '22023'; end if;
  if jsonb_typeof(p_val) = 'object' then
    out := '{}'::jsonb;
    for k, e in select * from jsonb_each(p_val) loop out := out || jsonb_build_object(k, private.wf_resolve(e, p_ctx, p_depth + 1)); end loop;
    return out;
  elsif jsonb_typeof(p_val) = 'array' then
    return coalesce((select jsonb_agg(private.wf_resolve(x, p_ctx, p_depth + 1)) from jsonb_array_elements(p_val) x), '[]'::jsonb);
  elsif jsonb_typeof(p_val) = 'string' then
    s := p_val #>> '{}';
    m := regexp_match(s, '^\{\{\s*([a-z_][a-z0-9_.A-Za-z]*)\s*\}\}$');
    if m is not null then return coalesce(private.wf_path(p_ctx, m[1]), 'null'::jsonb); end if;
    out := null; s := coalesce(s, '');
    declare acc text := ''; rest text := s;
    begin
      loop
        m := regexp_match(rest, '^(.*?)\{\{\s*([a-z_][a-z0-9_.A-Za-z]*)\s*\}\}(.*)$', 's');
        exit when m is null;
        r := private.wf_path(p_ctx, m[2]);
        acc := acc || m[1] || coalesce(case when jsonb_typeof(r) = 'string' then r #>> '{}' when r is null then '' else r::text end, '');
        rest := m[3];
      end loop;
      return to_jsonb(acc || rest);
    end;

  end if;
  return p_val;
end $$;

-- ===========================================================================
-- 5. The action allowlist: the only things a workflow can do. Each owner module keeps its own authorization (the owner's function is called
--    as a named, still-active person, and refuses them if they may not do it).
-- ===========================================================================
create function private.wf_actions() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'notify.in_app', jsonb_build_object('module', 'M18', 'owner', 'private.notify', 'as', 'run_as', 'params', jsonb_build_object('user_id', 'uuid', 'role', 'text', 'title', 'text!', 'body', 'text', 'url', 'text')),
    'comms.enqueue', jsonb_build_object('module', 'M18', 'owner', 'comms_outbox_enqueue_v1', 'as', 'run_as', 'params', jsonb_build_object('channel', 'text!', 'category', 'text!', 'recipient_kind', 'text!', 'recipient_id', 'uuid!', 'template_key', 'text!', 'locale', 'text', 'payload', 'object')),
    'task.create', jsonb_build_object('module', 'M29', 'owner', 'wf_tasks', 'as', 'run_as', 'params', jsonb_build_object('title', 'text!', 'description', 'text', 'assignee_user_id', 'uuid', 'assignee_role', 'text', 'priority', 'text', 'due_minutes', 'int', 'sla', 'text')),
    'event.emit', jsonb_build_object('module', 'M29', 'owner', 'emit_domain_event', 'as', 'run_as', 'params', jsonb_build_object('event_type', 'text!', 'payload', 'object')),
    'facility.request_decide', jsonb_build_object('module', 'M23', 'owner', 'facility_request_decide_v1', 'as', 'last_approver', 'params', jsonb_build_object('id', 'uuid!', 'decision', 'text!', 'note', 'text')),
    'reception.visit_decide', jsonb_build_object('module', 'M21', 'owner', 'reception_visit_decide_v1', 'as', 'last_approver', 'params', jsonb_build_object('id', 'uuid!', 'decision', 'text!', 'note', 'text')),
    'family.leave_decide', jsonb_build_object('module', 'M4', 'owner', 'family_leave_decide_v1', 'as', 'last_approver', 'params', jsonb_build_object('id', 'uuid!', 'decision', 'text!', 'note', 'text')),
    'procurement.indent_decide', jsonb_build_object('module', 'M17', 'owner', 'fin_indent_decide', 'as', 'last_approver', 'params', jsonb_build_object('id', 'uuid!', 'decision', 'text!', 'note', 'text')),
    'inventory.adjustment_decide', jsonb_build_object('module', 'M17', 'owner', 'inventory_adjustment_decide_v1', 'as', 'last_approver', 'params', jsonb_build_object('id', 'uuid!', 'decision', 'text!', 'note', 'text'))
  )
$$;

-- ===========================================================================
-- 6. Definition checks and reusable components
-- ===========================================================================
-- Every "use" step is replaced by a copy of the named component, so a published version never depends on something that can change later.
create function private.wf_expand(p_tenant uuid, p_spec jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare steps jsonb := coalesce(p_spec->'steps', '{}'::jsonb); out jsonb := '{}'::jsonb; k text; s jsonb; c public.wf_components; ck text; cs jsonb; pre text; term jsonb; f text; j integer;
begin
  for k, s in select * from jsonb_each(steps) loop
    if s->>'type' = 'use' then
      select * into c from public.wf_components where tenant_id = p_tenant and key = s->>'component';
      if not found then raise exception 'component % not found', s->>'component' using errcode = 'P0404'; end if;
      pre := k || '__';
      out := out || jsonb_build_object(k, jsonb_build_object('type', 'noop', 'next', pre || c.entry));
      for ck, cs in select * from jsonb_each(c.steps) loop
        term := cs;
        foreach f in array array['next', 'then', 'else', 'on_approved', 'on_rejected', 'join'] loop
          if term ? f and jsonb_typeof(term->f) = 'string' then term := jsonb_set(term, array[f], to_jsonb(pre || (term->>f))); end if;
        end loop;
        if term ? 'branches' then term := jsonb_set(term, '{branches}', (select jsonb_agg(pre || b) from jsonb_array_elements_text(term->'branches') b)); end if;
        if term->>'type' in ('action', 'task', 'wait', 'noop') and not (term ? 'next') then term := term || jsonb_build_object('next', s->'next'); end if;
        out := out || jsonb_build_object(pre || ck, term);
      end loop;
    else
      out := out || jsonb_build_object(k, s);
    end if;
  end loop;
  return jsonb_set(p_spec, '{steps}', out);
end $$;

create function private.wf_spec_check(p_spec jsonb) returns void language plpgsql stable security definer set search_path = '' as $$
declare t jsonb := p_spec->'trigger'; steps jsonb := p_spec->'steps'; k text; s jsonb; typ text; actions jsonb := private.wf_actions(); a jsonb; pk text; pt text; ref text; ch jsonb; lvl jsonb; r text; b text;
        staff text[] := array['super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher'];
begin
  if jsonb_typeof(p_spec) <> 'object' or jsonb_typeof(t) <> 'object' or jsonb_typeof(steps) <> 'object' then raise exception 'a definition needs a trigger and steps' using errcode = '22023'; end if;
  if (select count(*) from jsonb_object_keys(steps)) not between 1 and 60 then raise exception 'a definition has 1 to 60 steps' using errcode = '22023'; end if;
  if t->>'type' not in ('event', 'schedule', 'manual', 'record_status') then raise exception 'unknown trigger type' using errcode = '22023'; end if;
  if t->>'type' in ('event', 'record_status') and coalesce(t->>'event_type', '') !~ '^[a-z][a-z_]*(\.[a-z_]+)*(\.\*)?$' then raise exception 'the trigger needs an event type such as fee.payment.received or fee.*' using errcode = '22023'; end if;
  if t->>'type' = 'record_status' and (coalesce(t->>'status_field', '') !~ '^[a-z_]+$' or t->>'to' is null) then raise exception 'a status trigger needs status_field and to' using errcode = '22023'; end if;
  if t->>'type' = 'schedule' then
    if t->>'kind' not in ('interval', 'daily', 'weekly') then raise exception 'schedule kind must be interval, daily or weekly' using errcode = '22023'; end if;
    if t->>'kind' = 'interval' and coalesce((t->>'every_minutes')::int, 0) not between 15 and 43200 then raise exception 'interval must be 15 to 43200 minutes' using errcode = '22023'; end if;
    if t->>'kind' in ('daily', 'weekly') and coalesce(t->>'at', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'at must be HH:MM (India time)' using errcode = '22023'; end if;
    if t->>'kind' = 'weekly' and coalesce((t->>'weekday')::int, 0) not between 1 and 7 then raise exception 'weekday must be 1 (Monday) to 7' using errcode = '22023'; end if;
  end if;
  perform private.wf_eval(t->'filter', '{}'::jsonb);
  if not (steps ? (p_spec->>'start')) then raise exception 'start step not found' using errcode = '22023'; end if;
  for k, s in select * from jsonb_each(steps) loop
    if k !~ '^[a-z][a-z0-9_]{0,59}$' then raise exception 'step names are lowercase letters, digits and underscores' using errcode = '22023'; end if;
    typ := s->>'type';
    if typ not in ('action', 'condition', 'approval', 'parallel', 'task', 'wait', 'end', 'noop') then raise exception 'step %: unknown type', k using errcode = '22023'; end if;
    -- every reference must point at a real step
    foreach pk in array array['next', 'then', 'else', 'on_approved', 'on_rejected', 'join'] loop
      if s ? pk and jsonb_typeof(s->pk) = 'string' and not (steps ? (s->>pk)) then raise exception 'step %: % points at a missing step', k, pk using errcode = '22023'; end if;
    end loop;
    if typ = 'action' then
      a := actions->(s->>'action');
      if a is null then raise exception 'step %: action % is not on the allowlist', k, s->>'action' using errcode = '22023'; end if;
      if exists (select 1 from jsonb_object_keys(coalesce(s->'params', '{}'::jsonb)) pn where not (a->'params' ? pn)) then raise exception 'step %: a parameter is not allowed for this action', k using errcode = '22023'; end if;
      if exists (select 1 from jsonb_each_text(a->'params') e where e.value like '%!' and not (coalesce(s->'params', '{}'::jsonb) ? e.key)) then raise exception 'step %: a required parameter is missing', k using errcode = '22023'; end if;
      if s ? 'max_attempts' and coalesce((s->>'max_attempts')::int, 0) not between 1 and 10 then raise exception 'step %: max_attempts is 1 to 10', k using errcode = '22023'; end if;
    elsif typ = 'condition' then
      perform private.wf_eval(s->'if', '{}'::jsonb);
      if not (s ? 'then' and s ? 'else') then raise exception 'step %: a condition needs then and else', k using errcode = '22023'; end if;
    elsif typ = 'approval' then
      ch := s->'chain';
      if jsonb_typeof(ch) <> 'array' or jsonb_array_length(ch) not between 1 and 5 then raise exception 'step %: an approval chain has 1 to 5 levels', k using errcode = '22023'; end if;
      for lvl in select * from jsonb_array_elements(ch) loop
        if coalesce(lvl->>'mode', 'any') not in ('any', 'all') then raise exception 'step %: mode is any or all', k using errcode = '22023'; end if;
        if coalesce(jsonb_array_length(lvl->'approvers'->'roles'), 0) + coalesce(jsonb_array_length(lvl->'approvers'->'users'), 0) = 0 then raise exception 'step %: every level needs approvers', k using errcode = '22023'; end if;
        for r in select jsonb_array_elements_text(coalesce(lvl->'approvers'->'roles', '[]'::jsonb)) loop
          if not (r = any (staff)) then raise exception 'step %: % cannot approve', k, r using errcode = '22023'; end if;
        end loop;
        if coalesce((lvl->>'due_minutes')::int, 1440) not between 5 and 43200 then raise exception 'step %: due_minutes is 5 to 43200', k using errcode = '22023'; end if;
      end loop;
      if not (s ? 'on_approved' and s ? 'on_rejected') then raise exception 'step %: an approval needs on_approved and on_rejected', k using errcode = '22023'; end if;
    elsif typ = 'parallel' then
      if jsonb_typeof(s->'branches') <> 'array' or jsonb_array_length(s->'branches') not between 2 and 8 then raise exception 'step %: a parallel step has 2 to 8 branches', k using errcode = '22023'; end if;
      for b in select jsonb_array_elements_text(s->'branches') loop
        if not (steps ? b) then raise exception 'step %: branch % is missing', k, b using errcode = '22023'; end if;
      end loop;
      if not (s ? 'join') or coalesce(s->>'wait', 'all') not in ('all', 'any') then raise exception 'step %: a parallel step needs a join step and wait all or any', k using errcode = '22023'; end if;
    elsif typ = 'task' then
      if char_length(coalesce(s->>'title', '')) < 3 or not (s->'assignee' ? 'user_id' or s->'assignee' ? 'role') then raise exception 'step %: a task needs a title and an assignee', k using errcode = '22023'; end if;
    elsif typ = 'wait' then
      if coalesce((s->>'minutes')::int, 0) not between 1 and 43200 then raise exception 'step %: wait is 1 to 43200 minutes', k using errcode = '22023'; end if;
    elsif typ = 'end' then
      if coalesce(s->>'outcome', 'completed') not in ('completed', 'rejected', 'failed') then raise exception 'step %: outcome is completed, rejected or failed', k using errcode = '22023'; end if;
    end if;
  end loop;
end $$;

-- ===========================================================================
-- 7. Approvers: role and campus based, never the maker, never someone who already approved an earlier level
-- ===========================================================================
create function private.wf_approvers(p_tenant uuid, p_spec jsonb, p_campus uuid, p_maker uuid, p_exclude uuid[] default '{}') returns table (user_id uuid, source text)
language sql stable security definer set search_path = '' as $$
  select distinct on (m.user_id) m.user_id, case when m.user_id::text in (select jsonb_array_elements_text(coalesce(p_spec->'users', '[]'::jsonb))) then 'user' else 'role' end
    from public.tenant_memberships m
   where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher')
     and (m.role::text in (select jsonb_array_elements_text(coalesce(p_spec->'roles', '[]'::jsonb))) or m.user_id::text in (select jsonb_array_elements_text(coalesce(p_spec->'users', '[]'::jsonb))))
     and (p_campus is null or private.campus_allows_user(p_tenant, m.user_id, p_campus))
     and m.user_id is distinct from p_maker and not (m.user_id = any (coalesce(p_exclude, '{}')))
$$;

-- ===========================================================================
-- 8. Actions: one fixed dispatcher, no dynamic SQL
-- ===========================================================================
create function private.wf_dispatch(p_run public.wf_runs, p_step text, p_action text, p_params jsonb, p_actor uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := p_run.tenant_id; n integer := 0; u uuid; v jsonb; dkey text := 'wf:' || p_run.id::text || ':' || p_step; depth integer := coalesce((p_run.context #>> '{trigger,payload,_wf_depth}')::int, 0); dec text; v_rec uuid;
begin
  if p_actor is null or not exists (select 1 from public.tenant_memberships m where m.tenant_id = t and m.user_id = p_actor and m.status = 'active') then
    raise exception 'the person this step runs as is not an active member any more' using errcode = '42501';
  end if;
  if p_action = 'notify.in_app' then
    if p_params ? 'user_id' and p_params->>'user_id' is not null then
      if not exists (select 1 from public.tenant_memberships m where m.tenant_id = t and m.user_id = (p_params->>'user_id')::uuid and m.status = 'active') then raise exception 'recipient is not a member' using errcode = 'P0404'; end if;
      perform private.notify(t, (p_params->>'user_id')::uuid, 'system', p_params->>'title', p_params->>'body', p_params->>'url'); n := 1;
    elsif p_params ? 'role' and p_params->>'role' is not null then
      for u in select m.user_id from public.tenant_memberships m where m.tenant_id = t and m.status = 'active' and m.role::text = p_params->>'role' and m.role::text not in ('parent', 'student')
                  and (p_run.campus_id is null or private.campus_allows_user(t, m.user_id, p_run.campus_id)) loop
        perform private.notify(t, u, 'system', p_params->>'title', p_params->>'body', p_params->>'url'); n := n + 1;
      end loop;
    else raise exception 'notify needs user_id or role' using errcode = '22023'; end if;
    return jsonb_build_object('notified', n);
  elsif p_action = 'comms.enqueue' then
    return public.comms_outbox_enqueue_v1(t, p_params->>'channel', p_params->>'category', p_params->>'recipient_kind', (p_params->>'recipient_id')::uuid, null, p_params->>'template_key', p_params->>'locale',
      coalesce(p_params->'payload', '{}'::jsonb), left(dkey, 200), 'workflow', null, null);
  elsif p_action = 'task.create' then
    v_rec := private.wf_task_make(t, p_run.id, null, p_params->>'title', p_params->>'description', nullif(p_params->>'assignee_user_id', '')::uuid, nullif(p_params->>'assignee_role', ''), p_run.campus_id,
                               coalesce(p_params->>'priority', 'normal'), nullif(p_params->>'due_minutes', '')::int, nullif(p_params->>'sla', ''), p_actor);
    return jsonb_build_object('task_id', v_rec);
  elsif p_action = 'event.emit' then
    if p_params->>'event_type' !~ '^wf\.[a-z_]+(\.[a-z_]+)*$' then raise exception 'workflows may only emit events named wf.something' using errcode = '22023'; end if;
    if depth >= 3 then raise exception 'workflow event chain is too deep' using errcode = 'P0409'; end if;
    perform public.emit_domain_event(t, p_params->>'event_type', coalesce(p_params->'payload', '{}'::jsonb) || jsonb_build_object('_wf_depth', depth + 1, '_wf_run', p_run.id, 'campus_id', p_run.campus_id), dkey);
    return jsonb_build_object('emitted', p_params->>'event_type');
  else
    dec := p_params->>'decision';
    if dec not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
    v_rec := (p_params->>'id')::uuid;
    if p_action = 'facility.request_decide' then v := public.facility_request_decide_v1(t, p_actor, v_rec, dec, p_params->>'note');
    elsif p_action = 'reception.visit_decide' then v := public.reception_visit_decide_v1(t, p_actor, v_rec, case dec when 'approve' then 'approve' else 'deny' end, p_params->>'note', null);
    elsif p_action = 'family.leave_decide' then v := public.family_leave_decide_v1(t, p_actor, v_rec, case dec when 'approve' then 'approved' else 'rejected' end, p_params->>'note');
    elsif p_action = 'procurement.indent_decide' then v := public.fin_indent_decide(t, p_actor, v_rec, dec, p_params->>'note');
    elsif p_action = 'inventory.adjustment_decide' then v := public.inventory_adjustment_decide_v1(t, p_actor, v_rec, dec, p_params->>'note');
    else raise exception 'unknown action' using errcode = '22023'; end if;
    return jsonb_build_object('record_id', v_rec, 'decision', dec);
  end if;
end $$;

-- ===========================================================================
-- 9. Tasks and SLA (shared by the task step, the task action and the task API)
-- ===========================================================================
create function private.wf_task_make(p_tenant uuid, p_run uuid, p_step_row uuid, p_title text, p_desc text, p_user uuid, p_role text, p_campus uuid, p_priority text, p_due_minutes integer, p_sla text, p_actor uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare sla public.wf_sla_policies; v_due integer := p_due_minutes; v_remind integer := 60; v_after integer[] := array[0, 1440]; v_roles text[] := array['principal']; v_id uuid;
begin
  if p_user is null and p_role is null then raise exception 'a task needs an assignee' using errcode = '22023'; end if;
  if p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'priority is low, normal, high or urgent' using errcode = '22023'; end if;
  if p_user is not null and not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active') then raise exception 'assignee is not an active member' using errcode = 'P0404'; end if;
  if p_role is not null and p_role not in ('principal', 'admin_staff', 'accountant', 'teacher', 'trustee') then raise exception 'role cannot be assigned tasks' using errcode = '22023'; end if;
  if p_sla is not null then
    select * into sla from public.wf_sla_policies where tenant_id = p_tenant and key = p_sla and active and applies_to = 'task';
    if not found then raise exception 'SLA policy not found' using errcode = 'P0404'; end if;
    v_due := coalesce(v_due, sla.due_minutes); v_remind := sla.remind_before_minutes; v_after := sla.escalate_after_minutes; v_roles := sla.escalate_to_roles;
  end if;
  if v_due is not null and v_due not between 5 and 43200 * 3 then raise exception 'due_minutes is out of range' using errcode = '22023'; end if;
  insert into public.wf_tasks (tenant_id, run_id, step_row_id, title, description, assignee_user_id, assignee_role, campus_id, priority, due_at, sla_policy_id, escalate_to_roles, escalate_after_minutes, remind_before_minutes, created_by)
  values (p_tenant, p_run, p_step_row, btrim(p_title), left(p_desc, 2000), p_user, p_role, p_campus, p_priority, case when v_due is null then null else now() + make_interval(mins => v_due) end, sla.id, v_roles, v_after, v_remind, p_actor) returning wf_tasks.id into v_id;
  perform private.wf_event(p_tenant, p_actor, 'task', 'task.created', null, null, p_run, v_id, null, jsonb_build_object('title', btrim(p_title), 'assignee_user_id', p_user, 'assignee_role', p_role, 'priority', p_priority), '{}'::jsonb);
  if p_user is not null then perform private.notify(p_tenant, p_user, 'system', 'New task: ' || left(btrim(p_title), 150), p_desc, '/tasks'); end if;
  return v_id;
end $$;


create function private.wf_max(p_spec jsonb, p_key text, p_default integer) returns integer language sql immutable set search_path = '' as $$
  select coalesce(nullif(p_spec->'steps'->p_key->>'max_attempts', '')::int, p_default)
$$;

-- ===========================================================================
-- 10. The interpreter
-- ===========================================================================
create function private.wf_start_run(p_tenant uuid, p_def uuid, p_version uuid, p_type text, p_ref text, p_idem text, p_payload jsonb, p_campus uuid, p_maker uuid, p_started_by uuid, p_event_type text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v public.wf_versions; d public.wf_definitions; v_run uuid; ctx jsonb; pol public.wf_policy := private.wf_policy_row(p_tenant); first_key text; k jsonb;
begin
  select * into v from public.wf_versions where id = p_version and tenant_id = p_tenant and state = 'published';
  select * into d from public.wf_definitions where id = p_def and tenant_id = p_tenant;
  if v.id is null or d.id is null or d.status <> 'active' then return null; end if;
  -- a campus-scoped workflow only handles records of its own campuses (default deny when the record names none)
  if coalesce(cardinality(d.campus_ids), 0) > 0 and (p_campus is null or not (p_campus = any (d.campus_ids))) then return null; end if;
  ctx := jsonb_build_object('trigger', jsonb_build_object('type', p_type, 'event_type', p_event_type, 'payload', coalesce(p_payload, '{}'::jsonb)), 'steps', '{}'::jsonb,
                            'run', jsonb_build_object('campus_id', p_campus, 'maker_user_id', p_maker, 'definition', d.key, 'version', v.version));
  insert into public.wf_runs (tenant_id, definition_id, version_id, trigger_type, trigger_ref, idempotency_key, context, campus_id, maker_user_id, started_by, run_as_user)
  values (p_tenant, p_def, p_version, p_type, p_ref, p_idem, ctx, p_campus, coalesce(p_maker, case when p_type = 'manual' then p_started_by end), p_started_by, v.run_as_user)
  on conflict (tenant_id, idempotency_key) do nothing returning wf_runs.id into v_run;
  if v_run is null then return null; end if;
  first_key := v.spec->>'start';
  insert into public.wf_run_steps (tenant_id, run_id, step_key, kind, max_attempts) values (p_tenant, v_run, first_key, v.spec->'steps'->first_key->>'type', private.wf_max(v.spec, first_key, pol.max_attempts));
  perform private.wf_event(p_tenant, p_started_by, 'run', 'run.started', p_def, p_version, v_run, null, null, jsonb_build_object('trigger', p_type, 'ref', p_ref), '{}'::jsonb);
  return v_run;
end $$;

create function private.wf_finish(p_run uuid, p_status text, p_error text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.wf_runs;
begin
  update public.wf_runs set status = p_status, error = left(p_error, 400), finished_at = now(), locked_by = null, next_run_at = 'infinity' where id = p_run and status not in ('completed', 'failed', 'cancelled', 'dead') returning * into r;
  if found then perform private.wf_event(r.tenant_id, null, case when p_status = 'dead' then 'dead_letter' else 'run' end, 'run.' || p_status, r.definition_id, r.version_id, r.id, null, null, jsonb_build_object('error', left(p_error, 400)), '{}'::jsonb); end if;
end $$;

-- A branch of a parallel step ended: when the join condition holds, continue after the join exactly once.
create function private.wf_branch_done(p_run uuid, p_par uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare par public.wf_run_steps; spec jsonb; ps jsonb; r public.wf_runs; open_n integer; wait_mode text; j text; pol public.wf_policy;
begin
  select * into par from public.wf_run_steps where id = p_par for update;
  if par.status <> 'waiting' then return; end if;
  select * into r from public.wf_runs where id = p_run;
  select v.spec into spec from public.wf_versions v where v.id = r.version_id;
  ps := spec->'steps'->par.step_key; wait_mode := coalesce(ps->>'wait', 'all'); j := ps->>'join';
  select count(*) into open_n from public.wf_run_steps where run_id = p_run and parallel_row_id = p_par and status in ('pending', 'waiting', 'running');
  if wait_mode = 'all' and open_n > 0 then return; end if;
  if wait_mode = 'any' then update public.wf_run_steps set status = 'cancelled', finished_at = now() where run_id = p_run and parallel_row_id = p_par and status in ('pending', 'waiting', 'running'); end if;
  update public.wf_run_steps set status = 'done', finished_at = now(), output = jsonb_build_object('joined', wait_mode) where id = p_par;
  pol := private.wf_policy_row(r.tenant_id);
  insert into public.wf_run_steps (tenant_id, run_id, step_key, token, kind, parallel_row_id, max_attempts) values (r.tenant_id, p_run, j, par.token, spec->'steps'->j->>'type', par.parallel_row_id, private.wf_max(spec, j, pol.max_attempts))
  on conflict (run_id, step_key, token) do nothing;
end $$;

create function private.wf_next(p_run uuid, p_row public.wf_run_steps, p_next text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.wf_runs; spec jsonb; par public.wf_run_steps; pjoin text; pol public.wf_policy; ins integer;
begin
  select * into r from public.wf_runs where id = p_run;
  select v.spec into spec from public.wf_versions v where v.id = r.version_id;
  if p_row.parallel_row_id is not null then
    select * into par from public.wf_run_steps where id = p_row.parallel_row_id;
    pjoin := spec->'steps'->par.step_key->>'join';
  end if;
  if p_next is null or (p_row.parallel_row_id is not null and p_next = pjoin) then
    if p_row.parallel_row_id is not null then perform private.wf_branch_done(p_run, p_row.parallel_row_id); end if;
    return;
  end if;
  pol := private.wf_policy_row(r.tenant_id);
  insert into public.wf_run_steps (tenant_id, run_id, step_key, token, kind, parallel_row_id, max_attempts) values (r.tenant_id, p_run, p_next, p_row.token, spec->'steps'->p_next->>'type', p_row.parallel_row_id, private.wf_max(spec, p_next, pol.max_attempts))
  on conflict (run_id, step_key, token) do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then raise exception 'loop detected at step %', p_next using errcode = 'P0409'; end if;
end $$;

create function private.wf_complete(p_row public.wf_run_steps, p_output jsonb, p_next text) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.wf_run_steps set status = 'done', output = p_output, finished_at = now(), error = null where id = p_row.id;
  update public.wf_runs set context = jsonb_set(context, '{steps}', coalesce(context->'steps', '{}'::jsonb) || jsonb_build_object(p_row.step_key, jsonb_build_object('output', coalesce(p_output, '{}'::jsonb)))) where id = p_row.run_id;
  perform private.wf_next(p_row.run_id, p_row, p_next);
end $$;

-- Open one level of an approval chain.
create function private.wf_open_approval(p_run public.wf_runs, p_row public.wf_run_steps, p_step jsonb, p_level integer, p_exclude uuid[]) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare lvl jsonb := p_step->'chain'->(p_level - 1); total integer := jsonb_array_length(p_step->'chain'); sla public.wf_sla_policies; win integer; esc text[] := array['principal']; v_appr uuid; n integer := 0; u record; d record; title text;
begin
  if p_step ? 'sla' and p_step->>'sla' is not null then
    select * into sla from public.wf_sla_policies where tenant_id = p_run.tenant_id and key = p_step->>'sla' and active and applies_to = 'approval';
    if found then esc := sla.escalate_to_roles; end if;
  end if;
  win := coalesce((lvl->>'due_minutes')::int, sla.due_minutes, 1440);
  title := coalesce(nullif(p_step->>'title', ''), 'Approval needed') ;
  insert into public.wf_approvals (tenant_id, run_id, step_row_id, step_key, level, levels_total, mode, title, subject, campus_id, maker_user_id, window_minutes, due_at, escalate_to_roles, approver_spec, exclude_users)
  values (p_run.tenant_id, p_run.id, p_row.id, p_row.step_key, p_level, total, coalesce(lvl->>'mode', 'any'), left(private.wf_resolve(to_jsonb(title), p_run.context) #>> '{}', 200),
          coalesce(private.wf_resolve(p_step->'subject', p_run.context), '{}'::jsonb), p_run.campus_id, p_run.maker_user_id, win, now() + make_interval(mins => win), esc, lvl->'approvers', coalesce(p_exclude, '{}'))
  returning wf_approvals.id into v_appr;
  for u in select * from private.wf_approvers(p_run.tenant_id, lvl->'approvers', p_run.campus_id, p_run.maker_user_id, p_exclude) loop
    insert into public.wf_approval_assignees (tenant_id, approval_id, user_id, source) values (p_run.tenant_id, v_appr, u.user_id, u.source); n := n + 1;
  end loop;
  if n = 0 then
    -- nobody on the named roles at this campus: the school's fallback roles take it (never auto-approved, never skipped)
    for u in select * from private.wf_approvers(p_run.tenant_id, jsonb_build_object('roles', to_jsonb(esc)), p_run.campus_id, p_run.maker_user_id, p_exclude) loop
      insert into public.wf_approval_assignees (tenant_id, approval_id, user_id, source) values (p_run.tenant_id, v_appr, u.user_id, 'escalation'); n := n + 1;
    end loop;
  end if;
  if n = 0 then raise exception 'no eligible approver for level % (the maker and earlier approvers are excluded)', p_level using errcode = 'P0409'; end if;
  for u in select a.user_id from public.wf_approval_assignees a where a.approval_id = v_appr loop
    perform private.notify(p_run.tenant_id, u.user_id, 'system', 'Approval needed: ' || left(title, 150), 'Open your approvals to decide.', '/approvals');
    for d in select dl.delegate_user_id from public.wf_delegations dl where dl.tenant_id = p_run.tenant_id and dl.delegator_user_id = u.user_id and dl.revoked_at is null and now() between dl.starts_at and dl.ends_at
                and (dl.campus_id is null or dl.campus_id = p_run.campus_id) and dl.delegate_user_id is distinct from p_run.maker_user_id loop
      perform private.notify(p_run.tenant_id, d.delegate_user_id, 'system', 'Approval needed (delegated): ' || left(title, 130), 'Open your approvals to decide.', '/approvals');
    end loop;
  end loop;
  perform private.wf_event(p_run.tenant_id, null, 'approval', 'approval.requested', p_run.definition_id, p_run.version_id, p_run.id, v_appr, null, jsonb_build_object('level', p_level, 'of', total, 'assignees', n, 'due_at', now() + make_interval(mins => win)), '{}'::jsonb);
  return v_appr;
end $$;

-- Runs one step. Its effects and its bookkeeping commit together or not at all, so a retry can never repeat a business action.
create function private.wf_exec_step(p_row_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare row_ public.wf_run_steps; r public.wf_runs; spec jsonb; st jsonb; typ text; params jsonb; out jsonb; actor uuid; nxt text; b text; i integer := 0; bt text; err text; wid uuid; step_cond boolean;
        actions jsonb := private.wf_actions(); act jsonb; pol public.wf_policy;
begin
  select * into row_ from public.wf_run_steps where id = p_row_id and status = 'pending' for update skip locked;
  if not found then return; end if;
  select * into r from public.wf_runs where id = row_.run_id;
  select v.spec into spec from public.wf_versions v where v.id = r.version_id;
  st := spec->'steps'->row_.step_key; typ := st->>'type';
  update public.wf_run_steps set status = 'running', attempt = attempt + 1 where id = row_.id returning * into row_;
  begin
    if typ = 'noop' then perform private.wf_complete(row_, '{}'::jsonb, st->>'next');
    elsif typ = 'end' then
      perform private.wf_complete(row_, jsonb_build_object('outcome', coalesce(st->>'outcome', 'completed')), null);
      update public.wf_runs set context = jsonb_set(context, '{outcome}', to_jsonb(coalesce(st->>'outcome', 'completed'))) where id = r.id;
      if st->>'outcome' = 'failed' then
        update public.wf_run_steps set status = 'cancelled', finished_at = now() where run_id = r.id and status in ('pending', 'waiting');
        perform private.wf_finish(r.id, 'failed', coalesce(st->>'reason', 'the workflow ended as failed'));
      end if;
    elsif typ = 'condition' then
      step_cond := private.wf_eval(private.wf_resolve(st->'if', r.context), r.context);
      perform private.wf_complete(row_, jsonb_build_object('result', step_cond), case when step_cond then st->>'then' else st->>'else' end);
    elsif typ = 'action' then
      act := actions->(st->>'action');
      params := private.wf_resolve(coalesce(st->'params', '{}'::jsonb), r.context);
      actor := case when coalesce(st->>'as', act->>'as') = 'last_approver' then nullif(r.context #>> '{approval,decided_by}', '')::uuid else r.run_as_user end;
      if actor is null then raise exception 'this action needs an approver before it' using errcode = '22023'; end if;
      out := private.wf_dispatch(r, row_.step_key, st->>'action', params, actor);
      perform private.wf_complete(row_, coalesce(out, '{}'::jsonb), st->>'next');
    elsif typ = 'wait' then
      update public.wf_run_steps set status = 'waiting', next_attempt_at = now() + make_interval(mins => (st->>'minutes')::int) where id = row_.id;
    elsif typ = 'parallel' then
      update public.wf_run_steps set status = 'waiting' where id = row_.id;
      pol := private.wf_policy_row(r.tenant_id);
      for b in select jsonb_array_elements_text(st->'branches') loop
        i := i + 1;
        insert into public.wf_run_steps (tenant_id, run_id, step_key, token, kind, parallel_row_id, max_attempts) values (r.tenant_id, r.id, b, row_.token || '/' || row_.step_key || '.' || i, spec->'steps'->b->>'type', row_.id, private.wf_max(spec, b, pol.max_attempts));
      end loop;
    elsif typ = 'task' then
      wid := private.wf_task_make(r.tenant_id, r.id, row_.id, private.wf_resolve(st->'title', r.context) #>> '{}', private.wf_resolve(st->'description', r.context) #>> '{}',
        nullif(private.wf_resolve(st->'assignee'->'user_id', r.context) #>> '{}', '')::uuid, nullif(st->'assignee'->>'role', ''), r.campus_id, coalesce(st->>'priority', 'normal'), nullif(st->>'due_minutes', '')::int, nullif(st->>'sla', ''), r.run_as_user);
      update public.wf_run_steps set status = 'waiting', output = jsonb_build_object('task_id', wid) where id = row_.id;
    elsif typ = 'approval' then
      perform private.wf_open_approval(r, row_, st, 1, '{}');
      update public.wf_run_steps set status = 'waiting' where id = row_.id;
    end if;
  exception when others then
    get stacked diagnostics err = message_text;
    select * into row_ from public.wf_run_steps where id = p_row_id;
    if row_.attempt >= row_.max_attempts then
      if st->>'on_error' = 'continue' and typ = 'action' then
        update public.wf_run_steps set status = 'running' where id = row_.id;
        perform private.wf_complete(row_, jsonb_build_object('error', left(err, 300), 'continued', true), st->>'next');
      else
        update public.wf_run_steps set status = 'failed', error = left(err, 300), finished_at = now() where id = row_.id;
        perform private.wf_finish(r.id, 'dead', 'step ' || row_.step_key || ': ' || err);
      end if;
    else
      update public.wf_run_steps set status = 'pending', error = left(err, 300), next_attempt_at = now() + make_interval(secs => 30 * power(2, row_.attempt - 1)::int) where id = row_.id;
      perform private.wf_event(r.tenant_id, null, 'step', 'step.retry_scheduled', r.definition_id, r.version_id, r.id, row_.id, null, jsonb_build_object('step', row_.step_key, 'attempt', row_.attempt, 'error', left(err, 200)), '{}'::jsonb);
    end if;
  end;
end $$;

-- Moves a run as far as it can go, then records where it is waiting.
create function private.wf_advance(p_run uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r public.wf_runs; n integer := 0; rid uuid; open_n integer; wake timestamptz; w public.wf_run_steps;
begin
  select * into r from public.wf_runs where id = p_run for update;
  if not found or r.status in ('completed', 'failed', 'cancelled', 'dead') then return; end if;
  update public.wf_runs set status = 'running' where id = p_run;
  loop
    n := n + 1; exit when n > 300;
    -- a wait that has run out continues
    for w in select s.* from public.wf_run_steps s where s.run_id = p_run and s.status = 'waiting' and s.kind = 'wait' and s.next_attempt_at <= now() loop
      perform private.wf_complete(w, jsonb_build_object('waited', true), (select v.spec->'steps'->w.step_key->>'next' from public.wf_versions v where v.id = r.version_id));
    end loop;
    select s.id into rid from public.wf_run_steps s where s.run_id = p_run and s.status = 'pending' and s.next_attempt_at <= now() order by s.created_at, s.id limit 1;
    exit when rid is null;
    perform private.wf_exec_step(rid);
    select * into r from public.wf_runs where id = p_run;
    exit when r.status in ('completed', 'failed', 'cancelled', 'dead');
  end loop;
  select * into r from public.wf_runs where id = p_run;
  if r.status in ('completed', 'failed', 'cancelled', 'dead') then return; end if;
  select count(*) into open_n from public.wf_run_steps where run_id = p_run and status in ('pending', 'waiting', 'running');
  if open_n = 0 then perform private.wf_finish(p_run, 'completed', null); return; end if;
  select min(next_attempt_at) into wake from public.wf_run_steps where run_id = p_run and ((status = 'pending') or (status = 'waiting' and kind = 'wait'));
  update public.wf_runs set status = 'waiting', next_run_at = coalesce(wake, 'infinity'), locked_by = null where id = p_run;
end $$;

-- The other half of a waiting step: someone decided, completed or the time ran out.
create function private.wf_resume(p_row_id uuid, p_output jsonb, p_next text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare row_ public.wf_run_steps;
begin
  select * into row_ from public.wf_run_steps where id = p_row_id for update;
  if not found or row_.status <> 'waiting' then return; end if;
  perform private.wf_complete(row_, p_output, p_next);
  update public.wf_runs set status = 'pending', next_run_at = now() where id = row_.run_id and status in ('waiting', 'running');
  perform private.wf_advance(row_.run_id);
end $$;

-- ===========================================================================
-- 11. Small shared helpers for the public functions
-- ===========================================================================
create function private.wf_step_spec(p_run uuid, p_step text) returns jsonb language sql stable security definer set search_path = '' as $$
  select v.spec->'steps'->p_step from public.wf_runs r join public.wf_versions v on v.id = r.version_id where r.id = p_run
$$;

create function private.wf_next_fire(p_kind text, p_every integer, p_at text, p_weekday integer, p_after timestamptz) returns timestamptz language plpgsql immutable set search_path = '' as $$
declare l timestamp := (p_after at time zone 'UTC') + interval '5 hours 30 minutes'; c timestamp;
begin
  if p_kind = 'interval' then return p_after + make_interval(mins => p_every); end if;
  c := date_trunc('day', l) + p_at::time;
  while c <= l or (p_kind = 'weekly' and extract(isodow from c)::int <> p_weekday) loop c := c + interval '1 day'; end loop;
  return (c - interval '5 hours 30 minutes') at time zone 'UTC';
end $$;

-- Publishes a version: retires the previous one, makes it current, and (re)creates its schedule.
create function private.wf_publish(p_version uuid, p_by uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v public.wf_versions; d public.wf_definitions; t jsonb; prev uuid;
begin
  select * into v from public.wf_versions where id = p_version for update;
  select * into d from public.wf_definitions where id = v.definition_id for update;
  prev := d.current_version_id;
  if prev is not null and prev <> v.id then update public.wf_versions set state = 'retired' where id = prev and state = 'published'; end if;
  update public.wf_versions set state = 'published', published_at = now(), decided_by = coalesce(decided_by, p_by), decided_at = coalesce(decided_at, now()) where id = v.id;
  update public.wf_definitions set current_version_id = v.id, status = case when status in ('draft') then 'active' else status end, updated_at = now() where id = d.id;
  t := v.spec->'trigger';
  delete from public.wf_schedules where definition_id = d.id;
  if t->>'type' = 'schedule' then
    insert into public.wf_schedules (tenant_id, definition_id, version_id, kind, every_minutes, at_time, weekday, next_fire_at)
    values (d.tenant_id, d.id, v.id, t->>'kind', nullif(t->>'every_minutes', '')::int, t->>'at', nullif(t->>'weekday', '')::int, private.wf_next_fire(t->>'kind', nullif(t->>'every_minutes', '')::int, t->>'at', nullif(t->>'weekday', '')::int, now()));
  elsif t->>'type' in ('event', 'record_status') then
    insert into public.wf_event_cursor (tenant_id) values (d.tenant_id) on conflict do nothing;
  end if;
  perform private.wf_event(d.tenant_id, p_by, 'version', 'version.published', d.id, v.id, null, null, jsonb_build_object('previous_version_id', prev), jsonb_build_object('version', v.version, 'spec_hash', v.spec_hash), '{}'::jsonb);
end $$;

create function private.wf_check_run_as(p_tenant uuid, p_author public.tenant_memberships, p_run_as uuid) returns void language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant and x.user_id = p_run_as and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff', 'accountant');
  if not found then raise exception 'a workflow runs as an active principal, admin staff or accountant' using errcode = '22023'; end if;
  if private.iam_rank(m.role::text) > private.iam_rank(p_author.role::text) then raise exception 'a workflow cannot run with more authority than its author' using errcode = '42501'; end if;
end $$;

-- ===========================================================================
-- 12. Catalogue
-- ===========================================================================
create function public.wf_catalog_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a jsonb := private.wf_actions(); k text; v jsonb;
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  return jsonb_build_object(
    'trigger_types', jsonb_build_array(
      jsonb_build_object('type', 'event', 'fields', jsonb_build_array('event_type (exact or prefix.*)', 'filter')),
      jsonb_build_object('type', 'record_status', 'fields', jsonb_build_array('event_type', 'status_field', 'to', 'filter')),
      jsonb_build_object('type', 'schedule', 'fields', jsonb_build_array('kind: interval|daily|weekly', 'every_minutes', 'at (HH:MM India time)', 'weekday')),
      jsonb_build_object('type', 'manual', 'fields', jsonb_build_array('roles'))),
    'step_types', jsonb_build_array('action', 'condition', 'approval', 'parallel', 'task', 'wait', 'end', 'noop', 'use'),
    'operators', jsonb_build_array('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists', 'all', 'any', 'not'),
    'actions', (select jsonb_object_agg(e.key, e.value - 'owner' || jsonb_build_object('owner_function', e.value->>'owner')) from jsonb_each(a) e),
    'approver_roles', jsonb_build_array('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher'),
    'known_event_types', coalesce((select jsonb_agg(x.event_type order by x.event_type) from (select distinct e.event_type from public.domain_events e where e.tenant_id = p_tenant_id and e.created_at > now() - interval '90 days' and e.event_type not like 'wf.%' limit 200) x), '[]'::jsonb),
    'limits', jsonb_build_object('steps', 60, 'approval_levels', 5, 'parallel_branches', 8, 'max_attempts', 10, 'wait_minutes', 43200, 'delegation_days', 90, 'event_chain_depth', 3));
end $$;

-- ===========================================================================
-- 13. Definitions and versions
-- ===========================================================================
create function private.wf_def_json(d public.wf_definitions) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(d) || jsonb_build_object('current_version', (select v.version from public.wf_versions v where v.id = d.current_version_id),
    'open_version', (select jsonb_build_object('id', v.id, 'version', v.version, 'state', v.state) from public.wf_versions v where v.definition_id = d.id and v.state in ('draft', 'submitted') order by v.version desc limit 1),
    'trigger', (select v.spec->'trigger' from public.wf_versions v where v.id = coalesce(d.current_version_id, (select x.id from public.wf_versions x where x.definition_id = d.id order by x.version desc limit 1))))
$$;

create function public.wf_def_create_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_name text, p_description text, p_kind text, p_campus_ids uuid[], p_spec jsonb, p_run_as uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); d public.wf_definitions; v_run_as uuid := coalesce(p_run_as, p_actor_id); v_spec jsonb; vid uuid; c uuid;
begin
  if p_kind not in ('workflow', 'rule') then raise exception 'kind is workflow or rule' using errcode = '22023'; end if;
  foreach c in array coalesce(p_campus_ids, '{}') loop
    if not exists (select 1 from public.campuses x where x.tenant_id = p_tenant_id and x.id = c) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  end loop;
  if not private.wf_covers_def(p_tenant_id, p_actor_id, p_campus_ids) then raise exception 'a campus-scoped administrator can only build workflows for their own campuses' using errcode = '42501'; end if;
  perform private.wf_check_run_as(p_tenant_id, a, v_run_as);
  v_spec := private.wf_expand(p_tenant_id, p_spec);
  perform private.wf_spec_check(v_spec);
  begin
    insert into public.wf_definitions (tenant_id, key, name, description, kind, campus_ids, created_by) values (p_tenant_id, p_key, btrim(p_name), p_description, p_kind, coalesce(p_campus_ids, '{}'), p_actor_id) returning * into d;
  exception when unique_violation then raise exception 'a workflow with this key already exists' using errcode = 'P0409'; when check_violation then raise exception 'name or key is not valid' using errcode = '22023'; end;
  insert into public.wf_versions (tenant_id, definition_id, version, spec, spec_hash, run_as_user, author) values (p_tenant_id, d.id, 1, v_spec, md5(v_spec::text), v_run_as, p_actor_id) returning id into vid;
  perform private.wf_event(p_tenant_id, p_actor_id, 'definition', 'definition.created', d.id, vid, null, null, null, jsonb_build_object('key', d.key, 'kind', d.kind), '{}'::jsonb);
  return private.wf_def_json(d) || jsonb_build_object('version_id', vid);
end $$;

create function public.wf_def_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(private.wf_def_json(d) || jsonb_build_object('runs_30d', (select count(*) from public.wf_runs r where r.definition_id = d.id and r.started_at > now() - interval '30 days'),
            'failed_30d', (select count(*) from public.wf_runs r where r.definition_id = d.id and r.status in ('failed', 'dead') and r.started_at > now() - interval '30 days')) order by d.created_at desc)
    from public.wf_definitions d where d.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or d.status = p->>'status') and (nullif(p->>'kind', '') is null or d.kind = p->>'kind')
      and (nullif(p->>'q', '') is null or d.name ilike '%' || (p->>'q') || '%' or d.key ilike '%' || (p->>'q') || '%')
      and private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids)), '[]'::jsonb);
end $$;

create function public.wf_def_get_v1(p_tenant_id uuid, p_actor_id uuid, p_def_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.wf_definitions;
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  select * into d from public.wf_definitions x where x.tenant_id = p_tenant_id and x.id = p_def_id;
  if not found or not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'workflow not found' using errcode = 'P0404'; end if;
  return private.wf_def_json(d) || jsonb_build_object(
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'state', v.state, 'author', v.author, 'run_as_user', v.run_as_user, 'spec_hash', v.spec_hash, 'submitted_at', v.submitted_at,
       'decided_by', v.decided_by, 'decided_at', v.decided_at, 'decision_note', v.decision_note, 'published_at', v.published_at, 'created_at', v.created_at) order by v.version desc) from public.wf_versions v where v.definition_id = d.id), '[]'::jsonb),
    'schedule', (select to_jsonb(s) - 'tenant_id' from public.wf_schedules s where s.definition_id = d.id));
end $$;

create function public.wf_version_get_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.wf_versions; d public.wf_definitions;
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  select * into v from public.wf_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id;
  if not found then raise exception 'version not found' using errcode = 'P0404'; end if;
  select * into d from public.wf_definitions where id = v.definition_id;
  if not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'version not found' using errcode = 'P0404'; end if;
  return to_jsonb(v) - 'tenant_id';
end $$;

create function public.wf_version_create_v1(p_tenant_id uuid, p_actor_id uuid, p_def_id uuid, p_spec jsonb, p_run_as uuid default null, p_from_version uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); d public.wf_definitions; src public.wf_versions; v_spec jsonb; vid uuid; n integer; v_run_as uuid;
begin
  select * into d from public.wf_definitions x where x.tenant_id = p_tenant_id and x.id = p_def_id for update;
  if not found or not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'workflow not found' using errcode = 'P0404'; end if;
  if d.status = 'archived' then raise exception 'an archived workflow cannot change' using errcode = 'P0409'; end if;
  if exists (select 1 from public.wf_versions v where v.definition_id = d.id and v.state in ('draft', 'submitted')) then raise exception 'finish or reject the open version first' using errcode = 'P0409'; end if;
  if p_from_version is not null then
    select * into src from public.wf_versions where id = p_from_version and definition_id = d.id;
    if not found then raise exception 'source version not found' using errcode = 'P0404'; end if;
  end if;
  v_run_as := coalesce(p_run_as, src.run_as_user, (select v.run_as_user from public.wf_versions v where v.id = d.current_version_id), p_actor_id);
  v_spec := private.wf_expand(p_tenant_id, coalesce(p_spec, src.spec));
  perform private.wf_spec_check(v_spec);
  perform private.wf_check_run_as(p_tenant_id, a, v_run_as);
  select coalesce(max(version), 0) + 1 into n from public.wf_versions where definition_id = d.id;
  insert into public.wf_versions (tenant_id, definition_id, version, spec, spec_hash, run_as_user, author) values (p_tenant_id, d.id, n, v_spec, md5(v_spec::text), v_run_as, p_actor_id) returning id into vid;
  perform private.wf_event(p_tenant_id, p_actor_id, 'version', 'version.drafted', d.id, vid, null, null, null, jsonb_build_object('version', n, 'from_version', p_from_version), '{}'::jsonb);
  return jsonb_build_object('version_id', vid, 'version', n, 'state', 'draft');
end $$;

create function public.wf_version_update_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_spec jsonb, p_run_as uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); v public.wf_versions; d public.wf_definitions; v_spec jsonb; v_run_as uuid;
begin
  select * into v from public.wf_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id for update;
  if not found then raise exception 'version not found' using errcode = 'P0404'; end if;
  select * into d from public.wf_definitions where id = v.definition_id;
  if not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'version not found' using errcode = 'P0404'; end if;
  if v.state <> 'draft' then raise exception 'only a draft can be edited' using errcode = 'P0409'; end if;
  if v.author <> p_actor_id then raise exception 'only the author edits a draft' using errcode = '42501'; end if;
  v_run_as := coalesce(p_run_as, v.run_as_user);
  v_spec := private.wf_expand(p_tenant_id, p_spec);
  perform private.wf_spec_check(v_spec);
  perform private.wf_check_run_as(p_tenant_id, a, v_run_as);
  update public.wf_versions set spec = v_spec, spec_hash = md5(v_spec::text), run_as_user = v_run_as where id = v.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'version', 'version.edited', d.id, v.id, null, null, null, jsonb_build_object('spec_hash', md5(v_spec::text)), '{}'::jsonb);
  return jsonb_build_object('version_id', v.id, 'version', v.version, 'state', 'draft', 'spec_hash', md5(v_spec::text));
end $$;

create function public.wf_version_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); v public.wf_versions; d public.wf_definitions; pol public.wf_policy := private.wf_policy_row(p_tenant_id); u uuid;
begin
  select * into v from public.wf_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id for update;
  if not found then raise exception 'version not found' using errcode = 'P0404'; end if;
  select * into d from public.wf_definitions where id = v.definition_id for update;
  if not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'version not found' using errcode = 'P0404'; end if;
  if v.state <> 'draft' then raise exception 'only a draft can be submitted' using errcode = 'P0409'; end if;
  if v.author <> p_actor_id then raise exception 'only the author submits a draft' using errcode = '42501'; end if;
  perform private.wf_spec_check(v.spec);
  perform private.wf_check_run_as(p_tenant_id, a, v.run_as_user);
  update public.wf_versions set state = 'submitted', submitted_at = now() where id = v.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'version', 'version.submitted', d.id, v.id, null, null, null, jsonb_build_object('version', v.version), jsonb_build_object('change_approval_required', pol.require_change_approval));
  if not pol.require_change_approval then
    update public.wf_versions set decided_by = p_actor_id, decided_at = now(), decision_note = 'published without separate approval (school policy)' where id = v.id;
    perform private.wf_publish(v.id, p_actor_id);
    return jsonb_build_object('version_id', v.id, 'state', 'published');
  end if;
  for u in select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text in ('super_admin', 'principal') and m.designation is null and m.user_id <> p_actor_id
              and private.wf_covers_def(p_tenant_id, m.user_id, d.campus_ids) loop
    perform private.notify(p_tenant_id, u, 'system', 'Workflow change to approve: ' || left(d.name, 120), 'Review the new version before it goes live.', '/workflows');
  end loop;
  return jsonb_build_object('version_id', v.id, 'state', 'submitted');
end $$;

create function public.wf_version_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_approve boolean, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); v public.wf_versions; d public.wf_definitions; ra public.tenant_memberships;
begin
  select * into v from public.wf_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id for update;
  if not found then raise exception 'version not found' using errcode = 'P0404'; end if;
  select * into d from public.wf_definitions where id = v.definition_id for update;
  if not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'version not found' using errcode = 'P0404'; end if;
  if v.state <> 'submitted' then raise exception 'this version is not waiting for a decision' using errcode = 'P0409'; end if;
  if v.author = p_actor_id then
    perform private.wf_event(p_tenant_id, p_actor_id, 'security', 'change.denied_self', d.id, v.id, null, null, null, null, '{}'::jsonb);
    return jsonb_build_object('denied', 'self_approval');
  end if;
  if not p_approve and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  select * into ra from public.tenant_memberships where tenant_id = p_tenant_id and user_id = v.run_as_user;
  if p_approve and private.iam_rank(a.role::text) < private.iam_rank(ra.role::text) then raise exception 'the approver must have at least the authority the workflow runs with' using errcode = '42501'; end if;
  update public.wf_versions set decided_by = p_actor_id, decided_at = now(), decision_note = left(btrim(coalesce(p_note, '')), 300), state = case when p_approve then 'submitted' else 'rejected' end where id = v.id;
  if p_approve then perform private.wf_publish(v.id, p_actor_id);
  else perform private.wf_event(p_tenant_id, p_actor_id, 'version', 'version.rejected', d.id, v.id, null, null, null, jsonb_build_object('version', v.version), jsonb_build_object('note', left(btrim(p_note), 300))); end if;
  perform private.notify(p_tenant_id, v.author, 'system', 'Your workflow version was ' || case when p_approve then 'approved' else 'rejected' end, left(coalesce(p_note, ''), 300), '/workflows');
  return jsonb_build_object('version_id', v.id, 'state', case when p_approve then 'published' else 'rejected' end);
end $$;

create function public.wf_def_status_v1(p_tenant_id uuid, p_actor_id uuid, p_def_id uuid, p_action text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); d public.wf_definitions; v_new text;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into d from public.wf_definitions x where x.tenant_id = p_tenant_id and x.id = p_def_id for update;
  if not found or not private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids) then raise exception 'workflow not found' using errcode = 'P0404'; end if;
  if p_action = 'suspend' then
    if d.status <> 'active' then raise exception 'only an active workflow can be suspended' using errcode = 'P0409'; end if; v_new := 'suspended';
  elsif p_action = 'resume' then
    if d.status <> 'suspended' or d.current_version_id is null then raise exception 'only a suspended workflow can resume' using errcode = 'P0409'; end if; v_new := 'active';
  elsif p_action = 'archive' then
    if d.status = 'archived' then raise exception 'already archived' using errcode = 'P0409'; end if; v_new := 'archived';
  else raise exception 'action is suspend, resume or archive' using errcode = '22023'; end if;
  update public.wf_definitions set status = v_new, updated_at = now() where id = d.id;
  update public.wf_schedules set active = (v_new = 'active') where definition_id = d.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'definition', 'definition.' || p_action, d.id, d.current_version_id, null, null, jsonb_build_object('status', d.status), jsonb_build_object('status', v_new), jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return private.wf_def_json((select x from public.wf_definitions x where x.id = d.id));
end $$;

-- Reusable steps: saved once, copied into a definition when it is written, so a published version never changes underneath.
create function public.wf_component_set_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_name text, p_entry text, p_steps jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); probe jsonb;
begin
  if jsonb_typeof(p_steps) <> 'object' or not (p_steps ? p_entry) then raise exception 'a component needs steps and an entry step' using errcode = '22023'; end if;
  probe := jsonb_build_object('trigger', jsonb_build_object('type', 'manual'), 'start', p_entry, 'steps', p_steps);
  perform private.wf_spec_check(probe);
  if exists (select 1 from jsonb_each(p_steps) e where e.value->>'type' = 'use') then raise exception 'a component cannot contain another component' using errcode = '22023'; end if;
  insert into public.wf_components (tenant_id, key, name, steps, entry, updated_by) values (p_tenant_id, p_key, btrim(p_name), p_steps, p_entry, p_actor_id)
  on conflict (tenant_id, key) do update set name = excluded.name, steps = excluded.steps, entry = excluded.entry, updated_by = p_actor_id, updated_at = now();
  perform private.wf_event(p_tenant_id, p_actor_id, 'definition', 'component.saved', null, null, null, null, null, jsonb_build_object('key', p_key), '{}'::jsonb);
  return (select to_jsonb(c) - 'tenant_id' from public.wf_components c where c.tenant_id = p_tenant_id and c.key = p_key);
end $$;

create function public.wf_component_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' order by c.key) from public.wf_components c where c.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;

create function public.wf_component_delete_v1(p_tenant_id uuid, p_actor_id uuid, p_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); n integer;
begin
  delete from public.wf_components where tenant_id = p_tenant_id and key = p_key;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'component not found' using errcode = 'P0404'; end if;
  perform private.wf_event(p_tenant_id, p_actor_id, 'definition', 'component.deleted', null, null, null, null, jsonb_build_object('key', p_key), null, '{}'::jsonb);
  return jsonb_build_object('deleted', p_key);
end $$;

-- ===========================================================================
-- 14. Runs: start, ingest events, work, tick
-- ===========================================================================
create function public.wf_run_start_v1(p_tenant_id uuid, p_actor_id uuid, p_def_id uuid, p_payload jsonb, p_campus_id uuid default null, p_idempotency_key text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.wf_definitions; v public.wf_versions; m public.tenant_memberships; roles jsonb; rid uuid; key text := coalesce(p_idempotency_key, 'manual:' || gen_random_uuid()::text);
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into d from public.wf_definitions x where x.tenant_id = p_tenant_id and x.id = p_def_id;
  if not found or d.status <> 'active' then raise exception 'workflow not found' using errcode = 'P0404'; end if;
  select * into v from public.wf_versions where id = d.current_version_id;
  if v.spec->'trigger'->>'type' <> 'manual' then raise exception 'this workflow starts by itself' using errcode = 'P0409'; end if;
  roles := coalesce(v.spec->'trigger'->'roles', '["super_admin","principal","admin_staff"]'::jsonb);
  if not (m.role::text in (select jsonb_array_elements_text(roles))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_campus_id is not null and (not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = p_campus_id) or not private.campus_allows_user(p_tenant_id, p_actor_id, p_campus_id)) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if p_campus_id is null and private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'scoped' then raise exception 'a campus-scoped person must name a campus' using errcode = '22023'; end if;
  rid := private.wf_start_run(p_tenant_id, d.id, v.id, 'manual', p_actor_id::text, left(key, 300), coalesce(p_payload, '{}'::jsonb), p_campus_id, p_actor_id, p_actor_id, null);
  if rid is null then
    select r.id into rid from public.wf_runs r where r.tenant_id = p_tenant_id and r.idempotency_key = left(key, 300);
    if rid is null then raise exception 'this workflow does not run for that campus' using errcode = 'P0404'; end if;
    return public.wf_run_get_v1(p_tenant_id, p_actor_id, rid) || jsonb_build_object('replayed', true);
  end if;
  perform private.wf_advance(rid);
  return public.wf_run_get_v1(p_tenant_id, p_actor_id, rid);
end $$;

-- Reads the existing domain-event outbox (it never consumes or changes an event) and starts a run for each matching active workflow. Safe to repeat.
create function public.wf_ingest_v1(p_limit integer default 500) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; c public.wf_event_cursor; ev record; d record; tr jsonb; ok boolean; camp uuid; maker uuid; cand text; n_ev integer := 0; n_run integer := 0; rid uuid; ctx jsonb; last_t timestamptz; last_i uuid; et text; pref text;
begin
  for t in select distinct d2.tenant_id from public.wf_definitions d2 join public.wf_versions v on v.id = d2.current_version_id
            where d2.status = 'active' and v.spec->'trigger'->>'type' in ('event', 'record_status') loop
    insert into public.wf_event_cursor (tenant_id) values (t.tenant_id) on conflict do nothing;
    select * into c from public.wf_event_cursor where tenant_id = t.tenant_id for update skip locked;
    if not found then continue; end if;
    last_t := c.last_created_at; last_i := c.last_id;
    for ev in select e.* from public.domain_events e where e.tenant_id = t.tenant_id
                and ((e.created_at, e.id) > (c.last_created_at, coalesce(c.last_id, '00000000-0000-0000-0000-000000000000'::uuid)) or (e.created_at > now() - interval '2 minutes' and e.created_at <= c.last_created_at))
              order by e.created_at, e.id limit greatest(least(p_limit, 2000), 1) loop
      n_ev := n_ev + 1;
      if (ev.created_at, ev.id) > (last_t, coalesce(last_i, '00000000-0000-0000-0000-000000000000'::uuid)) then last_t := ev.created_at; last_i := ev.id; end if;
      if coalesce((ev.payload->>'_wf_depth')::int, 0) >= 3 then continue; end if;
      for d in select df.id as def_id, df.campus_ids, v.id as version_id, v.published_at, v.spec->'trigger' as tr from public.wf_definitions df join public.wf_versions v on v.id = df.current_version_id
                where df.tenant_id = t.tenant_id and df.status = 'active' and v.spec->'trigger'->>'type' in ('event', 'record_status') loop
        -- a workflow only reacts to events raised after its version went live
        if d.published_at is not null and ev.created_at < d.published_at then continue; end if;
        tr := d.tr; et := tr->>'event_type';
        if et like '%.*' then pref := left(et, length(et) - 1); if not starts_with(ev.event_type, pref) then continue; end if;
        elsif et <> ev.event_type then continue; end if;
        if tr->>'type' = 'record_status' and (ev.payload->>(tr->>'status_field')) is distinct from (tr->>'to') then continue; end if;
        ctx := jsonb_build_object('trigger', jsonb_build_object('type', tr->>'type', 'event_type', ev.event_type, 'payload', ev.payload));
        begin ok := private.wf_eval(tr->'filter', ctx); exception when others then ok := false; end;
        if not ok then continue; end if;
        camp := null;
        if ev.payload->>'campus_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          select c2.id into camp from public.campuses c2 where c2.tenant_id = t.tenant_id and c2.id = (ev.payload->>'campus_id')::uuid;
        end if;
        maker := null;
        foreach cand in array array['actor_user_id', 'requested_by', 'created_by', 'maker_user_id'] loop
          if maker is null and ev.payload->>cand ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then maker := (ev.payload->>cand)::uuid; end if;
        end loop;
        rid := private.wf_start_run(t.tenant_id, d.def_id, d.version_id, tr->>'type', ev.id::text, 'ev:' || ev.id::text || ':' || d.def_id::text, ev.payload, camp, maker, null, ev.event_type);
        if rid is not null then n_run := n_run + 1; end if;
      end loop;
    end loop;
    update public.wf_event_cursor set last_created_at = last_t, last_id = last_i, updated_at = now() where tenant_id = t.tenant_id;
  end loop;
  return jsonb_build_object('events_seen', n_ev, 'runs_started', n_run);
end $$;

create function public.wf_work_v1(p_worker text, p_limit integer default 20) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; n integer := 0; bad integer := 0;
begin
  for r in select x.id from public.wf_runs x where x.status in ('pending', 'waiting') and x.next_run_at <= now() order by x.next_run_at limit greatest(least(p_limit, 100), 1) for update skip locked loop
    begin
      update public.wf_runs set locked_by = left(p_worker, 60), locked_at = now() where id = r.id;
      perform private.wf_advance(r.id); n := n + 1;
    exception when others then
      bad := bad + 1;
      update public.wf_runs set error = left(sqlerrm, 300), next_run_at = now() + interval '5 minutes', locked_by = null where id = r.id;
    end;
  end loop;
  return jsonb_build_object('advanced', n, 'errors', bad);
end $$;

create function private.wf_notify_roles(p_tenant uuid, p_roles text[], p_campus uuid, p_title text, p_body text) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare u uuid; n integer := 0;
begin
  for u in select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text = any (p_roles) and m.role::text not in ('parent', 'student')
              and (p_campus is null or private.campus_allows_user(p_tenant, m.user_id, p_campus)) loop
    perform private.notify(p_tenant, u, 'system', p_title, p_body, '/workflows'); n := n + 1;
  end loop;
  return n;
end $$;

create function public.wf_tick_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s record; a record; ap public.wf_approvals; t record; st jsonb; n_sch integer := 0; n_rem integer := 0; n_esc integer := 0; n_exp integer := 0; n_task integer := 0; n_ret integer := 0; u record; lvl integer; v_over integer; step_row public.wf_run_steps; k integer;
begin
  -- scheduled workflows: one run per fire time, however many workers tick
  for s in select x.* from public.wf_schedules x where x.active and x.next_fire_at <= now() order by x.next_fire_at limit 200 for update skip locked loop
    if exists (select 1 from public.wf_definitions d where d.id = s.definition_id and d.status = 'active') then
      perform private.wf_start_run(s.tenant_id, s.definition_id, s.version_id, 'schedule', s.next_fire_at::text, 'sch:' || s.id::text || ':' || extract(epoch from s.next_fire_at)::bigint::text,
        jsonb_build_object('scheduled_for', s.next_fire_at), null, null, null, null);
      n_sch := n_sch + 1;
    end if;
    update public.wf_schedules set last_fired_at = s.next_fire_at, next_fire_at = case when s.kind = 'interval'
        then s.next_fire_at + make_interval(mins => s.every_minutes * (floor(greatest(extract(epoch from (now() - s.next_fire_at)), 0) / (s.every_minutes * 60))::int + 1))
        else private.wf_next_fire(s.kind, s.every_minutes, s.at_time, s.weekday, now()) end where id = s.id;
  end loop;
  -- approvals: reminders, escalation, then expiry (which is a rejection, never an approval)
  for a in select x.id, x.run_id from public.wf_approvals x where x.status = 'pending' and (x.due_at <= now() or (x.reminded_at is null and now() >= x.due_at - make_interval(mins => greatest(x.window_minutes / 4, 1)))) order by x.due_at limit 200 loop
    perform 1 from public.wf_runs where id = a.run_id for update skip locked;
    if not found then continue; end if;
    select * into ap from public.wf_approvals where id = a.id and status = 'pending' for update;
    if not found then continue; end if;
    if ap.due_at > now() then
      if ap.reminded_at is null then
        for u in select user_id from public.wf_approval_assignees where approval_id = ap.id and status = 'pending' loop perform private.notify(ap.tenant_id, u.user_id, 'system', 'Approval due soon: ' || left(ap.title, 140), 'Please decide before the deadline.', '/approvals'); end loop;
        update public.wf_approvals set reminded_at = now() where id = ap.id; n_rem := n_rem + 1;
      end if;
    elsif ap.escalation_level >= 2 then
      update public.wf_approvals set status = 'expired', decided_at = now(), decision_reason = 'no decision before the final deadline' where id = ap.id;
      update public.wf_approval_assignees set status = 'void' where approval_id = ap.id and status = 'pending';
      perform private.wf_event(ap.tenant_id, null, 'approval', 'approval.expired', null, null, ap.run_id, ap.id, null, jsonb_build_object('level', ap.level), '{}'::jsonb);
      st := private.wf_step_spec(ap.run_id, ap.step_key);
      perform private.wf_resume(ap.step_row_id, jsonb_build_object('outcome', 'rejected', 'expired', true, 'reason', 'no decision before the final deadline', 'level', ap.level), st->>'on_rejected');
      n_exp := n_exp + 1;
    else
      update public.wf_approvals set escalation_level = escalation_level + 1, due_at = now() + make_interval(mins => window_minutes), reminded_at = null where id = ap.id;
      for u in select * from private.wf_approvers(ap.tenant_id, jsonb_build_object('roles', to_jsonb(ap.escalate_to_roles)), ap.campus_id, ap.maker_user_id, ap.exclude_users) loop
        insert into public.wf_approval_assignees (tenant_id, approval_id, user_id, source) values (ap.tenant_id, ap.id, u.user_id, 'escalation') on conflict do nothing;
        perform private.notify(ap.tenant_id, u.user_id, 'system', 'Escalated approval: ' || left(ap.title, 130), 'This approval passed its deadline and now needs you.', '/approvals');
      end loop;
      perform private.wf_event(ap.tenant_id, null, 'sla', 'approval.escalated', null, null, ap.run_id, ap.id, null, jsonb_build_object('level', ap.escalation_level + 1), '{}'::jsonb);
      n_esc := n_esc + 1;
    end if;
  end loop;
  -- tasks: at risk, breached, escalated
  for t in select x.* from public.wf_tasks x where x.status in ('open', 'in_progress') and x.due_at is not null and now() >= x.due_at - make_interval(mins => x.remind_before_minutes) order by x.due_at limit 500 for update skip locked loop
    if now() < t.due_at then
      if t.reminded_at is null then
        update public.wf_tasks set reminded_at = now(), sla_state = 'at_risk' where id = t.id;
        if t.assignee_user_id is not null then perform private.notify(t.tenant_id, t.assignee_user_id, 'system', 'Task due soon: ' || left(t.title, 150), null, '/tasks'); end if;
        perform private.wf_event(t.tenant_id, null, 'sla', 'task.at_risk', null, null, t.run_id, t.id, null, null, '{}'::jsonb); n_task := n_task + 1;
      end if;
    else
      v_over := floor(extract(epoch from (now() - t.due_at)) / 60)::int;
      select count(*)::int into lvl from unnest(t.escalate_after_minutes) x where x <= v_over;
      if lvl > t.escalation_level then
        update public.wf_tasks set escalation_level = lvl, sla_state = 'breached' where id = t.id;
        if t.assignee_user_id is not null then perform private.notify(t.tenant_id, t.assignee_user_id, 'system', 'Task overdue: ' || left(t.title, 150), null, '/tasks'); end if;
        perform private.wf_notify_roles(t.tenant_id, array[t.escalate_to_roles[least(lvl, cardinality(t.escalate_to_roles))]], t.campus_id, 'Overdue task escalated: ' || left(t.title, 130), 'A task passed its deadline.');
        perform private.wf_event(t.tenant_id, null, 'sla', case when lvl = 1 then 'task.breached' else 'task.escalated' end, null, null, t.run_id, t.id, null, jsonb_build_object('level', lvl, 'minutes_over', v_over), '{}'::jsonb);
        n_task := n_task + 1;
      end if;
    end if;
  end loop;
  -- retention: finished runs and their steps and approvals go after the school's retention period; the event log is never purged
  with old as (select r.id from public.wf_runs r where r.status in ('completed', 'failed', 'cancelled', 'dead') and r.finished_at < now() - make_interval(days => (private.wf_policy_row(r.tenant_id)).retention_days) limit 500)
  delete from public.wf_runs where id in (select id from old);
  get diagnostics n_ret = row_count;
  return jsonb_build_object('schedules_fired', n_sch, 'approval_reminders', n_rem, 'approvals_escalated', n_esc, 'approvals_expired', n_exp, 'task_sla_changes', n_task, 'runs_purged', n_ret);
end $$;

-- ===========================================================================
-- 15. Monitoring: runs, dead letters
-- ===========================================================================
create function private.wf_run_json(r public.wf_runs) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'definition_id', r.definition_id, 'definition', (select d.key from public.wf_definitions d where d.id = r.definition_id), 'version', (select v.version from public.wf_versions v where v.id = r.version_id),
    'status', r.status, 'trigger_type', r.trigger_type, 'trigger_ref', r.trigger_ref, 'campus_id', r.campus_id, 'maker_user_id', r.maker_user_id, 'started_by', r.started_by, 'run_as_user', r.run_as_user,
    'requeues', r.requeues, 'error', r.error, 'started_at', r.started_at, 'finished_at', r.finished_at, 'outcome', r.context->>'outcome')
$$;

create function public.wf_run_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce((p->>'limit')::int, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0); total bigint; items jsonb;
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  select coalesce(max(f.total), 0), coalesce(jsonb_agg(private.wf_run_json(f.r) order by f.started_at desc, f.id), '[]'::jsonb) into total, items from (
    select r, r.started_at, r.id, count(*) over () as total from public.wf_runs r
     where r.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or r.status = p->>'status') and (nullif(p->>'definition_id', '') is null or r.definition_id = (p->>'definition_id')::uuid)
       and (nullif(p->>'from', '') is null or r.started_at >= (p->>'from')::timestamptz) and (nullif(p->>'to', '') is null or r.started_at < (p->>'to')::timestamptz)
       and (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id))
     order by r.started_at desc, r.id limit v_lim offset v_off) f;
  return jsonb_build_object('total', total, 'items', items);
end $$;

create function public.wf_run_get_v1(p_tenant_id uuid, p_actor_id uuid, p_run_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.wf_runs;
begin
  select * into r from public.wf_runs x where x.tenant_id = p_tenant_id and x.id = p_run_id;
  if not found then raise exception 'run not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null)
     or not (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'run not found' using errcode = 'P0404'; end if;
  return private.wf_run_json(r) || jsonb_build_object('context', r.context - 'run',
    'steps', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'step', s.step_key, 'token', s.token, 'kind', s.kind, 'status', s.status, 'attempt', s.attempt, 'max_attempts', s.max_attempts, 'error', s.error, 'output', s.output,
        'next_attempt_at', s.next_attempt_at, 'created_at', s.created_at, 'finished_at', s.finished_at) order by s.created_at, s.id) from public.wf_run_steps s where s.run_id = r.id), '[]'::jsonb),
    'approvals', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'step', a.step_key, 'level', a.level, 'of', a.levels_total, 'mode', a.mode, 'status', a.status, 'due_at', a.due_at, 'escalation_level', a.escalation_level, 'decision_reason', a.decision_reason,
        'assignees', (select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'status', x.status, 'decided_by', x.decided_by, 'on_behalf_of', x.on_behalf_of, 'reason', x.reason, 'decided_at', x.decided_at)) from public.wf_approval_assignees x where x.approval_id = a.id)) order by a.created_at) from public.wf_approvals a where a.run_id = r.id), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) - 'tenant_id' order by t.created_at) from public.wf_tasks t where t.run_id = r.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.occurred_at, 'category', e.category, 'action', e.action, 'actor_user_id', e.actor_user_id, 'meta', e.meta, 'after', e.after) order by e.occurred_at) from public.wf_events e where e.tenant_id = p_tenant_id and e.run_id = r.id), '[]'::jsonb));
end $$;

create function public.wf_run_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_run_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); r public.wf_runs;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.wf_runs x where x.tenant_id = p_tenant_id and x.id = p_run_id for update;
  if not found or not (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.status in ('completed', 'failed', 'cancelled') then raise exception 'the run has already finished' using errcode = 'P0409'; end if;
  update public.wf_run_steps set status = 'cancelled', finished_at = now() where run_id = r.id and status in ('pending', 'waiting', 'running');
  update public.wf_approval_assignees set status = 'void' where approval_id in (select id from public.wf_approvals where run_id = r.id and status = 'pending') and status = 'pending';
  update public.wf_approvals set status = 'cancelled', decided_at = now(), decision_reason = 'run cancelled' where run_id = r.id and status = 'pending';
  update public.wf_tasks set status = 'cancelled' where run_id = r.id and status in ('open', 'in_progress');
  perform private.wf_finish(r.id, 'cancelled', left(btrim(p_reason), 300));
  perform private.wf_event(p_tenant_id, p_actor_id, 'run', 'run.cancelled_by_admin', r.definition_id, r.version_id, r.id, null, jsonb_build_object('status', r.status), null, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return private.wf_run_json((select x from public.wf_runs x where x.id = r.id));
end $$;

-- Retry: finished steps are never repeated; only the failed or waiting-to-retry ones run again.
create function public.wf_run_retry_v1(p_tenant_id uuid, p_actor_id uuid, p_run_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); r public.wf_runs;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.wf_runs x where x.tenant_id = p_tenant_id and x.id = p_run_id for update;
  if not found or not (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.status not in ('dead', 'failed') then raise exception 'only a failed or dead-lettered run can be retried' using errcode = 'P0409'; end if;
  if r.requeues >= 5 then raise exception 'this run has been retried five times; discard it or start a new one' using errcode = 'P0409'; end if;
  update public.wf_run_steps set status = 'pending', attempt = 0, error = null, next_attempt_at = now(), finished_at = null where run_id = r.id and status = 'failed';
  update public.wf_runs set status = 'pending', error = null, finished_at = null, requeues = requeues + 1, next_run_at = now() where id = r.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'dead_letter', 'run.requeued', r.definition_id, r.version_id, r.id, null, jsonb_build_object('status', r.status), null, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  perform private.wf_advance(r.id);
  return private.wf_run_json((select x from public.wf_runs x where x.id = r.id));
end $$;

create function public.wf_dead_discard_v1(p_tenant_id uuid, p_actor_id uuid, p_run_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); r public.wf_runs;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.wf_runs x where x.tenant_id = p_tenant_id and x.id = p_run_id for update;
  if not found or not (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.status <> 'dead' then raise exception 'only a dead-lettered run can be discarded' using errcode = 'P0409'; end if;
  update public.wf_run_steps set status = 'cancelled', finished_at = now() where run_id = r.id and status in ('pending', 'waiting');
  update public.wf_runs set status = 'cancelled', finished_at = now(), error = left(btrim(p_reason), 300) where id = r.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'dead_letter', 'run.discarded', r.definition_id, r.version_id, r.id, null, null, null, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return private.wf_run_json((select x from public.wf_runs x where x.id = r.id));
end $$;

-- ===========================================================================
-- 16. Approvals: queue, decisions, delegation
-- ===========================================================================
create function private.wf_delegated_from(p_tenant uuid, p_approval public.wf_approvals, p_actor uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select dl.delegator_user_id from public.wf_delegations dl
    join public.wf_approval_assignees s on s.approval_id = p_approval.id and s.user_id = dl.delegator_user_id and s.status = 'pending'
   where dl.tenant_id = p_tenant and dl.delegate_user_id = p_actor and dl.revoked_at is null and now() between dl.starts_at and dl.ends_at
     and (dl.campus_id is null or dl.campus_id = p_approval.campus_id)
     and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = dl.delegator_user_id and m.status = 'active')
   order by dl.created_at limit 1
$$;

create function private.wf_approval_json(a public.wf_approvals, p_actor uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'run_id', a.run_id, 'title', a.title, 'subject', a.subject, 'step', a.step_key, 'level', a.level, 'of', a.levels_total, 'mode', a.mode, 'status', a.status, 'campus_id', a.campus_id,
    'maker_user_id', a.maker_user_id, 'due_at', a.due_at, 'overdue', a.status = 'pending' and a.due_at < now(), 'escalation_level', a.escalation_level, 'decided_at', a.decided_at, 'decision_reason', a.decision_reason, 'created_at', a.created_at,
    'assignees', (select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'source', x.source, 'status', x.status, 'decided_by', x.decided_by, 'on_behalf_of', x.on_behalf_of, 'reason', x.reason, 'decided_at', x.decided_at)) from public.wf_approval_assignees x where x.approval_id = a.id),
    'can_decide', a.status = 'pending' and a.maker_user_id is distinct from p_actor and (exists (select 1 from public.wf_approval_assignees x where x.approval_id = a.id and x.user_id = p_actor and x.status = 'pending') or private.wf_delegated_from(a.tenant_id, a, p_actor) is not null))
$$;

create function public.wf_approval_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships; all_ boolean := coalesce(p->>'scope', 'mine') = 'all';
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher');
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if all_ and not (m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.wf_approval_json(x, p_actor_id) order by x.due_at) from (
      select a.* from public.wf_approvals a where a.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or a.status = p->>'status') and (nullif(p->>'run_id', '') is null or a.run_id = (p->>'run_id')::uuid)
        and ((all_ and (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide' or private.wf_covers(p_tenant_id, p_actor_id, a.campus_id)))
             or (not all_ and (exists (select 1 from public.wf_approval_assignees s where s.approval_id = a.id and s.user_id = p_actor_id and s.status = 'pending') or (a.status = 'pending' and private.wf_delegated_from(p_tenant_id, a, p_actor_id) is not null)
                 or exists (select 1 from public.wf_approval_assignees s where s.approval_id = a.id and (s.user_id = p_actor_id or s.decided_by = p_actor_id) and nullif(p->>'status', '') is not null))))
      order by a.due_at limit 200) x), '[]'::jsonb);
end $$;

create function public.wf_approval_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_approval_id uuid, p_approve boolean, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.wf_approvals; r public.wf_runs; me public.tenant_memberships; asg public.wf_approval_assignees; behalf uuid; st jsonb; remaining integer; done_ boolean; prior uuid[]; nxt_row public.wf_run_steps; v_reason text := left(btrim(coalesce(p_reason, '')), 500);
        ok boolean;
begin
  select * into r from public.wf_runs x where x.tenant_id = p_tenant_id and x.id = (select ap.run_id from public.wf_approvals ap where ap.tenant_id = p_tenant_id and ap.id = p_approval_id) for update;
  if not found then raise exception 'approval not found' using errcode = 'P0404'; end if;
  select * into a from public.wf_approvals x where x.id = p_approval_id for update;
  select * into me from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if a.status <> 'pending' then raise exception 'this approval is already closed' using errcode = 'P0409'; end if;
  -- maker-checker: the person who raised it never decides it, whatever role or delegation they hold
  if p_actor_id = a.maker_user_id or p_actor_id = r.maker_user_id or p_actor_id = r.started_by and r.trigger_type = 'manual' then
    perform private.wf_event(p_tenant_id, p_actor_id, 'security', 'approval.denied_self', r.definition_id, r.version_id, r.id, a.id, null, null, '{}'::jsonb);
    return jsonb_build_object('denied', 'self_approval');
  end if;
  select * into asg from public.wf_approval_assignees s where s.approval_id = a.id and s.user_id = p_actor_id and s.status = 'pending';
  if not found then
    behalf := private.wf_delegated_from(p_tenant_id, a, p_actor_id);
    if behalf is null then
      perform private.wf_event(p_tenant_id, p_actor_id, 'security', 'approval.denied_not_assignee', r.definition_id, r.version_id, r.id, a.id, null, null, '{}'::jsonb);
      return jsonb_build_object('denied', 'not_an_approver');
    end if;
    select * into asg from public.wf_approval_assignees s where s.approval_id = a.id and s.user_id = behalf and s.status = 'pending';
  end if;
  -- the person must still qualify now (role, campus, active), not only when the approval was opened
  if asg.source = 'escalation' then
    ok := exists (select 1 from private.wf_approvers(p_tenant_id, jsonb_build_object('roles', to_jsonb(a.escalate_to_roles)), a.campus_id, a.maker_user_id, a.exclude_users) q where q.user_id = asg.user_id);
  else
    ok := exists (select 1 from private.wf_approvers(p_tenant_id, a.approver_spec, a.campus_id, a.maker_user_id, a.exclude_users) q where q.user_id = asg.user_id);
  end if;
  if not ok or (behalf is not null and (p_actor_id = any (a.exclude_users) or me.role::text in ('parent', 'student'))) then
    perform private.wf_event(p_tenant_id, p_actor_id, 'security', 'approval.denied_not_eligible', r.definition_id, r.version_id, r.id, a.id, null, null, '{}'::jsonb);
    return jsonb_build_object('denied', 'not_eligible');
  end if;
  if not p_approve and char_length(v_reason) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.wf_approval_assignees set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = p_actor_id, on_behalf_of = behalf, reason = nullif(v_reason, '') where id = asg.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'approval', case when p_approve then 'approval.approved' else 'approval.rejected' end, r.definition_id, r.version_id, r.id, a.id, null,
    jsonb_build_object('level', a.level, 'on_behalf_of', behalf), jsonb_build_object('reason', v_reason));
  st := private.wf_step_spec(r.id, a.step_key);
  if not p_approve then
    update public.wf_approvals set status = 'rejected', decided_at = now(), decision_reason = v_reason where id = a.id;
    update public.wf_approval_assignees set status = 'void' where approval_id = a.id and status = 'pending';
    update public.wf_runs set context = jsonb_set(context, '{approval}', jsonb_build_object('outcome', 'rejected', 'decided_by', p_actor_id, 'reason', v_reason)) where id = r.id;
    perform private.wf_resume(a.step_row_id, jsonb_build_object('outcome', 'rejected', 'decided_by', p_actor_id, 'reason', v_reason, 'level', a.level), st->>'on_rejected');
    return private.wf_approval_json((select x from public.wf_approvals x where x.id = a.id), p_actor_id);
  end if;
  select count(*) into remaining from public.wf_approval_assignees where approval_id = a.id and status = 'pending';
  done_ := a.mode = 'any' or remaining = 0;
  if not done_ then return private.wf_approval_json((select x from public.wf_approvals x where x.id = a.id), p_actor_id); end if;
  update public.wf_approvals set status = 'approved', decided_at = now(), decision_reason = nullif(v_reason, '') where id = a.id;
  update public.wf_approval_assignees set status = 'void' where approval_id = a.id and status = 'pending';
  update public.wf_runs set context = jsonb_set(context, '{approval}', jsonb_build_object('outcome', 'approved', 'decided_by', p_actor_id, 'level', a.level)) where id = r.id;
  if a.level < a.levels_total then
    -- the next level is for different people: nobody who approved an earlier level of this step, and never the maker
    select coalesce(array_agg(distinct s.decided_by), '{}') into prior from public.wf_approval_assignees s join public.wf_approvals x on x.id = s.approval_id where x.step_row_id = a.step_row_id and s.status = 'approved';
    select * into nxt_row from public.wf_run_steps where id = a.step_row_id;
    select * into r from public.wf_runs where id = r.id;
    perform private.wf_open_approval(r, nxt_row, st, a.level + 1, prior);
  else
    perform private.wf_resume(a.step_row_id, jsonb_build_object('outcome', 'approved', 'decided_by', p_actor_id, 'level', a.level), st->>'on_approved');
  end if;
  return private.wf_approval_json((select x from public.wf_approvals x where x.id = a.id), p_actor_id);
end $$;

create function public.wf_delegation_create_v1(p_tenant_id uuid, p_actor_id uuid, p_delegate_id uuid, p_ends_at timestamptz, p_campus_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher')) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_delegate_id = p_actor_id then raise exception 'you cannot delegate to yourself' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_delegate_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher')) then raise exception 'delegate must be an active staff member' using errcode = 'P0404'; end if;
  if p_campus_id is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = p_campus_id) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if p_ends_at is null or p_ends_at <= now() or p_ends_at > now() + interval '90 days' then raise exception 'a delegation lasts up to 90 days' using errcode = '22023'; end if;
  begin
    insert into public.wf_delegations (tenant_id, delegator_user_id, delegate_user_id, ends_at, campus_id, reason, created_by) values (p_tenant_id, p_actor_id, p_delegate_id, p_ends_at, p_campus_id, btrim(coalesce(p_reason, '')), p_actor_id) returning wf_delegations.id into v_id;
  exception when check_violation then raise exception 'a reason of at least 3 characters is required' using errcode = '22023'; end;
  perform private.wf_event(p_tenant_id, p_actor_id, 'delegation', 'delegation.created', null, null, null, v_id, null, jsonb_build_object('delegate', p_delegate_id, 'ends_at', p_ends_at, 'campus_id', p_campus_id), '{}'::jsonb);
  perform private.notify(p_tenant_id, p_delegate_id, 'system', 'You can approve on someone else''s behalf', 'Until ' || to_char(p_ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY'), '/approvals');
  return (select to_jsonb(d) - 'tenant_id' from public.wf_delegations d where d.id = v_id);
end $$;

create function public.wf_delegation_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships; all_ boolean := coalesce(p->>'scope', 'mine') = 'all';
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if all_ and not (m.role::text in ('super_admin', 'principal') and m.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) - 'tenant_id' || jsonb_build_object('active', d.revoked_at is null and now() between d.starts_at and d.ends_at) order by d.created_at desc)
    from public.wf_delegations d where d.tenant_id = p_tenant_id and (all_ or d.delegator_user_id = p_actor_id or d.delegate_user_id = p_actor_id)), '[]'::jsonb);
end $$;

create function public.wf_delegation_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_delegation_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.wf_delegations; m public.tenant_memberships;
begin
  select * into d from public.wf_delegations x where x.tenant_id = p_tenant_id and x.id = p_delegation_id for update;
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if d.id is null or m.id is null or not (d.delegator_user_id = p_actor_id or (m.role::text in ('super_admin', 'principal') and m.designation is null)) then raise exception 'delegation not found' using errcode = 'P0404'; end if;
  if d.revoked_at is not null then raise exception 'already revoked' using errcode = 'P0409'; end if;
  update public.wf_delegations set revoked_at = now() where id = d.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'delegation', 'delegation.revoked', null, null, null, d.id, null, null, '{}'::jsonb);
  return (select to_jsonb(x) - 'tenant_id' from public.wf_delegations x where x.id = d.id);
end $$;

-- ===========================================================================
-- 17. Tasks and SLA policies
-- ===========================================================================
create function private.wf_task_can(p_task public.wf_tasks, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_task.tenant_id and m.user_id = p_actor and m.status = 'active'
    and (p_task.assignee_user_id = p_actor
         or (p_task.assignee_user_id is null and m.role::text = p_task.assignee_role and (p_task.campus_id is null or private.campus_allows_user(p_task.tenant_id, p_actor, p_task.campus_id)))
         or (m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null and private.wf_covers(p_task.tenant_id, p_actor, p_task.campus_id))))
$$;

create function public.wf_task_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare m public.tenant_memberships; v_id uuid;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff') and x.designation is null;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if nullif(p->>'campus_id', '') is not null and (not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = (p->>'campus_id')::uuid) or not private.wf_covers(p_tenant_id, p_actor_id, (p->>'campus_id')::uuid)) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if nullif(p->>'campus_id', '') is null and private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'scoped' then raise exception 'a campus-scoped person must name a campus' using errcode = '22023'; end if;
  v_id := private.wf_task_make(p_tenant_id, null, null, p->>'title', p->>'description', nullif(p->>'assignee_user_id', '')::uuid, nullif(p->>'assignee_role', ''), nullif(p->>'campus_id', '')::uuid, coalesce(p->>'priority', 'normal'), nullif(p->>'due_minutes', '')::int, nullif(p->>'sla', ''), p_actor_id);
  return (select to_jsonb(t) - 'tenant_id' from public.wf_tasks t where t.id = v_id);
end $$;

create function public.wf_task_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships; mine boolean := coalesce(p->>'scope', 'mine') = 'mine'; admin boolean;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  admin := m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null;
  if not mine and not admin then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) - 'tenant_id' || jsonb_build_object('overdue', t.due_at is not null and t.due_at < now() and t.status in ('open', 'in_progress')) order by t.due_at nulls last, t.created_at desc) from (
      select x.* from public.wf_tasks x where x.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or x.status = p->>'status') and (nullif(p->>'run_id', '') is null or x.run_id = (p->>'run_id')::uuid)
        and (not coalesce((p->>'overdue')::boolean, false) or (x.due_at < now() and x.status in ('open', 'in_progress')))
        and (case when mine then (x.assignee_user_id = p_actor_id or (x.assignee_user_id is null and x.assignee_role = m.role::text and (x.campus_id is null or private.campus_allows_user(p_tenant_id, p_actor_id, x.campus_id))))
                  else private.wf_covers(p_tenant_id, p_actor_id, x.campus_id) end)
      order by x.due_at nulls last limit 300) t), '[]'::jsonb);
end $$;

create function public.wf_task_update_v1(p_tenant_id uuid, p_actor_id uuid, p_task_id uuid, p_action text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.wf_tasks; st jsonb; r public.wf_runs;
begin
  if p_action not in ('start', 'complete', 'cancel') then raise exception 'action is start, complete or cancel' using errcode = '22023'; end if;
  select * into t from public.wf_tasks x where x.tenant_id = p_tenant_id and x.id = p_task_id;
  if not found or not private.wf_task_can(t, p_actor_id) then raise exception 'task not found' using errcode = 'P0404'; end if;
  if t.run_id is not null then select * into r from public.wf_runs where id = t.run_id for update; end if;
  select * into t from public.wf_tasks where id = p_task_id for update;
  if t.status in ('done', 'cancelled') then raise exception 'the task is already closed' using errcode = 'P0409'; end if;
  if p_action = 'cancel' and not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null) then raise exception 'only an administrator cancels a task' using errcode = '42501'; end if;
  if p_action = 'start' then update public.wf_tasks set status = 'in_progress', assignee_user_id = coalesce(assignee_user_id, p_actor_id) where id = t.id;
  elsif p_action = 'cancel' then update public.wf_tasks set status = 'cancelled', completion_note = left(btrim(coalesce(p_note, '')), 500) where id = t.id;
  else update public.wf_tasks set status = 'done', completed_by = p_actor_id, completed_at = now(), completion_note = left(btrim(coalesce(p_note, '')), 500), assignee_user_id = coalesce(assignee_user_id, p_actor_id) where id = t.id; end if;
  perform private.wf_event(p_tenant_id, p_actor_id, 'task', 'task.' || p_action, r.definition_id, r.version_id, t.run_id, t.id, jsonb_build_object('status', t.status), null, '{}'::jsonb);
  if p_action <> 'start' and t.step_row_id is not null then
    st := private.wf_step_spec(t.run_id, (select step_key from public.wf_run_steps where id = t.step_row_id));
    perform private.wf_resume(t.step_row_id, jsonb_build_object('outcome', case when p_action = 'complete' then 'completed' else 'cancelled' end, 'completed_by', p_actor_id, 'note', left(btrim(coalesce(p_note, '')), 500)), st->>'next');
  end if;
  return (select to_jsonb(x) - 'tenant_id' from public.wf_tasks x where x.id = t.id);
end $$;

create function public.wf_task_reassign_v1(p_tenant_id uuid, p_actor_id uuid, p_task_id uuid, p_user_id uuid, p_role text, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.wf_tasks;
begin
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff') and m.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_user_id is null and p_role is null then raise exception 'name a person or a role' using errcode = '22023'; end if;
  select * into t from public.wf_tasks x where x.tenant_id = p_tenant_id and x.id = p_task_id for update;
  if not found or not private.wf_covers(p_tenant_id, p_actor_id, t.campus_id) then raise exception 'task not found' using errcode = 'P0404'; end if;
  if t.status in ('done', 'cancelled') then raise exception 'the task is already closed' using errcode = 'P0409'; end if;
  if p_user_id is not null and not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' and m.role::text not in ('parent', 'student')
        and (t.campus_id is null or private.campus_allows_user(p_tenant_id, p_user_id, t.campus_id))) then raise exception 'assignee is not an active staff member for this campus' using errcode = 'P0404'; end if;
  if p_role is not null and p_role not in ('principal', 'admin_staff', 'accountant', 'teacher', 'trustee') then raise exception 'role cannot be assigned tasks' using errcode = '22023'; end if;
  update public.wf_tasks set assignee_user_id = p_user_id, assignee_role = case when p_user_id is null then p_role else assignee_role end where id = t.id;
  perform private.wf_event(p_tenant_id, p_actor_id, 'task', 'task.reassigned', null, null, t.run_id, t.id, jsonb_build_object('assignee_user_id', t.assignee_user_id, 'assignee_role', t.assignee_role), jsonb_build_object('assignee_user_id', p_user_id, 'assignee_role', p_role), jsonb_build_object('reason', left(btrim(p_reason), 300)));
  if p_user_id is not null then perform private.notify(p_tenant_id, p_user_id, 'system', 'A task was assigned to you: ' || left(t.title, 140), null, '/tasks'); end if;
  return (select to_jsonb(x) - 'tenant_id' from public.wf_tasks x where x.id = t.id);
end $$;

create function public.wf_sla_set_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_name text, p_applies_to text, p_due_minutes integer, p_remind_before integer, p_escalate_after integer[], p_escalate_to text[], p_active boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); r text;
begin
  if p_escalate_to is null or cardinality(p_escalate_to) not between 1 and 3 or p_escalate_after is null or cardinality(p_escalate_after) not between 1 and 3 then raise exception 'one to three escalation levels are needed' using errcode = '22023'; end if;
  foreach r in array p_escalate_to loop if r not in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher') then raise exception 'unknown escalation role' using errcode = '22023'; end if; end loop;
  if exists (select 1 from unnest(p_escalate_after) x where x < 0 or x > 43200) then raise exception 'escalation times are 0 to 43200 minutes' using errcode = '22023'; end if;
  begin
    insert into public.wf_sla_policies (tenant_id, key, name, applies_to, due_minutes, remind_before_minutes, escalate_after_minutes, escalate_to_roles, active, updated_by)
    values (p_tenant_id, p_key, btrim(p_name), p_applies_to, p_due_minutes, coalesce(p_remind_before, 60), p_escalate_after, p_escalate_to, coalesce(p_active, true), p_actor_id)
    on conflict (tenant_id, key) do update set name = excluded.name, applies_to = excluded.applies_to, due_minutes = excluded.due_minutes, remind_before_minutes = excluded.remind_before_minutes,
      escalate_after_minutes = excluded.escalate_after_minutes, escalate_to_roles = excluded.escalate_to_roles, active = excluded.active, updated_by = p_actor_id, updated_at = now();
  exception when check_violation then raise exception 'an SLA value is out of range' using errcode = '22023'; end;
  perform private.wf_event(p_tenant_id, p_actor_id, 'policy', 'sla.saved', null, null, null, null, null, jsonb_build_object('key', p_key, 'due_minutes', p_due_minutes), '{}'::jsonb);
  return (select to_jsonb(s) - 'tenant_id' from public.wf_sla_policies s where s.tenant_id = p_tenant_id and s.key = p_key);
end $$;

create function public.wf_sla_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.key) from public.wf_sla_policies s where s.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 18. Governance: policy, event log, dashboard, metrics, report
-- ===========================================================================
create function public.wf_policy_get_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  return to_jsonb(private.wf_policy_row(p_tenant_id)) - 'tenant_id';
end $$;

create function public.wf_policy_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.wf_admin(p_tenant_id, p_actor_id); cur public.wf_policy; nw public.wf_policy;
begin
  insert into public.wf_policy (tenant_id) values (p_tenant_id) on conflict do nothing;
  select * into cur from public.wf_policy where tenant_id = p_tenant_id for update;
  if p_expected_version is not null and p_expected_version <> cur.version then raise exception 'the policy changed meanwhile; reload' using errcode = 'P0409'; end if;
  -- turning change approval off is itself a governance change: only a super admin may
  if cur.require_change_approval and p ? 'require_change_approval' and (p->>'require_change_approval')::boolean = false and a.role::text <> 'super_admin' then raise exception 'only a super admin can switch off change approval' using errcode = '42501'; end if;
  begin
    update public.wf_policy set require_change_approval = coalesce((p->>'require_change_approval')::boolean, require_change_approval), retention_days = coalesce((p->>'retention_days')::int, retention_days),
      max_attempts = coalesce((p->>'max_attempts')::int, max_attempts), version = version + 1, updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id returning * into nw;
  exception when check_violation then raise exception 'a policy value is out of range' using errcode = '22023'; end;
  perform private.wf_event(p_tenant_id, p_actor_id, 'policy', 'policy.changed', null, null, null, null, to_jsonb(cur) - 'tenant_id', to_jsonb(nw) - 'tenant_id', '{}'::jsonb);
  return to_jsonb(nw) - 'tenant_id';
end $$;

create function public.wf_events_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce((p->>'limit')::int, 100), 1), 500);
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  if private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' <> 'school_wide' then raise exception 'the full workflow log is for school-wide administrators' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.occurred_at, 'category', e.category, 'action', e.action, 'actor_user_id', e.actor_user_id, 'actor_role', e.actor_role, 'definition_id', e.definition_id,
      'version_id', e.version_id, 'run_id', e.run_id, 'ref_id', e.ref_id, 'before', e.before, 'after', e.after, 'meta', e.meta) order by e.occurred_at desc, e.id)
    from (select * from public.wf_events x where x.tenant_id = p_tenant_id and (nullif(p->>'category', '') is null or x.category = p->>'category') and (nullif(p->>'action', '') is null or x.action = p->>'action')
            and (nullif(p->>'definition_id', '') is null or x.definition_id = (p->>'definition_id')::uuid) and (nullif(p->>'run_id', '') is null or x.run_id = (p->>'run_id')::uuid)
            and (nullif(p->>'actor_user_id', '') is null or x.actor_user_id = (p->>'actor_user_id')::uuid) and (nullif(p->>'from', '') is null or x.occurred_at >= (p->>'from')::timestamptz)
            and (nullif(p->>'to', '') is null or x.occurred_at < (p->>'to')::timestamptz) order by x.occurred_at desc, x.id limit v_lim) e), '[]'::jsonb);
end $$;

create function public.wf_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare sw boolean;
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  sw := private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'school_wide';
  return jsonb_build_object(
    'runs_by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (select r.status, count(*) n from public.wf_runs r where r.tenant_id = p_tenant_id and (sw or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) and r.started_at > now() - interval '30 days' group by r.status) s), '{}'::jsonb),
    'active_workflows', (select count(*) from public.wf_definitions d where d.tenant_id = p_tenant_id and d.status = 'active' and private.wf_covers_def(p_tenant_id, p_actor_id, d.campus_ids)),
    'pending_approvals', (select count(*) from public.wf_approvals a where a.tenant_id = p_tenant_id and a.status = 'pending' and (sw or private.wf_covers(p_tenant_id, p_actor_id, a.campus_id))),
    'overdue_approvals', (select count(*) from public.wf_approvals a where a.tenant_id = p_tenant_id and a.status = 'pending' and a.due_at < now() and (sw or private.wf_covers(p_tenant_id, p_actor_id, a.campus_id))),
    'open_tasks', (select count(*) from public.wf_tasks t where t.tenant_id = p_tenant_id and t.status in ('open', 'in_progress') and (sw or private.wf_covers(p_tenant_id, p_actor_id, t.campus_id))),
    'breached_tasks', (select count(*) from public.wf_tasks t where t.tenant_id = p_tenant_id and t.status in ('open', 'in_progress') and t.sla_state = 'breached' and (sw or private.wf_covers(p_tenant_id, p_actor_id, t.campus_id))),
    'dead_letters', (select count(*) from public.wf_runs r where r.tenant_id = p_tenant_id and r.status = 'dead' and (sw or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id))),
    'recent_failures', coalesce((select jsonb_agg(private.wf_run_json(x) order by x.finished_at desc) from (select r.* from public.wf_runs r where r.tenant_id = p_tenant_id and r.status in ('failed', 'dead') and (sw or private.wf_covers(p_tenant_id, p_actor_id, r.campus_id)) order by r.finished_at desc nulls last limit 5) x), '[]'::jsonb));
end $$;

create function public.wf_metrics_v1(p_tenant_id uuid, p_actor_id uuid, p_days integer default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d integer := least(greatest(coalesce(p_days, 30), 1), 365);
begin
  perform private.wf_viewer(p_tenant_id, p_actor_id);
  if private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' <> 'school_wide' then raise exception 'metrics are for school-wide administrators' using errcode = '42501'; end if;
  return jsonb_build_object('days', d,
    'by_workflow', coalesce((select jsonb_agg(jsonb_build_object('definition_id', x.definition_id, 'key', x.key, 'runs', x.runs, 'completed', x.completed, 'failed', x.failed, 'dead', x.dead, 'avg_seconds', x.avg_s, 'success_rate', case when x.runs > 0 then round(100.0 * x.completed / x.runs, 1) end) order by x.runs desc)
       from (select r.definition_id, df.key, count(*) runs, count(*) filter (where r.status = 'completed') completed, count(*) filter (where r.status = 'failed') failed, count(*) filter (where r.status = 'dead') dead,
                    round(avg(extract(epoch from (r.finished_at - r.started_at))) filter (where r.status = 'completed'))::int avg_s
               from public.wf_runs r join public.wf_definitions df on df.id = r.definition_id where r.tenant_id = p_tenant_id and r.started_at > now() - make_interval(days => d) group by r.definition_id, df.key) x), '[]'::jsonb),
    'approvals', (select jsonb_build_object('total', count(*), 'approved', count(*) filter (where a.status = 'approved'), 'rejected', count(*) filter (where a.status = 'rejected'), 'expired', count(*) filter (where a.status = 'expired'), 'pending', count(*) filter (where a.status = 'pending'),
                    'median_decision_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from (a.decided_at - a.created_at)) / 60) filter (where a.status in ('approved', 'rejected')))::numeric, 1), 'escalated', count(*) filter (where a.escalation_level > 0))
                  from public.wf_approvals a where a.tenant_id = p_tenant_id and a.created_at > now() - make_interval(days => d)),
    'tasks', (select jsonb_build_object('created', count(*), 'completed', count(*) filter (where t.status = 'done'), 'breached', count(*) filter (where t.sla_state = 'breached'), 'open', count(*) filter (where t.status in ('open', 'in_progress')),
                    'median_completion_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from (t.completed_at - t.created_at)) / 60) filter (where t.status = 'done'))::numeric, 1))
                  from public.wf_tasks t where t.tenant_id = p_tenant_id and t.created_at > now() - make_interval(days => d)),
    'steps', (select jsonb_build_object('total', count(*), 'failed', count(*) filter (where s.status = 'failed'), 'retried', count(*) filter (where s.attempt > 1)) from public.wf_run_steps s where s.tenant_id = p_tenant_id and s.created_at > now() - make_interval(days => d)));
end $$;

create function public.wf_governance_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f timestamptz := coalesce(nullif(p->>'from', '')::timestamptz, now() - interval '90 days'); t timestamptz := coalesce(nullif(p->>'to', '')::timestamptz, now());
begin
  perform private.wf_admin(p_tenant_id, p_actor_id);
  if private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' <> 'school_wide' then raise exception 'the governance report is for school-wide administrators' using errcode = '42501'; end if;
  return jsonb_build_object('from', f, 'to', t, 'policy', to_jsonb(private.wf_policy_row(p_tenant_id)) - 'tenant_id',
    'definitions', coalesce((select jsonb_object_agg(s.status, s.n) from (select d.status, count(*) n from public.wf_definitions d where d.tenant_id = p_tenant_id group by d.status) s), '{}'::jsonb),
    'changes', (select jsonb_build_object('published', count(*) filter (where e.action = 'version.published'), 'rejected', count(*) filter (where e.action = 'version.rejected'), 'submitted', count(*) filter (where e.action = 'version.submitted'),
                    'self_approval_blocked', (select count(*) from public.wf_events x where x.tenant_id = p_tenant_id and x.action = 'change.denied_self' and x.occurred_at >= f and x.occurred_at < t))
                  from public.wf_events e where e.tenant_id = p_tenant_id and e.category = 'version' and e.occurred_at >= f and e.occurred_at < t),
    'approvals', (select jsonb_build_object('approved', count(*) filter (where e.action = 'approval.approved'), 'rejected', count(*) filter (where e.action = 'approval.rejected'), 'expired', count(*) filter (where e.action = 'approval.expired'),
                    'self_approval_blocked', count(*) filter (where e.action = 'approval.denied_self'), 'not_eligible_blocked', count(*) filter (where e.action in ('approval.denied_not_assignee', 'approval.denied_not_eligible')),
                    'delegated_decisions', (select count(*) from public.wf_approval_assignees s where s.tenant_id = p_tenant_id and s.on_behalf_of is not null and s.decided_at >= f and s.decided_at < t))
                  from public.wf_events e where e.tenant_id = p_tenant_id and e.category in ('approval', 'security') and e.occurred_at >= f and e.occurred_at < t),
    'sla', (select jsonb_build_object('task_breaches', count(*) filter (where e.action = 'task.breached'), 'task_escalations', count(*) filter (where e.action = 'task.escalated'), 'approval_escalations', count(*) filter (where e.action = 'approval.escalated'))
              from public.wf_events e where e.tenant_id = p_tenant_id and e.category = 'sla' and e.occurred_at >= f and e.occurred_at < t),
    'dead_letters', (select jsonb_build_object('entered', count(*) filter (where e.action = 'run.dead'), 'requeued', count(*) filter (where e.action = 'run.requeued'), 'discarded', count(*) filter (where e.action = 'run.discarded'))
                       from public.wf_events e where e.tenant_id = p_tenant_id and e.category = 'dead_letter' and e.occurred_at >= f and e.occurred_at < t),
    'admin_activity', coalesce((select jsonb_agg(jsonb_build_object('actor_user_id', x.actor_user_id, 'role', x.role, 'actions', x.n) order by x.n desc) from (
        select e.actor_user_id, max(e.actor_role) role, count(*) n from public.wf_events e where e.tenant_id = p_tenant_id and e.actor_user_id is not null and e.category in ('definition', 'version', 'policy', 'dead_letter') and e.occurred_at >= f and e.occurred_at < t group by e.actor_user_id limit 50) x), '[]'::jsonb),
    'retention', jsonb_build_object('run_history_days', (private.wf_policy_row(p_tenant_id)).retention_days, 'event_log', 'kept for the life of the school; cannot be edited or deleted'));
end $$;

-- ===========================================================================
-- 19. Grants: the service role only
-- ===========================================================================
revoke all on function private.wf_events_immutable() from public, anon, authenticated;
grant execute on function private.wf_events_immutable() to service_role;
revoke all on function private.wf_events_no_truncate() from public, anon, authenticated;
grant execute on function private.wf_events_no_truncate() to service_role;
revoke all on function private.wf_versions_guard() from public, anon, authenticated;
grant execute on function private.wf_versions_guard() to service_role;
revoke all on function private.wf_assignee_guard() from public, anon, authenticated;
grant execute on function private.wf_assignee_guard() to service_role;
revoke all on function private.wf_approval_guard() from public, anon, authenticated;
grant execute on function private.wf_approval_guard() to service_role;
revoke all on function private.wf_step_guard() from public, anon, authenticated;
grant execute on function private.wf_step_guard() to service_role;
revoke all on function private.wf_event(uuid,uuid,text,text,uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function private.wf_event(uuid,uuid,text,text,uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb) to service_role;
revoke all on function private.wf_policy_row(uuid) from public, anon, authenticated;
grant execute on function private.wf_policy_row(uuid) to service_role;
revoke all on function private.wf_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.wf_admin(uuid,uuid) to service_role;
revoke all on function private.wf_viewer(uuid,uuid) from public, anon, authenticated;
grant execute on function private.wf_viewer(uuid,uuid) to service_role;
revoke all on function private.wf_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.wf_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.wf_covers_def(uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function private.wf_covers_def(uuid,uuid,uuid[]) to service_role;
revoke all on function private.wf_path(jsonb,text) from public, anon, authenticated;
grant execute on function private.wf_path(jsonb,text) to service_role;
revoke all on function private.wf_eval(jsonb,jsonb,integer) from public, anon, authenticated;
grant execute on function private.wf_eval(jsonb,jsonb,integer) to service_role;
revoke all on function private.wf_resolve(jsonb,jsonb,integer) from public, anon, authenticated;
grant execute on function private.wf_resolve(jsonb,jsonb,integer) to service_role;
revoke all on function private.wf_actions() from public, anon, authenticated;
grant execute on function private.wf_actions() to service_role;
revoke all on function private.wf_expand(uuid,jsonb) from public, anon, authenticated;
grant execute on function private.wf_expand(uuid,jsonb) to service_role;
revoke all on function private.wf_spec_check(jsonb) from public, anon, authenticated;
grant execute on function private.wf_spec_check(jsonb) to service_role;
revoke all on function private.wf_approvers(uuid,jsonb,uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function private.wf_approvers(uuid,jsonb,uuid,uuid,uuid[]) to service_role;
revoke all on function private.wf_dispatch(public.wf_runs,text,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function private.wf_dispatch(public.wf_runs,text,text,jsonb,uuid) to service_role;
revoke all on function private.wf_task_make(uuid,uuid,uuid,text,text,uuid,text,uuid,text,integer,text,uuid) from public, anon, authenticated;
grant execute on function private.wf_task_make(uuid,uuid,uuid,text,text,uuid,text,uuid,text,integer,text,uuid) to service_role;
revoke all on function private.wf_max(jsonb,text,integer) from public, anon, authenticated;
grant execute on function private.wf_max(jsonb,text,integer) to service_role;
revoke all on function private.wf_start_run(uuid,uuid,uuid,text,text,text,jsonb,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.wf_start_run(uuid,uuid,uuid,text,text,text,jsonb,uuid,uuid,uuid,text) to service_role;
revoke all on function private.wf_finish(uuid,text,text) from public, anon, authenticated;
grant execute on function private.wf_finish(uuid,text,text) to service_role;
revoke all on function private.wf_branch_done(uuid,uuid) from public, anon, authenticated;
grant execute on function private.wf_branch_done(uuid,uuid) to service_role;
revoke all on function private.wf_next(uuid,public.wf_run_steps,text) from public, anon, authenticated;
grant execute on function private.wf_next(uuid,public.wf_run_steps,text) to service_role;
revoke all on function private.wf_complete(public.wf_run_steps,jsonb,text) from public, anon, authenticated;
grant execute on function private.wf_complete(public.wf_run_steps,jsonb,text) to service_role;
revoke all on function private.wf_open_approval(public.wf_runs,public.wf_run_steps,jsonb,integer,uuid[]) from public, anon, authenticated;
grant execute on function private.wf_open_approval(public.wf_runs,public.wf_run_steps,jsonb,integer,uuid[]) to service_role;
revoke all on function private.wf_exec_step(uuid) from public, anon, authenticated;
grant execute on function private.wf_exec_step(uuid) to service_role;
revoke all on function private.wf_advance(uuid) from public, anon, authenticated;
grant execute on function private.wf_advance(uuid) to service_role;
revoke all on function private.wf_resume(uuid,jsonb,text) from public, anon, authenticated;
grant execute on function private.wf_resume(uuid,jsonb,text) to service_role;
revoke all on function private.wf_step_spec(uuid,text) from public, anon, authenticated;
grant execute on function private.wf_step_spec(uuid,text) to service_role;
revoke all on function private.wf_next_fire(text,integer,text,integer,timestamptz) from public, anon, authenticated;
grant execute on function private.wf_next_fire(text,integer,text,integer,timestamptz) to service_role;
revoke all on function private.wf_publish(uuid,uuid) from public, anon, authenticated;
grant execute on function private.wf_publish(uuid,uuid) to service_role;
revoke all on function private.wf_check_run_as(uuid,public.tenant_memberships,uuid) from public, anon, authenticated;
grant execute on function private.wf_check_run_as(uuid,public.tenant_memberships,uuid) to service_role;
revoke all on function public.wf_catalog_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_catalog_v1(uuid,uuid) to service_role;
revoke all on function private.wf_def_json(public.wf_definitions) from public, anon, authenticated;
grant execute on function private.wf_def_json(public.wf_definitions) to service_role;
revoke all on function public.wf_def_create_v1(uuid,uuid,text,text,text,text,uuid[],jsonb,uuid) from public, anon, authenticated;
grant execute on function public.wf_def_create_v1(uuid,uuid,text,text,text,text,uuid[],jsonb,uuid) to service_role;
revoke all on function public.wf_def_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_def_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_def_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_def_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.wf_version_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_version_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.wf_version_create_v1(uuid,uuid,uuid,jsonb,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_version_create_v1(uuid,uuid,uuid,jsonb,uuid,uuid) to service_role;
revoke all on function public.wf_version_update_v1(uuid,uuid,uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.wf_version_update_v1(uuid,uuid,uuid,jsonb,uuid) to service_role;
revoke all on function public.wf_version_submit_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_version_submit_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.wf_version_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.wf_version_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.wf_def_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.wf_def_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.wf_component_set_v1(uuid,uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.wf_component_set_v1(uuid,uuid,text,text,text,jsonb) to service_role;
revoke all on function public.wf_component_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_component_list_v1(uuid,uuid) to service_role;
revoke all on function public.wf_component_delete_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_component_delete_v1(uuid,uuid,text) to service_role;
revoke all on function public.wf_run_start_v1(uuid,uuid,uuid,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_run_start_v1(uuid,uuid,uuid,jsonb,uuid,text) to service_role;
revoke all on function public.wf_ingest_v1(integer) from public, anon, authenticated;
grant execute on function public.wf_ingest_v1(integer) to service_role;
revoke all on function public.wf_work_v1(text,integer) from public, anon, authenticated;
grant execute on function public.wf_work_v1(text,integer) to service_role;
revoke all on function private.wf_notify_roles(uuid,text[],uuid,text,text) from public, anon, authenticated;
grant execute on function private.wf_notify_roles(uuid,text[],uuid,text,text) to service_role;
revoke all on function public.wf_tick_v1() from public, anon, authenticated;
grant execute on function public.wf_tick_v1() to service_role;
revoke all on function private.wf_run_json(public.wf_runs) from public, anon, authenticated;
grant execute on function private.wf_run_json(public.wf_runs) to service_role;
revoke all on function public.wf_run_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_run_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_run_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_run_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.wf_run_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_run_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.wf_run_retry_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_run_retry_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.wf_dead_discard_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_dead_discard_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function private.wf_delegated_from(uuid,public.wf_approvals,uuid) from public, anon, authenticated;
grant execute on function private.wf_delegated_from(uuid,public.wf_approvals,uuid) to service_role;
revoke all on function private.wf_approval_json(public.wf_approvals,uuid) from public, anon, authenticated;
grant execute on function private.wf_approval_json(public.wf_approvals,uuid) to service_role;
revoke all on function public.wf_approval_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_approval_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_approval_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.wf_approval_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.wf_delegation_create_v1(uuid,uuid,uuid,timestamptz,uuid,text) from public, anon, authenticated;
grant execute on function public.wf_delegation_create_v1(uuid,uuid,uuid,timestamptz,uuid,text) to service_role;
revoke all on function public.wf_delegation_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_delegation_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_delegation_revoke_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_delegation_revoke_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.wf_task_can(public.wf_tasks,uuid) from public, anon, authenticated;
grant execute on function private.wf_task_can(public.wf_tasks,uuid) to service_role;
revoke all on function public.wf_task_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_task_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_task_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_task_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_task_update_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.wf_task_update_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.wf_task_reassign_v1(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.wf_task_reassign_v1(uuid,uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.wf_sla_set_v1(uuid,uuid,text,text,text,integer,integer,integer[],text[],boolean) from public, anon, authenticated;
grant execute on function public.wf_sla_set_v1(uuid,uuid,text,text,text,integer,integer,integer[],text[],boolean) to service_role;
revoke all on function public.wf_sla_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_sla_list_v1(uuid,uuid) to service_role;
revoke all on function public.wf_policy_get_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_policy_get_v1(uuid,uuid) to service_role;
revoke all on function public.wf_policy_set_v1(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.wf_policy_set_v1(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.wf_events_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_events_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.wf_dashboard_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.wf_dashboard_v1(uuid,uuid) to service_role;
revoke all on function public.wf_metrics_v1(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.wf_metrics_v1(uuid,uuid,integer) to service_role;
revoke all on function public.wf_governance_report_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.wf_governance_report_v1(uuid,uuid,jsonb) to service_role;
