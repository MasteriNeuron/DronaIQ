-- Module 38: Campus Helpdesk & Service Desk.
-- Built on the M37 branch. The cross-department service desk: a service catalogue, tickets, queues, SLA clocks, escalation, approvals, a knowledge base and reports.
-- Reuses, never duplicates: M13 staff_profiles (agents), M25 documents (attachments, by reference), M28 campuses and campus scope, M18 in-app notices (queued is never "delivered"),
-- M29 domain events (opaque ids only), M3/M4 students and guardians (relationship checked, not copied), M23/M36/M17/M15/M37 records (validated references; their lifecycle stays theirs).
-- NOT here, by design: facilities work orders (M23), IT asset lifecycle and repairs (M36), transport operations (M15), visitor records (M21), medical records (M22), safeguarding cases (M34).
-- A ticket text that looks like a safeguarding disclosure or clinical detail is refused and the person is told to use the school's confidential channel. No email, SMS or push worker lives here.

-- ---- duties, audit, counters ----
create table public.hdk_duties (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null, role text not null check (role in ('helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor', 'document_reviewer')),
  campus_id uuid, status text not null default 'active' check (status in ('active', 'ended')), granted_by uuid not null, ended_by uuid,
  created_at timestamptz not null default now(), ended_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check ((status = 'ended') = (ended_at is not null)), check (role <> 'campus_manager' or campus_id is not null)
);
create unique index hdk_duties_live_uq on public.hdk_duties (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';
create table public.hdk_audit (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  action text not null check (char_length(action) between 3 and 80), actor_user_id uuid, campus_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and char_length(meta::text) <= 2000), created_at timestamptz not null default now()
);
create index hdk_audit_idx on public.hdk_audit (tenant_id, created_at desc);
create table public.hdk_counters (
  tenant_id uuid not null references public.tenants(id) on delete cascade, scope text not null, year integer not null, n bigint not null default 0, primary key (tenant_id, scope, year)
);

-- ---- catalogue: categories, calendars, SLA policies, teams, queues, services ----
create table public.hdk_categories (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'), name text not null check (char_length(btrim(name)) between 2 and 100),
  family text not null check (family in ('it', 'facilities', 'transport', 'administration', 'library', 'finance', 'hr', 'academic', 'cafeteria_hostel', 'general')),
  parent_id uuid, status text not null default 'active' check (status in ('active', 'retired')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, parent_id) references public.hdk_categories (tenant_id, id), check (parent_id is null or parent_id <> id)
);
create unique index hdk_categories_code_uq on public.hdk_categories (tenant_id, lower(code));
create table public.hdk_calendars (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100), campus_id uuid, timezone text not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  work_days integer[] not null default '{1,2,3,4,5,6}' check (cardinality(work_days) between 1 and 7 and work_days <@ array[1,2,3,4,5,6,7]),
  start_min integer not null default 540 check (start_min between 0 and 1439), end_min integer not null default 1020 check (end_min between 1 and 1440),
  is_default boolean not null default false, status text not null default 'active' check (status in ('active', 'retired')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check (end_min > start_min)
);
create unique index hdk_calendars_default_uq on public.hdk_calendars (tenant_id) where is_default and status = 'active';
create unique index hdk_calendars_campus_uq on public.hdk_calendars (tenant_id, campus_id) where campus_id is not null and status = 'active';
create table public.hdk_holidays (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, calendar_id uuid not null, day date not null, label text not null check (char_length(btrim(label)) between 2 and 100),
  unique (calendar_id, day), foreign key (tenant_id, calendar_id) references public.hdk_calendars (tenant_id, id) on delete cascade
);
create table public.hdk_sla_policies (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100), calendar_id uuid, pause_third_party boolean not null default false,
  status text not null default 'active' check (status in ('active', 'retired')), version integer not null default 1, created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, calendar_id) references public.hdk_calendars (tenant_id, id)
);
create unique index hdk_sla_policies_name_uq on public.hdk_sla_policies (tenant_id, lower(name));
create table public.hdk_sla_targets (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, policy_id uuid not null, priority text not null check (priority in ('low', 'normal', 'high', 'urgent')),
  first_response_min integer not null check (first_response_min between 1 and 100000), resolution_min integer not null check (resolution_min between 1 and 500000), at_risk_pct integer not null default 80 check (at_risk_pct between 10 and 99),
  unique (policy_id, priority), foreign key (tenant_id, policy_id) references public.hdk_sla_policies (tenant_id, id) on delete cascade, check (resolution_min >= first_response_min)
);
create table public.hdk_teams (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100), department text check (department is null or char_length(department) between 2 and 80), campus_id uuid,
  status text not null default 'active' check (status in ('active', 'retired')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index hdk_teams_name_uq on public.hdk_teams (tenant_id, lower(name));
create table public.hdk_team_members (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, team_id uuid not null, user_id uuid not null, role text not null default 'member' check (role in ('lead', 'member')),
  available boolean not null default true, status text not null default 'active' check (status in ('active', 'ended')), added_by uuid not null, created_at timestamptz not null default now(), ended_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, team_id) references public.hdk_teams (tenant_id, id), check ((status = 'ended') = (ended_at is not null))
);
create unique index hdk_team_members_live_uq on public.hdk_team_members (tenant_id, team_id, user_id) where status = 'active';
create table public.hdk_queues (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 100), team_id uuid not null, campus_id uuid, assign_mode text not null default 'manual' check (assign_mode in ('manual', 'least_loaded')),
  max_open_per_agent integer check (max_open_per_agent is null or max_open_per_agent between 1 and 500), status text not null default 'active' check (status in ('active', 'retired')),
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, team_id) references public.hdk_teams (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index hdk_queues_name_uq on public.hdk_queues (tenant_id, lower(name));
create table public.hdk_services (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'), name text not null check (char_length(btrim(name)) between 3 and 120), description text check (description is null or char_length(description) <= 800),
  category_id uuid not null, department text check (department is null or char_length(department) between 2 and 80), queue_id uuid not null,
  form_schema jsonb not null default '[]'::jsonb check (jsonb_typeof(form_schema) = 'array' and char_length(form_schema::text) <= 12000),
  required_info text check (required_info is null or char_length(required_info) <= 500), default_priority text not null default 'normal' check (default_priority in ('low', 'normal', 'high', 'urgent')),
  sla_policy_id uuid, approval_required boolean not null default false, eligible text[] not null default '{staff}' check (cardinality(eligible) between 1 and 3 and eligible <@ array['staff', 'guardian', 'student']),
  visible boolean not null default true, status text not null default 'active' check (status in ('active', 'retired')), version integer not null default 1, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, category_id) references public.hdk_categories (tenant_id, id), foreign key (tenant_id, queue_id) references public.hdk_queues (tenant_id, id),
  foreign key (tenant_id, sla_policy_id) references public.hdk_sla_policies (tenant_id, id)
);
create unique index hdk_services_code_uq on public.hdk_services (tenant_id, lower(code));
create table public.hdk_service_campuses (
  tenant_id uuid not null references public.tenants(id) on delete cascade, service_id uuid not null, campus_id uuid not null, primary key (service_id, campus_id),
  foreign key (tenant_id, service_id) references public.hdk_services (tenant_id, id) on delete cascade, foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);

-- ---- tickets and their history ----
create table public.hdk_tickets (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  ticket_no text not null, campus_id uuid not null, service_id uuid, category_id uuid not null, queue_id uuid, department text check (department is null or char_length(department) between 2 and 80),
  request_type text not null default 'request' check (request_type in ('incident', 'request', 'question', 'change')),
  source text not null default 'portal' check (source in ('portal', 'staff_entered', 'phone', 'walk_in', 'module_link')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')), urgency text not null default 'medium' check (urgency in ('low', 'medium', 'high')),
  subject text not null check (char_length(btrim(subject)) between 3 and 160), description text check (description is null or char_length(description) <= 4000),
  form_data jsonb not null default '{}'::jsonb check (jsonb_typeof(form_data) = 'object' and char_length(form_data::text) <= 8000),
  requester_user_id uuid not null, requester_kind text not null check (requester_kind in ('staff', 'guardian', 'student')), created_by uuid not null, on_behalf boolean not null default false,
  affected_student_id uuid, status text not null default 'new' check (status in ('new', 'submitted', 'acknowledged', 'triaged', 'assigned', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'resolved', 'closed', 'reopened', 'cancelled')),
  status_changed_at timestamptz not null default now(), assigned_to uuid, assigned_at timestamptz, acknowledged_at timestamptz, acknowledged_by uuid, triaged_at timestamptz,
  first_response_at timestamptz, resolved_at timestamptz, resolved_by uuid, resolution_code text check (resolution_code is null or resolution_code in ('fixed', 'provided', 'workaround', 'not_reproducible', 'not_approved', 'no_response', 'out_of_scope', 'other')),
  resolution_summary text check (resolution_summary is null or char_length(resolution_summary) <= 2000), closed_at timestamptz, closed_by uuid,
  reopen_count integer not null default 0, last_reopened_at timestamptz, duplicate_of uuid, cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  approval_status text not null default 'none' check (approval_status in ('none', 'pending', 'approved', 'rejected')),
  sla_policy_id uuid, sla_calendar_id uuid, sla_snapshot jsonb not null default '{}'::jsonb, sla_started_at timestamptz, sla_paused_at timestamptz, sla_paused_min integer not null default 0,
  fr_due timestamptz, res_due timestamptz, fr_result text check (fr_result is null or fr_result in ('met', 'breached')), res_result text check (res_result is null or res_result in ('met', 'breached')),
  escalation_level integer not null default 0 check (escalation_level between 0 and 3), archived_at timestamptz,
  version integer not null default 1, idempotency_key text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, ticket_no),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, service_id) references public.hdk_services (tenant_id, id),
  foreign key (tenant_id, category_id) references public.hdk_categories (tenant_id, id), foreign key (tenant_id, queue_id) references public.hdk_queues (tenant_id, id),
  foreign key (tenant_id, affected_student_id) references public.students (tenant_id, id), foreign key (tenant_id, duplicate_of) references public.hdk_tickets (tenant_id, id),
  check (duplicate_of is null or duplicate_of <> id), check (status <> 'closed' or closed_at is not null), check (status <> 'cancelled' or cancel_reason is not null),
  check (status not in ('resolved', 'closed') or resolution_code is not null)
);
create unique index hdk_tickets_idem_uq on public.hdk_tickets (tenant_id, idempotency_key) where idempotency_key is not null;
create index hdk_tickets_queue_idx on public.hdk_tickets (tenant_id, queue_id, status);
create index hdk_tickets_assignee_idx on public.hdk_tickets (tenant_id, assigned_to) where assigned_to is not null;
create index hdk_tickets_requester_idx on public.hdk_tickets (tenant_id, requester_user_id, created_at desc);
create index hdk_tickets_campus_idx on public.hdk_tickets (tenant_id, campus_id, status);
create table public.hdk_events (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, kind text not null check (char_length(kind) between 3 and 40),
  actor_user_id uuid, visibility text not null default 'internal' check (visibility in ('requester', 'internal')), from_value text, to_value text,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and char_length(meta::text) <= 1500), created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id)
);
create index hdk_events_ticket_idx on public.hdk_events (ticket_id, created_at);
create table public.hdk_messages (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, kind text not null check (kind in ('reply', 'requester_reply', 'internal_note', 'handover', 'clarification')),
  visibility text not null check (visibility in ('requester', 'internal')), author_user_id uuid not null, body text not null check (char_length(btrim(body)) between 1 and 4000),
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 10), notice_queued boolean not null default false, created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id), check ((kind in ('internal_note', 'handover')) = (visibility = 'internal')), check (cardinality(mentions) = 0 or visibility = 'internal')
);
create index hdk_messages_ticket_idx on public.hdk_messages (ticket_id, created_at);
create table public.hdk_attachments (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, document_id uuid not null, message_id uuid,
  visibility text not null default 'requester' check (visibility in ('requester', 'internal')), classification text not null default 'attachment' check (classification in ('attachment', 'evidence', 'resolution', 'restricted')),
  note text check (note is null or char_length(note) <= 300), added_by uuid not null, created_at timestamptz not null default now(), removed_at timestamptz, removed_by uuid,
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id), check ((removed_at is null) = (removed_by is null)), check (classification <> 'restricted' or visibility = 'internal')
);
create unique index hdk_attachments_live_uq on public.hdk_attachments (ticket_id, document_id) where removed_at is null;
create table public.hdk_assignments (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, from_user uuid, to_user uuid, from_queue uuid, to_queue uuid, actor_user_id uuid not null,
  reason text check (reason is null or char_length(reason) <= 500), mode text not null default 'manual' check (mode in ('manual', 'auto', 'self')), created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id)
);
create index hdk_assignments_ticket_idx on public.hdk_assignments (ticket_id, created_at);
create table public.hdk_escalations (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, level integer not null check (level between 1 and 3), cycle integer not null default 0,
  cause text not null check (cause in ('first_response_at_risk', 'first_response_breached', 'resolution_at_risk', 'resolution_breached', 'resolution_far_overdue', 'manual')),
  actor_user_id uuid, reason text check (reason is null or char_length(reason) <= 500), notified integer not null default 0, created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id)
);
create unique index hdk_escalations_auto_uq on public.hdk_escalations (ticket_id, cause, cycle) where cause <> 'manual';
create table public.hdk_sla_events (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null,
  kind text not null check (kind in ('started', 'paused', 'resumed', 'at_risk', 'breached_first_response', 'breached_resolution', 'met_first_response', 'met_resolution', 'recalculated', 'restarted')),
  before_due timestamptz, after_due timestamptz, actor_user_id uuid, reason text check (reason is null or char_length(reason) <= 500), meta jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id)
);
create index hdk_sla_events_ticket_idx on public.hdk_sla_events (ticket_id, created_at);
create unique index hdk_sla_events_once_uq on public.hdk_sla_events (ticket_id, kind, coalesce((meta->>'cycle'), '0')) where kind in ('at_risk', 'breached_first_response', 'breached_resolution', 'met_first_response', 'met_resolution');
create table public.hdk_approvals (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, requested_by uuid not null, reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')), decided_by uuid, decided_at timestamptz, decision_reason text check (decision_reason is null or char_length(decision_reason) <= 500),
  created_at timestamptz not null default now(), foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id),
  check ((status = 'pending') = (decided_at is null)), check (status not in ('approved', 'rejected') or (decided_by is not null and decision_reason is not null))
);
create unique index hdk_approvals_live_uq on public.hdk_approvals (ticket_id) where status = 'pending';
create table public.hdk_refs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, module text not null check (module in ('M15', 'M17', 'M23', 'M36', 'M37')),
  ref_type text not null check (ref_type in ('fac_request', 'fac_location', 'itm_asset', 'itm_ticket', 'vendor', 'fixed_asset', 'transport_route', 'cmp_obligation', 'cmp_finding')),
  ref_id uuid not null, relation text not null default 'related' check (relation in ('related', 'routed_to', 'originated_from', 'caused_by')), added_by uuid not null, created_at timestamptz not null default now(),
  ended_at timestamptz, ended_by uuid, foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id), check ((ended_at is null) = (ended_by is null))
);
create unique index hdk_refs_live_uq on public.hdk_refs (ticket_id, ref_type, ref_id) where ended_at is null;
create index hdk_refs_target_idx on public.hdk_refs (tenant_id, ref_type, ref_id) where ended_at is null;
create table public.hdk_ratings (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, ticket_id uuid not null, cycle integer not null default 0, rating integer not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 500), user_id uuid not null, created_at timestamptz not null default now(), unique (ticket_id, cycle),
  foreign key (tenant_id, ticket_id) references public.hdk_tickets (tenant_id, id)
);

-- ---- knowledge base ----
create table public.hdk_articles (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 160), kind text not null default 'faq' check (kind in ('faq', 'guide', 'troubleshooting')),
  audience text not null default 'requester' check (audience in ('requester', 'staff')), category_id uuid, service_id uuid, tags text[] not null default '{}' check (cardinality(tags) <= 8),
  body text not null check (char_length(btrim(body)) between 1 and 8000), status text not null default 'draft' check (status in ('draft', 'in_review', 'published', 'archived')),
  version integer not null default 1, published_version integer, author_user_id uuid not null, reviewed_by uuid, published_by uuid, published_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (tenant_id, id),
  foreign key (tenant_id, category_id) references public.hdk_categories (tenant_id, id), foreign key (tenant_id, service_id) references public.hdk_services (tenant_id, id)
);
create table public.hdk_article_versions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, article_id uuid not null, version integer not null, title text not null, body text not null, event text not null check (event in ('saved', 'submitted', 'returned', 'published', 'archived')),
  actor_user_id uuid not null, note text check (note is null or char_length(note) <= 500), created_at timestamptz not null default now(),
  foreign key (tenant_id, article_id) references public.hdk_articles (tenant_id, id)
);
create table public.hdk_article_docs (
  tenant_id uuid not null references public.tenants(id) on delete cascade, article_id uuid not null, document_id uuid not null, added_by uuid not null, created_at timestamptz not null default now(), primary key (article_id, document_id),
  foreign key (tenant_id, article_id) references public.hdk_articles (tenant_id, id) on delete cascade
);
create table public.hdk_article_feedback (
  tenant_id uuid not null references public.tenants(id) on delete cascade, article_id uuid not null, user_id uuid not null, useful boolean not null, comment text check (comment is null or char_length(comment) <= 300), created_at timestamptz not null default now(),
  primary key (article_id, user_id), foreign key (tenant_id, article_id) references public.hdk_articles (tenant_id, id) on delete cascade
);

-- ===========================================================================
-- Helpers: history guards, state machine, duties, visibility, calendars, SLA
-- ===========================================================================
create function private.hdk_immutable() returns trigger language plpgsql security definer set search_path = '' as $$ begin raise exception 'this history is append-only' using errcode = '42501'; end $$;
create function private.hdk_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$ begin raise exception 'this history cannot be truncated' using errcode = '42501'; end $$;

-- The lifecycle, in one place. The same map is checked by the functions and by the trigger below.
create function private.hdk_next_ok(p_from text, p_to text) returns boolean language sql immutable set search_path = '' as $$
  select case p_from
    when 'new' then p_to in ('submitted', 'cancelled')
    when 'submitted' then p_to in ('acknowledged', 'triaged', 'assigned', 'cancelled')
    when 'acknowledged' then p_to in ('triaged', 'assigned', 'in_progress', 'awaiting_requester', 'cancelled')
    when 'triaged' then p_to in ('assigned', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'cancelled')
    when 'assigned' then p_to in ('triaged', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'cancelled')
    when 'in_progress' then p_to in ('assigned', 'awaiting_requester', 'awaiting_third_party', 'resolved', 'cancelled')
    when 'awaiting_requester' then p_to in ('in_progress', 'resolved', 'cancelled')
    when 'awaiting_third_party' then p_to in ('in_progress', 'resolved', 'cancelled')
    when 'resolved' then p_to in ('closed', 'reopened')
    when 'reopened' then p_to in ('triaged', 'assigned', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'cancelled')
    when 'closed' then p_to in ('reopened')
    else false end
$$;
create function private.hdk_ticket_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'tickets are never deleted' using errcode = '42501'; end if;
  if new.tenant_id <> old.tenant_id or new.ticket_no <> old.ticket_no or new.requester_user_id <> old.requester_user_id or new.created_by <> old.created_by or new.created_at <> old.created_at or new.campus_id <> old.campus_id or new.requester_kind <> old.requester_kind then
    raise exception 'the identity of a ticket cannot change' using errcode = '42501'; end if;
  if new.status is distinct from old.status then
    if not private.hdk_next_ok(old.status, new.status) then raise exception 'a % ticket cannot become %', old.status, new.status using errcode = 'P0409'; end if;
    if new.approval_status = 'pending' and new.status in ('in_progress', 'resolved', 'closed') then raise exception 'the ticket is waiting for an approval decision' using errcode = 'P0409'; end if;
    if new.approval_status = 'rejected' and new.status not in ('resolved', 'closed', 'cancelled') then raise exception 'the request was not approved' using errcode = 'P0409'; end if;
  end if;
  if old.fr_result is not null and new.fr_result is distinct from old.fr_result then raise exception 'a recorded first-response result is never rewritten' using errcode = '42501'; end if;
  if old.res_result is not null and new.res_result is distinct from old.res_result and not (new.status = 'reopened' and new.res_result is null) then raise exception 'a recorded resolution result is never rewritten' using errcode = '42501'; end if;
  return new;
end $$;
create function private.hdk_approval_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'approvals are kept' using errcode = '42501'; end if;
  if old.status <> 'pending' then raise exception 'a decided approval is final' using errcode = '42501'; end if;
  if new.ticket_id <> old.ticket_id or new.requested_by <> old.requested_by or new.reason <> old.reason then raise exception 'an approval request cannot be edited' using errcode = '42501'; end if;
  return new;
end $$;
create function private.hdk_attachment_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'attachment records are kept' using errcode = '42501'; end if;
  if new.ticket_id <> old.ticket_id or new.document_id <> old.document_id or new.added_by <> old.added_by or new.classification <> old.classification then raise exception 'an attachment record cannot be edited' using errcode = '42501'; end if;
  if old.removed_at is not null and new.removed_at is distinct from old.removed_at then raise exception 'already removed' using errcode = 'P0409'; end if;
  return new;
end $$;
create function private.hdk_ref_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'reference records are kept' using errcode = '42501'; end if;
  if new.ticket_id <> old.ticket_id or new.ref_id <> old.ref_id or new.ref_type <> old.ref_type or new.module <> old.module or new.added_by <> old.added_by then raise exception 'a reference cannot be edited, only ended' using errcode = '42501'; end if;
  if old.ended_at is not null then raise exception 'already ended' using errcode = 'P0409'; end if;
  return new;
end $$;
create function private.hdk_article_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'articles are kept' using errcode = '42501'; end if;
  if new.author_user_id <> old.author_user_id then raise exception 'the author of an article cannot change' using errcode = '42501'; end if;
  if old.status = 'archived' and new.status <> 'archived' then raise exception 'an archived article stays archived' using errcode = 'P0409'; end if;
  return new;
end $$;

create function private.hdk_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.hdk_audit (tenant_id, action, actor_user_id, campus_id, ref_type, ref_id, meta) values (p_tenant, p_action, p_actor, p_campus, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.hdk_denied(p_tenant uuid, p_actor uuid, p_campus uuid, p_reason text, p_ref_type text default null, p_ref uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin perform private.hdk_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, p_ref_type, p_ref, '{}'::jsonb); return jsonb_build_object('denied', p_reason); end $$;
create function private.hdk_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.hdk_member_ok(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active')
$$;
create function private.hdk_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.hdk_role(p_tenant, p_user) not in ('parent', 'student', 'alumni'), false)
$$;
create function private.hdk_is_admin(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.hdk_covers(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;
create function private.hdk_duty(p_tenant uuid, p_user uuid, p_roles text[], p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hdk_staff(p_tenant, p_user) and private.hdk_covers(p_tenant, p_user, p_campus) and exists (
    select 1 from public.hdk_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles) and (d.campus_id is null or d.campus_id = p_campus))
$$;
create function private.hdk_duty_any(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hdk_staff(p_tenant, p_user) and exists (select 1 from public.hdk_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles))
$$;
-- Capability by duty. Being a principal, administrator or teacher adds nothing here.
create function private.hdk_can(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_roles text[];
begin
  v_roles := case p_cap
    when 'view_all' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'auditor']
    when 'queue_view' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent']
    when 'work' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist']
    when 'triage' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent']
    when 'assign' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager']
    when 'on_behalf' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent']
    when 'catalogue' then array['helpdesk_admin', 'service_manager']
    when 'sla' then array['helpdesk_admin', 'service_manager']
    when 'team' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager']
    when 'approve' then array['helpdesk_admin', 'service_manager', 'campus_manager']
    when 'report' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'auditor']
    when 'export' then array['helpdesk_admin', 'service_manager']
    when 'kb_write' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist']
    when 'kb_publish' then array['helpdesk_admin', 'service_manager']
    when 'audit_log' then array['helpdesk_admin', 'auditor']
    when 'escalate' then array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager']
    when 'restricted_docs' then array['helpdesk_admin', 'document_reviewer']
    else array[]::text[] end;
  return private.hdk_duty(p_tenant, p_user, v_roles, p_campus);
end $$;
create function private.hdk_need(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not coalesce(private.hdk_can(p_tenant, p_user, p_campus, p_cap), false) then raise exception 'not allowed' using errcode = '42501'; end if; end $$;
create function private.hdk_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if; return p; end $$;
-- Free text: no secrets, and nothing that belongs in a confidential channel. A ticket is an operational request, never a disclosure or a clinical note.
create function private.hdk_txt(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := nullif(btrim(p), '');
begin
  if v is null then return null; end if;
  if v ~* '(password|passwd|pwd|passcode|\mpin\M|api ?key|secret|token|recovery ?key|otp)\s*[:=]' or v ~ '[A-Za-z0-9]{4,6}(-[A-Za-z0-9]{4,6}){3,}' then
    raise exception 'this text looks like a password, code or key; secrets are never stored here' using errcode = '22023';
  end if;
  if v ~* '\m(abuse[ds]?|molest\w*|sexual(ly)? assault\w*|self[- ]?harm|suicid\w*|disclosure|allegation\w*|safeguarding concern)\M' then
    raise exception 'a safeguarding concern does not belong in a helpdesk ticket; tell the designated safeguarding lead directly' using errcode = '22023';
  end if;
  if v ~* '\m(diagnos\w*|prescri\w*|medication|epilep\w*|seizures?|asthma|hiv|medical history|therapy notes)\M' then
    raise exception 'medical details do not belong in a helpdesk ticket; contact the school medical room directly' using errcode = '22023';
  end if;
  return v;
end $$;
create function private.hdk_no(p_tenant uuid, p_scope text, p_prefix text) returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_year integer := extract(year from (now() at time zone 'Asia/Kolkata'))::int; v_n bigint;
begin
  insert into public.hdk_counters (tenant_id, scope, year, n) values (p_tenant, p_scope, v_year, 1) on conflict (tenant_id, scope, year) do update set n = public.hdk_counters.n + 1 returning n into v_n;
  return p_prefix || '-' || v_year::text || '-' || lpad(v_n::text, 5, '0');
end $$;
create function private.hdk_campus_ok(p_tenant uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin if p_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant and c.id = p_campus) then raise exception 'unknown campus' using errcode = 'P0404'; end if; end $$;
create function private.hdk_agent_ok(p_tenant uuid, p_user uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  if not exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant and s.user_id = p_user and s.status = 'active') then raise exception 'an agent must be an active staff member' using errcode = '22023'; end if;
  if not private.hdk_can(p_tenant, p_user, p_campus, 'work') then raise exception 'that person holds no helpdesk duty at this campus' using errcode = '22023'; end if;
end $$;
create function private.hdk_note(p_tenant uuid, p_user uuid, p_title text) returns void language plpgsql volatile security definer set search_path = '' as $$
begin if p_user is not null then perform private.notify(p_tenant, p_user, 'system', p_title, 'Open the helpdesk.', null); end if; end $$;
create function private.hdk_emit(p_tenant uuid, p_type text, p_ref uuid, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, jsonb_build_object('id', p_ref), left(p_key, 200))
$$;
-- A person's requester kind comes from the school's own records (M4 guardian, M3 student), never from what they say.
create function private.hdk_req_kind(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when not private.hdk_member_ok(p_tenant, p_user) then null
    when private.hdk_staff(p_tenant, p_user) then 'staff'
    when exists (select 1 from public.guardians g where g.tenant_id = p_tenant and g.user_id = p_user) then 'guardian'
    when exists (select 1 from public.students s where s.tenant_id = p_tenant and s.user_id = p_user and s.status::text = 'active') then 'student'
    else null end
$$;
create function private.hdk_student_link_ok(p_tenant uuid, p_user uuid, p_kind text, p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'guardian' then exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant and sg.student_id = p_student and g.user_id = p_user)
    when 'student' then exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.user_id = p_user)
    else exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student) end
$$;
create function private.hdk_member(p_tenant uuid, p_user uuid, p_queue uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_queue is not null and exists (select 1 from public.hdk_queues q join public.hdk_team_members m on m.tenant_id = q.tenant_id and m.team_id = q.team_id
    where q.tenant_id = p_tenant and q.id = p_queue and m.user_id = p_user and m.status = 'active'), false)
$$;

-- ---- ticket access: the requester's own, or the person's real duty and queue ----
create function private.hdk_t_side(p_tenant uuid, p_user uuid, t public.hdk_tickets) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if private.hdk_staff(p_tenant, p_user) then
    if coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'view_all'), false) then return 'staff'; end if;
    if t.assigned_to = p_user and coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'work'), false) then return 'staff'; end if;
    if coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'queue_view'), false) and private.hdk_member(p_tenant, p_user, t.queue_id) then return 'staff'; end if;
  end if;
  if t.requester_user_id = p_user or t.created_by = p_user then return 'requester'; end if;
  return null;
end $$;
create function private.hdk_t_get(p_tenant uuid, p_user uuid, p_id uuid, p_lock boolean default false) returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  if p_lock then select * into t from public.hdk_tickets where tenant_id = p_tenant and id = p_id for update;
  else select * into t from public.hdk_tickets where tenant_id = p_tenant and id = p_id; end if;
  if not found or private.hdk_t_side(p_tenant, p_user, t) is null then raise exception 'ticket not found' using errcode = 'P0404'; end if;
  return t;
end $$;
create function private.hdk_ev(p_tenant uuid, p_ticket uuid, p_kind text, p_actor uuid, p_vis text, p_from text default null, p_to text default null, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.hdk_events (tenant_id, ticket_id, kind, actor_user_id, visibility, from_value, to_value, meta) values (p_tenant, p_ticket, p_kind, p_actor, p_vis, p_from, p_to, coalesce(p_meta, '{}'::jsonb))
$$;

-- ---- operating calendars: business minutes in school-local time ----
create function private.hdk_cal_for(p_tenant uuid, p_campus uuid, p_policy uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.id from public.hdk_calendars c where c.tenant_id = p_tenant and c.campus_id = p_campus and c.status = 'active'),
    (select p.calendar_id from public.hdk_sla_policies p join public.hdk_calendars c on c.tenant_id = p.tenant_id and c.id = p.calendar_id where p.tenant_id = p_tenant and p.id = p_policy and c.status = 'active'),
    (select c.id from public.hdk_calendars c where c.tenant_id = p_tenant and c.is_default and c.status = 'active'))
$$;
create function private.hdk_cal_add(p_tenant uuid, p_cal uuid, p_from timestamptz, p_min integer) returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare c public.hdk_calendars; d date; cur timestamptz := p_from; rem integer := p_min; ws timestamptz; we timestamptz; av integer; i integer := 0;
begin
  select * into c from public.hdk_calendars where tenant_id = p_tenant and id = p_cal;
  if p_cal is null or not found then return p_from + make_interval(mins => p_min); end if;
  d := (cur at time zone c.timezone)::date;
  while rem > 0 and i < 800 loop
    i := i + 1;
    if extract(isodow from d)::int = any (c.work_days) and not exists (select 1 from public.hdk_holidays h where h.calendar_id = c.id and h.day = d) then
      ws := (d + make_interval(mins => c.start_min)) at time zone c.timezone; we := (d + make_interval(mins => c.end_min)) at time zone c.timezone;
      if cur < ws then cur := ws; end if;
      if cur < we then
        av := floor(extract(epoch from (we - cur)) / 60)::int;
        if rem <= av then return cur + make_interval(mins => rem); end if;
        rem := rem - av;
      end if;
    end if;
    d := d + 1;
  end loop;
  return cur + make_interval(mins => rem);
end $$;
create function private.hdk_cal_between(p_tenant uuid, p_cal uuid, p_a timestamptz, p_b timestamptz) returns integer language plpgsql stable security definer set search_path = '' as $$
declare c public.hdk_calendars; d date; last_d date; total integer := 0; ws timestamptz; we timestamptz; lo timestamptz; hi timestamptz; i integer := 0;
begin
  if p_b <= p_a then return 0; end if;
  select * into c from public.hdk_calendars where tenant_id = p_tenant and id = p_cal;
  if p_cal is null or not found then return floor(extract(epoch from (p_b - p_a)) / 60)::int; end if;
  d := (p_a at time zone c.timezone)::date; last_d := (p_b at time zone c.timezone)::date;
  while d <= last_d and i < 800 loop
    i := i + 1;
    if extract(isodow from d)::int = any (c.work_days) and not exists (select 1 from public.hdk_holidays h where h.calendar_id = c.id and h.day = d) then
      ws := (d + make_interval(mins => c.start_min)) at time zone c.timezone; we := (d + make_interval(mins => c.end_min)) at time zone c.timezone;
      lo := greatest(p_a, ws); hi := least(p_b, we);
      if hi > lo then total := total + floor(extract(epoch from (hi - lo)) / 60)::int; end if;
    end if;
    d := d + 1;
  end loop;
  return total;
end $$;

-- ---- SLA: a clock per ticket, snapshotted at the start so a later policy change never rewrites it ----
create function private.hdk_sla_snapshot(p_tenant uuid, p_policy uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p.id is null then '{}'::jsonb else jsonb_build_object('policy_id', p.id, 'policy_version', p.version, 'pause_third_party', p.pause_third_party,
    'targets', coalesce((select jsonb_object_agg(g.priority, jsonb_build_object('first_response_min', g.first_response_min, 'resolution_min', g.resolution_min, 'at_risk_pct', g.at_risk_pct)) from public.hdk_sla_targets g where g.tenant_id = p.tenant_id and g.policy_id = p.id), '{}'::jsonb)) end
  from (select 1) x left join public.hdk_sla_policies p on p.tenant_id = p_tenant and p.id = p_policy
$$;
-- Set (or re-set) the due times of a ticket from its own snapshot. Paused business minutes are added, so a wait on the requester never counts against the school.
create function private.hdk_sla_apply(p_tenant uuid, t public.hdk_tickets, p_actor uuid, p_kind text, p_reason text) returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare tg jsonb := t.sla_snapshot->'targets'->t.priority; v_start timestamptz := coalesce(t.sla_started_at, now()); v_fr timestamptz; v_res timestamptz;
begin
  if tg is null then return t; end if;
  v_fr := case when t.first_response_at is null and t.fr_result is null then private.hdk_cal_add(p_tenant, t.sla_calendar_id, v_start, (tg->>'first_response_min')::int + t.sla_paused_min) else t.fr_due end;
  v_res := case when t.res_result is null then private.hdk_cal_add(p_tenant, t.sla_calendar_id, v_start, (tg->>'resolution_min')::int + t.sla_paused_min) else t.res_due end;
  insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, actor_user_id, reason, meta) values (p_tenant, t.id, p_kind, t.res_due, v_res, p_actor, p_reason, jsonb_build_object('first_response_due', v_fr, 'cycle', t.reopen_count::text));
  update public.hdk_tickets set fr_due = v_fr, res_due = v_res, sla_started_at = v_start where tenant_id = p_tenant and id = t.id returning * into t;
  return t;
end $$;
create function private.hdk_sla_state(t public.hdk_tickets) returns jsonb language plpgsql stable set search_path = '' as $$
declare tg jsonb := t.sla_snapshot->'targets'->t.priority; pct integer := coalesce((t.sla_snapshot->'targets'->t.priority->>'at_risk_pct')::int, 80);
  fr text; rs text;
  function_now timestamptz := now();
begin
  if tg is null then return jsonb_build_object('policy', false); end if;
  fr := case when t.fr_result is not null then t.fr_result when t.sla_paused_at is not null then 'paused' when t.status in ('cancelled', 'closed') then 'n/a'
    when function_now > t.fr_due then 'breached'
    when t.sla_started_at is not null and extract(epoch from (function_now - t.sla_started_at)) >= pct / 100.0 * extract(epoch from (t.fr_due - t.sla_started_at)) then 'at_risk' else 'on_track' end;
  rs := case when t.res_result is not null and t.status in ('resolved', 'closed') then t.res_result when t.sla_paused_at is not null then 'paused' when t.status in ('cancelled', 'closed', 'resolved') then 'n/a'
    when function_now > t.res_due then 'breached'
    when t.sla_started_at is not null and extract(epoch from (function_now - t.sla_started_at)) >= pct / 100.0 * extract(epoch from (t.res_due - t.sla_started_at)) then 'at_risk' else 'on_track' end;
  return jsonb_build_object('policy', true, 'first_response', fr, 'resolution', rs, 'first_response_due', t.fr_due, 'resolution_due', t.res_due, 'paused', t.sla_paused_at is not null);
end $$;

-- ---- the ticket as a person may see it ----
create function private.hdk_tj(p_tenant uuid, p_user uuid, t public.hdk_tickets) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_side text := private.hdk_t_side(p_tenant, p_user, t);
begin
  if v_side = 'staff' then
    return to_jsonb(t) - 'tenant_id' - 'idempotency_key' - 'sla_snapshot' || jsonb_build_object('side', 'staff', 'sla', private.hdk_sla_state(t));
  end if;
  -- The requester sees what they asked and how it stands. Never queue, assignee, SLA internals, escalation or staff-only fields.
  return jsonb_build_object('side', 'requester', 'id', t.id, 'ticket_no', t.ticket_no, 'campus_id', t.campus_id, 'service_id', t.service_id, 'category_id', t.category_id, 'request_type', t.request_type,
    'priority', t.priority, 'subject', t.subject, 'description', t.description, 'form_data', t.form_data, 'status', t.status, 'status_changed_at', t.status_changed_at, 'assigned', t.assigned_to is not null,
    'acknowledged_at', t.acknowledged_at, 'resolved_at', t.resolved_at, 'resolution_code', t.resolution_code, 'resolution_summary', t.resolution_summary, 'closed_at', t.closed_at, 'reopen_count', t.reopen_count,
    'approval_status', t.approval_status, 'on_behalf', t.on_behalf, 'created_at', t.created_at, 'updated_at', t.updated_at, 'version', t.version, 'can_rate', t.status in ('resolved', 'closed'),
    'due_by', t.res_due);
end $$;

-- ---- lock-down: row level security forced, no client privileges, append-only history ----
create index hdk_duties_tenant_ix on public.hdk_duties (tenant_id);
alter table public.hdk_duties enable row level security; alter table public.hdk_duties force row level security;
revoke all on public.hdk_duties from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_duties to service_role;
create index hdk_audit_tenant_ix on public.hdk_audit (tenant_id);
alter table public.hdk_audit enable row level security; alter table public.hdk_audit force row level security;
revoke all on public.hdk_audit from public, anon, authenticated, service_role;
grant select, insert on public.hdk_audit to service_role;
create trigger hdk_audit_ro before update or delete on public.hdk_audit for each row execute function private.hdk_immutable();
create trigger hdk_audit_nt before truncate on public.hdk_audit for each statement execute function private.hdk_no_truncate();
alter table public.hdk_counters enable row level security; alter table public.hdk_counters force row level security;
revoke all on public.hdk_counters from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_counters to service_role;
create index hdk_categories_tenant_ix on public.hdk_categories (tenant_id);
alter table public.hdk_categories enable row level security; alter table public.hdk_categories force row level security;
revoke all on public.hdk_categories from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_categories to service_role;
create index hdk_calendars_tenant_ix on public.hdk_calendars (tenant_id);
alter table public.hdk_calendars enable row level security; alter table public.hdk_calendars force row level security;
revoke all on public.hdk_calendars from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_calendars to service_role;
create index hdk_holidays_tenant_ix on public.hdk_holidays (tenant_id);
alter table public.hdk_holidays enable row level security; alter table public.hdk_holidays force row level security;
revoke all on public.hdk_holidays from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_holidays to service_role;
create index hdk_sla_policies_tenant_ix on public.hdk_sla_policies (tenant_id);
alter table public.hdk_sla_policies enable row level security; alter table public.hdk_sla_policies force row level security;
revoke all on public.hdk_sla_policies from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_sla_policies to service_role;
create index hdk_sla_targets_tenant_ix on public.hdk_sla_targets (tenant_id);
alter table public.hdk_sla_targets enable row level security; alter table public.hdk_sla_targets force row level security;
revoke all on public.hdk_sla_targets from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_sla_targets to service_role;
create index hdk_teams_tenant_ix on public.hdk_teams (tenant_id);
alter table public.hdk_teams enable row level security; alter table public.hdk_teams force row level security;
revoke all on public.hdk_teams from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_teams to service_role;
create index hdk_team_members_tenant_ix on public.hdk_team_members (tenant_id);
alter table public.hdk_team_members enable row level security; alter table public.hdk_team_members force row level security;
revoke all on public.hdk_team_members from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_team_members to service_role;
create index hdk_queues_tenant_ix on public.hdk_queues (tenant_id);
alter table public.hdk_queues enable row level security; alter table public.hdk_queues force row level security;
revoke all on public.hdk_queues from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_queues to service_role;
create index hdk_services_tenant_ix on public.hdk_services (tenant_id);
alter table public.hdk_services enable row level security; alter table public.hdk_services force row level security;
revoke all on public.hdk_services from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_services to service_role;
create index hdk_service_campuses_tenant_ix on public.hdk_service_campuses (tenant_id);
alter table public.hdk_service_campuses enable row level security; alter table public.hdk_service_campuses force row level security;
revoke all on public.hdk_service_campuses from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_service_campuses to service_role;
create index hdk_tickets_tenant_ix on public.hdk_tickets (tenant_id);
alter table public.hdk_tickets enable row level security; alter table public.hdk_tickets force row level security;
revoke all on public.hdk_tickets from public, anon, authenticated, service_role;
grant select, insert, update on public.hdk_tickets to service_role;
create trigger hdk_tickets_guard before update or delete on public.hdk_tickets for each row execute function private.hdk_ticket_guard();
create trigger hdk_tickets_nt before truncate on public.hdk_tickets for each statement execute function private.hdk_no_truncate();
create index hdk_events_tenant_ix on public.hdk_events (tenant_id);
alter table public.hdk_events enable row level security; alter table public.hdk_events force row level security;
revoke all on public.hdk_events from public, anon, authenticated, service_role;
grant select, insert on public.hdk_events to service_role;
create trigger hdk_events_ro before update or delete on public.hdk_events for each row execute function private.hdk_immutable();
create trigger hdk_events_nt before truncate on public.hdk_events for each statement execute function private.hdk_no_truncate();
create index hdk_messages_tenant_ix on public.hdk_messages (tenant_id);
alter table public.hdk_messages enable row level security; alter table public.hdk_messages force row level security;
revoke all on public.hdk_messages from public, anon, authenticated, service_role;
grant select, insert on public.hdk_messages to service_role;
create trigger hdk_messages_ro before update or delete on public.hdk_messages for each row execute function private.hdk_immutable();
create trigger hdk_messages_nt before truncate on public.hdk_messages for each statement execute function private.hdk_no_truncate();
create index hdk_attachments_tenant_ix on public.hdk_attachments (tenant_id);
alter table public.hdk_attachments enable row level security; alter table public.hdk_attachments force row level security;
revoke all on public.hdk_attachments from public, anon, authenticated, service_role;
grant select, insert, update on public.hdk_attachments to service_role;
create trigger hdk_attachments_guard before update or delete on public.hdk_attachments for each row execute function private.hdk_attachment_guard();
create trigger hdk_attachments_nt before truncate on public.hdk_attachments for each statement execute function private.hdk_no_truncate();
create index hdk_assignments_tenant_ix on public.hdk_assignments (tenant_id);
alter table public.hdk_assignments enable row level security; alter table public.hdk_assignments force row level security;
revoke all on public.hdk_assignments from public, anon, authenticated, service_role;
grant select, insert on public.hdk_assignments to service_role;
create trigger hdk_assignments_ro before update or delete on public.hdk_assignments for each row execute function private.hdk_immutable();
create trigger hdk_assignments_nt before truncate on public.hdk_assignments for each statement execute function private.hdk_no_truncate();
create index hdk_escalations_tenant_ix on public.hdk_escalations (tenant_id);
alter table public.hdk_escalations enable row level security; alter table public.hdk_escalations force row level security;
revoke all on public.hdk_escalations from public, anon, authenticated, service_role;
grant select, insert on public.hdk_escalations to service_role;
create trigger hdk_escalations_ro before update or delete on public.hdk_escalations for each row execute function private.hdk_immutable();
create trigger hdk_escalations_nt before truncate on public.hdk_escalations for each statement execute function private.hdk_no_truncate();
create index hdk_sla_events_tenant_ix on public.hdk_sla_events (tenant_id);
alter table public.hdk_sla_events enable row level security; alter table public.hdk_sla_events force row level security;
revoke all on public.hdk_sla_events from public, anon, authenticated, service_role;
grant select, insert on public.hdk_sla_events to service_role;
create trigger hdk_sla_events_ro before update or delete on public.hdk_sla_events for each row execute function private.hdk_immutable();
create trigger hdk_sla_events_nt before truncate on public.hdk_sla_events for each statement execute function private.hdk_no_truncate();
create index hdk_approvals_tenant_ix on public.hdk_approvals (tenant_id);
alter table public.hdk_approvals enable row level security; alter table public.hdk_approvals force row level security;
revoke all on public.hdk_approvals from public, anon, authenticated, service_role;
grant select, insert, update on public.hdk_approvals to service_role;
create trigger hdk_approvals_guard before update or delete on public.hdk_approvals for each row execute function private.hdk_approval_guard();
create trigger hdk_approvals_nt before truncate on public.hdk_approvals for each statement execute function private.hdk_no_truncate();
create index hdk_refs_tenant_ix on public.hdk_refs (tenant_id);
alter table public.hdk_refs enable row level security; alter table public.hdk_refs force row level security;
revoke all on public.hdk_refs from public, anon, authenticated, service_role;
grant select, insert, update on public.hdk_refs to service_role;
create trigger hdk_refs_guard before update or delete on public.hdk_refs for each row execute function private.hdk_ref_guard();
create trigger hdk_refs_nt before truncate on public.hdk_refs for each statement execute function private.hdk_no_truncate();
create index hdk_ratings_tenant_ix on public.hdk_ratings (tenant_id);
alter table public.hdk_ratings enable row level security; alter table public.hdk_ratings force row level security;
revoke all on public.hdk_ratings from public, anon, authenticated, service_role;
grant select, insert on public.hdk_ratings to service_role;
create trigger hdk_ratings_ro before update or delete on public.hdk_ratings for each row execute function private.hdk_immutable();
create trigger hdk_ratings_nt before truncate on public.hdk_ratings for each statement execute function private.hdk_no_truncate();
create index hdk_articles_tenant_ix on public.hdk_articles (tenant_id);
alter table public.hdk_articles enable row level security; alter table public.hdk_articles force row level security;
revoke all on public.hdk_articles from public, anon, authenticated, service_role;
grant select, insert, update on public.hdk_articles to service_role;
create trigger hdk_articles_guard before update or delete on public.hdk_articles for each row execute function private.hdk_article_guard();
create trigger hdk_articles_nt before truncate on public.hdk_articles for each statement execute function private.hdk_no_truncate();
create index hdk_article_versions_tenant_ix on public.hdk_article_versions (tenant_id);
alter table public.hdk_article_versions enable row level security; alter table public.hdk_article_versions force row level security;
revoke all on public.hdk_article_versions from public, anon, authenticated, service_role;
grant select, insert on public.hdk_article_versions to service_role;
create trigger hdk_article_versions_ro before update or delete on public.hdk_article_versions for each row execute function private.hdk_immutable();
create trigger hdk_article_versions_nt before truncate on public.hdk_article_versions for each statement execute function private.hdk_no_truncate();
create index hdk_article_docs_tenant_ix on public.hdk_article_docs (tenant_id);
alter table public.hdk_article_docs enable row level security; alter table public.hdk_article_docs force row level security;
revoke all on public.hdk_article_docs from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_article_docs to service_role;
create index hdk_article_feedback_tenant_ix on public.hdk_article_feedback (tenant_id);
alter table public.hdk_article_feedback enable row level security; alter table public.hdk_article_feedback force row level security;
revoke all on public.hdk_article_feedback from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.hdk_article_feedback to service_role;

-- ===========================================================================
-- Duties (given only by a principal or super admin; nothing is automatic)
-- ===========================================================================
create function public.hdk_duty_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.hdk_duties;
begin
  if not private.hdk_is_admin(p_tenant_id, p_actor_id) or not private.hdk_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_user_id = p_actor_id and p_role in ('helpdesk_admin', 'service_manager', 'campus_manager', 'document_reviewer') then return private.hdk_denied(p_tenant_id, p_actor_id, p_campus_id, 'self_grant'); end if;
  if not private.hdk_staff(p_tenant_id, p_user_id) or not exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.user_id = p_user_id and s.status = 'active') then
    raise exception 'only active school staff can hold a helpdesk duty' using errcode = '22023'; end if;
  perform private.hdk_campus_ok(p_tenant_id, p_campus_id);
  if p_role in ('helpdesk_admin', 'service_manager', 'auditor') and p_campus_id is not null then raise exception 'that duty is school-wide' using errcode = '22023'; end if;
  insert into public.hdk_duties (tenant_id, user_id, role, campus_id, granted_by) values (p_tenant_id, p_user_id, p_role, p_campus_id, p_actor_id) returning * into d;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'duty.granted', p_campus_id, 'hdk_duty', d.id, jsonb_build_object('role', p_role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.hdk_duty_end_v1(p_tenant_id uuid, p_actor_id uuid, p_duty_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.hdk_duties;
begin
  select * into d from public.hdk_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if not private.hdk_is_admin(p_tenant_id, p_actor_id) or not private.hdk_covers(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'ended' then raise exception 'the duty has already ended' using errcode = 'P0409'; end if;
  update public.hdk_duties set status = 'ended', ended_by = p_actor_id, ended_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'duty.ended', d.campus_id, 'hdk_duty', d.id, jsonb_build_object('role', d.role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.hdk_duty_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.hdk_is_admin(p_tenant_id, p_actor_id) or private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'auditor'])) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) - 'tenant_id' order by d.created_at desc) from public.hdk_duties d where d.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.hdk_my_duties_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('requester_kind', private.hdk_req_kind(p_tenant_id, p_actor_id),
    'duties', coalesce((select jsonb_agg(jsonb_build_object('role', d.role, 'campus_id', d.campus_id)) from public.hdk_duties d where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.status = 'active' and private.hdk_staff(p_tenant_id, p_actor_id)), '[]'::jsonb),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('team_id', m.team_id, 'role', m.role, 'available', m.available)) from public.hdk_team_members m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active'), '[]'::jsonb))
$$;

-- ===========================================================================
-- Categories
-- ===========================================================================
create function public.hdk_category_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.hdk_categories; v_parent public.hdk_categories;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'catalogue');
  if nullif(p->>'parent_id', '') is not null then
    select * into v_parent from public.hdk_categories where tenant_id = p_tenant_id and id = (p->>'parent_id')::uuid;
    if not found then raise exception 'parent category not found' using errcode = 'P0404'; end if;
    if v_parent.parent_id is not null then raise exception 'categories have one level of sub-categories' using errcode = '22023'; end if;
    if v_parent.family <> p->>'family' then raise exception 'a sub-category stays in its parent family' using errcode = '22023'; end if;
  end if;
  insert into public.hdk_categories (tenant_id, code, name, family, parent_id, created_by) values (p_tenant_id, p->>'code', private.hdk_txt(p->>'name'), p->>'family', nullif(p->>'parent_id', '')::uuid, p_actor_id) returning * into c;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'category.created', null, 'hdk_category', c.id);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.hdk_category_update_v1(p_tenant_id uuid, p_actor_id uuid, p_category_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.hdk_categories;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'catalogue');
  select * into c from public.hdk_categories where tenant_id = p_tenant_id and id = p_category_id for update;
  if not found then raise exception 'category not found' using errcode = 'P0404'; end if;
  update public.hdk_categories set name = coalesce(private.hdk_txt(p->>'name'), name), status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'category.updated', null, 'hdk_category', c.id);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.hdk_categories_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if private.hdk_req_kind(p_tenant_id, p_actor_id) is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'family', c.family, 'parent_id', c.parent_id, 'status', c.status) order by c.family, c.name) from public.hdk_categories c where c.tenant_id = p_tenant_id and c.status = 'active'), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Operating calendars and SLA policies
-- ===========================================================================
create function private.hdk_holidays_set(p_tenant uuid, p_cal uuid, p_list jsonb) returns void language plpgsql volatile security definer set search_path = '' as $$
declare h jsonb;
begin
  if p_list is null then return; end if;
  if jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) > 120 then raise exception 'holidays must be a list of at most 120 days' using errcode = '22023'; end if;
  delete from public.hdk_holidays where tenant_id = p_tenant and calendar_id = p_cal;
  for h in select * from jsonb_array_elements(p_list) loop
    insert into public.hdk_holidays (tenant_id, calendar_id, day, label) values (p_tenant, p_cal, (h->>'day')::date, private.hdk_txt(h->>'label'));
  end loop;
end $$;
create function public.hdk_calendar_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.hdk_calendars;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'sla');
  perform private.hdk_campus_ok(p_tenant_id, nullif(p->>'campus_id', '')::uuid);
  insert into public.hdk_calendars (tenant_id, name, campus_id, work_days, start_min, end_min, is_default, created_by)
  values (p_tenant_id, private.hdk_txt(p->>'name'), nullif(p->>'campus_id', '')::uuid, case when p ? 'work_days' then array(select jsonb_array_elements_text(p->'work_days'))::int[] else '{1,2,3,4,5,6}'::int[] end, coalesce((p->>'start_min')::int, 540), coalesce((p->>'end_min')::int, 1020), coalesce((p->>'is_default')::boolean, false), p_actor_id) returning * into c;
  perform private.hdk_holidays_set(p_tenant_id, c.id, p->'holidays');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'calendar.created', c.campus_id, 'hdk_calendar', c.id);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.hdk_calendar_update_v1(p_tenant_id uuid, p_actor_id uuid, p_calendar_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.hdk_calendars;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'sla');
  select * into c from public.hdk_calendars where tenant_id = p_tenant_id and id = p_calendar_id for update;
  if not found then raise exception 'calendar not found' using errcode = 'P0404'; end if;
  -- Only future clocks use the new hours: running tickets keep the due times already set unless a manager recalculates them.
  update public.hdk_calendars set name = coalesce(private.hdk_txt(p->>'name'), name), work_days = case when p ? 'work_days' then array(select jsonb_array_elements_text(p->'work_days'))::int[] else work_days end,
    start_min = coalesce((p->>'start_min')::int, start_min), end_min = coalesce((p->>'end_min')::int, end_min), status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.hdk_holidays_set(p_tenant_id, c.id, p->'holidays');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'calendar.updated', c.campus_id, 'hdk_calendar', c.id);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.hdk_calendars_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' || jsonb_build_object('holidays', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'label', h.label) order by h.day) from public.hdk_holidays h where h.calendar_id = c.id), '[]'::jsonb)) order by c.name)
    from public.hdk_calendars c where c.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function private.hdk_targets_set(p_tenant uuid, p_policy uuid, p_list jsonb) returns void language plpgsql volatile security definer set search_path = '' as $$
declare x jsonb;
begin
  if p_list is null then return; end if;
  if jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) not between 1 and 4 then raise exception 'give one to four priority targets' using errcode = '22023'; end if;
  delete from public.hdk_sla_targets where tenant_id = p_tenant and policy_id = p_policy;
  for x in select * from jsonb_array_elements(p_list) loop
    insert into public.hdk_sla_targets (tenant_id, policy_id, priority, first_response_min, resolution_min, at_risk_pct) values (p_tenant, p_policy, x->>'priority', (x->>'first_response_min')::int, (x->>'resolution_min')::int, coalesce((x->>'at_risk_pct')::int, 80));
  end loop;
end $$;
create function public.hdk_sla_policy_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hdk_sla_policies;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'sla');
  if nullif(p->>'calendar_id', '') is not null and not exists (select 1 from public.hdk_calendars c where c.tenant_id = p_tenant_id and c.id = (p->>'calendar_id')::uuid) then raise exception 'calendar not found' using errcode = 'P0404'; end if;
  insert into public.hdk_sla_policies (tenant_id, name, calendar_id, pause_third_party, created_by) values (p_tenant_id, private.hdk_txt(p->>'name'), nullif(p->>'calendar_id', '')::uuid, coalesce((p->>'pause_third_party')::boolean, false), p_actor_id) returning * into s;
  perform private.hdk_targets_set(p_tenant_id, s.id, p->'targets');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'sla_policy.created', null, 'hdk_sla_policy', s.id);
  return to_jsonb(s) - 'tenant_id' || jsonb_build_object('targets', coalesce((select jsonb_agg(jsonb_build_object('priority', g.priority, 'first_response_min', g.first_response_min, 'resolution_min', g.resolution_min, 'at_risk_pct', g.at_risk_pct)) from public.hdk_sla_targets g where g.policy_id = s.id), '[]'::jsonb));
end $$;
-- A policy change applies to tickets created afterwards. Running tickets keep their own snapshot (see hdk_sla_recalc_v1).
create function public.hdk_sla_policy_update_v1(p_tenant_id uuid, p_actor_id uuid, p_policy_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hdk_sla_policies;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'sla');
  select * into s from public.hdk_sla_policies where tenant_id = p_tenant_id and id = p_policy_id for update;
  if not found then raise exception 'policy not found' using errcode = 'P0404'; end if;
  if nullif(p->>'calendar_id', '') is not null and not exists (select 1 from public.hdk_calendars c where c.tenant_id = p_tenant_id and c.id = (p->>'calendar_id')::uuid) then raise exception 'calendar not found' using errcode = 'P0404'; end if;
  update public.hdk_sla_policies set name = coalesce(private.hdk_txt(p->>'name'), name), calendar_id = case when p ? 'calendar_id' then nullif(p->>'calendar_id', '')::uuid else calendar_id end,
    pause_third_party = coalesce((p->>'pause_third_party')::boolean, pause_third_party), status = coalesce(p->>'status', status), version = version + 1 where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.hdk_targets_set(p_tenant_id, s.id, p->'targets');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'sla_policy.updated', null, 'hdk_sla_policy', s.id, jsonb_build_object('version', s.version));
  return to_jsonb(s) - 'tenant_id' || jsonb_build_object('targets', coalesce((select jsonb_agg(jsonb_build_object('priority', g.priority, 'first_response_min', g.first_response_min, 'resolution_min', g.resolution_min, 'at_risk_pct', g.at_risk_pct)) from public.hdk_sla_targets g where g.policy_id = s.id), '[]'::jsonb));
end $$;
create function public.hdk_sla_policies_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' || jsonb_build_object('targets', coalesce((select jsonb_agg(jsonb_build_object('priority', g.priority, 'first_response_min', g.first_response_min, 'resolution_min', g.resolution_min, 'at_risk_pct', g.at_risk_pct) order by g.priority) from public.hdk_sla_targets g where g.policy_id = s.id), '[]'::jsonb)) order by s.name)
    from public.hdk_sla_policies s where s.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Teams, members, queues
-- ===========================================================================
create function public.hdk_team_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_teams; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, v_campus, 'team');
  if v_campus is null and not private.hdk_can(p_tenant_id, p_actor_id, null, 'catalogue') then raise exception 'a school-level team needs a school-wide duty' using errcode = '42501'; end if;
  perform private.hdk_campus_ok(p_tenant_id, v_campus);
  insert into public.hdk_teams (tenant_id, name, department, campus_id, created_by) values (p_tenant_id, private.hdk_txt(p->>'name'), nullif(p->>'department', ''), v_campus, p_actor_id) returning * into t;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'team.created', v_campus, 'hdk_team', t.id);
  return to_jsonb(t) - 'tenant_id';
end $$;
create function public.hdk_team_update_v1(p_tenant_id uuid, p_actor_id uuid, p_team_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_teams;
begin
  select * into t from public.hdk_teams where tenant_id = p_tenant_id and id = p_team_id for update;
  if not found then raise exception 'team not found' using errcode = 'P0404'; end if;
  perform private.hdk_need(p_tenant_id, p_actor_id, t.campus_id, 'team');
  update public.hdk_teams set name = coalesce(private.hdk_txt(p->>'name'), name), department = case when p ? 'department' then nullif(p->>'department', '') else department end, status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = t.id returning * into t;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'team.updated', t.campus_id, 'hdk_team', t.id);
  return to_jsonb(t) - 'tenant_id';
end $$;
create function public.hdk_teams_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(t) - 'tenant_id' || jsonb_build_object('members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'available', m.available,
      'open_tickets', (select count(*) from public.hdk_tickets k where k.tenant_id = t.tenant_id and k.assigned_to = m.user_id and k.status in ('assigned', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'reopened')))) from public.hdk_team_members m where m.team_id = t.id and m.status = 'active'), '[]'::jsonb)) order by t.name)
    from public.hdk_teams t where t.tenant_id = p_tenant_id and (t.campus_id is null or private.hdk_covers(p_tenant_id, p_actor_id, t.campus_id))), '[]'::jsonb);
end $$;
create function public.hdk_team_member_set_v1(p_tenant_id uuid, p_actor_id uuid, p_team_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_teams; m public.hdk_team_members; v_user uuid := (p->>'user_id')::uuid; v_remove boolean := coalesce((p->>'remove')::boolean, false); v_lead boolean;
begin
  select * into t from public.hdk_teams where tenant_id = p_tenant_id and id = p_team_id for update;
  if not found then raise exception 'team not found' using errcode = 'P0404'; end if;
  v_lead := exists (select 1 from public.hdk_team_members x where x.tenant_id = p_tenant_id and x.team_id = t.id and x.user_id = p_actor_id and x.status = 'active' and x.role = 'lead') and private.hdk_duty_any(p_tenant_id, p_actor_id, array['queue_manager']);
  if not (coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'team'), false) and (v_lead or private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager']))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_remove then
    update public.hdk_team_members set status = 'ended', ended_at = now() where tenant_id = p_tenant_id and team_id = t.id and user_id = v_user and status = 'active' returning * into m;
    if not found then raise exception 'that person is not a member' using errcode = 'P0404'; end if;
    perform private.hdk_log(p_tenant_id, p_actor_id, 'team.member_removed', t.campus_id, 'hdk_team', t.id, jsonb_build_object('user', v_user));
    return to_jsonb(m) - 'tenant_id';
  end if;
  perform private.hdk_agent_ok(p_tenant_id, v_user, t.campus_id);
  if t.campus_id is not null and not private.hdk_covers(p_tenant_id, v_user, t.campus_id) then raise exception 'that person cannot work at this campus' using errcode = '22023'; end if;
  select * into m from public.hdk_team_members where tenant_id = p_tenant_id and team_id = t.id and user_id = v_user and status = 'active' for update;
  if found then update public.hdk_team_members set role = coalesce(p->>'role', role) where id = m.id returning * into m;
  else insert into public.hdk_team_members (tenant_id, team_id, user_id, role, added_by) values (p_tenant_id, t.id, v_user, coalesce(p->>'role', 'member'), p_actor_id) returning * into m; end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'team.member_set', t.campus_id, 'hdk_team', t.id, jsonb_build_object('user', v_user, 'role', m.role));
  return to_jsonb(m) - 'tenant_id';
end $$;
create function public.hdk_availability_v1(p_tenant_id uuid, p_actor_id uuid, p_available boolean) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare n integer;
begin
  update public.hdk_team_members set available = p_available where tenant_id = p_tenant_id and user_id = p_actor_id and status = 'active';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'you are not a member of any team' using errcode = 'P0404'; end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'agent.availability', null, 'hdk_team_member', null, jsonb_build_object('available', p_available));
  return jsonb_build_object('available', p_available, 'teams', n);
end $$;
create function public.hdk_queue_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare q public.hdk_queues; t public.hdk_teams; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  select * into t from public.hdk_teams where tenant_id = p_tenant_id and id = (p->>'team_id')::uuid;
  if not found then raise exception 'team not found' using errcode = 'P0404'; end if;
  perform private.hdk_need(p_tenant_id, p_actor_id, coalesce(v_campus, t.campus_id), 'team');
  if v_campus is null and not private.hdk_can(p_tenant_id, p_actor_id, null, 'catalogue') then raise exception 'a school-level queue needs a school-wide duty' using errcode = '42501'; end if;
  if t.campus_id is not null and v_campus is distinct from t.campus_id then raise exception 'a campus team serves only its own campus queue' using errcode = '22023'; end if;
  perform private.hdk_campus_ok(p_tenant_id, v_campus);
  insert into public.hdk_queues (tenant_id, name, team_id, campus_id, assign_mode, max_open_per_agent, created_by) values (p_tenant_id, private.hdk_txt(p->>'name'), t.id, v_campus, coalesce(p->>'assign_mode', 'manual'), (p->>'max_open_per_agent')::int, p_actor_id) returning * into q;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'queue.created', v_campus, 'hdk_queue', q.id);
  return to_jsonb(q) - 'tenant_id';
end $$;
create function public.hdk_queue_update_v1(p_tenant_id uuid, p_actor_id uuid, p_queue_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare q public.hdk_queues;
begin
  select * into q from public.hdk_queues where tenant_id = p_tenant_id and id = p_queue_id for update;
  if not found then raise exception 'queue not found' using errcode = 'P0404'; end if;
  perform private.hdk_need(p_tenant_id, p_actor_id, q.campus_id, 'team');
  if q.campus_id is null and not private.hdk_can(p_tenant_id, p_actor_id, null, 'catalogue') then raise exception 'a school-level queue needs a school-wide duty' using errcode = '42501'; end if;
  update public.hdk_queues set name = coalesce(private.hdk_txt(p->>'name'), name), assign_mode = coalesce(p->>'assign_mode', assign_mode),
    max_open_per_agent = case when p ? 'max_open_per_agent' then (p->>'max_open_per_agent')::int else max_open_per_agent end, status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = q.id returning * into q;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'queue.updated', q.campus_id, 'hdk_queue', q.id);
  return to_jsonb(q) - 'tenant_id';
end $$;
create function public.hdk_queues_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) - 'tenant_id' || jsonb_build_object('open', (select count(*) from public.hdk_tickets k where k.tenant_id = q.tenant_id and k.queue_id = q.id and k.status not in ('resolved', 'closed', 'cancelled')),
      'unassigned', (select count(*) from public.hdk_tickets k where k.tenant_id = q.tenant_id and k.queue_id = q.id and k.assigned_to is null and k.status not in ('resolved', 'closed', 'cancelled'))) order by q.name)
    from public.hdk_queues q where q.tenant_id = p_tenant_id and (q.campus_id is null or private.hdk_covers(p_tenant_id, p_actor_id, q.campus_id))), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Service catalogue. A request form is data (a short list of typed fields), never code.
-- ===========================================================================
create function private.hdk_form_ok(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
declare f jsonb; k text; seen text[] := '{}'; o jsonb; key_name text;
begin
  if p is null then return; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 30 then raise exception 'a request form is a list of at most 30 fields' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(f) <> 'object' then raise exception 'each form field is an object' using errcode = '22023'; end if;
    for k in select jsonb_object_keys(f) loop
      if k not in ('key', 'label', 'type', 'required', 'options', 'max_length', 'min', 'max', 'help') then raise exception 'unknown form field property %', k using errcode = '22023'; end if;
    end loop;
    key_name := f->>'key';
    if key_name is null or key_name !~ '^[a-z][a-z0-9_]{0,39}$' or key_name = any (seen) then raise exception 'each form field needs a unique lowercase key' using errcode = '22023'; end if;
    seen := seen || key_name;
    if coalesce(f->>'label', '') = '' or char_length(f->>'label') > 100 then raise exception 'each form field needs a label' using errcode = '22023'; end if;
    if coalesce(f->>'type', '') not in ('text', 'longtext', 'number', 'date', 'select', 'boolean') then raise exception 'unsupported form field type' using errcode = '22023'; end if;
    if f->>'type' = 'select' then
      if jsonb_typeof(f->'options') <> 'array' or jsonb_array_length(f->'options') not between 2 and 20 then raise exception 'a select field needs 2 to 20 options' using errcode = '22023'; end if;
      for o in select * from jsonb_array_elements(f->'options') loop if jsonb_typeof(o) <> 'string' or char_length(o #>> '{}') > 60 then raise exception 'options are short texts' using errcode = '22023'; end if; end loop;
    elsif f ? 'options' then raise exception 'only a select field has options' using errcode = '22023'; end if;
    if f ? 'required' and jsonb_typeof(f->'required') <> 'boolean' then raise exception 'required is true or false' using errcode = '22023'; end if;
  end loop;
end $$;
-- Check a request's answers against its form and return the cleaned object.
create function private.hdk_form_data(p_schema jsonb, p_data jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare f jsonb; v jsonb; out jsonb := '{}'::jsonb; k text; known text[] := '{}'; t text; n numeric;
begin
  p_data := coalesce(p_data, '{}'::jsonb);
  if jsonb_typeof(p_data) <> 'object' then raise exception 'answers must be an object' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_schema, '[]'::jsonb)) loop
    k := f->>'key'; t := f->>'type'; known := known || k; v := p_data->k;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb then
      if coalesce((f->>'required')::boolean, false) then raise exception 'please answer: %', f->>'label' using errcode = '22023'; end if;
      continue;
    end if;
    if t in ('text', 'longtext') then
      if jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > coalesce((f->>'max_length')::int, case when t = 'text' then 200 else 2000 end) then raise exception '% is too long or not text', f->>'label' using errcode = '22023'; end if;
      out := out || jsonb_build_object(k, private.hdk_txt(v #>> '{}'));
    elsif t = 'number' then
      if jsonb_typeof(v) <> 'number' then raise exception '% must be a number', f->>'label' using errcode = '22023'; end if;
      n := (v #>> '{}')::numeric;
      if (f ? 'min' and n < (f->>'min')::numeric) or (f ? 'max' and n > (f->>'max')::numeric) then raise exception '% is out of range', f->>'label' using errcode = '22023'; end if;
      out := out || jsonb_build_object(k, v);
    elsif t = 'date' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '% must be a date', f->>'label' using errcode = '22023'; end if;
      perform (v #>> '{}')::date; out := out || jsonb_build_object(k, v);
    elsif t = 'boolean' then
      if jsonb_typeof(v) <> 'boolean' then raise exception '% must be yes or no', f->>'label' using errcode = '22023'; end if;
      out := out || jsonb_build_object(k, v);
    elsif t = 'select' then
      if jsonb_typeof(v) <> 'string' or not (f->'options') @> jsonb_build_array(v) then raise exception '% is not one of the choices', f->>'label' using errcode = '22023'; end if;
      out := out || jsonb_build_object(k, v);
    end if;
  end loop;
  for k in select jsonb_object_keys(p_data) loop if k <> all (known) then raise exception 'unknown answer %', k using errcode = '22023'; end if; end loop;
  return out;
end $$;
create function private.hdk_service_campuses_set(p_tenant uuid, p_service uuid, p_list jsonb) returns void language plpgsql volatile security definer set search_path = '' as $$
declare c text;
begin
  if p_list is null then return; end if;
  if jsonb_typeof(p_list) <> 'array' then raise exception 'campuses must be a list' using errcode = '22023'; end if;
  delete from public.hdk_service_campuses where tenant_id = p_tenant and service_id = p_service;
  for c in select * from jsonb_array_elements_text(p_list) loop
    perform private.hdk_campus_ok(p_tenant, c::uuid);
    insert into public.hdk_service_campuses (tenant_id, service_id, campus_id) values (p_tenant, p_service, c::uuid);
  end loop;
end $$;
create function private.hdk_sj(s public.hdk_services, p_full boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'description', s.description, 'category_id', s.category_id, 'required_info', s.required_info, 'default_priority', s.default_priority,
    'approval_required', s.approval_required, 'eligible', s.eligible, 'form_schema', s.form_schema, 'campus_ids', coalesce((select jsonb_agg(c.campus_id) from public.hdk_service_campuses c where c.service_id = s.id), '[]'::jsonb), 'status', s.status, 'version', s.version)
  || case when p_full then jsonb_build_object('department', s.department, 'queue_id', s.queue_id, 'sla_policy_id', s.sla_policy_id, 'visible', s.visible) else '{}'::jsonb end
$$;
create function public.hdk_service_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hdk_services;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'catalogue');
  perform private.hdk_form_ok(p->'form_schema');
  if not exists (select 1 from public.hdk_categories c where c.tenant_id = p_tenant_id and c.id = (p->>'category_id')::uuid and c.status = 'active') then raise exception 'category not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.hdk_queues q where q.tenant_id = p_tenant_id and q.id = (p->>'queue_id')::uuid and q.status = 'active') then raise exception 'queue not found' using errcode = 'P0404'; end if;
  insert into public.hdk_services (tenant_id, code, name, description, category_id, department, queue_id, form_schema, required_info, default_priority, sla_policy_id, approval_required, eligible, visible, created_by)
  values (p_tenant_id, p->>'code', private.hdk_txt(p->>'name'), private.hdk_txt(p->>'description'), (p->>'category_id')::uuid, nullif(p->>'department', ''), (p->>'queue_id')::uuid, coalesce(p->'form_schema', '[]'::jsonb), private.hdk_txt(p->>'required_info'),
    coalesce(p->>'default_priority', 'normal'), nullif(p->>'sla_policy_id', '')::uuid, coalesce((p->>'approval_required')::boolean, false), case when p ? 'eligible' then array(select jsonb_array_elements_text(p->'eligible')) else '{staff}'::text[] end, coalesce((p->>'visible')::boolean, true), p_actor_id) returning * into s;
  perform private.hdk_service_campuses_set(p_tenant_id, s.id, p->'campus_ids');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'service.created', null, 'hdk_service', s.id);
  return private.hdk_sj(s, true);
end $$;
create function public.hdk_service_update_v1(p_tenant_id uuid, p_actor_id uuid, p_service_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hdk_services;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'catalogue');
  select * into s from public.hdk_services where tenant_id = p_tenant_id and id = p_service_id for update;
  if not found then raise exception 'service not found' using errcode = 'P0404'; end if;
  if p ? 'expected_version' and (p->>'expected_version')::int <> s.version then raise exception 'the service changed; reload it' using errcode = 'P0409'; end if;
  perform private.hdk_form_ok(p->'form_schema');
  if nullif(p->>'queue_id', '') is not null and not exists (select 1 from public.hdk_queues q where q.tenant_id = p_tenant_id and q.id = (p->>'queue_id')::uuid and q.status = 'active') then raise exception 'queue not found' using errcode = 'P0404'; end if;
  update public.hdk_services set name = coalesce(private.hdk_txt(p->>'name'), name), description = case when p ? 'description' then private.hdk_txt(p->>'description') else description end,
    department = case when p ? 'department' then nullif(p->>'department', '') else department end, queue_id = coalesce(nullif(p->>'queue_id', '')::uuid, queue_id), form_schema = coalesce(p->'form_schema', form_schema),
    required_info = case when p ? 'required_info' then private.hdk_txt(p->>'required_info') else required_info end, default_priority = coalesce(p->>'default_priority', default_priority),
    sla_policy_id = case when p ? 'sla_policy_id' then nullif(p->>'sla_policy_id', '')::uuid else sla_policy_id end, approval_required = coalesce((p->>'approval_required')::boolean, approval_required),
    eligible = case when p ? 'eligible' then array(select jsonb_array_elements_text(p->'eligible')) else eligible end, visible = coalesce((p->>'visible')::boolean, visible), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.hdk_service_campuses_set(p_tenant_id, s.id, p->'campus_ids');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'service.updated', null, 'hdk_service', s.id, jsonb_build_object('version', s.version));
  return private.hdk_sj(s, true);
end $$;
create function public.hdk_service_retire_v1(p_tenant_id uuid, p_actor_id uuid, p_service_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.hdk_services;
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'catalogue');
  update public.hdk_services set status = 'retired', visible = false, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = p_service_id and status = 'active' returning * into s;
  if not found then raise exception 'service not found or already retired' using errcode = 'P0404'; end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'service.retired', null, 'hdk_service', s.id);
  return private.hdk_sj(s, true);
end $$;
-- Managers see every service; everyone else sees only active, visible services open to their kind of requester at the chosen campus.
create function public.hdk_services_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_kind text := private.hdk_req_kind(p_tenant_id, p_actor_id); v_mgr boolean := private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager']); v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if v_kind is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.hdk_sj(s, v_mgr) order by s.name) from public.hdk_services s where s.tenant_id = p_tenant_id
    and (v_mgr or (s.status = 'active' and s.visible and v_kind = any (s.eligible) and (not exists (select 1 from public.hdk_service_campuses c where c.service_id = s.id) or v_campus is null or exists (select 1 from public.hdk_service_campuses c where c.service_id = s.id and c.campus_id = v_campus))))
    and (nullif(p->>'category_id', '') is null or s.category_id = (p->>'category_id')::uuid) and (nullif(p->>'q', '') is null or s.name ilike '%' || (p->>'q') || '%')), '[]'::jsonb);
end $$;
create function public.hdk_service_get_v1(p_tenant_id uuid, p_actor_id uuid, p_service_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.hdk_services; v_kind text := private.hdk_req_kind(p_tenant_id, p_actor_id); v_mgr boolean := private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager']);
begin
  select * into s from public.hdk_services where tenant_id = p_tenant_id and id = p_service_id;
  if v_kind is null or not found or not (v_mgr or (s.status = 'active' and s.visible and v_kind = any (s.eligible))) then raise exception 'service not found' using errcode = 'P0404'; end if;
  return private.hdk_sj(s, v_mgr);
end $$;

-- ===========================================================================
-- Ticket machinery
-- ===========================================================================
create function private.hdk_open_count(p_tenant uuid, p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.hdk_tickets k where k.tenant_id = p_tenant and k.assigned_to = p_user and k.status in ('assigned', 'in_progress', 'awaiting_requester', 'awaiting_third_party', 'reopened')
$$;
-- The next available agent of a queue: on duty at the campus, marked available, under the queue's cap, fewest open tickets first.
create function private.hdk_pick(p_tenant uuid, p_queue uuid, p_campus uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.hdk_queues q join public.hdk_team_members m on m.tenant_id = q.tenant_id and m.team_id = q.team_id
  where q.tenant_id = p_tenant and q.id = p_queue and m.status = 'active' and m.available and private.hdk_can(p_tenant, m.user_id, p_campus, 'work')
    and (q.max_open_per_agent is null or private.hdk_open_count(p_tenant, m.user_id) < q.max_open_per_agent)
  order by private.hdk_open_count(p_tenant, m.user_id), m.user_id limit 1
$$;
create function private.hdk_tick(p_tenant uuid, p_type text, t public.hdk_tickets) returns void language sql volatile security definer set search_path = '' as $$
  select private.hdk_emit(p_tenant, p_type, t.id, p_type || ':' || t.id::text || ':' || t.version::text)
$$;
-- Move a ticket along its lifecycle (the trigger also refuses an illegal step), pausing or resuming the SLA clock as the status requires.
create function private.hdk_move(p_tenant uuid, p_actor uuid, t public.hdk_tickets, p_to text, p_vis text default 'requester') returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare v_from text := t.status; v_has boolean := t.sla_snapshot ? 'targets'; v_pause boolean; v_min integer;
begin
  v_pause := v_has and (p_to = 'awaiting_requester' or (p_to = 'awaiting_third_party' and coalesce((t.sla_snapshot->>'pause_third_party')::boolean, false)));
  if v_pause and t.sla_paused_at is null then
    update public.hdk_tickets set status = p_to, status_changed_at = now(), sla_paused_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant and id = t.id returning * into t;
    insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, actor_user_id, meta) values (p_tenant, t.id, 'paused', t.res_due, t.res_due, p_actor, jsonb_build_object('status', p_to, 'cycle', t.reopen_count::text));
  elsif not v_pause and t.sla_paused_at is not null then
    v_min := private.hdk_cal_between(p_tenant, t.sla_calendar_id, t.sla_paused_at, now());
    update public.hdk_tickets set status = p_to, status_changed_at = now(), sla_paused_at = null, sla_paused_min = sla_paused_min + v_min, version = version + 1, updated_at = now() where tenant_id = p_tenant and id = t.id returning * into t;
    t := private.hdk_sla_apply(p_tenant, t, p_actor, 'resumed', null);
  else
    update public.hdk_tickets set status = p_to, status_changed_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant and id = t.id returning * into t;
  end if;
  perform private.hdk_ev(p_tenant, t.id, 'status', p_actor, p_vis, v_from, p_to);
  return t;
end $$;
create function private.hdk_first_response(p_tenant uuid, t public.hdk_tickets, p_actor uuid) returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare v_r text;
begin
  if t.first_response_at is not null then return t; end if;
  v_r := case when t.fr_due is null then null when now() <= t.fr_due then 'met' else 'breached' end;
  update public.hdk_tickets set first_response_at = now(), fr_result = v_r where tenant_id = p_tenant and id = t.id returning * into t;
  if v_r is not null then
    insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, actor_user_id, meta) values (p_tenant, t.id, case when v_r = 'met' then 'met_first_response' else 'breached_first_response' end, t.fr_due, t.fr_due, p_actor, jsonb_build_object('cycle', t.reopen_count::text)) on conflict do nothing;
  end if;
  return t;
end $$;
-- Someone doing the work on this ticket: on staff side with a working duty, and either the assignee, or the queue's member for an unassigned ticket, or an assigner.
create function private.hdk_worker(p_tenant uuid, p_user uuid, p_id uuid) returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant, p_user, p_id, true);
  if private.hdk_t_side(p_tenant, p_user, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'work'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (t.assigned_to = p_user or coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'assign'), false) or (t.assigned_to is null and private.hdk_member(p_tenant, p_user, t.queue_id))) then raise exception 'this ticket is assigned to someone else' using errcode = '42501'; end if;
  return t;
end $$;
create function private.hdk_ver(t public.hdk_tickets, p_expected integer) returns void language plpgsql immutable set search_path = '' as $$
begin if p_expected is null or p_expected <> t.version then raise exception 'the ticket changed; reload it' using errcode = 'P0409'; end if; end $$;
create function private.hdk_final(t public.hdk_tickets) returns boolean language sql immutable set search_path = '' as $$ select t.status in ('closed', 'cancelled') $$;
create function private.hdk_assign_to(p_tenant uuid, p_actor uuid, t public.hdk_tickets, p_to uuid, p_mode text, p_reason text) returns public.hdk_tickets language plpgsql volatile security definer set search_path = '' as $$
declare v_old uuid := t.assigned_to; v_next text;
begin
  v_next := case when t.status in ('submitted', 'acknowledged', 'triaged', 'in_progress', 'reopened') then 'assigned' else t.status end;
  if v_next <> t.status then t := private.hdk_move(p_tenant, p_actor, t, v_next); end if;
  update public.hdk_tickets set assigned_to = p_to, assigned_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant and id = t.id returning * into t;
  insert into public.hdk_assignments (tenant_id, ticket_id, from_user, to_user, from_queue, to_queue, actor_user_id, reason, mode) values (p_tenant, t.id, v_old, p_to, t.queue_id, t.queue_id, p_actor, p_reason, p_mode);
  perform private.hdk_ev(p_tenant, t.id, 'assigned', p_actor, 'internal', v_old::text, p_to::text);
  if p_to is distinct from p_actor then perform private.hdk_note(p_tenant, p_to, 'A helpdesk ticket was assigned to you'); end if;
  perform private.hdk_tick(p_tenant, 'helpdesk.ticket.assigned', t);
  return t;
end $$;

-- ===========================================================================
-- Create
-- ===========================================================================
create function public.hdk_ticket_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_idempotency_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; s public.hdk_services; q public.hdk_queues; v_kind text := private.hdk_req_kind(p_tenant_id, p_actor_id); v_campus uuid := nullif(p->>'campus_id', '')::uuid;
  v_req uuid := coalesce(nullif(p->>'requester_user_id', '')::uuid, p_actor_id); v_req_kind text; v_agent boolean; v_cat uuid; v_form jsonb := '{}'::jsonb; v_prio text; v_source text; v_queue uuid; v_pick uuid;
  v_student uuid := nullif(p->>'affected_student_id', '')::uuid; v_status text; v_snap jsonb := '{}'::jsonb; v_cal uuid; v_policy uuid; v_subject text; v_desc text;
begin
  perform private.hdk_idem(p_idempotency_key);
  perform pg_advisory_xact_lock(hashtext('hdk_idem:' || p_tenant_id::text || p_idempotency_key));
  select * into t from public.hdk_tickets where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if private.hdk_t_side(p_tenant_id, p_actor_id, t) is null then raise exception 'idempotency key already used' using errcode = '23505'; end if;
    return private.hdk_tj(p_tenant_id, p_actor_id, t);
  end if;
  if v_kind is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_campus is null then raise exception 'name the campus' using errcode = '22023'; end if;
  perform private.hdk_campus_ok(p_tenant_id, v_campus);
  v_agent := coalesce(private.hdk_can(p_tenant_id, p_actor_id, v_campus, 'on_behalf'), false);
  v_req_kind := v_kind;
  if v_req <> p_actor_id then
    if not v_agent then raise exception 'only helpdesk agents raise a ticket for someone else' using errcode = '42501'; end if;
    v_req_kind := private.hdk_req_kind(p_tenant_id, v_req);
    if v_req_kind is null then raise exception 'that person is not an active member of the school' using errcode = '22023'; end if;
  end if;
  if v_req_kind = 'staff' and not private.hdk_covers(p_tenant_id, v_req, v_campus) then raise exception 'that person does not work at this campus' using errcode = '22023'; end if;
  v_source := coalesce(p->>'source', case when v_req <> p_actor_id then 'staff_entered' else 'portal' end);
  if v_source = 'module_link' or (v_source <> 'portal' and not v_agent) then raise exception 'that intake channel is not available' using errcode = '22023'; end if;
  if v_req = p_actor_id and v_source <> 'portal' then raise exception 'a ticket raised for someone else names that person' using errcode = '22023'; end if;
  if nullif(p->>'service_id', '') is not null then
    select * into s from public.hdk_services where tenant_id = p_tenant_id and id = (p->>'service_id')::uuid;
    if not found or s.status <> 'active' or (not s.visible and not v_agent) then raise exception 'service not found' using errcode = 'P0404'; end if;
    if not (v_req_kind = any (s.eligible)) then raise exception 'this service is not open to you' using errcode = '42501'; end if;
    if exists (select 1 from public.hdk_service_campuses c where c.service_id = s.id) and not exists (select 1 from public.hdk_service_campuses c where c.service_id = s.id and c.campus_id = v_campus) then raise exception 'this service is not offered at that campus' using errcode = '22023'; end if;
    v_cat := s.category_id; v_form := private.hdk_form_data(s.form_schema, p->'form_data'); v_queue := s.queue_id; v_policy := s.sla_policy_id; v_prio := s.default_priority;
  else
    if v_req_kind <> 'staff' then raise exception 'choose a service' using errcode = '22023'; end if;
    v_cat := (p->>'category_id')::uuid;
    if v_cat is null or not exists (select 1 from public.hdk_categories c where c.tenant_id = p_tenant_id and c.id = v_cat and c.status = 'active') then raise exception 'category not found' using errcode = 'P0404'; end if;
    if p->'form_data' is not null and p->'form_data' <> '{}'::jsonb then raise exception 'this request has no form' using errcode = '22023'; end if;
    v_prio := 'normal';
  end if;
  if v_agent then
    v_prio := coalesce(p->>'priority', v_prio);
    if nullif(p->>'queue_id', '') is not null then v_queue := (p->>'queue_id')::uuid; end if;
  end if;
  if v_queue is not null then
    select * into q from public.hdk_queues where tenant_id = p_tenant_id and id = v_queue;
    if not found or q.status <> 'active' or (q.campus_id is not null and q.campus_id <> v_campus) then v_queue := null; end if;
  end if;
  if v_student is not null then
    if v_req_kind = 'staff' and not v_agent then raise exception 'ask the helpdesk to link a student to a request' using errcode = '42501'; end if;
    if not private.hdk_student_link_ok(p_tenant_id, v_req, v_req_kind, v_student) then raise exception 'that student is not linked to the requester' using errcode = '42501'; end if;
  end if;
  v_subject := private.hdk_txt(p->>'subject'); v_desc := private.hdk_txt(p->>'description');
  if v_subject is null then raise exception 'a subject is required' using errcode = '22023'; end if;
  if v_policy is not null then v_snap := private.hdk_sla_snapshot(p_tenant_id, v_policy); v_cal := private.hdk_cal_for(p_tenant_id, v_campus, v_policy); end if;
  v_status := case when v_queue is null then 'new' else 'submitted' end;
  insert into public.hdk_tickets (tenant_id, ticket_no, campus_id, service_id, category_id, queue_id, department, request_type, source, priority, urgency, subject, description, form_data, requester_user_id, requester_kind, created_by, on_behalf,
    affected_student_id, status, approval_status, sla_policy_id, sla_calendar_id, sla_snapshot, sla_started_at, idempotency_key)
  values (p_tenant_id, private.hdk_no(p_tenant_id, 'ticket', 'HD'), v_campus, s.id, v_cat, v_queue, coalesce(nullif(p->>'department', ''), s.department), coalesce(p->>'request_type', 'request'), v_source, v_prio, coalesce(p->>'urgency', 'medium'), v_subject, v_desc, v_form, v_req, v_req_kind, p_actor_id, v_req <> p_actor_id,
    v_student, v_status, case when s.approval_required then 'pending' else 'none' end, v_policy, v_cal, v_snap, case when v_snap ? 'targets' then now() end, p_idempotency_key) returning * into t;
  t := private.hdk_sla_apply(p_tenant_id, t, p_actor_id, 'started', null);
  perform private.hdk_ev(p_tenant_id, t.id, 'created', p_actor_id, 'requester', null, t.status, jsonb_build_object('source', t.source));
  if s.approval_required then
    insert into public.hdk_approvals (tenant_id, ticket_id, requested_by, reason) values (p_tenant_id, t.id, p_actor_id, 'This service needs approval before work starts');
    perform private.hdk_ev(p_tenant_id, t.id, 'approval_requested', p_actor_id, 'requester');
  end if;
  if v_queue is not null and q.assign_mode = 'least_loaded' and not s.approval_required then
    v_pick := private.hdk_pick(p_tenant_id, v_queue, v_campus);
    if v_pick is not null then t := private.hdk_assign_to(p_tenant_id, p_actor_id, t, v_pick, 'auto', 'Assigned automatically by queue rule'); end if;
  end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.created', v_campus, 'hdk_ticket', t.id, jsonb_build_object('source', t.source, 'on_behalf', t.on_behalf));
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.created', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;

-- ===========================================================================
-- Read: list, one ticket with its timeline
-- ===========================================================================
create function public.hdk_tickets_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::int, 50), 100); v_off integer := greatest(coalesce((p->>'offset')::int, 0), 0); v_mine boolean := coalesce((p->>'mine')::boolean, false); v_rows jsonb;
begin
  if private.hdk_req_kind(p_tenant_id, p_actor_id) is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(r.j order by r.created_at desc), '[]'::jsonb) into v_rows from (
    select t.created_at, case when private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff' and not v_mine then
      jsonb_build_object('id', t.id, 'ticket_no', t.ticket_no, 'subject', left(t.subject, 160), 'status', t.status, 'priority', t.priority, 'campus_id', t.campus_id, 'category_id', t.category_id, 'service_id', t.service_id, 'queue_id', t.queue_id,
        'assigned_to', t.assigned_to, 'approval_status', t.approval_status, 'escalation_level', t.escalation_level, 'sla', private.hdk_sla_state(t), 'reopen_count', t.reopen_count, 'created_at', t.created_at, 'version', t.version, 'side', 'staff')
      else jsonb_build_object('id', t.id, 'ticket_no', t.ticket_no, 'subject', left(t.subject, 160), 'status', t.status, 'priority', t.priority, 'campus_id', t.campus_id, 'category_id', t.category_id, 'service_id', t.service_id,
        'approval_status', t.approval_status, 'created_at', t.created_at, 'version', t.version, 'side', 'requester') end as j
    from public.hdk_tickets t
    where t.tenant_id = p_tenant_id and (private.hdk_t_side(p_tenant_id, p_actor_id, t) is not null) and (not v_mine or t.requester_user_id = p_actor_id or t.created_by = p_actor_id)
      and (coalesce((p->>'archived')::boolean, false) = (t.archived_at is not null))
      and (nullif(p->>'status', '') is null or t.status = p->>'status') and (nullif(p->>'queue_id', '') is null or t.queue_id = (p->>'queue_id')::uuid)
      and (nullif(p->>'campus_id', '') is null or t.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'category_id', '') is null or t.category_id = (p->>'category_id')::uuid)
      and (nullif(p->>'assigned_to', '') is null or t.assigned_to = (p->>'assigned_to')::uuid) and (nullif(p->>'priority', '') is null or t.priority = p->>'priority')
      and (not coalesce((p->>'unassigned')::boolean, false) or (t.assigned_to is null and t.status not in ('resolved', 'closed', 'cancelled')))
      and (nullif(p->>'q', '') is null or t.subject ilike '%' || (p->>'q') || '%' or t.ticket_no ilike '%' || (p->>'q') || '%')
    order by t.created_at desc limit v_limit offset v_off) r;
  return jsonb_build_object('rows', v_rows, 'limit', v_limit, 'offset', v_off);
end $$;
create function public.hdk_ticket_get_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.hdk_tickets; v_side text;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false); v_side := private.hdk_t_side(p_tenant_id, p_actor_id, t);
  return jsonb_build_object('ticket', private.hdk_tj(p_tenant_id, p_actor_id, t),
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'from', e.from_value, 'to', e.to_value) || case when v_side = 'staff' then jsonb_build_object('actor', e.actor_user_id, 'visibility', e.visibility, 'meta', e.meta) else '{}'::jsonb end order by e.created_at, e.id)
      from public.hdk_events e where e.ticket_id = t.id and (v_side = 'staff' or e.visibility = 'requester')), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'visibility', m.visibility, 'author', case when v_side = 'staff' or m.author_user_id = p_actor_id then m.author_user_id else null end, 'is_mine', m.author_user_id = p_actor_id, 'body', m.body, 'at', m.created_at) order by m.created_at, m.id)
      from public.hdk_messages m where m.ticket_id = t.id and (v_side = 'staff' or m.visibility = 'requester')), '[]'::jsonb),
    'approval', (select jsonb_build_object('id', a.id, 'status', a.status, 'reason', a.reason, 'decided_at', a.decided_at) from public.hdk_approvals a where a.ticket_id = t.id order by a.created_at desc limit 1),
    'rating', (select jsonb_build_object('rating', r.rating, 'comment', r.comment) from public.hdk_ratings r where r.ticket_id = t.id order by r.cycle desc limit 1))
    || case when v_side = 'staff' then jsonb_build_object('assignments', coalesce((select jsonb_agg(jsonb_build_object('from', a.from_user, 'to', a.to_user, 'by', a.actor_user_id, 'mode', a.mode, 'reason', a.reason, 'at', a.created_at) order by a.created_at) from public.hdk_assignments a where a.ticket_id = t.id), '[]'::jsonb),
      'escalations', coalesce((select jsonb_agg(jsonb_build_object('level', x.level, 'cause', x.cause, 'by', x.actor_user_id, 'reason', x.reason, 'at', x.created_at) order by x.created_at) from public.hdk_escalations x where x.ticket_id = t.id), '[]'::jsonb),
      'sla_events', coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'before_due', x.before_due, 'after_due', x.after_due, 'by', x.actor_user_id, 'reason', x.reason, 'at', x.created_at) order by x.created_at) from public.hdk_sla_events x where x.ticket_id = t.id), '[]'::jsonb)) else '{}'::jsonb end;
end $$;
-- A minimal, text-free answer for another module that holds a helpdesk ticket id (M23, M31): does this ticket exist, where, and in what state.
create function public.hdk_ticket_lookup_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' then raise exception 'ticket not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('id', t.id, 'ticket_no', t.ticket_no, 'campus_id', t.campus_id, 'status', t.status, 'priority', t.priority, 'closed', t.status in ('closed', 'cancelled'));
end $$;

-- ===========================================================================
-- Lifecycle actions
-- ===========================================================================
create function public.hdk_ticket_acknowledge_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_worker(p_tenant_id, p_actor_id, p_ticket_id); perform private.hdk_ver(t, p_expected_version);
  if t.status <> 'submitted' then raise exception 'only a submitted ticket is acknowledged' using errcode = 'P0409'; end if;
  update public.hdk_tickets set acknowledged_at = now(), acknowledged_by = p_actor_id where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, 'acknowledged');
  perform private.notify(p_tenant_id, t.requester_user_id, 'system', 'Your request was received', 'Open your requests to follow it.', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.acknowledged', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_triage_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; q public.hdk_queues; v_prio text; v_queue uuid;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'triage'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, (p->>'expected_version')::int);
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'the ticket is finished' using errcode = 'P0409'; end if;
  v_queue := nullif(p->>'queue_id', '')::uuid; v_prio := p->>'priority';
  if v_queue is not null then
    select * into q from public.hdk_queues where tenant_id = p_tenant_id and id = v_queue and status = 'active';
    if not found or (q.campus_id is not null and q.campus_id <> t.campus_id) then raise exception 'that queue does not serve this campus' using errcode = '22023'; end if;
  end if;
  if nullif(p->>'category_id', '') is not null and not exists (select 1 from public.hdk_categories c where c.tenant_id = p_tenant_id and c.id = (p->>'category_id')::uuid and c.status = 'active') then raise exception 'category not found' using errcode = 'P0404'; end if;
  update public.hdk_tickets set category_id = coalesce(nullif(p->>'category_id', '')::uuid, category_id), request_type = coalesce(p->>'request_type', request_type), urgency = coalesce(p->>'urgency', urgency), priority = coalesce(v_prio, priority),
    queue_id = coalesce(v_queue, queue_id), department = case when p ? 'department' then nullif(p->>'department', '') else department end, triaged_at = coalesce(triaged_at, now()), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  if v_queue is not null then insert into public.hdk_assignments (tenant_id, ticket_id, from_queue, to_queue, actor_user_id, reason, mode) values (p_tenant_id, t.id, null, v_queue, p_actor_id, 'Routed at triage', 'manual'); end if;
  if t.status = 'new' and t.queue_id is not null then t := private.hdk_move(p_tenant_id, p_actor_id, t, 'submitted', 'internal'); end if;
  if t.status in ('submitted', 'acknowledged') then t := private.hdk_move(p_tenant_id, p_actor_id, t, 'triaged', 'requester'); end if;
  if v_prio is not null and t.sla_snapshot ? 'targets' then t := private.hdk_sla_apply(p_tenant_id, t, p_actor_id, 'recalculated', 'priority set at triage'); end if;
  perform private.hdk_ev(p_tenant_id, t.id, 'triaged', p_actor_id, 'internal', null, null, jsonb_build_object('priority', t.priority, 'queue_id', t.queue_id));
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.triaged', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_to uuid := nullif(p->>'user_id', '')::uuid; v_mode text := 'manual';
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'assign'), false) then return private.hdk_denied(p_tenant_id, p_actor_id, t.campus_id, 'assign_not_permitted', 'hdk_ticket', t.id); end if;
  perform private.hdk_ver(t, (p->>'expected_version')::int);
  if t.status in ('new', 'resolved', 'closed', 'cancelled') then raise exception 'a ticket in status % cannot be assigned', t.status using errcode = 'P0409'; end if;
  if t.queue_id is null then raise exception 'route the ticket to a queue first' using errcode = 'P0409'; end if;
  if v_to is null then v_to := private.hdk_pick(p_tenant_id, t.queue_id, t.campus_id); v_mode := 'auto'; if v_to is null then raise exception 'no agent is available in this queue' using errcode = 'P0409'; end if; end if;
  perform private.hdk_agent_ok(p_tenant_id, v_to, t.campus_id);
  if not private.hdk_member(p_tenant_id, v_to, t.queue_id) and not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager']) then raise exception 'that person is not in this queue''s team' using errcode = '22023'; end if;
  if v_to is not distinct from t.assigned_to then raise exception 'already assigned to that person' using errcode = 'P0409'; end if;
  t := private.hdk_assign_to(p_tenant_id, p_actor_id, t, v_to, v_mode, private.hdk_txt(p->>'reason'));
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.assigned', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('to', v_to, 'mode', v_mode));
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_take_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false) or not private.hdk_member(p_tenant_id, p_actor_id, t.queue_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, p_expected_version);
  if t.assigned_to is not null then raise exception 'someone has already taken this ticket' using errcode = 'P0409'; end if;
  if t.status in ('new', 'resolved', 'closed', 'cancelled') then raise exception 'a ticket in status % cannot be taken', t.status using errcode = 'P0409'; end if;
  t := private.hdk_assign_to(p_tenant_id, p_actor_id, t, p_actor_id, 'self', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.taken', t.campus_id, 'hdk_ticket', t.id);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_status_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_to text, p_note text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_note text := private.hdk_txt(p_note);
begin
  if p_to not in ('in_progress', 'awaiting_requester', 'awaiting_third_party') then raise exception 'use the dedicated action for that status' using errcode = '22023'; end if;
  t := private.hdk_worker(p_tenant_id, p_actor_id, p_ticket_id); perform private.hdk_ver(t, p_expected_version);
  if t.assigned_to is null and p_to = 'in_progress' then raise exception 'assign the ticket first' using errcode = 'P0409'; end if;
  if p_to = 'awaiting_requester' then
    if v_note is null then raise exception 'say what you need from the requester' using errcode = '22023'; end if;
    insert into public.hdk_messages (tenant_id, ticket_id, kind, visibility, author_user_id, body, notice_queued) values (p_tenant_id, t.id, 'clarification', 'requester', p_actor_id, v_note, true);
    t := private.hdk_first_response(p_tenant_id, t, p_actor_id);
    perform private.notify(p_tenant_id, t.requester_user_id, 'system', 'We need a little more information', 'Open your request to reply.', null);
  end if;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, p_to, case when p_to = 'awaiting_third_party' then 'internal' else 'requester' end);
  if p_to = 'awaiting_third_party' and v_note is not null then insert into public.hdk_messages (tenant_id, ticket_id, kind, visibility, author_user_id, body) values (p_tenant_id, t.id, 'internal_note', 'internal', p_actor_id, v_note); end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.status', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('to', p_to));
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_res text; v_sum text := private.hdk_txt(p->>'resolution_summary');
begin
  t := private.hdk_worker(p_tenant_id, p_actor_id, p_ticket_id); perform private.hdk_ver(t, (p->>'expected_version')::int);
  if t.assigned_to is null then raise exception 'assign the ticket before resolving it' using errcode = 'P0409'; end if;
  if t.approval_status in ('pending', 'rejected') then raise exception 'the request has no approval' using errcode = 'P0409'; end if;
  if v_sum is null then raise exception 'say how it was resolved' using errcode = '22023'; end if;
  t := private.hdk_first_response(p_tenant_id, t, p_actor_id);
  if t.sla_paused_at is not null then t := private.hdk_move(p_tenant_id, p_actor_id, t, 'in_progress', 'internal'); end if;
  if t.status not in ('in_progress') then t := private.hdk_move(p_tenant_id, p_actor_id, t, 'in_progress', 'internal'); end if;
  v_res := case when t.res_due is null then null when now() <= t.res_due then 'met' else 'breached' end;
  update public.hdk_tickets set resolution_code = p->>'resolution_code', resolution_summary = v_sum, resolved_at = now(), resolved_by = p_actor_id, res_result = v_res where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, 'resolved');
  if v_res is not null then insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, actor_user_id, meta) values (p_tenant_id, t.id, case when v_res = 'met' then 'met_resolution' else 'breached_resolution' end, t.res_due, t.res_due, p_actor_id, jsonb_build_object('cycle', t.reopen_count::text)) on conflict do nothing; end if;
  perform private.notify(p_tenant_id, t.requester_user_id, 'system', 'Your request was resolved', 'Open it to confirm, or reopen it if it is not fixed.', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.resolved', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('code', t.resolution_code));
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.resolved', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_close_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if not (t.requester_user_id = p_actor_id or (private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff' and coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'assign'), false))) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, p_expected_version);
  if t.status <> 'resolved' then raise exception 'only a resolved ticket is closed' using errcode = 'P0409'; end if;
  update public.hdk_tickets set closed_at = now(), closed_by = p_actor_id where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, 'closed');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.closed', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.closed', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_reopen_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_reason text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_reason text := private.hdk_txt(p_reason); v_prev jsonb;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if not (t.requester_user_id = p_actor_id or (private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff' and coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false))) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, p_expected_version);
  if v_reason is null then raise exception 'say why it is being reopened' using errcode = '22023'; end if;
  if t.status not in ('resolved', 'closed') then raise exception 'only a resolved or closed ticket is reopened' using errcode = 'P0409'; end if;
  if t.status = 'closed' and t.closed_at < now() - interval '14 days' then raise exception 'closed more than 14 days ago; raise a new request and mention this one' using errcode = 'P0409'; end if;
  v_prev := jsonb_build_object('code', t.resolution_code, 'resolved_at', t.resolved_at, 'res_result', t.res_result);
  update public.hdk_tickets set resolution_code = null, resolution_summary = null, resolved_at = null, resolved_by = null, closed_at = null, closed_by = null, res_result = null, reopen_count = reopen_count + 1, last_reopened_at = now(),
    sla_started_at = case when sla_snapshot ? 'targets' then now() else sla_started_at end, sla_paused_min = 0, sla_paused_at = null, escalation_level = 0, status = 'reopened', status_changed_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  perform private.hdk_ev(p_tenant_id, t.id, 'status', p_actor_id, 'requester', 'resolved_or_closed', 'reopened');
  insert into public.hdk_messages (tenant_id, ticket_id, kind, visibility, author_user_id, body) values (p_tenant_id, t.id, case when t.requester_user_id = p_actor_id then 'requester_reply' else 'internal_note' end, case when t.requester_user_id = p_actor_id then 'requester' else 'internal' end, p_actor_id, 'Reopened: ' || v_reason);
  perform private.hdk_ev(p_tenant_id, t.id, 'reopened', p_actor_id, 'requester', null, null, jsonb_build_object('reason', left(v_reason, 300), 'previous', v_prev));
  if t.sla_snapshot ? 'targets' then t := private.hdk_sla_apply(p_tenant_id, t, p_actor_id, 'restarted', 'reopened'); end if;
  if t.assigned_to is not null then perform private.hdk_note(p_tenant_id, t.assigned_to, 'A helpdesk ticket was reopened'); end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.reopened', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_reason text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_reason text := private.hdk_txt(p_reason); v_staff boolean;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  v_staff := private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff' and coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'triage'), false);
  if not (v_staff or t.requester_user_id = p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, p_expected_version);
  if v_reason is null then raise exception 'say why it is being cancelled' using errcode = '22023'; end if;
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'a ticket in status % cannot be cancelled', t.status using errcode = 'P0409'; end if;
  if not v_staff and t.status in ('in_progress', 'awaiting_third_party', 'reopened') then raise exception 'work has started; ask the helpdesk to cancel it' using errcode = 'P0409'; end if;
  update public.hdk_tickets set cancel_reason = left(v_reason, 500) where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, 'cancelled');
  update public.hdk_approvals set status = 'withdrawn', decided_at = now() where ticket_id = t.id and status = 'pending';
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.cancelled', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_ticket_duplicate_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_of_id uuid, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; o public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'triage'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.hdk_ver(t, p_expected_version);
  if p_of_id = t.id then raise exception 'a ticket cannot duplicate itself' using errcode = '22023'; end if;
  o := private.hdk_t_get(p_tenant_id, p_actor_id, p_of_id, false);
  if private.hdk_t_side(p_tenant_id, p_actor_id, o) <> 'staff' then raise exception 'ticket not found' using errcode = 'P0404'; end if;
  if o.duplicate_of is not null then raise exception 'that ticket is itself a duplicate' using errcode = 'P0409'; end if;
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'a ticket in status % cannot be marked a duplicate', t.status using errcode = 'P0409'; end if;
  update public.hdk_tickets set duplicate_of = o.id, cancel_reason = 'Duplicate of ' || o.ticket_no where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_move(p_tenant_id, p_actor_id, t, 'cancelled');
  perform private.notify(p_tenant_id, t.requester_user_id, 'system', 'Your request was merged', 'It duplicates an earlier request; open it for the reference.', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.duplicate', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('of', o.id));
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.updated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_rating_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_rating integer, p_comment text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; r public.hdk_ratings;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if t.requester_user_id <> p_actor_id then raise exception 'only the requester rates a ticket' using errcode = '42501'; end if;
  if t.status not in ('resolved', 'closed') then raise exception 'rate a ticket once it is resolved' using errcode = 'P0409'; end if;
  select * into r from public.hdk_ratings where ticket_id = t.id and cycle = t.reopen_count;
  if found then if r.rating = p_rating and r.comment is not distinct from private.hdk_txt(p_comment) then return jsonb_build_object('rating', r.rating, 'comment', r.comment); end if; raise exception 'already rated' using errcode = '23505'; end if;
  insert into public.hdk_ratings (tenant_id, ticket_id, cycle, rating, comment, user_id) values (p_tenant_id, t.id, t.reopen_count, p_rating, private.hdk_txt(p_comment), p_actor_id) returning * into r;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.rated', t.campus_id, 'hdk_ticket', t.id);
  return jsonb_build_object('rating', r.rating, 'comment', r.comment);
end $$;

-- ===========================================================================
-- Conversation: requester-visible replies and internal notes are different records
-- ===========================================================================
create function private.hdk_notify_roles(p_tenant uuid, p_campus uuid, p_roles text[], p_title text, p_exclude uuid[]) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare u uuid; n integer := 0;
begin
  for u in select distinct d.user_id from public.hdk_duties d where d.tenant_id = p_tenant and d.status = 'active' and d.role = any (p_roles) and (d.campus_id is null or d.campus_id = p_campus)
    and not (d.user_id = any (coalesce(p_exclude, '{}'))) and private.hdk_covers(p_tenant, d.user_id, p_campus) order by d.user_id limit 8 loop
    perform private.hdk_note(p_tenant, u, p_title); n := n + 1;
  end loop;
  return n;
end $$;
create function public.hdk_message_add_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_kind text := p->>'kind'; v_body text := private.hdk_txt(p->>'body'); v_ment uuid[] := coalesce(array(select jsonb_array_elements_text(p->'mentions'))::uuid[], '{}'); m public.hdk_messages; v_vis text; x uuid;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if v_body is null then raise exception 'write a message' using errcode = '22023'; end if;
  if t.status in ('closed', 'cancelled') then raise exception 'the ticket is finished' using errcode = 'P0409'; end if;
  if v_kind = 'requester_reply' then
    if t.requester_user_id <> p_actor_id then raise exception 'not allowed' using errcode = '42501'; end if;
    if t.status = 'resolved' then raise exception 'reopen the ticket to continue the conversation' using errcode = 'P0409'; end if;
    if cardinality(v_ment) > 0 then raise exception 'a requester reply cannot mention staff' using errcode = '22023'; end if;
    v_vis := 'requester';
    if t.status = 'awaiting_requester' then t := private.hdk_move(p_tenant_id, p_actor_id, t, 'in_progress'); end if;
    if t.assigned_to is not null then perform private.hdk_note(p_tenant_id, t.assigned_to, 'A requester replied to a helpdesk ticket'); end if;
  elsif v_kind in ('reply', 'clarification') then
    t := private.hdk_worker(p_tenant_id, p_actor_id, p_ticket_id); v_vis := 'requester';
    if cardinality(v_ment) > 0 then raise exception 'mention people in an internal note' using errcode = '22023'; end if;
    t := private.hdk_first_response(p_tenant_id, t, p_actor_id);
    if v_kind = 'clarification' and t.status <> 'awaiting_requester' then
      if not private.hdk_next_ok(t.status, 'awaiting_requester') then raise exception 'a % ticket cannot wait for the requester', t.status using errcode = 'P0409'; end if;
      t := private.hdk_move(p_tenant_id, p_actor_id, t, 'awaiting_requester');
    end if;
    perform private.notify(p_tenant_id, t.requester_user_id, 'system', case when v_kind = 'reply' then 'There is a reply to your request' else 'We need a little more information' end, 'Open your request to read it.', null);
  elsif v_kind in ('internal_note', 'handover') then
    if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_vis := 'internal';
    if v_kind = 'handover' and cardinality(v_ment) = 0 then raise exception 'name the person receiving the handover' using errcode = '22023'; end if;
    foreach x in array v_ment loop
      if not coalesce(private.hdk_can(p_tenant_id, x, t.campus_id, 'work'), false) then raise exception 'that person cannot be mentioned on this ticket' using errcode = '22023'; end if;
      perform private.hdk_note(p_tenant_id, x, 'You were mentioned on a helpdesk ticket');
    end loop;
  else raise exception 'unknown message kind' using errcode = '22023'; end if;
  insert into public.hdk_messages (tenant_id, ticket_id, kind, visibility, author_user_id, body, mentions, notice_queued) values (p_tenant_id, t.id, v_kind, v_vis, p_actor_id, v_body, v_ment, v_vis = 'requester') returning * into m;
  perform private.hdk_ev(p_tenant_id, t.id, 'message', p_actor_id, v_vis, null, v_kind);
  update public.hdk_tickets set updated_at = now() where tenant_id = p_tenant_id and id = t.id;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'message.added', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('kind', v_kind));
  return jsonb_build_object('id', m.id, 'kind', m.kind, 'visibility', m.visibility, 'notice_queued', m.notice_queued, 'delivered', null, 'at', m.created_at);
end $$;
create function public.hdk_messages_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.hdk_tickets; v_side text;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false); v_side := private.hdk_t_side(p_tenant_id, p_actor_id, t);
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'visibility', m.visibility, 'author', case when v_side = 'staff' or m.author_user_id = p_actor_id then m.author_user_id else null end, 'is_mine', m.author_user_id = p_actor_id,
    'body', m.body, 'mentions', case when v_side = 'staff' then to_jsonb(m.mentions) else '[]'::jsonb end, 'at', m.created_at) order by m.created_at, m.id) from public.hdk_messages m where m.ticket_id = t.id and (v_side = 'staff' or m.visibility = 'requester')), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Attachments: an M25 document reference that never outranks its ticket
-- ===========================================================================
create function public.hdk_attachment_add_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; d public.documents; a public.hdk_attachments; v_side text; v_vis text; v_class text; v_staff boolean;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true); v_side := private.hdk_t_side(p_tenant_id, p_actor_id, t);
  if t.status in ('closed', 'cancelled') then raise exception 'the ticket is finished' using errcode = 'P0409'; end if;
  v_staff := v_side = 'staff' and coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false);
  v_vis := coalesce(p->>'visibility', 'requester'); v_class := coalesce(p->>'classification', 'attachment');
  if not v_staff then
    if t.requester_user_id <> p_actor_id then raise exception 'not allowed' using errcode = '42501'; end if;
    if v_vis <> 'requester' or v_class <> 'attachment' then raise exception 'a requester attaches ordinary files only' using errcode = '42501'; end if;
  end if;
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = (p->>'document_id')::uuid;
  if not found or d.status <> 'active' then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.subject_kind in ('student', 'staff') or d.category in ('identity', 'medical', 'transfer', 'hr') then raise exception 'private student, staff or medical documents are never attached to a helpdesk ticket' using errcode = '22023'; end if;
  if d.created_by <> p_actor_id and not (v_staff and d.visibility = 'office') then raise exception 'you can only attach documents you own or that were shared with the office' using errcode = '42501'; end if;
  if d.campus_code <> '' and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = t.campus_id and c.code = d.campus_code) then raise exception 'that document belongs to another campus' using errcode = '42501'; end if;
  select * into a from public.hdk_attachments where ticket_id = t.id and document_id = d.id and removed_at is null;
  if found then return jsonb_build_object('id', a.id, 'document_id', a.document_id, 'visibility', a.visibility, 'classification', a.classification, 'existing', true); end if;
  if v_class = 'restricted' then v_vis := 'internal'; end if;
  insert into public.hdk_attachments (tenant_id, ticket_id, document_id, visibility, classification, note, added_by) values (p_tenant_id, t.id, d.id, v_vis, v_class, private.hdk_txt(p->>'note'), p_actor_id) returning * into a;
  perform private.hdk_ev(p_tenant_id, t.id, 'attachment_added', p_actor_id, v_vis, null, v_class);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'attachment.added', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('classification', v_class));
  return jsonb_build_object('id', a.id, 'document_id', a.document_id, 'visibility', a.visibility, 'classification', a.classification, 'existing', false);
end $$;
create function private.hdk_att_ok(p_tenant uuid, p_user uuid, t public.hdk_tickets, a public.hdk_attachments) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_side text := private.hdk_t_side(p_tenant, p_user, t);
begin
  if v_side is null or a.removed_at is not null then return false; end if;
  if a.classification = 'restricted' then return coalesce(private.hdk_can(p_tenant, p_user, t.campus_id, 'restricted_docs'), false); end if;
  if v_side = 'staff' then return true; end if;
  return a.visibility = 'requester';
end $$;
create function public.hdk_attachments_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false);
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'document_id', a.document_id, 'title', d.title, 'visibility', a.visibility, 'classification', a.classification, 'note', a.note, 'added_by', a.added_by, 'at', a.created_at) order by a.created_at)
    from public.hdk_attachments a join public.documents d on d.tenant_id = a.tenant_id and d.id = a.document_id where a.ticket_id = t.id and private.hdk_att_ok(p_tenant_id, p_actor_id, t, a)), '[]'::jsonb);
end $$;
-- Resolve one attachment to its M25 document id. The read is logged; M25 still applies its own rules when the file is fetched.
create function public.hdk_attachment_document_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_attachment_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; a public.hdk_attachments;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false);
  select * into a from public.hdk_attachments where tenant_id = p_tenant_id and id = p_attachment_id and ticket_id = t.id;
  if not found or not private.hdk_att_ok(p_tenant_id, p_actor_id, t, a) then
    if found and a.classification = 'restricted' then return private.hdk_denied(p_tenant_id, p_actor_id, t.campus_id, 'restricted_attachment', 'hdk_attachment', a.id); end if;
    raise exception 'attachment not found' using errcode = 'P0404'; end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'attachment.read', t.campus_id, 'hdk_attachment', a.id, jsonb_build_object('classification', a.classification));
  return jsonb_build_object('attachment_id', a.id, 'document_id', a.document_id, 'classification', a.classification);
end $$;
create function public.hdk_attachment_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_attachment_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; a public.hdk_attachments;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  select * into a from public.hdk_attachments where tenant_id = p_tenant_id and id = p_attachment_id and ticket_id = t.id for update;
  if not found then raise exception 'attachment not found' using errcode = 'P0404'; end if;
  if a.removed_at is not null then return jsonb_build_object('id', a.id, 'removed', true, 'existing', true); end if;
  if not (a.added_by = p_actor_id or (private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff' and coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'assign'), false))) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.hdk_attachments set removed_at = now(), removed_by = p_actor_id where id = a.id;
  perform private.hdk_ev(p_tenant_id, t.id, 'attachment_removed', p_actor_id, a.visibility);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'attachment.removed', t.campus_id, 'hdk_ticket', t.id);
  return jsonb_build_object('id', a.id, 'removed', true, 'existing', false);
end $$;

-- ===========================================================================
-- Approvals (maker-checker). M29 has no helpdesk adapter, so the decision lives here and emits an opaque event.
-- ===========================================================================
create function public.hdk_approval_request_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_reason text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; a public.hdk_approvals; v_reason text := private.hdk_txt(p_reason);
begin
  t := private.hdk_worker(p_tenant_id, p_actor_id, p_ticket_id); perform private.hdk_ver(t, p_expected_version);
  if v_reason is null then raise exception 'say why an approval is needed' using errcode = '22023'; end if;
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'the ticket is finished' using errcode = 'P0409'; end if;
  if t.approval_status = 'pending' then raise exception 'an approval is already pending' using errcode = 'P0409'; end if;
  insert into public.hdk_approvals (tenant_id, ticket_id, requested_by, reason) values (p_tenant_id, t.id, p_actor_id, v_reason) returning * into a;
  update public.hdk_tickets set approval_status = 'pending', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  perform private.hdk_ev(p_tenant_id, t.id, 'approval_requested', p_actor_id, 'requester');
  perform private.hdk_notify_roles(p_tenant_id, t.campus_id, array['helpdesk_admin', 'service_manager', 'campus_manager'], 'A helpdesk request needs your decision', array[t.requester_user_id, t.created_by, p_actor_id]);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'approval.requested', t.campus_id, 'hdk_ticket', t.id);
  perform private.hdk_emit(p_tenant_id, 'helpdesk.ticket.updated', t.id, 'approval_requested:' || a.id::text);
  return jsonb_build_object('id', a.id, 'status', a.status, 'ticket_id', t.id);
end $$;
create function public.hdk_approval_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_approval_id uuid, p_decision text, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_approvals; t public.hdk_tickets; v_reason text := private.hdk_txt(p_reason);
begin
  select * into a from public.hdk_approvals where tenant_id = p_tenant_id and id = p_approval_id for update;
  if not found then raise exception 'approval not found' using errcode = 'P0404'; end if;
  select * into t from public.hdk_tickets where tenant_id = p_tenant_id and id = a.ticket_id for update;
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) is distinct from 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'approve'), false) then raise exception 'approval not found' using errcode = 'P0404'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'decide approved or rejected' using errcode = '22023'; end if;
  if v_reason is null then raise exception 'give the reason for the decision' using errcode = '22023'; end if;
  if a.status <> 'pending' then raise exception 'this approval is already decided' using errcode = 'P0409'; end if;
  if p_actor_id in (t.requester_user_id, t.created_by, a.requested_by) then return private.hdk_denied(p_tenant_id, p_actor_id, t.campus_id, 'maker_checker', 'hdk_approval', a.id); end if;
  update public.hdk_approvals set status = p_decision, decided_by = p_actor_id, decided_at = now(), decision_reason = left(v_reason, 500) where id = a.id returning * into a;
  update public.hdk_tickets set approval_status = case when p_decision = 'approved' then 'approved' else 'rejected' end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  if p_decision = 'rejected' and t.status not in ('resolved', 'closed', 'cancelled') then
    update public.hdk_tickets set cancel_reason = 'Not approved: ' || left(v_reason, 400) where tenant_id = p_tenant_id and id = t.id returning * into t;
    t := private.hdk_move(p_tenant_id, p_actor_id, t, 'cancelled');
  end if;
  perform private.hdk_ev(p_tenant_id, t.id, 'approval_' || p_decision, p_actor_id, 'requester');
  perform private.notify(p_tenant_id, t.requester_user_id, 'system', case when p_decision = 'approved' then 'Your request was approved' else 'Your request was not approved' end, 'Open your request for details.', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'approval.' || p_decision, t.campus_id, 'hdk_approval', a.id);
  perform private.hdk_emit(p_tenant_id, 'helpdesk.ticket.updated', t.id, 'approval_' || p_decision || ':' || a.id::text);
  return jsonb_build_object('id', a.id, 'status', a.status, 'decided_by', a.decided_by, 'decided_at', a.decided_at, 'ticket_status', t.status, 'approval_status', t.approval_status);
end $$;
create function public.hdk_approvals_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'ticket_id', t.id, 'ticket_no', t.ticket_no, 'campus_id', t.campus_id, 'subject', left(t.subject, 160), 'reason', a.reason, 'requested_by', a.requested_by, 'at', a.created_at,
      'can_decide', coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'approve'), false) and p_actor_id not in (t.requester_user_id, t.created_by, a.requested_by)) order by a.created_at)
    from public.hdk_approvals a join public.hdk_tickets t on t.tenant_id = a.tenant_id and t.id = a.ticket_id where a.tenant_id = p_tenant_id and a.status = 'pending' and private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff'), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Cross-module references. M38 keeps the pointer; the owning module keeps the record and its lifecycle.
-- ===========================================================================
create function private.hdk_ref_info(p_tenant uuid, p_type text, p_id uuid, p_ticket uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  if p_type = 'fac_request' then select campus_id, status::text st, desk_ticket_id into r from public.fac_requests where tenant_id = p_tenant and id = p_id;
    if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M23', 'back_reference', case when r.desk_ticket_id is null then 'not_set' when r.desk_ticket_id = p_ticket then 'matches' else 'other_ticket' end); end if;
  elsif p_type = 'fac_location' then select campus_id into r from public.fac_locations where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M23'); end if;
  elsif p_type = 'itm_asset' then select campus_id, op_status::text st into r from public.itm_assets where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M36'); end if;
  elsif p_type = 'itm_ticket' then select campus_id, status::text st into r from public.itm_tickets where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner_status', r.st, 'owner', 'M36'); end if;
  elsif p_type = 'vendor' then if exists (select 1 from public.vendors where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M17'); end if;
  elsif p_type = 'fixed_asset' then if exists (select 1 from public.fixed_assets where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M17'); end if;
  elsif p_type = 'transport_route' then if exists (select 1 from public.transport_routes where tenant_id = p_tenant and id = p_id) then return jsonb_build_object('campus_id', null, 'owner', 'M15'); end if;
  elsif p_type = 'cmp_obligation' then select campus_id into r from public.cmp_obligations where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M37'); end if;
  elsif p_type = 'cmp_finding' then select campus_id into r from public.cmp_findings where tenant_id = p_tenant and id = p_id; if found then return jsonb_build_object('campus_id', r.campus_id, 'owner', 'M37'); end if;
  end if;
  return null;
end $$;
create function public.hdk_ref_add_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; r public.hdk_refs; v_mod text := p->>'module'; v_type text := p->>'ref_type'; v_id uuid := (p->>'ref_id')::uuid; v_info jsonb;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_mod in ('M22', 'M34') then raise exception 'medical and safeguarding records are never linked to a helpdesk ticket' using errcode = '22023'; end if;
  if (v_mod, v_type) not in (('M23', 'fac_request'), ('M23', 'fac_location'), ('M36', 'itm_asset'), ('M36', 'itm_ticket'), ('M17', 'vendor'), ('M17', 'fixed_asset'), ('M15', 'transport_route'), ('M37', 'cmp_obligation'), ('M37', 'cmp_finding')) then
    raise exception '% has no helpdesk contract for %', v_mod, v_type using errcode = '22023'; end if;
  v_info := private.hdk_ref_info(p_tenant_id, v_type, v_id, t.id);
  if v_info is null or (nullif(v_info->>'campus_id', '') is not null and not private.hdk_covers(p_tenant_id, p_actor_id, (v_info->>'campus_id')::uuid)) then raise exception 'record not found' using errcode = 'P0404'; end if;
  select * into r from public.hdk_refs where ticket_id = t.id and ref_type = v_type and ref_id = v_id and ended_at is null;
  if found then return to_jsonb(r) - 'tenant_id' || jsonb_build_object('existing', true, 'linked', v_info); end if;
  insert into public.hdk_refs (tenant_id, ticket_id, module, ref_type, ref_id, relation, added_by) values (p_tenant_id, t.id, v_mod, v_type, v_id, coalesce(p->>'relation', 'related'), p_actor_id) returning * into r;
  perform private.hdk_ev(p_tenant_id, t.id, 'ref_added', p_actor_id, 'internal', null, v_type);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ref.added', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('module', v_mod, 'type', v_type));
  return to_jsonb(r) - 'tenant_id' || jsonb_build_object('existing', false, 'linked', v_info);
end $$;
create function public.hdk_ref_end_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.hdk_refs; t public.hdk_tickets;
begin
  select * into r from public.hdk_refs where tenant_id = p_tenant_id and id = p_ref_id for update;
  if not found then raise exception 'reference not found' using errcode = 'P0404'; end if;
  t := private.hdk_t_get(p_tenant_id, p_actor_id, r.ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'work'), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if r.ended_at is not null then return to_jsonb(r) - 'tenant_id' || jsonb_build_object('existing', true); end if;
  update public.hdk_refs set ended_at = now(), ended_by = p_actor_id where id = r.id returning * into r;
  perform private.hdk_ev(p_tenant_id, t.id, 'ref_ended', p_actor_id, 'internal', null, r.ref_type, jsonb_build_object('reason', left(coalesce(private.hdk_txt(p_reason), ''), 200)));
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ref.ended', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('type', r.ref_type));
  return to_jsonb(r) - 'tenant_id' || jsonb_build_object('existing', false);
end $$;
-- The linked record's own status is shown read-only and never changes this ticket's status.
create function public.hdk_refs_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.hdk_tickets;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, false);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' then raise exception 'ticket not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' || jsonb_build_object('linked', private.hdk_ref_info(p_tenant_id, r.ref_type, r.ref_id, t.id), 'note', 'the owning module controls that record; its status does not resolve this ticket') order by r.created_at)
    from public.hdk_refs r where r.ticket_id = t.id), '[]'::jsonb);
end $$;
-- For a module that holds a record id: which helpdesk tickets point at it (ticket number and state only).
create function public.hdk_refs_for_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('ticket_id', t.id, 'ticket_no', t.ticket_no, 'status', t.status, 'campus_id', t.campus_id, 'relation', r.relation) order by t.created_at desc)
    from public.hdk_refs r join public.hdk_tickets t on t.tenant_id = r.tenant_id and t.id = r.ticket_id where r.tenant_id = p_tenant_id and r.ref_type = p_ref_type and r.ref_id = p_ref_id and r.ended_at is null and private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff'), '[]'::jsonb);
end $$;

-- ===========================================================================
-- SLA monitoring, recalculation and escalation
-- ===========================================================================
create function public.hdk_sla_recalc_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_reason text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; s public.hdk_services; v_reason text := private.hdk_txt(p_reason);
begin
  perform private.hdk_need(p_tenant_id, p_actor_id, null, 'sla');
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  perform private.hdk_ver(t, p_expected_version);
  if v_reason is null then raise exception 'give the reason for the recalculation' using errcode = '22023'; end if;
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'a finished ticket keeps its recorded SLA result' using errcode = 'P0409'; end if;
  select * into s from public.hdk_services where tenant_id = p_tenant_id and id = t.service_id;
  if s.sla_policy_id is null and not (t.sla_snapshot ? 'targets') then raise exception 'this ticket has no SLA policy' using errcode = 'P0409'; end if;
  update public.hdk_tickets set sla_snapshot = private.hdk_sla_snapshot(p_tenant_id, coalesce(s.sla_policy_id, t.sla_policy_id)), sla_policy_id = coalesce(s.sla_policy_id, t.sla_policy_id),
    sla_calendar_id = private.hdk_cal_for(p_tenant_id, t.campus_id, coalesce(s.sla_policy_id, t.sla_policy_id)), sla_started_at = coalesce(sla_started_at, now()), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  t := private.hdk_sla_apply(p_tenant_id, t, p_actor_id, 'recalculated', v_reason);
  perform private.hdk_ev(p_tenant_id, t.id, 'sla_recalculated', p_actor_id, 'internal');
  perform private.hdk_log(p_tenant_id, p_actor_id, 'sla.recalculated', t.campus_id, 'hdk_ticket', t.id);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_sla_overview_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_state text := nullif(p->>'state', '');
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x.j order by x.due) from (
    select t.res_due due, jsonb_build_object('id', t.id, 'ticket_no', t.ticket_no, 'subject', left(t.subject, 160), 'status', t.status, 'priority', t.priority, 'campus_id', t.campus_id, 'queue_id', t.queue_id, 'assigned_to', t.assigned_to,
      'escalation_level', t.escalation_level, 'sla', private.hdk_sla_state(t)) j, private.hdk_sla_state(t) st
    from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.status not in ('resolved', 'closed', 'cancelled') and t.sla_snapshot ? 'targets' and private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff'
      and (nullif(p->>'campus_id', '') is null or t.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'queue_id', '') is null or t.queue_id = (p->>'queue_id')::uuid) limit 500) x
    where v_state is null or x.st->>'first_response' = v_state or x.st->>'resolution' = v_state), '[]'::jsonb);
end $$;
create function public.hdk_escalate_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_reason text, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_reason text := private.hdk_txt(p_reason); v_level integer; v_n integer;
begin
  t := private.hdk_t_get(p_tenant_id, p_actor_id, p_ticket_id, true);
  if private.hdk_t_side(p_tenant_id, p_actor_id, t) <> 'staff' or not coalesce(private.hdk_can(p_tenant_id, p_actor_id, t.campus_id, 'escalate'), false) then return private.hdk_denied(p_tenant_id, p_actor_id, t.campus_id, 'escalate_not_permitted', 'hdk_ticket', t.id); end if;
  perform private.hdk_ver(t, p_expected_version);
  if v_reason is null then raise exception 'give the reason for escalating' using errcode = '22023'; end if;
  if t.status in ('resolved', 'closed', 'cancelled') then raise exception 'the ticket is finished' using errcode = 'P0409'; end if;
  if t.escalation_level >= 3 then raise exception 'already at the highest escalation level' using errcode = 'P0409'; end if;
  v_level := t.escalation_level + 1;
  v_n := private.hdk_notify_roles(p_tenant_id, t.campus_id, case when v_level = 1 then array['campus_manager', 'queue_manager'] else array['service_manager', 'helpdesk_admin', 'campus_manager'] end, 'A helpdesk ticket was escalated', array[p_actor_id]);
  insert into public.hdk_escalations (tenant_id, ticket_id, level, cycle, cause, actor_user_id, reason, notified) values (p_tenant_id, t.id, v_level, t.reopen_count, 'manual', p_actor_id, v_reason, v_n);
  update public.hdk_tickets set escalation_level = v_level, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  perform private.hdk_ev(p_tenant_id, t.id, 'escalated', p_actor_id, 'internal', (v_level - 1)::text, v_level::text);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'ticket.escalated', t.campus_id, 'hdk_ticket', t.id, jsonb_build_object('level', v_level));
  perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.escalated', t);
  return private.hdk_tj(p_tenant_id, p_actor_id, t);
end $$;
create function public.hdk_escalations_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('ticket_id', t.id, 'ticket_no', t.ticket_no, 'campus_id', t.campus_id, 'subject', left(t.subject, 160), 'level', e.level, 'cause', e.cause, 'by', e.actor_user_id, 'reason', e.reason, 'notified', e.notified, 'at', e.created_at) order by e.created_at desc)
    from (select * from public.hdk_escalations where tenant_id = p_tenant_id and (nullif(p->>'ticket_id', '') is null or ticket_id = (p->>'ticket_id')::uuid) order by created_at desc limit 200) e
    join public.hdk_tickets t on t.tenant_id = e.tenant_id and t.id = e.ticket_id where private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff'), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Knowledge base: help for requesters (audience 'requester') kept apart from staff-only know-how (audience 'staff').
-- An article is drafted, reviewed by someone else and published; readers always see the last published text.
-- ===========================================================================
create function private.hdk_kb_mgr(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hdk_duty_any(p_tenant, p_user, array['helpdesk_admin', 'service_manager'])
$$;
create function private.hdk_kb_writer(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hdk_duty_any(p_tenant, p_user, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist'])
$$;
create function private.hdk_art_ver(p_tenant uuid, p_article uuid, p_version integer) returns public.hdk_article_versions language sql stable security definer set search_path = '' as $$
  select v from public.hdk_article_versions v where v.tenant_id = p_tenant and v.article_id = p_article and v.version = p_version and v.event = 'published' order by v.created_at desc limit 1
$$;
create function private.hdk_art_can_read(p_tenant uuid, p_user uuid, a public.hdk_articles) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    a.author_user_id = p_user or private.hdk_kb_mgr(p_tenant, p_user)
    or (a.published_version is not null and a.status <> 'archived' and ((a.audience = 'requester' and private.hdk_req_kind(p_tenant, p_user) is not null)
      or (a.audience = 'staff' and private.hdk_duty_any(p_tenant, p_user, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor'])))), false)
$$;
create function private.hdk_aj(p_tenant uuid, p_user uuid, a public.hdk_articles) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_pub public.hdk_article_versions; v_draft boolean := a.author_user_id = p_user or private.hdk_kb_mgr(p_tenant, p_user);
begin
  v_pub := private.hdk_art_ver(p_tenant, a.id, a.published_version);
  return jsonb_build_object('id', a.id, 'kind', a.kind, 'audience', a.audience, 'category_id', a.category_id, 'service_id', a.service_id, 'tags', a.tags, 'status', case when v_draft then a.status else 'published' end,
    'title', case when v_draft then a.title else v_pub.title end, 'body', case when v_draft then a.body else v_pub.body end, 'published_title', v_pub.title, 'published_body', case when v_draft then v_pub.body else v_pub.body end,
    'version', a.version, 'published_version', a.published_version, 'published_at', a.published_at, 'updated_at', a.updated_at, 'is_author', a.author_user_id = p_user,
    'documents', coalesce((select jsonb_agg(d.document_id) from public.hdk_article_docs d where d.article_id = a.id), '[]'::jsonb));
end $$;
create function private.hdk_art_save(p_tenant uuid, a public.hdk_articles, p_actor uuid, p_event text, p_note text) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.hdk_article_versions (tenant_id, article_id, version, title, body, event, actor_user_id, note) values (p_tenant, a.id, a.version, a.title, a.body, p_event, p_actor, left(p_note, 500))
$$;
create function public.hdk_article_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  if not private.hdk_kb_writer(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(p->>'audience', 'requester') = 'requester' and false then null; end if;
  insert into public.hdk_articles (tenant_id, title, kind, audience, category_id, service_id, tags, body, author_user_id)
  values (p_tenant_id, private.hdk_txt(p->>'title'), coalesce(p->>'kind', 'faq'), coalesce(p->>'audience', 'requester'), nullif(p->>'category_id', '')::uuid, nullif(p->>'service_id', '')::uuid,
    case when p ? 'tags' then array(select jsonb_array_elements_text(p->'tags')) else '{}'::text[] end, private.hdk_txt(p->>'body'), p_actor_id) returning * into a;
  perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'saved', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.created', null, 'hdk_article', a.id);
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_article_update_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id for update;
  if not found or not (a.author_user_id = p_actor_id or private.hdk_kb_mgr(p_tenant_id, p_actor_id)) then raise exception 'article not found' using errcode = 'P0404'; end if;
  if (p->>'expected_version')::int is distinct from a.version then raise exception 'the article changed; reload it' using errcode = 'P0409'; end if;
  if a.status in ('in_review', 'archived') then raise exception 'an article in status % cannot be edited', a.status using errcode = 'P0409'; end if;
  update public.hdk_articles set title = coalesce(private.hdk_txt(p->>'title'), title), body = coalesce(private.hdk_txt(p->>'body'), body), kind = coalesce(p->>'kind', kind), category_id = case when p ? 'category_id' then nullif(p->>'category_id', '')::uuid else category_id end,
    service_id = case when p ? 'service_id' then nullif(p->>'service_id', '')::uuid else service_id end, tags = case when p ? 'tags' then array(select jsonb_array_elements_text(p->'tags')) else tags end,
    status = 'draft', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'saved', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.updated', null, 'hdk_article', a.id);
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_article_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p_expected_version integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id for update;
  if not found or not (a.author_user_id = p_actor_id or private.hdk_kb_mgr(p_tenant_id, p_actor_id)) then raise exception 'article not found' using errcode = 'P0404'; end if;
  if p_expected_version is distinct from a.version then raise exception 'the article changed; reload it' using errcode = 'P0409'; end if;
  if a.status <> 'draft' then raise exception 'only a draft is submitted for review' using errcode = 'P0409'; end if;
  update public.hdk_articles set status = 'in_review', updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'submitted', null);
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.submitted', null, 'hdk_article', a.id);
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_article_review_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p_decision text, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles; v_note text := private.hdk_txt(p_note);
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id for update;
  if not found or not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager']) then raise exception 'article not found' using errcode = 'P0404'; end if;
  if p_decision not in ('publish', 'return') then raise exception 'decide publish or return' using errcode = '22023'; end if;
  if a.status <> 'in_review' then raise exception 'only an article in review is decided' using errcode = 'P0409'; end if;
  if p_actor_id = a.author_user_id then return private.hdk_denied(p_tenant_id, p_actor_id, null, 'maker_checker', 'hdk_article', a.id); end if;
  if p_decision = 'return' then
    if v_note is null then raise exception 'say what to change' using errcode = '22023'; end if;
    update public.hdk_articles set status = 'draft', reviewed_by = p_actor_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
    perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'returned', v_note);
  else
    update public.hdk_articles set status = 'published', published_version = version, published_by = p_actor_id, reviewed_by = p_actor_id, published_at = now(), updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
    perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'published', v_note);
  end if;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.' || p_decision, null, 'hdk_article', a.id);
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_article_archive_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  if not private.hdk_kb_mgr(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id for update;
  if not found then raise exception 'article not found' using errcode = 'P0404'; end if;
  if a.status = 'archived' then return private.hdk_aj(p_tenant_id, p_actor_id, a); end if;
  update public.hdk_articles set status = 'archived', updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.hdk_art_save(p_tenant_id, a, p_actor_id, 'archived', private.hdk_txt(p_reason));
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.archived', null, 'hdk_article', a.id);
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_article_get_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id;
  if not found or not private.hdk_art_can_read(p_tenant_id, p_actor_id, a) then raise exception 'article not found' using errcode = 'P0404'; end if;
  return private.hdk_aj(p_tenant_id, p_actor_id, a);
end $$;
create function public.hdk_articles_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_words text[];
begin
  if private.hdk_req_kind(p_tenant_id, p_actor_id) is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.hdk_aj(p_tenant_id, p_actor_id, a) - 'body' - 'published_body' order by a.updated_at desc) from (select * from public.hdk_articles x where x.tenant_id = p_tenant_id
    and private.hdk_art_can_read(p_tenant_id, p_actor_id, x) and (nullif(p->>'status', '') is null and x.published_version is not null and x.status <> 'archived' or x.status = p->>'status' and (private.hdk_kb_mgr(p_tenant_id, p_actor_id) or x.author_user_id = p_actor_id))
    and (nullif(p->>'kind', '') is null or x.kind = p->>'kind') and (nullif(p->>'category_id', '') is null or x.category_id = (p->>'category_id')::uuid) and (nullif(p->>'service_id', '') is null or x.service_id = (p->>'service_id')::uuid)
    and (nullif(p->>'q', '') is null or (case when x.author_user_id = p_actor_id or private.hdk_kb_mgr(p_tenant_id, p_actor_id) then x.title || ' ' || x.body else coalesce((private.hdk_art_ver(p_tenant_id, x.id, x.published_version)).title || ' ' || (private.hdk_art_ver(p_tenant_id, x.id, x.published_version)).body, '') end) ilike '%' || (p->>'q') || '%' or (p->>'q') = any (x.tags)) order by x.updated_at desc limit 100) a), '[]'::jsonb);
end $$;
-- While someone writes a ticket: the few published articles most likely to answer it.
create function public.hdk_kb_suggest_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_kind text := private.hdk_req_kind(p_tenant_id, p_actor_id); v_text text := nullif(btrim(p->>'text'), '');
begin
  if v_kind is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'kind', r.kind, 'service_id', r.service_id) order by r.score desc, r.title) from (
    select a.id, pv.title, a.kind, a.service_id,
      (case when nullif(p->>'service_id', '') is not null and a.service_id = (p->>'service_id')::uuid then 3 else 0 end + case when nullif(p->>'category_id', '') is not null and a.category_id = (p->>'category_id')::uuid then 2 else 0 end
       + case when v_text is not null and (pv.title ilike '%' || v_text || '%' or pv.body ilike '%' || v_text || '%') then 2 else 0 end) score
    from public.hdk_articles a cross join lateral private.hdk_art_ver(p_tenant_id, a.id, a.published_version) pv
    where a.tenant_id = p_tenant_id and a.published_version is not null and a.status <> 'archived' and private.hdk_art_can_read(p_tenant_id, p_actor_id, a)) r where r.score > 0 limit 5), '[]'::jsonb);
end $$;
create function public.hdk_article_feedback_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p_useful boolean, p_comment text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles;
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id;
  if not found or a.published_version is null or a.status = 'archived' or not private.hdk_art_can_read(p_tenant_id, p_actor_id, a) then raise exception 'article not found' using errcode = 'P0404'; end if;
  insert into public.hdk_article_feedback (tenant_id, article_id, user_id, useful, comment) values (p_tenant_id, a.id, p_actor_id, p_useful, private.hdk_txt(p_comment))
  on conflict (article_id, user_id) do update set useful = excluded.useful, comment = excluded.comment, created_at = now();
  return jsonb_build_object('article_id', a.id, 'useful', p_useful);
end $$;
create function public.hdk_article_stats_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_kb_writer(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('article_id', p_article_id, 'useful', (select count(*) from public.hdk_article_feedback f where f.article_id = p_article_id and f.tenant_id = p_tenant_id and f.useful),
    'not_useful', (select count(*) from public.hdk_article_feedback f where f.article_id = p_article_id and f.tenant_id = p_tenant_id and not f.useful),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'event', v.event, 'by', v.actor_user_id, 'note', v.note, 'at', v.created_at) order by v.created_at) from public.hdk_article_versions v where v.article_id = p_article_id and v.tenant_id = p_tenant_id), '[]'::jsonb));
end $$;
create function public.hdk_article_doc_add_v1(p_tenant_id uuid, p_actor_id uuid, p_article_id uuid, p_document_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.hdk_articles; d public.documents;
begin
  select * into a from public.hdk_articles where tenant_id = p_tenant_id and id = p_article_id for update;
  if not found or not (a.author_user_id = p_actor_id or private.hdk_kb_mgr(p_tenant_id, p_actor_id)) then raise exception 'article not found' using errcode = 'P0404'; end if;
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id;
  if not found or d.status <> 'active' then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.subject_kind <> 'school' or d.category in ('identity', 'medical', 'transfer', 'hr', 'legal', 'fee') or d.visibility <> 'office' then raise exception 'only a general school document shared with the office can back a help article' using errcode = '22023'; end if;
  insert into public.hdk_article_docs (tenant_id, article_id, document_id, added_by) values (p_tenant_id, a.id, d.id, p_actor_id) on conflict do nothing;
  perform private.hdk_log(p_tenant_id, p_actor_id, 'article.document_added', null, 'hdk_article', a.id);
  return jsonb_build_object('article_id', a.id, 'document_id', d.id);
end $$;

-- ===========================================================================
-- Dashboard, reports, audit
-- ===========================================================================
create function public.hdk_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_kind text := private.hdk_req_kind(p_tenant_id, p_actor_id); v_mine jsonb; v_work jsonb;
begin
  if v_kind is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object('open', count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled')), 'awaiting_my_reply', count(*) filter (where t.status = 'awaiting_requester'),
    'resolved_last_30_days', count(*) filter (where t.status in ('resolved', 'closed') and t.resolved_at > now() - interval '30 days')) into v_mine
  from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.requester_user_id = p_actor_id;
  if private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager', 'campus_manager', 'queue_manager', 'agent', 'specialist', 'auditor']) then
    select jsonb_build_object('assigned_to_me', count(*) filter (where t.assigned_to = p_actor_id and t.status not in ('resolved', 'closed', 'cancelled')),
      'unassigned', count(*) filter (where t.assigned_to is null and t.status not in ('new', 'resolved', 'closed', 'cancelled')), 'unrouted', count(*) filter (where t.status = 'new'),
      'at_risk', count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled') and private.hdk_sla_state(t)->>'resolution' = 'at_risk' or private.hdk_sla_state(t)->>'first_response' = 'at_risk'),
      'breached', count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled') and (private.hdk_sla_state(t)->>'resolution' = 'breached' or private.hdk_sla_state(t)->>'first_response' = 'breached')),
      'escalated', count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled') and t.escalation_level > 0),
      'pending_approvals', count(*) filter (where t.approval_status = 'pending' and t.status not in ('resolved', 'closed', 'cancelled'))) into v_work
    from public.hdk_tickets t where t.tenant_id = p_tenant_id and private.hdk_t_side(p_tenant_id, p_actor_id, t) = 'staff';
  end if;
  return jsonb_build_object('requester_kind', v_kind, 'mine', v_mine, 'work', v_work);
end $$;
create function public.hdk_report_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_c uuid[]; v_from timestamptz := coalesce((p->>'from')::date, (now() - interval '90 days')::date)::timestamptz; v_to timestamptz := (coalesce((p->>'to')::date, (now())::date) + 1)::timestamptz; v_camp uuid := nullif(p->>'campus_id', '')::uuid; v_rows jsonb;
begin
  v_c := array(select c.id from public.campuses c where c.tenant_id = p_tenant_id and coalesce(private.hdk_can(p_tenant_id, p_actor_id, c.id, 'report'), false));
  if cardinality(v_c) = 0 then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_camp is not null and not (v_camp = any (v_c)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce((p->>'export')::boolean, false) then
    if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'service_manager']) then return private.hdk_denied(p_tenant_id, p_actor_id, v_camp, 'export_not_permitted'); end if;
    perform private.hdk_log(p_tenant_id, p_actor_id, 'report.exported', v_camp, 'report', null, jsonb_build_object('kind', p_kind));
  end if;
  if p_kind = 'volume' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, c.family, t.category_id, count(*) tickets from public.hdk_tickets t join public.hdk_categories c on c.tenant_id = t.tenant_id and c.id = t.category_id
      where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to group by 1, 2, 3 order by 4 desc) r;
  elsif p_kind = 'open' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.status, t.priority, count(*) tickets from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp)
      and t.status not in ('resolved', 'closed', 'cancelled') group by 1, 2, 3 order by 1, 2, 3) r;
  elsif p_kind = 'unassigned' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.queue_id, count(*) tickets, min(t.created_at) oldest from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp)
      and t.assigned_to is null and t.status not in ('resolved', 'closed', 'cancelled') group by 1, 2 order by 3 desc) r;
  elsif p_kind in ('sla_response', 'sla_resolution') then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.priority, count(*) filter (where (case when p_kind = 'sla_response' then t.fr_result else t.res_result end) is not null) measured,
      count(*) filter (where (case when p_kind = 'sla_response' then t.fr_result else t.res_result end) = 'met') met, count(*) filter (where (case when p_kind = 'sla_response' then t.fr_result else t.res_result end) = 'breached') breached
      from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to and t.sla_snapshot ? 'targets' group by 1, 2 order by 1, 2) r;
  elsif p_kind = 'breached' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.queue_id, count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled') and (private.hdk_sla_state(t)->>'resolution' = 'breached' or private.hdk_sla_state(t)->>'first_response' = 'breached')) overdue_now,
      count(*) filter (where t.res_result = 'breached' or t.fr_result = 'breached') breached_total from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp)
      and t.created_at >= v_from and t.created_at < v_to and t.sla_snapshot ? 'targets' group by 1, 2) r;
  elsif p_kind = 'escalations' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, e.level, e.cause, count(*) escalations from public.hdk_escalations e join public.hdk_tickets t on t.tenant_id = e.tenant_id and t.id = e.ticket_id
      where e.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and e.created_at >= v_from and e.created_at < v_to group by 1, 2, 3 order by 1, 2) r;
  elsif p_kind = 'resolution_time' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.category_id, count(*) resolved, round(avg(extract(epoch from (t.resolved_at - t.created_at)) / 60))::int avg_minutes,
      round((percentile_cont(0.5) within group (order by extract(epoch from (t.resolved_at - t.created_at)) / 60))::numeric)::int median_minutes from public.hdk_tickets t
      where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.resolved_at >= v_from and t.resolved_at < v_to group by 1, 2 order by 3 desc) r;
  elsif p_kind = 'reopened' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.category_id, count(*) tickets, count(*) filter (where t.reopen_count > 0) reopened, coalesce(sum(t.reopen_count), 0) reopen_events from public.hdk_tickets t
      where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to group by 1, 2 order by 4 desc) r;
  elsif p_kind = 'queue_workload' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.queue_id, count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled')) open_tickets, count(*) filter (where t.assigned_to is null and t.status not in ('new', 'resolved', 'closed', 'cancelled')) unassigned,
      count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled') and (private.hdk_sla_state(t)->>'resolution' = 'breached' or private.hdk_sla_state(t)->>'first_response' = 'breached')) overdue, min(t.created_at) filter (where t.status not in ('resolved', 'closed', 'cancelled')) oldest_open
      from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.queue_id is not null group by 1 order by 2 desc) r;
  elsif p_kind = 'agent_workload' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.assigned_to agent_id, count(*) filter (where t.status not in ('resolved', 'closed', 'cancelled')) open_tickets,
      count(*) filter (where t.resolved_at >= v_from and t.resolved_at < v_to) resolved_in_period from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.assigned_to is not null group by 1 order by 2 desc) r;
  elsif p_kind = 'satisfaction' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.campus_id, t.category_id, count(*) ratings, round(avg(g.rating), 2) average from public.hdk_ratings g join public.hdk_tickets t on t.tenant_id = g.tenant_id and t.id = g.ticket_id
      where g.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and g.created_at >= v_from and g.created_at < v_to group by 1, 2 having count(*) >= 1 order by 4) r;
  elsif p_kind = 'service_performance' then
    select coalesce(jsonb_agg(r), '[]') into v_rows from (select t.service_id, t.category_id, count(*) tickets, count(*) filter (where t.status in ('resolved', 'closed')) resolved, round(avg(extract(epoch from (t.resolved_at - t.created_at)) / 60) filter (where t.resolved_at is not null))::int avg_resolution_minutes,
      count(*) filter (where t.res_result = 'met') sla_met, count(*) filter (where t.res_result = 'breached') sla_breached, round((select avg(g.rating) from public.hdk_ratings g join public.hdk_tickets t2 on t2.tenant_id = g.tenant_id and t2.id = g.ticket_id where t2.service_id = t.service_id and t2.tenant_id = p_tenant_id), 2) average_rating
      from public.hdk_tickets t where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to and t.service_id is not null group by t.service_id, t.category_id order by 3 desc) r;
  elsif p_kind = 'trends' then
    select jsonb_build_object('weekly', coalesce((select jsonb_agg(w) from (select date_trunc('week', t.created_at)::date week, c.family, count(*) tickets from public.hdk_tickets t join public.hdk_categories c on c.tenant_id = t.tenant_id and c.id = t.category_id
        where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to group by 1, 2 order by 1, 2) w), '[]'::jsonb),
      'repeat_issues', coalesce((select jsonb_agg(x) from (select t.service_id, t.category_id, count(*) tickets, count(*) filter (where t.duplicate_of is not null) duplicates, count(*) filter (where t.reopen_count > 0) reopened from public.hdk_tickets t
        where t.tenant_id = p_tenant_id and t.campus_id = any (v_c) and (v_camp is null or t.campus_id = v_camp) and t.created_at >= v_from and t.created_at < v_to group by 1, 2 having count(*) >= 3 order by 3 desc limit 20) x), '[]'::jsonb)) into v_rows;
  else raise exception 'unknown report' using errcode = '22023'; end if;
  return jsonb_build_object('kind', p_kind, 'rows', v_rows, 'from', v_from, 'to', v_to, 'campuses', cardinality(v_c), 'contains_ticket_text', false, 'note', 'counts only; an unresolved ticket is never counted as resolved because linked work in another module closed');
end $$;
create function public.hdk_audit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.hdk_duty_any(p_tenant_id, p_actor_id, array['helpdesk_admin', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' order by a.created_at desc) from (select * from public.hdk_audit x where x.tenant_id = p_tenant_id and (nullif(p->>'action', '') is null or x.action like (p->>'action') || '%')
    and (nullif(p->>'ref_id', '') is null or x.ref_id = (p->>'ref_id')::uuid) and (nullif(p->>'from', '') is null or x.created_at >= (p->>'from')::date) and (nullif(p->>'to', '') is null or x.created_at < (p->>'to')::date + 1)
    order by x.created_at desc limit least(coalesce((p->>'limit')::int, 100), 300)) a), '[]'::jsonb);
end $$;

-- ===========================================================================
-- Sweep: one pass a day (or more often). Idempotent: every escalation, breach and reminder is recorded once.
-- ===========================================================================
create function public.hdk_sweep_v1(p_tenant_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.hdk_tickets; v_pct integer; v_fr_state text; v_rs_state text; v_id uuid; v_n integer; v_esc integer := 0; v_breach integer := 0; v_risk integer := 0; v_closed integer := 0; v_remind integer := 0; v_arch integer := 0; v_lvl integer; v_total double precision; v_el double precision; v_cause text; v_level integer; v_ins uuid;
begin
  for t in select * from public.hdk_tickets k where k.tenant_id = p_tenant_id and k.status not in ('resolved', 'closed', 'cancelled', 'new') and k.sla_snapshot ? 'targets' and k.sla_paused_at is null and k.res_due is not null order by k.created_at limit 2000 for update skip locked loop
    v_pct := coalesce((t.sla_snapshot->'targets'->t.priority->>'at_risk_pct')::int, 80);
    v_fr_state := null; v_rs_state := null;
    if t.first_response_at is null and t.fr_result is null and t.fr_due is not null then
      if now() > t.fr_due then
        update public.hdk_tickets set fr_result = 'breached' where tenant_id = p_tenant_id and id = t.id returning * into t;
        insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, meta) values (p_tenant_id, t.id, 'breached_first_response', t.fr_due, t.fr_due, jsonb_build_object('cycle', t.reopen_count::text)) on conflict do nothing;
        v_fr_state := 'breached'; v_breach := v_breach + 1;
      elsif extract(epoch from (now() - t.sla_started_at)) >= v_pct / 100.0 * extract(epoch from (t.fr_due - t.sla_started_at)) then v_fr_state := 'at_risk'; end if;
    end if;
    if now() > t.res_due then v_rs_state := 'breached'; elsif extract(epoch from (now() - t.sla_started_at)) >= v_pct / 100.0 * extract(epoch from (t.res_due - t.sla_started_at)) then v_rs_state := 'at_risk'; end if;
    if v_rs_state = 'breached' then
      insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, meta) values (p_tenant_id, t.id, 'breached_resolution', t.res_due, t.res_due, jsonb_build_object('cycle', t.reopen_count::text)) on conflict do nothing;
      get diagnostics v_n = row_count; v_breach := v_breach + v_n;
    end if;
    if v_fr_state = 'at_risk' or v_rs_state = 'at_risk' then
      insert into public.hdk_sla_events (tenant_id, ticket_id, kind, before_due, after_due, meta) values (p_tenant_id, t.id, 'at_risk', t.res_due, t.res_due, jsonb_build_object('cycle', t.reopen_count::text || ':' || case when v_fr_state = 'at_risk' then 'fr' else 'res' end)) on conflict do nothing;
      get diagnostics v_n = row_count; v_risk := v_risk + v_n;
    end if;
    -- escalation stages: 1 at risk, 2 breached, 3 far overdue (twice the target). Each once per ticket and cycle.
    begin
      v_total := extract(epoch from (t.res_due - t.sla_started_at)); v_el := extract(epoch from (now() - t.sla_started_at));
      for v_cause, v_level in
        select c.cause, c.lvl from (values ('first_response_at_risk', 1, v_fr_state = 'at_risk'), ('resolution_at_risk', 1, v_rs_state = 'at_risk'), ('first_response_breached', 2, v_fr_state = 'breached' or t.fr_result = 'breached'),
          ('resolution_breached', 2, v_rs_state = 'breached'), ('resolution_far_overdue', 3, v_rs_state = 'breached' and v_total > 0 and v_el >= 2 * v_total)) c(cause, lvl, hit) where c.hit
      loop
        v_ins := null;
        insert into public.hdk_escalations (tenant_id, ticket_id, level, cycle, cause, notified) values (p_tenant_id, t.id, v_level, t.reopen_count, v_cause, 0) on conflict do nothing returning id into v_ins;
        if v_ins is not null then
          v_n := private.hdk_notify_roles(p_tenant_id, t.campus_id, case v_level when 1 then array['queue_manager', 'campus_manager'] when 2 then array['campus_manager', 'service_manager'] else array['service_manager', 'helpdesk_admin'] end, 'A helpdesk ticket needs attention', null);
          if v_level > t.escalation_level then update public.hdk_tickets set escalation_level = v_level where tenant_id = p_tenant_id and id = t.id returning * into t; end if;
          perform private.hdk_ev(p_tenant_id, t.id, 'escalated', null, 'internal', null, v_level::text, jsonb_build_object('cause', v_cause));
          perform private.hdk_emit(p_tenant_id, 'helpdesk.ticket.escalated', t.id, 'escalated:' || t.id::text || ':' || v_cause || ':' || t.reopen_count::text);
          v_esc := v_esc + 1;
        end if;
      end loop;
    end;
  end loop;
  -- a resolved ticket nobody reopened for a week is closed
  for t in select * from public.hdk_tickets k where k.tenant_id = p_tenant_id and k.status = 'resolved' and k.resolved_at < now() - interval '7 days' order by k.resolved_at limit 500 for update skip locked loop
    update public.hdk_tickets set closed_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
    t := private.hdk_move(p_tenant_id, null, t, 'closed');
    perform private.hdk_log(p_tenant_id, null, 'ticket.auto_closed', t.campus_id, 'hdk_ticket', t.id);
    perform private.hdk_tick(p_tenant_id, 'helpdesk.ticket.closed', t);
    v_closed := v_closed + 1;
  end loop;
  -- one gentle reminder when a ticket has waited three days for the requester
  for t in select * from public.hdk_tickets k where k.tenant_id = p_tenant_id and k.status = 'awaiting_requester' and k.status_changed_at < now() - interval '3 days' order by k.status_changed_at limit 500 loop
    if not exists (select 1 from public.hdk_events e where e.ticket_id = t.id and e.kind = 'reminder' and e.created_at > t.status_changed_at) then
      perform private.notify(p_tenant_id, t.requester_user_id, 'system', 'We are waiting for your reply', 'Open your request to answer.', null);
      perform private.hdk_ev(p_tenant_id, t.id, 'reminder', null, 'requester');
      v_remind := v_remind + 1;
    end if;
  end loop;
  -- finished tickets are archived (kept, hidden from working lists) after a year
  update public.hdk_tickets set archived_at = now() where tenant_id = p_tenant_id and archived_at is null and status in ('closed', 'cancelled') and status_changed_at < now() - interval '365 days';
  get diagnostics v_arch = row_count;
  return jsonb_build_object('breaches_recorded', v_breach, 'at_risk_recorded', v_risk, 'escalations', v_esc, 'auto_closed', v_closed, 'reminders_queued', v_remind, 'archived', v_arch);
end $$;
create function public.hdk_sweep_all_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select distinct tenant_id from public.hdk_tickets loop perform public.hdk_sweep_v1(r.tenant_id); n := n + 1; end loop;
  return jsonb_build_object('tenants', n);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.hdk_immutable() from public, anon, authenticated;
grant execute on function private.hdk_immutable() to service_role;
revoke all on function private.hdk_no_truncate() from public, anon, authenticated;
grant execute on function private.hdk_no_truncate() to service_role;
revoke all on function private.hdk_next_ok(text,text) from public, anon, authenticated;
grant execute on function private.hdk_next_ok(text,text) to service_role;
revoke all on function private.hdk_ticket_guard() from public, anon, authenticated;
grant execute on function private.hdk_ticket_guard() to service_role;
revoke all on function private.hdk_approval_guard() from public, anon, authenticated;
grant execute on function private.hdk_approval_guard() to service_role;
revoke all on function private.hdk_attachment_guard() from public, anon, authenticated;
grant execute on function private.hdk_attachment_guard() to service_role;
revoke all on function private.hdk_ref_guard() from public, anon, authenticated;
grant execute on function private.hdk_ref_guard() to service_role;
revoke all on function private.hdk_article_guard() from public, anon, authenticated;
grant execute on function private.hdk_article_guard() to service_role;
revoke all on function private.hdk_log(uuid,uuid,text,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_log(uuid,uuid,text,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.hdk_denied(uuid,uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function private.hdk_denied(uuid,uuid,uuid,text,text,uuid) to service_role;
revoke all on function private.hdk_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_role(uuid,uuid) to service_role;
revoke all on function private.hdk_member_ok(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_member_ok(uuid,uuid) to service_role;
revoke all on function private.hdk_staff(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_staff(uuid,uuid) to service_role;
revoke all on function private.hdk_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_is_admin(uuid,uuid) to service_role;
revoke all on function private.hdk_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_duty(uuid,uuid,text[],uuid) from public, anon, authenticated;
grant execute on function private.hdk_duty(uuid,uuid,text[],uuid) to service_role;
revoke all on function private.hdk_duty_any(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function private.hdk_duty_any(uuid,uuid,text[]) to service_role;
revoke all on function private.hdk_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hdk_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.hdk_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hdk_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.hdk_idem(text) from public, anon, authenticated;
grant execute on function private.hdk_idem(text) to service_role;
revoke all on function private.hdk_txt(text) from public, anon, authenticated;
grant execute on function private.hdk_txt(text) to service_role;
revoke all on function private.hdk_no(uuid,text,text) from public, anon, authenticated;
grant execute on function private.hdk_no(uuid,text,text) to service_role;
revoke all on function private.hdk_campus_ok(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_campus_ok(uuid,uuid) to service_role;
revoke all on function private.hdk_agent_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_agent_ok(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_note(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.hdk_note(uuid,uuid,text) to service_role;
revoke all on function private.hdk_emit(uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.hdk_emit(uuid,text,uuid,text) to service_role;
revoke all on function private.hdk_req_kind(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_req_kind(uuid,uuid) to service_role;
revoke all on function private.hdk_student_link_ok(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function private.hdk_student_link_ok(uuid,uuid,text,uuid) to service_role;
revoke all on function private.hdk_member(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_member(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_t_side(uuid,uuid,public.hdk_tickets) from public, anon, authenticated;
grant execute on function private.hdk_t_side(uuid,uuid,public.hdk_tickets) to service_role;
revoke all on function private.hdk_t_get(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.hdk_t_get(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.hdk_ev(uuid,uuid,text,uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_ev(uuid,uuid,text,uuid,text,text,text,jsonb) to service_role;
revoke all on function private.hdk_cal_for(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_cal_for(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_cal_add(uuid,uuid,timestamptz,integer) from public, anon, authenticated;
grant execute on function private.hdk_cal_add(uuid,uuid,timestamptz,integer) to service_role;
revoke all on function private.hdk_cal_between(uuid,uuid,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function private.hdk_cal_between(uuid,uuid,timestamptz,timestamptz) to service_role;
revoke all on function private.hdk_sla_snapshot(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_sla_snapshot(uuid,uuid) to service_role;
revoke all on function private.hdk_sla_apply(uuid,public.hdk_tickets,uuid,text,text) from public, anon, authenticated;
grant execute on function private.hdk_sla_apply(uuid,public.hdk_tickets,uuid,text,text) to service_role;
revoke all on function private.hdk_sla_state(public.hdk_tickets) from public, anon, authenticated;
grant execute on function private.hdk_sla_state(public.hdk_tickets) to service_role;
revoke all on function private.hdk_tj(uuid,uuid,public.hdk_tickets) from public, anon, authenticated;
grant execute on function private.hdk_tj(uuid,uuid,public.hdk_tickets) to service_role;
revoke all on function public.hdk_duty_assign_v1(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.hdk_duty_assign_v1(uuid,uuid,uuid,text,uuid) to service_role;
revoke all on function public.hdk_duty_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_duty_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_duty_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_duty_list_v1(uuid,uuid) to service_role;
revoke all on function public.hdk_my_duties_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_my_duties_v1(uuid,uuid) to service_role;
revoke all on function public.hdk_category_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_category_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_category_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_category_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_categories_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_categories_v1(uuid,uuid) to service_role;
revoke all on function private.hdk_holidays_set(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_holidays_set(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_calendar_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_calendar_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_calendar_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_calendar_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_calendars_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_calendars_v1(uuid,uuid) to service_role;
revoke all on function private.hdk_targets_set(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_targets_set(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_sla_policy_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_sla_policy_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_sla_policy_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_sla_policy_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_sla_policies_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_sla_policies_v1(uuid,uuid) to service_role;
revoke all on function public.hdk_team_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_team_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_team_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_team_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_teams_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_teams_v1(uuid,uuid) to service_role;
revoke all on function public.hdk_team_member_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_team_member_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_availability_v1(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.hdk_availability_v1(uuid,uuid,boolean) to service_role;
revoke all on function public.hdk_queue_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_queue_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_queue_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_queue_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_queues_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_queues_v1(uuid,uuid) to service_role;
revoke all on function private.hdk_form_ok(jsonb) from public, anon, authenticated;
grant execute on function private.hdk_form_ok(jsonb) to service_role;
revoke all on function private.hdk_form_data(jsonb,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_form_data(jsonb,jsonb) to service_role;
revoke all on function private.hdk_service_campuses_set(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.hdk_service_campuses_set(uuid,uuid,jsonb) to service_role;
revoke all on function private.hdk_sj(public.hdk_services,boolean) from public, anon, authenticated;
grant execute on function private.hdk_sj(public.hdk_services,boolean) to service_role;
revoke all on function public.hdk_service_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_service_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_service_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_service_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_service_retire_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_service_retire_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_services_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_services_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_service_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_service_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_open_count(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_open_count(uuid,uuid) to service_role;
revoke all on function private.hdk_pick(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_pick(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_tick(uuid,text,public.hdk_tickets) from public, anon, authenticated;
grant execute on function private.hdk_tick(uuid,text,public.hdk_tickets) to service_role;
revoke all on function private.hdk_move(uuid,uuid,public.hdk_tickets,text,text) from public, anon, authenticated;
grant execute on function private.hdk_move(uuid,uuid,public.hdk_tickets,text,text) to service_role;
revoke all on function private.hdk_first_response(uuid,public.hdk_tickets,uuid) from public, anon, authenticated;
grant execute on function private.hdk_first_response(uuid,public.hdk_tickets,uuid) to service_role;
revoke all on function private.hdk_worker(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_worker(uuid,uuid,uuid) to service_role;
revoke all on function private.hdk_ver(public.hdk_tickets,integer) from public, anon, authenticated;
grant execute on function private.hdk_ver(public.hdk_tickets,integer) to service_role;
revoke all on function private.hdk_final(public.hdk_tickets) from public, anon, authenticated;
grant execute on function private.hdk_final(public.hdk_tickets) to service_role;
revoke all on function private.hdk_assign_to(uuid,uuid,public.hdk_tickets,uuid,text,text) from public, anon, authenticated;
grant execute on function private.hdk_assign_to(uuid,uuid,public.hdk_tickets,uuid,text,text) to service_role;
revoke all on function public.hdk_ticket_create_v1(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.hdk_ticket_create_v1(uuid,uuid,jsonb,text) to service_role;
revoke all on function public.hdk_tickets_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_tickets_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_ticket_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_ticket_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_ticket_lookup_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_ticket_lookup_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_ticket_acknowledge_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_acknowledge_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hdk_ticket_triage_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_ticket_triage_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_ticket_assign_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_ticket_assign_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_ticket_take_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_take_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hdk_ticket_status_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_status_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.hdk_ticket_resolve_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_ticket_resolve_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_ticket_close_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_close_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hdk_ticket_reopen_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_reopen_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.hdk_ticket_cancel_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_cancel_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.hdk_ticket_duplicate_v1(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hdk_ticket_duplicate_v1(uuid,uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hdk_rating_submit_v1(uuid,uuid,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.hdk_rating_submit_v1(uuid,uuid,uuid,integer,text) to service_role;
revoke all on function private.hdk_notify_roles(uuid,uuid,text[],text,uuid[]) from public, anon, authenticated;
grant execute on function private.hdk_notify_roles(uuid,uuid,text[],text,uuid[]) to service_role;
revoke all on function public.hdk_message_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_message_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_messages_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_messages_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_attachment_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_attachment_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.hdk_att_ok(uuid,uuid,public.hdk_tickets,public.hdk_attachments) from public, anon, authenticated;
grant execute on function private.hdk_att_ok(uuid,uuid,public.hdk_tickets,public.hdk_attachments) to service_role;
revoke all on function public.hdk_attachments_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_attachments_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_attachment_document_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_attachment_document_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_attachment_remove_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_attachment_remove_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_approval_request_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_approval_request_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.hdk_approval_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.hdk_approval_decide_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.hdk_approvals_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_approvals_v1(uuid,uuid) to service_role;
revoke all on function private.hdk_ref_info(uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_ref_info(uuid,text,uuid,uuid) to service_role;
revoke all on function public.hdk_ref_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_ref_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_ref_end_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hdk_ref_end_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hdk_refs_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_refs_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_refs_for_v1(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.hdk_refs_for_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.hdk_sla_recalc_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_sla_recalc_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.hdk_sla_overview_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_sla_overview_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_escalate_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.hdk_escalate_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.hdk_escalations_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_escalations_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.hdk_kb_mgr(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_kb_mgr(uuid,uuid) to service_role;
revoke all on function private.hdk_kb_writer(uuid,uuid) from public, anon, authenticated;
grant execute on function private.hdk_kb_writer(uuid,uuid) to service_role;
revoke all on function private.hdk_art_ver(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function private.hdk_art_ver(uuid,uuid,integer) to service_role;
revoke all on function private.hdk_art_can_read(uuid,uuid,public.hdk_articles) from public, anon, authenticated;
grant execute on function private.hdk_art_can_read(uuid,uuid,public.hdk_articles) to service_role;
revoke all on function private.hdk_aj(uuid,uuid,public.hdk_articles) from public, anon, authenticated;
grant execute on function private.hdk_aj(uuid,uuid,public.hdk_articles) to service_role;
revoke all on function private.hdk_art_save(uuid,public.hdk_articles,uuid,text,text) from public, anon, authenticated;
grant execute on function private.hdk_art_save(uuid,public.hdk_articles,uuid,text,text) to service_role;
revoke all on function public.hdk_article_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_article_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_article_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_article_update_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_article_submit_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.hdk_article_submit_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.hdk_article_review_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.hdk_article_review_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.hdk_article_archive_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hdk_article_archive_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.hdk_article_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_article_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_articles_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_articles_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_kb_suggest_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_kb_suggest_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_article_feedback_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.hdk_article_feedback_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.hdk_article_stats_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_article_stats_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_article_doc_add_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_article_doc_add_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.hdk_dashboard_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.hdk_dashboard_v1(uuid,uuid) to service_role;
revoke all on function public.hdk_report_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_report_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.hdk_audit_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hdk_audit_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.hdk_sweep_v1(uuid) from public, anon, authenticated;
grant execute on function public.hdk_sweep_v1(uuid) to service_role;
revoke all on function public.hdk_sweep_all_v1() from public, anon, authenticated;
grant execute on function public.hdk_sweep_all_v1() to service_role;
