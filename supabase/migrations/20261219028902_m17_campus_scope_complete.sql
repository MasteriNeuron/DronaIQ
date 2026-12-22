-- Module 17 x Module 28, part 2: campus scope for every Module 17 record, with history that keeps its original campus.
--
-- Builds on 20261219028901 (campus_id on locations, indents, orders and assets, and the write guards). Additive: no body of a Module 17 or
-- Module 28 function is changed. Module 28's `private.campus_allows_user` and `private.campus_scope_state` stay the only source of who may act
-- where; nothing here keeps a second copy of that rule.
--
-- What this adds
--   1. campus_id on the records that were reached only through a parent, stamped when the row is written and never changed afterwards
--      (transactions, transfers, adjustments, receipts, invoices, quotations, exceptions, custody, maintenance, document links), so moving a
--      location or an order to another campus later does not rewrite history.
--   2. Guards on every write that carries a person (adjustment request and decision, receipt, invoice, quotation, exception, custody,
--      maintenance, document link): the person must be allowed at the row's campus and the campus must not be suspended.
--   3. m17_campus_authorize_v1 / m17_campus_visible_ids_v1: one decision and one list for every kind of record, for the service layer.
--   4. Create wrappers that take the campus, so a person who works at several campuses can choose one (and a wrong one is refused).
--   5. Campus-aware summary, audit trail and item quantities, so totals do not show other campuses' numbers.
--   6. Restrictive read policies for direct client reads on every campus-bearing table and on stock levels and lines.

-- ---------------------------------------------------------------------------
-- 1. History columns
-- ---------------------------------------------------------------------------
alter table public.inventory_transactions        add column if not exists campus_id uuid;
alter table public.inventory_transfers           add column if not exists from_campus_id uuid;
alter table public.inventory_transfers           add column if not exists to_campus_id uuid;
alter table public.inventory_adjustment_requests add column if not exists campus_id uuid;
alter table public.goods_receipt_notes           add column if not exists campus_id uuid;
alter table public.vendor_invoices               add column if not exists campus_id uuid;
alter table public.vendor_quotations             add column if not exists campus_id uuid;
alter table public.procurement_quotation_exceptions add column if not exists campus_id uuid;
alter table public.asset_custody_logs            add column if not exists campus_id uuid;
alter table public.asset_maintenance_logs        add column if not exists campus_id uuid;
alter table public.procurement_document_links   add column if not exists campus_id uuid;

do $$ declare r record; begin
  for r in select * from (values
    ('inventory_transactions', 'campus_id'), ('inventory_transfers', 'from_campus_id'), ('inventory_transfers', 'to_campus_id'),
    ('inventory_adjustment_requests', 'campus_id'), ('goods_receipt_notes', 'campus_id'), ('vendor_invoices', 'campus_id'),
    ('vendor_quotations', 'campus_id'), ('procurement_quotation_exceptions', 'campus_id'), ('asset_custody_logs', 'campus_id'),
    ('asset_maintenance_logs', 'campus_id'), ('procurement_document_links', 'campus_id')) as t(tbl, col) loop
    if not exists (select 1 from pg_constraint where conname = r.tbl || '_' || r.col || '_fk') then
      execute format('alter table public.%I add constraint %I foreign key (tenant_id, %I) references public.campuses (tenant_id, id) on delete restrict', r.tbl, r.tbl || '_' || r.col || '_fk', r.col);
    end if;
    execute format('create index if not exists %I on public.%I (tenant_id, %I) where %I is not null', r.tbl || '_' || r.col || '_idx', r.tbl, r.col, r.col);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. One resolver for "which campus (or campuses) does this record belong to"
-- ---------------------------------------------------------------------------
-- Returns NULL when the record does not exist. Otherwise an array whose elements may be NULL (a record with no campus). A transfer has two.
-- History kinds use the campus that was stamped on the row, never the parent's current campus.
create function private.m17_campuses_of(p_kind text, p_tenant uuid, p_id uuid)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v uuid[]; v_a uuid; v_b uuid; v_found boolean := false;
begin
  if p_kind = 'school' then return array[null::uuid]; end if;
  if p_id is null then return null; end if;
  if p_kind = 'transfer' then
    select true, t.from_campus_id, t.to_campus_id into v_found, v_a, v_b from public.inventory_transfers t where t.tenant_id = p_tenant and t.id = p_id;
    if v_found is not true then return null; end if;
    return array[v_a, v_b];
  end if;
  if p_kind = 'audit' then
    select true into v_found from public.inventory_stock_audits a where a.tenant_id = p_tenant and a.id = p_id;
    if v_found is not true then return null; end if;
    return array[null::uuid];   -- a stock audit counts a school-wide total, so it belongs to the school, not to one campus
  end if;
  case p_kind
    when 'location'       then select true, x.campus_id into v_found, v_a from public.inventory_locations x where x.tenant_id = p_tenant and x.id = p_id;
    when 'indent'         then select true, x.campus_id into v_found, v_a from public.purchase_indents x where x.tenant_id = p_tenant and x.id = p_id;
    when 'purchase_order' then select true, x.campus_id into v_found, v_a from public.purchase_orders x where x.tenant_id = p_tenant and x.id = p_id;
    when 'asset'          then select true, x.campus_id into v_found, v_a from public.fixed_assets x where x.tenant_id = p_tenant and x.id = p_id;
    when 'transaction'    then select true, x.campus_id into v_found, v_a from public.inventory_transactions x where x.tenant_id = p_tenant and x.id = p_id;
    when 'adjustment'     then select true, x.campus_id into v_found, v_a from public.inventory_adjustment_requests x where x.tenant_id = p_tenant and x.id = p_id;
    when 'grn'            then select true, x.campus_id into v_found, v_a from public.goods_receipt_notes x where x.tenant_id = p_tenant and x.id = p_id;
    when 'invoice'        then select true, x.campus_id into v_found, v_a from public.vendor_invoices x where x.tenant_id = p_tenant and x.id = p_id;
    when 'quotation'      then select true, x.campus_id into v_found, v_a from public.vendor_quotations x where x.tenant_id = p_tenant and x.id = p_id;
    when 'exception'      then select true, x.campus_id into v_found, v_a from public.procurement_quotation_exceptions x where x.tenant_id = p_tenant and x.id = p_id;
    when 'custody'        then select true, x.campus_id into v_found, v_a from public.asset_custody_logs x where x.tenant_id = p_tenant and x.id = p_id;
    when 'maintenance'    then select true, x.campus_id into v_found, v_a from public.asset_maintenance_logs x where x.tenant_id = p_tenant and x.id = p_id;
    when 'document_link'  then select true, x.campus_id into v_found, v_a from public.procurement_document_links x where x.tenant_id = p_tenant and x.id = p_id;
    when 'grn_line'       then select true, g.campus_id into v_found, v_a from public.goods_receipt_lines x join public.goods_receipt_notes g on g.tenant_id = x.tenant_id and g.id = x.grn_id where x.tenant_id = p_tenant and x.id = p_id;
    else raise exception 'invalid_kind' using errcode = '22023';
  end case;
  if v_found is not true then return null; end if;
  return array[v_a];
end $$;
revoke all on function private.m17_campuses_of(text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.m17_campuses_of(text, uuid, uuid) to service_role;

-- The campus of the thing a document link or a quotation points at (an entity type + id), for stamping.
create function private.m17_entity_campus(p_entity_type text, p_tenant uuid, p_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select (private.m17_campuses_of(case p_entity_type when 'indent' then 'indent' when 'quotation' then 'quotation' when 'purchase_order' then 'purchase_order'
                                                       when 'grn' then 'grn' when 'invoice' then 'invoice' when 'asset' then 'asset' end, p_tenant, p_id))[1];
$$;
revoke all on function private.m17_entity_campus(text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.m17_entity_campus(text, uuid, uuid) to service_role;

-- May this person act on every campus in the array? (and, for a write, none of them suspended)
create function private.m17_campuses_ok(p_tenant uuid, p_actor uuid, p_campuses uuid[], p_write boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c uuid; v jsonb;
begin
  if p_campuses is null then return false; end if;
  v := private.campus_scope_state(p_tenant, p_actor);
  foreach c in array p_campuses loop
    if not private.campus_allows_user(p_tenant, p_actor, c) then return false; end if;
    if p_write and c is not null and (v->'suspended_ids') ? c::text then return false; end if;
  end loop;
  return true;
end $$;
revoke all on function private.m17_campuses_ok(uuid, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function private.m17_campuses_ok(uuid, uuid, uuid[], boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3. The decision and the list, for the service layer
-- ---------------------------------------------------------------------------
create function public.m17_campus_authorize_v1(p_tenant uuid, p_actor uuid, p_kind text, p_id uuid, p_write boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_c uuid[]; v_state jsonb; v_susp boolean := false; c uuid; v_ok boolean;
begin
  v_c := private.m17_campuses_of(p_kind, p_tenant, p_id);
  if v_c is null then return jsonb_build_object('found', false, 'allowed', false, 'reason', 'not_found'); end if;
  v_ok := private.m17_campuses_ok(p_tenant, p_actor, v_c, false);
  if v_ok and p_write then
    v_state := private.campus_scope_state(p_tenant, p_actor);
    foreach c in array v_c loop if c is not null and (v_state->'suspended_ids') ? c::text then v_susp := true; end if; end loop;
  end if;
  return jsonb_build_object('found', true, 'allowed', v_ok and not v_susp, 'reason', case when not v_ok then 'campus_scope' when v_susp then 'campus_suspended' else null end,
                            'campus_ids', to_jsonb(v_c));
end $$;
revoke all on function public.m17_campus_authorize_v1(uuid, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.m17_campus_authorize_v1(uuid, uuid, text, uuid, boolean) to service_role;

-- The ids a person may see, for every kind of record (replaces the four-kind version from 20261219028901).
create or replace function public.m17_campus_visible_ids_v1(p_tenant uuid, p_actor uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_table text; v_pred text; v_ids jsonb;
begin
  v_table := case p_kind when 'location' then 'inventory_locations' when 'indent' then 'purchase_indents' when 'purchase_order' then 'purchase_orders' when 'asset' then 'fixed_assets'
    when 'transaction' then 'inventory_transactions' when 'adjustment' then 'inventory_adjustment_requests' when 'grn' then 'goods_receipt_notes' when 'invoice' then 'vendor_invoices'
    when 'quotation' then 'vendor_quotations' when 'exception' then 'procurement_quotation_exceptions' when 'custody' then 'asset_custody_logs' when 'maintenance' then 'asset_maintenance_logs'
    when 'document_link' then 'procurement_document_links' when 'transfer' then 'inventory_transfers' when 'audit' then 'inventory_stock_audits' end;
  if v_table is null then raise exception 'invalid_kind' using errcode = '22023'; end if;
  v_pred := case p_kind when 'transfer' then 'private.campus_allows_user($1, $2, x.from_campus_id) and private.campus_allows_user($1, $2, x.to_campus_id)'
                        when 'audit' then 'private.campus_allows_user($1, $2, null)'
                        else 'private.campus_allows_user($1, $2, x.campus_id)' end;
  execute format('select coalesce(jsonb_agg(x.id), ''[]''::jsonb) from public.%I x where x.tenant_id = $1 and %s', v_table, v_pred) into v_ids using p_tenant, p_actor;
  return v_ids;
end $$;
revoke all on function public.m17_campus_visible_ids_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.m17_campus_visible_ids_v1(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Stamp + guard (one trigger function, configured per table)
-- ---------------------------------------------------------------------------
-- TG_ARGV: 0 = column holding the person who acts; 1 = kind of the parent record (or 'entity' for document links); 2 = column holding the parent id;
--          3 = column that carries the campus ('campus_id').
-- On insert: take the parent's campus when none was given, refuse a campus the person may not act on, refuse a suspended campus.
create function private.m17_stamp_and_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); v_actor uuid := nullif(j->>tg_argv[0], '')::uuid; v_ref uuid := nullif(j->>tg_argv[2], '')::uuid; v_kind text := tg_argv[1]; v_campus uuid;
begin
  if (j->>tg_argv[3]) is not null then v_campus := (j->>tg_argv[3])::uuid;
  elsif v_ref is not null then
    v_campus := case when v_kind = 'entity' then private.m17_entity_campus(j->>'entity_type', new.tenant_id, v_ref) else (private.m17_campuses_of(v_kind, new.tenant_id, v_ref))[1] end;
  end if;
  if v_campus is distinct from (j->>tg_argv[3])::uuid then new := jsonb_populate_record(new, jsonb_build_object(tg_argv[3], v_campus)); end if;
  perform private.m17_campus_write_guard(new.tenant_id, v_actor, v_campus);
  return new;
end $$;
revoke all on function private.m17_stamp_and_guard() from public, anon, authenticated;
grant execute on function private.m17_stamp_and_guard() to service_role;

create trigger inventory_adjustment_requests_campus_guard before insert on public.inventory_adjustment_requests for each row execute function private.m17_stamp_and_guard('requested_by', 'location', 'location_id', 'campus_id');
create trigger goods_receipt_notes_campus_guard before insert on public.goods_receipt_notes for each row execute function private.m17_stamp_and_guard('received_by', 'purchase_order', 'po_id', 'campus_id');
create trigger vendor_invoices_campus_guard before insert on public.vendor_invoices for each row execute function private.m17_stamp_and_guard('created_by', 'purchase_order', 'po_id', 'campus_id');
create trigger vendor_quotations_campus_guard before insert on public.vendor_quotations for each row execute function private.m17_stamp_and_guard('created_by', 'indent', 'indent_id', 'campus_id');
create trigger procurement_exceptions_campus_guard before insert on public.procurement_quotation_exceptions for each row execute function private.m17_stamp_and_guard('requested_by', 'indent', 'indent_id', 'campus_id');
create trigger asset_custody_logs_campus_guard before insert on public.asset_custody_logs for each row execute function private.m17_stamp_and_guard('transferred_by', 'asset', 'asset_id', 'campus_id');
create trigger asset_maintenance_logs_campus_guard before insert on public.asset_maintenance_logs for each row execute function private.m17_stamp_and_guard('logged_by', 'asset', 'asset_id', 'campus_id');
create trigger procurement_document_links_campus_guard before insert on public.procurement_document_links for each row execute function private.m17_stamp_and_guard('created_by', 'entity', 'entity_id', 'campus_id');

-- Stock movements and transfers: the 20261219028901 guards check the person; these versions also stamp the campus the stock was in at the time.
create or replace function private.m17_guard_txn_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_campus uuid;
begin
  if new.location_id is not null then
    select campus_id into v_campus from public.inventory_locations where tenant_id = new.tenant_id and id = new.location_id;
  end if;
  if new.campus_id is null then new.campus_id := v_campus; end if;
  if new.location_id is not null then
    perform private.m17_campus_write_guard(new.tenant_id, new.recorded_by, v_campus);
    if new.approved_by is not null then perform private.m17_campus_write_guard(new.tenant_id, new.approved_by, v_campus); end if;
  end if;
  return new;
end $$;

create or replace function private.m17_guard_transfer_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_from uuid; v_to uuid;
begin
  select campus_id into v_from from public.inventory_locations where tenant_id = new.tenant_id and id = new.from_location_id;
  select campus_id into v_to from public.inventory_locations where tenant_id = new.tenant_id and id = new.to_location_id;
  new.from_campus_id := v_from; new.to_campus_id := v_to;
  perform private.m17_campus_write_guard(new.tenant_id, new.transferred_by, v_from);
  perform private.m17_campus_write_guard(new.tenant_id, new.transferred_by, v_to);
  return new;
end $$;

-- The person who decides an adjustment must be allowed at its campus too.
create function private.m17_guard_adjustment_decision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.decided_by is not null and new.decided_by is distinct from old.decided_by then perform private.m17_campus_write_guard(new.tenant_id, new.decided_by, new.campus_id); end if;
  return new;
end $$;
revoke all on function private.m17_guard_adjustment_decision() from public, anon, authenticated;
grant execute on function private.m17_guard_adjustment_decision() to service_role;
create trigger inventory_adjustment_requests_decision_guard before update on public.inventory_adjustment_requests for each row execute function private.m17_guard_adjustment_decision();

-- An asset bought on an order belongs to that order's campus: a different campus is refused rather than guessed.
create or replace function private.m17_guard_asset_campus() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_po uuid;
begin
  if tg_op = 'INSERT' then
    if new.purchase_order_id is not null then
      select campus_id into v_po from public.purchase_orders where tenant_id = new.tenant_id and id = new.purchase_order_id;
      if new.campus_id is null then new.campus_id := v_po;
      elsif v_po is not null and new.campus_id <> v_po then raise exception 'campus_mismatch: the asset and its purchase order are for different campuses' using errcode = '22023'; end if;
    end if;
    if new.campus_id is null then new.campus_id := private.m17_default_campus(new.tenant_id, new.created_by); end if;
    perform private.m17_campus_write_guard(new.tenant_id, new.created_by, new.campus_id);
  end if;
  return new;
end $$;

-- Choose-a-campus on create: a person who works at several campuses names one. The wrappers pass it to the existing create functions through a
-- transaction-local setting that the insert guards read; the guards still check that the person may act there.
create or replace function private.m17_default_campus(p_tenant uuid, p_actor uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_chosen uuid := nullif(current_setting('m17.campus', true), '')::uuid;
begin
  if v_chosen is not null then return v_chosen; end if;
  if p_actor is null then return null; end if;
  v := private.campus_scope_state(p_tenant, p_actor);
  if v->>'mode' = 'scoped' and jsonb_array_length(v->'campus_ids') = 1 then return (v->'campus_ids'->>0)::uuid; end if;
  return null;
end $$;

create function public.m17_indent_create_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb, p_campus uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_campus is not null and not private.mc_campus_open_locked(p_tenant_id, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  perform set_config('m17.campus', coalesce(p_campus::text, ''), true);
  return public.fin_indent_create(p_tenant_id, p_actor, p_data);
end $$;
create function public.m17_po_create_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb, p_campus uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_campus is not null and not private.mc_campus_open_locked(p_tenant_id, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  perform set_config('m17.campus', coalesce(p_campus::text, ''), true);
  return public.fin_po_create(p_tenant_id, p_actor, p_data);
end $$;
-- A location is saved at one campus. Editing an existing one needs the person to be allowed there; moving it is m17_campus_set_v1 (an admin decision).
create function public.m17_location_save_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb, p_campus uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p_data->>'id', '')::uuid; v_cur uuid[];
begin
  if v_id is not null then
    v_cur := private.m17_campuses_of('location', p_tenant_id, v_id);
    if v_cur is null then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
    if not private.m17_campuses_ok(p_tenant_id, p_actor, v_cur, true) then raise exception 'campus_scope: this user may not act on that campus' using errcode = '42501'; end if;
  else
    if p_campus is not null and not private.mc_campus_open_locked(p_tenant_id, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
    perform set_config('m17.campus', coalesce(p_campus::text, ''), true);
  end if;
  return public.inventory_location_save_v1(p_tenant_id, p_actor, p_data);
end $$;
revoke all on function public.m17_indent_create_v1(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.m17_po_create_v1(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.m17_location_save_v1(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.m17_indent_create_v1(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.m17_po_create_v1(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.m17_location_save_v1(uuid, uuid, jsonb, uuid) to service_role;

-- A goods receipt takes stock into one location. The location's campus must be the order's campus (or the order has none): stock bought for one
-- campus is not received into another's store by accident.
create function public.m17_receipt_campus_check_v1(p_tenant_id uuid, p_actor uuid, p_po_id uuid, p_location_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_po uuid[] := private.m17_campuses_of('purchase_order', p_tenant_id, p_po_id); v_loc uuid[] := case when p_location_id is null then array[null::uuid] else private.m17_campuses_of('location', p_tenant_id, p_location_id) end;
begin
  if v_po is null then raise exception 'Purchase order not found' using errcode = 'P0404'; end if;
  if v_loc is null then raise exception 'Inventory location not found' using errcode = 'P0404'; end if;
  if not private.m17_campuses_ok(p_tenant_id, p_actor, v_po, true) or not private.m17_campuses_ok(p_tenant_id, p_actor, v_loc, true) then
    raise exception 'campus_scope: this user may not receive at that campus' using errcode = '42501';
  end if;
  if v_po[1] is not null and v_loc[1] is not null and v_po[1] <> v_loc[1] then
    raise exception 'campus_mismatch: the order is for a different campus than the receiving location' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true, 'order_campus_id', v_po[1], 'location_campus_id', v_loc[1]);
end $$;
revoke all on function public.m17_receipt_campus_check_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.m17_receipt_campus_check_v1(uuid, uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. History is not rewritten
-- ---------------------------------------------------------------------------
create function private.m17_campus_stamp_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
declare a jsonb := to_jsonb(old); b jsonb := to_jsonb(new); k text;
begin
  foreach k in array tg_argv loop
    if a->>k is distinct from b->>k then raise exception 'the campus a record was made at cannot be changed' using errcode = '42501'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.m17_campus_stamp_immutable() from public, anon, authenticated;
grant execute on function private.m17_campus_stamp_immutable() to service_role;
create trigger inventory_transactions_campus_immutable before update on public.inventory_transactions for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger inventory_transfers_campus_immutable before update on public.inventory_transfers for each row execute function private.m17_campus_stamp_immutable('from_campus_id', 'to_campus_id');
create trigger inventory_adjustment_requests_campus_immutable before update on public.inventory_adjustment_requests for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger goods_receipt_notes_campus_immutable before update on public.goods_receipt_notes for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger vendor_invoices_campus_immutable before update on public.vendor_invoices for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger vendor_quotations_campus_immutable before update on public.vendor_quotations for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger procurement_exceptions_campus_immutable before update on public.procurement_quotation_exceptions for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger asset_custody_logs_campus_immutable before update on public.asset_custody_logs for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger asset_maintenance_logs_campus_immutable before update on public.asset_maintenance_logs for each row execute function private.m17_campus_stamp_immutable('campus_id');
create trigger procurement_document_links_campus_immutable before update on public.procurement_document_links for each row execute function private.m17_campus_stamp_immutable('campus_id');

-- Existing rows take the campus of what they belong to today (the first and last time they are attributed by lookup).
update public.inventory_transactions x set campus_id = l.campus_id from public.inventory_locations l where x.campus_id is null and l.tenant_id = x.tenant_id and l.id = x.location_id and l.campus_id is not null;
update public.inventory_transfers x set from_campus_id = l.campus_id from public.inventory_locations l where x.from_campus_id is null and l.tenant_id = x.tenant_id and l.id = x.from_location_id and l.campus_id is not null;
update public.inventory_transfers x set to_campus_id = l.campus_id from public.inventory_locations l where x.to_campus_id is null and l.tenant_id = x.tenant_id and l.id = x.to_location_id and l.campus_id is not null;
update public.inventory_adjustment_requests x set campus_id = l.campus_id from public.inventory_locations l where x.campus_id is null and l.tenant_id = x.tenant_id and l.id = x.location_id and l.campus_id is not null;
update public.goods_receipt_notes x set campus_id = p.campus_id from public.purchase_orders p where x.campus_id is null and p.tenant_id = x.tenant_id and p.id = x.po_id and p.campus_id is not null;
update public.vendor_invoices x set campus_id = p.campus_id from public.purchase_orders p where x.campus_id is null and p.tenant_id = x.tenant_id and p.id = x.po_id and p.campus_id is not null;
update public.vendor_quotations x set campus_id = i.campus_id from public.purchase_indents i where x.campus_id is null and i.tenant_id = x.tenant_id and i.id = x.indent_id and i.campus_id is not null;
update public.procurement_quotation_exceptions x set campus_id = i.campus_id from public.purchase_indents i where x.campus_id is null and i.tenant_id = x.tenant_id and i.id = x.indent_id and i.campus_id is not null;
update public.asset_custody_logs x set campus_id = a.campus_id from public.fixed_assets a where x.campus_id is null and a.tenant_id = x.tenant_id and a.id = x.asset_id and a.campus_id is not null;
update public.asset_maintenance_logs x set campus_id = a.campus_id from public.fixed_assets a where x.campus_id is null and a.tenant_id = x.tenant_id and a.id = x.asset_id and a.campus_id is not null;

-- ---------------------------------------------------------------------------
-- 6. Numbers that must not show another campus
-- ---------------------------------------------------------------------------
-- Stock a person can see per item: the sum over the locations of their campuses. School-wide people read the item's own total instead.
create function public.m17_scoped_item_qty_v1(p_tenant uuid, p_actor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.item_id::text, s.qty), '{}'::jsonb) from (
    select l.item_id, sum(l.qty) as qty from public.inventory_stock_levels l
      join public.inventory_locations loc on loc.tenant_id = l.tenant_id and loc.id = l.location_id
     where l.tenant_id = p_tenant and private.campus_allows_user(p_tenant, p_actor, loc.campus_id) group by l.item_id) s;
$$;
revoke all on function public.m17_scoped_item_qty_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.m17_scoped_item_qty_v1(uuid, uuid) to service_role;

-- The dashboard counts of proc_summary_v1, restricted to what the person may see. A school-wide person gets the same numbers as before.
create function public.m17_proc_summary_v1(p_tenant_id uuid, p_actor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'indents_pending', (select count(*) from public.purchase_indents x where x.tenant_id = p_tenant_id and x.status = 'pending_approval' and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'pos_pending', (select count(*) from public.purchase_orders x where x.tenant_id = p_tenant_id and x.status = 'pending_approval' and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'pos_open', (select count(*) from public.purchase_orders x where x.tenant_id = p_tenant_id and x.status in ('approved', 'partially_received') and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'pos_open_value_paise', (select coalesce(sum(x.total_paise), 0) from public.purchase_orders x where x.tenant_id = p_tenant_id and x.status in ('approved', 'partially_received') and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'invoices_unmatched', (select count(*) from public.vendor_invoices x where x.tenant_id = p_tenant_id and x.match_status in ('pending', 'discrepancy', 'disputed') and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'invoices_unpaid', (select count(*) from public.vendor_invoices x where x.tenant_id = p_tenant_id and x.payment_status in ('unpaid', 'approved_for_payment') and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'exceptions_pending', (select count(*) from public.procurement_quotation_exceptions x where x.tenant_id = p_tenant_id and x.status = 'pending' and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'adjustments_pending', (select count(*) from public.inventory_adjustment_requests x where x.tenant_id = p_tenant_id and x.status = 'pending' and private.campus_allows_user(p_tenant_id, p_actor, x.campus_id)),
    'audits_pending', (select count(*) from public.inventory_stock_audits x where x.tenant_id = p_tenant_id and x.status = 'pending_approval' and private.campus_allows_user(p_tenant_id, p_actor, null)),
    'grn_lines_to_capitalize', (select count(*) from public.goods_receipt_lines l join public.goods_receipt_notes g on g.tenant_id = l.tenant_id and g.id = l.grn_id
        where l.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor, g.campus_id) and floor(l.accepted_qty) >= 1
          and (select count(*) from public.asset_capitalizations c where c.tenant_id = l.tenant_id and c.goods_receipt_line_id = l.id) < floor(l.accepted_qty)));
$$;
revoke all on function public.m17_proc_summary_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.m17_proc_summary_v1(uuid, uuid) to service_role;

-- The module's audit trail, for people who are not school-wide: only entries about records they may see. An entry about something that
-- belongs to no campus (a catalogue item, a vendor) is the school's, so it is shown to school-wide people only.
create function private.m17_audit_visible(p_tenant uuid, p_actor uuid, p_type text, p_id text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_kind text; v_uuid uuid;
begin
  v_kind := case p_type when 'inventory_locations' then 'location' when 'purchase_indents' then 'indent' when 'purchase_orders' then 'purchase_order' when 'fixed_assets' then 'asset'
    when 'inventory_transactions' then 'transaction' when 'inventory_transfers' then 'transfer' when 'inventory_adjustment_requests' then 'adjustment' when 'goods_receipt_notes' then 'grn'
    when 'vendor_invoices' then 'invoice' when 'vendor_quotations' then 'quotation' when 'procurement_quotation_exceptions' then 'exception' when 'inventory_stock_audits' then 'audit'
    when 'indent' then 'indent' when 'purchase_order' then 'purchase_order' when 'asset' then 'asset' when 'location' then 'location' when 'grn' then 'grn' when 'invoice' then 'invoice' end;
  if v_kind is null then return private.campus_allows_user(p_tenant, p_actor, null); end if;
  begin v_uuid := p_id::uuid; exception when others then return private.campus_allows_user(p_tenant, p_actor, null); end;
  return private.m17_campuses_ok(p_tenant, p_actor, private.m17_campuses_of(v_kind, p_tenant, v_uuid), false);
end $$;
revoke all on function private.m17_audit_visible(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function private.m17_audit_visible(uuid, uuid, text, text) to service_role;

create function public.m17_audit_trail_v1(p_tenant_id uuid, p_actor uuid, p_scope text, p_resource_id text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_scope text := coalesce(nullif(btrim(p_scope), ''), 'all'); v_total bigint; v_items jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if v_scope not in ('all', 'inventory', 'procurement', 'assets') then raise exception 'scope must be all, inventory, procurement or assets' using errcode = '22023'; end if;
  select count(*) into v_total from public.dpdp_audit_logs a
   where a.tenant_id = p_tenant_id and (a.action like 'inventory.%' or a.action like 'procurement.%' or a.action like 'assets.%')
     and (v_scope = 'all' or a.action like v_scope || '.%') and (p_resource_id is null or a.resource_id = p_resource_id)
     and private.m17_audit_visible(p_tenant_id, p_actor, a.resource_type, a.resource_id);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb) into v_items from (
    select a.id, a.action, a.resource_type, a.resource_id, a.actor_user_id, a.actor_role, a.metadata, a.created_at
      from public.dpdp_audit_logs a
     where a.tenant_id = p_tenant_id and (a.action like 'inventory.%' or a.action like 'procurement.%' or a.action like 'assets.%')
       and (v_scope = 'all' or a.action like v_scope || '.%') and (p_resource_id is null or a.resource_id = p_resource_id)
       and private.m17_audit_visible(p_tenant_id, p_actor, a.resource_type, a.resource_id)
     order by a.created_at desc, a.id
     limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;
revoke all on function public.m17_audit_trail_v1(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.m17_audit_trail_v1(uuid, uuid, text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Direct client reads (never the service layer): the same rule, as restrictive policies
-- ---------------------------------------------------------------------------
create policy inventory_transactions_campus_scope on public.inventory_transactions as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy inventory_adjustment_requests_campus_scope on public.inventory_adjustment_requests as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy goods_receipt_notes_campus_scope on public.goods_receipt_notes as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy vendor_invoices_campus_scope on public.vendor_invoices as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy vendor_quotations_campus_scope on public.vendor_quotations as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy procurement_exceptions_campus_scope on public.procurement_quotation_exceptions as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy asset_custody_logs_campus_scope on public.asset_custody_logs as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy asset_maintenance_logs_campus_scope on public.asset_maintenance_logs as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy procurement_document_links_campus_scope on public.procurement_document_links as restrictive for select to authenticated using (private.campus_scope_allows(tenant_id, campus_id));
create policy inventory_transfers_campus_scope on public.inventory_transfers as restrictive for select to authenticated
  using (private.campus_scope_allows(tenant_id, from_campus_id) and private.campus_scope_allows(tenant_id, to_campus_id));
create policy inventory_stock_levels_campus_scope on public.inventory_stock_levels as restrictive for select to authenticated
  using (private.campus_scope_allows(tenant_id, (select l.campus_id from public.inventory_locations l where l.tenant_id = inventory_stock_levels.tenant_id and l.id = inventory_stock_levels.location_id)));
create policy purchase_indent_lines_campus_scope on public.purchase_indent_lines as restrictive for select to authenticated
  using (private.campus_scope_allows(tenant_id, (select p.campus_id from public.purchase_indents p where p.tenant_id = purchase_indent_lines.tenant_id and p.id = purchase_indent_lines.indent_id)));
create policy purchase_order_lines_campus_scope on public.purchase_order_lines as restrictive for select to authenticated
  using (private.campus_scope_allows(tenant_id, (select p.campus_id from public.purchase_orders p where p.tenant_id = purchase_order_lines.tenant_id and p.id = purchase_order_lines.po_id)));
create policy goods_receipt_lines_campus_scope on public.goods_receipt_lines as restrictive for select to authenticated
  using (private.campus_scope_allows(tenant_id, (select g.campus_id from public.goods_receipt_notes g where g.tenant_id = goods_receipt_lines.tenant_id and g.id = goods_receipt_lines.grn_id)));

-- ---------------------------------------------------------------------------
-- 8. The campus code of a record, so a document uploaded for it in Module 25 carries the same campus (Module 25 keeps campus as a code).
-- ---------------------------------------------------------------------------
create function public.m17_entity_campus_code_v1(p_tenant uuid, p_entity_type text, p_entity_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select c.code from public.campuses c where c.tenant_id = p_tenant and c.id = private.m17_entity_campus(p_entity_type, p_tenant, p_entity_id)), '');
$$;
revoke all on function public.m17_entity_campus_code_v1(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.m17_entity_campus_code_v1(uuid, text, uuid) to service_role;

-- The campuses a person may create things at, for the screens' campus picker. Module 28 decides who may act where.
create function public.m17_campus_choices_v1(p_tenant uuid, p_actor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'status', c.status, 'is_primary', c.is_primary) order by c.is_primary desc, c.code), '[]'::jsonb)
    from public.campuses c where c.tenant_id = p_tenant and c.status <> 'closed' and private.campus_allows_user(p_tenant, p_actor, c.id);
$$;
revoke all on function public.m17_campus_choices_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.m17_campus_choices_v1(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Notifications stay inside the campus
-- A request that belongs to one campus is announced to the managers who may act on that campus, not to every principal in the school.
-- Same event contract as proc_notify_v1 (Module 18 consumes it unchanged); only the role-based recipients are narrowed. People named directly
-- (the person who raised the request) are still told the outcome. A school-level record goes to school-wide managers only.
-- ---------------------------------------------------------------------------
create function public.proc_notify_scoped_v1(p_tenant_id uuid, p_template_key text, p_roles text[], p_user_ids uuid[], p_exclude_user uuid, p_variables jsonb, p_dedupe_key text, p_kind text, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_campuses uuid[]; v_who uuid[]; v_direct uuid[] := coalesce(p_user_ids, '{}'::uuid[]); v_all uuid[];
begin
  v_campuses := private.m17_campuses_of(p_kind, p_tenant_id, p_id);
  if v_campuses is null then return jsonb_build_object('emitted', false, 'recipients', 0); end if;
  select coalesce(array_agg(distinct m.user_id), '{}'::uuid[]) into v_who from public.tenant_memberships m
   where m.tenant_id = p_tenant_id and m.status = 'active' and p_roles is not null and m.role::text = any (p_roles)
     and private.m17_campuses_ok(p_tenant_id, m.user_id, v_campuses, false);
  v_all := (select coalesce(array_agg(distinct x), '{}'::uuid[]) from unnest(v_who || v_direct) x);
  if cardinality(v_all) = 0 then return jsonb_build_object('emitted', false, 'recipients', 0); end if;
  return public.proc_notify_v1(p_tenant_id, p_template_key, null, v_all, p_exclude_user, p_variables, p_dedupe_key);
end $$;
revoke all on function public.proc_notify_scoped_v1(uuid, text, text[], uuid[], uuid, jsonb, text, text, uuid) from public, anon, authenticated;
grant execute on function public.proc_notify_scoped_v1(uuid, text, text[], uuid[], uuid, jsonb, text, text, uuid) to service_role;
