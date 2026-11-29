-- DronaIQ Phase 4 / 042 — tenant-scoped route operations and child-safe transport summaries.
-- GPS coordinates are deliberately not stored here; trip freshness reflects an authorised progress update only.

create table public.transport_routes (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  route_code            text not null,
  name                  text not null,
  vehicle_id            uuid,
  driver_id             uuid not null,
  attendant_id          uuid,
  status                text not null default 'active',
  morning_start_time    time,
  afternoon_start_time  time,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint transport_routes_tenant_id_id unique (tenant_id, id),
  constraint transport_routes_code_unique unique (tenant_id, route_code),
  constraint transport_routes_code_not_blank check (length(btrim(route_code)) between 1 and 32),
  constraint transport_routes_name_not_blank check (length(btrim(name)) between 1 and 120),
  constraint transport_routes_status check (status in ('active', 'inactive')),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id),
  foreign key (tenant_id, driver_id) references public.transport_staff (tenant_id, id),
  foreign key (tenant_id, attendant_id) references public.transport_staff (tenant_id, id)
);
create index transport_routes_tenant_status_idx on public.transport_routes (tenant_id, status, route_code);

create table public.transport_stops (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  route_id                uuid not null,
  stop_order              integer not null,
  name                    text not null,
  landmark                text,
  scheduled_pickup_time   time,
  scheduled_drop_time     time,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint transport_stops_tenant_id_id unique (tenant_id, id),
  constraint transport_stops_tenant_route_id unique (tenant_id, route_id, id),
  constraint transport_stops_route_order_unique unique (tenant_id, route_id, stop_order),
  constraint transport_stops_order_positive check (stop_order >= 1),
  constraint transport_stops_name_not_blank check (length(btrim(name)) between 1 and 120),
  foreign key (tenant_id, route_id) references public.transport_routes (tenant_id, id) on delete cascade
);
create index transport_stops_route_order_idx on public.transport_stops (tenant_id, route_id, stop_order);

create table public.student_transport_assignments (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  student_id     uuid not null,
  route_id       uuid not null,
  pickup_stop_id uuid not null,
  drop_stop_id   uuid not null,
  effective_from date not null default current_date,
  effective_to   date,
  status         text not null default 'active',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint student_transport_assignments_tenant_id_id unique (tenant_id, id),
  constraint student_transport_assignments_status check (status in ('active', 'paused', 'ended')),
  constraint student_transport_assignments_dates check (effective_to is null or effective_to >= effective_from),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, route_id) references public.transport_routes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, route_id, pickup_stop_id) references public.transport_stops (tenant_id, route_id, id) on delete restrict,
  foreign key (tenant_id, route_id, drop_stop_id) references public.transport_stops (tenant_id, route_id, id) on delete restrict
);
create unique index student_transport_assignments_one_active
  on public.student_transport_assignments (tenant_id, student_id) where status = 'active';
create index student_transport_assignments_route_idx
  on public.student_transport_assignments (tenant_id, route_id, status, effective_from, effective_to);

create table public.transport_trips (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  route_id        uuid not null,
  vehicle_id      uuid not null,
  trip_date       date not null,
  direction       text not null,
  status          text not null default 'scheduled',
  started_at      timestamptz,
  completed_at    timestamptz,
  last_stop_id    uuid,
  last_ping_at    timestamptz,
  freshness_note  text,
  delay_minutes   integer,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint transport_trips_tenant_id_id unique (tenant_id, id),
  constraint transport_trips_direction check (direction in ('pickup', 'drop')),
  constraint transport_trips_status check (status in ('scheduled', 'in_progress', 'completed', 'cancelled')),
  constraint transport_trips_delay_nonnegative check (delay_minutes is null or delay_minutes >= 0),
  constraint transport_trips_freshness_note_length check (freshness_note is null or length(freshness_note) <= 500),
  constraint transport_trips_completion_state check (status <> 'completed' or completed_at is not null),
  foreign key (tenant_id, route_id) references public.transport_routes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete restrict,
  foreign key (tenant_id, route_id, last_stop_id) references public.transport_stops (tenant_id, route_id, id)
);
create unique index transport_trips_one_open_direction
  on public.transport_trips (tenant_id, route_id, trip_date, direction)
  where status in ('scheduled', 'in_progress');
create index transport_trips_route_date_idx on public.transport_trips (tenant_id, route_id, trip_date desc);

create table public.transport_boarding_events (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  trip_id      uuid not null,
  student_id   uuid not null,
  stop_id      uuid not null,
  event_type   text not null,
  recorded_at  timestamptz not null default now(),
  recorded_by  uuid not null,
  constraint transport_boarding_events_tenant_id_id unique (tenant_id, id),
  constraint transport_boarding_events_idempotent unique (tenant_id, trip_id, student_id, event_type),
  constraint transport_boarding_events_type check (event_type in ('boarded', 'alighted', 'absent')),
  foreign key (tenant_id, trip_id) references public.transport_trips (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, stop_id) references public.transport_stops (tenant_id, id) on delete restrict
);
create index transport_boarding_events_student_idx
  on public.transport_boarding_events (tenant_id, student_id, recorded_at desc);
create index transport_boarding_events_trip_idx
  on public.transport_boarding_events (tenant_id, trip_id, recorded_at desc);

create table public.transport_notices (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  route_id    uuid,
  title       text not null,
  body        text not null,
  severity    text not null default 'info',
  expires_at  timestamptz not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  constraint transport_notices_tenant_id_id unique (tenant_id, id),
  constraint transport_notices_title_not_blank check (length(btrim(title)) between 1 and 160),
  constraint transport_notices_body_not_blank check (length(btrim(body)) between 1 and 2000),
  constraint transport_notices_severity check (severity in ('info', 'delay', 'urgent')),
  foreign key (tenant_id, route_id) references public.transport_routes (tenant_id, id) on delete cascade
);
create index transport_notices_active_idx on public.transport_notices (tenant_id, expires_at desc);

-- Clients may read, but every write is performed by an audited service-role RPC.
alter table public.transport_routes enable row level security;
alter table public.transport_routes force row level security;
alter table public.transport_stops enable row level security;
alter table public.transport_stops force row level security;
alter table public.student_transport_assignments enable row level security;
alter table public.student_transport_assignments force row level security;
alter table public.transport_trips enable row level security;
alter table public.transport_trips force row level security;
alter table public.transport_boarding_events enable row level security;
alter table public.transport_boarding_events force row level security;
alter table public.transport_notices enable row level security;
alter table public.transport_notices force row level security;

revoke all on public.transport_routes, public.transport_stops, public.student_transport_assignments,
  public.transport_trips, public.transport_boarding_events, public.transport_notices
  from public, anon, authenticated;
grant select on public.transport_routes, public.transport_stops, public.student_transport_assignments,
  public.transport_trips, public.transport_boarding_events, public.transport_notices to authenticated;
grant select, insert, update, delete on public.transport_routes, public.transport_stops,
  public.student_transport_assignments, public.transport_trips, public.transport_boarding_events,
  public.transport_notices to service_role;

create policy transport_routes_select on public.transport_routes for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or exists (
        select 1 from public.student_transport_assignments a
        where a.tenant_id = transport_routes.tenant_id and a.route_id = transport_routes.id
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
          and private.is_guardian_of(a.tenant_id, a.student_id)
      )
    )
  );

create policy transport_stops_select on public.transport_stops for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or exists (
        select 1 from public.student_transport_assignments a
        where a.tenant_id = transport_stops.tenant_id and a.route_id = transport_stops.route_id
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
          and private.is_guardian_of(a.tenant_id, a.student_id)
      )
    )
  );

create policy student_transport_assignments_select on public.student_transport_assignments for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or private.is_guardian_of(tenant_id, student_id)
    )
  );

create policy transport_trips_select on public.transport_trips for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or exists (
        select 1 from public.student_transport_assignments a
        where a.tenant_id = transport_trips.tenant_id and a.route_id = transport_trips.route_id
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
          and private.is_guardian_of(a.tenant_id, a.student_id)
      )
    )
  );

create policy transport_boarding_events_select on public.transport_boarding_events for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (
        private.is_guardian_of(tenant_id, student_id)
        and exists (
          select 1 from public.transport_trips t
          join public.student_transport_assignments a
            on a.tenant_id = t.tenant_id and a.route_id = t.route_id
           and a.student_id = transport_boarding_events.student_id
          where t.tenant_id = transport_boarding_events.tenant_id
            and t.id = transport_boarding_events.trip_id
            and a.status = 'active' and a.effective_from <= current_date
            and (a.effective_to is null or a.effective_to >= current_date)
        )
      )
    )
  );

create policy transport_notices_select on public.transport_notices for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (
        expires_at > now()
        and exists (
          select 1 from public.student_transport_assignments a
          where a.tenant_id = transport_notices.tenant_id
            and (transport_notices.route_id is null or a.route_id = transport_notices.route_id)
            and a.status = 'active' and a.effective_from <= current_date
            and (a.effective_to is null or a.effective_to >= current_date)
            and private.is_guardian_of(a.tenant_id, a.student_id)
        )
      )
    )
  );

create or replace function public.transport_route_upsert(
  p_tenant_id uuid, p_actor uuid, p_data jsonb, p_route_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_role text;
  v_driver_id uuid;
  v_attendant_id uuid;
  v_vehicle_id uuid;
  v_route public.transport_routes%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  v_driver_id := nullif(p_data->>'driver_id', '')::uuid;
  if p_route_id is null and v_driver_id is null then
    raise exception 'driver_id is required' using errcode = '22023';
  end if;
  if p_route_id is not null and (p_data ? 'driver_id') and v_driver_id is null then
    raise exception 'driver_id cannot be empty' using errcode = '22023';
  end if;
  if v_driver_id is not null and not exists (
    select 1 from public.transport_staff s
    where s.tenant_id = p_tenant_id and s.id = v_driver_id and s.role = 'driver' and s.active
  ) then raise exception 'invalid driver' using errcode = '23503'; end if;

  v_attendant_id := nullif(p_data->>'attendant_id', '')::uuid;
  if v_attendant_id is not null and not exists (
    select 1 from public.transport_staff s
    where s.tenant_id = p_tenant_id and s.id = v_attendant_id and s.role = 'attendant' and s.active
  ) then raise exception 'invalid attendant' using errcode = '23503'; end if;

  v_vehicle_id := nullif(p_data->>'vehicle_id', '')::uuid;
  if v_vehicle_id is not null and not exists (
    select 1 from public.transport_vehicles v
    where v.tenant_id = p_tenant_id and v.id = v_vehicle_id
  ) then raise exception 'invalid vehicle' using errcode = '23503'; end if;

  if p_route_id is null then
    insert into public.transport_routes (
      tenant_id, route_code, name, vehicle_id, driver_id, attendant_id, status, morning_start_time, afternoon_start_time
    ) values (
      p_tenant_id, p_data->>'route_code', p_data->>'name',
      v_vehicle_id, v_driver_id,
      v_attendant_id, coalesce(nullif(p_data->>'status', ''), 'active'),
      nullif(p_data->>'morning_start_time', '')::time, nullif(p_data->>'afternoon_start_time', '')::time
    ) returning id into v_id;
  else
    update public.transport_routes r set
      route_code = case when p_data ? 'route_code' then p_data->>'route_code' else r.route_code end,
      name = case when p_data ? 'name' then p_data->>'name' else r.name end,
      vehicle_id = case when p_data ? 'vehicle_id' then v_vehicle_id else r.vehicle_id end,
      driver_id = case when p_data ? 'driver_id' then v_driver_id else r.driver_id end,
      attendant_id = case when p_data ? 'attendant_id' then v_attendant_id else r.attendant_id end,
      status = case when p_data ? 'status' then p_data->>'status' else r.status end,
      morning_start_time = case when p_data ? 'morning_start_time' then nullif(p_data->>'morning_start_time', '')::time else r.morning_start_time end,
      afternoon_start_time = case when p_data ? 'afternoon_start_time' then nullif(p_data->>'afternoon_start_time', '')::time else r.afternoon_start_time end,
      updated_at = now()
    where r.tenant_id = p_tenant_id and r.id = p_route_id returning r.id into v_id;
    if v_id is null then raise exception 'route not found' using errcode = 'P0404'; end if;
  end if;

  select * into v_route from public.transport_routes r where r.tenant_id = p_tenant_id and r.id = v_id;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, case when p_route_id is null then 'transport.route.created' else 'transport.route.updated' end,
          'transport_routes', v_id::text, jsonb_build_object('route_code', v_route.route_code, 'status', v_route.status));
  return to_jsonb(v_route);
end $$;

create or replace function public.transport_stops_replace(
  p_tenant_id uuid, p_actor uuid, p_route_id uuid, p_stops jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_item jsonb;
  v_id uuid;
  v_offset integer;
  v_ids uuid[] := array[]::uuid[];
  v_result jsonb;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  perform 1 from public.transport_routes r
  where r.tenant_id = p_tenant_id and r.id = p_route_id for update;
  if not found then raise exception 'route not found' using errcode = 'P0404'; end if;
  if jsonb_typeof(p_stops) <> 'array' then raise exception 'stops must be an array' using errcode = '22023'; end if;

  -- Shift existing stop_order values out of the way so reordering/inserting never hits 23505 mid-loop.
  select coalesce(max(s.stop_order), 0) + 100000
    into v_offset
    from public.transport_stops s
   where s.tenant_id = p_tenant_id and s.route_id = p_route_id;

  update public.transport_stops s
     set stop_order = s.stop_order + v_offset
   where s.tenant_id = p_tenant_id and s.route_id = p_route_id;

  for v_item in select value from jsonb_array_elements(p_stops)
  loop
    v_id := coalesce(nullif(v_item->>'id', '')::uuid, gen_random_uuid());
    if exists (select 1 from public.transport_stops s where s.id = v_id and (s.tenant_id <> p_tenant_id or s.route_id <> p_route_id)) then
      raise exception 'stop not found' using errcode = 'P0404';
    end if;
    insert into public.transport_stops (
      id, tenant_id, route_id, stop_order, name, landmark, scheduled_pickup_time, scheduled_drop_time, updated_at
    ) values (
      v_id, p_tenant_id, p_route_id, (v_item->>'stop_order')::integer, v_item->>'name',
      nullif(v_item->>'landmark', ''), nullif(v_item->>'scheduled_pickup_time', '')::time,
      nullif(v_item->>'scheduled_drop_time', '')::time, now()
    )
    on conflict (tenant_id, id) do update set
      stop_order = excluded.stop_order, name = excluded.name, landmark = excluded.landmark,
      scheduled_pickup_time = excluded.scheduled_pickup_time, scheduled_drop_time = excluded.scheduled_drop_time,
      updated_at = now();
    v_ids := array_append(v_ids, v_id);
  end loop;

  delete from public.transport_stops s
  where s.tenant_id = p_tenant_id and s.route_id = p_route_id and not (s.id = any(v_ids));

  select coalesce(jsonb_agg(to_jsonb(s) order by s.stop_order), '[]'::jsonb) into v_result
  from public.transport_stops s where s.tenant_id = p_tenant_id and s.route_id = p_route_id;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, 'transport.route.stops_replaced', 'transport_routes', p_route_id::text,
          jsonb_build_object('stop_count', coalesce(array_length(v_ids, 1), 0)));
  return v_result;
end $$;

create or replace function public.transport_assignment_upsert(
  p_tenant_id uuid, p_actor uuid, p_data jsonb, p_assignment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_id uuid;
  v_student_id uuid;
  v_route_id uuid;
  v_pickup_id uuid;
  v_drop_id uuid;
  v_effective_from date;
  v_existing public.student_transport_assignments%rowtype;
  v_assignment public.student_transport_assignments%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  if p_assignment_id is null then
    v_student_id := nullif(p_data->>'student_id', '')::uuid;
    v_route_id := nullif(p_data->>'route_id', '')::uuid;
    v_pickup_id := nullif(p_data->>'pickup_stop_id', '')::uuid;
    v_drop_id := nullif(p_data->>'drop_stop_id', '')::uuid;
    if v_student_id is null or v_route_id is null or v_pickup_id is null or v_drop_id is null then
      raise exception 'student_id, route_id, pickup_stop_id, and drop_stop_id are required' using errcode = '22023';
    end if;
    if not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = v_student_id) then
      raise exception 'student not found' using errcode = 'P0404';
    end if;
    if not exists (select 1 from public.transport_routes r where r.tenant_id = p_tenant_id and r.id = v_route_id) then
      raise exception 'route not found' using errcode = 'P0404';
    end if;
    if not exists (select 1 from public.transport_stops ps where ps.tenant_id = p_tenant_id and ps.route_id = v_route_id and ps.id = v_pickup_id)
       or not exists (select 1 from public.transport_stops ds where ds.tenant_id = p_tenant_id and ds.route_id = v_route_id and ds.id = v_drop_id) then
      raise exception 'stops must belong to the assigned route' using errcode = '22023';
    end if;

    insert into public.student_transport_assignments (
      tenant_id, student_id, route_id, pickup_stop_id, drop_stop_id, effective_from, effective_to, status
    ) values (
      p_tenant_id, v_student_id, v_route_id, v_pickup_id, v_drop_id,
      coalesce(nullif(p_data->>'effective_from', '')::date, current_date),
      nullif(p_data->>'effective_to', '')::date, coalesce(nullif(p_data->>'status', ''), 'active')
    ) returning id into v_id;
  else
    select * into v_existing from public.student_transport_assignments a
    where a.tenant_id = p_tenant_id and a.id = p_assignment_id for update;
    if v_existing.id is null then raise exception 'assignment not found' using errcode = 'P0404'; end if;

    v_route_id := case when p_data ? 'route_id' then nullif(p_data->>'route_id', '')::uuid else v_existing.route_id end;
    v_pickup_id := case when p_data ? 'pickup_stop_id' then nullif(p_data->>'pickup_stop_id', '')::uuid else v_existing.pickup_stop_id end;
    v_drop_id := case when p_data ? 'drop_stop_id' then nullif(p_data->>'drop_stop_id', '')::uuid else v_existing.drop_stop_id end;
    v_effective_from := case when p_data ? 'effective_from' then nullif(p_data->>'effective_from', '')::date else v_existing.effective_from end;

    if v_route_id is null or v_pickup_id is null or v_drop_id is null or v_effective_from is null then
      raise exception 'route_id, pickup_stop_id, drop_stop_id, and effective_from cannot be empty' using errcode = '22023';
    end if;
    if not exists (select 1 from public.transport_routes r where r.tenant_id = p_tenant_id and r.id = v_route_id) then
      raise exception 'route not found' using errcode = 'P0404';
    end if;
    if not exists (select 1 from public.transport_stops ps where ps.tenant_id = p_tenant_id and ps.route_id = v_route_id and ps.id = v_pickup_id)
       or not exists (select 1 from public.transport_stops ds where ds.tenant_id = p_tenant_id and ds.route_id = v_route_id and ds.id = v_drop_id) then
      raise exception 'stops must belong to the assigned route' using errcode = '22023';
    end if;

    update public.student_transport_assignments a set
      route_id = v_route_id,
      pickup_stop_id = v_pickup_id,
      drop_stop_id = v_drop_id,
      effective_from = v_effective_from,
      effective_to = case when p_data ? 'effective_to' then nullif(p_data->>'effective_to', '')::date else a.effective_to end,
      status = case when p_data ? 'status' then p_data->>'status' else a.status end,
      updated_at = now()
    where a.tenant_id = p_tenant_id and a.id = p_assignment_id returning a.id into v_id;
  end if;

  select * into v_assignment from public.student_transport_assignments a where a.tenant_id = p_tenant_id and a.id = v_id;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role,
          case when p_assignment_id is null then 'transport.assignment.created' else 'transport.assignment.updated' end,
          'student_transport_assignments', v_id::text,
          jsonb_build_object('route_id', v_assignment.route_id, 'status', v_assignment.status));
  return to_jsonb(v_assignment);
end $$;

create or replace function public.transport_trip_start(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_vehicle_id uuid;
  v_trip public.transport_trips%rowtype;
  v_route public.transport_routes%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  select * into v_route from public.transport_routes r
  where r.tenant_id = p_tenant_id and r.id = nullif(p_data->>'route_id', '')::uuid and r.status = 'active';
  if not found then raise exception 'route not found' using errcode = 'P0404'; end if;

  v_vehicle_id := coalesce(nullif(p_data->>'vehicle_id', '')::uuid, v_route.vehicle_id);
  if v_vehicle_id is null then raise exception 'vehicle_id is required to start trip' using errcode = '22023'; end if;
  if not exists (select 1 from public.transport_vehicles v where v.tenant_id = p_tenant_id and v.id = v_vehicle_id) then
    raise exception 'invalid vehicle' using errcode = '23503';
  end if;

  insert into public.transport_trips (tenant_id, route_id, vehicle_id, trip_date, direction, status, started_at)
  values (
    p_tenant_id, v_route.id, v_vehicle_id,
    coalesce(nullif(p_data->>'trip_date', '')::date, current_date), p_data->>'direction', 'in_progress', now()
  ) returning * into v_trip;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, 'transport.trip.started', 'transport_trips', v_trip.id::text,
          jsonb_build_object('route_id', v_trip.route_id, 'direction', v_trip.direction));
  return to_jsonb(v_trip);
end $$;

create or replace function public.transport_trip_progress(
  p_tenant_id uuid, p_actor uuid, p_trip_id uuid, p_stop_id uuid, p_delay_minutes integer default null, p_freshness_note text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_trip public.transport_trips%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  update public.transport_trips t set
    last_stop_id = p_stop_id, last_ping_at = now(), delay_minutes = p_delay_minutes,
    freshness_note = nullif(left(btrim(coalesce(p_freshness_note, '')), 500), ''), updated_at = now()
  where t.tenant_id = p_tenant_id and t.id = p_trip_id and t.status = 'in_progress'
    and exists (
      select 1 from public.transport_stops s
      where s.tenant_id = t.tenant_id and s.route_id = t.route_id and s.id = p_stop_id
    )
  returning * into v_trip;
  if v_trip.id is null then raise exception 'trip or stop not found' using errcode = 'P0404'; end if;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, 'transport.trip.progressed', 'transport_trips', v_trip.id::text,
          jsonb_build_object('last_stop_id', v_trip.last_stop_id, 'delay_minutes', v_trip.delay_minutes));
  return to_jsonb(v_trip);
end $$;

create or replace function public.transport_trip_complete(p_tenant_id uuid, p_actor uuid, p_trip_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_trip public.transport_trips%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  update public.transport_trips t set status = 'completed', completed_at = now(), updated_at = now()
  where t.tenant_id = p_tenant_id and t.id = p_trip_id and t.status = 'in_progress'
  returning * into v_trip;
  if v_trip.id is null then raise exception 'trip not found or not in progress' using errcode = 'P0404'; end if;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, 'transport.trip.completed', 'transport_trips', v_trip.id::text,
          jsonb_build_object('route_id', v_trip.route_id, 'direction', v_trip.direction));
  return to_jsonb(v_trip);
end $$;

create or replace function public.transport_boarding_record(
  p_tenant_id uuid, p_actor uuid, p_trip_id uuid, p_student_id uuid, p_stop_id uuid, p_event_type text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_trip public.transport_trips%rowtype;
  v_event public.transport_boarding_events%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  select * into v_trip from public.transport_trips t where t.tenant_id = p_tenant_id and t.id = p_trip_id;
  if not found or v_trip.status not in ('scheduled', 'in_progress') then
    raise exception 'trip not found or not active' using errcode = 'P0404';
  end if;

  if not exists (
    select 1 from public.student_transport_assignments a
    where a.tenant_id = p_tenant_id and a.student_id = p_student_id and a.route_id = v_trip.route_id
      and a.status = 'active' and a.effective_from <= current_date
      and (a.effective_to is null or a.effective_to >= current_date)
  ) or not exists (
    select 1 from public.transport_stops s
    where s.tenant_id = p_tenant_id and s.route_id = v_trip.route_id and s.id = p_stop_id
  ) then raise exception 'student or stop not assigned to route' using errcode = 'P0409'; end if;

  insert into public.transport_boarding_events (tenant_id, trip_id, student_id, stop_id, event_type, recorded_by)
  values (p_tenant_id, p_trip_id, p_student_id, p_stop_id, p_event_type, p_actor)
  on conflict (tenant_id, trip_id, student_id, event_type) do nothing
  returning * into v_event;

  if v_event.id is not null then
    insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
    values (p_tenant_id, p_actor, v_role, 'transport.boarding.recorded', 'transport_boarding_events', v_event.id::text,
            jsonb_build_object('trip_id', p_trip_id, 'event_type', p_event_type));
  else
    select * into v_event from public.transport_boarding_events e
    where e.tenant_id = p_tenant_id and e.trip_id = p_trip_id and e.student_id = p_student_id and e.event_type = p_event_type;
  end if;
  return to_jsonb(v_event);
end $$;

create or replace function public.transport_notice_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_expires_at timestamptz;
  v_notice public.transport_notices%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
    and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;

  v_expires_at := nullif(p_data->>'expires_at', '')::timestamptz;
  if v_expires_at is null then raise exception 'expires_at is required' using errcode = '22023'; end if;

  insert into public.transport_notices (tenant_id, route_id, title, body, severity, expires_at, created_by)
  values (
    p_tenant_id, nullif(p_data->>'route_id', '')::uuid, p_data->>'title', p_data->>'body',
    coalesce(nullif(p_data->>'severity', ''), 'info'), v_expires_at, p_actor
  ) returning * into v_notice;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, v_role, 'transport.notice.created', 'transport_notices', v_notice.id::text,
          jsonb_build_object('route_id', v_notice.route_id, 'severity', v_notice.severity));
  return to_jsonb(v_notice);
end $$;

create or replace function public.transport_principal_summary(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_routes jsonb;
  v_assignments jsonb;
  v_trips jsonb;
  v_notices jsonb;
  v_students jsonb;
begin
  if not exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
      and m.role::text in ('super_admin', 'principal', 'admin_staff')
  ) then raise exception 'forbidden' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'route_code', r.route_code, 'name', r.name, 'status', r.status,
    'vehicle_id', r.vehicle_id, 'vehicle_reg_no', v.reg_no, 'driver_id', r.driver_id,
    'driver_name', ds.full_name, 'attendant_id', r.attendant_id, 'attendant_name', ats.full_name,
    'morning_start_time', r.morning_start_time, 'afternoon_start_time', r.afternoon_start_time,
    'stops', coalesce((
      select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.stop_order)
      from public.transport_stops s where s.tenant_id = r.tenant_id and s.route_id = r.id
    ), '[]'::jsonb)
  ) order by r.route_code), '[]'::jsonb) into v_routes
  from public.transport_routes r
  left join public.transport_vehicles v on v.tenant_id = r.tenant_id and v.id = r.vehicle_id
  left join public.transport_staff ds on ds.tenant_id = r.tenant_id and ds.id = r.driver_id
  left join public.transport_staff ats on ats.tenant_id = r.tenant_id and ats.id = r.attendant_id
  where r.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'student_id', a.student_id, 'student_name', s.full_name,
    'class_name', s.class_label, 'route_id', a.route_id, 'route_code', r.route_code,
    'route_name', r.name, 'pickup_stop_id', a.pickup_stop_id, 'pickup_stop_name', ps.name,
    'drop_stop_id', a.drop_stop_id, 'drop_stop_name', ds.name,
    'effective_from', a.effective_from, 'effective_to', a.effective_to, 'status', a.status
  ) order by s.full_name), '[]'::jsonb) into v_assignments
  from public.student_transport_assignments a
  join public.students s on s.tenant_id = a.tenant_id and s.id = a.student_id
  join public.transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
  join public.transport_stops ps on ps.tenant_id = a.tenant_id and ps.id = a.pickup_stop_id
  join public.transport_stops ds on ds.tenant_id = a.tenant_id and ds.id = a.drop_stop_id
  where a.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'route_id', t.route_id, 'route_code', r.route_code, 'vehicle_id', t.vehicle_id,
    'trip_date', t.trip_date, 'direction', t.direction, 'status', t.status, 'started_at', t.started_at,
    'completed_at', t.completed_at, 'last_stop_id', t.last_stop_id, 'last_ping_at', t.last_ping_at,
    'freshness_note', t.freshness_note, 'delay_minutes', t.delay_minutes
  ) order by t.trip_date desc, t.started_at desc), '[]'::jsonb) into v_trips
  from public.transport_trips t join public.transport_routes r on r.tenant_id = t.tenant_id and r.id = t.route_id
  where t.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(to_jsonb(n) - 'tenant_id' order by n.created_at desc), '[]'::jsonb) into v_notices
  from public.transport_notices n where n.tenant_id = p_tenant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'full_name', s.full_name, 'class_label', s.class_label, 'admission_no', s.admission_no
  ) order by s.full_name), '[]'::jsonb) into v_students
  from public.students s where s.tenant_id = p_tenant_id and s.erased_at is null;

  return jsonb_build_object('routes', v_routes, 'assignments', v_assignments, 'trips', v_trips, 'notices', v_notices, 'students', v_students);
end $$;

create or replace function public.transport_parent_summary(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_children jsonb;
  v_events jsonb;
  v_notices jsonb;
begin
  if not exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text = 'parent'
  ) then raise exception 'forbidden' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id', s.id, 'student_name', s.full_name, 'class_name', s.class_label, 'admission_no', s.admission_no,
    'assignment', case when a.id is null then null else jsonb_build_object(
      'id', a.id, 'route_id', a.route_id, 'route_code', r.route_code, 'route_name', r.name,
      'vehicle_reg_no', v.reg_no, 'pickup_stop_id', a.pickup_stop_id, 'pickup_stop_name', ps.name,
      'drop_stop_id', a.drop_stop_id, 'drop_stop_name', ds.name, 'effective_from', a.effective_from
    ) end,
    'route', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'route_code', r.route_code, 'name', r.name, 'vehicle_reg_no', v.reg_no,
      'stops', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', st.id, 'stop_order', st.stop_order, 'name', st.name, 'landmark', st.landmark,
          'scheduled_pickup_time', st.scheduled_pickup_time, 'scheduled_drop_time', st.scheduled_drop_time
        ) order by st.stop_order)
        from public.transport_stops st where st.tenant_id = r.tenant_id and st.route_id = r.id
      ), '[]'::jsonb),
      'trip', (
        select jsonb_build_object(
          'id', t.id, 'direction', t.direction, 'status', t.status, 'trip_date', t.trip_date,
          'last_stop_id', t.last_stop_id, 'last_ping_at', t.last_ping_at, 'delay_minutes', t.delay_minutes,
          'freshness_note', t.freshness_note
        )
        from public.transport_trips t
        where t.tenant_id = r.tenant_id and t.route_id = r.id and t.status in ('scheduled', 'in_progress')
        order by t.started_at desc nulls last limit 1
      )
    ) end,
    'latest_event', case when a.id is null then null else (
      select jsonb_build_object(
        'id', e.id, 'event_type', e.event_type, 'recorded_at', e.recorded_at,
        'stop_name', es.name, 'trip_id', e.trip_id
      )
      from public.transport_boarding_events e
      join public.transport_trips t
        on t.tenant_id = e.tenant_id and t.id = e.trip_id and t.route_id = a.route_id
      left join public.transport_stops es
        on es.tenant_id = e.tenant_id and es.id = e.stop_id
      where e.tenant_id = s.tenant_id and e.student_id = s.id
      order by e.recorded_at desc limit 1
    ) end
  ) order by s.full_name), '[]'::jsonb) into v_children
  from public.guardians g
  join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
  join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id
  left join lateral (
    select a0.* from public.student_transport_assignments a0
    where a0.tenant_id = s.tenant_id and a0.student_id = s.id and a0.status = 'active'
      and a0.effective_from <= current_date and (a0.effective_to is null or a0.effective_to >= current_date)
    order by a0.created_at desc limit 1
  ) a on true
  left join public.transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
  left join public.transport_vehicles v on v.tenant_id = r.tenant_id and v.id = r.vehicle_id
  left join public.transport_stops ps on ps.tenant_id = a.tenant_id and ps.id = a.pickup_stop_id
  left join public.transport_stops ds on ds.tenant_id = a.tenant_id and ds.id = a.drop_stop_id
  where g.tenant_id = p_tenant_id and g.user_id = p_actor and s.erased_at is null;

  select coalesce(jsonb_agg(to_jsonb(e) - 'tenant_id' order by e.recorded_at desc), '[]'::jsonb) into v_events
  from public.transport_boarding_events e
  join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id and s.erased_at is null
  join public.student_guardians sg on sg.tenant_id = e.tenant_id and sg.student_id = e.student_id
  join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
  join public.student_transport_assignments a
    on a.tenant_id = e.tenant_id and a.student_id = e.student_id
  join public.transport_trips t
    on t.tenant_id = e.tenant_id and t.id = e.trip_id and t.route_id = a.route_id
  where e.tenant_id = p_tenant_id and g.user_id = p_actor
    and a.status = 'active' and a.effective_from <= current_date
    and (a.effective_to is null or a.effective_to >= current_date);

  select coalesce(jsonb_agg(to_jsonb(n) - 'tenant_id' order by n.created_at desc), '[]'::jsonb) into v_notices
  from public.transport_notices n
  where n.tenant_id = p_tenant_id and n.expires_at > now()
    and (
      n.route_id is null
      or exists (
        select 1 from public.student_transport_assignments a
        join public.student_guardians sg on sg.tenant_id = a.tenant_id and sg.student_id = a.student_id
        join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
        where a.tenant_id = n.tenant_id and a.route_id = n.route_id and g.user_id = p_actor
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
      )
    )
    and (
      n.route_id is not null or exists (
        select 1 from public.student_transport_assignments a
        join public.student_guardians sg on sg.tenant_id = a.tenant_id and sg.student_id = a.student_id
        join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
        where a.tenant_id = n.tenant_id and g.user_id = p_actor
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
      )
    );

  return jsonb_build_object('children', v_children, 'boarding_events', v_events, 'notices', v_notices);
end $$;

-- These RPCs are callable only from trusted server routes using the service role.
revoke all on function public.transport_route_upsert(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.transport_stops_replace(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transport_assignment_upsert(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.transport_trip_start(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transport_trip_progress(uuid, uuid, uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.transport_trip_complete(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.transport_boarding_record(uuid, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.transport_notice_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transport_principal_summary(uuid, uuid) from public, anon, authenticated;
revoke all on function public.transport_parent_summary(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_route_upsert(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.transport_stops_replace(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.transport_assignment_upsert(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.transport_trip_start(uuid, uuid, jsonb) to service_role;
grant execute on function public.transport_trip_progress(uuid, uuid, uuid, uuid, integer, text) to service_role;
grant execute on function public.transport_trip_complete(uuid, uuid, uuid) to service_role;
grant execute on function public.transport_boarding_record(uuid, uuid, uuid, uuid, uuid, text) to service_role;
grant execute on function public.transport_notice_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.transport_principal_summary(uuid, uuid) to service_role;
grant execute on function public.transport_parent_summary(uuid, uuid) to service_role;
