-- Nothing in the product could create a transport vehicle, driver or attendant, yet a route needs a driver.
-- A school starting transport from scratch could not add a route. These two functions let the principal or
-- admin staff add them; they follow transport_route_upsert (same role check, tenant scoped, service role only).
create or replace function public.transport_vehicle_create(p_tenant_id uuid, p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_reg text; v_seats integer; r public.transport_vehicles%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
   where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  v_reg := upper(btrim(coalesce(p_data->>'reg_no', '')));
  if v_reg !~ '^[A-Z0-9]{6,12}$' then raise exception 'reg_no must be 6 to 12 letters or digits, no spaces' using errcode = '22023'; end if;
  v_seats := nullif(p_data->>'seats', '')::integer;
  if v_seats is not null and (v_seats < 1 or v_seats > 200) then raise exception 'seats must be between 1 and 200' using errcode = '22023'; end if;
  insert into public.transport_vehicles (tenant_id, reg_no, contractor_name, route_label, seats)
  values (p_tenant_id, v_reg, nullif(btrim(p_data->>'contractor_name'), ''), nullif(btrim(p_data->>'route_label'), ''), v_seats)
  returning * into r;
  return jsonb_build_object('id', r.id, 'reg_no', r.reg_no, 'contractor_name', r.contractor_name, 'route_label', r.route_label, 'seats', r.seats, 'active', r.active);
end $$;

create or replace function public.transport_staff_create(p_tenant_id uuid, p_actor uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_vehicle uuid; r public.transport_staff%rowtype;
begin
  select m.role::text into v_role from public.tenant_memberships m
   where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff');
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(p_data->>'role', '') not in ('driver', 'attendant') then raise exception 'role must be driver or attendant' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_data->>'full_name', ''))) < 2 then raise exception 'a name is required' using errcode = '22023'; end if;
  if coalesce(p_data->>'gender', '') not in ('female', 'male', 'other') then raise exception 'gender must be female, male or other' using errcode = '22023'; end if;
  v_vehicle := nullif(p_data->>'vehicle_id', '')::uuid;
  if v_vehicle is not null and not exists (select 1 from public.transport_vehicles v where v.tenant_id = p_tenant_id and v.id = v_vehicle and v.active) then
    raise exception 'invalid vehicle' using errcode = '23503';
  end if;
  insert into public.transport_staff (tenant_id, role, full_name, gender, phone_last4, contractor_name, heavy_vehicle_since, vehicle_id)
  values (p_tenant_id, p_data->>'role', btrim(p_data->>'full_name'), p_data->>'gender', nullif(p_data->>'phone_last4', ''), nullif(btrim(p_data->>'contractor_name'), ''),
          nullif(p_data->>'heavy_vehicle_since', '')::date, v_vehicle)
  returning * into r;
  return jsonb_build_object('id', r.id, 'role', r.role, 'full_name', r.full_name, 'gender', r.gender, 'vehicle_id', r.vehicle_id, 'active', r.active);
end $$;

revoke all on function public.transport_vehicle_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.transport_staff_create(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.transport_vehicle_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.transport_staff_create(uuid, uuid, jsonb) to service_role;
