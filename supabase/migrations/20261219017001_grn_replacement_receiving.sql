-- DronaIQ Module 17 / 017001: goods-receipt correctness (accepted versus rejected quantity).
--
-- Defect fixed: fin_grn_record (migration 036) counted rejected units against the ordered quantity, so a replacement delivery
-- for rejected goods was refused and a purchase order became `fully_received` while accepted < ordered.
-- New rule: the ORDERED quantity is satisfied only by ACCEPTED quantity. Rejected units are returned to the vendor and may be
-- replaced by a later receipt; the order is `fully_received` only when every line has accepted >= ordered.
--
-- Strictly additive. Migration 036 is not edited: the function is replaced here. Same signature, same return keys (plus new ones).
-- Retries: an optional `idempotency_key` in the payload makes a repeated request return the first receipt instead of a second one.

alter table public.purchase_order_lines add column accepted_qty numeric(10,2) not null default 0;

-- Backfill from the receipts that already exist (accepted <= received <= ordered under the old rule, so the check below holds).
update public.purchase_order_lines pl
   set accepted_qty = coalesce((select sum(gl.accepted_qty) from public.goods_receipt_lines gl where gl.tenant_id = pl.tenant_id and gl.po_line_id = pl.id), 0);

alter table public.purchase_order_lines
  add constraint purchase_order_lines_accepted check (accepted_qty >= 0 and accepted_qty <= ordered_qty);

-- Orders marked fully received under the old rule that still owe accepted goods go back to partially received, so the replacement can be booked.
update public.purchase_orders po
   set status = 'partially_received', updated_at = now()
 where po.status = 'fully_received'
   and exists (select 1 from public.purchase_order_lines l where l.tenant_id = po.tenant_id and l.po_id = po.id and l.accepted_qty < l.ordered_qty);

alter table public.goods_receipt_notes add column idempotency_key text;
alter table public.goods_receipt_notes
  add constraint goods_receipt_notes_idem_len check (idempotency_key is null or length(btrim(idempotency_key)) between 3 and 200);
create unique index goods_receipt_notes_idem_unique on public.goods_receipt_notes (tenant_id, idempotency_key) where idempotency_key is not null;

create or replace function public.fin_grn_record(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  po public.purchase_orders%rowtype; v_grn uuid; v_no text; l jsonb; pl public.purchase_order_lines%rowtype;
  v_rej numeric := 0; v_rec numeric := 0; v_acc numeric := 0; v_open integer; v_status text;
  v_key text := nullif(btrim(p_data->>'idempotency_key'), ''); v_old public.goods_receipt_notes%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  -- the order row is the serialisation point: two concurrent receipts (or a retry) for one order queue here
  select * into po from public.purchase_orders where id = (p_data->>'po_id')::uuid and tenant_id = p_tenant_id for update;
  if not found then raise exception 'purchase order not found' using errcode = 'P0404'; end if;
  if v_key is not null then
    select * into v_old from public.goods_receipt_notes where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then
      if v_old.po_id <> po.id then raise exception 'this idempotency key belongs to a receipt for another order' using errcode = 'P0409'; end if;
      select coalesce(sum(received_qty), 0), coalesce(sum(rejected_qty), 0), coalesce(sum(accepted_qty), 0) into v_rec, v_rej, v_acc
        from public.goods_receipt_lines where tenant_id = p_tenant_id and grn_id = v_old.id;
      return jsonb_build_object('grn_id', v_old.id, 'grn_no', v_old.grn_no, 'po_status', po.status, 'received_qty', v_rec, 'rejected_qty', v_rej, 'accepted_qty', v_acc, 'replayed', true);
    end if;
  end if;
  if po.status not in ('approved', 'partially_received') then raise exception 'purchase order is %, goods can only be received against an approved order', po.status using errcode = 'P0409'; end if;
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a receipt needs at least one line' using errcode = '22023'; end if;
  v_no := private.fin_next_no(p_tenant_id, po.financial_year_id, 'GRN', 'goods_receipt_notes');
  insert into public.goods_receipt_notes (tenant_id, grn_no, po_id, received_on, delivery_challan_no, notes, received_by, idempotency_key)
  values (p_tenant_id, v_no, po.id, (p_data->>'received_on')::date, nullif(p_data->>'delivery_challan_no', ''), nullif(p_data->>'notes', ''), p_actor, v_key) returning id into v_grn;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    select * into pl from public.purchase_order_lines where id = (l->>'po_line_id')::uuid and tenant_id = p_tenant_id and po_id = po.id for update;
    if not found then raise exception 'receipt line does not belong to this order' using errcode = '22023'; end if;
    -- only ACCEPTED goods count against the ordered quantity; rejected goods go back and can be replaced
    if pl.accepted_qty + (l->>'accepted_qty')::numeric > pl.ordered_qty then raise exception 'cannot receive more than was ordered for %', pl.item_name using errcode = '22023'; end if;
    insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty, rejected_qty, rejection_reason)
    values (p_tenant_id, v_grn, pl.id, (l->>'received_qty')::numeric, (l->>'accepted_qty')::numeric, coalesce((l->>'rejected_qty')::numeric, 0), nullif(l->>'rejection_reason', ''));
    update public.purchase_order_lines set received_qty = received_qty + (l->>'received_qty')::numeric, accepted_qty = accepted_qty + (l->>'accepted_qty')::numeric where id = pl.id;
    v_rej := v_rej + coalesce((l->>'rejected_qty')::numeric, 0); v_rec := v_rec + (l->>'received_qty')::numeric; v_acc := v_acc + (l->>'accepted_qty')::numeric;
  end loop;
  select count(*) into v_open from public.purchase_order_lines where tenant_id = p_tenant_id and po_id = po.id and accepted_qty < ordered_qty;
  update public.purchase_orders set status = case when v_open = 0 then 'fully_received' else 'partially_received' end, updated_at = now() where id = po.id returning status into v_status;
  update public.goods_receipt_notes set inspection_status = case when v_rec > 0 and v_rej >= v_rec then 'rejected' when v_rej > 0 then 'partial_reject' else 'passed' end where id = v_grn;
  perform private.audit(p_tenant_id, 'procurement.grn_recorded', 'goods_receipt_note', v_grn::text, jsonb_build_object('grn_no', v_no, 'po_no', po.po_no, 'received', v_rec, 'accepted', v_acc, 'rejected', v_rej), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('grn_id', v_grn, 'grn_no', v_no, 'po_status', v_status, 'received_qty', v_rec, 'rejected_qty', v_rej, 'accepted_qty', v_acc, 'replayed', false);
end $$;
revoke all on function public.fin_grn_record(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_grn_record(uuid, uuid, jsonb) to service_role;
