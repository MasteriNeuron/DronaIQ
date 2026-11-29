-- DronaIQ Phase 1B Backend / 20261129000031
-- Human-in-the-Loop Campus Operations:
--   A. Gate & Visitor Management + Child-Safe Early Pickup
--   B. Inventory Management (Consumables, Stock Ledger & Physical Verification)
--   C. Fixed Assets, Custody Handovers & Maintenance/Disposal Lifecycle
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Composite foreign keys scope cross-table links to the same tenant_id.
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * Clients (authenticated) are strictly SELECT-only; all writes go through service_role.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * SECURITY DEFINER functions pin SET search_path = '' and grant execute strictly to service_role.

-- ===========================================================================
-- A. Campus Gate, Visitor Logs & Child-Safe Early Pickup
-- ===========================================================================

create table public.gate_visitors (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  pass_no           text not null,
  visitor_name      text not null,
  phone             text not null,
  visitor_type      text not null check (visitor_type in ('parent', 'vendor', 'guest', 'interview_candidate', 'government_official', 'maintenance')),
  id_proof_type     text not null check (id_proof_type in ('driving_license', 'pan', 'voter_id', 'passport', 'school_id', 'other')),
  id_proof_last4    text check (id_proof_last4 is null or char_length(id_proof_last4) <= 4),
  purpose           text not null,
  host_staff_id     uuid,
  vehicle_no        text,
  badge_no          text,
  photo_storage_key text check (photo_storage_key is null or (photo_storage_key !~* '^(https?://|data:|/)' and photo_storage_key !~ '\.\.')),
  status            text not null default 'pending_host_approval' check (status in ('pending_host_approval', 'checked_in', 'checked_out', 'denied')),
  approved_by       uuid,
  denial_reason     text,
  checked_in_at     timestamptz,
  checked_out_at    timestamptz,
  logged_by         uuid not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint gate_visitors_name_not_blank check (length(btrim(visitor_name)) > 0),
  constraint gate_visitors_phone_not_blank check (length(btrim(phone)) > 0),
  constraint gate_visitors_purpose_not_blank check (length(btrim(purpose)) > 0),
  constraint gate_visitors_pass_no_not_blank check (length(btrim(pass_no)) > 0),
  constraint gate_visitors_pass_no_unique unique (tenant_id, pass_no),
  constraint gate_visitors_checkout_after_checkin check (checked_out_at is null or checked_in_at is null or checked_out_at >= checked_in_at),
  foreign key (tenant_id, host_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index gate_visitors_tenant_status_idx
  on public.gate_visitors (tenant_id, status, created_at desc);

alter table public.gate_visitors enable row level security;
alter table public.gate_visitors force  row level security;

revoke all on public.gate_visitors from public, anon, authenticated, service_role;
grant select (
  id, tenant_id, pass_no, visitor_name, phone, visitor_type, id_proof_type, id_proof_last4,
  purpose, host_staff_id, vehicle_no, badge_no, photo_storage_key, status, approved_by,
  denial_reason, checked_in_at, checked_out_at, logged_by, created_at, updated_at
) on public.gate_visitors to authenticated;
grant select, insert, update, delete on public.gate_visitors to service_role;

create policy gate_visitors_select_admin on public.gate_visitors
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy gate_visitors_select_host on public.gate_visitors
  for select to authenticated
  using (
    host_staff_id is not null
    and exists (
      select 1 from public.staff_profiles sp
       where sp.tenant_id = gate_visitors.tenant_id
         and sp.id = gate_visitors.host_staff_id
         and sp.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------

create table public.student_gate_passes (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  pass_no             text not null,
  student_id          uuid not null,
  guardian_id         uuid,
  pickup_person_name  text not null,
  pickup_person_phone text not null,
  relationship        text not null,
  reason              text not null,
  verification_method text not null check (verification_method in ('parent_phone_confirmed', 'otp_verified', 'guardian_in_person', 'written_note_verified')),
  otp_hash            text,
  status              text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'exited', 'cancelled', 'denied')),
  approved_by         uuid,
  approved_at         timestamptz,
  exited_at           timestamptz,
  gate_officer_id     uuid,
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint student_gate_passes_pass_no_not_blank check (length(btrim(pass_no)) > 0),
  constraint student_gate_passes_pickup_name_not_blank check (length(btrim(pickup_person_name)) > 0),
  constraint student_gate_passes_reason_not_blank check (length(btrim(reason)) > 0),
  constraint student_gate_passes_pass_no_unique unique (tenant_id, pass_no),
  constraint student_gate_passes_exited_requires_approval check (status <> 'exited' or (approved_by is not null and approved_at is not null and exited_at is not null)),
  foreign key (tenant_id, student_id)  references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete set null
);

create index student_gate_passes_tenant_student_idx
  on public.student_gate_passes (tenant_id, student_id, status, created_at desc);

alter table public.student_gate_passes enable row level security;
alter table public.student_gate_passes force  row level security;

revoke all on public.student_gate_passes from public, anon, authenticated, service_role;
-- otp_hash is never exposed to clients
grant select (
  id, tenant_id, pass_no, student_id, guardian_id, pickup_person_name, pickup_person_phone,
  relationship, reason, verification_method, status, approved_by, approved_at, exited_at,
  gate_officer_id, created_by, created_at, updated_at
) on public.student_gate_passes to authenticated;
grant select, insert, update, delete on public.student_gate_passes to service_role;

create policy student_gate_passes_select_admin on public.student_gate_passes
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy student_gate_passes_select_parent on public.student_gate_passes
  for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));

create policy student_gate_passes_select_teacher on public.student_gate_passes
  for select to authenticated
  using (private.teaches_student(tenant_id, student_id));

create policy student_gate_passes_select_student on public.student_gate_passes
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['student'])
    and exists (
      select 1 from public.students s
       where s.tenant_id = student_gate_passes.tenant_id
         and s.id = student_gate_passes.student_id
         and s.user_id = (select auth.uid())
    )
  );

-- ===========================================================================
-- B. Inventory Management (Consumables, Stock Ledger & Physical Verification)
-- ===========================================================================

create table public.inventory_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  item_code        text not null,
  name             text not null,
  category         text not null check (category in ('stationery', 'lab_consumable', 'sports', 'cleaning', 'medical', 'uniform', 'books', 'maintenance', 'other')),
  unit             text not null default 'pcs' check (unit in ('pcs', 'box', 'ream', 'kg', 'liter', 'pack', 'set')),
  current_qty      numeric(12,2) not null default 0 check (current_qty >= 0),
  reorder_level    numeric(12,2) not null default 0 check (reorder_level >= 0),
  unit_cost_paise  bigint not null default 0 check (unit_cost_paise >= 0),
  storage_location text,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint inventory_items_code_not_blank check (length(btrim(item_code)) > 0),
  constraint inventory_items_name_not_blank check (length(btrim(name)) > 0),
  constraint inventory_items_tenant_id_id unique (tenant_id, id),
  constraint inventory_items_code_unique unique (tenant_id, item_code)
);

create index inventory_items_tenant_category_idx
  on public.inventory_items (tenant_id, category, is_active);

alter table public.inventory_items enable row level security;
alter table public.inventory_items force  row level security;

revoke all on public.inventory_items from public, anon, authenticated, service_role;
grant select on public.inventory_items to authenticated;
grant select, insert, update, delete on public.inventory_items to service_role;

create policy inventory_items_select_staff on public.inventory_items
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------

create table public.inventory_transactions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  item_id             uuid not null,
  txn_type            text not null check (txn_type in ('stock_in', 'issue', 'return_to_store', 'adjustment_in', 'adjustment_out', 'damaged_writeoff')),
  quantity            numeric(12,2) not null check (quantity > 0),
  qty_before          numeric(12,2) not null check (qty_before >= 0),
  qty_after           numeric(12,2) not null check (qty_after >= 0),
  department_name     text,
  issued_to_staff_id  uuid,
  reference_no        text,
  notes               text,
  recorded_by         uuid not null,
  approved_by         uuid,
  created_at          timestamptz not null default now(),
  constraint inventory_transactions_approval_required check (
    txn_type not in ('adjustment_in', 'adjustment_out', 'damaged_writeoff') or approved_by is not null
  ),
  foreign key (tenant_id, item_id)            references public.inventory_items (tenant_id, id) on delete restrict,
  foreign key (tenant_id, issued_to_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index inventory_transactions_item_idx
  on public.inventory_transactions (tenant_id, item_id, created_at desc);

alter table public.inventory_transactions enable row level security;
alter table public.inventory_transactions force  row level security;

revoke all on public.inventory_transactions from public, anon, authenticated, service_role;
grant select on public.inventory_transactions to authenticated;
grant select, insert, update, delete on public.inventory_transactions to service_role;

create policy inventory_transactions_select_staff on public.inventory_transactions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------

create table public.inventory_stock_audits (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  item_id      uuid not null,
  system_qty   numeric(12,2) not null check (system_qty >= 0),
  physical_qty numeric(12,2) not null check (physical_qty >= 0),
  variance_qty numeric(12,2) not null,
  reason       text,
  status       text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected')),
  counted_by   uuid not null,
  approved_by  uuid,
  approved_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint inventory_stock_audits_variance_exact check (variance_qty = physical_qty - system_qty),
  foreign key (tenant_id, item_id) references public.inventory_items (tenant_id, id) on delete restrict
);

create index inventory_stock_audits_tenant_status_idx
  on public.inventory_stock_audits (tenant_id, status, created_at desc);

alter table public.inventory_stock_audits enable row level security;
alter table public.inventory_stock_audits force  row level security;

revoke all on public.inventory_stock_audits from public, anon, authenticated, service_role;
grant select on public.inventory_stock_audits to authenticated;
grant select, insert, update, delete on public.inventory_stock_audits to service_role;

create policy inventory_stock_audits_select_staff on public.inventory_stock_audits
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------
-- Atomic Inventory Movement RPC
-- ---------------------------------------------------------------------------

create function public.record_inventory_movement(
  p_tenant_id          uuid,
  p_item_id            uuid,
  p_txn_type           text,
  p_quantity           numeric,
  p_department_name    text,
  p_issued_to_staff_id uuid,
  p_reference_no       text,
  p_notes              text,
  p_recorded_by        uuid,
  p_approved_by        uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qty_before numeric(12,2);
  v_qty_after  numeric(12,2);
  v_txn_id     uuid;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be strictly positive' using errcode = '22023';
  end if;

  if p_txn_type not in ('stock_in', 'issue', 'return_to_store', 'adjustment_in', 'adjustment_out', 'damaged_writeoff') then
    raise exception 'Invalid inventory transaction type: %', p_txn_type using errcode = '22023';
  end if;

  if p_txn_type in ('adjustment_in', 'adjustment_out', 'damaged_writeoff') and p_approved_by is null then
    raise exception 'Principal/manager approval is required for %', p_txn_type using errcode = 'P0403';
  end if;

  select current_qty
    into v_qty_before
    from public.inventory_items
   where tenant_id = p_tenant_id
     and id = p_item_id
     for update;

  if not found then
    raise exception 'Inventory item not found' using errcode = 'P0404';
  end if;

  if p_txn_type in ('stock_in', 'return_to_store', 'adjustment_in') then
    v_qty_after := v_qty_before + p_quantity;
  else
    if v_qty_before < p_quantity then
      raise exception 'Insufficient stock: available %, requested %', v_qty_before, p_quantity using errcode = 'P0409';
    end if;
    v_qty_after := v_qty_before - p_quantity;
  end if;

  update public.inventory_items
     set current_qty = v_qty_after,
         updated_at  = now()
   where tenant_id = p_tenant_id
     and id = p_item_id;

  insert into public.inventory_transactions (
    tenant_id, item_id, txn_type, quantity, qty_before, qty_after,
    department_name, issued_to_staff_id, reference_no, notes, recorded_by, approved_by
  ) values (
    p_tenant_id, p_item_id, p_txn_type, p_quantity, v_qty_before, v_qty_after,
    p_department_name, p_issued_to_staff_id, p_reference_no, p_notes, p_recorded_by, p_approved_by
  ) returning id into v_txn_id;

  insert into public.dpdp_audit_logs (
    tenant_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_tenant_id, p_recorded_by, 'inventory.movement.recorded', 'inventory_transactions', v_txn_id::text,
    jsonb_build_object('item_id', p_item_id, 'txn_type', p_txn_type, 'quantity', p_quantity, 'qty_before', v_qty_before, 'qty_after', v_qty_after)
  );

  return jsonb_build_object(
    'transaction_id', v_txn_id,
    'item_id', p_item_id,
    'txn_type', p_txn_type,
    'quantity', p_quantity,
    'qty_before', v_qty_before,
    'qty_after', v_qty_after
  );
end;
$$;
revoke all on function public.record_inventory_movement(uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_inventory_movement(uuid, uuid, text, numeric, text, uuid, text, text, uuid, uuid) to service_role;

-- ===========================================================================
-- C. Fixed Assets, Custody Handovers & Maintenance/Disposal Lifecycle
-- ===========================================================================

create table public.fixed_assets (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  asset_tag             text not null,
  name                  text not null,
  category              text not null check (category in ('it_hardware', 'furniture', 'lab_equipment', 'av_smartboard', 'electrical', 'sports_equipment', 'building_fixture', 'other')),
  serial_no             text,
  brand_model           text,
  purchase_date         date,
  purchase_cost_paise   bigint not null default 0 check (purchase_cost_paise >= 0),
  depreciation_rate_bps integer not null default 1500 check (depreciation_rate_bps between 0 and 10000),
  warranty_expires_on   date,
  amc_expires_on        date,
  location_label        text not null,
  custodian_staff_id    uuid,
  condition             text not null default 'good' check (condition in ('new', 'good', 'fair', 'needs_repair', 'damaged', 'disposed')),
  status                text not null default 'active' check (status in ('active', 'under_maintenance', 'disposal_pending', 'disposed', 'missing')),
  disposal_approved_by  uuid,
  disposal_reason       text,
  disposed_at           timestamptz,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint fixed_assets_tag_not_blank check (length(btrim(asset_tag)) > 0),
  constraint fixed_assets_name_not_blank check (length(btrim(name)) > 0),
  constraint fixed_assets_location_not_blank check (length(btrim(location_label)) > 0),
  constraint fixed_assets_tenant_id_id unique (tenant_id, id),
  constraint fixed_assets_tag_unique unique (tenant_id, asset_tag),
  constraint fixed_assets_disposal_requires_approval check (status <> 'disposed' or (disposal_approved_by is not null and disposal_reason is not null and disposed_at is not null)),
  foreign key (tenant_id, custodian_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index fixed_assets_tenant_status_idx
  on public.fixed_assets (tenant_id, status, category);

alter table public.fixed_assets enable row level security;
alter table public.fixed_assets force  row level security;

revoke all on public.fixed_assets from public, anon, authenticated, service_role;
grant select on public.fixed_assets to authenticated;
grant select, insert, update, delete on public.fixed_assets to service_role;

create policy fixed_assets_select_staff on public.fixed_assets
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------

create table public.asset_custody_logs (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  asset_id                 uuid not null,
  from_location            text,
  to_location              text not null,
  from_staff_id            uuid,
  to_staff_id              uuid,
  handover_note            text,
  transferred_by           uuid not null,
  acknowledged_by_staff_id uuid,
  acknowledged_at          timestamptz,
  created_at               timestamptz not null default now(),
  constraint asset_custody_logs_to_loc_not_blank check (length(btrim(to_location)) > 0),
  foreign key (tenant_id, asset_id)                 references public.fixed_assets (tenant_id, id) on delete cascade,
  foreign key (tenant_id, from_staff_id)            references public.staff_profiles (tenant_id, id) on delete set null,
  foreign key (tenant_id, to_staff_id)              references public.staff_profiles (tenant_id, id) on delete set null,
  foreign key (tenant_id, acknowledged_by_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index asset_custody_logs_asset_idx
  on public.asset_custody_logs (tenant_id, asset_id, created_at desc);

alter table public.asset_custody_logs enable row level security;
alter table public.asset_custody_logs force  row level security;

revoke all on public.asset_custody_logs from public, anon, authenticated, service_role;
grant select on public.asset_custody_logs to authenticated;
grant select, insert, update, delete on public.asset_custody_logs to service_role;

create policy asset_custody_logs_select_staff on public.asset_custody_logs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));

-- ---------------------------------------------------------------------------

create table public.asset_maintenance_logs (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  asset_id               uuid not null,
  maintenance_type       text not null check (maintenance_type in ('preventive', 'repair', 'amc_service', 'calibration')),
  vendor_name            text,
  cost_paise             bigint not null default 0 check (cost_paise >= 0),
  reported_on            date not null default current_date,
  completed_on           date,
  status                 text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'cancelled')),
  notes                  text,
  attachment_storage_key text check (attachment_storage_key is null or (attachment_storage_key !~* '^(https?://|data:|/)' and attachment_storage_key !~ '\.\.')),
  logged_by              uuid not null,
  created_at             timestamptz not null default now(),
  constraint asset_maintenance_dates_order check (completed_on is null or completed_on >= reported_on),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id) on delete cascade
);

create index asset_maintenance_logs_asset_idx
  on public.asset_maintenance_logs (tenant_id, asset_id, status, created_at desc);

alter table public.asset_maintenance_logs enable row level security;
alter table public.asset_maintenance_logs force  row level security;

revoke all on public.asset_maintenance_logs from public, anon, authenticated, service_role;
grant select on public.asset_maintenance_logs to authenticated;
grant select, insert, update, delete on public.asset_maintenance_logs to service_role;

create policy asset_maintenance_logs_select_staff on public.asset_maintenance_logs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher', 'trustee']));
