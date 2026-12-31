-- DronaIQ Module 18 / 018001 — Communication platform core.
--
-- Builds on what already exists and does not replace it:
--   * public.domain_events + emit_domain_event / events_claim / events_mark   (event outbox, 20261128000004 and 012)
--   * public.message_logs / notification_* (WhatsApp prepaid dispatcher, 012), public.webhook_events + webhook_record (inbox, 012)
--   * public.comms_* (TRAI DLT / WhatsApp broadcasts, 043), public.in_app_notifications (027), public.push_subscriptions (046)
--
-- Adds only what was missing: one per-message outbox for every channel (in-app, email, SMS, WhatsApp, push) with leases, backoff,
-- dead-letter and provider-confirmed delivery states; versioned multilingual templates; contact verification, preferences and quiet hours;
-- quotas and per-recipient limits; four-eyes emergency broadcasts; a hash-chained audit trail; and read-only analytics.
-- Every table has forced RLS. Clients can read what the policies allow and write nothing; all writes are security-definer functions.

-- ---------------------------------------------------------------------------
-- Audit trail: append-only and hash-chained per school (an altered or removed row breaks the chain).
-- ---------------------------------------------------------------------------
create table public.comms_audit_events (
  id            bigint generated always as identity primary key,
  tenant_id     uuid not null references public.tenants(id),
  seq           bigint not null,
  actor_user_id uuid,
  actor_role    text not null default 'system',
  action        text not null,
  resource_type text not null,
  resource_id   text,
  details       jsonb not null default '{}'::jsonb,
  prev_hash     text not null,
  row_hash      text not null,
  created_at    timestamptz not null default now(),
  constraint comms_audit_events_seq unique (tenant_id, seq),
  constraint comms_audit_events_details_object check (jsonb_typeof(details) = 'object')
);

create function private.comms_audit_guard() returns trigger language plpgsql as $$
begin raise exception 'communication audit history is append-only' using errcode = '42501'; end $$;
revoke all on function private.comms_audit_guard() from public, anon, authenticated;
create trigger comms_audit_events_no_change before update or delete on public.comms_audit_events for each row execute function private.comms_audit_guard();
create trigger comms_audit_events_no_truncate before truncate on public.comms_audit_events for each statement execute function private.comms_audit_guard();

create function private.comms_audit(p_tenant_id uuid, p_actor uuid, p_role text, p_action text, p_type text, p_id text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_seq bigint; v_prev text; v_hash text; v_at timestamptz := clock_timestamp(); v_d jsonb := coalesce(p_details, '{}'::jsonb);
begin
  perform pg_advisory_xact_lock(hashtextextended('comms-audit:' || p_tenant_id::text, 18));
  select a.seq, a.row_hash into v_seq, v_prev from public.comms_audit_events a where a.tenant_id = p_tenant_id order by a.seq desc limit 1;
  v_seq := coalesce(v_seq, 0) + 1; v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := encode(sha256(convert_to(concat_ws('|', p_tenant_id::text, v_seq::text, coalesce(p_actor::text, ''), coalesce(p_role, 'system'), p_action, p_type, coalesce(p_id, ''), v_d::text, v_prev, to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'utf8')), 'hex');
  insert into public.comms_audit_events (tenant_id, seq, actor_user_id, actor_role, action, resource_type, resource_id, details, prev_hash, row_hash, created_at)
  values (p_tenant_id, v_seq, p_actor, coalesce(p_role, 'system'), p_action, p_type, p_id, v_d, v_prev, v_hash, v_at);
end $$;
revoke all on function private.comms_audit(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- Verifies the chain for one school; returns the first broken sequence number, or null when intact.
create function public.comms_audit_verify_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_prev text := repeat('0', 64); v_expect text; v_n bigint := 0;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal']);
  for r in select * from public.comms_audit_events where tenant_id = p_tenant_id order by seq loop
    v_n := v_n + 1;
    v_expect := encode(sha256(convert_to(concat_ws('|', r.tenant_id::text, r.seq::text, coalesce(r.actor_user_id::text, ''), r.actor_role, r.action, r.resource_type, coalesce(r.resource_id, ''), r.details::text, r.prev_hash, to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'utf8')), 'hex');
    if r.seq <> v_n or r.prev_hash <> v_prev or r.row_hash <> v_expect then return jsonb_build_object('intact', false, 'first_broken_seq', r.seq, 'checked', v_n); end if;
    v_prev := r.row_hash;
  end loop;
  return jsonb_build_object('intact', true, 'checked', v_n);
end $$;
revoke all on function public.comms_audit_verify_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_audit_verify_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Versioned, multilingual, tenant-specific templates. An approved version never changes; a new wording is a new version.
-- ---------------------------------------------------------------------------
create table public.comms_template_versions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  template_key  text not null check (template_key ~ '^[a-z][a-z0-9_.]{1,63}$'),
  channel       text not null check (channel in ('in_app','email','sms','whatsapp','push')),
  locale        text not null check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  version       integer not null check (version >= 1),
  category      text not null check (category in ('critical','transactional','service','promotional','authentication')),
  subject       text check (subject is null or char_length(subject) <= 200),
  body          text not null check (char_length(btrim(body)) between 1 and 5000),
  variable_keys text[] not null default '{}',
  status        text not null default 'draft' check (status in ('draft','approved','retired')),
  created_by    uuid,
  approved_by   uuid,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint comms_template_versions_unique unique (tenant_id, template_key, channel, locale, version),
  constraint comms_template_versions_tenant_id_id unique (tenant_id, id),
  constraint comms_template_versions_vars_nonnull check (array_position(variable_keys, null) is null),
  constraint comms_template_versions_approval check ((status = 'draft') or approved_by is not null or status = 'retired'),
  constraint comms_template_versions_four_eyes check (approved_by is null or created_by is null or approved_by <> created_by)
);

create function private.comms_tpl_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'an approved template version cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.body is distinct from old.body or new.subject is distinct from old.subject or new.variable_keys is distinct from old.variable_keys
     or new.category is distinct from old.category or new.locale is distinct from old.locale or new.channel is distinct from old.channel
     or new.template_key is distinct from old.template_key or new.version is distinct from old.version) then
    raise exception 'an approved template version is immutable; publish a new version' using errcode = '42501';
  end if;
  if old.status = 'retired' and new.status <> 'retired' then raise exception 'a retired template version cannot be reused' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.comms_tpl_guard() from public, anon, authenticated;
create trigger comms_template_versions_guard before update or delete on public.comms_template_versions for each row execute function private.comms_tpl_guard();

-- Every {{name}} in the body and subject must be a declared variable, and every declared variable must be used.
create function private.comms_tpl_placeholders(p_text text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}') from regexp_matches(coalesce(p_text, ''), '\{\{\s*([a-z][a-z0-9_]{0,40})\s*\}\}', 'g') as m
$$;
revoke all on function private.comms_tpl_placeholders(text) from public, anon, authenticated;

create function public.comms_tpl_version_create_v1(p_tenant_id uuid, p_actor_id uuid, p_key text, p_channel text, p_locale text, p_category text, p_subject text, p_body text, p_variable_keys text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text; v_next integer; v_row public.comms_template_versions%rowtype; v_used text[]; v_vars text[] := coalesce(p_variable_keys, '{}');
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  v_used := private.comms_tpl_placeholders(coalesce(p_subject, '') || ' ' || p_body);
  if exists (select 1 from unnest(v_used) u where u <> all (v_vars)) then raise exception 'the text uses a variable that is not declared' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comms-tpl:' || p_tenant_id::text || p_key || p_channel || p_locale, 18));
  select coalesce(max(version), 0) + 1 into v_next from public.comms_template_versions where tenant_id = p_tenant_id and template_key = p_key and channel = p_channel and locale = p_locale;
  insert into public.comms_template_versions (tenant_id, template_key, channel, locale, version, category, subject, body, variable_keys, created_by)
  values (p_tenant_id, p_key, p_channel, p_locale, v_next, p_category, p_subject, p_body, v_vars, p_actor_id) returning * into v_row;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'template.version_created', 'comms_template_versions', v_row.id::text, jsonb_build_object('key', p_key, 'channel', p_channel, 'locale', p_locale, 'version', v_next));
  return to_jsonb(v_row);
end $$;
revoke all on function public.comms_tpl_version_create_v1(uuid, uuid, text, text, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.comms_tpl_version_create_v1(uuid, uuid, text, text, text, text, text, text, text[]) to service_role;

create function public.comms_tpl_version_approve_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_row public.comms_template_versions%rowtype;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal']);
  select * into v_row from public.comms_template_versions where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'template version not found' using errcode = 'P0404'; end if;
  if v_row.status = 'approved' then return to_jsonb(v_row) || jsonb_build_object('replayed', true); end if;
  if v_row.status <> 'draft' then raise exception 'only a draft can be approved' using errcode = 'P0409'; end if;
  if v_row.created_by = p_actor_id then raise exception 'a template must be approved by someone other than its author' using errcode = '42501'; end if;
  update public.comms_template_versions set status = 'retired'
   where tenant_id = p_tenant_id and template_key = v_row.template_key and channel = v_row.channel and locale = v_row.locale and status = 'approved' and id <> p_id;
  update public.comms_template_versions set status = 'approved', approved_by = p_actor_id, approved_at = now() where id = p_id returning * into v_row;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'template.version_approved', 'comms_template_versions', p_id::text, jsonb_build_object('key', v_row.template_key, 'version', v_row.version));
  return to_jsonb(v_row) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.comms_tpl_version_approve_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_tpl_version_approve_v1(uuid, uuid, uuid) to service_role;

-- The approved version in the wanted language, or in English when that language has none.
create function private.comms_tpl_resolve(p_tenant_id uuid, p_key text, p_channel text, p_locale text) returns public.comms_template_versions
language sql stable security definer set search_path = '' as $$
  select t.* from public.comms_template_versions t
   where t.tenant_id = p_tenant_id and t.template_key = p_key and t.channel = p_channel and t.status = 'approved' and t.locale in (coalesce(p_locale, 'en'), 'en')
   order by (t.locale = coalesce(p_locale, 'en')) desc, t.version desc limit 1
$$;
revoke all on function private.comms_tpl_resolve(uuid, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Contacts, verification, preferences, quiet hours
-- ---------------------------------------------------------------------------
create table public.comms_contact_points (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  owner_kind       text not null check (owner_kind in ('user','guardian')),
  owner_id         uuid not null,
  channel          text not null check (channel in ('email','sms','whatsapp')),
  value            text not null,
  value_masked     text not null,
  status           text not null default 'unverified' check (status in ('unverified','pending','verified','revoked')),
  code_hash        text,
  code_expires_at  timestamptz,
  code_attempts    integer not null default 0,
  code_requests    integer not null default 0,
  code_window_at   timestamptz,
  verified_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint comms_contact_points_unique unique (tenant_id, owner_kind, owner_id, channel, value),
  constraint comms_contact_points_tenant_id_id unique (tenant_id, id),
  constraint comms_contact_points_value_format check (
    (channel = 'email' and value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and value = lower(value) and char_length(value) <= 254)
    or (channel in ('sms','whatsapp') and value ~ '^\+91[6-9][0-9]{9}$')),
  constraint comms_contact_points_verified_pair check ((status = 'verified') = (verified_at is not null) or status = 'revoked')
);

create table public.comms_preferences (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  owner_kind text not null check (owner_kind in ('user','guardian')),
  owner_id   uuid not null,
  channel    text not null check (channel in ('in_app','email','sms','whatsapp','push')),
  -- 'all' is a channel-wide stop (STOP keyword or settings); it also blocks critical messages on email, SMS and WhatsApp.
  category   text not null check (category in ('all','transactional','service','promotional')),
  opted_in   boolean not null,
  source     text not null check (source in ('self','school_admin','provider_stop','import')),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, owner_kind, owner_id, channel, category)
);

create table public.comms_quiet_hours (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  owner_kind text not null check (owner_kind in ('user','guardian')),
  owner_id   uuid not null,
  starts_at  time not null,
  ends_at    time not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, owner_kind, owner_id),
  constraint comms_quiet_hours_distinct check (starts_at <> ends_at)
);

create table public.comms_quotas (
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  channel      text not null check (channel in ('in_app','email','sms','whatsapp','push')),
  daily_limit  integer not null check (daily_limit >= 0),
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, channel)
);

create table public.comms_usage_daily (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  day       date not null,
  channel   text not null,
  used      integer not null default 0,
  primary key (tenant_id, day, channel)
);

-- ---------------------------------------------------------------------------
-- Emergency broadcasts (four-eyes) and the per-message outbox
-- ---------------------------------------------------------------------------
create table public.comms_emergencies (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 1 and 160),
  body          text not null check (char_length(btrim(body)) between 1 and 1000),
  severity      text not null check (severity in ('high','critical')),
  audience_type text not null check (audience_type in ('all_school','class_section','transport_route','custom_students')),
  audience_filter jsonb not null default '{}'::jsonb check (jsonb_typeof(audience_filter) = 'object'),
  channels      text[] not null check (cardinality(channels) between 1 and 5 and channels <@ array['in_app','email','sms','whatsapp','push']),
  source_type   text,
  source_ref    text,
  status        text not null default 'pending_approval' check (status in ('pending_approval','approved','released','rejected','cancelled')),
  created_by    uuid,
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text,
  released_by   uuid,
  released_at   timestamptz,
  recipient_count integer not null default 0,
  created_at    timestamptz not null default now(),
  constraint comms_emergencies_tenant_id_id unique (tenant_id, id),
  constraint comms_emergencies_four_eyes check (decided_by is null or created_by is null or decided_by <> created_by),
  constraint comms_emergencies_decision check ((status in ('approved','released','rejected')) = (decided_by is not null) or status = 'cancelled')
);
create unique index comms_emergencies_source_unique on public.comms_emergencies (tenant_id, source_type, source_ref) where source_type is not null and source_ref is not null;

create function private.comms_emergency_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'emergency broadcasts are kept for audit' using errcode = '42501'; end if;
  if new.title is distinct from old.title or new.body is distinct from old.body or new.severity is distinct from old.severity or new.audience_type is distinct from old.audience_type
     or new.audience_filter is distinct from old.audience_filter or new.channels is distinct from old.channels or new.created_by is distinct from old.created_by then
    raise exception 'an emergency broadcast cannot be edited; cancel it and create a new one' using errcode = '42501';
  end if;
  if old.status in ('rejected','cancelled') and new.status <> old.status then raise exception 'this emergency broadcast is closed' using errcode = 'P0409'; end if;
  if old.status = 'released' and new.status not in ('released','cancelled') then raise exception 'this emergency broadcast is closed' using errcode = 'P0409'; end if;   -- a released one can still be recalled
  return new;
end $$;
revoke all on function private.comms_emergency_guard() from public, anon, authenticated;
create trigger comms_emergencies_guard before update or delete on public.comms_emergencies for each row execute function private.comms_emergency_guard();

create table public.comms_outbox (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  channel            text not null check (channel in ('in_app','email','sms','whatsapp','push')),
  category           text not null check (category in ('critical','transactional','service','promotional','authentication')),
  recipient_kind     text not null check (recipient_kind in ('user','guardian')),
  recipient_id       uuid not null,
  contact_point_id   uuid,
  template_key       text,
  template_version   integer,
  locale             text not null default 'en',
  payload            jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  dedupe_key         text not null check (char_length(dedupe_key) between 1 and 200),
  source_type        text,
  source_event_id    uuid,
  emergency_id       uuid,
  status             text not null default 'queued' check (status in ('queued','claimed','sent','delivered','read','acknowledged','failed','dead_letter','suppressed','cancelled')),
  suppress_reason    text,
  attempts           integer not null default 0 check (attempts >= 0),
  max_attempts       integer not null default 5 check (max_attempts between 1 and 10),
  next_attempt_at    timestamptz not null default now(),
  claim_token        uuid,
  claimed_at         timestamptz,
  lease_expires_at   timestamptz,
  provider           text,
  provider_message_id text,
  error_code         text,
  cost_paise         integer not null default 0 check (cost_paise >= 0),
  sent_at            timestamptz,
  delivered_at       timestamptz,
  read_at            timestamptz,
  acknowledged_at    timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint comms_outbox_dedupe unique (tenant_id, dedupe_key),
  constraint comms_outbox_tenant_id_id unique (tenant_id, id),
  constraint comms_outbox_template_or_emergency check (emergency_id is not null or template_key is not null),
  constraint comms_outbox_claim_shape check ((status = 'claimed') = (claim_token is not null and lease_expires_at is not null)),
  constraint comms_outbox_suppress_reason check ((status = 'suppressed') = (suppress_reason is not null)),
  foreign key (tenant_id, emergency_id) references public.comms_emergencies (tenant_id, id)
);
create index comms_outbox_due_idx on public.comms_outbox (next_attempt_at, created_at) where status in ('queued','claimed');
create index comms_outbox_recipient_idx on public.comms_outbox (tenant_id, recipient_kind, recipient_id, channel, created_at desc);
create index comms_outbox_tenant_created_idx on public.comms_outbox (tenant_id, created_at desc);
create unique index comms_outbox_provider_id_idx on public.comms_outbox (tenant_id, provider, provider_message_id) where provider_message_id is not null;

-- ---------------------------------------------------------------------------
-- RLS: forced everywhere; clients may read, nothing writes except the functions below.
-- ---------------------------------------------------------------------------
alter table public.comms_audit_events enable row level security;
alter table public.comms_audit_events force row level security;
revoke all on public.comms_audit_events from public, anon, authenticated, service_role;
grant select on public.comms_audit_events to service_role;
alter table public.comms_template_versions enable row level security;
alter table public.comms_template_versions force row level security;
revoke all on public.comms_template_versions from public, anon, authenticated, service_role;
grant select on public.comms_template_versions to service_role;
alter table public.comms_contact_points enable row level security;
alter table public.comms_contact_points force row level security;
revoke all on public.comms_contact_points from public, anon, authenticated, service_role;
grant select on public.comms_contact_points to service_role;
alter table public.comms_preferences enable row level security;
alter table public.comms_preferences force row level security;
revoke all on public.comms_preferences from public, anon, authenticated, service_role;
grant select on public.comms_preferences to service_role;
alter table public.comms_quiet_hours enable row level security;
alter table public.comms_quiet_hours force row level security;
revoke all on public.comms_quiet_hours from public, anon, authenticated, service_role;
grant select on public.comms_quiet_hours to service_role;
alter table public.comms_quotas enable row level security;
alter table public.comms_quotas force row level security;
revoke all on public.comms_quotas from public, anon, authenticated, service_role;
grant select on public.comms_quotas to service_role;
alter table public.comms_usage_daily enable row level security;
alter table public.comms_usage_daily force row level security;
revoke all on public.comms_usage_daily from public, anon, authenticated, service_role;
grant select on public.comms_usage_daily to service_role;
alter table public.comms_emergencies enable row level security;
alter table public.comms_emergencies force row level security;
revoke all on public.comms_emergencies from public, anon, authenticated, service_role;
grant select on public.comms_emergencies to service_role;
alter table public.comms_outbox enable row level security;
alter table public.comms_outbox force row level security;
revoke all on public.comms_outbox from public, anon, authenticated, service_role;
grant select on public.comms_outbox to service_role;

grant select on public.comms_audit_events, public.comms_template_versions, public.comms_quotas, public.comms_emergencies to authenticated;
grant select on public.comms_preferences, public.comms_quiet_hours to authenticated;
-- No client ever reads the raw contact value, the verification code hash, the claim token or the message variables.
grant select (id, tenant_id, owner_kind, owner_id, channel, value_masked, status, verified_at, created_at, updated_at) on public.comms_contact_points to authenticated;
grant select (id, tenant_id, channel, category, recipient_kind, recipient_id, template_key, template_version, locale, source_type, emergency_id, status, suppress_reason, attempts,
  next_attempt_at, provider, error_code, cost_paise, sent_at, delivered_at, read_at, acknowledged_at, created_at, updated_at) on public.comms_outbox to authenticated;

create function private.comms_is_staff(p_tenant_id uuid, p_roles text[] default array['super_admin','principal','admin_staff']) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role::text = any (p_roles))
$$;
revoke all on function private.comms_is_staff(uuid, text[]) from public, anon;
grant execute on function private.comms_is_staff(uuid, text[]) to authenticated, service_role;

create function private.comms_owns(p_tenant_id uuid, p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_kind = 'user' and p_id = (select auth.uid()))
      or (p_kind = 'guardian' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_id and g.user_id = (select auth.uid())))
$$;
revoke all on function private.comms_owns(uuid, text, uuid) from public, anon;
grant execute on function private.comms_owns(uuid, text, uuid) to authenticated, service_role;

create policy comms_audit_select on public.comms_audit_events for select to authenticated using (private.comms_is_staff(tenant_id, array['super_admin','principal']));
create policy comms_templates_select on public.comms_template_versions for select to authenticated using (private.comms_is_staff(tenant_id));
create policy comms_quotas_select on public.comms_quotas for select to authenticated using (private.comms_is_staff(tenant_id));
create policy comms_emergencies_select on public.comms_emergencies for select to authenticated using (private.comms_is_staff(tenant_id));
create policy comms_contacts_select on public.comms_contact_points for select to authenticated using (private.comms_owns(tenant_id, owner_kind, owner_id) or private.comms_is_staff(tenant_id));
create policy comms_preferences_select on public.comms_preferences for select to authenticated using (private.comms_owns(tenant_id, owner_kind, owner_id) or private.comms_is_staff(tenant_id));
create policy comms_quiet_select on public.comms_quiet_hours for select to authenticated using (private.comms_owns(tenant_id, owner_kind, owner_id) or private.comms_is_staff(tenant_id));
create policy comms_outbox_select on public.comms_outbox for select to authenticated using (private.comms_owns(tenant_id, recipient_kind, recipient_id) or private.comms_is_staff(tenant_id));

-- ---------------------------------------------------------------------------
-- Who may change a contact, preference or quiet-hours row: the owner, or school staff for guardians.
-- ---------------------------------------------------------------------------
create function private.comms_assert_owner_or_staff(p_tenant_id uuid, p_actor uuid, p_kind text, p_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.fin_actor_role(p_tenant_id, p_actor);
begin
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'user' then
    if p_id = p_actor or v_role in ('super_admin','principal','admin_staff') then
      if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_id and m.status = 'active') then raise exception 'recipient not found' using errcode = 'P0404'; end if;
      return v_role;
    end if;
  else
    if not exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_id) then raise exception 'recipient not found' using errcode = 'P0404'; end if;
    if v_role in ('super_admin','principal','admin_staff') or exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_id and g.user_id = p_actor) then return v_role; end if;
  end if;
  raise exception 'not allowed' using errcode = '42501';
end $$;
revoke all on function private.comms_assert_owner_or_staff(uuid, uuid, text, uuid) from public, anon, authenticated;

create function public.comms_contact_register_v1(p_tenant_id uuid, p_actor_id uuid, p_owner_kind text, p_owner_id uuid, p_channel text, p_value text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_value text := case when p_channel = 'email' then lower(btrim(p_value)) else btrim(p_value) end; v_row public.comms_contact_points%rowtype; v_mask text;
begin
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, p_owner_kind, p_owner_id);
  v_mask := case when p_channel = 'email' then left(split_part(v_value, '@', 1), 1) || '***@' || split_part(v_value, '@', 2) else '+91******' || right(v_value, 4) end;
  insert into public.comms_contact_points (tenant_id, owner_kind, owner_id, channel, value, value_masked) values (p_tenant_id, p_owner_kind, p_owner_id, p_channel, v_value, v_mask)
  on conflict (tenant_id, owner_kind, owner_id, channel, value) do update set updated_at = now() returning * into v_row;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'contact.registered', 'comms_contact_points', v_row.id::text, jsonb_build_object('channel', p_channel, 'owner_kind', p_owner_kind));
  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'value_masked', v_row.value_masked);
exception when check_violation then raise exception 'the contact is not valid for this channel' using errcode = '22023';
end $$;
revoke all on function public.comms_contact_register_v1(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.comms_contact_register_v1(uuid, uuid, text, uuid, text, text) to service_role;

-- The caller stores only a keyed hash of the code. At most 5 codes an hour per contact.
create function public.comms_contact_code_issue_v1(p_tenant_id uuid, p_actor_id uuid, p_contact_id uuid, p_code_hash text, p_ttl_seconds integer default 600, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.comms_contact_points%rowtype; v_role text;
begin
  select * into v_c from public.comms_contact_points where tenant_id = p_tenant_id and id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0404'; end if;
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, v_c.owner_kind, v_c.owner_id);
  if v_c.status = 'revoked' then raise exception 'this contact was revoked' using errcode = 'P0409'; end if;
  if p_code_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid code hash' using errcode = '22023'; end if;
  if v_c.code_window_at is null or v_c.code_window_at < p_now - interval '1 hour' then v_c.code_requests := 0; v_c.code_window_at := p_now; end if;
  if v_c.code_requests >= 5 then raise exception 'too many verification codes; try again later' using errcode = 'P0409'; end if;
  update public.comms_contact_points set status = case when status = 'verified' then status else 'pending' end, code_hash = p_code_hash, code_expires_at = p_now + make_interval(secs => greatest(60, least(p_ttl_seconds, 1800))),
    code_attempts = 0, code_requests = v_c.code_requests + 1, code_window_at = v_c.code_window_at, updated_at = now() where id = p_contact_id;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'contact.code_issued', 'comms_contact_points', p_contact_id::text, '{}'::jsonb);
  return jsonb_build_object('id', p_contact_id, 'channel', v_c.channel);
end $$;
revoke all on function public.comms_contact_code_issue_v1(uuid, uuid, uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_contact_code_issue_v1(uuid, uuid, uuid, text, integer, timestamptz) to service_role;

-- A wrong code is counted (so this returns false instead of raising, which would undo the count); five wrong codes burn the code.
create function public.comms_contact_verify_v1(p_tenant_id uuid, p_actor_id uuid, p_contact_id uuid, p_code_hash text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.comms_contact_points%rowtype; v_role text;
begin
  select * into v_c from public.comms_contact_points where tenant_id = p_tenant_id and id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0404'; end if;
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, v_c.owner_kind, v_c.owner_id);
  if v_c.status = 'revoked' then raise exception 'this contact was revoked' using errcode = 'P0409'; end if;
  if v_c.code_hash is null or v_c.code_expires_at < p_now or v_c.code_attempts >= 5 then return jsonb_build_object('verified', false, 'reason', 'code_expired_or_locked'); end if;
  if v_c.code_hash <> p_code_hash then
    update public.comms_contact_points set code_attempts = code_attempts + 1, code_hash = case when code_attempts + 1 >= 5 then null else code_hash end, updated_at = now() where id = p_contact_id;
    return jsonb_build_object('verified', false, 'reason', 'wrong_code');
  end if;
  update public.comms_contact_points set status = 'verified', verified_at = p_now, code_hash = null, code_expires_at = null, code_attempts = 0, updated_at = now() where id = p_contact_id;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'contact.verified', 'comms_contact_points', p_contact_id::text, jsonb_build_object('channel', v_c.channel));
  return jsonb_build_object('verified', true);
end $$;
revoke all on function public.comms_contact_verify_v1(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_contact_verify_v1(uuid, uuid, uuid, text, timestamptz) to service_role;

create function public.comms_contact_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_contact_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.comms_contact_points%rowtype; v_role text; v_n integer;
begin
  select * into v_c from public.comms_contact_points where tenant_id = p_tenant_id and id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0404'; end if;
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, v_c.owner_kind, v_c.owner_id);
  update public.comms_contact_points set status = 'revoked', code_hash = null, updated_at = now() where id = p_contact_id;
  update public.comms_outbox set status = 'suppressed', suppress_reason = 'contact_revoked', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now()
   where tenant_id = p_tenant_id and contact_point_id = p_contact_id and status in ('queued','claimed');
  get diagnostics v_n = row_count;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'contact.revoked', 'comms_contact_points', p_contact_id::text, jsonb_build_object('suppressed', v_n));
  return jsonb_build_object('revoked', true, 'suppressed', v_n);
end $$;
revoke all on function public.comms_contact_revoke_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_contact_revoke_v1(uuid, uuid, uuid) to service_role;

-- Consent changes take effect at once: messages already waiting for this person and channel are suppressed, not delivered later.
create function public.comms_pref_set_v1(p_tenant_id uuid, p_actor_id uuid, p_owner_kind text, p_owner_id uuid, p_channel text, p_category text, p_opted_in boolean, p_source text default 'self') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_n integer := 0;
begin
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, p_owner_kind, p_owner_id);
  if p_source not in ('self','school_admin','import') then raise exception 'invalid source' using errcode = '22023'; end if;
  insert into public.comms_preferences (tenant_id, owner_kind, owner_id, channel, category, opted_in, source) values (p_tenant_id, p_owner_kind, p_owner_id, p_channel, p_category, p_opted_in, p_source)
  on conflict (tenant_id, owner_kind, owner_id, channel, category) do update set opted_in = excluded.opted_in, source = excluded.source, updated_at = now();
  if not p_opted_in then
    update public.comms_outbox set status = 'suppressed', suppress_reason = 'opted_out', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now()
     where tenant_id = p_tenant_id and recipient_kind = p_owner_kind and recipient_id = p_owner_id and channel = p_channel and status in ('queued','claimed')
       and category <> 'critical' and (p_category = 'all' or category = p_category);
    get diagnostics v_n = row_count;
  end if;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, case when p_opted_in then 'preference.opted_in' else 'preference.opted_out' end, 'comms_preferences', p_owner_id::text,
    jsonb_build_object('channel', p_channel, 'category', p_category, 'suppressed', v_n));
  return jsonb_build_object('opted_in', p_opted_in, 'suppressed', v_n);
end $$;
revoke all on function public.comms_pref_set_v1(uuid, uuid, text, uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.comms_pref_set_v1(uuid, uuid, text, uuid, text, text, boolean, text) to service_role;

-- A provider STOP keyword: a channel-wide stop for the guardian that owns the number. No actor; the webhook has already been authenticated.
create function public.comms_provider_stop_v1(p_tenant_id uuid, p_channel text, p_phone text) returns integer
language plpgsql security definer set search_path = '' as $$
declare g record; v_n integer := 0; v_s integer;
begin
  if p_channel not in ('sms','whatsapp') then raise exception 'invalid channel' using errcode = '22023'; end if;
  for g in select id from public.guardians where tenant_id = p_tenant_id and phone = p_phone loop
    insert into public.comms_preferences (tenant_id, owner_kind, owner_id, channel, category, opted_in, source) values (p_tenant_id, 'guardian', g.id, p_channel, 'all', false, 'provider_stop')
    on conflict (tenant_id, owner_kind, owner_id, channel, category) do update set opted_in = false, source = 'provider_stop', updated_at = now();
    update public.comms_outbox set status = 'suppressed', suppress_reason = 'opted_out', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now()
     where tenant_id = p_tenant_id and recipient_kind = 'guardian' and recipient_id = g.id and channel = p_channel and status in ('queued','claimed');
    get diagnostics v_s = row_count; v_n := v_n + v_s;
    perform private.comms_audit(p_tenant_id, null, 'system', 'preference.provider_stop', 'comms_preferences', g.id::text, jsonb_build_object('channel', p_channel, 'suppressed', v_s));
  end loop;
  return v_n;
end $$;
revoke all on function public.comms_provider_stop_v1(uuid, text, text) from public, anon, authenticated;
grant execute on function public.comms_provider_stop_v1(uuid, text, text) to service_role;

create function public.comms_quiet_hours_set_v1(p_tenant_id uuid, p_actor_id uuid, p_owner_kind text, p_owner_id uuid, p_starts time, p_ends time) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := private.comms_assert_owner_or_staff(p_tenant_id, p_actor_id, p_owner_kind, p_owner_id);
  if p_starts = p_ends then raise exception 'quiet hours need different start and end times' using errcode = '22023'; end if;
  insert into public.comms_quiet_hours (tenant_id, owner_kind, owner_id, starts_at, ends_at) values (p_tenant_id, p_owner_kind, p_owner_id, p_starts, p_ends)
  on conflict (tenant_id, owner_kind, owner_id) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, updated_at = now();
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'quiet_hours.set', 'comms_quiet_hours', p_owner_id::text, jsonb_build_object('starts', p_starts, 'ends', p_ends));
  return jsonb_build_object('starts', p_starts, 'ends', p_ends);
end $$;
revoke all on function public.comms_quiet_hours_set_v1(uuid, uuid, text, uuid, time, time) from public, anon, authenticated;
grant execute on function public.comms_quiet_hours_set_v1(uuid, uuid, text, uuid, time, time) to service_role;

create function public.comms_quota_set_v1(p_tenant_id uuid, p_actor_id uuid, p_channel text, p_daily_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_daily_limit is null or p_daily_limit < 0 or p_daily_limit > 1000000 then raise exception 'invalid limit' using errcode = '22023'; end if;
  insert into public.comms_quotas (tenant_id, channel, daily_limit, updated_by) values (p_tenant_id, p_channel, p_daily_limit, p_actor_id)
  on conflict (tenant_id, channel) do update set daily_limit = excluded.daily_limit, updated_by = excluded.updated_by, updated_at = now();
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'quota.set', 'comms_quotas', p_channel, jsonb_build_object('daily_limit', p_daily_limit));
  return jsonb_build_object('channel', p_channel, 'daily_limit', p_daily_limit);
end $$;
revoke all on function public.comms_quota_set_v1(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.comms_quota_set_v1(uuid, uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Delivery policy: consent, verification, quiet hours, per-recipient limit. Evaluated when a message is queued AND again when it is claimed,
-- so a revocation made after queueing still stops the message.
-- ---------------------------------------------------------------------------
create function private.comms_delivery_policy(p_tenant_id uuid, p_channel text, p_category text, p_kind text, p_id uuid, p_contact_id uuid, p_emergency boolean, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_c public.comms_contact_points%rowtype; v_start time; v_end time; v_local time; v_in boolean; v_next timestamptz; v_pref boolean; v_legacy boolean;
  v_external boolean := p_channel in ('email','sms','whatsapp');
begin
  -- 1. a channel-wide stop is final on external channels, even for critical messages
  if v_external then
    select opted_in into v_pref from public.comms_preferences where tenant_id = p_tenant_id and owner_kind = p_kind and owner_id = p_id and channel = p_channel and category = 'all';
    if v_pref is false then return jsonb_build_object('allow', false, 'reason', 'channel_stopped'); end if;
    if p_kind = 'guardian' and p_channel in ('sms','whatsapp') then
      select c.opted_in into v_legacy from public.comms_guardian_consents c where c.tenant_id = p_tenant_id and c.guardian_id = p_id and c.channel = case p_channel when 'sms' then 'sms_dlt' else 'whatsapp' end;
      if v_legacy is false then return jsonb_build_object('allow', false, 'reason', 'channel_stopped'); end if;
    end if;
  end if;
  -- 2. category consent: promotional needs an explicit yes; everything else a "no" stops (critical is not category-optional)
  if p_category <> 'critical' and p_category <> 'authentication' then
    select opted_in into v_pref from public.comms_preferences where tenant_id = p_tenant_id and owner_kind = p_kind and owner_id = p_id and channel = p_channel and category = p_category;
    if p_category = 'promotional' and v_pref is distinct from true then return jsonb_build_object('allow', false, 'reason', 'no_consent'); end if;
    if v_pref is false then return jsonb_build_object('allow', false, 'reason', 'opted_out'); end if;
  end if;
  -- 3. a verified contact is needed on external channels; critical and emergency messages may use the school's on-file number
  if v_external then
    if p_contact_id is not null then
      select * into v_c from public.comms_contact_points where tenant_id = p_tenant_id and id = p_contact_id and owner_kind = p_kind and owner_id = p_id and channel = p_channel;
      if not found or v_c.status = 'revoked' then return jsonb_build_object('allow', false, 'reason', 'contact_revoked'); end if;
      if v_c.status <> 'verified' and not (p_category = 'authentication' and v_c.status = 'pending') and p_category <> 'critical' then return jsonb_build_object('allow', false, 'reason', 'contact_unverified'); end if;
    elsif p_category not in ('critical') then
      return jsonb_build_object('allow', false, 'reason', 'contact_unverified');
    elsif p_kind <> 'guardian' then
      return jsonb_build_object('allow', false, 'reason', 'no_contact');
    end if;
  end if;
  -- 4. a recipient is never sent more than 10 non-critical messages a day on one channel
  if p_category not in ('critical','authentication') and not p_emergency and
     (select count(*) from public.comms_outbox o where o.tenant_id = p_tenant_id and o.recipient_kind = p_kind and o.recipient_id = p_id and o.channel = p_channel
        and o.category not in ('critical','authentication') and o.status not in ('suppressed','cancelled') and o.created_at > p_now - interval '24 hours') >= 10 then
    return jsonb_build_object('allow', false, 'reason', 'recipient_rate_limited');
  end if;
  -- 5. quiet hours (India time) hold back SMS, WhatsApp and push, except critical, authentication and emergency messages
  if p_channel in ('sms','whatsapp','push') and p_category not in ('critical','authentication') and not p_emergency then
    select starts_at, ends_at into v_start, v_end from public.comms_quiet_hours where tenant_id = p_tenant_id and owner_kind = p_kind and owner_id = p_id;
    if not found then v_start := time '21:00'; v_end := time '09:00'; end if;
    v_local := (p_now at time zone 'Asia/Kolkata')::time;
    v_in := case when v_start < v_end then v_local >= v_start and v_local < v_end else v_local >= v_start or v_local < v_end end;
    if v_in then
      v_next := ((p_now at time zone 'Asia/Kolkata')::date + v_end) at time zone 'Asia/Kolkata';
      if v_next <= p_now then v_next := v_next + interval '1 day'; end if;
      return jsonb_build_object('allow', false, 'reason', 'quiet_hours', 'defer_until', v_next);
    end if;
  end if;
  return jsonb_build_object('allow', true);
end $$;
revoke all on function private.comms_delivery_policy(uuid, text, text, text, uuid, uuid, boolean, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enqueue: idempotent on (tenant, dedupe_key). A message that policy refuses is stored as 'suppressed' with the reason, so the refusal is visible.
-- ---------------------------------------------------------------------------
create function public.comms_outbox_enqueue_v1(p_tenant_id uuid, p_channel text, p_category text, p_recipient_kind text, p_recipient_id uuid, p_contact_point_id uuid,
  p_template_key text, p_locale text, p_payload jsonb, p_dedupe_key text, p_source_type text default null, p_source_event_id uuid default null, p_emergency_id uuid default null,
  p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_tpl public.comms_template_versions%rowtype; v_pol jsonb; v_status text := 'queued'; v_reason text; v_next timestamptz := p_now; v_limit integer;
  v_used integer; v_exempt boolean := p_category in ('critical','authentication') or p_emergency_id is not null; v_existing record; v_locale text := coalesce(p_locale, 'en');
begin
  if p_channel not in ('in_app','email','sms','whatsapp','push') or p_category not in ('critical','transactional','service','promotional','authentication')
     or p_recipient_kind not in ('user','guardian') or p_dedupe_key is null or char_length(p_dedupe_key) not between 1 and 200
     or (p_template_key is null and p_emergency_id is null) or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid message' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'school not found' using errcode = 'P0404'; end if;
  if p_recipient_kind = 'guardian' and not exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_recipient_id) then raise exception 'recipient not found' using errcode = 'P0404'; end if;
  if p_recipient_kind = 'user' and not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_recipient_id and m.status = 'active') then raise exception 'recipient not found' using errcode = 'P0404'; end if;
  if p_contact_point_id is not null and not exists (select 1 from public.comms_contact_points c where c.tenant_id = p_tenant_id and c.id = p_contact_point_id) then raise exception 'contact not found' using errcode = 'P0404'; end if;

  -- Concurrent duplicates of one key queue up here, so only the first one runs the policy and counts against the quota.
  perform pg_advisory_xact_lock(hashtextextended('comms-enq:' || p_tenant_id::text || ':' || p_dedupe_key, 18));
  select o.id, o.status into v_existing from public.comms_outbox o where o.tenant_id = p_tenant_id and o.dedupe_key = p_dedupe_key;
  if found then return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'replayed', true); end if;

  if p_template_key is not null then
    select * into v_tpl from private.comms_tpl_resolve(p_tenant_id, p_template_key, p_channel, v_locale);
    if v_tpl.id is null then v_status := 'suppressed'; v_reason := 'template_missing'; end if;
  end if;
  if v_status = 'queued' then
    v_pol := private.comms_delivery_policy(p_tenant_id, p_channel, p_category, p_recipient_kind, p_recipient_id, p_contact_point_id, p_emergency_id is not null, p_now);
    if not (v_pol->>'allow')::boolean then
      if v_pol->>'reason' = 'quiet_hours' then v_next := (v_pol->>'defer_until')::timestamptz; else v_status := 'suppressed'; v_reason := v_pol->>'reason'; end if;
    end if;
  end if;
  if v_status = 'queued' then
    select coalesce((select q.daily_limit from public.comms_quotas q where q.tenant_id = p_tenant_id and q.channel = p_channel),
      case p_channel when 'sms' then 2000 when 'whatsapp' then 2000 when 'email' then 5000 when 'push' then 20000 else 100000 end) into v_limit;
    insert into public.comms_usage_daily as u (tenant_id, day, channel, used) values (p_tenant_id, (p_now at time zone 'Asia/Kolkata')::date, p_channel, 1)
    on conflict (tenant_id, day, channel) do update set used = u.used + 1 where v_exempt or u.used < v_limit returning used into v_used;
    if v_used is null then v_status := 'suppressed'; v_reason := 'quota_exceeded'; end if;
  end if;

  insert into public.comms_outbox (tenant_id, channel, category, recipient_kind, recipient_id, contact_point_id, template_key, template_version, locale, payload, dedupe_key, source_type, source_event_id,
    emergency_id, status, suppress_reason, next_attempt_at)
  values (p_tenant_id, p_channel, p_category, p_recipient_kind, p_recipient_id, p_contact_point_id, p_template_key, v_tpl.version, coalesce(v_tpl.locale, v_locale),
    case when v_status = 'suppressed' then '{}'::jsonb else coalesce(p_payload, '{}'::jsonb) end, p_dedupe_key, p_source_type, p_source_event_id, p_emergency_id, v_status, v_reason, v_next)
  on conflict (tenant_id, dedupe_key) do nothing returning id into v_id;
  if v_id is null then
    select o.id, o.status into v_existing from public.comms_outbox o where o.tenant_id = p_tenant_id and o.dedupe_key = p_dedupe_key;
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'replayed', true);
  end if;
  return jsonb_build_object('id', v_id, 'status', v_status, 'reason', v_reason, 'replayed', false);
end $$;
revoke all on function public.comms_outbox_enqueue_v1(uuid, text, text, text, uuid, uuid, text, text, jsonb, text, text, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_outbox_enqueue_v1(uuid, text, text, text, uuid, uuid, text, text, jsonb, text, text, uuid, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Claim: leased and skip-locked, so two workers never hold the same message. An expired lease is retaken until the attempts run out, then dead-lettered.
-- ---------------------------------------------------------------------------
create function public.comms_outbox_claim_v1(p_limit integer default 25, p_lease_seconds integer default 120, p_channels text[] default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.comms_outbox%rowtype; v_pol jsonb; v_out jsonb := '[]'::jsonb; v_tok uuid; v_tpl public.comms_template_versions%rowtype; v_addr text; v_user uuid; v_contact public.comms_contact_points%rowtype;
begin
  for r in
    select * from public.comms_outbox o
     where ((o.status = 'queued' and o.next_attempt_at <= p_now) or (o.status = 'claimed' and o.lease_expires_at < p_now)) and (p_channels is null or o.channel = any (p_channels))
     order by case o.category when 'critical' then 0 when 'authentication' then 1 else 2 end, o.next_attempt_at, o.created_at
     limit greatest(1, least(coalesce(p_limit, 25), 100)) for update skip locked
  loop
    if r.status = 'claimed' and r.attempts >= r.max_attempts then
      update public.comms_outbox set status = 'dead_letter', error_code = 'lease_expired', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id;
      perform private.comms_audit(r.tenant_id, null, 'system', 'message.dead_letter', 'comms_outbox', r.id::text, jsonb_build_object('reason', 'lease_expired', 'channel', r.channel));
      continue;
    end if;
    v_pol := private.comms_delivery_policy(r.tenant_id, r.channel, r.category, r.recipient_kind, r.recipient_id, r.contact_point_id, r.emergency_id is not null, p_now);
    if not (v_pol->>'allow')::boolean then
      if v_pol->>'reason' = 'quiet_hours' then
        update public.comms_outbox set status = 'queued', claim_token = null, lease_expires_at = null, next_attempt_at = (v_pol->>'defer_until')::timestamptz, updated_at = now() where id = r.id;
      else
        update public.comms_outbox set status = 'suppressed', suppress_reason = v_pol->>'reason', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id;
      end if;
      continue;
    end if;
    -- address: a verified contact point, else (critical only) the guardian's on-file number or email
    v_addr := null; v_user := null;
    if r.channel in ('email','sms','whatsapp') then
      if r.contact_point_id is not null then select * into v_contact from public.comms_contact_points where tenant_id = r.tenant_id and id = r.contact_point_id; v_addr := v_contact.value;
      elsif r.recipient_kind = 'guardian' then select case when r.channel = 'email' then g.email else g.phone end into v_addr from public.guardians g where g.tenant_id = r.tenant_id and g.id = r.recipient_id; end if;
      if v_addr is null then
        update public.comms_outbox set status = 'failed', error_code = 'no_address', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id; continue;
      end if;
    else
      v_user := case when r.recipient_kind = 'user' then r.recipient_id else (select g.user_id from public.guardians g where g.tenant_id = r.tenant_id and g.id = r.recipient_id) end;
      if v_user is null then
        update public.comms_outbox set status = 'failed', error_code = 'no_user_account', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = r.id; continue;
      end if;
    end if;
    v_tpl := null;
    if r.template_key is not null then
      select * into v_tpl from public.comms_template_versions t where t.tenant_id = r.tenant_id and t.template_key = r.template_key and t.channel = r.channel and t.locale = r.locale and t.version = r.template_version;
    end if;
    v_tok := gen_random_uuid();
    update public.comms_outbox set status = 'claimed', attempts = attempts + 1, claim_token = v_tok, claimed_at = p_now, lease_expires_at = p_now + make_interval(secs => greatest(10, least(coalesce(p_lease_seconds, 120), 900))), updated_at = now() where id = r.id;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', r.id, 'tenant_id', r.tenant_id, 'claim_token', v_tok, 'channel', r.channel, 'category', r.category, 'attempt', r.attempts + 1,
      'recipient_kind', r.recipient_kind, 'recipient_id', r.recipient_id, 'address', v_addr, 'user_id', v_user, 'payload', r.payload, 'locale', r.locale, 'emergency_id', r.emergency_id,
      'emergency', (select jsonb_build_object('title', x.title, 'body', x.body, 'severity', x.severity) from public.comms_emergencies x where x.tenant_id = r.tenant_id and x.id = r.emergency_id),
      'template', case when v_tpl.id is null then null else jsonb_build_object('key', v_tpl.template_key, 'version', v_tpl.version, 'subject', v_tpl.subject, 'body', v_tpl.body, 'variable_keys', v_tpl.variable_keys) end));
  end loop;
  return v_out;
end $$;
revoke all on function public.comms_outbox_claim_v1(integer, integer, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.comms_outbox_claim_v1(integer, integer, text[], timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Report the outcome of one attempt. Only the holder of the current claim token may report. 'sent' means the provider accepted the message,
-- never that it was delivered: delivered/read come only from the provider's confirmation (comms_outbox_delivery_update_v1).
-- In-app is the exception that proves the rule: the notification row is written in the same transaction, so that is the delivery.
-- ---------------------------------------------------------------------------
create function public.comms_outbox_report_v1(p_id uuid, p_claim_token uuid, p_outcome text, p_provider text default null, p_provider_message_id text default null,
  p_error_code text default null, p_cost_paise integer default 0, p_rendered jsonb default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.comms_outbox%rowtype; v_next timestamptz; v_cat text; v_user uuid;
begin
  if p_outcome not in ('sent','retry','failed') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into o from public.comms_outbox where id = p_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if o.status <> 'claimed' or o.claim_token is distinct from p_claim_token then raise exception 'the claim on this message is no longer valid' using errcode = 'P0409'; end if;
  if p_outcome = 'sent' then
    if o.channel = 'in_app' then
      v_user := case when o.recipient_kind = 'user' then o.recipient_id else (select g.user_id from public.guardians g where g.tenant_id = o.tenant_id and g.id = o.recipient_id) end;
      v_cat := case when coalesce(p_rendered->>'category', '') in ('attendance','fee','homework','exam','announcement','message','certificate','compliance','system') then p_rendered->>'category' else 'system' end;
      perform private.notify(o.tenant_id, v_user, v_cat, coalesce(p_rendered->>'title', 'Notification'), coalesce(p_rendered->>'body', ''), p_rendered->>'url');
      update public.comms_outbox set status = 'delivered', provider = 'in_app', sent_at = p_now, delivered_at = p_now, claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, error_code = null, updated_at = now() where id = p_id;
    else
      if p_provider_message_id is null or p_provider is null then raise exception 'a provider message id is required for a sent message' using errcode = '22023'; end if;
      update public.comms_outbox set status = 'sent', provider = p_provider, provider_message_id = p_provider_message_id, cost_paise = greatest(coalesce(p_cost_paise, 0), 0), sent_at = p_now,
        claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, error_code = null, updated_at = now() where id = p_id;
    end if;
  elsif p_outcome = 'failed' then
    update public.comms_outbox set status = 'failed', error_code = left(coalesce(p_error_code, 'failed'), 80), claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = p_id;
    perform private.comms_audit(o.tenant_id, null, 'system', 'message.failed', 'comms_outbox', p_id::text, jsonb_build_object('channel', o.channel, 'error', left(coalesce(p_error_code, 'failed'), 80)));
  elsif o.attempts >= o.max_attempts then
    update public.comms_outbox set status = 'dead_letter', error_code = left(coalesce(p_error_code, 'retries_exhausted'), 80), claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where id = p_id;
    perform private.comms_audit(o.tenant_id, null, 'system', 'message.dead_letter', 'comms_outbox', p_id::text, jsonb_build_object('channel', o.channel, 'attempts', o.attempts, 'error', left(coalesce(p_error_code, ''), 80)));
  else
    -- exponential backoff with a deterministic jitter derived from the id: 30s, 1m, 2m, 4m ... capped at 1 hour
    v_next := p_now + make_interval(secs => least(3600, 30 * power(2, o.attempts - 1)::integer) + (abs(hashtext(o.id::text || o.attempts::text)) % 15));
    update public.comms_outbox set status = 'queued', next_attempt_at = v_next, error_code = left(coalesce(p_error_code, 'retry'), 80), claim_token = null, lease_expires_at = null, updated_at = now() where id = p_id;
  end if;
  return (select jsonb_build_object('id', id, 'status', status, 'attempts', attempts, 'next_attempt_at', next_attempt_at) from public.comms_outbox where id = p_id);
end $$;
revoke all on function public.comms_outbox_report_v1(uuid, uuid, text, text, text, text, integer, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_outbox_report_v1(uuid, uuid, text, text, text, text, integer, jsonb, timestamptz) to service_role;

-- Provider status callbacks. Status only moves forward (sent < delivered < read); a late or replayed callback changes nothing.
create function public.comms_outbox_delivery_update_v1(p_tenant_id uuid, p_provider text, p_provider_message_id text, p_status text, p_at timestamptz default now()) returns boolean
language plpgsql security definer set search_path = '' as $$
declare o public.comms_outbox%rowtype;
begin
  if p_status not in ('delivered','read','failed') then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into o from public.comms_outbox where tenant_id = p_tenant_id and provider = p_provider and provider_message_id = p_provider_message_id for update;
  if not found then return false; end if;
  if p_status = 'failed' then
    if o.status <> 'sent' then return false; end if;
    update public.comms_outbox set status = 'failed', error_code = 'provider_reported_failure', updated_at = now() where id = o.id;
    return true;
  end if;
  if p_status = 'delivered' then
    if o.status <> 'sent' then return false; end if;
    update public.comms_outbox set status = 'delivered', delivered_at = p_at, updated_at = now() where id = o.id; return true;
  end if;
  if o.status not in ('sent','delivered') then return false; end if;
  update public.comms_outbox set status = 'read', delivered_at = coalesce(delivered_at, p_at), read_at = p_at, updated_at = now() where id = o.id; return true;
end $$;
revoke all on function public.comms_outbox_delivery_update_v1(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_outbox_delivery_update_v1(uuid, text, text, text, timestamptz) to service_role;

-- The recipient reads or acknowledges their own message (in-app and push reads; acknowledgement of critical messages).
create function public.comms_outbox_ack_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_kind text default 'acknowledged') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.comms_outbox%rowtype; v_role text;
begin
  if p_kind not in ('read','acknowledged') then raise exception 'invalid kind' using errcode = '22023'; end if;
  select * into o from public.comms_outbox where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  v_role := private.fin_actor_role(p_tenant_id, p_actor_id);
  if v_role is null or not (private.comms_owns_as(p_tenant_id, p_actor_id, o.recipient_kind, o.recipient_id)) then raise exception 'message not found' using errcode = 'P0404'; end if;
  if o.status not in ('sent','delivered','read','acknowledged') then raise exception 'this message was not delivered' using errcode = 'P0409'; end if;
  if p_kind = 'read' then
    update public.comms_outbox set read_at = coalesce(read_at, now()), delivered_at = coalesce(delivered_at, now()), status = case when status in ('acknowledged') then status else 'read' end, updated_at = now() where id = p_id;
  else
    update public.comms_outbox set acknowledged_at = coalesce(acknowledged_at, now()), read_at = coalesce(read_at, now()), delivered_at = coalesce(delivered_at, now()), status = 'acknowledged', updated_at = now() where id = p_id;
    perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'message.acknowledged', 'comms_outbox', p_id::text, jsonb_build_object('category', o.category));
  end if;
  return (select jsonb_build_object('id', id, 'status', status, 'read_at', read_at, 'acknowledged_at', acknowledged_at) from public.comms_outbox where id = p_id);
end $$;
revoke all on function public.comms_outbox_ack_v1(uuid, uuid, uuid, text) from public, anon, authenticated;

create function private.comms_owns_as(p_tenant_id uuid, p_actor uuid, p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_kind = 'user' and p_id = p_actor) or (p_kind = 'guardian' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_id and g.user_id = p_actor))
$$;
revoke all on function private.comms_owns_as(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.comms_outbox_ack_v1(uuid, uuid, uuid, text) to service_role;

create function public.comms_outbox_requeue_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.comms_outbox%rowtype; v_role text;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into o from public.comms_outbox where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if o.status <> 'dead_letter' then raise exception 'only a dead-lettered message can be requeued' using errcode = 'P0409'; end if;
  -- the variables are erased once a message ends (data minimisation); a message that needs them cannot be replayed from nothing
  if o.emergency_id is null and o.payload = '{}'::jsonb and exists (select 1 from public.comms_template_versions t where t.tenant_id = o.tenant_id and t.template_key = o.template_key and t.channel = o.channel and t.locale = o.locale and t.version = o.template_version and cardinality(t.variable_keys) > 0) then
    raise exception 'the message variables were erased; queue a new message' using errcode = 'P0409'; end if;
  update public.comms_outbox set status = 'queued', attempts = 0, next_attempt_at = now(), error_code = null, updated_at = now() where id = p_id;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'message.requeued', 'comms_outbox', p_id::text, '{}'::jsonb);
  return jsonb_build_object('id', p_id, 'status', 'queued');
end $$;
revoke all on function public.comms_outbox_requeue_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_outbox_requeue_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Emergency broadcasts: one person creates, a different principal approves, then it is released. Nothing is sent before approval.
-- Emergencies skip quiet hours, quotas and category choices, but never override a channel-wide STOP on SMS, WhatsApp or email.
-- ---------------------------------------------------------------------------
create function public.comms_emergency_create_v1(p_tenant_id uuid, p_actor_id uuid, p_title text, p_body text, p_severity text, p_audience_type text, p_filter jsonb, p_channels text[],
  p_source_type text default null, p_source_ref text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_row public.comms_emergencies%rowtype;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_source_type is not null and p_source_ref is not null then
    select * into v_row from public.comms_emergencies where tenant_id = p_tenant_id and source_type = p_source_type and source_ref = p_source_ref;
    if found then return to_jsonb(v_row) || jsonb_build_object('replayed', true); end if;
  end if;
  insert into public.comms_emergencies (tenant_id, title, body, severity, audience_type, audience_filter, channels, source_type, source_ref, created_by)
  values (p_tenant_id, p_title, p_body, p_severity, p_audience_type, coalesce(p_filter, '{}'::jsonb), p_channels, p_source_type, p_source_ref, p_actor_id) returning * into v_row;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'emergency.created', 'comms_emergencies', v_row.id::text, jsonb_build_object('severity', p_severity, 'audience', p_audience_type, 'channels', p_channels));
  return to_jsonb(v_row) || jsonb_build_object('replayed', false);
exception when check_violation then raise exception 'invalid emergency broadcast' using errcode = '22023';
end $$;
revoke all on function public.comms_emergency_create_v1(uuid, uuid, text, text, text, text, jsonb, text[], text, text) from public, anon, authenticated;
grant execute on function public.comms_emergency_create_v1(uuid, uuid, text, text, text, text, jsonb, text[], text, text) to service_role;

-- A system-raised emergency (for example from transport) has no human author; it still needs a principal's approval.
create function public.comms_emergency_create_system_v1(p_tenant_id uuid, p_title text, p_body text, p_severity text, p_audience_type text, p_filter jsonb, p_channels text[], p_source_type text, p_source_ref text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.comms_emergencies%rowtype;
begin
  if p_source_type is null or p_source_ref is null then raise exception 'a source reference is required' using errcode = '22023'; end if;
  select * into v_row from public.comms_emergencies where tenant_id = p_tenant_id and source_type = p_source_type and source_ref = p_source_ref;
  if found then return to_jsonb(v_row) || jsonb_build_object('replayed', true); end if;
  insert into public.comms_emergencies (tenant_id, title, body, severity, audience_type, audience_filter, channels, source_type, source_ref, created_by)
  values (p_tenant_id, p_title, p_body, p_severity, p_audience_type, coalesce(p_filter, '{}'::jsonb), p_channels, p_source_type, p_source_ref, null) returning * into v_row;
  perform private.comms_audit(p_tenant_id, null, 'system', 'emergency.created', 'comms_emergencies', v_row.id::text, jsonb_build_object('source', p_source_type, 'severity', p_severity));
  return to_jsonb(v_row) || jsonb_build_object('replayed', false);
exception when check_violation then raise exception 'invalid emergency broadcast' using errcode = '22023';
end $$;
revoke all on function public.comms_emergency_create_system_v1(uuid, text, text, text, text, jsonb, text[], text, text) from public, anon, authenticated;
grant execute on function public.comms_emergency_create_system_v1(uuid, text, text, text, text, jsonb, text[], text, text) to service_role;

create function public.comms_emergency_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; e public.comms_emergencies%rowtype;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal']);
  select * into e from public.comms_emergencies where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'emergency broadcast not found' using errcode = 'P0404'; end if;
  if e.decided_by = p_actor_id and e.status = (select case when p_approve then 'approved' else 'rejected' end) then return to_jsonb(e) || jsonb_build_object('replayed', true); end if;
  if e.status <> 'pending_approval' then raise exception 'this emergency broadcast is no longer awaiting a decision' using errcode = 'P0409'; end if;
  if e.created_by is not null and e.created_by = p_actor_id then raise exception 'an emergency broadcast must be approved by someone other than its author' using errcode = '42501'; end if;
  update public.comms_emergencies set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 500) where id = p_id returning * into e;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, case when p_approve then 'emergency.approved' else 'emergency.rejected' end, 'comms_emergencies', p_id::text, jsonb_build_object('note', left(p_note, 200)));
  return to_jsonb(e) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.comms_emergency_decide_v1(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.comms_emergency_decide_v1(uuid, uuid, uuid, boolean, text) to service_role;

create function public.comms_emergency_release_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; e public.comms_emergencies%rowtype; g record; ch text; v_n integer := 0; v_res jsonb; v_user uuid; v_legacy text;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into e from public.comms_emergencies where tenant_id = p_tenant_id and id = p_id for update;      -- the row lock makes a double release impossible
  if not found then raise exception 'emergency broadcast not found' using errcode = 'P0404'; end if;
  if e.status = 'released' then return to_jsonb(e) || jsonb_build_object('replayed', true); end if;
  if e.status <> 'approved' then raise exception 'an emergency broadcast must be approved before it is released' using errcode = 'P0409'; end if;
  update public.comms_emergencies set status = 'released', released_by = p_actor_id, released_at = p_now where id = p_id;
  foreach ch in array e.channels loop
    v_legacy := case when ch in ('sms','whatsapp') then ch else 'whatsapp' end;
    for g in select r.guardian_id from public.comms_resolve_broadcast_recipients(p_tenant_id, e.audience_type, e.audience_filter, v_legacy) r loop
      v_res := public.comms_outbox_enqueue_v1(p_tenant_id, ch, 'critical', 'guardian', g.guardian_id, null, null, 'en', '{}'::jsonb,
        'emg:' || e.id::text || ':' || ch || ':' || g.guardian_id::text, 'emergency', null, e.id, p_now);
      if (v_res->>'replayed')::boolean is false then v_n := v_n + 1; end if;
    end loop;
  end loop;
  update public.comms_emergencies set recipient_count = v_n where id = p_id returning * into e;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'emergency.released', 'comms_emergencies', p_id::text, jsonb_build_object('messages', v_n, 'channels', e.channels));
  return to_jsonb(e) || jsonb_build_object('replayed', false, 'messages', v_n);
end $$;
revoke all on function public.comms_emergency_release_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_emergency_release_v1(uuid, uuid, uuid, timestamptz) to service_role;

create function public.comms_emergency_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; e public.comms_emergencies%rowtype; v_n integer;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into e from public.comms_emergencies where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'emergency broadcast not found' using errcode = 'P0404'; end if;
  if e.status = 'cancelled' then return jsonb_build_object('id', p_id, 'status', 'cancelled', 'replayed', true); end if;
  if e.status in ('rejected') then raise exception 'this emergency broadcast is closed' using errcode = 'P0409'; end if;
  update public.comms_emergencies set status = 'cancelled' where id = p_id;
  update public.comms_outbox set status = 'cancelled', claim_token = null, lease_expires_at = null, payload = '{}'::jsonb, updated_at = now() where tenant_id = p_tenant_id and emergency_id = p_id and status = 'queued';
  get diagnostics v_n = row_count;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'emergency.cancelled', 'comms_emergencies', p_id::text, jsonb_build_object('unsent_cancelled', v_n));
  return jsonb_build_object('id', p_id, 'status', 'cancelled', 'unsent_cancelled', v_n, 'replayed', false);
end $$;
revoke all on function public.comms_emergency_cancel_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_emergency_cancel_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Monitoring and analytics. Aggregates only (no recipient identities), school staff only, with the data's freshness stated.
-- ---------------------------------------------------------------------------
create function public.comms_analytics_summary_v1(p_tenant_id uuid, p_actor_id uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, now() - interval '30 days'); v_to timestamptz := coalesce(p_to, now()); v_out jsonb; v_last timestamptz;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if v_to <= v_from or v_to - v_from > interval '92 days' then raise exception 'the window must be between 1 second and 92 days' using errcode = '22023'; end if;
  select max(greatest(delivered_at, read_at, acknowledged_at)) into v_last from public.comms_outbox where tenant_id = p_tenant_id;
  select jsonb_build_object(
    'as_of', now(), 'window', jsonb_build_object('from', v_from, 'to', v_to),
    'latest_provider_confirmation_at', v_last,
    'confirmation_stale', coalesce((select count(*) from public.comms_outbox where tenant_id = p_tenant_id and status = 'sent' and sent_at < now() - interval '2 hours' and channel <> 'push') > 0
                                   and (v_last is null or v_last < now() - interval '24 hours'), false),
    'by_channel', coalesce((select jsonb_object_agg(channel, m) from (
      select channel, jsonb_build_object(
        'total', count(*), 'queued', count(*) filter (where status in ('queued','claimed')), 'sent_unconfirmed', count(*) filter (where status = 'sent'),
        'delivered', count(*) filter (where status in ('delivered','read','acknowledged')), 'read', count(*) filter (where status in ('read','acknowledged')),
        'failed', count(*) filter (where status = 'failed'), 'dead_letter', count(*) filter (where status = 'dead_letter'), 'suppressed', count(*) filter (where status = 'suppressed'),
        'success_rate', round((count(*) filter (where status in ('delivered','read','acknowledged')))::numeric / nullif(count(*) filter (where status in ('delivered','read','acknowledged','failed','dead_letter')), 0), 4),
        'read_rate', round((count(*) filter (where status in ('read','acknowledged')))::numeric / nullif(count(*) filter (where status in ('delivered','read','acknowledged')), 0), 4),
        'cost_paise', coalesce(sum(cost_paise), 0)) m
      from public.comms_outbox where tenant_id = p_tenant_id and created_at >= v_from and created_at < v_to group by channel) s), '{}'::jsonb),
    'failure_reasons', coalesce((select jsonb_agg(jsonb_build_object('error', e, 'count', n) order by n desc) from (
      select coalesce(error_code, 'unknown') e, count(*) n from public.comms_outbox where tenant_id = p_tenant_id and created_at >= v_from and created_at < v_to and status in ('failed','dead_letter')
      group by 1 order by 2 desc limit 10) f), '[]'::jsonb),
    'suppression_reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', e, 'count', n) order by n desc) from (
      select suppress_reason e, count(*) n from public.comms_outbox where tenant_id = p_tenant_id and created_at >= v_from and created_at < v_to and status = 'suppressed' group by 1 order by 2 desc limit 10) f), '[]'::jsonb),
    'failure_trend', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'failed', f, 'total', t) order by d) from (
      select (created_at at time zone 'Asia/Kolkata')::date d, count(*) filter (where status in ('failed','dead_letter')) f, count(*) t
      from public.comms_outbox where tenant_id = p_tenant_id and created_at >= v_from and created_at < v_to group by 1) x), '[]'::jsonb),
    'guardian_engagement', (select jsonb_build_object('delivered', count(*) filter (where status in ('delivered','read','acknowledged')), 'read', count(*) filter (where status in ('read','acknowledged')),
        'critical_delivered', count(*) filter (where category = 'critical' and status in ('delivered','read','acknowledged')), 'critical_acknowledged', count(*) filter (where category = 'critical' and status = 'acknowledged'))
      from public.comms_outbox where tenant_id = p_tenant_id and recipient_kind = 'guardian' and created_at >= v_from and created_at < v_to),
    'critical_undelivered', (select jsonb_build_object('count', count(*), 'oldest_minutes', coalesce(extract(epoch from (now() - min(created_at)))::integer / 60, 0))
      from public.comms_outbox where tenant_id = p_tenant_id and category = 'critical' and status in ('queued','claimed','sent','failed','dead_letter') and created_at < now() - interval '15 minutes' and created_at >= v_from)
  ) into v_out;
  return v_out;
end $$;
revoke all on function public.comms_analytics_summary_v1(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_analytics_summary_v1(uuid, uuid, timestamptz, timestamptz) to service_role;

-- Cron: raises one alert per critical message that has been undelivered for over 15 minutes, to every principal of that school (in-app, once).
create function public.comms_critical_alerts_v1(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; m record; v_n integer := 0; v_ok boolean;
begin
  for r in select o.tenant_id, o.id, o.channel from public.comms_outbox o
            where o.category = 'critical' and o.status in ('failed','dead_letter','sent','queued') and o.created_at < p_now - interval '15 minutes' and o.created_at > p_now - interval '3 days'
              and not exists (select 1 from public.comms_audit_events a where a.tenant_id = o.tenant_id and a.action = 'alert.critical_undelivered' and a.resource_id = o.id::text)
            order by o.created_at limit 200 loop
    for m in select tm.user_id from public.tenant_memberships tm where tm.tenant_id = r.tenant_id and tm.status = 'active' and tm.role::text in ('principal','super_admin') loop
      perform private.notify(r.tenant_id, m.user_id, 'compliance', 'A critical message was not delivered', 'A critical message on ' || r.channel || ' has not been confirmed delivered after 15 minutes. Open the communication monitor.', null);
    end loop;
    perform private.comms_audit(r.tenant_id, null, 'system', 'alert.critical_undelivered', 'comms_outbox', r.id::text, jsonb_build_object('channel', r.channel));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.comms_critical_alerts_v1(timestamptz) from public, anon, authenticated;
grant execute on function public.comms_critical_alerts_v1(timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Webhook replay protection. The caller has already verified the provider signature. A body that was processed is never processed again;
-- one whose processing failed (or never finished) may be retried. Only a hash of the body is stored, never the numbers or message text in it.
-- ---------------------------------------------------------------------------
create function public.comms_webhook_claim_v1(p_tenant_id uuid, p_provider text, p_body_hash text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w public.webhook_events%rowtype;
begin
  if p_body_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid body hash' using errcode = '22023'; end if;
  insert into public.webhook_events (tenant_id, provider, external_id, payload, status, received_at) values (p_tenant_id, 'comms:' || p_provider, p_body_hash, jsonb_build_object('kind', 'comms'), 'received', p_now)
  on conflict (tenant_id, provider, external_id) do nothing returning * into w;
  if found then return jsonb_build_object('event_id', w.id, 'state', 'new'); end if;
  select * into w from public.webhook_events where tenant_id = p_tenant_id and provider = 'comms:' || p_provider and external_id = p_body_hash for update;
  if w.status = 'processed' then return jsonb_build_object('event_id', w.id, 'state', 'replay'); end if;
  if w.status = 'received' and w.received_at > p_now - interval '2 minutes' then return jsonb_build_object('event_id', w.id, 'state', 'in_progress'); end if;
  update public.webhook_events set status = 'received', received_at = p_now, error = null where id = w.id;
  return jsonb_build_object('event_id', w.id, 'state', 'retry');
end $$;
revoke all on function public.comms_webhook_claim_v1(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.comms_webhook_claim_v1(uuid, text, text, timestamptz) to service_role;
