-- DronaIQ / 20261211000047
-- Aira, the universal school assistant:
--   * school_assistant_settings  one row per school: name, greeting, avatar, persona, theme, quick actions, languages,
--                                contact details (phone, email, WhatsApp, address, map) and safety settings
--   * school_assistant_daily_stats counts per school per day (the conversations themselves are kept in the chat
--                                store on the app server, lib/aira/chat-store.ts, so this database stays small)
--   * school_assistant_facts     the school's own facts, typed in the admin portal (fees, timings, admissions ...):
--                                the assistant answers from these, the knowledge library and live notices only
--   * chatbot_moderation_events  automatic flags and visitor reports, with evidence and a review trail
--   * chatbot_restrictions       reviewable, temporary restrictions (never a silent permanent ban) with appeals
--   * chatbot_handover_requests  "talk to the school": callbacks, visits, fee or complaint queries, with consent
--   * school_announcements       20 notice categories, a link, and an opt-out from the assistant
--
-- Invariants kept from earlier migrations: every table leads with tenant_id, RLS is enabled and forced, browsers are
-- SELECT-only (office roles), and every write goes through the service role behind permission-checked routes.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table public.school_assistant_settings (
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  enabled              boolean not null default true,
  assistant_name       text not null default 'Aira',
  tagline              text not null default 'Your School Assistant',
  greeting             text not null default 'Namaste!',
  intro                text,
  visual_style         text not null default 'premium' check (visual_style in ('premium', 'playful')),
  persona              text not null default 'friendly' check (persona in ('friendly', 'professional', 'playful', 'calm')),
  avatar_style         text not null default 'neutral' check (avatar_style in ('male', 'female', 'child', 'neutral')),
  avatar_key           text not null default 'dronaiq' check (avatar_key ~ '^(dronaiq|custom|[mfc](0[1-9]|10))$'),
  custom_avatar_mime   text check (custom_avatar_mime in ('image/svg+xml', 'image/webp', 'image/png')),
  -- base64 of a validated, sanitised file of at most 10 KB (10,240 bytes -> 13,656 base64 characters)
  custom_avatar_data   text check (custom_avatar_data is null or (length(custom_avatar_data) <= 13656 and custom_avatar_data ~ '^[A-Za-z0-9+/]+={0,2}$')),
  theme_id             text check (theme_id is null or theme_id ~ '^[a-z0-9-]{2,60}$'),
  theme_mode           text not null default 'auto' check (theme_mode in ('auto', 'light', 'dark')),
  theme_source_url     text check (theme_source_url is null or theme_source_url ~ '^https://[^\s/]+'),
  quick_actions        text[] not null default array['admissions', 'programmes', 'fees', 'facilities', 'location', 'contact']::text[],
  languages            text[] not null default array['en', 'hi']::text[],
  position             text not null default 'right' check (position in ('right', 'left')),
  widget_size          text not null default 'standard' check (widget_size in ('compact', 'standard', 'large')),
  roundness            text not null default 'round' check (roundness in ('soft', 'round', 'extra')),
  motion               text not null default 'full' check (motion in ('full', 'reduced', 'none')),
  operating_hours      text,
  handover_enabled     boolean not null default true,
  lead_capture_enabled boolean not null default true,
  -- contact details the assistant may share (phone in +91 form, email, WhatsApp, address, Google Maps link)
  contact_phone        text check (contact_phone is null or contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  contact_phone_alt    text check (contact_phone_alt is null or contact_phone_alt ~ '^\+[1-9][0-9]{7,14}$'),
  contact_email        text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  contact_whatsapp     text check (contact_whatsapp is null or contact_whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  contact_address      text check (contact_address is null or length(contact_address) <= 400),
  map_url              text check (map_url is null or map_url ~ '^https://(www\.)?(google\.[a-z.]+/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl/maps)'),
  campus_image_key     text check (campus_image_key is null or (campus_image_key !~* '^(https?://|data:|javascript:|file:|/)' and campus_image_key !~ '\.\.')),
  report_threshold     integer not null default 3 check (report_threshold between 2 and 10),
  restriction_hours    integer not null default 72 check (restriction_hours between 1 and 720),
  notify_admins        boolean not null default true,
  retention_days       integer not null default 180 check (retention_days between 30 and 730),
  updated_by           uuid,
  updated_at           timestamptz not null default now(),
  primary key (tenant_id),
  constraint school_assistant_name_ok check (length(btrim(assistant_name)) between 1 and 40),
  constraint school_assistant_tagline_ok check (length(tagline) <= 80),
  constraint school_assistant_greeting_ok check (length(greeting) <= 60 and length(coalesce(intro, '')) <= 400),
  constraint school_assistant_custom_avatar_pair check ((custom_avatar_data is null) = (custom_avatar_mime is null)),
  constraint school_assistant_custom_avatar_used check (avatar_key <> 'custom' or custom_avatar_data is not null),
  constraint school_assistant_quick_actions_ok check (
    cardinality(quick_actions) <= 12
    and quick_actions <@ array['admissions', 'programmes', 'fees', 'facilities', 'events', 'location', 'contact', 'support',
                               'transport', 'calendar', 'exams', 'holidays', 'campus', 'visit', 'callback']::text[]),
  constraint school_assistant_languages_ok check (
    cardinality(languages) between 1 and 12
    and languages <@ array['en', 'hi', 'mr', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'or', 'ur']::text[])
);

alter table public.school_assistant_settings enable row level security;
alter table public.school_assistant_settings force  row level security;
revoke all on public.school_assistant_settings from public, anon, authenticated, service_role;
grant select on public.school_assistant_settings to authenticated;
grant select, insert, update, delete on public.school_assistant_settings to service_role;

create policy school_assistant_settings_select_office on public.school_assistant_settings
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- The school's own facts
-- ---------------------------------------------------------------------------
create table public.school_assistant_facts (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  topic       text not null check (topic in (
    'contact', 'admissions', 'eligibility', 'documents', 'fees', 'timings', 'calendar', 'programmes', 'transport',
    'facilities', 'campus', 'exams', 'uniform', 'events', 'parent_support', 'faq', 'general'
  )),
  question    text not null,
  answer      text not null,
  question_hi text,
  answer_hi   text,
  keywords    text[] not null default array[]::text[],
  audience    text not null default 'public' check (audience in ('public', 'students_parents', 'staff_only')),
  link_url    text check (link_url is null or link_url ~ '^https://[^\s]+$'),
  sort_order  integer not null default 0,
  status      text not null default 'active' check (status in ('active', 'archived')),
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint school_assistant_facts_q check (length(btrim(question)) between 2 and 240),
  constraint school_assistant_facts_a check (length(btrim(answer)) between 1 and 4000),
  constraint school_assistant_facts_keywords check (cardinality(keywords) <= 20),
  constraint school_assistant_facts_tenant_id_id unique (tenant_id, id)
);
create index school_assistant_facts_tenant_idx on public.school_assistant_facts (tenant_id, status, audience, topic, sort_order);

alter table public.school_assistant_facts enable row level security;
alter table public.school_assistant_facts force  row level security;
revoke all on public.school_assistant_facts from public, anon, authenticated, service_role;
grant select on public.school_assistant_facts to authenticated;
grant select, insert, update, delete on public.school_assistant_facts to service_role;

create policy school_assistant_facts_select_office on public.school_assistant_facts
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));
create policy school_assistant_facts_select_family on public.school_assistant_facts
  for select to authenticated
  using (status = 'active' and audience in ('public', 'students_parents')
         and private.member_role_in(tenant_id, array['parent', 'student', 'teacher', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- Daily counts per school. Conversations themselves live in the chat store on the app server (SQLite), not here,
-- so the database stays small; the dashboard reads only these rows.
-- ---------------------------------------------------------------------------
create table public.school_assistant_daily_stats (
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  day            date not null,
  conversations  integer not null default 0 check (conversations >= 0),
  visitors       integer not null default 0 check (visitors >= 0),
  questions      integer not null default 0 check (questions >= 0),
  unanswered     integer not null default 0 check (unanswered >= 0),
  handovers      integer not null default 0 check (handovers >= 0),
  leads          integer not null default 0 check (leads >= 0),
  flagged        integer not null default 0 check (flagged >= 0),
  topics         jsonb not null default '{}'::jsonb check (jsonb_typeof(topics) = 'object'),
  features       jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  updated_at     timestamptz not null default now(),
  primary key (tenant_id, day)
);

alter table public.school_assistant_daily_stats enable row level security;
alter table public.school_assistant_daily_stats force  row level security;
revoke all on public.school_assistant_daily_stats from public, anon, authenticated, service_role;
grant select on public.school_assistant_daily_stats to authenticated;
grant select, insert, update, delete on public.school_assistant_daily_stats to service_role;

create policy school_assistant_daily_stats_select_office on public.school_assistant_daily_stats
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- Adds a batch of counts to one school's day in a single statement (the app sums in memory and flushes once a minute).
create or replace function private.jsonb_add_counts(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
    select k, sum(v)::int as v from (
      select key as k, value::text::int as v from jsonb_each(coalesce(a, '{}'::jsonb))
      union all
      select key, value::text::int from jsonb_each(coalesce(b, '{}'::jsonb))
    ) x group by k) y $$;

create or replace function public.aira_bump_stats(p_tenant uuid, p_day date, p_counts jsonb, p_topics jsonb default '{}'::jsonb, p_features jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.school_assistant_daily_stats as s (tenant_id, day, conversations, visitors, questions, unanswered, handovers, leads, flagged, topics, features)
  values (p_tenant, p_day,
          coalesce((p_counts->>'conversations')::int, 0), coalesce((p_counts->>'visitors')::int, 0),
          coalesce((p_counts->>'questions')::int, 0), coalesce((p_counts->>'unanswered')::int, 0),
          coalesce((p_counts->>'handovers')::int, 0), coalesce((p_counts->>'leads')::int, 0),
          coalesce((p_counts->>'flagged')::int, 0), coalesce(p_topics, '{}'::jsonb), coalesce(p_features, '{}'::jsonb))
  on conflict (tenant_id, day) do update set
    conversations = s.conversations + excluded.conversations, visitors = s.visitors + excluded.visitors,
    questions = s.questions + excluded.questions, unanswered = s.unanswered + excluded.unanswered,
    handovers = s.handovers + excluded.handovers, leads = s.leads + excluded.leads, flagged = s.flagged + excluded.flagged,
    topics = private.jsonb_add_counts(s.topics, excluded.topics),
    features = private.jsonb_add_counts(s.features, excluded.features),
    updated_at = now();
end $$;
revoke all on function public.aira_bump_stats(uuid, date, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.aira_bump_stats(uuid, date, jsonb, jsonb, jsonb) to service_role;
revoke all on function private.jsonb_add_counts(jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.jsonb_add_counts(jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Moderation: flags and reports, with evidence
-- ---------------------------------------------------------------------------
create table public.chatbot_moderation_events (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  session_id    uuid,
  message_id    uuid,
  -- whose behaviour this is about: a website visitor's hash, or a signed-in user
  subject_key   text not null check (subject_key ~ '^(v:[a-f0-9]{64}|u:[0-9a-f-]{36})$'),
  source        text not null check (source in ('auto', 'user_report', 'staff')),
  -- who reported it (for duplicate and malicious-report protection); 'system' for automatic flags
  reporter_key  text not null check (reporter_key ~ '^(system|v:[a-f0-9]{64}|u:[0-9a-f-]{36})$'),
  category      text not null check (category in (
    'abuse', 'harassment', 'threat', 'hate', 'sexual', 'bullying', 'spam', 'exploit', 'privacy_probe', 'wrong_answer', 'other'
  )),
  severity      text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  excerpt       text check (excerpt is null or length(excerpt) <= 500),
  note          text check (note is null or length(note) <= 1000),
  status        text not null default 'open' check (status in ('open', 'valid', 'dismissed')),
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint chatbot_moderation_tenant_id_id unique (tenant_id, id)
);
-- one report per reporter per message: repeat clicks and report-flooding are absorbed here
create unique index chatbot_moderation_one_report_per_message
  on public.chatbot_moderation_events (tenant_id, message_id, reporter_key) where message_id is not null;
create index chatbot_moderation_subject_idx on public.chatbot_moderation_events (tenant_id, subject_key, status, created_at desc);
create index chatbot_moderation_queue_idx on public.chatbot_moderation_events (tenant_id, status, created_at desc);

alter table public.chatbot_moderation_events enable row level security;
alter table public.chatbot_moderation_events force  row level security;
revoke all on public.chatbot_moderation_events from public, anon, authenticated, service_role;
grant select on public.chatbot_moderation_events to authenticated;
grant select, insert, update on public.chatbot_moderation_events to service_role;

create policy chatbot_moderation_select_office on public.chatbot_moderation_events
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Restrictions: temporary, reviewable, reversible, appealable
-- ---------------------------------------------------------------------------
create table public.chatbot_restrictions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  subject_key  text not null check (subject_key ~ '^(v:[a-f0-9]{64}|u:[0-9a-f-]{36})$'),
  reason       text not null check (length(btrim(reason)) between 3 and 500),
  event_ids    uuid[] not null default array[]::uuid[],
  status       text not null default 'active' check (status in ('active', 'lifted', 'expired')),
  starts_at    timestamptz not null default now(),
  ends_at      timestamptz not null,
  created_by   text not null default 'system' check (created_by ~ '^(system|u:[0-9a-f-]{36})$'),
  lifted_by    uuid,
  lifted_at    timestamptz,
  lift_note    text check (lift_note is null or length(lift_note) <= 1000),
  appeal_text  text check (appeal_text is null or length(appeal_text) <= 1000),
  appealed_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint chatbot_restrictions_window check (ends_at > starts_at),
  constraint chatbot_restrictions_temporary check (ends_at <= starts_at + interval '30 days'),
  constraint chatbot_restrictions_lift_pair check ((status = 'lifted') = (lifted_at is not null))
);
-- at most one live restriction per subject
create unique index chatbot_restrictions_one_active on public.chatbot_restrictions (tenant_id, subject_key) where status = 'active';
create index chatbot_restrictions_tenant_idx on public.chatbot_restrictions (tenant_id, status, created_at desc);

alter table public.chatbot_restrictions enable row level security;
alter table public.chatbot_restrictions force  row level security;
revoke all on public.chatbot_restrictions from public, anon, authenticated, service_role;
grant select on public.chatbot_restrictions to authenticated;
grant select, insert, update on public.chatbot_restrictions to service_role;

create policy chatbot_restrictions_select_office on public.chatbot_restrictions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Talk to the school: callbacks, visits, fee or complaint queries (only with the person's consent)
-- ---------------------------------------------------------------------------
create table public.chatbot_handover_requests (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  session_id      uuid,
  kind            text not null check (kind in ('callback', 'visit', 'admission', 'fees', 'complaint', 'general')),
  department      text not null default 'office' check (department in ('office', 'admissions', 'accounts', 'principal', 'transport')),
  contact_name    text not null check (length(btrim(contact_name)) between 2 and 80),
  phone           text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  email           text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  child_class     text check (child_class is null or length(child_class) <= 40),
  preferred_time  text check (preferred_time is null or length(preferred_time) <= 80),
  message         text check (message is null or length(message) <= 1000),
  consent         boolean not null check (consent),
  consent_text    text not null,
  admission_lead_id uuid,
  status          text not null default 'new' check (status in ('new', 'in_progress', 'closed')),
  handled_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index chatbot_handover_tenant_idx on public.chatbot_handover_requests (tenant_id, status, created_at desc);

alter table public.chatbot_handover_requests enable row level security;
alter table public.chatbot_handover_requests force  row level security;
revoke all on public.chatbot_handover_requests from public, anon, authenticated, service_role;
grant select on public.chatbot_handover_requests to authenticated;
grant select, insert, update on public.chatbot_handover_requests to service_role;

create policy chatbot_handover_select_office on public.chatbot_handover_requests
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Notices: the 20 categories (the older seven stay valid), a link, and whether the assistant may quote it
-- ---------------------------------------------------------------------------
alter table public.school_announcements drop constraint if exists school_announcements_category_check;
alter table public.school_announcements add constraint school_announcements_category_check check (category in (
  'general', 'academic', 'exam', 'fee', 'transport', 'holiday', 'emergency',
  'emergency_holiday', 'exam_schedule', 'exam_results', 'ptm', 'admissions', 'fee_reminder', 'fee_due_change',
  'event', 'sports_day', 'annual_function', 'school_trip', 'weather_closure', 'document_deadline', 'timing_change',
  'uniform', 'health_camp', 'urgent_admin'
));
alter table public.school_announcements add column link_url text check (link_url is null or link_url ~ '^https://[^\s]+$');
alter table public.school_announcements add column show_in_assistant boolean not null default true;
alter table public.school_announcements add constraint school_announcements_expiry_after_publish
  check (expires_at is null or expires_at > publish_at) not valid;

