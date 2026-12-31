-- Module 15 acceptance fix F1: guardian access to legacy transport data is decided by Module 4 for the TRANSPORT category.
--
-- Defect (final audit F1): the five legacy policies from migration 042 (student_transport_assignments, transport_trips,
-- transport_boarding_events, transport_routes, transport_stops) trusted private.is_guardian_of(). Without Module 4 that helper only
-- proves that a link exists; with Module 4 it checks the 'basic' category, so a custody category_block on 'transport' did not apply.
-- The parent app path (transport_parent_summary, service role) had no verification, suspension, dispute or custody check at all.
--
-- Contract used (Module 4, guardian-access.v1): private.fam_access_reason(tenant, student, guardian, category, mode).
-- It is called by name at run time so this migration applies in any order relative to Module 4, and FAILS CLOSED
-- (no guardian access) while Module 4 is absent. Staff and admin access is unchanged.

create or replace function private.transport_guardian_allowed(p_tenant_id uuid, p_student_id uuid, p_guardian_id uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare v_reason text;
begin
  if p_tenant_id is null or p_student_id is null or p_guardian_id is null then return false; end if;
  if to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is null then return false; end if;
  execute 'select private.fam_access_reason($1, $2, $3, $4, $5)'
    into v_reason using p_tenant_id, p_student_id, p_guardian_id, 'transport', 'access';
  return v_reason = 'allowed';
end $$;

-- RLS entry point: the signed-in parent, for one child, in the transport category.
create or replace function private.transport_guardian_can_read(p_tenant_id uuid, p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.guardians g
     where g.tenant_id = p_tenant_id and g.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['parent'])
       and private.transport_guardian_allowed(p_tenant_id, p_student_id, g.id));
$$;

revoke all on function private.transport_guardian_allowed(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.transport_guardian_allowed(uuid, uuid, uuid) to service_role;
revoke all on function private.transport_guardian_can_read(uuid, uuid) from public, anon;
grant execute on function private.transport_guardian_can_read(uuid, uuid) to authenticated, service_role;

drop policy if exists transport_routes_select on public.transport_routes;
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
          and private.transport_guardian_can_read(a.tenant_id, a.student_id)
      )
    )
  );

drop policy if exists transport_stops_select on public.transport_stops;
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
          and private.transport_guardian_can_read(a.tenant_id, a.student_id)
      )
    )
  );

drop policy if exists student_transport_assignments_select on public.student_transport_assignments;
create policy student_transport_assignments_select on public.student_transport_assignments for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or private.transport_guardian_can_read(tenant_id, student_id)
    )
  );

drop policy if exists transport_trips_select on public.transport_trips;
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
          and private.transport_guardian_can_read(a.tenant_id, a.student_id)
      )
    )
  );

drop policy if exists transport_boarding_events_select on public.transport_boarding_events;
create policy transport_boarding_events_select on public.transport_boarding_events for select to authenticated
  using (
    (select auth.uid()) is not null
    and (
      private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
      or (
        private.transport_guardian_can_read(tenant_id, student_id)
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

-- The parent application path: same decision, keyed on the explicit actor because the service role carries no JWT.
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
  where g.tenant_id = p_tenant_id and g.user_id = p_actor and s.erased_at is null
    and private.transport_guardian_allowed(g.tenant_id, s.id, g.id);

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
    and private.transport_guardian_allowed(g.tenant_id, e.student_id, g.id)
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
          and private.transport_guardian_allowed(a.tenant_id, a.student_id, g.id)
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
          and private.transport_guardian_allowed(a.tenant_id, a.student_id, g.id)
          and a.status = 'active' and a.effective_from <= current_date
          and (a.effective_to is null or a.effective_to >= current_date)
      )
    );

  return jsonb_build_object('children', v_children, 'boarding_events', v_events, 'notices', v_notices);
end $$;

revoke all on function public.transport_parent_summary(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_parent_summary(uuid, uuid) to service_role;
