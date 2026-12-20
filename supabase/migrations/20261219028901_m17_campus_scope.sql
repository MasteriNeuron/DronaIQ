-- Module 17 x Module 28 integration: campus scope for locations, indents, purchase orders and assets.
--
-- NOT part of the Module 17 branch. It needs Module 28's campuses and `private.campus_*` helpers, so it is numbered after
-- 20261219028003 and lives on the integration branch only. Additive: nullable campus_id columns, guarded writes, no changes to the
-- bodies of any Module 17 or Module 28 function.
--
-- Semantics are Module 28's: a school-wide user (the default when no campus scope has been given) may touch everything including rows
-- with no campus; a campus-scoped user may touch only rows of their own campuses and never rows with no campus; a suspended campus
-- may be read but not written. Nothing changes for a school that has not set up campuses.

alter table public.inventory_locations add column if not exists campus_id uuid;
alter table public.purchase_indents    add column if not exists campus_id uuid;
alter table public.purchase_orders     add column if not exists campus_id uuid;
alter table public.fixed_assets        add column if not exists campus_id uuid;

do $$ declare t text; begin
  foreach t in array array['inventory_locations', 'purchase_indents', 'purchase_orders', 'fixed_assets'] loop
    if not exists (select 1 from pg_constraint where conname = t || '_campus_fk') then
      execute format('alter table public.%I add constraint %I foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id) on delete restrict', t, t || '_campus_fk');
    end if;
    execute format('create index if not exists %I on public.%I (tenant_id, campus_id) where campus_id is not null', t || '_campus_idx', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- The one check every guard uses
-- ---------------------------------------------------------------------------
create function private.m17_campus_write_guard(p_tenant uuid, p_actor uuid, p_campus uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if p_actor is null then return; end if; -- system writes carry no person; the service layer always passes one
  if not private.campus_allows_user(p_tenant, p_actor, p_campus) then
    raise exception 'campus_scope: this user may not act on that campus' using errcode = '42501';
  end if;
  v := private.campus_scope_state(p_tenant, p_actor);
  if p_campus is not null and (v->'suspended_ids') ? p_campus::text then
    raise exception 'campus_suspended' using errcode = 'P0409';
  end if;
end $$;
revoke all on function private.m17_campus_write_guard(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.m17_campus_write_guard(uuid, uuid, uuid) to service_role;

-- A scoped user with exactly one campus gets it by default on what they create, so the existing create paths keep working for them.
create function private.m17_default_campus(p_tenant uuid, p_actor uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if p_actor is null then return null; end if;
  v := private.campus_scope_state(p_tenant, p_actor);
  if v->>'mode' = 'scoped' and jsonb_array_length(v->'campus_ids') = 1 then return (v->'campus_ids'->>0)::uuid; end if;
  return null;
end $$;
revoke all on function private.m17_default_campus(uuid, uuid) from public, anon, authenticated;
grant execute on function private.m17_default_campus(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Guards (triggers, so every write path is covered, including ones that do not exist yet)
-- ---------------------------------------------------------------------------
create function private.m17_guard_location_campus() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.campus_id is null then new.campus_id := private.m17_default_campus(new.tenant_id, new.created_by); end if;
    perform private.m17_campus_write_guard(new.tenant_id, new.created_by, new.campus_id);
  end if;
  return new;
end $$;
create trigger inventory_locations_campus_guard before insert on public.inventory_locations for each row execute function private.m17_guard_location_campus();

-- Stock movements and receipts: whoever records (and whoever approves) must be allowed at the location's campus.
create function private.m17_guard_txn_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_campus uuid;
begin
  if new.location_id is null then return new; end if;
  select campus_id into v_campus from public.inventory_locations where tenant_id = new.tenant_id and id = new.location_id;
  perform private.m17_campus_write_guard(new.tenant_id, new.recorded_by, v_campus);
  if new.approved_by is not null then perform private.m17_campus_write_guard(new.tenant_id, new.approved_by, v_campus); end if;
  return new;
end $$;
create trigger inventory_transactions_campus_guard before insert on public.inventory_transactions for each row execute function private.m17_guard_txn_campus();

-- A transfer touches two locations: the person must be allowed at both.
create function private.m17_guard_transfer_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_from uuid; v_to uuid;
begin
  select campus_id into v_from from public.inventory_locations where tenant_id = new.tenant_id and id = new.from_location_id;
  select campus_id into v_to from public.inventory_locations where tenant_id = new.tenant_id and id = new.to_location_id;
  perform private.m17_campus_write_guard(new.tenant_id, new.transferred_by, v_from);
  perform private.m17_campus_write_guard(new.tenant_id, new.transferred_by, v_to);
  return new;
end $$;
create trigger inventory_transfers_campus_guard before insert on public.inventory_transfers for each row execute function private.m17_guard_transfer_campus();

create function private.m17_guard_indent_campus() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.campus_id is null then new.campus_id := private.m17_default_campus(new.tenant_id, new.requested_by); end if;
    perform private.m17_campus_write_guard(new.tenant_id, new.requested_by, new.campus_id);
  elsif new.approved_by is not null and new.approved_by is distinct from old.approved_by then
    perform private.m17_campus_write_guard(new.tenant_id, new.approved_by, new.campus_id);
  end if;
  return new;
end $$;
create trigger purchase_indents_campus_guard before insert or update on public.purchase_indents for each row execute function private.m17_guard_indent_campus();

-- An order created from an indent takes the indent's campus, and may not contradict it.
create function private.m17_guard_po_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ind uuid;
begin
  if tg_op = 'INSERT' then
    if new.indent_id is not null then
      select campus_id into v_ind from public.purchase_indents where tenant_id = new.tenant_id and id = new.indent_id;
      if new.campus_id is null then new.campus_id := v_ind;
      elsif v_ind is not null and new.campus_id <> v_ind then raise exception 'campus_mismatch: the order and its indent are for different campuses' using errcode = '22023'; end if;
    end if;
    if new.campus_id is null then new.campus_id := private.m17_default_campus(new.tenant_id, new.created_by); end if;
    perform private.m17_campus_write_guard(new.tenant_id, new.created_by, new.campus_id);
  elsif new.approved_by is not null and new.approved_by is distinct from old.approved_by then
    perform private.m17_campus_write_guard(new.tenant_id, new.approved_by, new.campus_id);
  end if;
  return new;
end $$;
create trigger purchase_orders_campus_guard before insert or update on public.purchase_orders for each row execute function private.m17_guard_po_campus();

-- An asset bought on an order belongs to the order's campus; one entered by hand takes the creator's single campus.
create function private.m17_guard_asset_campus() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.campus_id is null and new.purchase_order_id is not null then
      select campus_id into new.campus_id from public.purchase_orders where tenant_id = new.tenant_id and id = new.purchase_order_id;
    end if;
    if new.campus_id is null then new.campus_id := private.m17_default_campus(new.tenant_id, new.created_by); end if;
    perform private.m17_campus_write_guard(new.tenant_id, new.created_by, new.campus_id);
  end if;
  return new;
end $$;
create trigger fixed_assets_campus_guard before insert on public.fixed_assets for each row execute function private.m17_guard_asset_campus();

revoke all on function private.m17_guard_location_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_location_campus() to service_role;
revoke all on function private.m17_guard_txn_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_txn_campus() to service_role;
revoke all on function private.m17_guard_transfer_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_transfer_campus() to service_role;
revoke all on function private.m17_guard_indent_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_indent_campus() to service_role;
revoke all on function private.m17_guard_po_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_po_campus() to service_role;
revoke all on function private.m17_guard_asset_campus() from public, anon, authenticated;
grant execute on function private.m17_guard_asset_campus() to service_role;

-- ---------------------------------------------------------------------------
-- Assigning a campus (a school manager decision, audited)
-- ---------------------------------------------------------------------------
create function public.m17_campus_set_v1(p_tenant uuid, p_actor uuid, p_kind text, p_id uuid, p_campus uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_table text; v_old uuid; v_n int;
begin
  v_table := case p_kind when 'location' then 'inventory_locations' when 'indent' then 'purchase_indents' when 'purchase_order' then 'purchase_orders' when 'asset' then 'fixed_assets' end;
  if v_table is null then raise exception 'invalid_kind' using errcode = '22023'; end if;
  if not private.mc_can_admin(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_campus is not null and not private.mc_campus_open_locked(p_tenant, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  execute format('select campus_id from public.%I where tenant_id = $1 and id = $2 for update', v_table) into v_old using p_tenant, p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found' using errcode = 'P0404'; end if;
  if p_kind = 'indent' and exists (select 1 from public.purchase_indents where tenant_id = p_tenant and id = p_id and status not in ('draft', 'pending_approval')) then
    raise exception 'an indent that has been decided cannot change campus' using errcode = 'P0409';
  end if;
  if p_kind = 'purchase_order' and exists (select 1 from public.purchase_orders where tenant_id = p_tenant and id = p_id and status not in ('draft', 'pending_approval')) then
    raise exception 'an order that has been approved cannot change campus' using errcode = 'P0409';
  end if;
  execute format('update public.%I set campus_id = $3 where tenant_id = $1 and id = $2', v_table) using p_tenant, p_id, p_campus;
  perform private.audit(p_tenant, 'inventory.campus_set', p_kind, p_id::text, jsonb_build_object('from', v_old, 'to', p_campus), p_actor, 'principal');
  return jsonb_build_object('id', p_id, 'kind', p_kind, 'campus_id', p_campus, 'previous_campus_id', v_old);
end $$;
revoke all on function public.m17_campus_set_v1(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.m17_campus_set_v1(uuid, uuid, text, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Reads: the ids this user may see, for the API to filter its lists with
-- ---------------------------------------------------------------------------
create function public.m17_campus_visible_ids_v1(p_tenant uuid, p_actor uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_table text; v_ids jsonb;
begin
  v_table := case p_kind when 'location' then 'inventory_locations' when 'indent' then 'purchase_indents' when 'purchase_order' then 'purchase_orders' when 'asset' then 'fixed_assets' end;
  if v_table is null then raise exception 'invalid_kind' using errcode = '22023'; end if;
  execute format('select coalesce(jsonb_agg(id), ''[]''::jsonb) from public.%I where tenant_id = $1 and private.campus_allows_user($1, $2, campus_id)', v_table) into v_ids using p_tenant, p_actor;
  return v_ids;
end $$;
revoke all on function public.m17_campus_visible_ids_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.m17_campus_visible_ids_v1(uuid, uuid, text) to service_role;

-- Direct client access (never the service layer, which uses the service role): the same rule as a restrictive policy.
do $$ declare t text; begin
  foreach t in array array['inventory_locations', 'purchase_indents', 'purchase_orders', 'fixed_assets'] loop
    execute format('create policy %I on public.%I as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id))', t || '_campus_scope', t);
  end loop;
end $$;
