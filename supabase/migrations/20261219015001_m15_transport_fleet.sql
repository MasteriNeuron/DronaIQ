-- DronaIQ Module 15 / 015001 — Transport & Fleet Management (Complete Backend)
--
-- Strictly additive migration in Module 15's dedicated `015xxx` namespace
-- (collision-free with base 001..046, M25 047/025002, M09 048..051, M10 010xxx,
--  M11 011xxx, M12 012xxx, M13 013xxx).
-- Preserves 100% of existing transport tables (016/018/042):
--   transport_vehicles, transport_staff, transport_partners, transport_documents,
--   transport_telemetry_daily, transport_routes, transport_stops,
--   student_transport_assignments, transport_trips, transport_boarding_events, transport_notices.
--
-- Security & Privacy Invariants:
--  * ENABLE + FORCE ROW LEVEL SECURITY on all 9 new tenant-scoped tables.
--  * PUBLIC/anon receive zero privileges; authenticated is strictly SELECT-only.
--  * Student location pings (transport_gps_events) are NEVER public, have retention TTL,
--    and are readable only by transport staff or guardians of actively assigned students
--    on the in-progress trip's route.
--  * Zero raw card/PAN/Aadhaar numbers; document/receipt keys must be private relative vault keys.
--  * Every SECURITY DEFINER RPC pins SET search_path = '' and grants EXECUTE to service_role only.

-- ---------------------------------------------------------------------------
-- 1. Transport zones (distance/fee slabs & route mapping)
-- ---------------------------------------------------------------------------
create table public.transport_zones (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  code                text not null check (code ~ '^[A-Za-z0-9._-]{1,32}$'),
  name                text not null check (length(btrim(name)) between 2 and 100),
  min_distance_km     numeric(6,2) not null default 0 check (min_distance_km >= 0),
  max_distance_km     numeric(6,2) not null check (max_distance_km > min_distance_km),
  monthly_fee_paise   bigint not null default 0 check (monthly_fee_paise >= 0),
  campus_code         text not null default '',
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint transport_zones_code_unique unique (tenant_id, code),
  constraint transport_zones_tenant_id_id unique (tenant_id, id)
);
create index transport_zones_tenant_idx on public.transport_zones (tenant_id, is_active, min_distance_km);

-- ---------------------------------------------------------------------------
-- 2. Extended vehicle specifications, ownership, odometer & accessibility
-- ---------------------------------------------------------------------------
create table public.transport_vehicle_specs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  vehicle_id          uuid not null,
  ownership_type      text not null default 'owned' check (ownership_type in ('owned', 'leased', 'contracted')),
  fuel_type           text not null default 'diesel' check (fuel_type in ('diesel', 'petrol', 'cng', 'electric', 'hybrid')),
  make_model          text check (make_model is null or length(btrim(make_model)) between 2 and 120),
  model_year          smallint check (model_year is null or model_year between 1990 and 2100),
  chassis_last4       text check (chassis_last4 is null or chassis_last4 ~ '^[A-Z0-9]{4}$'),
  engine_last4        text check (engine_last4 is null or engine_last4 ~ '^[A-Z0-9]{4}$'),
  current_odometer_km numeric(10,2) not null default 0 check (current_odometer_km >= 0),
  wheelchair_accessible boolean not null default false,
  cctv_installed      boolean not null default false,
  gps_device_ref      text check (gps_device_ref is null or length(gps_device_ref) <= 80),
  zone_id             uuid,
  campus_code         text not null default '',
  updated_at          timestamptz not null default now(),
  constraint transport_vehicle_specs_unique unique (tenant_id, vehicle_id),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, zone_id) references public.transport_zones (tenant_id, id) on delete set null (zone_id)
);
create index transport_vehicle_specs_zone_idx on public.transport_vehicle_specs (tenant_id, zone_id);

-- ---------------------------------------------------------------------------
-- 3. Student transport applications & waitlist workflow
-- ---------------------------------------------------------------------------
create table public.transport_applications (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  academic_session_id uuid not null,
  requested_route_id  uuid not null,
  pickup_stop_id      uuid not null,
  drop_stop_id        uuid not null,
  needs_accessibility boolean not null default false,
  status              text not null default 'submitted' check (status in ('submitted', 'waitlisted', 'allocated', 'rejected', 'cancelled')),
  waitlist_position   integer check (waitlist_position is null or waitlist_position >= 1),
  assignment_id       uuid,
  decision_note       text check (decision_note is null or length(decision_note) <= 500),
  requested_by        uuid not null,
  decided_by          uuid,
  decided_at          timestamptz,
  idempotency_key     text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint transport_applications_idem unique (tenant_id, idempotency_key),
  constraint transport_applications_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, requested_route_id) references public.transport_routes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, requested_route_id, pickup_stop_id) references public.transport_stops (tenant_id, route_id, id) on delete restrict,
  foreign key (tenant_id, requested_route_id, drop_stop_id) references public.transport_stops (tenant_id, route_id, id) on delete restrict,
  foreign key (tenant_id, assignment_id) references public.student_transport_assignments (tenant_id, id) on delete set null (assignment_id)
);
create index transport_applications_route_status_idx on public.transport_applications (tenant_id, requested_route_id, status, created_at);
create index transport_applications_student_idx on public.transport_applications (tenant_id, student_id, status);

-- ---------------------------------------------------------------------------
-- 4. Authorized live GPS pings (strict TTL, non-public, guardian-scoped)
-- ---------------------------------------------------------------------------
create table public.transport_gps_events (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  trip_id             uuid not null,
  vehicle_id          uuid not null,
  latitude            numeric(9,6) not null check (latitude between -90 and 90),
  longitude           numeric(9,6) not null check (longitude between -180 and 180),
  speed_kmph          numeric(5,1) check (speed_kmph is null or speed_kmph between 0 and 200),
  heading_deg         numeric(5,1) check (heading_deg is null or heading_deg between 0 and 360),
  provider_ref        text not null default 'manual' check (length(btrim(provider_ref)) between 1 and 60),
  recorded_at         timestamptz not null default now(),
  expires_at          timestamptz not null default (now() + interval '24 hours'),
  constraint transport_gps_events_ttl check (expires_at > recorded_at),
  foreign key (tenant_id, trip_id) references public.transport_trips (tenant_id, id) on delete cascade,
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete cascade
);
create index transport_gps_events_trip_time_idx on public.transport_gps_events (tenant_id, trip_id, recorded_at desc);
create index transport_gps_events_expires_idx on public.transport_gps_events (expires_at);

-- ---------------------------------------------------------------------------
-- 5. Emergency alerts, missed pickups, breakdowns & safety incidents
-- ---------------------------------------------------------------------------
create table public.transport_incidents (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  route_id            uuid,
  trip_id             uuid,
  vehicle_id          uuid,
  student_id          uuid,
  incident_type       text not null check (incident_type in ('emergency', 'missed_pickup', 'breakdown', 'accident', 'delay', 'speeding', 'safety_complaint', 'other')),
  severity            text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  summary             text not null check (length(btrim(summary)) between 3 and 500),
  status              text not null default 'open' check (status in ('open', 'acknowledged', 'resolved', 'closed')),
  reported_by         uuid not null,
  resolved_by         uuid,
  resolution_note     text check (resolution_note is null or length(resolution_note) <= 1000),
  resolved_at         timestamptz,
  idempotency_key     text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint transport_incidents_idem unique (tenant_id, idempotency_key),
  foreign key (tenant_id, route_id) references public.transport_routes (tenant_id, id) on delete set null (route_id),
  foreign key (tenant_id, trip_id) references public.transport_trips (tenant_id, id) on delete set null (trip_id),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete set null (vehicle_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id)
);
create index transport_incidents_status_idx on public.transport_incidents (tenant_id, status, severity, created_at desc);

-- ---------------------------------------------------------------------------
-- 6. Vehicle maintenance, servicing, breakdowns & repair history
-- ---------------------------------------------------------------------------
create table public.transport_maintenance_logs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  vehicle_id          uuid not null,
  maintenance_type    text not null check (maintenance_type in ('preventive', 'repair', 'breakdown', 'inspection', 'tyre', 'battery', 'other')),
  description         text not null check (length(btrim(description)) between 3 and 600),
  vendor_name         text check (vendor_name is null or length(btrim(vendor_name)) <= 120),
  cost_paise          bigint not null default 0 check (cost_paise >= 0),
  odometer_km         numeric(10,2) check (odometer_km is null or odometer_km >= 0),
  started_on          date not null default current_date,
  completed_on        date,
  next_service_due_on date,
  receipt_vault_key   text check (receipt_vault_key is null or (receipt_vault_key !~* '^(https?://|data:|/)' and receipt_vault_key !~ '\.\.')),
  status              text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'cancelled')),
  recorded_by         uuid not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint transport_maint_dates check (completed_on is null or completed_on >= started_on),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete restrict
);
create index transport_maintenance_vehicle_idx on public.transport_maintenance_logs (tenant_id, vehicle_id, started_on desc);

-- ---------------------------------------------------------------------------
-- 7. Fuel consumption, mileage & operating-cost logs
-- ---------------------------------------------------------------------------
create table public.transport_fuel_logs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  vehicle_id          uuid not null,
  fueled_on           date not null default current_date,
  fuel_type           text not null default 'diesel' check (fuel_type in ('diesel', 'petrol', 'cng', 'electric')),
  quantity_units      numeric(9,3) not null check (quantity_units > 0),
  total_cost_paise    bigint not null check (total_cost_paise > 0),
  odometer_km         numeric(10,2) not null check (odometer_km >= 0),
  delta_km            numeric(10,2) check (delta_km is null or delta_km >= 0),
  vendor_name         text check (vendor_name is null or length(btrim(vendor_name)) <= 120),
  receipt_vault_key   text check (receipt_vault_key is null or (receipt_vault_key !~* '^(https?://|data:|/)' and receipt_vault_key !~ '\.\.')),
  idempotency_key     text not null check (length(btrim(idempotency_key)) between 4 and 160),
  recorded_by         uuid not null,
  created_at          timestamptz not null default now(),
  constraint transport_fuel_logs_idem unique (tenant_id, idempotency_key),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete restrict
);
create index transport_fuel_vehicle_idx on public.transport_fuel_logs (tenant_id, vehicle_id, fueled_on desc);

-- ---------------------------------------------------------------------------
-- 8. Versioned transport charge schedules (source contract for Module 11 Fees)
-- ---------------------------------------------------------------------------
create table public.transport_charge_schedules (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  zone_id             uuid not null,
  billing_cycle       text not null check (billing_cycle in ('monthly', 'quarterly', 'term', 'annual')),
  amount_paise        bigint not null check (amount_paise >= 0),
  effective_from      date not null,
  effective_to        date,
  status              text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by          uuid not null,
  published_at        timestamptz,
  created_at          timestamptz not null default now(),
  constraint transport_charge_schedules_dates check (effective_to is null or effective_to >= effective_from),
  constraint transport_charge_schedules_unique unique (tenant_id, academic_session_id, zone_id, billing_cycle, effective_from),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, zone_id) references public.transport_zones (tenant_id, id) on delete restrict
);
create index transport_charge_schedules_lookup_idx on public.transport_charge_schedules (tenant_id, academic_session_id, status);

-- ---------------------------------------------------------------------------
-- 9. Transport fee-clearance / no-dues evidence (Module 25 consumer contract)
-- ---------------------------------------------------------------------------
create table public.transport_fee_clearance_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  academic_session_id uuid not null,
  clearance_status    text not null check (clearance_status in ('cleared', 'pending_dues', 'waived', 'not_applicable')),
  outstanding_paise   bigint not null default 0 check (outstanding_paise >= 0),
  source_invoice_ref  text check (source_invoice_ref is null or length(source_invoice_ref) <= 120),
  reason              text check (reason is null or length(reason) <= 500),
  verified_by         uuid not null,
  verified_at         timestamptz not null default now(),
  constraint transport_fee_clearance_unique unique (tenant_id, student_id, academic_session_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict
);
create index transport_fee_clearance_status_idx on public.transport_fee_clearance_snapshots (tenant_id, clearance_status);

-- ===========================================================================
-- Enable + FORCE RLS & least-privilege grants on all 9 new tables
-- ===========================================================================
alter table public.transport_zones enable row level security;
alter table public.transport_zones force  row level security;
alter table public.transport_vehicle_specs enable row level security;
alter table public.transport_vehicle_specs force  row level security;
alter table public.transport_applications enable row level security;
alter table public.transport_applications force  row level security;
alter table public.transport_gps_events enable row level security;
alter table public.transport_gps_events force  row level security;
alter table public.transport_incidents enable row level security;
alter table public.transport_incidents force  row level security;
alter table public.transport_maintenance_logs enable row level security;
alter table public.transport_maintenance_logs force  row level security;
alter table public.transport_fuel_logs enable row level security;
alter table public.transport_fuel_logs force  row level security;
alter table public.transport_charge_schedules enable row level security;
alter table public.transport_charge_schedules force  row level security;
alter table public.transport_fee_clearance_snapshots enable row level security;
alter table public.transport_fee_clearance_snapshots force  row level security;

revoke all on public.transport_zones, public.transport_vehicle_specs, public.transport_applications,
  public.transport_gps_events, public.transport_incidents, public.transport_maintenance_logs,
  public.transport_fuel_logs, public.transport_charge_schedules, public.transport_fee_clearance_snapshots
  from public, anon, authenticated, service_role;

grant select on public.transport_zones, public.transport_vehicle_specs, public.transport_applications,
  public.transport_gps_events, public.transport_incidents, public.transport_maintenance_logs,
  public.transport_fuel_logs, public.transport_charge_schedules, public.transport_fee_clearance_snapshots
  to authenticated;

grant select, insert, update, delete on public.transport_zones, public.transport_vehicle_specs, public.transport_applications,
  public.transport_gps_events, public.transport_incidents, public.transport_maintenance_logs,
  public.transport_fuel_logs, public.transport_charge_schedules, public.transport_fee_clearance_snapshots
  to service_role;

-- RLS policies
create policy transport_zones_select on public.transport_zones for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'parent']));

create policy transport_vehicle_specs_select on public.transport_vehicle_specs for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy transport_applications_select on public.transport_applications for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or private.is_guardian_of(tenant_id, student_id)
    )
  );

create policy transport_gps_events_select on public.transport_gps_events for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (
        expires_at > now()
        and exists (
          select 1 from public.transport_trips t
          join public.student_transport_assignments a
            on a.tenant_id = t.tenant_id and a.route_id = t.route_id
          where t.tenant_id = transport_gps_events.tenant_id
            and t.id = transport_gps_events.trip_id
            and t.status = 'in_progress'
            and a.status = 'active'
            and a.effective_from <= current_date
            and (a.effective_to is null or a.effective_to >= current_date)
            and private.is_guardian_of(a.tenant_id, a.student_id)
        )
      )
    )
  );

create policy transport_incidents_select on public.transport_incidents for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (student_id is not null and private.is_guardian_of(tenant_id, student_id))
    )
  );

create policy transport_maintenance_logs_select on public.transport_maintenance_logs for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create policy transport_fuel_logs_select on public.transport_fuel_logs for select to authenticated
  using ((select auth.uid()) is not null and private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create policy transport_charge_schedules_select on public.transport_charge_schedules for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant'])
      or (status = 'published' and private.member_role_in(tenant_id, array['parent']))
    )
  );

create policy transport_fee_clearance_select on public.transport_fee_clearance_snapshots for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant'])
      or private.is_guardian_of(tenant_id, student_id)
    )
  );

-- Immutability guard: fuel logs are append-only operational cost evidence
create function private.forbid_transport_append_only()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  raise exception '% is append-only (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end;
$$;
revoke all on function private.forbid_transport_append_only() from public, anon, authenticated;
create trigger transport_fuel_logs_immutable before update or delete on public.transport_fuel_logs
  for each row execute function private.forbid_transport_append_only();

-- ===========================================================================
-- ATOMIC RPC 1: Idempotent student transport application
-- ===========================================================================
create function public.transport_apply_for_seat(
  p_tenant_id           uuid,
  p_actor               uuid,
  p_student_id          uuid,
  p_academic_session_id uuid,
  p_route_id            uuid,
  p_pickup_stop_id      uuid,
  p_drop_stop_id        uuid,
  p_needs_accessibility boolean,
  p_idempotency_key     text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.transport_applications%rowtype;
  v_app public.transport_applications%rowtype;
begin
  select * into v_existing from public.transport_applications
   where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('application', to_jsonb(v_existing), 'replayed', true); end if;

  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then
    raise exception 'student not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from public.transport_routes where tenant_id = p_tenant_id and id = p_route_id and status = 'active') then
    raise exception 'active route not found' using errcode = 'P0404';
  end if;
  if not exists (select 1 from public.transport_stops where tenant_id = p_tenant_id and route_id = p_route_id and id = p_pickup_stop_id)
     or not exists (select 1 from public.transport_stops where tenant_id = p_tenant_id and route_id = p_route_id and id = p_drop_stop_id) then
    raise exception 'stops must belong to requested route' using errcode = '22023';
  end if;

  insert into public.transport_applications (
    tenant_id, student_id, academic_session_id, requested_route_id,
    pickup_stop_id, drop_stop_id, needs_accessibility, requested_by, idempotency_key
  ) values (
    p_tenant_id, p_student_id, p_academic_session_id, p_route_id,
    p_pickup_stop_id, p_drop_stop_id, coalesce(p_needs_accessibility, false), p_actor, p_idempotency_key
  ) returning * into v_app;

  perform private.audit(p_tenant_id, 'transport.application.submitted', 'transport_applications', v_app.id::text,
    jsonb_build_object('route_id', p_route_id, 'student_id', p_student_id), p_actor, 'user');
  return jsonb_build_object('application', to_jsonb(v_app), 'replayed', false);
end;
$$;
revoke all on function public.transport_apply_for_seat(uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.transport_apply_for_seat(uuid, uuid, uuid, uuid, uuid, uuid, uuid, boolean, text) to service_role;

-- ===========================================================================
-- ATOMIC RPC 2: Capacity- & compliance-checked seat allocation / waitlist
-- ===========================================================================
create function public.transport_allocate_seat(
  p_tenant_id      uuid,
  p_actor          uuid,
  p_application_id uuid,
  p_allow_waitlist boolean default true
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_app public.transport_applications%rowtype;
  v_route public.transport_routes%rowtype;
  v_seats integer;
  v_used integer;
  v_wait integer;
  v_assign_id uuid;
  v_expired_docs integer := 0;
begin
  select * into v_app from public.transport_applications
   where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if v_app.status = 'allocated' then
    return jsonb_build_object('application_id', v_app.id, 'status', 'allocated', 'assignment_id', v_app.assignment_id, 'replayed', true);
  end if;
  if v_app.status not in ('submitted', 'waitlisted') then
    raise exception 'application is %, cannot allocate', v_app.status using errcode = 'P0409';
  end if;

  select * into v_route from public.transport_routes
   where tenant_id = p_tenant_id and id = v_app.requested_route_id for update;
  if not found or v_route.status <> 'active' then
    raise exception 'route not found or inactive' using errcode = 'P0409';
  end if;

  if v_route.vehicle_id is not null then
    select seats into v_seats from public.transport_vehicles
     where tenant_id = p_tenant_id and id = v_route.vehicle_id for update;
    select count(*)::int into v_expired_docs from public.transport_documents
     where tenant_id = p_tenant_id
       and (vehicle_id = v_route.vehicle_id or staff_id = v_route.driver_id)
       and expires_on < current_date;
  end if;

  select count(*)::int into v_used from public.student_transport_assignments
   where tenant_id = p_tenant_id and route_id = v_route.id and status = 'active';

  if v_seats is not null and v_used >= v_seats then
    if not p_allow_waitlist then
      raise exception 'route vehicle at full capacity (% / %)', v_used, v_seats using errcode = 'P0409';
    end if;
    select coalesce(max(waitlist_position), 0) + 1 into v_wait
      from public.transport_applications
     where tenant_id = p_tenant_id and requested_route_id = v_route.id and status = 'waitlisted';
    update public.transport_applications
       set status = 'waitlisted', waitlist_position = v_wait, decided_by = p_actor, decided_at = now(),
           decision_note = 'vehicle at full capacity', updated_at = now()
     where id = v_app.id;
    return jsonb_build_object('application_id', v_app.id, 'status', 'waitlisted', 'waitlist_position', v_wait, 'capacity_used', v_used, 'capacity_total', v_seats);
  end if;

  insert into public.student_transport_assignments (tenant_id, student_id, route_id, pickup_stop_id, drop_stop_id, status)
  values (p_tenant_id, v_app.student_id, v_route.id, v_app.pickup_stop_id, v_app.drop_stop_id, 'active')
  returning id into v_assign_id;

  update public.transport_applications
     set status = 'allocated', waitlist_position = null, assignment_id = v_assign_id,
         decided_by = p_actor, decided_at = now(), decision_note = 'seat allocated', updated_at = now()
   where id = v_app.id;

  perform public.emit_domain_event(
    p_tenant_id, 'transport.seat.allocated',
    jsonb_build_object('schema_version', 1, 'application_id', v_app.id, 'assignment_id', v_assign_id, 'student_id', v_app.student_id, 'route_id', v_route.id),
    'transport.seat.allocated:' || v_app.id::text
  );
  perform private.audit(p_tenant_id, 'transport.seat.allocated', 'transport_applications', v_app.id::text,
    jsonb_build_object('assignment_id', v_assign_id, 'expired_docs', v_expired_docs), p_actor, 'staff');

  return jsonb_build_object(
    'application_id', v_app.id, 'status', 'allocated', 'assignment_id', v_assign_id,
    'capacity_used', v_used + 1, 'capacity_total', v_seats, 'expired_compliance_docs', v_expired_docs, 'replayed', false
  );
end;
$$;
revoke all on function public.transport_allocate_seat(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.transport_allocate_seat(uuid, uuid, uuid, boolean) to service_role;

-- ===========================================================================
-- ATOMIC RPC 3: Idempotent incident & emergency alert reporting
-- ===========================================================================
create function public.transport_report_incident(
  p_tenant_id       uuid,
  p_actor           uuid,
  p_incident_type   text,
  p_severity        text,
  p_summary         text,
  p_idempotency_key text,
  p_route_id        uuid default null,
  p_trip_id         uuid default null,
  p_vehicle_id      uuid default null,
  p_student_id      uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inc public.transport_incidents%rowtype;
  v_evt_type text;
begin
  select * into v_inc from public.transport_incidents
   where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('incident', to_jsonb(v_inc), 'replayed', true); end if;

  insert into public.transport_incidents (
    tenant_id, route_id, trip_id, vehicle_id, student_id, incident_type, severity, summary, reported_by, idempotency_key
  ) values (
    p_tenant_id, p_route_id, p_trip_id, p_vehicle_id, p_student_id, p_incident_type, p_severity, btrim(p_summary), p_actor, p_idempotency_key
  ) returning * into v_inc;

  v_evt_type := case when p_incident_type = 'emergency' or p_severity = 'critical' then 'transport.emergency.alert' else 'transport.incident.reported' end;
  perform public.emit_domain_event(
    p_tenant_id, v_evt_type,
    jsonb_build_object('schema_version', 1, 'incident_id', v_inc.id, 'incident_type', v_inc.incident_type, 'severity', v_inc.severity, 'route_id', v_inc.route_id, 'trip_id', v_inc.trip_id),
    v_evt_type || ':' || v_inc.id::text
  );
  perform private.audit(p_tenant_id, v_evt_type, 'transport_incidents', v_inc.id::text,
    jsonb_build_object('severity', v_inc.severity, 'incident_type', v_inc.incident_type), p_actor, 'staff');

  return jsonb_build_object('incident', to_jsonb(v_inc), 'event_type', v_evt_type, 'replayed', false);
end;
$$;
revoke all on function public.transport_report_incident(uuid, uuid, text, text, text, text, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_report_incident(uuid, uuid, text, text, text, text, uuid, uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- ATOMIC RPC 4: Resolve transport incident
-- ===========================================================================
create function public.transport_resolve_incident(
  p_tenant_id       uuid,
  p_actor           uuid,
  p_incident_id     uuid,
  p_resolution_note text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_inc public.transport_incidents%rowtype;
begin
  select * into v_inc from public.transport_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  if v_inc.status in ('resolved', 'closed') then
    return jsonb_build_object('incident', to_jsonb(v_inc), 'replayed', true);
  end if;
  update public.transport_incidents
     set status = 'resolved', resolved_by = p_actor, resolution_note = btrim(p_resolution_note), resolved_at = now(), updated_at = now()
   where id = v_inc.id returning * into v_inc;
  perform private.audit(p_tenant_id, 'transport.incident.resolved', 'transport_incidents', v_inc.id::text,
    jsonb_build_object('incident_type', v_inc.incident_type), p_actor, 'staff');
  return jsonb_build_object('incident', to_jsonb(v_inc), 'replayed', false);
end;
$$;
revoke all on function public.transport_resolve_incident(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.transport_resolve_incident(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- ATOMIC RPC 5: Idempotent fuel log with monotonic odometer guard
-- ===========================================================================
create function public.transport_record_fuel_log(
  p_tenant_id         uuid,
  p_actor             uuid,
  p_vehicle_id        uuid,
  p_fueled_on         date,
  p_fuel_type         text,
  p_quantity_units    numeric,
  p_total_cost_paise  bigint,
  p_odometer_km       numeric,
  p_vendor_name       text,
  p_receipt_vault_key text,
  p_idempotency_key   text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_prev numeric(10,2);
  v_delta numeric(10,2);
  v_log public.transport_fuel_logs%rowtype;
begin
  select * into v_log from public.transport_fuel_logs where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('log', to_jsonb(v_log), 'replayed', true); end if;

  if not exists (select 1 from public.transport_vehicles where tenant_id = p_tenant_id and id = p_vehicle_id) then
    raise exception 'vehicle not found' using errcode = 'P0404';
  end if;

  insert into public.transport_vehicle_specs (tenant_id, vehicle_id, current_odometer_km)
  values (p_tenant_id, p_vehicle_id, 0)
  on conflict (tenant_id, vehicle_id) do nothing;

  select current_odometer_km into v_prev from public.transport_vehicle_specs
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id for update;

  if p_odometer_km < v_prev then
    raise exception 'odometer reading (%) cannot be less than previous (%)', p_odometer_km, v_prev using errcode = 'P0422';
  end if;
  v_delta := case when v_prev > 0 then p_odometer_km - v_prev else null end;

  insert into public.transport_fuel_logs (
    tenant_id, vehicle_id, fueled_on, fuel_type, quantity_units, total_cost_paise,
    odometer_km, delta_km, vendor_name, receipt_vault_key, idempotency_key, recorded_by
  ) values (
    p_tenant_id, p_vehicle_id, coalesce(p_fueled_on, current_date), p_fuel_type, p_quantity_units, p_total_cost_paise,
    p_odometer_km, v_delta, nullif(btrim(coalesce(p_vendor_name, '')), ''), p_receipt_vault_key, p_idempotency_key, p_actor
  ) returning * into v_log;

  update public.transport_vehicle_specs set current_odometer_km = p_odometer_km, updated_at = now()
   where tenant_id = p_tenant_id and vehicle_id = p_vehicle_id;

  return jsonb_build_object('log', to_jsonb(v_log), 'delta_km', v_delta, 'replayed', false);
end;
$$;
revoke all on function public.transport_record_fuel_log(uuid, uuid, uuid, date, text, numeric, bigint, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.transport_record_fuel_log(uuid, uuid, uuid, date, text, numeric, bigint, numeric, text, text, text) to service_role;

-- ===========================================================================
-- ATOMIC RPC 6: Truthful Module 25 no-dues transport clearance evidence
-- (never treats active assignment alone as unpaid dues!)
-- ===========================================================================
create function public.transport_check_no_dues(
  p_tenant_id           uuid,
  p_student_id          uuid,
  p_academic_session_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_has_assignment boolean;
  v_snap public.transport_fee_clearance_snapshots%rowtype;
begin
  select exists (
    select 1 from public.student_transport_assignments
     where tenant_id = p_tenant_id and student_id = p_student_id
  ) into v_has_assignment;

  if p_academic_session_id is not null then
    select * into v_snap from public.transport_fee_clearance_snapshots
     where tenant_id = p_tenant_id and student_id = p_student_id and academic_session_id = p_academic_session_id;
  else
    select * into v_snap from public.transport_fee_clearance_snapshots
     where tenant_id = p_tenant_id and student_id = p_student_id
     order by verified_at desc limit 1;
  end if;

  if found then
    return jsonb_build_object(
      'has_assignment', v_has_assignment,
      'clearance_status', v_snap.clearance_status,
      'outstanding_paise', v_snap.outstanding_paise,
      'source_invoice_ref', v_snap.source_invoice_ref,
      'verified_at', v_snap.verified_at,
      'evidence_source', 'transport_fee_clearance_snapshots'
    );
  end if;

  if not v_has_assignment then
    return jsonb_build_object(
      'has_assignment', false,
      'clearance_status', 'not_applicable',
      'outstanding_paise', 0,
      'evidence_source', 'no_transport_assignment'
    );
  end if;

  -- Honest pending verification when an assignment exists without a verified dues snapshot.
  return jsonb_build_object(
    'has_assignment', true,
    'clearance_status', 'pending_verification',
    'outstanding_paise', null,
    'evidence_source', 'missing_clearance_snapshot'
  );
end;
$$;
revoke all on function public.transport_check_no_dues(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_check_no_dues(uuid, uuid, uuid) to service_role;
