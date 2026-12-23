-- Module 30: Integrations and external services (provider connectivity).
--
-- M30 owns reusable connectivity to outside providers: connections (per school or campus, sandbox or production), encrypted credentials,
-- inbound and outbound webhooks, delivery with retry and dead letters, rate limits and quotas, sync jobs, field mappings, provider health
-- and an append-only audit log. It is NOT a notification engine (M18 owns delivery of messages), NOT a workflow engine (M29), and it holds no
-- business records of other modules. Secrets are encrypted by the server before they reach the database; the database never sees a key
-- or a plaintext secret, and no function here returns ciphertext except the two service-only runtime functions used by server code.
-- SQLSTATEs: P0404 not found, 42501 not allowed, 22023 invalid, P0409 conflict, P0429 throttled.

-- ===========================================================================
-- 1. Tables (all service-role only, RLS forced)
-- ===========================================================================
create table public.int_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  provider_key text not null check (provider_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  kind text not null check (kind in ('payment_gateway', 'settlement', 'sms', 'whatsapp', 'email', 'push', 'storage', 'esign', 'gps', 'background_verification', 'malware_scan', 'tls_monitor', 'domain_verify', 'webhook_out', 'http_api')),
  owner_module text not null check (owner_module ~ '^M[0-9]{1,2}$'),
  environment text not null check (environment in ('sandbox', 'production')),
  label text not null check (char_length(btrim(label)) between 3 and 80),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'active', 'suspended', 'deactivated')),
  base_url text check (base_url is null or (char_length(base_url) <= 300 and base_url ~ '^https://')),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 8000),
  rate_per_minute integer not null default 60 check (rate_per_minute between 1 and 6000),
  daily_quota integer not null default 10000 check (daily_quota between 1 and 1000000),
  health text not null default 'unknown' check (health in ('unknown', 'healthy', 'degraded', 'down')),
  consecutive_failures integer not null default 0,
  last_ok_at timestamptz,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_note text,
  requested_by uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  unique (tenant_id, id)
);
create unique index int_connections_scope_uq on public.int_connections (tenant_id, provider_key, environment, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status <> 'deactivated';
create index int_connections_status_idx on public.int_connections (tenant_id, status, kind);

create table public.int_credentials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  kind text not null check (kind in ('api_key', 'oauth_token', 'client_secret', 'basic', 'webhook_secret')),
  ciphertext text not null,
  last4 text not null check (char_length(last4) <= 4),
  version integer not null default 1,
  status text not null default 'active' check (status in ('active', 'rotated', 'revoked')),
  expires_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid,
  end_reason text check (end_reason is null or char_length(end_reason) <= 300),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade
);
create unique index int_credentials_active_uq on public.int_credentials (tenant_id, connection_id, kind) where status = 'active';
create index int_credentials_conn_idx on public.int_credentials (tenant_id, connection_id, created_at desc);

create table public.int_webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  scheme text not null check (scheme in ('hmac_sha256', 'razorpay', 'cashfree', 'meta')),
  event_types text[] not null default '{}' check (cardinality(event_types) <= 30),
  tolerance_seconds integer not null default 300 check (tolerance_seconds between 30 and 900),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade,
  unique (tenant_id, id)
);
create index int_endpoints_conn_idx on public.int_webhook_endpoints (tenant_id, connection_id);

create table public.int_inbound_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  endpoint_id uuid not null,
  connection_id uuid not null,
  provider_event_id text not null check (char_length(provider_event_id) between 1 and 200),
  event_type text not null check (char_length(event_type) between 1 and 100),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 70000),
  status text not null default 'accepted' check (status in ('accepted', 'processed', 'failed', 'dead')),
  duplicates integer not null default 0,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text check (error is null or char_length(error) <= 300),
  foreign key (tenant_id, endpoint_id) references public.int_webhook_endpoints (tenant_id, id) on delete cascade,
  unique (tenant_id, endpoint_id, provider_event_id)
);
create index int_inbound_recent_idx on public.int_inbound_events (tenant_id, received_at desc);

create table public.int_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  campus_id uuid,
  name text not null check (char_length(btrim(name)) between 3 and 80),
  target_url text not null check (char_length(target_url) <= 400 and target_url ~ '^https://'),
  event_types text[] not null check (cardinality(event_types) between 1 and 20),
  payload_fields text[] not null default '{}' check (cardinality(payload_fields) <= 30),
  status text not null default 'active' check (status in ('active', 'paused', 'deleted')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  unique (tenant_id, id)
);
create index int_subscriptions_conn_idx on public.int_subscriptions (tenant_id, connection_id, status);

create table public.int_deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  subscription_id uuid not null,
  connection_id uuid not null,
  event_id uuid not null,
  event_type text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 70000),
  status text not null default 'pending' check (status in ('pending', 'delivering', 'delivered', 'dead', 'cancelled')),
  attempts integer not null default 0,
  max_attempts integer not null default 6 check (max_attempts between 1 and 12),
  next_attempt_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  worker text,
  last_status integer,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, subscription_id) references public.int_subscriptions (tenant_id, id) on delete cascade,
  unique (tenant_id, subscription_id, event_id)
);
create index int_deliveries_due_idx on public.int_deliveries (tenant_id, next_attempt_at) where status in ('pending', 'delivering');
create index int_deliveries_status_idx on public.int_deliveries (tenant_id, status, created_at desc);

create table public.int_mappings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  name text not null check (name ~ '^[a-z][a-z0-9_]{2,39}$'),
  direction text not null check (direction in ('inbound', 'outbound')),
  version integer not null default 1,
  rules jsonb not null check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) between 1 and 60),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade,
  unique (tenant_id, connection_id, name, version)
);
create index int_mappings_conn_idx on public.int_mappings (tenant_id, connection_id, name, version desc);

create table public.int_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  name text not null check (name ~ '^[a-z][a-z0-9_]{2,39}$'),
  resource text not null check (resource ~ '^[a-z][a-z0-9_.]{2,59}$'),
  direction text not null check (direction in ('pull', 'push')),
  schedule_minutes integer check (schedule_minutes is null or schedule_minutes between 15 and 43200),
  mapping_name text,
  status text not null default 'active' check (status in ('active', 'paused')),
  cursor jsonb not null default '{}'::jsonb check (pg_column_size(cursor) <= 4000),
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade,
  unique (tenant_id, id),
  unique (tenant_id, connection_id, name)
);
create index int_sync_due_idx on public.int_sync_jobs (tenant_id, next_run_at) where status = 'active';

create table public.int_sync_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  job_id uuid not null,
  status text not null default 'running' check (status in ('running', 'ok', 'failed', 'dead')),
  attempt integer not null default 1,
  items integer not null default 0,
  error text check (error is null or char_length(error) <= 300),
  worker text,
  lease_expires_at timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (tenant_id, job_id) references public.int_sync_jobs (tenant_id, id) on delete cascade
);
create index int_sync_runs_job_idx on public.int_sync_runs (tenant_id, job_id, started_at desc);

-- Counters for rate limits and reports: one row per connection, period ('m' minute, 'd' day) and bucket.
create table public.int_usage (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  period text not null check (period in ('m', 'd')),
  bucket timestamptz not null,
  calls integer not null default 0,
  failures integer not null default 0,
  throttled integer not null default 0,
  rejected integer not null default 0,
  latency_ms_total bigint not null default 0,
  primary key (tenant_id, connection_id, period, bucket),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade
);

create table public.int_incidents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_id uuid not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  reason text not null check (char_length(reason) <= 300),
  failures integer not null default 0,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id) on delete cascade
);
create unique index int_incidents_open_uq on public.int_incidents (tenant_id, connection_id) where status = 'open';
create index int_incidents_recent_idx on public.int_incidents (tenant_id, opened_at desc);

create table public.int_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  category text not null check (category in ('connection', 'credential', 'webhook', 'subscription', 'delivery', 'mapping', 'sync', 'health', 'security', 'quota')),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid,
  actor_role text,
  connection_id uuid,
  ref_id uuid,
  before jsonb,
  after jsonb,
  meta jsonb not null default '{}'::jsonb
);
create index int_events_recent_idx on public.int_events (tenant_id, occurred_at desc);
create index int_events_conn_idx on public.int_events (tenant_id, connection_id, occurred_at desc);

create table public.int_event_cursor (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  last_created_at timestamptz not null default '1970-01-01',
  last_id uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

alter table public.int_connections enable row level security;       alter table public.int_connections force row level security;
alter table public.int_credentials enable row level security;       alter table public.int_credentials force row level security;
alter table public.int_webhook_endpoints enable row level security; alter table public.int_webhook_endpoints force row level security;
alter table public.int_inbound_events enable row level security;    alter table public.int_inbound_events force row level security;
alter table public.int_subscriptions enable row level security;     alter table public.int_subscriptions force row level security;
alter table public.int_deliveries enable row level security;        alter table public.int_deliveries force row level security;
alter table public.int_mappings enable row level security;          alter table public.int_mappings force row level security;
alter table public.int_sync_jobs enable row level security;         alter table public.int_sync_jobs force row level security;
alter table public.int_sync_runs enable row level security;         alter table public.int_sync_runs force row level security;
alter table public.int_usage enable row level security;             alter table public.int_usage force row level security;
alter table public.int_incidents enable row level security;         alter table public.int_incidents force row level security;
alter table public.int_events enable row level security;            alter table public.int_events force row level security;
alter table public.int_event_cursor enable row level security;      alter table public.int_event_cursor force row level security;

revoke all on public.int_connections, public.int_credentials, public.int_webhook_endpoints, public.int_inbound_events, public.int_subscriptions, public.int_deliveries, public.int_mappings,
  public.int_sync_jobs, public.int_sync_runs, public.int_usage, public.int_incidents, public.int_events, public.int_event_cursor from public, anon, authenticated;
grant select, insert, update, delete on public.int_connections, public.int_credentials, public.int_webhook_endpoints, public.int_inbound_events, public.int_subscriptions, public.int_deliveries,
  public.int_mappings, public.int_sync_jobs, public.int_sync_runs, public.int_usage, public.int_incidents, public.int_event_cursor to service_role;
grant select, insert on public.int_events to service_role;

-- ===========================================================================
-- 2. Immutability: the audit log, a credential's ciphertext, and mapping versions
-- ===========================================================================
create function private.int_events_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'the integration audit log cannot be changed' using errcode = '42501';
end $$;
create trigger int_events_no_change before update or delete on public.int_events for each row execute function private.int_events_immutable();
create function private.int_events_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'the integration audit log cannot be changed' using errcode = '42501'; end $$;
create trigger int_events_no_truncate before truncate on public.int_events for each statement execute function private.int_events_no_truncate();

-- A credential's secret never changes: it ends (rotated or revoked) and its ciphertext is wiped at that moment.
create function private.int_cred_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'active' then raise exception 'a rotated or revoked credential cannot change' using errcode = '42501'; end if;
  if new.ciphertext is distinct from old.ciphertext and not (new.status <> 'active' and new.ciphertext = 'redacted') then raise exception 'a credential secret cannot be edited' using errcode = '42501'; end if;
  if new.kind is distinct from old.kind or new.connection_id is distinct from old.connection_id or new.tenant_id is distinct from old.tenant_id or new.version is distinct from old.version then raise exception 'a credential cannot be moved' using errcode = '42501'; end if;
  return new;
end $$;
create trigger int_cred_guard before update on public.int_credentials for each row execute function private.int_cred_guard();

create function private.int_mapping_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'a published mapping version cannot change; save a new version' using errcode = '42501';
end $$;
create trigger int_mapping_guard before update or delete on public.int_mappings for each row execute function private.int_mapping_guard();

-- ===========================================================================
-- 3. Helpers
-- ===========================================================================
-- Secret-looking keys are removed from anything written to the audit log or returned in a message.
create function private.int_redact(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; out jsonb := '{}'::jsonb;
begin
  if p is null then return null; end if;
  if jsonb_typeof(p) = 'object' then
    for k, v in select * from jsonb_each(p) loop
      if k ~* '(secret|token|password|passwd|authorization|api[_-]?key|credential|ciphertext|signature|private)' then out := out || jsonb_build_object(k, '[redacted]');
      else out := out || jsonb_build_object(k, private.int_redact(v)); end if;
    end loop;
    return out;
  elsif jsonb_typeof(p) = 'array' then
    return coalesce((select jsonb_agg(private.int_redact(x)) from jsonb_array_elements(p) x), '[]'::jsonb);
  end if;
  return p;
end $$;

create function private.int_event(p_tenant uuid, p_actor uuid, p_category text, p_action text, p_conn uuid, p_ref uuid, p_before jsonb, p_after jsonb, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.int_events (tenant_id, category, action, actor_user_id, actor_role, connection_id, ref_id, before, after, meta)
  values (p_tenant, p_category, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor),
          p_conn, p_ref, private.int_redact(p_before), private.int_redact(p_after), coalesce(private.int_redact(p_meta), '{}'::jsonb))
$$;

-- Who may configure: principals and super admins without a narrowing designation (M27's bar). Who may look: also admin staff, and the
-- accountant for money connections. Credentials and their status are for configurers only.
create function private.int_admin(p_tenant uuid, p_actor uuid) returns public.tenant_memberships language sql volatile security definer set search_path = '' as $$
  select private.iam_actor(p_tenant, p_actor, array['super_admin', 'principal'])
$$;
create function private.int_viewer(p_tenant uuid, p_actor uuid, p_kind text default null) returns public.tenant_memberships language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant and x.user_id = p_actor and x.status = 'active' and x.designation is null
     and (x.role::text in ('super_admin', 'principal', 'admin_staff') or (x.role::text = 'accountant' and p_kind in ('payment_gateway', 'settlement')));
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  return m;
end $$;
-- A campus-scoped administrator works only inside their own campuses; a school-level connection (no campus) needs school-wide scope.
create function private.int_covers(p_tenant uuid, p_actor uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return p_campus::text in (select jsonb_array_elements_text(v->'campus_ids'));
end $$;
create function private.int_conn(p_tenant uuid, p_actor uuid, p_id uuid, p_admin boolean) returns public.int_connections language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections;
begin
  select * into c from public.int_connections x where x.tenant_id = p_tenant and x.id = p_id;
  if not found then raise exception 'connection not found' using errcode = 'P0404'; end if;
  if p_admin then perform private.int_admin(p_tenant, p_actor); else perform private.int_viewer(p_tenant, p_actor, c.kind); end if;
  if not private.int_covers(p_tenant, p_actor, c.campus_id) then raise exception 'connection not found' using errcode = 'P0404'; end if;
  return c;
end $$;
create function private.int_conn_json(c public.int_connections) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'campus_id', c.campus_id, 'provider_key', c.provider_key, 'kind', c.kind, 'owner_module', c.owner_module, 'environment', c.environment, 'label', c.label, 'status', c.status,
    'base_url', c.base_url, 'config', private.int_redact(c.config), 'rate_per_minute', c.rate_per_minute, 'daily_quota', c.daily_quota, 'health', c.health, 'consecutive_failures', c.consecutive_failures,
    'last_ok_at', c.last_ok_at, 'last_test_at', c.last_test_at, 'last_test_ok', c.last_test_ok, 'last_test_note', c.last_test_note, 'requested_by', c.requested_by, 'created_by', c.created_by, 'created_at', c.created_at, 'updated_at', c.updated_at,
    'credentials', coalesce((select jsonb_agg(jsonb_build_object('kind', k.kind, 'last4', k.last4, 'version', k.version, 'status', k.status, 'expires_at', k.expires_at, 'created_at', k.created_at, 'ended_at', k.ended_at) order by k.created_at desc)
        from public.int_credentials k where k.tenant_id = c.tenant_id and k.connection_id = c.id), '[]'::jsonb))
$$;

-- ===========================================================================
-- 4. Health, usage and rate limits (service-level, used by every call made through a connection)
-- ===========================================================================
create function private.int_usage_bump(p_tenant uuid, p_conn uuid, p_calls integer, p_failures integer, p_throttled integer, p_rejected integer, p_latency bigint) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.int_usage (tenant_id, connection_id, period, bucket, calls, failures, throttled, rejected, latency_ms_total)
  select p_tenant, p_conn, x.period, x.bucket, p_calls, p_failures, p_throttled, p_rejected, p_latency
    from (values ('m', date_trunc('minute', now())), ('d', date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) as x(period, bucket)
  on conflict (tenant_id, connection_id, period, bucket) do update set calls = public.int_usage.calls + excluded.calls, failures = public.int_usage.failures + excluded.failures,
    throttled = public.int_usage.throttled + excluded.throttled, rejected = public.int_usage.rejected + excluded.rejected, latency_ms_total = public.int_usage.latency_ms_total + excluded.latency_ms_total
$$;

create function private.int_health_apply(p_tenant uuid, p_conn uuid, p_ok boolean, p_latency integer, p_note text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections; u record; n integer; v_inc uuid;
begin
  select * into c from public.int_connections where tenant_id = p_tenant and id = p_conn for update;
  if not found then return; end if;
  perform private.int_usage_bump(p_tenant, p_conn, 0, case when p_ok then 0 else 1 end, 0, 0, coalesce(greatest(p_latency, 0), 0)); -- calls are counted once, by int_consume_v1
  if p_ok then
    update public.int_connections set health = 'healthy', consecutive_failures = 0, last_ok_at = now() where id = c.id;
    update public.int_incidents set status = 'resolved', resolved_at = now() where tenant_id = p_tenant and connection_id = p_conn and status = 'open' returning id into v_inc;
    if v_inc is not null then
      perform private.int_event(p_tenant, null, 'health', 'health.recovered', p_conn, v_inc, null, null, '{}'::jsonb);
      perform public.emit_domain_event(p_tenant, 'integration.health.recovered', jsonb_build_object('connection_id', p_conn, 'provider', c.provider_key, 'campus_id', c.campus_id), 'int-rec:' || v_inc::text);
    end if;
  else
    n := c.consecutive_failures + 1;
    update public.int_connections set consecutive_failures = n, health = case when n >= 3 then 'down' else 'degraded' end where id = c.id;
    if n >= 3 then
      insert into public.int_incidents (tenant_id, connection_id, reason, failures) values (p_tenant, p_conn, left(coalesce(nullif(btrim(p_note), ''), 'repeated failures'), 300), n)
        on conflict (tenant_id, connection_id) where status = 'open' do update set failures = excluded.failures returning id into v_inc;
      if not exists (select 1 from public.int_events e where e.tenant_id = p_tenant and e.connection_id = p_conn and e.action = 'health.down' and e.occurred_at > now() - interval '30 minutes') then
        perform private.int_event(p_tenant, null, 'health', 'health.down', p_conn, v_inc, null, null, jsonb_build_object('failures', n));
        perform public.emit_domain_event(p_tenant, 'integration.health.down', jsonb_build_object('connection_id', p_conn, 'provider', c.provider_key, 'campus_id', c.campus_id), 'int-down:' || v_inc::text || ':' || floor(extract(epoch from now()) / 1800)::text);
        for u in select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('super_admin', 'principal') and m.designation is null
                    and (c.campus_id is null or private.campus_allows_user(p_tenant, m.user_id, c.campus_id)) loop
          perform private.notify(p_tenant, u.user_id, 'system', 'An integration is down: ' || left(c.label, 100), 'Open Integrations to see the incident.', '/integrations');
        end loop;
      end if;
    end if;
  end if;
end $$;

create function public.int_health_record_v1(p_tenant_id uuid, p_connection_id uuid, p_ok boolean, p_latency_ms integer default null, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.int_connections where tenant_id = p_tenant_id and id = p_connection_id) then raise exception 'connection not found' using errcode = 'P0404'; end if;
  perform private.int_health_apply(p_tenant_id, p_connection_id, p_ok, p_latency_ms, p_note);
  return (select jsonb_build_object('health', health, 'consecutive_failures', consecutive_failures) from public.int_connections where id = p_connection_id);
end $$;

-- One atomic check against the per-minute rate limit and the daily quota. Both must pass; nothing is counted when either refuses.
create function public.int_consume_v1(p_tenant_id uuid, p_connection_id uuid, p_cost integer default 1, p_testing boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections; v_min timestamptz := date_trunc('minute', now()); v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
        d public.int_usage; m public.int_usage; v_cost integer := greatest(coalesce(p_cost, 1), 1);
begin
  select * into c from public.int_connections where tenant_id = p_tenant_id and id = p_connection_id;
  if not found then raise exception 'connection not found' using errcode = 'P0404'; end if;
  if c.status = 'deactivated' or (c.status <> 'active' and not p_testing) or (p_testing and c.status not in ('draft', 'active', 'suspended', 'pending_approval')) then
    return jsonb_build_object('allowed', false, 'reason', 'connection_not_active');
  end if;
  insert into public.int_usage (tenant_id, connection_id, period, bucket) values (p_tenant_id, p_connection_id, 'd', v_day), (p_tenant_id, p_connection_id, 'm', v_min) on conflict do nothing;
  select * into d from public.int_usage where tenant_id = p_tenant_id and connection_id = p_connection_id and period = 'd' and bucket = v_day for update;
  select * into m from public.int_usage where tenant_id = p_tenant_id and connection_id = p_connection_id and period = 'm' and bucket = v_min for update;
  if d.calls + v_cost > c.daily_quota then
    update public.int_usage set throttled = throttled + 1 where tenant_id = p_tenant_id and connection_id = p_connection_id and period = 'd' and bucket = v_day;
    return jsonb_build_object('allowed', false, 'reason', 'daily_quota_exceeded', 'retry_after_seconds', greatest(60, floor(extract(epoch from (v_day + interval '1 day' - now())))::int), 'remaining_day', 0, 'remaining_minute', greatest(c.rate_per_minute - m.calls, 0));
  end if;
  if m.calls + v_cost > c.rate_per_minute then
    update public.int_usage set throttled = throttled + 1 where tenant_id = p_tenant_id and connection_id = p_connection_id and ((period = 'm' and bucket = v_min) or (period = 'd' and bucket = v_day));
    return jsonb_build_object('allowed', false, 'reason', 'rate_limited', 'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_min + interval '1 minute' - now())))::int), 'remaining_minute', 0, 'remaining_day', greatest(c.daily_quota - d.calls, 0));
  end if;
  update public.int_usage set calls = calls + v_cost where tenant_id = p_tenant_id and connection_id = p_connection_id and ((period = 'd' and bucket = v_day) or (period = 'm' and bucket = v_min));
  return jsonb_build_object('allowed', true, 'remaining_minute', c.rate_per_minute - m.calls - v_cost, 'remaining_day', c.daily_quota - d.calls - v_cost);
end $$;

-- ===========================================================================
-- 5. Connections
-- ===========================================================================
create function public.int_conn_create_v1(p_tenant_id uuid, p_actor_id uuid, p_provider_key text, p_kind text, p_owner_module text, p_environment text, p_label text, p_campus_id uuid default null,
  p_base_url text default null, p_config jsonb default '{}'::jsonb, p_rate_per_minute integer default 60, p_daily_quota integer default 10000) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.int_admin(p_tenant_id, p_actor_id); c public.int_connections;
begin
  if p_campus_id is not null and not exists (select 1 from public.campuses x where x.tenant_id = p_tenant_id and x.id = p_campus_id) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if not private.int_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed for this campus' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' then raise exception 'config must be an object' using errcode = '22023'; end if;
  begin
    insert into public.int_connections (tenant_id, campus_id, provider_key, kind, owner_module, environment, label, base_url, config, rate_per_minute, daily_quota, created_by, updated_by)
    values (p_tenant_id, p_campus_id, p_provider_key, p_kind, p_owner_module, p_environment, btrim(p_label), p_base_url, coalesce(p_config, '{}'::jsonb), coalesce(p_rate_per_minute, 60), coalesce(p_daily_quota, 10000), p_actor_id, p_actor_id)
    returning * into c;
  exception when unique_violation then raise exception 'this provider already has a connection for that environment and campus' using errcode = 'P0409';
            when check_violation then raise exception 'a connection value is out of range' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'connection', 'connection.created', c.id, c.id, null, private.int_conn_json(c) - 'credentials', '{}'::jsonb);
  return private.int_conn_json(c);
end $$;

create function public.int_conn_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.designation is null and x.role::text in ('super_admin', 'principal', 'admin_staff', 'accountant');
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.int_conn_json(c) order by c.created_at desc) from public.int_connections c
    where c.tenant_id = p_tenant_id and (m.role::text <> 'accountant' or c.kind in ('payment_gateway', 'settlement'))
      and (nullif(p->>'kind', '') is null or c.kind = p->>'kind') and (nullif(p->>'status', '') is null or c.status = p->>'status') and (nullif(p->>'environment', '') is null or c.environment = p->>'environment')
      and (nullif(p->>'owner_module', '') is null or c.owner_module = p->>'owner_module') and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb);
end $$;

create function public.int_conn_get_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, false);
begin
  return private.int_conn_json(c) || jsonb_build_object(
    'endpoints', (select coalesce(jsonb_agg(to_jsonb(e) - 'tenant_id' order by e.created_at), '[]'::jsonb) from public.int_webhook_endpoints e where e.tenant_id = p_tenant_id and e.connection_id = c.id),
    'subscriptions', (select coalesce(jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.created_at), '[]'::jsonb) from public.int_subscriptions s where s.tenant_id = p_tenant_id and s.connection_id = c.id and s.status <> 'deleted'),
    'open_incident', (select to_jsonb(i) - 'tenant_id' from public.int_incidents i where i.tenant_id = p_tenant_id and i.connection_id = c.id and i.status = 'open'));
end $$;

create function public.int_conn_update_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_label text default null, p_base_url text default null, p_config jsonb default null,
  p_rate_per_minute integer default null, p_daily_quota integer default null, p_expected_updated_at timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); n public.int_connections; v_changed boolean;
begin
  select * into c from public.int_connections where id = c.id for update;
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot change' using errcode = 'P0409'; end if;
  if p_expected_updated_at is not null and p_expected_updated_at <> c.updated_at then raise exception 'the connection changed meanwhile; reload' using errcode = 'P0409'; end if;
  if p_config is not null and jsonb_typeof(p_config) <> 'object' then raise exception 'config must be an object' using errcode = '22023'; end if;
  v_changed := (p_base_url is not null and p_base_url is distinct from c.base_url) or (p_config is not null and p_config is distinct from c.config);
  begin
    update public.int_connections set label = coalesce(btrim(p_label), label), base_url = coalesce(p_base_url, base_url), config = coalesce(p_config, config),
      rate_per_minute = coalesce(p_rate_per_minute, rate_per_minute), daily_quota = coalesce(p_daily_quota, daily_quota),
      -- a changed address or setting must be tested again before the connection works: an active one is suspended until then
      last_test_ok = case when v_changed then null else last_test_ok end, status = case when v_changed and status in ('active', 'pending_approval') then 'suspended' else status end,
      updated_by = p_actor_id, updated_at = now() where id = c.id returning * into n;
  exception when check_violation then raise exception 'a connection value is out of range' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'connection', 'connection.updated', c.id, c.id, private.int_conn_json(c) - 'credentials', private.int_conn_json(n) - 'credentials', jsonb_build_object('retest_required', v_changed));
  return private.int_conn_json(n);
end $$;

create function public.int_conn_status_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); v_new text; v_reason text := left(btrim(coalesce(p_reason, '')), 300);
begin
  select * into c from public.int_connections where id = c.id for update;
  if p_action not in ('activate', 'suspend', 'resume', 'deactivate') then raise exception 'action is activate, suspend, resume or deactivate' using errcode = '22023'; end if;
  if p_action in ('suspend', 'deactivate') and char_length(v_reason) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_action = 'activate' then
    if c.status <> 'draft' then raise exception 'only a draft connection can be activated' using errcode = 'P0409'; end if;
  elsif p_action = 'resume' then
    if c.status <> 'suspended' then raise exception 'only a suspended connection can be resumed' using errcode = 'P0409'; end if;
  elsif p_action = 'suspend' then
    if c.status not in ('active', 'pending_approval') then raise exception 'only an active connection can be suspended' using errcode = 'P0409'; end if;
  elsif c.status = 'deactivated' then raise exception 'already deactivated' using errcode = 'P0409'; end if;
  if p_action in ('activate', 'resume') then
    if c.last_test_ok is distinct from true then raise exception 'test the connection successfully before it is used' using errcode = '22023'; end if;
    if coalesce(c.config->>'auth', 'credential') <> 'none' and not exists (select 1 from public.int_credentials k where k.tenant_id = p_tenant_id and k.connection_id = c.id and k.status = 'active' and k.kind <> 'webhook_secret') then
      raise exception 'register a credential first' using errcode = '22023';
    end if;
  end if;
  if p_action = 'activate' and c.environment = 'production' then
    -- production needs a second administrator
    update public.int_connections set status = 'pending_approval', requested_by = p_actor_id, updated_by = p_actor_id, updated_at = now() where id = c.id returning * into c;
    perform private.int_event(p_tenant_id, p_actor_id, 'connection', 'connection.activation_requested', c.id, c.id, null, null, '{}'::jsonb);
    return private.int_conn_json(c);
  end if;
  v_new := case p_action when 'activate' then 'active' when 'resume' then 'active' when 'suspend' then 'suspended' else 'deactivated' end;
  update public.int_connections set status = v_new, updated_by = p_actor_id, updated_at = now() where id = c.id returning * into c;
  if v_new = 'deactivated' then
    update public.int_credentials set status = 'revoked', ciphertext = 'redacted', ended_at = now(), ended_by = p_actor_id, end_reason = 'connection deactivated' where tenant_id = p_tenant_id and connection_id = c.id and status = 'active';
    update public.int_deliveries set status = 'cancelled' where tenant_id = p_tenant_id and connection_id = c.id and status in ('pending', 'delivering');
    update public.int_webhook_endpoints set status = 'disabled' where tenant_id = p_tenant_id and connection_id = c.id;
    update public.int_subscriptions set status = 'paused', updated_at = now() where tenant_id = p_tenant_id and connection_id = c.id and status = 'active';
    update public.int_sync_jobs set status = 'paused' where tenant_id = p_tenant_id and connection_id = c.id;
  end if;
  perform private.int_event(p_tenant_id, p_actor_id, 'connection', 'connection.' || v_new, c.id, c.id, null, null, jsonb_build_object('reason', v_reason, 'action', p_action));
  perform public.emit_domain_event(p_tenant_id, 'integration.connection.status_changed', jsonb_build_object('connection_id', c.id, 'provider', c.provider_key, 'status', v_new, 'campus_id', c.campus_id), 'int-st:' || gen_random_uuid()::text);
  return private.int_conn_json(c);
end $$;

-- The second administrator decides a production activation. The requester cannot: that is returned as data so the security log survives.
create function public.int_conn_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  select * into c from public.int_connections where id = c.id for update;
  if c.status <> 'pending_approval' then raise exception 'nothing to decide' using errcode = 'P0409'; end if;
  if c.requested_by = p_actor_id then
    perform private.int_event(p_tenant_id, p_actor_id, 'security', 'connection.denied_self', c.id, c.id, null, null, '{}'::jsonb);
    return jsonb_build_object('denied', 'self_approval');
  end if;
  if not p_approve and char_length(v_note) < 3 then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.int_connections set status = case when p_approve then 'active' else 'draft' end, updated_by = p_actor_id, updated_at = now() where id = c.id returning * into c;
  perform private.int_event(p_tenant_id, p_actor_id, 'connection', case when p_approve then 'connection.approved' else 'connection.rejected' end, c.id, c.id, null, null, jsonb_build_object('note', v_note));
  if p_approve then perform public.emit_domain_event(p_tenant_id, 'integration.connection.status_changed', jsonb_build_object('connection_id', c.id, 'provider', c.provider_key, 'status', 'active', 'campus_id', c.campus_id), 'int-st:' || gen_random_uuid()::text); end if;
  return private.int_conn_json(c);
end $$;

-- ===========================================================================
-- 6. Credentials: the server encrypts; the database stores ciphertext and shows only status and the last four characters
-- ===========================================================================
create function public.int_cred_set_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_kind text, p_ciphertext text, p_last4 text, p_expires_at timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); old public.int_credentials; k public.int_credentials; v_ver integer := 1;
begin
  select * into c from public.int_connections where id = c.id for update;
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot take credentials' using errcode = 'P0409'; end if;
  if p_ciphertext is null or p_ciphertext !~ '^v2\.[A-Za-z0-9_-]{1,16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' or char_length(p_ciphertext) > 4000 then raise exception 'credentials must be encrypted by the server' using errcode = '22023'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'the expiry must be in the future' using errcode = '22023'; end if;
  select * into old from public.int_credentials where tenant_id = p_tenant_id and connection_id = c.id and kind = p_kind and status = 'active' for update;
  if found then
    v_ver := old.version + 1;
    update public.int_credentials set status = 'rotated', ciphertext = 'redacted', ended_at = now(), ended_by = p_actor_id, end_reason = 'rotated' where id = old.id;
  else
    select coalesce(max(version), 0) + 1 into v_ver from public.int_credentials where tenant_id = p_tenant_id and connection_id = c.id and kind = p_kind;
  end if;
  begin
    insert into public.int_credentials (tenant_id, connection_id, kind, ciphertext, last4, version, expires_at, created_by) values (p_tenant_id, c.id, p_kind, p_ciphertext, left(coalesce(p_last4, ''), 4), v_ver, p_expires_at, p_actor_id) returning * into k;
  exception when check_violation then raise exception 'invalid credential' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'credential', case when old.id is null then 'credential.set' else 'credential.rotated' end, c.id, k.id, null, null, jsonb_build_object('kind', p_kind, 'version', v_ver));
  return jsonb_build_object('kind', k.kind, 'last4', k.last4, 'version', k.version, 'status', k.status, 'expires_at', k.expires_at, 'created_at', k.created_at);
end $$;

create function public.int_cred_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_kind text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); k public.int_credentials;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into k from public.int_credentials where tenant_id = p_tenant_id and connection_id = c.id and kind = p_kind and status = 'active' for update;
  if not found then raise exception 'no active credential of that kind' using errcode = 'P0404'; end if;
  update public.int_credentials set status = 'revoked', ciphertext = 'redacted', ended_at = now(), ended_by = p_actor_id, end_reason = left(btrim(p_reason), 300) where id = k.id;
  -- a connection without its credential cannot keep working
  if p_kind <> 'webhook_secret' and c.status in ('active', 'pending_approval') then
    update public.int_connections set status = 'suspended', last_test_ok = null, updated_at = now(), updated_by = p_actor_id where id = c.id;
  end if;
  perform private.int_event(p_tenant_id, p_actor_id, 'credential', 'credential.revoked', c.id, k.id, null, null, jsonb_build_object('kind', p_kind, 'reason', left(btrim(p_reason), 300)));
  return jsonb_build_object('kind', p_kind, 'status', 'revoked');
end $$;

create function public.int_cred_list_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('kind', k.kind, 'last4', k.last4, 'version', k.version, 'status', k.status, 'expires_at', k.expires_at, 'created_at', k.created_at, 'ended_at', k.ended_at, 'end_reason', k.end_reason) order by k.created_at desc)
    from public.int_credentials k where k.tenant_id = p_tenant_id and k.connection_id = c.id), '[]'::jsonb);
end $$;

-- Server code only: the ciphertext of the active credentials of a connection that may be used. Never returned by any route.
create function public.int_credential_runtime_v1(p_tenant_id uuid, p_connection_id uuid, p_kind text default null, p_testing boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.int_connections;
begin
  select * into c from public.int_connections where tenant_id = p_tenant_id and id = p_connection_id;
  if not found or c.status = 'deactivated' or (c.status <> 'active' and not p_testing) then return null; end if;
  return jsonb_build_object('connection_id', c.id, 'provider_key', c.provider_key, 'kind', c.kind, 'environment', c.environment, 'base_url', c.base_url, 'config', c.config,
    'credentials', coalesce((select jsonb_agg(jsonb_build_object('kind', k.kind, 'ciphertext', k.ciphertext, 'version', k.version)) from public.int_credentials k
        where k.tenant_id = p_tenant_id and k.connection_id = c.id and k.status = 'active' and (k.expires_at is null or k.expires_at > now()) and (p_kind is null or k.kind = p_kind)), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 7. Connection test result
-- ===========================================================================
create function public.int_can_configure_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true);
begin
  return true; -- private.int_conn raises (42501 / P0404) when this person may not configure this connection
end $$;

create function public.int_test_record_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_ok boolean, p_latency_ms integer default null, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); v_note text := left(btrim(coalesce(p_note, '')), 200);
begin
  update public.int_connections set last_test_at = now(), last_test_ok = p_ok, last_test_note = nullif(v_note, '') where id = c.id;
  perform private.int_health_apply(p_tenant_id, c.id, p_ok, p_latency_ms, v_note);
  perform private.int_event(p_tenant_id, p_actor_id, 'connection', case when p_ok then 'connection.test_ok' else 'connection.test_failed' end, c.id, c.id, null, null, jsonb_build_object('latency_ms', p_latency_ms, 'note', v_note));
  return (select jsonb_build_object('ok', p_ok, 'tested_at', last_test_at, 'health', health) from public.int_connections where id = c.id);
end $$;

-- ===========================================================================
-- 8. Reports, health, audit
-- ===========================================================================
create function public.int_health_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return jsonb_build_object(
    'connections', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'provider_key', c.provider_key, 'kind', c.kind, 'owner_module', c.owner_module, 'environment', c.environment, 'status', c.status, 'health', c.health,
        'consecutive_failures', c.consecutive_failures, 'last_ok_at', c.last_ok_at, 'last_test_ok', c.last_test_ok, 'campus_id', c.campus_id) order by c.health desc, c.label) from public.int_connections c
        where c.tenant_id = p_tenant_id and c.status <> 'deactivated' and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb),
    'open_incidents', coalesce((select jsonb_agg(to_jsonb(i) - 'tenant_id' order by i.opened_at desc) from public.int_incidents i join public.int_connections c on c.tenant_id = i.tenant_id and c.id = i.connection_id
        where i.tenant_id = p_tenant_id and i.status = 'open' and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb));
end $$;

create function public.int_incident_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(x) - 'tenant_id') from (select i.* from public.int_incidents i join public.int_connections c on c.tenant_id = i.tenant_id and c.id = i.connection_id
     where i.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or i.status = p->>'status') and (nullif(p->>'connection_id', '') is null or i.connection_id = (p->>'connection_id')::uuid)
       and private.int_covers(p_tenant_id, p_actor_id, c.campus_id) order by i.opened_at desc limit least(greatest(coalesce((p->>'limit')::int, 50), 1), 200)) x), '[]'::jsonb);
end $$;

create function public.int_usage_v1(p_tenant_id uuid, p_actor_id uuid, p_days integer default 7) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d integer := least(greatest(coalesce(p_days, 7), 1), 90); v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return jsonb_build_object('days', d, 'by_connection', coalesce((select jsonb_agg(row order by (row->>'calls')::int desc) from (
    select jsonb_build_object('connection_id', c.id, 'label', c.label, 'provider_key', c.provider_key, 'environment', c.environment, 'status', c.status,
      'calls', coalesce(sum(u.calls) filter (where u.period = 'd'), 0), 'failures', coalesce(sum(u.failures) filter (where u.period = 'd'), 0), 'throttled', coalesce(sum(u.throttled) filter (where u.period = 'd'), 0),
      'rejected', coalesce(sum(u.rejected) filter (where u.period = 'd'), 0),
      'avg_latency_ms', case when coalesce(sum(u.calls) filter (where u.period = 'd'), 0) > 0 then round(sum(u.latency_ms_total) filter (where u.period = 'd') / sum(u.calls) filter (where u.period = 'd')) end,
      'used_today', coalesce(sum(u.calls) filter (where u.period = 'd' and u.bucket = v_day), 0), 'daily_quota', c.daily_quota, 'rate_per_minute', c.rate_per_minute,
      'deliveries_delivered', (select count(*) from public.int_deliveries x where x.tenant_id = c.tenant_id and x.connection_id = c.id and x.status = 'delivered' and x.created_at > now() - make_interval(days => d)),
      'deliveries_dead', (select count(*) from public.int_deliveries x where x.tenant_id = c.tenant_id and x.connection_id = c.id and x.status = 'dead' and x.created_at > now() - make_interval(days => d)),
      'inbound_events', (select count(*) from public.int_inbound_events x where x.tenant_id = c.tenant_id and x.connection_id = c.id and x.received_at > now() - make_interval(days => d))) as row
    from public.int_connections c left join public.int_usage u on u.tenant_id = c.tenant_id and u.connection_id = c.id and u.bucket > now() - make_interval(days => d)
    where c.tenant_id = p_tenant_id and private.int_covers(p_tenant_id, p_actor_id, c.campus_id) group by c.id) q), '[]'::jsonb));
end $$;

create function public.int_events_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce((p->>'limit')::int, 100), 1), 500);
begin
  perform private.int_admin(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'occurred_at', e.occurred_at, 'category', e.category, 'action', e.action, 'actor_user_id', e.actor_user_id, 'actor_role', e.actor_role,
      'connection_id', e.connection_id, 'ref_id', e.ref_id, 'before', e.before, 'after', e.after, 'meta', e.meta) order by e.occurred_at desc, e.id)
    from (select x.* from public.int_events x left join public.int_connections c on c.tenant_id = x.tenant_id and c.id = x.connection_id
      where x.tenant_id = p_tenant_id and (nullif(p->>'category', '') is null or x.category = p->>'category') and (nullif(p->>'action', '') is null or x.action = p->>'action')
        and (nullif(p->>'connection_id', '') is null or x.connection_id = (p->>'connection_id')::uuid) and (nullif(p->>'from', '') is null or x.occurred_at >= (p->>'from')::timestamptz)
        and (nullif(p->>'to', '') is null or x.occurred_at < (p->>'to')::timestamptz) and (x.connection_id is null and private.int_covers(p_tenant_id, p_actor_id, null) or private.int_covers(p_tenant_id, p_actor_id, c.campus_id))
      order by x.occurred_at desc, x.id limit v_lim) e), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 9. Inbound webhooks: an endpoint belongs to one connection; the secret is the connection's webhook_secret credential
-- ===========================================================================
create function public.int_endpoint_create_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_scheme text, p_event_types text[] default '{}', p_tolerance_seconds integer default 300) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); e public.int_webhook_endpoints; t text;
begin
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot take endpoints' using errcode = 'P0409'; end if;
  foreach t in array coalesce(p_event_types, '{}') loop
    if t !~ '^[A-Za-z0-9_.:*-]{1,100}$' then raise exception 'invalid event type %', t using errcode = '22023'; end if;
  end loop;
  begin
    insert into public.int_webhook_endpoints (tenant_id, connection_id, scheme, event_types, tolerance_seconds, created_by) values (p_tenant_id, c.id, p_scheme, coalesce(p_event_types, '{}'), coalesce(p_tolerance_seconds, 300), p_actor_id) returning * into e;
  exception when check_violation then raise exception 'an endpoint value is out of range' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'webhook', 'endpoint.created', c.id, e.id, null, null, jsonb_build_object('scheme', p_scheme));
  return to_jsonb(e) - 'tenant_id';
end $$;

create function public.int_endpoint_list_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(e) - 'tenant_id' order by e.created_at) from public.int_webhook_endpoints e join public.int_connections c on c.tenant_id = e.tenant_id and c.id = e.connection_id
    where e.tenant_id = p_tenant_id and (p_connection_id is null or e.connection_id = p_connection_id) and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb);
end $$;

create function public.int_endpoint_status_v1(p_tenant_id uuid, p_actor_id uuid, p_endpoint_id uuid, p_action text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.int_webhook_endpoints; c public.int_connections;
begin
  if p_action not in ('enable', 'disable') then raise exception 'action is enable or disable' using errcode = '22023'; end if;
  select * into e from public.int_webhook_endpoints where tenant_id = p_tenant_id and id = p_endpoint_id;
  if not found then raise exception 'endpoint not found' using errcode = 'P0404'; end if;
  c := private.int_conn(p_tenant_id, p_actor_id, e.connection_id, true);
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot take endpoints' using errcode = 'P0409'; end if;
  update public.int_webhook_endpoints set status = case p_action when 'enable' then 'active' else 'disabled' end where id = e.id returning * into e;
  perform private.int_event(p_tenant_id, p_actor_id, 'webhook', 'endpoint.' || p_action || 'd', c.id, e.id, null, null, '{}'::jsonb);
  return to_jsonb(e) - 'tenant_id';
end $$;

-- Server code only (the unauthenticated receiver): what it needs to verify a call. Returns the secret's ciphertext; never exposed by a route.
create function public.int_endpoint_runtime_v1(p_endpoint_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.int_webhook_endpoints; c public.int_connections;
begin
  select * into e from public.int_webhook_endpoints where id = p_endpoint_id;
  if not found then return null; end if;
  select * into c from public.int_connections where tenant_id = e.tenant_id and id = e.connection_id;
  return jsonb_build_object('tenant_id', e.tenant_id, 'endpoint_id', e.id, 'connection_id', e.connection_id, 'scheme', e.scheme, 'tolerance_seconds', e.tolerance_seconds, 'event_types', e.event_types,
    'endpoint_status', e.status, 'connection_status', c.status, 'environment', c.environment, 'provider_key', c.provider_key,
    'secret_ciphertext', (select k.ciphertext from public.int_credentials k where k.tenant_id = e.tenant_id and k.connection_id = e.connection_id and k.kind = 'webhook_secret' and k.status = 'active' and (k.expires_at is null or k.expires_at > now())));
end $$;


-- A verified inbound event: stored once per provider event id (a replay only counts), then announced as a domain event so the owning module or an M29 workflow can act.
create function public.int_inbound_record_v1(p_tenant_id uuid, p_endpoint_id uuid, p_provider_event_id text, p_event_type text, p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e public.int_webhook_endpoints; c public.int_connections; v_id uuid;
begin
  select * into e from public.int_webhook_endpoints where tenant_id = p_tenant_id and id = p_endpoint_id;
  if not found or e.status <> 'active' then raise exception 'endpoint not found' using errcode = 'P0404'; end if;
  select * into c from public.int_connections where tenant_id = p_tenant_id and id = e.connection_id;
  if c.status <> 'active' then raise exception 'connection is not active' using errcode = 'P0404'; end if;
  if cardinality(e.event_types) > 0 and not (p_event_type = any (e.event_types)) then
    perform private.int_usage_bump(p_tenant_id, c.id, 0, 0, 0, 1, 0);
    return jsonb_build_object('ignored', true);
  end if;
  insert into public.int_inbound_events (tenant_id, endpoint_id, connection_id, provider_event_id, event_type, payload)
  values (p_tenant_id, e.id, c.id, left(p_provider_event_id, 200), left(p_event_type, 100), coalesce(p_payload, '{}'::jsonb))
  on conflict (tenant_id, endpoint_id, provider_event_id) do nothing returning id into v_id;
  if v_id is null then
    update public.int_inbound_events set duplicates = duplicates + 1 where tenant_id = p_tenant_id and endpoint_id = e.id and provider_event_id = left(p_provider_event_id, 200) returning id into v_id;
    return jsonb_build_object('id', v_id, 'duplicate', true);
  end if;
  perform private.int_usage_bump(p_tenant_id, c.id, 1, 0, 0, 0, 0);
  perform public.emit_domain_event(p_tenant_id, 'integration.inbound.received', jsonb_build_object('inbound_id', v_id, 'endpoint_id', e.id, 'connection_id', c.id, 'provider', c.provider_key, 'event_type', left(p_event_type, 100), 'campus_id', c.campus_id), 'int-in:' || v_id::text);
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- A call that failed verification: counted, and logged at most once a minute per endpoint so a flood cannot fill the log.
create function public.int_inbound_reject_v1(p_tenant_id uuid, p_endpoint_id uuid, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e public.int_webhook_endpoints;
begin
  select * into e from public.int_webhook_endpoints where tenant_id = p_tenant_id and id = p_endpoint_id;
  if not found then return; end if;
  perform private.int_usage_bump(p_tenant_id, e.connection_id, 0, 0, 0, 1, 0);
  if not exists (select 1 from public.int_events x where x.tenant_id = p_tenant_id and x.ref_id = e.id and x.action = 'webhook.rejected' and x.occurred_at > now() - interval '1 minute') then
    perform private.int_event(p_tenant_id, null, 'security', 'webhook.rejected', e.connection_id, e.id, null, null, jsonb_build_object('reason', left(coalesce(p_reason, 'rejected'), 60)));
  end if;
end $$;

create function public.int_inbound_mark_v1(p_tenant_id uuid, p_inbound_id uuid, p_ok boolean, p_error text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.int_inbound_events;
begin
  update public.int_inbound_events set status = case when p_ok then 'processed' else 'failed' end, processed_at = now(), error = left(p_error, 300) where tenant_id = p_tenant_id and id = p_inbound_id returning * into r;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('id', r.id, 'status', r.status);
end $$;

create function public.int_inbound_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'endpoint_id', x.endpoint_id, 'connection_id', x.connection_id, 'provider_event_id', x.provider_event_id, 'event_type', x.event_type, 'status', x.status,
        'duplicates', x.duplicates, 'received_at', x.received_at, 'processed_at', x.processed_at, 'error', x.error) order by x.received_at desc)
    from (select i.* from public.int_inbound_events i join public.int_connections c on c.tenant_id = i.tenant_id and c.id = i.connection_id
      where i.tenant_id = p_tenant_id and private.int_covers(p_tenant_id, p_actor_id, c.campus_id) and (nullif(p->>'connection_id', '') is null or i.connection_id = (p->>'connection_id')::uuid)
        and (nullif(p->>'status', '') is null or i.status = p->>'status') order by i.received_at desc limit least(greatest(coalesce((p->>'limit')::int, 50), 1), 200)) x), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 10. Outbound webhooks (subscriptions) and delivery
-- ===========================================================================
create function public.int_sub_create_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_name text, p_target_url text, p_event_types text[], p_payload_fields text[] default '{}', p_campus_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); s public.int_subscriptions; t text;
begin
  if c.kind <> 'webhook_out' then raise exception 'subscriptions belong to a webhook_out connection' using errcode = '22023'; end if;
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot take subscriptions' using errcode = 'P0409'; end if;
  if p_target_url !~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(:443)?(/[^\s#?]*)?(\?[^\s#]*)?$' or p_target_url ~ '^https://[0-9.]+(:|/|$)' or p_target_url ~ '@' then raise exception 'the address must be a public https address' using errcode = '22023'; end if;
  foreach t in array p_event_types loop
    if t !~ '^[a-z][a-z_]*(\.[a-z_]+)+(\.\*)?$' and t !~ '^[a-z][a-z_]*\.\*$' then raise exception 'invalid event type %', t using errcode = '22023'; end if;
    if t ~ '^(iam|dpdp|consent|integration)\.' then raise exception 'events of % cannot be sent outside', split_part(t, '.', 1) using errcode = '22023'; end if;
  end loop;
  foreach t in array coalesce(p_payload_fields, '{}') loop
    if t !~ '^[a-z][a-z0-9_]{0,39}$' or t ~* '(secret|token|password|key|aadhaar|pan)' then raise exception 'invalid payload field %', t using errcode = '22023'; end if;
  end loop;
  if p_campus_id is not null and (not exists (select 1 from public.campuses x where x.tenant_id = p_tenant_id and x.id = p_campus_id) or not private.int_covers(p_tenant_id, p_actor_id, p_campus_id)) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.int_credentials k where k.tenant_id = p_tenant_id and k.connection_id = c.id and k.kind = 'webhook_secret' and k.status = 'active') then raise exception 'register a webhook secret first' using errcode = '22023'; end if;
  begin
    insert into public.int_subscriptions (tenant_id, connection_id, campus_id, name, target_url, event_types, payload_fields, created_by) values (p_tenant_id, c.id, p_campus_id, btrim(p_name), p_target_url, p_event_types, coalesce(p_payload_fields, '{}'), p_actor_id) returning * into s;
  exception when check_violation then raise exception 'a subscription value is out of range' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'subscription', 'subscription.created', c.id, s.id, null, jsonb_build_object('events', p_event_types, 'fields', p_payload_fields), '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;

create function public.int_sub_list_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' || jsonb_build_object('pending', (select count(*) from public.int_deliveries d where d.tenant_id = s.tenant_id and d.subscription_id = s.id and d.status in ('pending', 'delivering')),
        'dead', (select count(*) from public.int_deliveries d where d.tenant_id = s.tenant_id and d.subscription_id = s.id and d.status = 'dead')) order by s.created_at)
    from public.int_subscriptions s join public.int_connections c on c.tenant_id = s.tenant_id and c.id = s.connection_id
    where s.tenant_id = p_tenant_id and s.status <> 'deleted' and (p_connection_id is null or s.connection_id = p_connection_id) and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb);
end $$;

create function public.int_sub_status_v1(p_tenant_id uuid, p_actor_id uuid, p_subscription_id uuid, p_action text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.int_subscriptions; c public.int_connections;
begin
  if p_action not in ('pause', 'resume', 'delete') then raise exception 'action is pause, resume or delete' using errcode = '22023'; end if;
  select * into s from public.int_subscriptions where tenant_id = p_tenant_id and id = p_subscription_id and status <> 'deleted';
  if not found then raise exception 'subscription not found' using errcode = 'P0404'; end if;
  c := private.int_conn(p_tenant_id, p_actor_id, s.connection_id, true);
  update public.int_subscriptions set status = case p_action when 'pause' then 'paused' when 'resume' then 'active' else 'deleted' end, updated_at = now() where id = s.id returning * into s;
  if p_action = 'delete' then update public.int_deliveries set status = 'cancelled' where tenant_id = p_tenant_id and subscription_id = s.id and status in ('pending', 'delivering'); end if;
  perform private.int_event(p_tenant_id, p_actor_id, 'subscription', 'subscription.' || p_action, c.id, s.id, null, null, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;

-- Turns new domain events into deliveries for matching subscriptions. Reads the outbox with its own cursor and never consumes it.
create function public.int_ingest_events_v1(p_limit integer default 500) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; cur public.int_event_cursor; ev record; s record; v_pay jsonb; f text; n_ev integer := 0; n_del integer := 0; last_t timestamptz; last_i uuid; v_camp uuid; n integer;
begin
  for t in select distinct s2.tenant_id from public.int_subscriptions s2 join public.int_connections c on c.tenant_id = s2.tenant_id and c.id = s2.connection_id where s2.status = 'active' and c.status = 'active' loop
    insert into public.int_event_cursor (tenant_id) values (t.tenant_id) on conflict do nothing;
    select * into cur from public.int_event_cursor where tenant_id = t.tenant_id for update skip locked;
    if not found then continue; end if;
    last_t := cur.last_created_at; last_i := cur.last_id;
    for ev in select e.* from public.domain_events e where e.tenant_id = t.tenant_id
                and ((e.created_at, e.id) > (cur.last_created_at, coalesce(cur.last_id, '00000000-0000-0000-0000-000000000000'::uuid)) or (e.created_at > now() - interval '2 minutes' and e.created_at <= cur.last_created_at))
              order by e.created_at, e.id limit greatest(least(p_limit, 2000), 1) loop
      n_ev := n_ev + 1;
      if (ev.created_at, ev.id) > (last_t, coalesce(last_i, '00000000-0000-0000-0000-000000000000'::uuid)) then last_t := ev.created_at; last_i := ev.id; end if;
      if ev.event_type ~ '^(iam|dpdp|consent|integration)\.' then continue; end if;
      v_camp := null;
      if ev.payload->>'campus_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_camp := (ev.payload->>'campus_id')::uuid; end if;
      for s in select x.*, c.rate_per_minute from public.int_subscriptions x join public.int_connections c on c.tenant_id = x.tenant_id and c.id = x.connection_id
                where x.tenant_id = t.tenant_id and x.status = 'active' and c.status = 'active' and x.created_at <= ev.created_at
                  and exists (select 1 from unnest(x.event_types) pt where pt = ev.event_type or (pt like '%.*' and starts_with(ev.event_type, left(pt, length(pt) - 1))))
                  and (x.campus_id is null or x.campus_id = v_camp) loop
        -- the envelope names the event; only fields the administrator listed travel with it
        v_pay := jsonb_build_object('id', ev.id, 'type', ev.event_type, 'occurred_at', ev.created_at, 'data', '{}'::jsonb);
        foreach f in array s.payload_fields loop
          if ev.payload ? f then v_pay := jsonb_set(v_pay, array['data', f], ev.payload->f); end if;
        end loop;
        insert into public.int_deliveries (tenant_id, subscription_id, connection_id, event_id, event_type, payload) values (t.tenant_id, s.id, s.connection_id, ev.id, ev.event_type, v_pay) on conflict do nothing;
        get diagnostics n = row_count; n_del := n_del + n;
      end loop;
    end loop;
    update public.int_event_cursor set last_created_at = last_t, last_id = last_i, updated_at = now() where tenant_id = t.tenant_id;
  end loop;
  return jsonb_build_object('events_seen', n_ev, 'deliveries_created', n_del);
end $$;

-- Workers claim due deliveries with row locks; a lease that ran out (a crashed worker) is claimable again and the attempt counts.
create function public.int_delivery_claim_v1(p_worker text, p_limit integer default 20, p_lease_seconds integer default 60) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d record; out jsonb := '[]'::jsonb; sec text; s public.int_subscriptions; c public.int_connections;
begin
  for d in select x.* from public.int_deliveries x where (x.status = 'pending' and x.next_attempt_at <= now()) or (x.status = 'delivering' and x.lease_expires_at < now())
            order by x.next_attempt_at limit greatest(least(p_limit, 100), 1) for update skip locked loop
    select * into s from public.int_subscriptions where tenant_id = d.tenant_id and id = d.subscription_id;
    select * into c from public.int_connections where tenant_id = d.tenant_id and id = d.connection_id;
    if s.status <> 'active' or c.status <> 'active' then
      update public.int_deliveries set status = 'cancelled' where id = d.id and (s.status = 'deleted' or c.status = 'deactivated');
      if s.status = 'paused' or c.status in ('suspended', 'pending_approval', 'draft') then update public.int_deliveries set next_attempt_at = now() + interval '5 minutes', status = 'pending', lease_expires_at = null where id = d.id; end if;
      continue;
    end if;
    if d.attempts >= d.max_attempts then
      update public.int_deliveries set status = 'dead', last_error = 'worker lost the delivery too many times' where id = d.id;
      perform private.int_event(d.tenant_id, null, 'delivery', 'delivery.dead', d.connection_id, d.id, null, null, jsonb_build_object('reason', 'lease_expired'));
      perform public.emit_domain_event(d.tenant_id, 'integration.delivery.dead', jsonb_build_object('delivery_id', d.id, 'subscription_id', d.subscription_id, 'connection_id', d.connection_id), 'int-dead:' || d.id::text);
      continue;
    end if;
    select k.ciphertext into sec from public.int_credentials k where k.tenant_id = d.tenant_id and k.connection_id = d.connection_id and k.kind = 'webhook_secret' and k.status = 'active';
    if sec is null then
      update public.int_deliveries set status = 'pending', next_attempt_at = now() + interval '10 minutes', last_error = 'no webhook secret', lease_expires_at = null where id = d.id; continue;
    end if;
    update public.int_deliveries set status = 'delivering', attempts = attempts + 1, worker = left(p_worker, 60), lease_expires_at = now() + make_interval(secs => least(greatest(p_lease_seconds, 10), 600)) where id = d.id;
    out := out || jsonb_build_object('id', d.id, 'tenant_id', d.tenant_id, 'subscription_id', d.subscription_id, 'connection_id', d.connection_id, 'event_id', d.event_id, 'event_type', d.event_type,
      'payload', d.payload, 'attempt', d.attempts + 1, 'max_attempts', d.max_attempts, 'target_url', s.target_url, 'environment', c.environment, 'secret_ciphertext', sec);
  end loop;
  return out;
end $$;

create function public.int_delivery_complete_v1(p_tenant_id uuid, p_delivery_id uuid, p_worker text, p_ok boolean, p_status integer default null, p_error text default null, p_retry_after_seconds integer default null,
  p_permanent boolean default false, p_reachable boolean default null, p_latency_ms integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.int_deliveries; v_next timestamptz;
begin
  select * into d from public.int_deliveries where tenant_id = p_tenant_id and id = p_delivery_id for update;
  if not found then raise exception 'delivery not found' using errcode = 'P0404'; end if;
  if d.status <> 'delivering' or d.worker is distinct from left(p_worker, 60) then return jsonb_build_object('stale', true, 'status', d.status); end if;
  perform private.int_health_apply(p_tenant_id, d.connection_id, coalesce(p_reachable, p_ok), p_latency_ms, left(p_error, 200));
  if p_ok then
    update public.int_deliveries set status = 'delivered', delivered_at = now(), last_status = p_status, last_error = null, lease_expires_at = null where id = d.id;
    return jsonb_build_object('status', 'delivered');
  end if;
  if p_permanent or d.attempts >= d.max_attempts then
    update public.int_deliveries set status = 'dead', last_status = p_status, last_error = left(coalesce(p_error, 'failed'), 300), lease_expires_at = null where id = d.id;
    perform private.int_event(p_tenant_id, null, 'delivery', 'delivery.dead', d.connection_id, d.id, null, null, jsonb_build_object('status', p_status, 'attempts', d.attempts, 'permanent', p_permanent));
    perform public.emit_domain_event(p_tenant_id, 'integration.delivery.dead', jsonb_build_object('delivery_id', d.id, 'subscription_id', d.subscription_id, 'connection_id', d.connection_id), 'int-dead:' || d.id::text);
    return jsonb_build_object('status', 'dead');
  end if;
  v_next := now() + make_interval(secs => least(greatest(coalesce(p_retry_after_seconds, 0), 60 * power(2, d.attempts - 1)::int), 21600));
  update public.int_deliveries set status = 'pending', next_attempt_at = v_next, last_status = p_status, last_error = left(coalesce(p_error, 'failed'), 300), lease_expires_at = null where id = d.id;
  return jsonb_build_object('status', 'pending', 'next_attempt_at', v_next);
end $$;

create function public.int_delivery_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'subscription_id', x.subscription_id, 'connection_id', x.connection_id, 'event_id', x.event_id, 'event_type', x.event_type, 'status', x.status, 'attempts', x.attempts,
        'max_attempts', x.max_attempts, 'next_attempt_at', x.next_attempt_at, 'last_status', x.last_status, 'last_error', x.last_error, 'delivered_at', x.delivered_at, 'created_at', x.created_at) order by x.created_at desc)
    from (select d.* from public.int_deliveries d join public.int_connections c on c.tenant_id = d.tenant_id and c.id = d.connection_id
      where d.tenant_id = p_tenant_id and private.int_covers(p_tenant_id, p_actor_id, c.campus_id) and (nullif(p->>'status', '') is null or d.status = p->>'status')
        and (nullif(p->>'subscription_id', '') is null or d.subscription_id = (p->>'subscription_id')::uuid) and (nullif(p->>'connection_id', '') is null or d.connection_id = (p->>'connection_id')::uuid)
      order by d.created_at desc limit least(greatest(coalesce((p->>'limit')::int, 50), 1), 200) offset greatest(coalesce((p->>'offset')::int, 0), 0)) x), '[]'::jsonb);
end $$;

create function public.int_delivery_requeue_v1(p_tenant_id uuid, p_actor_id uuid, p_delivery_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.int_deliveries; c public.int_connections;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into d from public.int_deliveries where tenant_id = p_tenant_id and id = p_delivery_id for update;
  if not found then raise exception 'delivery not found' using errcode = 'P0404'; end if;
  c := private.int_conn(p_tenant_id, p_actor_id, d.connection_id, true);
  if d.status <> 'dead' then raise exception 'only a dead delivery can be requeued' using errcode = 'P0409'; end if;
  update public.int_deliveries set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null where id = d.id;
  perform private.int_event(p_tenant_id, p_actor_id, 'delivery', 'delivery.requeued', c.id, d.id, null, null, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return jsonb_build_object('id', d.id, 'status', 'pending');
end $$;

create function public.int_delivery_discard_v1(p_tenant_id uuid, p_actor_id uuid, p_delivery_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.int_deliveries; c public.int_connections;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into d from public.int_deliveries where tenant_id = p_tenant_id and id = p_delivery_id for update;
  if not found then raise exception 'delivery not found' using errcode = 'P0404'; end if;
  c := private.int_conn(p_tenant_id, p_actor_id, d.connection_id, true);
  if d.status <> 'dead' then raise exception 'only a dead delivery can be discarded' using errcode = 'P0409'; end if;
  update public.int_deliveries set status = 'cancelled' where id = d.id;
  perform private.int_event(p_tenant_id, p_actor_id, 'delivery', 'delivery.discarded', c.id, d.id, null, null, jsonb_build_object('reason', left(btrim(p_reason), 300)));
  return jsonb_build_object('id', d.id, 'status', 'cancelled');
end $$;

-- ===========================================================================
-- 11. Mappings (versioned; applied by server code) and sync jobs (claimed and recorded here, run by the owning module's handler)
-- ===========================================================================
create function public.int_mapping_set_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_name text, p_direction text, p_rules jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); r jsonb; v_ver integer; m public.int_mappings;
begin
  if jsonb_typeof(p_rules) <> 'array' then raise exception 'rules must be a list' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(r) <> 'object' or coalesce(r->>'from', '') !~ '^[A-Za-z0-9_.\[\]-]{1,80}$' or coalesce(r->>'to', '') !~ '^[A-Za-z0-9_.-]{1,80}$'
       or coalesce(r->>'transform', 'copy') not in ('copy', 'trim', 'upper', 'lower', 'number', 'boolean', 'date_iso', 'default', 'map', 'phone_in') then raise exception 'invalid mapping rule' using errcode = '22023'; end if;
    if r->>'transform' = 'map' and coalesce(jsonb_typeof(r->'values'), '') <> 'object' then raise exception 'a map rule needs values' using errcode = '22023'; end if;
  end loop;
  select coalesce(max(version), 0) + 1 into v_ver from public.int_mappings where tenant_id = p_tenant_id and connection_id = c.id and name = p_name;
  begin
    insert into public.int_mappings (tenant_id, connection_id, name, direction, version, rules, created_by) values (p_tenant_id, c.id, p_name, p_direction, v_ver, p_rules, p_actor_id) returning * into m;
  exception when check_violation then raise exception 'invalid mapping' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'mapping', 'mapping.saved', c.id, m.id, null, null, jsonb_build_object('name', p_name, 'version', v_ver, 'rules', jsonb_array_length(p_rules)));
  return to_jsonb(m) - 'tenant_id';
end $$;

create function public.int_mapping_list_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, false);
begin
  return coalesce((select jsonb_agg(to_jsonb(m) - 'tenant_id' order by m.name) from (select distinct on (x.name) x.* from public.int_mappings x where x.tenant_id = p_tenant_id and x.connection_id = c.id order by x.name, x.version desc) m), '[]'::jsonb);
end $$;

create function public.int_sync_set_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid, p_name text, p_resource text, p_direction text, p_schedule_minutes integer default null, p_mapping_name text default null, p_status text default 'active') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.int_connections := private.int_conn(p_tenant_id, p_actor_id, p_connection_id, true); j public.int_sync_jobs;
begin
  if c.status = 'deactivated' then raise exception 'a deactivated connection cannot take sync jobs' using errcode = 'P0409'; end if;
  begin
    insert into public.int_sync_jobs (tenant_id, connection_id, name, resource, direction, schedule_minutes, mapping_name, status, next_run_at, created_by)
    values (p_tenant_id, c.id, p_name, p_resource, p_direction, p_schedule_minutes, p_mapping_name, coalesce(p_status, 'active'), case when p_schedule_minutes is not null then now() + make_interval(mins => p_schedule_minutes) end, p_actor_id)
    on conflict (tenant_id, connection_id, name) do update set resource = excluded.resource, direction = excluded.direction, schedule_minutes = excluded.schedule_minutes, mapping_name = excluded.mapping_name, status = excluded.status,
      next_run_at = case when excluded.status = 'active' and excluded.schedule_minutes is not null then coalesce(public.int_sync_jobs.next_run_at, now() + make_interval(mins => excluded.schedule_minutes)) else null end
    returning * into j;
  exception when check_violation then raise exception 'a sync value is out of range' using errcode = '22023'; end;
  perform private.int_event(p_tenant_id, p_actor_id, 'sync', 'sync.saved', c.id, j.id, null, null, jsonb_build_object('name', p_name, 'resource', p_resource, 'schedule_minutes', p_schedule_minutes, 'status', j.status));
  return to_jsonb(j) - 'tenant_id';
end $$;

create function public.int_sync_list_v1(p_tenant_id uuid, p_actor_id uuid, p_connection_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  return coalesce((select jsonb_agg(to_jsonb(j) - 'tenant_id' || jsonb_build_object('last_run', (select to_jsonb(r) - 'tenant_id' from public.int_sync_runs r where r.tenant_id = j.tenant_id and r.job_id = j.id order by r.started_at desc limit 1)) order by j.name)
    from public.int_sync_jobs j join public.int_connections c on c.tenant_id = j.tenant_id and c.id = j.connection_id
    where j.tenant_id = p_tenant_id and (p_connection_id is null or j.connection_id = p_connection_id) and private.int_covers(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb);
end $$;

create function public.int_sync_run_now_v1(p_tenant_id uuid, p_actor_id uuid, p_job_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare j public.int_sync_jobs; c public.int_connections;
begin
  select * into j from public.int_sync_jobs where tenant_id = p_tenant_id and id = p_job_id for update;
  if not found then raise exception 'sync job not found' using errcode = 'P0404'; end if;
  c := private.int_conn(p_tenant_id, p_actor_id, j.connection_id, true);
  if c.status <> 'active' then raise exception 'the connection is not active' using errcode = 'P0409'; end if;
  update public.int_sync_jobs set next_run_at = now(), status = 'active' where id = j.id;
  perform private.int_event(p_tenant_id, p_actor_id, 'sync', 'sync.run_requested', c.id, j.id, null, null, '{}'::jsonb);
  return jsonb_build_object('id', j.id, 'queued', true);
end $$;

create function public.int_sync_runs_list_v1(p_tenant_id uuid, p_actor_id uuid, p_job_id uuid, p_limit integer default 30) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j public.int_sync_jobs;
begin
  perform private.int_viewer(p_tenant_id, p_actor_id);
  select * into j from public.int_sync_jobs x where x.tenant_id = p_tenant_id and x.id = p_job_id;
  if not found or not private.int_covers(p_tenant_id, p_actor_id, (select c.campus_id from public.int_connections c where c.tenant_id = p_tenant_id and c.id = j.connection_id)) then raise exception 'sync job not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) - 'tenant_id' order by r.started_at desc) from (select * from public.int_sync_runs x where x.tenant_id = p_tenant_id and x.job_id = j.id order by x.started_at desc limit least(greatest(p_limit, 1), 100)) r), '[]'::jsonb);
end $$;

create function public.int_sync_claim_v1(p_worker text, p_limit integer default 10, p_lease_seconds integer default 300) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare j record; out jsonb := '[]'::jsonb; r public.int_sync_runs; v_att integer;
begin
  for j in select x.*, c.provider_key, c.environment, c.base_url, c.config from public.int_sync_jobs x join public.int_connections c on c.tenant_id = x.tenant_id and c.id = x.connection_id
            where x.status = 'active' and c.status = 'active' and x.next_run_at <= now()
              and not exists (select 1 from public.int_sync_runs q where q.tenant_id = x.tenant_id and q.job_id = x.id and q.status = 'running' and q.lease_expires_at > now())
            order by x.next_run_at limit greatest(least(p_limit, 50), 1) for update of x skip locked loop
    -- a run whose worker vanished is closed as failed before a new one starts
    update public.int_sync_runs set status = 'failed', finished_at = now(), error = 'worker lost the run' where tenant_id = j.tenant_id and job_id = j.id and status = 'running' and lease_expires_at <= now();
    select count(*) + 1 into v_att from (select status from public.int_sync_runs where tenant_id = j.tenant_id and job_id = j.id order by started_at desc limit 5) q where q.status in ('failed');
    insert into public.int_sync_runs (tenant_id, job_id, attempt, worker, lease_expires_at) values (j.tenant_id, j.id, v_att, left(p_worker, 60), now() + make_interval(secs => least(greatest(p_lease_seconds, 30), 1800))) returning * into r;
    update public.int_sync_jobs set next_run_at = null, last_run_at = now() where id = j.id;
    out := out || jsonb_build_object('run_id', r.id, 'job_id', j.id, 'tenant_id', j.tenant_id, 'connection_id', j.connection_id, 'name', j.name, 'resource', j.resource, 'direction', j.direction, 'mapping_name', j.mapping_name,
      'cursor', j.cursor, 'provider_key', j.provider_key, 'environment', j.environment, 'base_url', j.base_url, 'attempt', r.attempt);
  end loop;
  return out;
end $$;

create function public.int_sync_complete_v1(p_tenant_id uuid, p_run_id uuid, p_worker text, p_ok boolean, p_items integer default 0, p_cursor jsonb default null, p_error text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.int_sync_runs; j public.int_sync_jobs; v_fail integer;
begin
  select * into r from public.int_sync_runs where tenant_id = p_tenant_id and id = p_run_id for update;
  if not found then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.status <> 'running' or r.worker is distinct from left(p_worker, 60) then return jsonb_build_object('stale', true, 'status', r.status); end if;
  select * into j from public.int_sync_jobs where tenant_id = p_tenant_id and id = r.job_id for update;
  if p_ok then
    update public.int_sync_runs set status = 'ok', items = greatest(p_items, 0), finished_at = now(), lease_expires_at = null where id = r.id;
    update public.int_sync_jobs set cursor = coalesce(p_cursor, cursor), next_run_at = case when schedule_minutes is not null and status = 'active' then now() + make_interval(mins => schedule_minutes) end where id = j.id;
    perform private.int_health_apply(p_tenant_id, j.connection_id, true, null, null);
    return jsonb_build_object('status', 'ok');
  end if;
  select count(*) into v_fail from (select status from public.int_sync_runs where tenant_id = p_tenant_id and job_id = j.id and id <> r.id order by started_at desc limit 4) q where q.status in ('failed', 'dead');
  perform private.int_health_apply(p_tenant_id, j.connection_id, false, null, left(p_error, 200));
  if v_fail + 1 >= 5 then
    update public.int_sync_runs set status = 'dead', error = left(p_error, 300), finished_at = now(), lease_expires_at = null where id = r.id;
    update public.int_sync_jobs set status = 'paused', next_run_at = null where id = j.id;
    perform private.int_event(p_tenant_id, null, 'sync', 'sync.dead', j.connection_id, j.id, null, null, jsonb_build_object('failures', v_fail + 1));
    perform public.emit_domain_event(p_tenant_id, 'integration.sync.dead', jsonb_build_object('job_id', j.id, 'connection_id', j.connection_id), 'int-sync-dead:' || r.id::text);
    return jsonb_build_object('status', 'dead');
  end if;
  update public.int_sync_runs set status = 'failed', error = left(p_error, 300), finished_at = now(), lease_expires_at = null where id = r.id;
  update public.int_sync_jobs set next_run_at = now() + make_interval(mins => least(power(2, v_fail)::int * 5, 360)) where id = j.id;
  return jsonb_build_object('status', 'failed');
end $$;

-- ===========================================================================
-- 12. Housekeeping: credentials past their expiry, old counters and finished history (the audit log is never purged)
-- ===========================================================================
create function public.int_sweep_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare k record; n_exp integer := 0; n_use integer; n_del integer; n_in integer;
begin
  for k in select * from public.int_credentials where status = 'active' and expires_at is not null and expires_at <= now() for update skip locked loop
    update public.int_credentials set status = 'revoked', ciphertext = 'redacted', ended_at = now(), end_reason = 'expired' where id = k.id;
    if k.kind <> 'webhook_secret' then update public.int_connections set status = 'suspended', last_test_ok = null, updated_at = now() where tenant_id = k.tenant_id and id = k.connection_id and status in ('active', 'pending_approval'); end if;
    perform private.int_event(k.tenant_id, null, 'credential', 'credential.expired', k.connection_id, k.id, null, null, jsonb_build_object('kind', k.kind));
    n_exp := n_exp + 1;
  end loop;
  delete from public.int_usage where (period = 'm' and bucket < now() - interval '2 days') or (period = 'd' and bucket < now() - interval '400 days');
  get diagnostics n_use = row_count;
  delete from public.int_deliveries where status in ('delivered', 'cancelled') and created_at < now() - interval '90 days';
  get diagnostics n_del = row_count;
  delete from public.int_inbound_events where received_at < now() - interval '90 days';
  get diagnostics n_in = row_count;
  return jsonb_build_object('credentials_expired', n_exp, 'usage_rows_purged', n_use, 'deliveries_purged', n_del, 'inbound_purged', n_in);
end $$;

-- ===========================================================================
-- 19. Grants: the service role only
-- ===========================================================================
revoke all on function private.int_events_immutable() from public, anon, authenticated;
grant execute on function private.int_events_immutable() to service_role;
revoke all on function private.int_events_no_truncate() from public, anon, authenticated;
grant execute on function private.int_events_no_truncate() to service_role;
revoke all on function private.int_cred_guard() from public, anon, authenticated;
grant execute on function private.int_cred_guard() to service_role;
revoke all on function private.int_mapping_guard() from public, anon, authenticated;
grant execute on function private.int_mapping_guard() to service_role;
revoke all on function private.int_redact(jsonb) from public, anon, authenticated;
grant execute on function private.int_redact(jsonb) to service_role;
revoke all on function private.int_event(uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function private.int_event(uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,jsonb) to service_role;
revoke all on function private.int_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.int_admin(uuid,uuid) to service_role;
revoke all on function private.int_viewer(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.int_viewer(uuid,uuid,text) to service_role;
revoke all on function private.int_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.int_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.int_conn(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.int_conn(uuid,uuid,uuid,boolean) to service_role;
revoke all on function private.int_conn_json(public.int_connections) from public, anon, authenticated;
grant execute on function private.int_conn_json(public.int_connections) to service_role;
revoke all on function private.int_usage_bump(uuid,uuid,integer,integer,integer,integer,bigint) from public, anon, authenticated;
grant execute on function private.int_usage_bump(uuid,uuid,integer,integer,integer,integer,bigint) to service_role;
revoke all on function private.int_health_apply(uuid,uuid,boolean,integer,text) from public, anon, authenticated;
grant execute on function private.int_health_apply(uuid,uuid,boolean,integer,text) to service_role;
revoke all on function public.int_health_record_v1(uuid,uuid,boolean,integer,text) from public, anon, authenticated;
grant execute on function public.int_health_record_v1(uuid,uuid,boolean,integer,text) to service_role;
revoke all on function public.int_consume_v1(uuid,uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.int_consume_v1(uuid,uuid,integer,boolean) to service_role;
revoke all on function public.int_conn_create_v1(uuid,uuid,text,text,text,text,text,uuid,text,jsonb,integer,integer) from public, anon, authenticated;
grant execute on function public.int_conn_create_v1(uuid,uuid,text,text,text,text,text,uuid,text,jsonb,integer,integer) to service_role;
revoke all on function public.int_conn_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.int_conn_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.int_conn_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_conn_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_conn_update_v1(uuid,uuid,uuid,text,text,jsonb,integer,integer,timestamptz) from public, anon, authenticated;
grant execute on function public.int_conn_update_v1(uuid,uuid,uuid,text,text,jsonb,integer,integer,timestamptz) to service_role;
revoke all on function public.int_conn_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.int_conn_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.int_conn_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.int_conn_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.int_cred_set_v1(uuid,uuid,uuid,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.int_cred_set_v1(uuid,uuid,uuid,text,text,text,timestamptz) to service_role;
revoke all on function public.int_cred_revoke_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.int_cred_revoke_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.int_cred_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_cred_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_credential_runtime_v1(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.int_credential_runtime_v1(uuid,uuid,text,boolean) to service_role;
revoke all on function public.int_can_configure_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_can_configure_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_test_record_v1(uuid,uuid,uuid,boolean,integer,text) from public, anon, authenticated;
grant execute on function public.int_test_record_v1(uuid,uuid,uuid,boolean,integer,text) to service_role;
revoke all on function public.int_health_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_health_v1(uuid,uuid) to service_role;
revoke all on function public.int_incident_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.int_incident_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.int_usage_v1(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.int_usage_v1(uuid,uuid,integer) to service_role;
revoke all on function public.int_events_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.int_events_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.int_endpoint_create_v1(uuid,uuid,uuid,text,text[],integer) from public, anon, authenticated;
grant execute on function public.int_endpoint_create_v1(uuid,uuid,uuid,text,text[],integer) to service_role;
revoke all on function public.int_endpoint_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_endpoint_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_endpoint_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.int_endpoint_status_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.int_endpoint_runtime_v1(uuid) from public, anon, authenticated;
grant execute on function public.int_endpoint_runtime_v1(uuid) to service_role;
revoke all on function public.int_inbound_record_v1(uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.int_inbound_record_v1(uuid,uuid,text,text,jsonb) to service_role;
revoke all on function public.int_inbound_reject_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.int_inbound_reject_v1(uuid,uuid,text) to service_role;
revoke all on function public.int_inbound_mark_v1(uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.int_inbound_mark_v1(uuid,uuid,boolean,text) to service_role;
revoke all on function public.int_inbound_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.int_inbound_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.int_sub_create_v1(uuid,uuid,uuid,text,text,text[],text[],uuid) from public, anon, authenticated;
grant execute on function public.int_sub_create_v1(uuid,uuid,uuid,text,text,text[],text[],uuid) to service_role;
revoke all on function public.int_sub_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_sub_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_sub_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.int_sub_status_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.int_ingest_events_v1(integer) from public, anon, authenticated;
grant execute on function public.int_ingest_events_v1(integer) to service_role;
revoke all on function public.int_delivery_claim_v1(text,integer,integer) from public, anon, authenticated;
grant execute on function public.int_delivery_claim_v1(text,integer,integer) to service_role;
revoke all on function public.int_delivery_complete_v1(uuid,uuid,text,boolean,integer,text,integer,boolean,boolean,integer) from public, anon, authenticated;
grant execute on function public.int_delivery_complete_v1(uuid,uuid,text,boolean,integer,text,integer,boolean,boolean,integer) to service_role;
revoke all on function public.int_delivery_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.int_delivery_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.int_delivery_requeue_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.int_delivery_requeue_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.int_delivery_discard_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.int_delivery_discard_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.int_mapping_set_v1(uuid,uuid,uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.int_mapping_set_v1(uuid,uuid,uuid,text,text,jsonb) to service_role;
revoke all on function public.int_mapping_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_mapping_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_sync_set_v1(uuid,uuid,uuid,text,text,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.int_sync_set_v1(uuid,uuid,uuid,text,text,text,integer,text,text) to service_role;
revoke all on function public.int_sync_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_sync_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_sync_run_now_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.int_sync_run_now_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.int_sync_runs_list_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.int_sync_runs_list_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.int_sync_claim_v1(text,integer,integer) from public, anon, authenticated;
grant execute on function public.int_sync_claim_v1(text,integer,integer) to service_role;
revoke all on function public.int_sync_complete_v1(uuid,uuid,text,boolean,integer,jsonb,text) from public, anon, authenticated;
grant execute on function public.int_sync_complete_v1(uuid,uuid,text,boolean,integer,jsonb,text) to service_role;
revoke all on function public.int_sweep_v1() from public, anon, authenticated;
grant execute on function public.int_sweep_v1() to service_role;
