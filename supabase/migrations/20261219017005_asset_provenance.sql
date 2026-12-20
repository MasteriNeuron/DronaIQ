-- DronaIQ Module 17 / 017005: asset provenance and idempotent capitalisation from accepted goods.
--
-- Fixed assets may now record where they came from: vendor, purchase order, goods-receipt line and vendor invoice. All four are optional,
-- so every existing asset and the existing asset APIs keep working. Depreciation maths is untouched.
-- A consistency trigger refuses a combination that does not hang together (a receipt line of one order with another order's vendor, an
-- invoice of a different order, and so on). Capitalisation creates one asset per accepted unit, exactly once per unit.

alter table public.fixed_assets
  add column vendor_id uuid,
  add column purchase_order_id uuid,
  add column goods_receipt_line_id uuid,
  add column vendor_invoice_id uuid;
alter table public.fixed_assets
  add constraint fixed_assets_vendor_fk foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id) on delete restrict,
  add constraint fixed_assets_po_fk foreign key (tenant_id, purchase_order_id) references public.purchase_orders (tenant_id, id) on delete restrict,
  add constraint fixed_assets_grn_line_fk foreign key (tenant_id, goods_receipt_line_id) references public.goods_receipt_lines (tenant_id, id) on delete restrict,
  add constraint fixed_assets_invoice_fk foreign key (tenant_id, vendor_invoice_id) references public.vendor_invoices (tenant_id, id) on delete restrict;
create index fixed_assets_po_idx on public.fixed_assets (tenant_id, purchase_order_id) where purchase_order_id is not null;
create index fixed_assets_vendor_idx on public.fixed_assets (tenant_id, vendor_id) where vendor_id is not null;

create function private.fixed_assets_provenance_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_line_po uuid; v_po_vendor uuid; v_inv public.vendor_invoices%rowtype;
begin
  if new.goods_receipt_line_id is not null then
    select n.po_id into v_line_po from public.goods_receipt_lines g join public.goods_receipt_notes n on n.tenant_id = g.tenant_id and n.id = g.grn_id
     where g.tenant_id = new.tenant_id and g.id = new.goods_receipt_line_id;
    if new.purchase_order_id is not null and new.purchase_order_id <> v_line_po then raise exception 'the receipt line belongs to a different purchase order' using errcode = '23514'; end if;
    new.purchase_order_id := v_line_po;
  end if;
  if new.purchase_order_id is not null then
    select vendor_id into v_po_vendor from public.purchase_orders where tenant_id = new.tenant_id and id = new.purchase_order_id;
    if new.vendor_id is not null and new.vendor_id <> v_po_vendor then raise exception 'the vendor is not the vendor of the purchase order' using errcode = '23514'; end if;
    new.vendor_id := v_po_vendor;
  end if;
  if new.vendor_invoice_id is not null then
    select * into v_inv from public.vendor_invoices where tenant_id = new.tenant_id and id = new.vendor_invoice_id;
    if new.vendor_id is not null and new.vendor_id <> v_inv.vendor_id then raise exception 'the invoice belongs to a different vendor' using errcode = '23514'; end if;
    if new.purchase_order_id is not null and v_inv.po_id is distinct from new.purchase_order_id then raise exception 'the invoice belongs to a different purchase order' using errcode = '23514'; end if;
    if new.vendor_id is null then new.vendor_id := v_inv.vendor_id; end if;
    if new.purchase_order_id is null then new.purchase_order_id := v_inv.po_id; end if;
  end if;
  return new;
end $$;
revoke all on function private.fixed_assets_provenance_check() from public, anon, authenticated;
create trigger fixed_assets_provenance before insert or update of vendor_id, purchase_order_id, goods_receipt_line_id, vendor_invoice_id on public.fixed_assets
  for each row execute function private.fixed_assets_provenance_check();

create table public.asset_capitalizations (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  goods_receipt_line_id uuid not null,
  unit_seq              integer not null check (unit_seq >= 1),
  asset_id              uuid not null,
  created_by            uuid not null,
  created_at            timestamptz not null default now(),
  constraint asset_capitalizations_unit_unique unique (tenant_id, goods_receipt_line_id, unit_seq),
  constraint asset_capitalizations_asset_unique unique (tenant_id, asset_id),
  foreign key (tenant_id, goods_receipt_line_id) references public.goods_receipt_lines (tenant_id, id) on delete restrict,
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id) on delete restrict
);
alter table public.asset_capitalizations enable row level security;
alter table public.asset_capitalizations force row level security;
revoke all on public.asset_capitalizations from public, anon, authenticated, service_role;
grant select on public.asset_capitalizations to authenticated;
grant select, insert, update, delete on public.asset_capitalizations to service_role;
create policy asset_capitalizations_select_staff on public.asset_capitalizations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create function public.fin_asset_capitalize_grn_line_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  g public.goods_receipt_lines%rowtype; n public.goods_receipt_notes%rowtype; pl public.purchase_order_lines%rowtype; po public.purchase_orders%rowtype;
  v_units integer; v_seq integer; v_created integer := 0; v_existing integer; v_asset uuid; v_tag text; v_assets jsonb := '[]'::jsonb; v_inv uuid := nullif(p_data->>'vendor_invoice_id', '')::uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  -- the receipt line row is the serialisation point: concurrent or repeated requests queue here and then find the units already made
  select * into g from public.goods_receipt_lines where id = (p_data->>'goods_receipt_line_id')::uuid and tenant_id = p_tenant_id for update;
  if not found then raise exception 'receipt line not found' using errcode = 'P0404'; end if;
  select * into n from public.goods_receipt_notes where id = g.grn_id and tenant_id = p_tenant_id;
  select * into pl from public.purchase_order_lines where id = g.po_line_id and tenant_id = p_tenant_id;
  select * into po from public.purchase_orders where id = pl.po_id and tenant_id = p_tenant_id;
  v_units := floor(g.accepted_qty)::integer;
  if v_units < 1 then raise exception 'nothing was accepted on this receipt line, so there is nothing to capitalise' using errcode = '22023'; end if;
  if v_units > 500 then raise exception 'a single receipt line can capitalise at most 500 units' using errcode = '22023'; end if;
  if v_inv is not null and not exists (select 1 from public.vendor_invoices where tenant_id = p_tenant_id and id = v_inv and po_id = po.id) then
    raise exception 'the invoice does not belong to this purchase order' using errcode = '23514';
  end if;
  select count(*) into v_existing from public.asset_capitalizations where tenant_id = p_tenant_id and goods_receipt_line_id = g.id;
  for v_seq in 1..v_units loop
    if exists (select 1 from public.asset_capitalizations where tenant_id = p_tenant_id and goods_receipt_line_id = g.id and unit_seq = v_seq) then continue; end if;
    v_tag := 'AST-' || replace(n.grn_no, '/', '-') || '-L' || pl.line_no || '-U' || v_seq;
    insert into public.fixed_assets (tenant_id, asset_tag, name, category, purchase_date, purchase_cost_paise, depreciation_rate_bps, location_label, condition, status, created_by,
                                     vendor_id, purchase_order_id, goods_receipt_line_id, vendor_invoice_id, custodian_staff_id)
    values (p_tenant_id, v_tag, coalesce(nullif(btrim(p_data->>'name'), ''), pl.item_name), p_data->>'category', n.received_on, pl.unit_price_paise,
            coalesce((p_data->>'depreciation_rate_bps')::integer, 1500), p_data->>'location_label', coalesce(nullif(p_data->>'condition', ''), 'new'), 'active', p_actor,
            po.vendor_id, po.id, g.id, v_inv, nullif(p_data->>'custodian_staff_id', '')::uuid)
    returning id into v_asset;
    insert into public.asset_capitalizations (tenant_id, goods_receipt_line_id, unit_seq, asset_id, created_by) values (p_tenant_id, g.id, v_seq, v_asset, p_actor);
    v_created := v_created + 1;
    v_assets := v_assets || jsonb_build_array(jsonb_build_object('asset_id', v_asset, 'asset_tag', v_tag, 'unit_seq', v_seq));
  end loop;
  if v_created > 0 then
    perform private.audit(p_tenant_id, 'assets.capitalized_from_grn', 'goods_receipt_line', g.id::text, jsonb_build_object('grn_no', n.grn_no, 'po_no', po.po_no, 'created', v_created, 'unit_cost_paise', pl.unit_price_paise), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  end if;
  return jsonb_build_object('goods_receipt_line_id', g.id, 'accepted_units', v_units, 'created', v_created, 'already_capitalized', v_existing, 'assets', v_assets, 'unit_cost_paise', pl.unit_price_paise);
end $$;
revoke all on function public.fin_asset_capitalize_grn_line_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_asset_capitalize_grn_line_v1(uuid, uuid, jsonb) to service_role;
