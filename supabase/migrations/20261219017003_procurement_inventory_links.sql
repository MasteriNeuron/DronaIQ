-- DronaIQ Module 17 / 017003: procurement -> inventory link.
--
-- * Indent and PO lines may point at an existing inventory item (nullable: unlinked lines stay valid, e.g. services or one-off purchases).
-- * A GRN line with accepted goods and a linked item creates exactly ONE stock-in movement, in the same transaction as the receipt.
--   The GRN result reports every line as `stocked` or `not_stocked` with a reason, so nothing is silently skipped.
-- * Shared (tenant_id, id) keys are added only when no unique key on exactly (tenant_id, id) exists yet, under a distinct name,
--   so the order in which this and Module 16's migrations are merged does not matter.

alter table public.purchase_indent_lines add column inventory_item_id uuid;
alter table public.purchase_order_lines  add column inventory_item_id uuid;
alter table public.purchase_indent_lines
  add constraint purchase_indent_lines_inventory_item_fk foreign key (tenant_id, inventory_item_id) references public.inventory_items (tenant_id, id) on delete restrict;
alter table public.purchase_order_lines
  add constraint purchase_order_lines_inventory_item_fk foreign key (tenant_id, inventory_item_id) references public.inventory_items (tenant_id, id) on delete restrict;
create index purchase_order_lines_item_idx on public.purchase_order_lines (tenant_id, inventory_item_id) where inventory_item_id is not null;

-- Guarded (tenant_id, id) key on goods_receipt_lines
do $$
begin
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.goods_receipt_lines'::regclass and c.contype in ('u', 'p')
       and (select array_agg(a.attname::text order by a.attname::text) from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) = array['id', 'tenant_id']
  ) then
    alter table public.goods_receipt_lines add constraint goods_receipt_lines_m17_tenant_id_id_key unique (tenant_id, id);
  end if;
end $$;

alter table public.goods_receipt_lines
  add column inventory_transaction_id uuid,
  add column stocked_at timestamptz,
  add column stock_status text not null default 'not_stocked',
  add column stock_reason text;
alter table public.goods_receipt_lines
  add constraint goods_receipt_lines_stock_status check (stock_status in ('stocked', 'not_stocked')),
  add constraint goods_receipt_lines_stock_consistent check ((stock_status = 'stocked') = (inventory_transaction_id is not null)),
  add constraint goods_receipt_lines_stock_fk foreign key (tenant_id, inventory_transaction_id) references public.inventory_transactions (tenant_id, id) on delete restrict;
-- a stock movement belongs to at most one receipt line: this is what makes stock-in exactly-once
create unique index goods_receipt_lines_txn_unique on public.goods_receipt_lines (tenant_id, inventory_transaction_id) where inventory_transaction_id is not null;

-- ---------------------------------------------------------------------------
-- Indent and PO creation: carry the item link
-- ---------------------------------------------------------------------------
create or replace function public.fin_indent_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_no text; l jsonb; v_n integer := 0; v_total bigint := 0; v_lt bigint; bl public.budget_lines%rowtype; v_check text := 'no_budget_linked'; v_bl uuid := nullif(p_data->>'budget_line_id', '')::uuid; v_item uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'an indent needs at least one item' using errcode = '22023'; end if;
  select coalesce(sum(round((x->>'quantity')::numeric * (x->>'estimated_unit_price_paise')::bigint)), 0)::bigint into v_total from jsonb_array_elements(p_data->'lines') x;
  if v_bl is not null then
    select * into bl from public.budget_lines where id = v_bl and tenant_id = p_tenant_id;
    if not found then raise exception 'budget line not found' using errcode = 'P0404'; end if;
    v_check := case when v_total <= bl.available_paise then 'within_budget' else 'shortfall_requires_approval' end;
  end if;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_item := nullif(l->>'inventory_item_id', '')::uuid;
    if v_item is not null and not exists (select 1 from public.inventory_items where tenant_id = p_tenant_id and id = v_item) then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;
  end loop;
  v_no := private.fin_next_no(p_tenant_id, (p_data->>'financial_year_id')::uuid, 'IND', 'purchase_indents');
  insert into public.purchase_indents (tenant_id, financial_year_id, indent_no, department_name, budget_line_id, purpose, estimated_total_paise, budget_check_status, requested_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, v_no, p_data->>'department_name', v_bl, p_data->>'purpose', v_total, v_check, p_actor) returning id into v_id;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_n := v_n + 1; v_lt := round((l->>'quantity')::numeric * (l->>'estimated_unit_price_paise')::bigint)::bigint;
    insert into public.purchase_indent_lines (tenant_id, indent_id, line_no, item_name, item_code, quantity, unit, estimated_unit_price_paise, line_total_paise, inventory_item_id)
    values (p_tenant_id, v_id, v_n, l->>'item_name', nullif(l->>'item_code', ''), (l->>'quantity')::numeric, coalesce(l->>'unit', 'pcs'), (l->>'estimated_unit_price_paise')::bigint, v_lt, nullif(l->>'inventory_item_id', '')::uuid);
  end loop;
  perform private.audit(p_tenant_id, 'procurement.indent_created', 'purchase_indent', v_id::text, jsonb_build_object('indent_no', v_no, 'total_paise', v_total, 'budget_check', v_check), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(i) from public.purchase_indents i where i.id = v_id);
end $$;
revoke all on function public.fin_indent_create(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_indent_create(uuid, uuid, jsonb) to service_role;

create or replace function public.fin_po_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_no text; l jsonb; v_n integer := 0; v_sub bigint := 0; v_tax bigint := 0; v_lt bigint; v_ind public.purchase_indents%rowtype; v_ind_id uuid := nullif(p_data->>'indent_id', '')::uuid; v_bl uuid := nullif(p_data->>'budget_line_id', '')::uuid; v_item uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a purchase order needs at least one line' using errcode = '22023'; end if;
  if not exists (select 1 from public.vendors where tenant_id = p_tenant_id and id = (p_data->>'vendor_id')::uuid) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  if v_ind_id is not null then
    select * into v_ind from public.purchase_indents where id = v_ind_id and tenant_id = p_tenant_id for update;
    if not found then raise exception 'indent not found' using errcode = 'P0404'; end if;
    if v_ind.status <> 'approved' then raise exception 'indent is %, only an approved indent can become an order', v_ind.status using errcode = 'P0409'; end if;
    v_bl := coalesce(v_bl, v_ind.budget_line_id);
  end if;
  if v_bl is not null and not exists (select 1 from public.budget_lines where id = v_bl and tenant_id = p_tenant_id) then raise exception 'budget line not found' using errcode = 'P0404'; end if;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_item := nullif(l->>'inventory_item_id', '')::uuid;
    if v_item is not null and not exists (select 1 from public.inventory_items where tenant_id = p_tenant_id and id = v_item) then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;
  end loop;
  select coalesce(sum(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint)), 0)::bigint,
         coalesce(sum(round(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint) * coalesce((x->>'tax_rate_bps')::numeric, 0) / 10000)), 0)::bigint into v_sub, v_tax from jsonb_array_elements(p_data->'lines') x;
  if v_sub + v_tax <= 0 then raise exception 'order total must be positive' using errcode = '22023'; end if;
  v_no := private.fin_next_no(p_tenant_id, (p_data->>'financial_year_id')::uuid, 'PO', 'purchase_orders');
  insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, budget_line_id, subtotal_paise, tax_paise, total_paise, expected_delivery_on, created_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, v_no, v_ind_id, (p_data->>'vendor_id')::uuid, v_bl, v_sub, v_tax, v_sub + v_tax, nullif(p_data->>'expected_delivery_on', '')::date, p_actor) returning id into v_id;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_n := v_n + 1; v_lt := round((l->>'ordered_qty')::numeric * (l->>'unit_price_paise')::bigint)::bigint;
    v_item := nullif(l->>'inventory_item_id', '')::uuid;
    -- no explicit link: inherit it from the indent line carrying the same item code, when there is exactly one
    if v_item is null and v_ind_id is not null and nullif(l->>'item_code', '') is not null then
      select (array_agg(il.inventory_item_id))[1] into v_item from public.purchase_indent_lines il
       where il.tenant_id = p_tenant_id and il.indent_id = v_ind_id and il.item_code = l->>'item_code' and il.inventory_item_id is not null
       having count(distinct il.inventory_item_id) = 1;
    end if;
    insert into public.purchase_order_lines (tenant_id, po_id, line_no, item_name, item_code, ordered_qty, unit, unit_price_paise, tax_rate_bps, line_total_paise, inventory_item_id)
    values (p_tenant_id, v_id, v_n, l->>'item_name', nullif(l->>'item_code', ''), (l->>'ordered_qty')::numeric, coalesce(l->>'unit', 'pcs'), (l->>'unit_price_paise')::bigint, coalesce((l->>'tax_rate_bps')::integer, 0), v_lt, v_item);
  end loop;
  if v_ind_id is not null then update public.purchase_indents set status = 'converted_to_po', updated_at = now() where id = v_ind_id; end if;
  perform private.audit(p_tenant_id, 'procurement.po_created', 'purchase_order', v_id::text, jsonb_build_object('po_no', v_no, 'total_paise', v_sub + v_tax), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_po_get(p_tenant_id, v_id);
end $$;
revoke all on function public.fin_po_create(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_po_create(uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- GRN with exactly-once stock-in
-- ---------------------------------------------------------------------------
create or replace function public.fin_grn_record(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  po public.purchase_orders%rowtype; v_grn uuid; v_no text; l jsonb; pl public.purchase_order_lines%rowtype; v_gl uuid; v_move jsonb; v_acc_line numeric;
  v_rej numeric := 0; v_rec numeric := 0; v_acc numeric := 0; v_open integer; v_status text; v_report jsonb := '[]'::jsonb;
  v_key text := nullif(btrim(p_data->>'idempotency_key'), ''); v_old public.goods_receipt_notes%rowtype; v_loc uuid := nullif(p_data->>'location_id', '')::uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  select * into po from public.purchase_orders where id = (p_data->>'po_id')::uuid and tenant_id = p_tenant_id for update;
  if not found then raise exception 'purchase order not found' using errcode = 'P0404'; end if;
  if v_key is not null then
    select * into v_old from public.goods_receipt_notes where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then
      if v_old.po_id <> po.id then raise exception 'this idempotency key belongs to a receipt for another order' using errcode = 'P0409'; end if;
      select coalesce(sum(received_qty), 0), coalesce(sum(rejected_qty), 0), coalesce(sum(accepted_qty), 0) into v_rec, v_rej, v_acc
        from public.goods_receipt_lines where tenant_id = p_tenant_id and grn_id = v_old.id;
      select coalesce(jsonb_agg(jsonb_build_object('po_line_id', g.po_line_id, 'accepted_qty', g.accepted_qty, 'stock_status', g.stock_status, 'stock_reason', g.stock_reason, 'inventory_transaction_id', g.inventory_transaction_id) order by g.id), '[]'::jsonb)
        into v_report from public.goods_receipt_lines g where g.tenant_id = p_tenant_id and g.grn_id = v_old.id;
      return jsonb_build_object('grn_id', v_old.id, 'grn_no', v_old.grn_no, 'po_status', po.status, 'received_qty', v_rec, 'rejected_qty', v_rej, 'accepted_qty', v_acc, 'stock_report', v_report, 'replayed', true);
    end if;
  end if;
  if po.status not in ('approved', 'partially_received') then raise exception 'purchase order is %, goods can only be received against an approved order', po.status using errcode = 'P0409'; end if;
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a receipt needs at least one line' using errcode = '22023'; end if;
  if v_loc is not null and not exists (select 1 from public.inventory_locations where tenant_id = p_tenant_id and id = v_loc and is_active) then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
  v_no := private.fin_next_no(p_tenant_id, po.financial_year_id, 'GRN', 'goods_receipt_notes');
  insert into public.goods_receipt_notes (tenant_id, grn_no, po_id, received_on, delivery_challan_no, notes, received_by, idempotency_key)
  values (p_tenant_id, v_no, po.id, (p_data->>'received_on')::date, nullif(p_data->>'delivery_challan_no', ''), nullif(p_data->>'notes', ''), p_actor, v_key) returning id into v_grn;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    select * into pl from public.purchase_order_lines where id = (l->>'po_line_id')::uuid and tenant_id = p_tenant_id and po_id = po.id for update;
    if not found then raise exception 'receipt line does not belong to this order' using errcode = '22023'; end if;
    v_acc_line := (l->>'accepted_qty')::numeric;
    if pl.accepted_qty + v_acc_line > pl.ordered_qty then raise exception 'cannot receive more than was ordered for %', pl.item_name using errcode = '22023'; end if;
    insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty, rejected_qty, rejection_reason)
    values (p_tenant_id, v_grn, pl.id, (l->>'received_qty')::numeric, v_acc_line, coalesce((l->>'rejected_qty')::numeric, 0), nullif(l->>'rejection_reason', '')) returning id into v_gl;
    update public.purchase_order_lines set received_qty = received_qty + (l->>'received_qty')::numeric, accepted_qty = accepted_qty + v_acc_line where id = pl.id;
    v_rej := v_rej + coalesce((l->>'rejected_qty')::numeric, 0); v_rec := v_rec + (l->>'received_qty')::numeric; v_acc := v_acc + v_acc_line;
    if pl.inventory_item_id is not null and v_acc_line > 0 then
      -- same transaction as the receipt: the stock movement and the GRN line are both written or both rolled back
      v_move := private.inv_apply_movement(p_tenant_id, pl.inventory_item_id, 'stock_in', v_acc_line, v_loc, null, null, v_no, 'Goods receipt ' || v_no || ' against ' || po.po_no, p_actor, null);
      update public.goods_receipt_lines set inventory_transaction_id = (v_move->>'transaction_id')::uuid, stocked_at = now(), stock_status = 'stocked' where id = v_gl;
      v_report := v_report || jsonb_build_array(jsonb_build_object('po_line_id', pl.id, 'goods_receipt_line_id', v_gl, 'accepted_qty', v_acc_line, 'stock_status', 'stocked', 'inventory_item_id', pl.inventory_item_id, 'inventory_transaction_id', v_move->>'transaction_id', 'location_id', v_move->>'location_id'));
    else
      update public.goods_receipt_lines set stock_reason = case when pl.inventory_item_id is null then 'no_inventory_item_linked' else 'nothing_accepted' end where id = v_gl;
      v_report := v_report || jsonb_build_array(jsonb_build_object('po_line_id', pl.id, 'goods_receipt_line_id', v_gl, 'accepted_qty', v_acc_line, 'stock_status', 'not_stocked', 'stock_reason', case when pl.inventory_item_id is null then 'no_inventory_item_linked' else 'nothing_accepted' end));
    end if;
  end loop;
  select count(*) into v_open from public.purchase_order_lines where tenant_id = p_tenant_id and po_id = po.id and accepted_qty < ordered_qty;
  update public.purchase_orders set status = case when v_open = 0 then 'fully_received' else 'partially_received' end, updated_at = now() where id = po.id returning status into v_status;
  update public.goods_receipt_notes set inspection_status = case when v_rec > 0 and v_rej >= v_rec then 'rejected' when v_rej > 0 then 'partial_reject' else 'passed' end where id = v_grn;
  perform private.audit(p_tenant_id, 'procurement.grn_recorded', 'goods_receipt_note', v_grn::text, jsonb_build_object('grn_no', v_no, 'po_no', po.po_no, 'received', v_rec, 'accepted', v_acc, 'rejected', v_rej), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('grn_id', v_grn, 'grn_no', v_no, 'po_status', v_status, 'received_qty', v_rec, 'rejected_qty', v_rej, 'accepted_qty', v_acc, 'stock_report', v_report, 'replayed', false);
end $$;
revoke all on function public.fin_grn_record(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_grn_record(uuid, uuid, jsonb) to service_role;
