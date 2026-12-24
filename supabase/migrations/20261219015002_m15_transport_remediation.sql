-- DronaIQ Module 15 / 015002 — Transport & Fleet remediation of the independent acceptance audit.
--
-- Additive on top of 20261219015001 (and therefore on top of the 016/018/042 transport foundation, which is
-- extended, never duplicated). Re-runnable: every statement is guarded or `create or replace`.
-- It has NO dependency on Module 4 objects: guardian authorization is enforced by the service layer through
-- Module 4's `authorize_guardian_access` contract and fails closed when that contract is absent, so the order in
-- which Module 4 (20261221…) and this migration are applied does not matter.
--
-- Findings addressed here (see MODULE_15_REMEDIATION_REPORT.md):
--   H1  guardian read paths removed from row-level security (service layer + Module 4 contract is the only path)
--   H2  authenticated device ingestion function (active trip, vehicle match, ordering, replay, rate limit, TTL)
--   H3  physical GPS pruning function; staff reads limited to unexpired rows; retention ceiling
--   H4  idempotency scoped to the original actor + request hash; strong keys; advisory-lock race safety
--   H5  odometer advanced only by the fuel-log transaction (trigger guard)
--   M1  FIFO waitlist, recomputed positions, automatic promotion when a seat frees
--   M2  vehicle-based capacity, expired-compliance block, accessibility check, fail closed on missing data
--   M3  session-specific, evidence-backed, maker-checker no-dues with append-only history
--   M4  append-only guard that still allows tenant deletion
--   M7  audit rows + idempotency for administrative writes (zones, specs, maintenance, charge schedules)
--   L1–L3 incident consistency + acknowledge, charge-schedule overlap/validation

-- ===========================================================================
-- 0. Shared helpers
-- ===========================================================================
create or replace function private.transport_key_ok(p_key text)
returns boolean language sql immutable set search_path = ''
as $$ select p_key is not null and p_key ~ '^[A-Za-z0-9._:-]{16,160}$' $$;
revoke all on function private.transport_key_ok(text) from public, anon, authenticated;
grant execute on function private.transport_key_ok(text) to service_role;

create or replace function private.transport_hash(variadic p_parts text[])
returns text language sql immutable set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce((
    select string_agg(coalesce(x, E'\x01null'), E'\x1f' order by ord) from unnest(p_parts) with ordinality as t(x, ord)
  ), ''), 'UTF8')), 'hex')
$$;
revoke all on function private.transport_hash(text[]) from public, anon, authenticated;
grant execute on function private.transport_hash(text[]) to service_role;

create or replace function private.transport_idem_lock(p_tenant uuid, p_scope text, p_actor uuid, p_key text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || '|' || p_scope || '|' || coalesce(p_actor::text, '') || '|' || p_key, 0));
end $$;
revoke all on function private.transport_idem_lock(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function private.transport_idem_lock(uuid, text, uuid, text) to service_role;

create or replace function private.transport_has_role(p_tenant uuid, p_user uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select p_user is not null and exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.role::text = any (p_roles))
$$;
revoke all on function private.transport_has_role(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function private.transport_has_role(uuid, uuid, text[]) to service_role;

-- ===========================================================================
-- 1. Schema changes
-- ===========================================================================
alter table public.transport_vehicle_specs
  add column if not exists gps_enabled boolean not null default false,
  add column if not exists gps_key_version integer not null default 1,
  add column if not exists gps_credential_issued_at timestamptz;
alter table public.transport_vehicle_specs drop constraint if exists transport_vehicle_specs_gps_key_version_check;
alter table public.transport_vehicle_specs add constraint transport_vehicle_specs_gps_key_version_check check (gps_key_version >= 1);

alter table public.transport_applications add column if not exists request_hash text;
alter table public.transport_incidents    add column if not exists request_hash text;
alter table public.transport_fuel_logs    add column if not exists request_hash text;
alter table public.transport_maintenance_logs
  add column if not exists idempotency_key text,
  add column if not exists request_hash text;
alter table public.transport_fee_clearance_snapshots
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists proposal_id uuid;

-- Idempotency keys are scoped to the ORIGINAL ACTOR (a key can never surface another actor's row) and must be strong.
alter table public.transport_applications drop constraint if exists transport_applications_idem;
alter table public.transport_incidents    drop constraint if exists transport_incidents_idem;
alter table public.transport_fuel_logs    drop constraint if exists transport_fuel_logs_idem;
create unique index if not exists transport_applications_actor_idem on public.transport_applications (tenant_id, requested_by, idempotency_key);
create unique index if not exists transport_incidents_actor_idem    on public.transport_incidents (tenant_id, reported_by, idempotency_key);
create unique index if not exists transport_fuel_logs_actor_idem    on public.transport_fuel_logs (tenant_id, recorded_by, idempotency_key);
create unique index if not exists transport_maintenance_actor_idem  on public.transport_maintenance_logs (tenant_id, recorded_by, idempotency_key) where idempotency_key is not null;

alter table public.transport_applications drop constraint if exists transport_applications_key_strength;
alter table public.transport_applications add constraint transport_applications_key_strength check (idempotency_key ~ '^[A-Za-z0-9._:-]{16,160}$') not valid;
alter table public.transport_incidents drop constraint if exists transport_incidents_key_strength;
alter table public.transport_incidents add constraint transport_incidents_key_strength check (idempotency_key ~ '^[A-Za-z0-9._:-]{16,160}$') not valid;
alter table public.transport_fuel_logs drop constraint if exists transport_fuel_logs_key_strength;
alter table public.transport_fuel_logs add constraint transport_fuel_logs_key_strength check (idempotency_key ~ '^[A-Za-z0-9._:-]{16,160}$') not valid;
alter table public.transport_maintenance_logs drop constraint if exists transport_maintenance_key_strength;
alter table public.transport_maintenance_logs add constraint transport_maintenance_key_strength check (idempotency_key is null or idempotency_key ~ '^[A-Za-z0-9._:-]{16,160}$') not valid;

-- GPS: one ping per trip per timestamp (replay guard), server arrival time for rate limiting, and a hard retention ceiling.
alter table public.transport_gps_events add column if not exists received_at timestamptz not null default now();
create index if not exists transport_gps_events_vehicle_received_idx on public.transport_gps_events (tenant_id, vehicle_id, received_at desc);
create unique index if not exists transport_gps_events_trip_ts_unique on public.transport_gps_events (tenant_id, trip_id, recorded_at);
alter table public.transport_gps_events drop constraint if exists transport_gps_events_ttl_max;
alter table public.transport_gps_events add constraint transport_gps_events_ttl_max check (expires_at <= recorded_at + interval '7 days') not valid;

-- Published schedules always carry a publication time.
alter table public.transport_charge_schedules drop constraint if exists transport_charge_schedules_published_at;
alter table public.transport_charge_schedules add constraint transport_charge_schedules_published_at check (status <> 'published' or published_at is not null) not valid;

-- Maker-checker history for fee clearance (append-only evidence trail).
create table if not exists public.transport_fee_clearance_history (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  academic_session_id uuid not null,
  action              text not null check (action in ('proposed', 'approved', 'rejected')),
  clearance_status    text not null check (clearance_status in ('cleared', 'pending_dues', 'waived', 'not_applicable')),
  outstanding_paise   bigint not null default 0 check (outstanding_paise >= 0),
  evidence_ref        text check (evidence_ref is null or length(btrim(evidence_ref)) between 3 and 120),
  reason              text check (reason is null or length(reason) <= 500),
  proposal_id         uuid,
  actor_user_id       uuid not null,
  actor_role          text not null,
  idempotency_key     text,
  request_hash        text,
  created_at          timestamptz not null default now(),
  constraint transport_fee_clearance_history_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade
);
create index if not exists transport_fee_clearance_history_student_idx on public.transport_fee_clearance_history (tenant_id, student_id, academic_session_id, created_at desc);
create unique index if not exists transport_fee_clearance_history_actor_idem on public.transport_fee_clearance_history (tenant_id, actor_user_id, idempotency_key) where idempotency_key is not null and action = 'proposed';
create unique index if not exists transport_fee_clearance_history_one_decision on public.transport_fee_clearance_history (tenant_id, proposal_id) where proposal_id is not null;
alter table public.transport_fee_clearance_history enable row level security;
alter table public.transport_fee_clearance_history force row level security;
revoke all on public.transport_fee_clearance_history from public, anon, authenticated, service_role;
grant select on public.transport_fee_clearance_history to authenticated, service_role;
drop policy if exists transport_fee_clearance_history_select on public.transport_fee_clearance_history;
create policy transport_fee_clearance_history_select on public.transport_fee_clearance_history for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

-- ===========================================================================
-- 2. M4 — append-only guard that still allows a tenant to be deleted
-- ===========================================================================
create or replace function private.forbid_transport_append_only()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- A delete is permitted ONLY when it is the cascade of deleting the tenant itself: it runs inside the referential-action
  -- trigger (trigger depth > 1) and the parent tenant row is already gone. Any direct update or delete is refused.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then
    return old;
  end if;
  raise exception '% is append-only (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end $$;
drop trigger if exists transport_fee_clearance_history_immutable on public.transport_fee_clearance_history;
create trigger transport_fee_clearance_history_immutable before update or delete on public.transport_fee_clearance_history
  for each row execute function private.forbid_transport_append_only();

-- ===========================================================================
-- 3. H5 — odometer can only be advanced by the fuel-log transaction
-- ===========================================================================
create or replace function private.transport_guard_odometer()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_writer boolean := coalesce(current_setting('app.transport_odometer_writer', true), '') = 'fuel_log';
begin
  if tg_op = 'INSERT' then
    if new.current_odometer_km <> 0 and not v_writer then
      raise exception 'odometer is advanced by fuel logs only' using errcode = '55000', hint = 'odometer_write_forbidden';
    end if;
    return new;
  end if;
  if new.current_odometer_km is distinct from old.current_odometer_km then
    if not v_writer then
      raise exception 'odometer is advanced by fuel logs only' using errcode = '55000', hint = 'odometer_write_forbidden';
    end if;
    if new.current_odometer_km < old.current_odometer_km then
      raise exception 'odometer cannot move backwards' using errcode = 'P0422', hint = 'odometer_regression';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.transport_guard_odometer() from public, anon, authenticated;
drop trigger if exists transport_vehicle_specs_odometer_guard on public.transport_vehicle_specs;
create trigger transport_vehicle_specs_odometer_guard before insert or update on public.transport_vehicle_specs
  for each row execute function private.transport_guard_odometer();

-- ===========================================================================
-- 4. H1 — guardians have NO direct row-level path to student-specific transport data.
--    Every guardian-facing read goes through the service layer, which calls Module 4's authorize_guardian_access
--    and fails closed. (Zones and published charge schedules are not student-specific and stay readable.)
-- ===========================================================================
drop policy if exists transport_applications_select on public.transport_applications;
create policy transport_applications_select on public.transport_applications for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

drop policy if exists transport_incidents_select on public.transport_incidents;
create policy transport_incidents_select on public.transport_incidents for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

drop policy if exists transport_fee_clearance_select on public.transport_fee_clearance_snapshots;
create policy transport_fee_clearance_select on public.transport_fee_clearance_snapshots for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

-- H3 — staff may read only UNEXPIRED pings; expired rows are pruned physically (section 6).
drop policy if exists transport_gps_events_select on public.transport_gps_events;
create policy transport_gps_events_select on public.transport_gps_events for select to authenticated
  using ((select auth.uid()) is not null and expires_at > now() and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- Data integrity of evidence tables: writes only through the audited RPCs below (service_role keeps SELECT only).
revoke insert, update, delete on public.transport_applications, public.transport_incidents, public.transport_fuel_logs,
  public.transport_gps_events, public.transport_fee_clearance_snapshots from service_role;

-- ===========================================================================
-- 5. H2 — authenticated device ingestion
-- ===========================================================================
create or replace function public.transport_ingest_gps_ping(
  p_tenant_id     uuid,
  p_vehicle_id    uuid,
  p_latitude      numeric,
  p_longitude     numeric,
  p_speed_kmph    numeric,
  p_heading_deg   numeric,
  p_recorded_at   timestamptz,
  p_provider_ref  text default 'device',
  p_retention_hours integer default 24,
  p_max_per_minute  integer default 30
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_spec public.transport_vehicle_specs%rowtype;
  v_trip public.transport_trips%rowtype;
  v_latest timestamptz;
  v_recent integer;
  v_ret integer := least(greatest(coalesce(p_retention_hours, 24), 1), 168);
begin
  select * into v_spec from public.transport_vehicle_specs where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id;
  if not found or not v_spec.gps_enabled then
    raise exception 'device not enabled' using errcode = 'P0403', hint = 'device_not_enabled';
  end if;
  if p_recorded_at is null or p_recorded_at < now() - interval '2 minutes' or p_recorded_at > now() + interval '30 seconds' then
    raise exception 'timestamp outside the accepted window' using errcode = 'P0422', hint = 'stale_or_future_timestamp';
  end if;

  -- The ONLY trip a ping can attach to is the vehicle's own in-progress trip. Trip identity is never client supplied.
  select * into v_trip from public.transport_trips
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id and status = 'in_progress'
   order by started_at desc nulls last, created_at desc limit 1
   for update;
  if not found then
    raise exception 'no active trip for vehicle' using errcode = 'P0409', hint = 'no_active_trip';
  end if;

  select count(*)::int into v_recent from public.transport_gps_events
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id and received_at > now() - interval '1 minute';
  if v_recent >= greatest(coalesce(p_max_per_minute, 30), 1) then
    raise exception 'rate limit exceeded' using errcode = 'P0429', hint = 'rate_limited';
  end if;

  select max(recorded_at) into v_latest from public.transport_gps_events where tenant_id = p_tenant_id and trip_id = v_trip.id;
  if v_latest is not null and p_recorded_at = v_latest then
    return jsonb_build_object('accepted', false, 'duplicate', true, 'trip_id', v_trip.id);
  end if;
  if v_latest is not null and p_recorded_at < v_latest then
    raise exception 'out of order ping' using errcode = 'P0409', hint = 'out_of_order';
  end if;
  if exists (select 1 from public.transport_gps_events where tenant_id = p_tenant_id and trip_id = v_trip.id and recorded_at = p_recorded_at) then
    return jsonb_build_object('accepted', false, 'duplicate', true, 'trip_id', v_trip.id);
  end if;

  insert into public.transport_gps_events (tenant_id, trip_id, vehicle_id, latitude, longitude, speed_kmph, heading_deg, provider_ref, recorded_at, expires_at)
  values (p_tenant_id, v_trip.id, p_vehicle_id, p_latitude, p_longitude, p_speed_kmph, p_heading_deg,
          coalesce(nullif(btrim(p_provider_ref), ''), 'device'), p_recorded_at, now() + make_interval(hours => v_ret));
  update public.transport_trips set last_ping_at = p_recorded_at, updated_at = now() where tenant_id = p_tenant_id and id = v_trip.id;
  return jsonb_build_object('accepted', true, 'duplicate', false, 'trip_id', v_trip.id);
end $$;
revoke all on function public.transport_ingest_gps_ping(uuid, uuid, numeric, numeric, numeric, numeric, timestamptz, text, integer, integer) from public, anon, authenticated;
grant execute on function public.transport_ingest_gps_ping(uuid, uuid, numeric, numeric, numeric, numeric, timestamptz, text, integer, integer) to service_role;

-- Credential lifecycle: the secret is DERIVED by the application from INTEGRATION_KEY_SECRET + (tenant, vehicle, key_version);
-- the database holds only the version and the enabled flag. Rotating bumps the version and invalidates every earlier token.
create or replace function public.transport_issue_gps_credential(p_tenant_id uuid, p_actor uuid, p_vehicle_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_spec public.transport_vehicle_specs%rowtype;
begin
  if not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = p_vehicle_id) then
    raise exception 'vehicle not found' using errcode = 'P0404';
  end if;
  insert into public.transport_vehicle_specs (tenant_id, vehicle_id) values (p_tenant_id, p_vehicle_id) on conflict (tenant_id, vehicle_id) do nothing;
  update public.transport_vehicle_specs
     set gps_key_version = case when gps_credential_issued_at is null then gps_key_version else gps_key_version + 1 end,
         gps_enabled = true, gps_credential_issued_at = now(), updated_at = now()
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id returning * into v_spec;
  perform private.audit(p_tenant_id, 'transport.gps_credential.issued', 'transport_vehicle_specs', p_vehicle_id::text,
    jsonb_build_object('key_version', v_spec.gps_key_version), p_actor, 'staff');
  return jsonb_build_object('vehicle_id', p_vehicle_id, 'key_version', v_spec.gps_key_version);
end $$;
revoke all on function public.transport_issue_gps_credential(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_issue_gps_credential(uuid, uuid, uuid) to service_role;

create or replace function public.transport_disable_gps_credential(p_tenant_id uuid, p_actor uuid, p_vehicle_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  update public.transport_vehicle_specs set gps_enabled = false, gps_key_version = gps_key_version + 1, updated_at = now()
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'vehicle spec not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'transport.gps_credential.disabled', 'transport_vehicle_specs', p_vehicle_id::text, '{}'::jsonb, p_actor, 'staff');
  return jsonb_build_object('vehicle_id', p_vehicle_id, 'enabled', false);
end $$;
revoke all on function public.transport_disable_gps_credential(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_disable_gps_credential(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- 6. H3 — physical retention
-- ===========================================================================
create or replace function public.transport_prune_gps_events(p_batch integer default 5000, p_max_batches integer default 20)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_total integer := 0; v_n integer; v_i integer := 0; v_batch integer := least(greatest(coalesce(p_batch, 5000), 1), 50000);
begin
  loop
    exit when v_i >= least(greatest(coalesce(p_max_batches, 20), 1), 200);
    delete from public.transport_gps_events where ctid in (
      select ctid from public.transport_gps_events where expires_at <= now() order by expires_at limit v_batch for update skip locked);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n; v_i := v_i + 1;
    exit when v_n < v_batch;
  end loop;
  return jsonb_build_object('deleted', v_total, 'batches', v_i, 'remaining_expired', (select count(*) from public.transport_gps_events where expires_at <= now()));
end $$;
revoke all on function public.transport_prune_gps_events(integer, integer) from public, anon, authenticated;
grant execute on function public.transport_prune_gps_events(integer, integer) to service_role;

-- ===========================================================================
-- 7. Administrative writes (M7): audited and idempotent
-- ===========================================================================
create or replace function public.transport_create_zone(
  p_tenant_id uuid, p_actor uuid, p_code text, p_name text, p_min_km numeric, p_max_km numeric, p_fee_paise bigint, p_campus text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_z public.transport_zones%rowtype;
begin
  perform private.transport_idem_lock(p_tenant_id, 'zone', null, p_code);
  select * into v_z from public.transport_zones where tenant_id = p_tenant_id and code = p_code;
  if found then
    if v_z.name = btrim(p_name) and v_z.min_distance_km = p_min_km and v_z.max_distance_km = p_max_km
       and v_z.monthly_fee_paise = p_fee_paise and v_z.campus_code = coalesce(p_campus, '') then
      return jsonb_build_object('zone', to_jsonb(v_z), 'replayed', true);
    end if;
    raise exception 'zone code already exists with different values' using errcode = 'P0409', hint = 'zone_code_exists';
  end if;
  insert into public.transport_zones (tenant_id, code, name, min_distance_km, max_distance_km, monthly_fee_paise, campus_code)
  values (p_tenant_id, p_code, btrim(p_name), p_min_km, p_max_km, p_fee_paise, coalesce(p_campus, '')) returning * into v_z;
  perform private.audit(p_tenant_id, 'transport.zone.created', 'transport_zones', v_z.id::text, jsonb_build_object('code', p_code), p_actor, 'staff');
  return jsonb_build_object('zone', to_jsonb(v_z), 'replayed', false);
end $$;
revoke all on function public.transport_create_zone(uuid, uuid, text, text, numeric, numeric, bigint, text) from public, anon, authenticated;
grant execute on function public.transport_create_zone(uuid, uuid, text, text, numeric, numeric, bigint, text) to service_role;

-- Vehicle specification upsert: NEVER touches the odometer or the GPS credential columns.
create or replace function public.transport_upsert_vehicle_spec(
  p_tenant_id uuid, p_actor uuid, p_vehicle_id uuid, p_ownership text, p_fuel_type text, p_make_model text, p_model_year integer,
  p_chassis_last4 text, p_engine_last4 text, p_wheelchair boolean, p_cctv boolean, p_gps_device_ref text, p_zone_id uuid, p_campus text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_s public.transport_vehicle_specs%rowtype;
begin
  if not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = p_vehicle_id) then
    raise exception 'vehicle not found' using errcode = 'P0404';
  end if;
  insert into public.transport_vehicle_specs (tenant_id, vehicle_id, ownership_type, fuel_type, make_model, model_year, chassis_last4, engine_last4,
                                              wheelchair_accessible, cctv_installed, gps_device_ref, zone_id, campus_code)
  values (p_tenant_id, p_vehicle_id, p_ownership, p_fuel_type, p_make_model, p_model_year, p_chassis_last4, p_engine_last4,
          coalesce(p_wheelchair, false), coalesce(p_cctv, false), p_gps_device_ref, p_zone_id, coalesce(p_campus, ''))
  on conflict (tenant_id, vehicle_id) do update set
    ownership_type = excluded.ownership_type, fuel_type = excluded.fuel_type, make_model = excluded.make_model, model_year = excluded.model_year,
    chassis_last4 = excluded.chassis_last4, engine_last4 = excluded.engine_last4, wheelchair_accessible = excluded.wheelchair_accessible,
    cctv_installed = excluded.cctv_installed, gps_device_ref = excluded.gps_device_ref, zone_id = excluded.zone_id, campus_code = excluded.campus_code,
    updated_at = now()
  returning * into v_s;
  perform private.audit(p_tenant_id, 'transport.vehicle_spec.upserted', 'transport_vehicle_specs', p_vehicle_id::text, '{}'::jsonb, p_actor, 'staff');
  return to_jsonb(v_s) - 'gps_key_version';
end $$;
revoke all on function public.transport_upsert_vehicle_spec(uuid, uuid, uuid, text, text, text, integer, text, text, boolean, boolean, text, uuid, text) from public, anon, authenticated;
grant execute on function public.transport_upsert_vehicle_spec(uuid, uuid, uuid, text, text, text, integer, text, text, boolean, boolean, text, uuid, text) to service_role;

create or replace function public.transport_record_maintenance(
  p_tenant_id uuid, p_actor uuid, p_vehicle_id uuid, p_type text, p_description text, p_vendor text, p_cost_paise bigint, p_odometer numeric,
  p_started_on date, p_completed_on date, p_next_due date, p_receipt_key text, p_status text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_hash text; v_m public.transport_maintenance_logs%rowtype;
begin
  if not private.transport_key_ok(p_idempotency_key) then raise exception 'weak idempotency key' using errcode = '22023', hint = 'weak_idempotency_key'; end if;
  v_hash := private.transport_hash(p_vehicle_id::text, p_type, btrim(p_description), p_vendor, p_cost_paise::text, p_odometer::text, p_started_on::text, p_completed_on::text, p_next_due::text, p_receipt_key, p_status);
  perform private.transport_idem_lock(p_tenant_id, 'maint', p_actor, p_idempotency_key);
  select * into v_m from public.transport_maintenance_logs where tenant_id = p_tenant_id and recorded_by = p_actor and idempotency_key = p_idempotency_key;
  if found then
    if v_m.request_hash is distinct from v_hash then raise exception 'idempotency key reused' using errcode = 'P0409', hint = 'idempotency_key_reused'; end if;
    return jsonb_build_object('log', to_jsonb(v_m) - 'request_hash', 'replayed', true);
  end if;
  if not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = p_vehicle_id) then
    raise exception 'vehicle not found' using errcode = 'P0404';
  end if;
  insert into public.transport_maintenance_logs (tenant_id, vehicle_id, maintenance_type, description, vendor_name, cost_paise, odometer_km, started_on, completed_on,
                                                 next_service_due_on, receipt_vault_key, status, recorded_by, idempotency_key, request_hash)
  values (p_tenant_id, p_vehicle_id, p_type, btrim(p_description), nullif(btrim(coalesce(p_vendor, '')), ''), coalesce(p_cost_paise, 0), p_odometer,
          coalesce(p_started_on, current_date), p_completed_on, p_next_due, p_receipt_key, coalesce(p_status, 'open'), p_actor, p_idempotency_key, v_hash)
  returning * into v_m;
  perform private.audit(p_tenant_id, 'transport.maintenance.recorded', 'transport_maintenance_logs', v_m.id::text, jsonb_build_object('type', p_type, 'vehicle_id', p_vehicle_id), p_actor, 'staff');
  return jsonb_build_object('log', to_jsonb(v_m) - 'request_hash', 'replayed', false);
end $$;
revoke all on function public.transport_record_maintenance(uuid, uuid, uuid, text, text, text, bigint, numeric, date, date, date, text, text, text) from public, anon, authenticated;
grant execute on function public.transport_record_maintenance(uuid, uuid, uuid, text, text, text, bigint, numeric, date, date, date, text, text, text) to service_role;

create or replace function public.transport_create_charge_schedule(
  p_tenant_id uuid, p_actor uuid, p_session_id uuid, p_zone_id uuid, p_cycle text, p_amount_paise bigint, p_from date, p_to date
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_s public.transport_charge_schedules%rowtype; v_sess public.academic_sessions%rowtype;
begin
  perform private.transport_idem_lock(p_tenant_id, 'chargesched', null, p_session_id::text || ':' || p_zone_id::text || ':' || p_cycle);
  select * into v_sess from public.academic_sessions where tenant_id = p_tenant_id and id = p_session_id;
  if not found then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.transport_zones where tenant_id = p_tenant_id and id = p_zone_id and is_active) then
    raise exception 'active zone not found' using errcode = 'P0404';
  end if;
  if p_to is not null and p_to < p_from then raise exception 'effective_to before effective_from' using errcode = '22023', hint = 'invalid_dates'; end if;
  if p_from < v_sess.starts_on or p_from > v_sess.ends_on or (p_to is not null and p_to > v_sess.ends_on) then
    raise exception 'schedule dates must fall inside the academic session' using errcode = '22023', hint = 'outside_session';
  end if;
  select * into v_s from public.transport_charge_schedules
   where tenant_id = p_tenant_id and academic_session_id = p_session_id and zone_id = p_zone_id and billing_cycle = p_cycle and effective_from = p_from;
  if found then
    if v_s.amount_paise = p_amount_paise and v_s.effective_to is not distinct from p_to then
      return jsonb_build_object('schedule', to_jsonb(v_s), 'replayed', true);
    end if;
    raise exception 'schedule exists with different values' using errcode = 'P0409', hint = 'schedule_exists';
  end if;
  if exists (select 1 from public.transport_charge_schedules x
              where x.tenant_id = p_tenant_id and x.academic_session_id = p_session_id and x.zone_id = p_zone_id and x.billing_cycle = p_cycle
                and x.status <> 'archived'
                and daterange(x.effective_from, coalesce(x.effective_to, 'infinity'::date), '[]') && daterange(p_from, coalesce(p_to, 'infinity'::date), '[]')) then
    raise exception 'overlapping charge schedule' using errcode = 'P0409', hint = 'schedule_overlap';
  end if;
  insert into public.transport_charge_schedules (tenant_id, academic_session_id, zone_id, billing_cycle, amount_paise, effective_from, effective_to, created_by)
  values (p_tenant_id, p_session_id, p_zone_id, p_cycle, p_amount_paise, p_from, p_to, p_actor) returning * into v_s;
  perform private.audit(p_tenant_id, 'transport.charge_schedule.created', 'transport_charge_schedules', v_s.id::text,
    jsonb_build_object('amount_paise', p_amount_paise, 'cycle', p_cycle), p_actor, 'staff');
  return jsonb_build_object('schedule', to_jsonb(v_s), 'replayed', false);
end $$;
revoke all on function public.transport_create_charge_schedule(uuid, uuid, uuid, uuid, text, bigint, date, date) from public, anon, authenticated;
grant execute on function public.transport_create_charge_schedule(uuid, uuid, uuid, uuid, text, bigint, date, date) to service_role;

create or replace function public.transport_publish_charge_schedule(p_tenant_id uuid, p_actor uuid, p_schedule_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_s public.transport_charge_schedules%rowtype;
begin
  select * into v_s from public.transport_charge_schedules where tenant_id = p_tenant_id and id = p_schedule_id for update;
  if not found then raise exception 'schedule not found' using errcode = 'P0404'; end if;
  if v_s.status = 'published' then return jsonb_build_object('schedule', to_jsonb(v_s), 'replayed', true); end if;
  if v_s.status <> 'draft' then raise exception 'only drafts can be published' using errcode = 'P0409', hint = 'not_a_draft'; end if;
  if exists (select 1 from public.transport_charge_schedules x
              where x.tenant_id = p_tenant_id and x.id <> v_s.id and x.academic_session_id = v_s.academic_session_id and x.zone_id = v_s.zone_id
                and x.billing_cycle = v_s.billing_cycle and x.status = 'published'
                and daterange(x.effective_from, coalesce(x.effective_to, 'infinity'::date), '[]') && daterange(v_s.effective_from, coalesce(v_s.effective_to, 'infinity'::date), '[]')) then
    raise exception 'overlaps a published schedule' using errcode = 'P0409', hint = 'schedule_overlap';
  end if;
  update public.transport_charge_schedules set status = 'published', published_at = now() where id = v_s.id returning * into v_s;
  perform private.audit(p_tenant_id, 'transport.charge_schedule.published', 'transport_charge_schedules', v_s.id::text, '{}'::jsonb, p_actor, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'transport.charge_schedule.published',
    jsonb_build_object('schema_version', 1, 'schedule_id', v_s.id, 'zone_id', v_s.zone_id, 'amount_paise', v_s.amount_paise, 'billing_cycle', v_s.billing_cycle),
    'transport.charge_schedule.published:' || v_s.id::text);
  return jsonb_build_object('schedule', to_jsonb(v_s), 'replayed', false);
end $$;
revoke all on function public.transport_publish_charge_schedule(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_publish_charge_schedule(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- 8. H4/M1/M2 — applications, seat allocation, waitlist
-- ===========================================================================
create or replace function private.transport_renumber_waitlist(p_tenant uuid, p_route uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.transport_applications a set waitlist_position = q.pos
    from (select id, row_number() over (order by created_at, id)::int as pos
            from public.transport_applications
           where tenant_id = p_tenant and requested_route_id = p_route and status = 'waitlisted') q
   where a.id = q.id and a.waitlist_position is distinct from q.pos;
  update public.transport_applications set waitlist_position = null
   where tenant_id = p_tenant and requested_route_id = p_route and status <> 'waitlisted' and waitlist_position is not null;
end $$;
revoke all on function private.transport_renumber_waitlist(uuid, uuid) from public, anon, authenticated;
grant execute on function private.transport_renumber_waitlist(uuid, uuid) to service_role;

create or replace function public.transport_apply_for_seat(
  p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_academic_session_id uuid, p_route_id uuid,
  p_pickup_stop_id uuid, p_drop_stop_id uuid, p_needs_accessibility boolean, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_hash text; v_existing public.transport_applications%rowtype; v_app public.transport_applications%rowtype;
begin
  if p_actor is null then raise exception 'actor required' using errcode = 'P0403'; end if;
  if not private.transport_key_ok(p_idempotency_key) then raise exception 'weak idempotency key' using errcode = '22023', hint = 'weak_idempotency_key'; end if;
  v_hash := private.transport_hash(p_student_id::text, p_academic_session_id::text, p_route_id::text, p_pickup_stop_id::text, p_drop_stop_id::text, coalesce(p_needs_accessibility, false)::text);
  perform private.transport_idem_lock(p_tenant_id, 'apply', p_actor, p_idempotency_key);

  select * into v_existing from public.transport_applications where tenant_id = p_tenant_id and requested_by = p_actor and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.request_hash is distinct from v_hash then
      raise exception 'idempotency key reused with a different request' using errcode = 'P0409', hint = 'idempotency_key_reused';
    end if;
    return jsonb_build_object('application', to_jsonb(v_existing) - 'request_hash', 'replayed', true);
  end if;

  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.academic_sessions where tenant_id = p_tenant_id and id = p_academic_session_id and status <> 'archived') then
    raise exception 'open academic session not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from public.transport_routes where tenant_id = p_tenant_id and id = p_route_id and status = 'active') then
    raise exception 'active route not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from public.transport_stops where tenant_id = p_tenant_id and route_id = p_route_id and id = p_pickup_stop_id)
     or not exists (select 1 from public.transport_stops where tenant_id = p_tenant_id and route_id = p_route_id and id = p_drop_stop_id) then
    raise exception 'stops must belong to requested route' using errcode = '22023', hint = 'stop_route_mismatch';
  end if;
  if exists (select 1 from public.transport_applications where tenant_id = p_tenant_id and student_id = p_student_id
              and academic_session_id = p_academic_session_id and status in ('submitted', 'waitlisted')) then
    raise exception 'student already has a pending application' using errcode = 'P0409', hint = 'duplicate_application';
  end if;

  insert into public.transport_applications (tenant_id, student_id, academic_session_id, requested_route_id, pickup_stop_id, drop_stop_id,
                                             needs_accessibility, requested_by, idempotency_key, request_hash)
  values (p_tenant_id, p_student_id, p_academic_session_id, p_route_id, p_pickup_stop_id, p_drop_stop_id,
          coalesce(p_needs_accessibility, false), p_actor, p_idempotency_key, v_hash) returning * into v_app;
  perform private.audit(p_tenant_id, 'transport.application.submitted', 'transport_applications', v_app.id::text,
    jsonb_build_object('route_id', p_route_id, 'student_id', p_student_id), p_actor, 'user');
  return jsonb_build_object('application', to_jsonb(v_app) - 'request_hash', 'replayed', false);
end $$;

create or replace function public.transport_allocate_seat(p_tenant_id uuid, p_actor uuid, p_application_id uuid, p_allow_waitlist boolean default true)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_app public.transport_applications%rowtype;
  v_route_id uuid;
  v_route public.transport_routes%rowtype;
  v_veh public.transport_vehicles%rowtype;
  v_wc boolean;
  v_used integer; v_earlier integer; v_expired integer; v_wait integer; v_assign uuid;
begin
  -- Lock order is ALWAYS route -> vehicle -> application, everywhere (allocate, cancel, promotion), so two sessions can never
  -- wait on each other's rows (a release-triggered promotion racing a manual allocation deadlocked in the audited design).
  select requested_route_id into v_route_id from public.transport_applications where tenant_id = p_tenant_id and id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into v_route from public.transport_routes where tenant_id = p_tenant_id and id = v_route_id for update;
  if not found or v_route.status <> 'active' then raise exception 'route inactive' using errcode = 'P0409', hint = 'route_inactive'; end if;
  if v_route.vehicle_id is null then raise exception 'route has no vehicle' using errcode = 'P0409', hint = 'route_has_no_vehicle'; end if;
  select * into v_veh from public.transport_vehicles where tenant_id = p_tenant_id and id = v_route.vehicle_id for update;
  if not found or not v_veh.active then raise exception 'vehicle inactive' using errcode = 'P0409', hint = 'vehicle_inactive'; end if;
  if v_veh.seats is null or v_veh.seats <= 0 then raise exception 'vehicle capacity not configured' using errcode = 'P0409', hint = 'capacity_not_configured'; end if;

  select * into v_app from public.transport_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if v_app.status = 'allocated' then
    return jsonb_build_object('application_id', v_app.id, 'status', 'allocated', 'assignment_id', v_app.assignment_id, 'replayed', true);
  end if;
  if v_app.status not in ('submitted', 'waitlisted') then
    raise exception 'application is %', v_app.status using errcode = 'P0409', hint = 'application_not_open';
  end if;

  select coalesce((select wheelchair_accessible from public.transport_vehicle_specs where tenant_id = p_tenant_id and vehicle_id = v_veh.id), false) into v_wc;
  if v_app.needs_accessibility and not v_wc then
    raise exception 'vehicle is not wheelchair accessible' using errcode = 'P0409', hint = 'vehicle_not_accessible';
  end if;

  select count(*)::int into v_expired from public.transport_documents d
   where d.tenant_id = p_tenant_id and d.expires_on < current_date
     and (d.vehicle_id = v_veh.id or d.staff_id = v_route.driver_id or d.staff_id = v_route.attendant_id
          or (d.vehicle_id is null and d.staff_id is null and d.vehicle_ref = v_veh.reg_no));
  if v_expired > 0 then raise exception 'expired compliance documents' using errcode = 'P0409', hint = 'compliance_expired'; end if;

  if exists (select 1 from public.student_transport_assignments where tenant_id = p_tenant_id and student_id = v_app.student_id and status = 'active') then
    raise exception 'student already assigned' using errcode = 'P0409', hint = 'student_already_assigned';
  end if;

  select count(*)::int into v_used from public.student_transport_assignments a
    join public.transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
   where a.tenant_id = p_tenant_id and r.vehicle_id = v_veh.id and a.status = 'active';

  -- Queue fairness: earlier waitlisted applicants who could use this vehicle are served first.
  select count(*)::int into v_earlier from public.transport_applications w
   where w.tenant_id = p_tenant_id and w.requested_route_id = v_route.id and w.status = 'waitlisted' and w.id <> v_app.id
     and (w.created_at, w.id) < (v_app.created_at, v_app.id) and (not w.needs_accessibility or v_wc);

  if v_used >= v_veh.seats or v_earlier > 0 then
    if not p_allow_waitlist then raise exception 'no seat available' using errcode = 'P0409', hint = 'route_full'; end if;
    update public.transport_applications set status = 'waitlisted', decided_by = p_actor, decided_at = now(),
           decision_note = case when v_used >= v_veh.seats then 'vehicle at full capacity' else 'earlier applicants are waiting' end, updated_at = now()
     where id = v_app.id;
    perform private.transport_renumber_waitlist(p_tenant_id, v_route.id);
    select waitlist_position into v_wait from public.transport_applications where id = v_app.id;
    perform private.audit(p_tenant_id, 'transport.application.waitlisted', 'transport_applications', v_app.id::text,
      jsonb_build_object('position', v_wait), p_actor, case when p_actor is null then 'system' else 'staff' end);
    return jsonb_build_object('application_id', v_app.id, 'status', 'waitlisted', 'waitlist_position', v_wait, 'capacity_used', v_used, 'capacity_total', v_veh.seats);
  end if;

  insert into public.student_transport_assignments (tenant_id, student_id, route_id, pickup_stop_id, drop_stop_id, status)
  values (p_tenant_id, v_app.student_id, v_route.id, v_app.pickup_stop_id, v_app.drop_stop_id, 'active') returning id into v_assign;
  update public.transport_applications set status = 'allocated', waitlist_position = null, assignment_id = v_assign, decided_by = p_actor,
         decided_at = now(), decision_note = 'seat allocated', updated_at = now() where id = v_app.id;
  perform private.transport_renumber_waitlist(p_tenant_id, v_route.id);
  perform public.emit_domain_event(p_tenant_id, 'transport.seat.allocated',
    jsonb_build_object('schema_version', 1, 'application_id', v_app.id, 'assignment_id', v_assign, 'student_id', v_app.student_id, 'route_id', v_route.id),
    'transport.seat.allocated:' || v_app.id::text);
  perform private.audit(p_tenant_id, 'transport.seat.allocated', 'transport_applications', v_app.id::text,
    jsonb_build_object('assignment_id', v_assign), p_actor, case when p_actor is null then 'system' else 'staff' end);
  return jsonb_build_object('application_id', v_app.id, 'status', 'allocated', 'assignment_id', v_assign,
    'capacity_used', v_used + 1, 'capacity_total', v_veh.seats, 'replayed', false);
end $$;

-- Automatic promotion: earliest eligible waitlisted applicant first, until the vehicle is full again.
create or replace function private.transport_promote_waitlist(p_tenant uuid, p_vehicle uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; v_res jsonb; v_n integer := 0;
begin
  for r in
    select a.id, a.student_id from public.transport_applications a
      join public.transport_routes rt on rt.tenant_id = a.tenant_id and rt.id = a.requested_route_id
     where a.tenant_id = p_tenant and rt.vehicle_id = p_vehicle and a.status = 'waitlisted'
     order by a.created_at, a.id
  loop
    begin
      v_res := public.transport_allocate_seat(p_tenant, null, r.id, true);
      if v_res ->> 'status' = 'allocated' then v_n := v_n + 1;
      elsif (v_res ->> 'status') = 'waitlisted' then exit; -- vehicle full again: stop
      end if;
    exception when sqlstate 'P0409' then
      if sqlerrm = 'student already assigned' then
        update public.transport_applications set status = 'rejected', waitlist_position = null, decided_at = now(),
               decision_note = 'student already assigned to a route', updated_at = now() where id = r.id;
        perform private.audit(p_tenant, 'transport.application.rejected', 'transport_applications', r.id::text, jsonb_build_object('reason', 'student_already_assigned'), null, 'system');
      end if; -- any other blocker (compliance, accessibility): leave waitlisted, try the next applicant
    end;
  end loop;
  return v_n;
end $$;
revoke all on function private.transport_promote_waitlist(uuid, uuid) from public, anon, authenticated;
grant execute on function private.transport_promote_waitlist(uuid, uuid) to service_role;

create or replace function private.transport_on_assignment_vacated()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_vehicle uuid;
begin
  if tg_op = 'UPDATE' and not (old.status = 'active' and new.status <> 'active') then return null; end if;
  if tg_op = 'DELETE' and old.status <> 'active' then return null; end if;
  select vehicle_id into v_vehicle from public.transport_routes where tenant_id = old.tenant_id and id = old.route_id;
  if v_vehicle is not null then perform private.transport_promote_waitlist(old.tenant_id, v_vehicle); end if;
  return null;
end $$;
revoke all on function private.transport_on_assignment_vacated() from public, anon, authenticated;
drop trigger if exists student_transport_assignments_promote_upd on public.student_transport_assignments;
create trigger student_transport_assignments_promote_upd after update of status on public.student_transport_assignments
  for each row when (old.status = 'active' and new.status <> 'active') execute function private.transport_on_assignment_vacated();
drop trigger if exists student_transport_assignments_promote_del on public.student_transport_assignments;
create trigger student_transport_assignments_promote_del after delete on public.student_transport_assignments
  for each row when (old.status = 'active') execute function private.transport_on_assignment_vacated();

create or replace function public.transport_cancel_application(p_tenant_id uuid, p_actor uuid, p_application_id uuid, p_is_staff boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_app public.transport_applications%rowtype; v_route_id uuid;
begin
  select requested_route_id into v_route_id from public.transport_applications where tenant_id = p_tenant_id and id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  perform 1 from public.transport_routes where tenant_id = p_tenant_id and id = v_route_id for update;
  select * into v_app from public.transport_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not coalesce(p_is_staff, false) and v_app.requested_by is distinct from p_actor then raise exception 'not the requester' using errcode = 'P0403'; end if;
  if v_app.status = 'cancelled' then return jsonb_build_object('application_id', v_app.id, 'status', 'cancelled', 'replayed', true); end if;
  if v_app.status in ('allocated', 'rejected') then raise exception 'application is %', v_app.status using errcode = 'P0409', hint = 'application_not_open'; end if;
  update public.transport_applications set status = 'cancelled', waitlist_position = null, decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(nullif(btrim(p_reason), ''), 'cancelled'), 500), updated_at = now() where id = v_app.id;
  perform private.transport_renumber_waitlist(p_tenant_id, v_app.requested_route_id);
  perform private.audit(p_tenant_id, 'transport.application.cancelled', 'transport_applications', v_app.id::text, '{}'::jsonb, p_actor, case when p_is_staff then 'staff' else 'user' end);
  return jsonb_build_object('application_id', v_app.id, 'status', 'cancelled', 'replayed', false);
end $$;
revoke all on function public.transport_cancel_application(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.transport_cancel_application(uuid, uuid, uuid, boolean, text) to service_role;

-- ===========================================================================
-- 9. Incidents (H4 + L2)
-- ===========================================================================
create or replace function public.transport_report_incident(
  p_tenant_id uuid, p_actor uuid, p_incident_type text, p_severity text, p_summary text, p_idempotency_key text,
  p_route_id uuid default null, p_trip_id uuid default null, p_vehicle_id uuid default null, p_student_id uuid default null
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_hash text; v_inc public.transport_incidents%rowtype; v_evt text;
  v_trip public.transport_trips%rowtype; v_route uuid := p_route_id; v_vehicle uuid := p_vehicle_id;
begin
  if p_actor is null then raise exception 'actor required' using errcode = 'P0403'; end if;
  if not private.transport_key_ok(p_idempotency_key) then raise exception 'weak idempotency key' using errcode = '22023', hint = 'weak_idempotency_key'; end if;
  v_hash := private.transport_hash(p_incident_type, p_severity, btrim(p_summary), p_route_id::text, p_trip_id::text, p_vehicle_id::text, p_student_id::text);
  perform private.transport_idem_lock(p_tenant_id, 'incident', p_actor, p_idempotency_key);
  select * into v_inc from public.transport_incidents where tenant_id = p_tenant_id and reported_by = p_actor and idempotency_key = p_idempotency_key;
  if found then
    if v_inc.request_hash is distinct from v_hash then raise exception 'idempotency key reused' using errcode = 'P0409', hint = 'idempotency_key_reused'; end if;
    return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'replayed', true);
  end if;

  if p_trip_id is not null then
    select * into v_trip from public.transport_trips where tenant_id = p_tenant_id and id = p_trip_id;
    if not found then raise exception 'trip not found' using errcode = 'P0404'; end if;
    if (v_route is not null and v_route <> v_trip.route_id) or (v_vehicle is not null and v_vehicle <> v_trip.vehicle_id) then
      raise exception 'trip does not match route or vehicle' using errcode = '22023', hint = 'trip_mismatch';
    end if;
    v_route := v_trip.route_id; v_vehicle := v_trip.vehicle_id;
  end if;
  if v_route is not null and not exists (select 1 from public.transport_routes where tenant_id = p_tenant_id and id = v_route) then raise exception 'route not found' using errcode = 'P0404'; end if;
  if v_vehicle is not null and not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = v_vehicle) then raise exception 'vehicle not found' using errcode = 'P0404'; end if;
  if v_route is not null and v_vehicle is not null and p_trip_id is null
     and not exists (select 1 from public.transport_routes where tenant_id = p_tenant_id and id = v_route and vehicle_id = v_vehicle) then
    raise exception 'vehicle does not serve route' using errcode = '22023', hint = 'vehicle_route_mismatch';
  end if;
  if p_student_id is not null then
    if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
    if v_route is not null and not exists (select 1 from public.student_transport_assignments
                                            where tenant_id = p_tenant_id and student_id = p_student_id and route_id = v_route and status in ('active', 'paused')) then
      raise exception 'student is not assigned to that route' using errcode = '22023', hint = 'student_route_mismatch';
    end if;
  end if;
  if p_incident_type = 'missed_pickup' and (p_student_id is null or v_route is null) then
    raise exception 'missed pickup needs a student and a route' using errcode = '22023', hint = 'missing_context';
  end if;

  insert into public.transport_incidents (tenant_id, route_id, trip_id, vehicle_id, student_id, incident_type, severity, summary, reported_by, idempotency_key, request_hash)
  values (p_tenant_id, v_route, p_trip_id, v_vehicle, p_student_id, p_incident_type, p_severity, btrim(p_summary), p_actor, p_idempotency_key, v_hash)
  returning * into v_inc;
  v_evt := case when p_incident_type = 'emergency' or p_severity = 'critical' then 'transport.emergency.alert' else 'transport.incident.reported' end;
  perform public.emit_domain_event(p_tenant_id, v_evt,
    jsonb_build_object('schema_version', 1, 'incident_id', v_inc.id, 'incident_type', v_inc.incident_type, 'severity', v_inc.severity, 'route_id', v_inc.route_id, 'trip_id', v_inc.trip_id),
    v_evt || ':' || v_inc.id::text);
  perform private.audit(p_tenant_id, v_evt, 'transport_incidents', v_inc.id::text, jsonb_build_object('severity', v_inc.severity, 'incident_type', v_inc.incident_type), p_actor, 'staff');
  return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'event_type', v_evt, 'replayed', false);
end $$;

create or replace function public.transport_acknowledge_incident(p_tenant_id uuid, p_actor uuid, p_incident_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_inc public.transport_incidents%rowtype;
begin
  select * into v_inc from public.transport_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  if v_inc.status = 'acknowledged' then return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'replayed', true); end if;
  if v_inc.status <> 'open' then raise exception 'incident is %', v_inc.status using errcode = 'P0409', hint = 'incident_not_open'; end if;
  update public.transport_incidents set status = 'acknowledged', updated_at = now() where id = v_inc.id returning * into v_inc;
  perform private.audit(p_tenant_id, 'transport.incident.acknowledged', 'transport_incidents', v_inc.id::text, '{}'::jsonb, p_actor, 'staff');
  return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'replayed', false);
end $$;
revoke all on function public.transport_acknowledge_incident(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_acknowledge_incident(uuid, uuid, uuid) to service_role;

create or replace function public.transport_resolve_incident(p_tenant_id uuid, p_actor uuid, p_incident_id uuid, p_resolution_note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_inc public.transport_incidents%rowtype;
begin
  select * into v_inc from public.transport_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  if v_inc.status in ('resolved', 'closed') then return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'replayed', true); end if;
  update public.transport_incidents set status = 'resolved', resolved_by = p_actor, resolution_note = btrim(p_resolution_note), resolved_at = now(), updated_at = now()
   where id = v_inc.id returning * into v_inc;
  perform private.audit(p_tenant_id, 'transport.incident.resolved', 'transport_incidents', v_inc.id::text, jsonb_build_object('incident_type', v_inc.incident_type), p_actor, 'staff');
  return jsonb_build_object('incident', to_jsonb(v_inc) - 'request_hash', 'replayed', false);
end $$;

-- ===========================================================================
-- 10. Fuel log (H4 + H5): the only writer of the odometer
-- ===========================================================================
create or replace function public.transport_record_fuel_log(
  p_tenant_id uuid, p_actor uuid, p_vehicle_id uuid, p_fueled_on date, p_fuel_type text, p_quantity_units numeric, p_total_cost_paise bigint,
  p_odometer_km numeric, p_vendor_name text, p_receipt_vault_key text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_hash text; v_prev numeric(10,2); v_delta numeric(10,2); v_log public.transport_fuel_logs%rowtype;
begin
  if p_actor is null then raise exception 'actor required' using errcode = 'P0403'; end if;
  if not private.transport_key_ok(p_idempotency_key) then raise exception 'weak idempotency key' using errcode = '22023', hint = 'weak_idempotency_key'; end if;
  v_hash := private.transport_hash(p_vehicle_id::text, p_fueled_on::text, p_fuel_type, p_quantity_units::text, p_total_cost_paise::text, p_odometer_km::text, p_vendor_name, p_receipt_vault_key);
  perform private.transport_idem_lock(p_tenant_id, 'fuel', p_actor, p_idempotency_key);
  select * into v_log from public.transport_fuel_logs where tenant_id = p_tenant_id and recorded_by = p_actor and idempotency_key = p_idempotency_key;
  if found then
    if v_log.request_hash is distinct from v_hash then raise exception 'idempotency key reused' using errcode = 'P0409', hint = 'idempotency_key_reused'; end if;
    return jsonb_build_object('log', to_jsonb(v_log) - 'request_hash', 'replayed', true);
  end if;
  if not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = p_vehicle_id) then raise exception 'vehicle not found' using errcode = 'P0404'; end if;

  insert into public.transport_vehicle_specs (tenant_id, vehicle_id) values (p_tenant_id, p_vehicle_id) on conflict (tenant_id, vehicle_id) do nothing;
  select current_odometer_km into v_prev from public.transport_vehicle_specs where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id for update;
  if p_odometer_km < v_prev then
    raise exception 'odometer reading is below the previous reading' using errcode = 'P0422', hint = 'odometer_regression';
  end if;
  v_delta := case when v_prev > 0 then p_odometer_km - v_prev else null end;
  insert into public.transport_fuel_logs (tenant_id, vehicle_id, fueled_on, fuel_type, quantity_units, total_cost_paise, odometer_km, delta_km,
                                          vendor_name, receipt_vault_key, idempotency_key, request_hash, recorded_by)
  values (p_tenant_id, p_vehicle_id, coalesce(p_fueled_on, current_date), p_fuel_type, p_quantity_units, p_total_cost_paise, p_odometer_km, v_delta,
          nullif(btrim(coalesce(p_vendor_name, '')), ''), p_receipt_vault_key, p_idempotency_key, v_hash, p_actor) returning * into v_log;
  perform set_config('app.transport_odometer_writer', 'fuel_log', true);
  update public.transport_vehicle_specs set current_odometer_km = p_odometer_km, updated_at = now() where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id;
  perform set_config('app.transport_odometer_writer', '', true);
  perform private.audit(p_tenant_id, 'transport.fuel.logged', 'transport_fuel_logs', v_log.id::text, jsonb_build_object('vehicle_id', p_vehicle_id, 'odometer_km', p_odometer_km), p_actor, 'staff');
  return jsonb_build_object('log', to_jsonb(v_log) - 'request_hash', 'delta_km', v_delta, 'replayed', false);
end $$;

-- ===========================================================================
-- 11. M3 — no-dues evidence: session specific, evidence backed, maker-checker, with history
-- ===========================================================================
create or replace function public.transport_propose_clearance(
  p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_session_id uuid, p_status text, p_outstanding_paise bigint,
  p_evidence_ref text, p_reason text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_hash text; v_prev public.transport_fee_clearance_history%rowtype; v_h public.transport_fee_clearance_history%rowtype; v_role text;
begin
  if not private.transport_key_ok(p_idempotency_key) then raise exception 'weak idempotency key' using errcode = '22023', hint = 'weak_idempotency_key'; end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
     and m.role::text in ('super_admin', 'principal', 'admin_staff', 'accountant');
  if v_role is null then raise exception 'not permitted' using errcode = 'P0403'; end if;
  if p_status = 'cleared' and (p_evidence_ref is null or length(btrim(p_evidence_ref)) < 3) then raise exception 'evidence required' using errcode = '22023', hint = 'evidence_required'; end if;
  if p_status = 'pending_dues' and coalesce(p_outstanding_paise, 0) <= 0 then raise exception 'outstanding amount required' using errcode = '22023', hint = 'outstanding_required'; end if;
  if p_status in ('cleared', 'not_applicable') and coalesce(p_outstanding_paise, 0) <> 0 then raise exception 'outstanding must be zero' using errcode = '22023', hint = 'outstanding_must_be_zero'; end if;
  if p_status = 'waived' and (p_reason is null or length(btrim(p_reason)) < 5) then raise exception 'waiver reason required' using errcode = '22023', hint = 'reason_required'; end if;
  v_hash := private.transport_hash(p_student_id::text, p_session_id::text, p_status, coalesce(p_outstanding_paise, 0)::text, p_evidence_ref, p_reason);
  perform private.transport_idem_lock(p_tenant_id, 'clearance', p_actor, p_idempotency_key);
  select * into v_prev from public.transport_fee_clearance_history where tenant_id = p_tenant_id and actor_user_id = p_actor and idempotency_key = p_idempotency_key and action = 'proposed';
  if found then
    if v_prev.request_hash is distinct from v_hash then raise exception 'idempotency key reused' using errcode = 'P0409', hint = 'idempotency_key_reused'; end if;
    return jsonb_build_object('proposal_id', v_prev.id, 'replayed', true);
  end if;
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.academic_sessions where tenant_id = p_tenant_id and id = p_session_id) then raise exception 'session not found' using errcode = 'P0404'; end if;
  insert into public.transport_fee_clearance_history (tenant_id, student_id, academic_session_id, action, clearance_status, outstanding_paise, evidence_ref, reason,
                                                      actor_user_id, actor_role, idempotency_key, request_hash)
  values (p_tenant_id, p_student_id, p_session_id, 'proposed', p_status, coalesce(p_outstanding_paise, 0), nullif(btrim(coalesce(p_evidence_ref, '')), ''),
          nullif(btrim(coalesce(p_reason, '')), ''), p_actor, v_role, p_idempotency_key, v_hash) returning * into v_h;
  perform private.audit(p_tenant_id, 'transport.clearance.proposed', 'transport_fee_clearance_history', v_h.id::text, jsonb_build_object('status', p_status), p_actor, 'staff');
  return jsonb_build_object('proposal_id', v_h.id, 'replayed', false);
end $$;
revoke all on function public.transport_propose_clearance(uuid, uuid, uuid, uuid, text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.transport_propose_clearance(uuid, uuid, uuid, uuid, text, bigint, text, text, text) to service_role;

create or replace function public.transport_decide_clearance(p_tenant_id uuid, p_actor uuid, p_proposal_id uuid, p_approve boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_p public.transport_fee_clearance_history%rowtype; v_role text; v_done public.transport_fee_clearance_history%rowtype;
begin
  select * into v_p from public.transport_fee_clearance_history where tenant_id = p_tenant_id and id = p_proposal_id and action = 'proposed';
  if not found then raise exception 'proposal not found' using errcode = 'P0404'; end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
     and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'not permitted' using errcode = 'P0403'; end if;
  if v_p.clearance_status = 'waived' and v_role not in ('super_admin', 'principal') then raise exception 'waivers need the principal' using errcode = 'P0403'; end if;
  if v_p.actor_user_id = p_actor then raise exception 'a proposal cannot be approved by its author' using errcode = 'P0403', hint = 'maker_checker'; end if;
  perform 1 from public.transport_fee_clearance_history where tenant_id = p_tenant_id and proposal_id = p_proposal_id for update;
  select * into v_done from public.transport_fee_clearance_history where tenant_id = p_tenant_id and proposal_id = p_proposal_id limit 1;
  if found then
    if v_done.action = (case when p_approve then 'approved' else 'rejected' end) then return jsonb_build_object('proposal_id', p_proposal_id, 'decision', v_done.action, 'replayed', true); end if;
    raise exception 'proposal already decided' using errcode = 'P0409', hint = 'already_decided';
  end if;
  insert into public.transport_fee_clearance_history (tenant_id, student_id, academic_session_id, action, clearance_status, outstanding_paise, evidence_ref, reason,
                                                      proposal_id, actor_user_id, actor_role)
  values (p_tenant_id, v_p.student_id, v_p.academic_session_id, case when p_approve then 'approved' else 'rejected' end, v_p.clearance_status, v_p.outstanding_paise,
          v_p.evidence_ref, nullif(btrim(coalesce(p_note, '')), ''), p_proposal_id, p_actor, v_role);
  if p_approve then
    insert into public.transport_fee_clearance_snapshots (tenant_id, student_id, academic_session_id, clearance_status, outstanding_paise, source_invoice_ref, reason,
                                                          verified_by, verified_at, approved_by, approved_at, proposal_id)
    values (p_tenant_id, v_p.student_id, v_p.academic_session_id, v_p.clearance_status, v_p.outstanding_paise, v_p.evidence_ref, v_p.reason,
            v_p.actor_user_id, v_p.created_at, p_actor, now(), p_proposal_id)
    on conflict (tenant_id, student_id, academic_session_id) do update set
      clearance_status = excluded.clearance_status, outstanding_paise = excluded.outstanding_paise, source_invoice_ref = excluded.source_invoice_ref,
      reason = excluded.reason, verified_by = excluded.verified_by, verified_at = excluded.verified_at, approved_by = excluded.approved_by,
      approved_at = excluded.approved_at, proposal_id = excluded.proposal_id;
  end if;
  perform private.audit(p_tenant_id, case when p_approve then 'transport.clearance.approved' else 'transport.clearance.rejected' end,
    'transport_fee_clearance_history', p_proposal_id::text, jsonb_build_object('status', v_p.clearance_status), p_actor, 'staff');
  return jsonb_build_object('proposal_id', p_proposal_id, 'decision', case when p_approve then 'approved' else 'rejected' end, 'replayed', false);
end $$;
revoke all on function public.transport_decide_clearance(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.transport_decide_clearance(uuid, uuid, uuid, boolean, text) to service_role;

create or replace function public.transport_check_no_dues(p_tenant_id uuid, p_student_id uuid, p_academic_session_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_sess public.academic_sessions%rowtype; v_has boolean; v_snap public.transport_fee_clearance_snapshots%rowtype;
begin
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_academic_session_id is not null then
    select * into v_sess from public.academic_sessions where tenant_id = p_tenant_id and id = p_academic_session_id;
    if not found then raise exception 'session not found' using errcode = 'P0404'; end if;
  else
    select * into v_sess from public.academic_sessions where tenant_id = p_tenant_id and status = 'active' limit 1;
    if not found then
      return jsonb_build_object('has_assignment', null, 'clearance_status', 'pending_verification', 'outstanding_paise', null,
                                'evidence_source', 'session_unresolved', 'academic_session_id', null);
    end if;
  end if;
  select exists (
    select 1 from public.student_transport_assignments a
     where a.tenant_id = p_tenant_id and a.student_id = p_student_id
       and a.effective_from <= v_sess.ends_on
       and coalesce(a.effective_to, case when a.status = 'ended' then a.updated_at::date else v_sess.ends_on end) >= v_sess.starts_on
  ) into v_has;
  select * into v_snap from public.transport_fee_clearance_snapshots where tenant_id = p_tenant_id and student_id = p_student_id and academic_session_id = v_sess.id;
  if found then
    return jsonb_build_object('has_assignment', v_has, 'clearance_status', v_snap.clearance_status, 'outstanding_paise', v_snap.outstanding_paise,
      'source_invoice_ref', v_snap.source_invoice_ref, 'verified_at', v_snap.verified_at, 'approved_at', v_snap.approved_at,
      'evidence_source', 'transport_fee_clearance_snapshots', 'academic_session_id', v_sess.id);
  end if;
  if not v_has then
    return jsonb_build_object('has_assignment', false, 'clearance_status', 'not_applicable', 'outstanding_paise', 0,
                              'evidence_source', 'no_transport_assignment_in_session', 'academic_session_id', v_sess.id);
  end if;
  return jsonb_build_object('has_assignment', true, 'clearance_status', 'pending_verification', 'outstanding_paise', null,
                            'evidence_source', 'missing_clearance_snapshot', 'academic_session_id', v_sess.id);
end $$;
