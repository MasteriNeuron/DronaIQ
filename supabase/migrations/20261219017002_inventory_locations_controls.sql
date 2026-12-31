-- DronaIQ Module 17 / 017002: inventory locations, per-location stock, atomic transfers, reconciliation and DB-enforced maker-checker.
--
-- Additive on top of migration 031 (inventory_items, inventory_transactions, inventory_stock_audits, record_inventory_movement).
-- 031 is not edited. `inventory_items.current_qty` stays the item total and is kept equal to the sum of its per-location quantities
-- by ONE movement path (private.inv_apply_movement); record_inventory_movement keeps its signature and error codes and now delegates to it.
-- No campus column: the campus dimension belongs to Module 28.

-- ---------------------------------------------------------------------------
-- Locations and per-location stock
-- ---------------------------------------------------------------------------
create table public.inventory_locations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null,
  name        text not null,
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  constraint inventory_locations_code check (code ~ '^[A-Za-z0-9._-]{1,30}$'),
  constraint inventory_locations_name check (length(btrim(name)) between 1 and 120),
  constraint inventory_locations_default_active check (not is_default or is_active),
  constraint inventory_locations_tenant_code unique (tenant_id, code),
  constraint inventory_locations_tenant_id_id unique (tenant_id, id)
);
create unique index inventory_locations_one_default on public.inventory_locations (tenant_id) where is_default;

create table public.inventory_stock_levels (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  item_id      uuid not null,
  location_id  uuid not null,
  qty          numeric(12,2) not null default 0 check (qty >= 0),
  opening_qty  numeric(12,2) not null default 0 check (opening_qty >= 0),
  updated_at   timestamptz not null default now(),
  constraint inventory_stock_levels_unique unique (tenant_id, item_id, location_id),
  foreign key (tenant_id, item_id) references public.inventory_items (tenant_id, id) on delete restrict,
  foreign key (tenant_id, location_id) references public.inventory_locations (tenant_id, id) on delete restrict
);
create index inventory_stock_levels_item_idx on public.inventory_stock_levels (tenant_id, item_id);

alter table public.inventory_transactions add column location_id uuid;
alter table public.inventory_transactions
  add constraint inventory_transactions_location_fk foreign key (tenant_id, location_id) references public.inventory_locations (tenant_id, id) on delete restrict;
-- (tenant_id, id) key so later modules (GRN stock marker) can reference a movement with a composite foreign key
alter table public.inventory_transactions add constraint inventory_transactions_tenant_id_id unique (tenant_id, id);

create table public.inventory_transfers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  item_id          uuid not null,
  from_location_id uuid not null,
  to_location_id   uuid not null,
  quantity         numeric(12,2) not null check (quantity > 0),
  reference_no     text,
  notes            text,
  transferred_by   uuid not null,
  created_at       timestamptz not null default now(),
  constraint inventory_transfers_distinct check (from_location_id <> to_location_id),
  foreign key (tenant_id, item_id) references public.inventory_items (tenant_id, id) on delete restrict,
  foreign key (tenant_id, from_location_id) references public.inventory_locations (tenant_id, id) on delete restrict,
  foreign key (tenant_id, to_location_id) references public.inventory_locations (tenant_id, id) on delete restrict
);
create index inventory_transfers_item_idx on public.inventory_transfers (tenant_id, item_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Maker-checker: two distinct people for any adjustment
-- ---------------------------------------------------------------------------
-- NOT VALID: rows written before this migration (where one principal recorded and approved) stay readable; every new or updated row is checked.
alter table public.inventory_transactions
  add constraint inventory_transactions_maker_checker check (approved_by is null or approved_by <> recorded_by) not valid;
alter table public.inventory_stock_audits
  add constraint inventory_stock_audits_maker_checker check (approved_by is null or approved_by <> counted_by) not valid;

create table public.inventory_adjustment_requests (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  item_id        uuid not null,
  location_id    uuid,
  txn_type       text not null check (txn_type in ('adjustment_in', 'adjustment_out', 'damaged_writeoff')),
  quantity       numeric(12,2) not null check (quantity > 0),
  reason         text not null,
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by   uuid not null,
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text,
  transaction_id uuid,
  created_at     timestamptz not null default now(),
  constraint inventory_adjustment_reason check (length(btrim(reason)) >= 5),
  constraint inventory_adjustment_two_people check (decided_by is null or decided_by <> requested_by),
  constraint inventory_adjustment_decided check ((status = 'pending') = (decided_by is null)),
  constraint inventory_adjustment_tx check ((status = 'approved') = (transaction_id is not null)),
  foreign key (tenant_id, item_id) references public.inventory_items (tenant_id, id) on delete restrict,
  foreign key (tenant_id, location_id) references public.inventory_locations (tenant_id, id) on delete restrict,
  foreign key (tenant_id, transaction_id) references public.inventory_transactions (tenant_id, id) on delete restrict
);
create index inventory_adjustment_requests_idx on public.inventory_adjustment_requests (tenant_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS: same audience as the 031 inventory tables, SELECT only for clients; writes go through the service-role functions below.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['inventory_locations', 'inventory_stock_levels', 'inventory_transfers', 'inventory_adjustment_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']))$p$, t || '_select_staff', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Default location: backfill and lazy creation
-- ---------------------------------------------------------------------------
create function private.inv_default_location(p_tenant_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from public.inventory_locations where tenant_id = p_tenant_id and is_default;
  if v_id is null then
    insert into public.inventory_locations (tenant_id, code, name, is_default) values (p_tenant_id, 'MAIN', 'Main store', true) on conflict do nothing;
    select id into v_id from public.inventory_locations where tenant_id = p_tenant_id and is_default;
    if v_id is null then
      -- a school that already uses the code MAIN for a non-default location: take the next free code
      insert into public.inventory_locations (tenant_id, code, name, is_default) values (p_tenant_id, 'MAIN-DEFAULT', 'Main store', true) on conflict do nothing;
      select id into v_id from public.inventory_locations where tenant_id = p_tenant_id and is_default;
    end if;
  end if;
  return v_id;
end $$;
revoke all on function private.inv_default_location(uuid) from public, anon, authenticated;

-- Safe backfill: every school that already holds stock gets a default location carrying its current quantities. Totals are unchanged.
insert into public.inventory_locations (tenant_id, code, name, is_default)
select distinct tenant_id, 'MAIN', 'Main store', true from public.inventory_items on conflict do nothing;
insert into public.inventory_stock_levels (tenant_id, item_id, location_id, qty, opening_qty)
select i.tenant_id, i.id, l.id, i.current_qty, i.current_qty
  from public.inventory_items i join public.inventory_locations l on l.tenant_id = i.tenant_id and l.is_default
 where i.current_qty > 0
on conflict do nothing;

-- A new item created with opening stock (031's createItem allows it) gets its quantity placed in the default location.
create function private.inv_opening_level()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.current_qty > 0 then
    insert into public.inventory_stock_levels (tenant_id, item_id, location_id, qty, opening_qty)
    values (new.tenant_id, new.id, private.inv_default_location(new.tenant_id), new.current_qty, new.current_qty) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger inventory_items_opening_level after insert on public.inventory_items for each row execute function private.inv_opening_level();
revoke all on function private.inv_opening_level() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The single movement path
-- ---------------------------------------------------------------------------
create function private.inv_apply_movement(
  p_tenant_id uuid, p_item_id uuid, p_txn_type text, p_quantity numeric, p_location_id uuid, p_department_name text, p_issued_to_staff_id uuid,
  p_reference_no text, p_notes text, p_recorded_by uuid, p_approved_by uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_before numeric(12,2); v_after numeric(12,2); v_txn uuid; v_loc uuid := p_location_id; v_lvl numeric(12,2); v_inflow boolean;
begin
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be strictly positive' using errcode = '22023'; end if;
  if p_txn_type not in ('stock_in', 'issue', 'return_to_store', 'adjustment_in', 'adjustment_out', 'damaged_writeoff') then raise exception 'Invalid inventory transaction type: %', p_txn_type using errcode = '22023'; end if;
  if p_txn_type in ('adjustment_in', 'adjustment_out', 'damaged_writeoff') then
    if p_approved_by is null then raise exception 'Principal/manager approval is required for %', p_txn_type using errcode = 'P0403'; end if;
    if p_approved_by = p_recorded_by then raise exception 'An adjustment needs two different people: the approver cannot be the person who recorded it' using errcode = 'P0403'; end if;
  end if;
  v_inflow := p_txn_type in ('stock_in', 'return_to_store', 'adjustment_in');

  -- every path locks the item first, then its location rows: one lock order, no deadlock, concurrent movements of one item queue here
  select current_qty into v_before from public.inventory_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;

  if v_loc is not null then
    if not exists (select 1 from public.inventory_locations where tenant_id = p_tenant_id and id = v_loc and is_active) then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
  elsif v_inflow then
    v_loc := private.inv_default_location(p_tenant_id);
  end if;

  if not v_inflow and v_before < p_quantity then raise exception 'Insufficient stock: available %, requested %', v_before, p_quantity using errcode = 'P0409'; end if;

  if v_loc is null then
    -- outflow without a named location: take it from the default location when that holds enough, else the single location that does
    select l.location_id into v_loc from public.inventory_stock_levels l join public.inventory_locations x on x.tenant_id = l.tenant_id and x.id = l.location_id
     where l.tenant_id = p_tenant_id and l.item_id = p_item_id and l.qty >= p_quantity order by x.is_default desc, l.qty desc limit 1;
    if v_loc is null then raise exception 'Insufficient stock in any single location (total available %): choose a location or transfer stock first', v_before using errcode = 'P0409'; end if;
  end if;

  insert into public.inventory_stock_levels (tenant_id, item_id, location_id, qty, opening_qty) values (p_tenant_id, p_item_id, v_loc, 0, 0) on conflict do nothing;
  select qty into v_lvl from public.inventory_stock_levels where tenant_id = p_tenant_id and item_id = p_item_id and location_id = v_loc for update;
  if not v_inflow and v_lvl < p_quantity then raise exception 'Insufficient stock at this location: available %, requested %', v_lvl, p_quantity using errcode = 'P0409'; end if;

  v_after := case when v_inflow then v_before + p_quantity else v_before - p_quantity end;
  update public.inventory_stock_levels set qty = case when v_inflow then qty + p_quantity else qty - p_quantity end, updated_at = now()
   where tenant_id = p_tenant_id and item_id = p_item_id and location_id = v_loc;
  update public.inventory_items set current_qty = v_after, updated_at = now() where tenant_id = p_tenant_id and id = p_item_id;
  insert into public.inventory_transactions (tenant_id, item_id, txn_type, quantity, qty_before, qty_after, department_name, issued_to_staff_id, reference_no, notes, recorded_by, approved_by, location_id)
  values (p_tenant_id, p_item_id, p_txn_type, p_quantity, v_before, v_after, p_department_name, p_issued_to_staff_id, p_reference_no, p_notes, p_recorded_by, p_approved_by, v_loc) returning id into v_txn;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_recorded_by, 'inventory.movement.recorded', 'inventory_transactions', v_txn::text,
          jsonb_build_object('item_id', p_item_id, 'txn_type', p_txn_type, 'quantity', p_quantity, 'qty_before', v_before, 'qty_after', v_after, 'location_id', v_loc));
  return jsonb_build_object('transaction_id', v_txn, 'item_id', p_item_id, 'txn_type', p_txn_type, 'quantity', p_quantity, 'qty_before', v_before, 'qty_after', v_after, 'location_id', v_loc);
end $$;
revoke all on function private.inv_apply_movement(uuid, uuid, text, numeric, uuid, text, uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- Same signature, same error codes as 031; now delegates to the single movement path (default / best-fit location).
create or replace function public.record_inventory_movement(
  p_tenant_id uuid, p_item_id uuid, p_txn_type text, p_quantity numeric, p_department_name text, p_issued_to_staff_id uuid, p_reference_no text, p_notes text, p_recorded_by uuid, p_approved_by uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return private.inv_apply_movement(p_tenant_id, p_item_id, p_txn_type, p_quantity, null, p_department_name, p_issued_to_staff_id, p_reference_no, p_notes, p_recorded_by, p_approved_by);
end $$;
revoke all on function public.record_inventory_movement(uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_inventory_movement(uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) to service_role;

create function public.inventory_record_movement_at(
  p_tenant_id uuid, p_item_id uuid, p_location_id uuid, p_txn_type text, p_quantity numeric, p_department_name text, p_issued_to_staff_id uuid, p_reference_no text, p_notes text, p_recorded_by uuid, p_approved_by uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return private.inv_apply_movement(p_tenant_id, p_item_id, p_txn_type, p_quantity, p_location_id, p_department_name, p_issued_to_staff_id, p_reference_no, p_notes, p_recorded_by, p_approved_by);
end $$;
revoke all on function public.inventory_record_movement_at(uuid, uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.inventory_record_movement_at(uuid, uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Locations
-- ---------------------------------------------------------------------------
create function public.inventory_location_save_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_data->>'id', '')::uuid; v_row jsonb; v_make_default boolean := coalesce((p_data->>'is_default')::boolean, false);
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  if v_id is null then
    if v_make_default then update public.inventory_locations set is_default = false where tenant_id = p_tenant_id and is_default; end if;
    begin
      insert into public.inventory_locations (tenant_id, code, name, is_default, created_by)
      values (p_tenant_id, btrim(p_data->>'code'), btrim(p_data->>'name'), v_make_default, p_actor) returning to_jsonb(inventory_locations.*) into v_row;
    exception when unique_violation then raise exception 'a location with this code already exists' using errcode = 'P0409'; end;
  else
    if not exists (select 1 from public.inventory_locations where tenant_id = p_tenant_id and id = v_id) then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
    if p_data ? 'is_active' and not (p_data->>'is_active')::boolean then
      if exists (select 1 from public.inventory_locations where tenant_id = p_tenant_id and id = v_id and is_default) then raise exception 'the default location cannot be deactivated' using errcode = 'P0409'; end if;
      if exists (select 1 from public.inventory_stock_levels where tenant_id = p_tenant_id and location_id = v_id and qty > 0) then raise exception 'a location that still holds stock cannot be deactivated' using errcode = 'P0409'; end if;
    end if;
    if v_make_default then update public.inventory_locations set is_default = false where tenant_id = p_tenant_id and is_default and id <> v_id; end if;
    update public.inventory_locations set name = coalesce(nullif(btrim(p_data->>'name'), ''), name), is_active = coalesce((p_data->>'is_active')::boolean, is_active),
           is_default = case when v_make_default then true else is_default end
     where tenant_id = p_tenant_id and id = v_id returning to_jsonb(inventory_locations.*) into v_row;
  end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, 'inventory.location.saved', 'inventory_locations', v_row->>'id', jsonb_build_object('code', v_row->'code', 'is_default', v_row->'is_default'));
  return v_row;
end $$;

create function public.inventory_locations_list_v1(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.is_default desc, x.code) from public.inventory_locations x where x.tenant_id = p_tenant_id), '[]'::jsonb));
$$;

create function public.inventory_stock_levels_v1(p_tenant_id uuid, p_item_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'item_code', i.item_code, 'item_name', i.name, 'location_id', l.location_id, 'location_code', x.code, 'qty', l.qty) order by i.item_code, x.code)
    from public.inventory_stock_levels l join public.inventory_items i on i.tenant_id = l.tenant_id and i.id = l.item_id join public.inventory_locations x on x.tenant_id = l.tenant_id and x.id = l.location_id
   where l.tenant_id = p_tenant_id and (p_item_id is null or l.item_id = p_item_id)), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Atomic transfer
-- ---------------------------------------------------------------------------
create function public.inventory_transfer_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_item uuid := (p_data->>'item_id')::uuid; v_from uuid := (p_data->>'from_location_id')::uuid; v_to uuid := (p_data->>'to_location_id')::uuid; v_qty numeric := (p_data->>'quantity')::numeric;
  v_total numeric(12,2); v_from_qty numeric(12,2); v_to_qty numeric(12,2); v_id uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff']);
  if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be strictly positive' using errcode = '22023'; end if;
  if v_from = v_to then raise exception 'the source and destination locations must differ' using errcode = '22023'; end if;
  select current_qty into v_total from public.inventory_items where tenant_id = p_tenant_id and id = v_item for update;
  if not found then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;
  if (select count(*) from public.inventory_locations where tenant_id = p_tenant_id and id in (v_from, v_to) and is_active) <> 2 then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
  insert into public.inventory_stock_levels (tenant_id, item_id, location_id, qty, opening_qty) values (p_tenant_id, v_item, v_to, 0, 0) on conflict do nothing;
  select qty into v_from_qty from public.inventory_stock_levels where tenant_id = p_tenant_id and item_id = v_item and location_id = v_from for update;
  if v_from_qty is null or v_from_qty < v_qty then raise exception 'Insufficient stock at the source location: available %, requested %', coalesce(v_from_qty, 0), v_qty using errcode = 'P0409'; end if;
  select qty into v_to_qty from public.inventory_stock_levels where tenant_id = p_tenant_id and item_id = v_item and location_id = v_to for update;
  update public.inventory_stock_levels set qty = qty - v_qty, updated_at = now() where tenant_id = p_tenant_id and item_id = v_item and location_id = v_from;
  update public.inventory_stock_levels set qty = qty + v_qty, updated_at = now() where tenant_id = p_tenant_id and item_id = v_item and location_id = v_to;
  insert into public.inventory_transfers (tenant_id, item_id, from_location_id, to_location_id, quantity, reference_no, notes, transferred_by)
  values (p_tenant_id, v_item, v_from, v_to, v_qty, nullif(btrim(p_data->>'reference_no'), ''), nullif(btrim(p_data->>'notes'), ''), p_actor) returning id into v_id;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, 'inventory.transfer.recorded', 'inventory_transfers', v_id::text, jsonb_build_object('item_id', v_item, 'from', v_from, 'to', v_to, 'quantity', v_qty));
  return jsonb_build_object('transfer_id', v_id, 'item_id', v_item, 'quantity', v_qty, 'from_location_id', v_from, 'to_location_id', v_to, 'item_total', v_total,
                            'from_qty_after', v_from_qty - v_qty, 'to_qty_after', v_to_qty + v_qty);
end $$;

create function public.inventory_transfers_list_v1(p_tenant_id uuid, p_item_id uuid, p_limit integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select t.id, t.item_id, t.from_location_id, t.to_location_id, t.quantity, t.reference_no, t.notes, t.transferred_by, t.created_at
      from public.inventory_transfers t where t.tenant_id = p_tenant_id and (p_item_id is null or t.item_id = p_item_id) order by t.created_at desc, t.id limit greatest(least(coalesce(p_limit, 50), 200), 1)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Adjustments: request (maker) and decision (checker, a different principal)
-- ---------------------------------------------------------------------------
create function public.inventory_adjustment_request_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'admin_staff', 'accountant']);
  if not exists (select 1 from public.inventory_items where tenant_id = p_tenant_id and id = (p_data->>'item_id')::uuid) then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;
  if nullif(p_data->>'location_id', '') is not null and not exists (select 1 from public.inventory_locations where tenant_id = p_tenant_id and id = (p_data->>'location_id')::uuid and is_active) then
    raise exception 'Inventory location not found' using errcode = 'P0404';
  end if;
  insert into public.inventory_adjustment_requests (tenant_id, item_id, location_id, txn_type, quantity, reason, requested_by)
  values (p_tenant_id, (p_data->>'item_id')::uuid, nullif(p_data->>'location_id', '')::uuid, p_data->>'txn_type', (p_data->>'quantity')::numeric, btrim(p_data->>'reason'), p_actor)
  returning to_jsonb(inventory_adjustment_requests.*) into v_row;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, 'inventory.adjustment.requested', 'inventory_adjustment_requests', v_row->>'id', jsonb_build_object('item_id', v_row->'item_id', 'txn_type', v_row->'txn_type', 'quantity', v_row->'quantity'));
  return v_row;
end $$;

create function public.inventory_adjustment_decide_v1(p_tenant_id uuid, p_actor uuid, p_request_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r public.inventory_adjustment_requests%rowtype; v_move jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  select * into r from public.inventory_adjustment_requests where id = p_request_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'adjustment request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'adjustment request is already %', r.status using errcode = 'P0409'; end if;
  if r.requested_by = p_actor then raise exception 'The person who requested an adjustment cannot decide it' using errcode = 'P0403'; end if;
  if p_decision = 'reject' then
    if length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'a rejection needs a reason' using errcode = '22023'; end if;
    update public.inventory_adjustment_requests set status = 'rejected', decided_by = p_actor, decided_at = now(), decision_note = btrim(p_note) where id = r.id;
  else
    v_move := private.inv_apply_movement(p_tenant_id, r.item_id, r.txn_type, r.quantity, r.location_id, null, null, 'ADJ-' || left(r.id::text, 8), r.reason, r.requested_by, p_actor);
    update public.inventory_adjustment_requests set status = 'approved', decided_by = p_actor, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), ''), transaction_id = (v_move->>'transaction_id')::uuid where id = r.id;
  end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, 'inventory.adjustment.' || case when p_decision = 'approve' then 'approved' else 'rejected' end, 'inventory_adjustment_requests', r.id::text, jsonb_build_object('requested_by', r.requested_by));
  return (select to_jsonb(x) from public.inventory_adjustment_requests x where x.id = r.id) || jsonb_build_object('movement', coalesce(v_move, 'null'::jsonb));
end $$;

create function public.inventory_adjustments_list_v1(p_tenant_id uuid, p_status text, p_limit integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select * from public.inventory_adjustment_requests r where r.tenant_id = p_tenant_id and (p_status is null or r.status = p_status) order by r.created_at desc, r.id limit greatest(least(coalesce(p_limit, 50), 200), 1)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Reconciliation: item total = sum of its locations; each location = opening + movements + transfers
-- ---------------------------------------------------------------------------
create function public.inventory_reconcile_v1(p_tenant_id uuid, p_item_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_items jsonb; v_locs jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('item_id', x.id, 'item_code', x.item_code, 'item_total', x.current_qty, 'sum_of_locations', x.lvl)), '[]'::jsonb) into v_items from (
    select i.id, i.item_code, i.current_qty, coalesce((select sum(l.qty) from public.inventory_stock_levels l where l.tenant_id = i.tenant_id and l.item_id = i.id), 0) as lvl
      from public.inventory_items i where i.tenant_id = p_tenant_id and (p_item_id is null or i.id = p_item_id)) x where x.current_qty <> x.lvl;
  select coalesce(jsonb_agg(jsonb_build_object('item_id', y.item_id, 'location_id', y.location_id, 'recorded_qty', y.qty, 'expected_qty', y.expected)), '[]'::jsonb) into v_locs from (
    select l.item_id, l.location_id, l.qty,
           l.opening_qty
           + coalesce((select sum(case when t.txn_type in ('stock_in', 'return_to_store', 'adjustment_in') then t.quantity else -t.quantity end) from public.inventory_transactions t
                        where t.tenant_id = l.tenant_id and t.item_id = l.item_id and t.location_id = l.location_id), 0)
           + coalesce((select sum(tr.quantity) from public.inventory_transfers tr where tr.tenant_id = l.tenant_id and tr.item_id = l.item_id and tr.to_location_id = l.location_id), 0)
           - coalesce((select sum(tr.quantity) from public.inventory_transfers tr where tr.tenant_id = l.tenant_id and tr.item_id = l.item_id and tr.from_location_id = l.location_id), 0) as expected
      from public.inventory_stock_levels l where l.tenant_id = p_tenant_id and (p_item_id is null or l.item_id = p_item_id)) y where y.qty <> y.expected;
  return jsonb_build_object('ok', jsonb_array_length(v_items) = 0 and jsonb_array_length(v_locs) = 0, 'item_mismatches', v_items, 'location_mismatches', v_locs);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'inventory_location_save_v1(uuid, uuid, jsonb)', 'inventory_locations_list_v1(uuid)', 'inventory_stock_levels_v1(uuid, uuid)', 'inventory_transfer_v1(uuid, uuid, jsonb)',
    'inventory_transfers_list_v1(uuid, uuid, integer)', 'inventory_adjustment_request_v1(uuid, uuid, jsonb)', 'inventory_adjustment_decide_v1(uuid, uuid, uuid, text, text)',
    'inventory_adjustments_list_v1(uuid, text, integer)', 'inventory_reconcile_v1(uuid, uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Static copies of what the loops above did, so the migration source guard and a reader can see each one. Same end state.
alter table public.inventory_locations enable row level security;
alter table public.inventory_locations force row level security;
revoke all on public.inventory_locations from public, anon, authenticated, service_role;
grant select on public.inventory_locations to authenticated;
grant select, insert, update, delete on public.inventory_locations to service_role;
alter table public.inventory_stock_levels enable row level security;
alter table public.inventory_stock_levels force row level security;
revoke all on public.inventory_stock_levels from public, anon, authenticated, service_role;
grant select on public.inventory_stock_levels to authenticated;
grant select, insert, update, delete on public.inventory_stock_levels to service_role;
alter table public.inventory_transfers enable row level security;
alter table public.inventory_transfers force row level security;
revoke all on public.inventory_transfers from public, anon, authenticated, service_role;
grant select on public.inventory_transfers to authenticated;
grant select, insert, update, delete on public.inventory_transfers to service_role;
alter table public.inventory_adjustment_requests enable row level security;
alter table public.inventory_adjustment_requests force row level security;
revoke all on public.inventory_adjustment_requests from public, anon, authenticated, service_role;
grant select on public.inventory_adjustment_requests to authenticated;
grant select, insert, update, delete on public.inventory_adjustment_requests to service_role;
revoke all on function public.inventory_location_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.inventory_location_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.inventory_locations_list_v1(uuid) from public, anon, authenticated;
grant execute on function public.inventory_locations_list_v1(uuid) to service_role;
revoke all on function public.inventory_stock_levels_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.inventory_stock_levels_v1(uuid, uuid) to service_role;
revoke all on function public.inventory_transfer_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.inventory_transfer_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.inventory_transfers_list_v1(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.inventory_transfers_list_v1(uuid, uuid, integer) to service_role;
revoke all on function public.inventory_adjustment_request_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.inventory_adjustment_request_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.inventory_adjustment_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.inventory_adjustment_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.inventory_adjustments_list_v1(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.inventory_adjustments_list_v1(uuid, text, integer) to service_role;
revoke all on function public.inventory_reconcile_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.inventory_reconcile_v1(uuid, uuid) to service_role;
