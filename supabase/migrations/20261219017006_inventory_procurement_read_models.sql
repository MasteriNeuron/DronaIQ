-- Module 17 completion: read models for the inventory and procurement screens.
-- Additive only: four read functions, no table or constraint changes. Every function is SECURITY DEFINER with an empty search_path,
-- tenant-scoped by its first argument, and granted to service_role only (the API checks the caller's permission before calling).

-- ---------------------------------------------------------------------------
-- Goods receipt history with accepted / rejected quantities per line, so a rejected delivery and its replacement can be seen side by side.
-- ---------------------------------------------------------------------------
create function public.proc_grns_list_v1(p_tenant_id uuid, p_po_id uuid, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.goods_receipt_notes g where g.tenant_id = p_tenant_id and (p_po_id is null or g.po_id = p_po_id)),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id) from (
      select g.id, g.grn_no, g.po_id, po.po_no, v.name as vendor_name, g.received_on, g.delivery_challan_no, g.inspection_status, g.notes, g.received_by, g.created_at,
             (select coalesce(jsonb_agg(jsonb_build_object(
                'id', l.id, 'po_line_id', l.po_line_id, 'line_no', pl.line_no, 'item_name', pl.item_name, 'item_code', pl.item_code, 'unit', pl.unit,
                'received_qty', l.received_qty, 'accepted_qty', l.accepted_qty, 'rejected_qty', l.rejected_qty, 'rejection_reason', l.rejection_reason,
                'stock_status', l.stock_status, 'stock_reason', l.stock_reason, 'stocked_at', l.stocked_at, 'inventory_item_id', pl.inventory_item_id,
                'capitalized_units', (select count(*) from public.asset_capitalizations c where c.tenant_id = l.tenant_id and c.goods_receipt_line_id = l.id)
              ) order by pl.line_no), '[]'::jsonb)
                from public.goods_receipt_lines l join public.purchase_order_lines pl on pl.tenant_id = l.tenant_id and pl.id = l.po_line_id
               where l.tenant_id = g.tenant_id and l.grn_id = g.id) as lines
        from public.goods_receipt_notes g
        join public.purchase_orders po on po.tenant_id = g.tenant_id and po.id = g.po_id
        join public.vendors v on v.tenant_id = po.tenant_id and v.id = po.vendor_id
       where g.tenant_id = p_tenant_id and (p_po_id is null or g.po_id = p_po_id)
       order by g.created_at desc, g.id
       limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Audit trail: who did what, when. Reads the audit table, limited to inventory, procurement and asset actions, and only for office roles.
-- Returns user ids and roles, never contact details or a hashed address.
-- ---------------------------------------------------------------------------
create function public.proc_audit_trail_v1(p_tenant_id uuid, p_actor uuid, p_scope text, p_resource_id text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_scope text := coalesce(nullif(btrim(p_scope), ''), 'all'); v_total bigint; v_items jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if v_scope not in ('all', 'inventory', 'procurement', 'assets') then raise exception 'scope must be all, inventory, procurement or assets' using errcode = '22023'; end if;
  select count(*) into v_total from public.dpdp_audit_logs a
   where a.tenant_id = p_tenant_id and (a.action like 'inventory.%' or a.action like 'procurement.%' or a.action like 'assets.%')
     and (v_scope = 'all' or a.action like v_scope || '.%') and (p_resource_id is null or a.resource_id = p_resource_id);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb) into v_items from (
    select a.id, a.action, a.resource_type, a.resource_id, a.actor_user_id, a.actor_role, a.metadata, a.created_at
      from public.dpdp_audit_logs a
     where a.tenant_id = p_tenant_id and (a.action like 'inventory.%' or a.action like 'procurement.%' or a.action like 'assets.%')
       and (v_scope = 'all' or a.action like v_scope || '.%') and (p_resource_id is null or a.resource_id = p_resource_id)
     order by a.created_at desc, a.id
     limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

-- ---------------------------------------------------------------------------
-- Receipt lines that still have accepted units without an asset record: the work list for capitalisation.
-- ---------------------------------------------------------------------------
create function public.asset_capitalizable_lines_v1(p_tenant_id uuid, p_limit integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.received_on desc, x.grn_no, x.line_no) from (
    select l.id as goods_receipt_line_id, g.grn_no, g.received_on, po.id as po_id, po.po_no, v.name as vendor_name, pl.line_no, pl.item_name, pl.item_code,
           floor(l.accepted_qty)::integer as accepted_units,
           (select count(*) from public.asset_capitalizations c where c.tenant_id = l.tenant_id and c.goods_receipt_line_id = l.id)::integer as capitalized_units,
           pl.unit_price_paise,
           (select i.id from public.vendor_invoices i where i.tenant_id = po.tenant_id and i.po_id = po.id and i.match_status in ('matched', 'override_approved') order by i.invoice_date desc limit 1) as matched_invoice_id
      from public.goods_receipt_lines l
      join public.goods_receipt_notes g on g.tenant_id = l.tenant_id and g.id = l.grn_id
      join public.purchase_order_lines pl on pl.tenant_id = l.tenant_id and pl.id = l.po_line_id
      join public.purchase_orders po on po.tenant_id = pl.tenant_id and po.id = pl.po_id
      join public.vendors v on v.tenant_id = po.tenant_id and v.id = po.vendor_id
     where l.tenant_id = p_tenant_id and floor(l.accepted_qty) >= 1
       and (select count(*) from public.asset_capitalizations c where c.tenant_id = l.tenant_id and c.goods_receipt_line_id = l.id) < floor(l.accepted_qty)
     order by g.received_on desc, g.grn_no, pl.line_no
     limit greatest(least(coalesce(p_limit, 100), 200), 1)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Counts for the two dashboards: what is waiting on someone.
-- ---------------------------------------------------------------------------
create function public.proc_summary_v1(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'indents_pending', (select count(*) from public.purchase_indents where tenant_id = p_tenant_id and status = 'pending_approval'),
    'pos_pending', (select count(*) from public.purchase_orders where tenant_id = p_tenant_id and status = 'pending_approval'),
    'pos_open', (select count(*) from public.purchase_orders where tenant_id = p_tenant_id and status in ('approved', 'partially_received')),
    'pos_open_value_paise', (select coalesce(sum(total_paise), 0) from public.purchase_orders where tenant_id = p_tenant_id and status in ('approved', 'partially_received')),
    'invoices_unmatched', (select count(*) from public.vendor_invoices where tenant_id = p_tenant_id and match_status in ('pending', 'discrepancy', 'disputed')),
    'invoices_unpaid', (select count(*) from public.vendor_invoices where tenant_id = p_tenant_id and payment_status in ('unpaid', 'approved_for_payment')),
    'exceptions_pending', (select count(*) from public.procurement_quotation_exceptions where tenant_id = p_tenant_id and status = 'pending'),
    'adjustments_pending', (select count(*) from public.inventory_adjustment_requests where tenant_id = p_tenant_id and status = 'pending'),
    'audits_pending', (select count(*) from public.inventory_stock_audits where tenant_id = p_tenant_id and status = 'pending_approval'),
    'grn_lines_to_capitalize', (select count(*) from public.goods_receipt_lines l where l.tenant_id = p_tenant_id and floor(l.accepted_qty) >= 1
        and (select count(*) from public.asset_capitalizations c where c.tenant_id = l.tenant_id and c.goods_receipt_line_id = l.id) < floor(l.accepted_qty)));
$$;

revoke all on function public.proc_grns_list_v1(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.proc_audit_trail_v1(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.asset_capitalizable_lines_v1(uuid, integer) from public, anon, authenticated;
revoke all on function public.proc_summary_v1(uuid) from public, anon, authenticated;
grant execute on function public.proc_grns_list_v1(uuid, uuid, integer, integer) to service_role;
grant execute on function public.proc_audit_trail_v1(uuid, uuid, text, text, integer, integer) to service_role;
grant execute on function public.asset_capitalizable_lines_v1(uuid, integer) to service_role;
grant execute on function public.proc_summary_v1(uuid) to service_role;
