-- DronaIQ Phase 5A Backend / 20261129000034
-- Per-School Hybrid RAG + Live Tool-Calling AI Chatbot:
--   * school_knowledge_docs (tenant handbooks, policies, FAQs, circulars)
--   * school_knowledge_chunks (PGlite-safe tsvector + real[] embeddings)
--   * chatbot_sessions & chatbot_messages (audited conversation history)
--
-- Security & Multi-Tenancy Invariants:
--  * Zero pgvector extension (100% PGlite compatible).
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every table.
--  * Clients (authenticated) are strictly SELECT-only; all writes go through service_role.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.

create table public.school_knowledge_docs (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  title              text not null,
  title_hi           text,
  category           text not null check (category in (
    'handbook', 'uniform', 'transport', 'admissions', 'exam_policy',
    'fee_policy', 'holiday_notice', 'circular', 'general'
  )),
  audience           text not null check (audience in ('public', 'students_parents', 'staff_only')),
  source_storage_key text check (
    source_storage_key is null
    or (source_storage_key !~* '^(https?://|data:|javascript:|file:|/)' and source_storage_key !~ '\.\.')
  ),
  raw_content        text not null,
  content_sha256     text not null,
  status             text not null default 'active' check (status in ('active', 'archived')),
  expires_on         date,
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint school_knowledge_docs_title_not_blank check (length(btrim(title)) > 0),
  constraint school_knowledge_docs_content_not_blank check (length(btrim(raw_content)) > 0),
  constraint school_knowledge_docs_tenant_id_id unique (tenant_id, id)
);

create index school_knowledge_docs_tenant_audience_idx
  on public.school_knowledge_docs (tenant_id, status, audience, category);

alter table public.school_knowledge_docs enable row level security;
alter table public.school_knowledge_docs force  row level security;

revoke all on public.school_knowledge_docs from public, anon, authenticated, service_role;
grant select on public.school_knowledge_docs to authenticated;
grant select, insert, update, delete on public.school_knowledge_docs to service_role;

create policy school_knowledge_docs_select_office on public.school_knowledge_docs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy school_knowledge_docs_select_staff on public.school_knowledge_docs
  for select to authenticated
  using (
    status = 'active' and (expires_on is null or expires_on >= current_date)
    and private.member_role_in(tenant_id, array['teacher', 'accountant', 'trustee'])
  );

create policy school_knowledge_docs_select_family on public.school_knowledge_docs
  for select to authenticated
  using (
    status = 'active' and (expires_on is null or expires_on >= current_date)
    and audience in ('public', 'students_parents')
    and private.member_role_in(tenant_id, array['parent', 'student'])
  );

-- ---------------------------------------------------------------------------

create table public.school_knowledge_chunks (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  doc_id         uuid not null,
  chunk_index    integer not null check (chunk_index >= 0),
  audience       text not null check (audience in ('public', 'students_parents', 'staff_only')),
  content        text not null,
  token_estimate integer not null check (token_estimate > 0),
  fts            tsvector generated always as (to_tsvector('simple', coalesce(content, ''))) stored,
  embedding      real[],
  created_at     timestamptz not null default now(),
  constraint school_knowledge_chunks_doc_index_unique unique (tenant_id, doc_id, chunk_index),
  foreign key (tenant_id, doc_id) references public.school_knowledge_docs (tenant_id, id) on delete cascade
);

create index school_knowledge_chunks_tenant_audience_idx
  on public.school_knowledge_chunks (tenant_id, audience);
create index school_knowledge_chunks_fts_idx
  on public.school_knowledge_chunks using gin (fts);

alter table public.school_knowledge_chunks enable row level security;
alter table public.school_knowledge_chunks force  row level security;

revoke all on public.school_knowledge_chunks from public, anon, authenticated, service_role;
grant select on public.school_knowledge_chunks to authenticated;
grant select, insert, update, delete on public.school_knowledge_chunks to service_role;

-- Office roles see every chunk (to manage the library); everyone else only sees chunks of a live document.
create policy school_knowledge_chunks_select_office on public.school_knowledge_chunks
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy school_knowledge_chunks_select_staff on public.school_knowledge_chunks
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['teacher', 'accountant', 'trustee'])
    and exists (select 1 from public.school_knowledge_docs d
                 where d.tenant_id = school_knowledge_chunks.tenant_id and d.id = school_knowledge_chunks.doc_id
                   and d.status = 'active' and (d.expires_on is null or d.expires_on >= current_date))
  );

create policy school_knowledge_chunks_select_family on public.school_knowledge_chunks
  for select to authenticated
  using (
    audience in ('public', 'students_parents')
    and private.member_role_in(tenant_id, array['parent', 'student'])
    and exists (select 1 from public.school_knowledge_docs d
                 where d.tenant_id = school_knowledge_chunks.tenant_id and d.id = school_knowledge_chunks.doc_id
                   and d.status = 'active' and d.audience in ('public', 'students_parents') and (d.expires_on is null or d.expires_on >= current_date))
  );

-- ---------------------------------------------------------------------------

create table public.chatbot_sessions (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  scope          text not null check (scope in ('public_website', 'authenticated_portal')),
  user_id        uuid,
  user_role      text not null check (user_role in ('public', 'student', 'parent', 'teacher', 'admin_staff', 'principal', 'super_admin', 'accountant', 'trustee')),
  language       text not null default 'en' check (language in ('en', 'hi')),
  created_at     timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  constraint chatbot_sessions_tenant_id_id unique (tenant_id, id),
  constraint chatbot_sessions_public_has_no_user check (
    (scope = 'public_website' and user_role = 'public' and user_id is null)
    or (scope = 'authenticated_portal' and user_id is not null)
  )
);

create index chatbot_sessions_tenant_user_idx
  on public.chatbot_sessions (tenant_id, scope, user_id, last_active_at desc);

alter table public.chatbot_sessions enable row level security;
alter table public.chatbot_sessions force  row level security;

revoke all on public.chatbot_sessions from public, anon, authenticated, service_role;
grant select on public.chatbot_sessions to authenticated;
grant select, insert, update, delete on public.chatbot_sessions to service_role;

-- Public website sessions have zero client SELECT access.
create policy chatbot_sessions_select_office on public.chatbot_sessions
  for select to authenticated
  using (
    scope = 'authenticated_portal'
    and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
  );

create policy chatbot_sessions_select_own on public.chatbot_sessions
  for select to authenticated
  using (
    scope = 'authenticated_portal'
    and user_id = (select auth.uid())
    and private.is_tenant_member(tenant_id)
  );

-- ---------------------------------------------------------------------------

create table public.chatbot_messages (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  session_id        uuid not null,
  role              text not null check (role in ('user', 'assistant')),
  content           text not null,
  citations_json    jsonb not null default '[]'::jsonb check (jsonb_typeof(citations_json) = 'array'),
  tools_called_json jsonb not null default '[]'::jsonb check (jsonb_typeof(tools_called_json) = 'array'),
  provider_used     text,
  grounded          boolean not null default true,
  created_at        timestamptz not null default now(),
  foreign key (tenant_id, session_id) references public.chatbot_sessions (tenant_id, id) on delete cascade
);

create index chatbot_messages_tenant_session_idx
  on public.chatbot_messages (tenant_id, session_id, created_at asc);

alter table public.chatbot_messages enable row level security;
alter table public.chatbot_messages force  row level security;

revoke all on public.chatbot_messages from public, anon, authenticated, service_role;
grant select on public.chatbot_messages to authenticated;
grant select, insert, update, delete on public.chatbot_messages to service_role;

create policy chatbot_messages_select_office on public.chatbot_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.chatbot_sessions s
       where s.tenant_id = chatbot_messages.tenant_id
         and s.id = chatbot_messages.session_id
         and s.scope = 'authenticated_portal'
         and private.member_role_in(chatbot_messages.tenant_id, array['super_admin', 'principal', 'admin_staff'])
    )
  );

create policy chatbot_messages_select_own on public.chatbot_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.chatbot_sessions s
       where s.tenant_id = chatbot_messages.tenant_id
         and s.id = chatbot_messages.session_id
         and s.scope = 'authenticated_portal'
         and s.user_id = (select auth.uid())
         and private.is_tenant_member(chatbot_messages.tenant_id)
    )
  );
