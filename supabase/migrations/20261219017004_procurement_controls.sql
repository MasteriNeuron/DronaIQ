-- DronaIQ Module 17 / 017004: procurement controls.
--
-- * Quotation comparison, evaluator scoring and a written justification when the selected vendor is not the lowest price.
-- * A configurable minimum number of quotations per purchase (default 3, a school may set 0-10; 0 switches the rule off). A purchase
--   with fewer needs an audited EXCEPTION decided by a different principal, and each approved exception is single-use.
-- * Invoice journals must reconcile to the invoice amount and use the tenant's payables account (code 2400) / the chosen bank account.
--   Module 12 owns the ledger: post_journal_entry is NOT changed, the checks run before it is called.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.vendor_quotations'::regclass and c.contype in ('u', 'p')
       and (select array_agg(a.attname::text order by a.attname::text) from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) = array['id', 'tenant_id']
  ) then
    alter table public.vendor_quotations add constraint vendor_quotations_m17_tenant_id_id_key unique (tenant_id, id);
  end if;
end $$;

alter table public.vendor_quotations
  add column selected_by uuid,
  add column selected_at timestamptz,
  add column selection_justification text;

create table public.procurement_settings (
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  min_quotations  smallint not null default 3 check (min_quotations between 0 and 10),
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  primary key (tenant_id)
);

create table public.quotation_evaluations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  indent_id       uuid not null,
  quotation_id    uuid not null,
  evaluator_id    uuid not null,
  price_score     smallint not null check (price_score between 1 and 5),
  quality_score   smallint not null check (quality_score between 1 and 5),
  delivery_score  smallint not null check (delivery_score between 1 and 5),
  remarks         text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint quotation_evaluations_one_per_evaluator unique (tenant_id, quotation_id, evaluator_id),
  foreign key (tenant_id, indent_id) references public.purchase_indents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, quotation_id) references public.vendor_quotations (tenant_id, id) on delete cascade
);

create table public.procurement_quotation_exceptions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  indent_id        uuid,
  vendor_id        uuid,
  reason           text not null,
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by     uuid not null,
  decided_by       uuid,
  decided_at       timestamptz,
  decision_note    text,
  used_by_po_id    uuid,
  created_at       timestamptz not null default now(),
  constraint procurement_exception_reason check (length(btrim(reason)) >= 15),
  constraint procurement_exception_target check (indent_id is not null or vendor_id is not null),
  constraint procurement_exception_two_people check (decided_by is null or decided_by <> requested_by),
  constraint procurement_exception_decided check ((status = 'pending') = (decided_by is null)),
  constraint procurement_exception_used check (used_by_po_id is null or status = 'approved'),
  foreign key (tenant_id, indent_id) references public.purchase_indents (tenant_id, id) on delete restrict,
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id) on delete restrict,
  foreign key (tenant_id, used_by_po_id) references public.purchase_orders (tenant_id, id) on delete restrict
);
create index procurement_exceptions_idx on public.procurement_quotation_exceptions (tenant_id, status, created_at desc);
create unique index procurement_exceptions_one_use on public.procurement_quotation_exceptions (tenant_id, used_by_po_id) where used_by_po_id is not null;

do $$
declare t text;
begin
  foreach t in array array['procurement_settings', 'quotation_evaluations', 'procurement_quotation_exceptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']))$p$, t || '_select_staff', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create function private.proc_min_quotations(p_tenant_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$ select coalesce((select min_quotations::integer from public.procurement_settings where tenant_id = p_tenant_id), 3) $$;
revoke all on function private.proc_min_quotations(uuid) from public, anon, authenticated;

create function public.proc_settings_get_v1(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('min_quotations', private.proc_min_quotations(p_tenant_id),
                            'source', case when exists (select 1 from public.procurement_settings where tenant_id = p_tenant_id) then 'configured' else 'default' end);
$$;

create function public.proc_settings_set_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer := (p_data->>'min_quotations')::integer; v_old integer := private.proc_min_quotations(p_tenant_id);
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  if v_n is null or v_n < 0 or v_n > 10 then raise exception 'min_quotations must be between 0 and 10' using errcode = '22023'; end if;
  insert into public.procurement_settings (tenant_id, min_quotations, updated_by) values (p_tenant_id, v_n, p_actor)
  on conflict (tenant_id) do update set min_quotations = excluded.min_quotations, updated_by = p_actor, updated_at = now();
  perform private.audit(p_tenant_id, 'procurement.min_quotations_set', 'procurement_settings', p_tenant_id::text, jsonb_build_object('from', v_old, 'to', v_n), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.proc_settings_get_v1(p_tenant_id);
end $$;

-- ---------------------------------------------------------------------------
-- Comparison, evaluation, selection
-- ---------------------------------------------------------------------------
create function public.fin_quotation_evaluate_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q public.vendor_quotations%rowtype; v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  select * into q from public.vendor_quotations where id = (p_data->>'quotation_id')::uuid and tenant_id = p_tenant_id;
  if not found then raise exception 'quotation not found' using errcode = 'P0404'; end if;
  insert into public.quotation_evaluations (tenant_id, indent_id, quotation_id, evaluator_id, price_score, quality_score, delivery_score, remarks)
  values (p_tenant_id, q.indent_id, q.id, p_actor, (p_data->>'price_score')::smallint, (p_data->>'quality_score')::smallint, (p_data->>'delivery_score')::smallint, nullif(btrim(p_data->>'remarks'), ''))
  on conflict (tenant_id, quotation_id, evaluator_id) do update set price_score = excluded.price_score, quality_score = excluded.quality_score, delivery_score = excluded.delivery_score, remarks = excluded.remarks, updated_at = now()
  returning to_jsonb(quotation_evaluations.*) into v_row;
  perform private.audit(p_tenant_id, 'procurement.quotation_evaluated', 'vendor_quotation', q.id::text, jsonb_build_object('evaluator', p_actor), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

create function public.fin_quotation_compare_v1(p_tenant_id uuid, p_indent_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_rows jsonb; v_min integer := private.proc_min_quotations(p_tenant_id); v_vendors integer; v_lowest uuid;
begin
  if not exists (select 1 from public.purchase_indents where tenant_id = p_tenant_id and id = p_indent_id) then raise exception 'indent not found' using errcode = 'P0404'; end if;
  select (select id from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = p_indent_id order by quoted_total_paise, created_at, id limit 1),
         count(distinct vendor_id) into v_lowest, v_vendors from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = p_indent_id;
  select coalesce(jsonb_agg(x order by (x->>'price_rank')::int), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('quotation_id', q.id, 'vendor_id', q.vendor_id, 'vendor_name', v.name, 'quoted_total_paise', q.quoted_total_paise, 'delivery_days', q.delivery_days,
             'price_rank', rank() over (order by q.quoted_total_paise), 'is_lowest', q.id = v_lowest, 'is_selected', q.is_selected, 'selection_justification', q.selection_justification,
             'evaluations', (select count(*) from public.quotation_evaluations e where e.tenant_id = q.tenant_id and e.quotation_id = q.id),
             'avg_price_score', (select round(avg(price_score), 2) from public.quotation_evaluations e where e.tenant_id = q.tenant_id and e.quotation_id = q.id),
             'avg_quality_score', (select round(avg(quality_score), 2) from public.quotation_evaluations e where e.tenant_id = q.tenant_id and e.quotation_id = q.id),
             'avg_delivery_score', (select round(avg(delivery_score), 2) from public.quotation_evaluations e where e.tenant_id = q.tenant_id and e.quotation_id = q.id)) as x
      from public.vendor_quotations q join public.vendors v on v.tenant_id = q.tenant_id and v.id = q.vendor_id
     where q.tenant_id = p_tenant_id and q.indent_id = p_indent_id) s;
  return jsonb_build_object('indent_id', p_indent_id, 'quotations', v_rows, 'distinct_vendors', v_vendors, 'minimum_required', v_min, 'meets_minimum', v_vendors >= v_min);
end $$;

create function public.fin_quotation_select_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q public.vendor_quotations%rowtype; v_ind public.purchase_indents%rowtype; v_lowest bigint; v_just text := nullif(btrim(coalesce(p_data->>'justification', '')), '');
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  select * into q from public.vendor_quotations where id = (p_data->>'quotation_id')::uuid and tenant_id = p_tenant_id for update;
  if not found then raise exception 'quotation not found' using errcode = 'P0404'; end if;
  select * into v_ind from public.purchase_indents where id = q.indent_id and tenant_id = p_tenant_id for update;
  if v_ind.status not in ('pending_approval', 'approved') then raise exception 'indent is %', v_ind.status using errcode = 'P0409'; end if;
  select min(quoted_total_paise) into v_lowest from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = q.indent_id;
  if q.quoted_total_paise > v_lowest and (v_just is null or length(v_just) < 15) then
    raise exception 'this is not the lowest quotation: give a written justification of at least 15 characters' using errcode = '22023';
  end if;
  update public.vendor_quotations set is_selected = false where tenant_id = p_tenant_id and indent_id = q.indent_id and is_selected;
  update public.vendor_quotations set is_selected = true, selected_by = p_actor, selected_at = now(), selection_justification = v_just where id = q.id;
  perform private.audit(p_tenant_id, 'procurement.quotation_selected', 'vendor_quotation', q.id::text, jsonb_build_object('lowest', q.quoted_total_paise = v_lowest, 'justified', v_just is not null), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.vendor_quotations x where x.id = q.id);
end $$;

-- ---------------------------------------------------------------------------
-- Exceptions to the minimum-quotation rule
-- ---------------------------------------------------------------------------
create function public.fin_procurement_exception_request_v1(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb; v_ind uuid := nullif(p_data->>'indent_id', '')::uuid; v_ven uuid := nullif(p_data->>'vendor_id', '')::uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if v_ind is null and v_ven is null then raise exception 'name the indent or the vendor this exception is for' using errcode = '22023'; end if;
  if v_ind is not null and not exists (select 1 from public.purchase_indents where tenant_id = p_tenant_id and id = v_ind) then raise exception 'indent not found' using errcode = 'P0404'; end if;
  if v_ven is not null and not exists (select 1 from public.vendors where tenant_id = p_tenant_id and id = v_ven) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  insert into public.procurement_quotation_exceptions (tenant_id, indent_id, vendor_id, reason, requested_by)
  values (p_tenant_id, v_ind, v_ven, btrim(p_data->>'reason'), p_actor) returning to_jsonb(procurement_quotation_exceptions.*) into v_row;
  perform private.audit(p_tenant_id, 'procurement.exception_requested', 'procurement_exception', v_row->>'id', jsonb_build_object('indent_id', v_ind, 'vendor_id', v_ven), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

create function public.fin_procurement_exception_decide_v1(p_tenant_id uuid, p_actor uuid, p_exception_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare e public.procurement_quotation_exceptions%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  select * into e from public.procurement_quotation_exceptions where id = p_exception_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'exception not found' using errcode = 'P0404'; end if;
  if e.status <> 'pending' then raise exception 'exception is already %', e.status using errcode = 'P0409'; end if;
  if e.requested_by = p_actor then raise exception 'The person who requested an exception cannot decide it' using errcode = 'P0403'; end if;
  update public.procurement_quotation_exceptions set status = case when p_decision = 'approve' then 'approved' else 'rejected' end, decided_by = p_actor, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = e.id;
  perform private.audit(p_tenant_id, 'procurement.exception_' || case when p_decision = 'approve' then 'approved' else 'rejected' end, 'procurement_exception', e.id::text, jsonb_build_object('requested_by', e.requested_by), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.procurement_quotation_exceptions x where x.id = e.id);
end $$;

create function public.fin_procurement_exceptions_list_v1(p_tenant_id uuid, p_status text, p_limit integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select * from public.procurement_quotation_exceptions e where e.tenant_id = p_tenant_id and (p_status is null or e.status = p_status) order by e.created_at desc, e.id limit greatest(least(coalesce(p_limit, 50), 200), 1)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- PO creation gate (replaces the 017003 version)
-- ---------------------------------------------------------------------------
create or replace function public.fin_po_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid; v_no text; l jsonb; v_n integer := 0; v_sub bigint := 0; v_tax bigint := 0; v_lt bigint; v_ind public.purchase_indents%rowtype; v_ind_id uuid := nullif(p_data->>'indent_id', '')::uuid;
  v_bl uuid := nullif(p_data->>'budget_line_id', '')::uuid; v_item uuid; v_vendor uuid := (p_data->>'vendor_id')::uuid; v_min integer := private.proc_min_quotations(p_tenant_id);
  v_vendors integer := 0; v_vq public.vendor_quotations%rowtype; v_lowest bigint; v_ex uuid; v_need_exception boolean := false;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a purchase order needs at least one line' using errcode = '22023'; end if;
  if not exists (select 1 from public.vendors where tenant_id = p_tenant_id and id = v_vendor) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  if v_ind_id is not null then
    select * into v_ind from public.purchase_indents where id = v_ind_id and tenant_id = p_tenant_id for update;
    if not found then raise exception 'indent not found' using errcode = 'P0404'; end if;
    if v_ind.status <> 'approved' then raise exception 'indent is %, only an approved indent can become an order', v_ind.status using errcode = 'P0409'; end if;
    v_bl := coalesce(v_bl, v_ind.budget_line_id);
  end if;
  if v_bl is not null and not exists (select 1 from public.budget_lines where id = v_bl and tenant_id = p_tenant_id) then raise exception 'budget line not found' using errcode = 'P0404'; end if;

  -- competitive-quotation rule
  if v_min > 0 then
    if v_ind_id is not null then
      select count(distinct vendor_id) into v_vendors from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = v_ind_id;
      select * into v_vq from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = v_ind_id and vendor_id = v_vendor order by is_selected desc, quoted_total_paise limit 1;
      select min(quoted_total_paise) into v_lowest from public.vendor_quotations where tenant_id = p_tenant_id and indent_id = v_ind_id;
      if v_vendors < v_min or v_vq.id is null then
        v_need_exception := true;
      elsif v_vq.quoted_total_paise > v_lowest and (v_vq.selection_justification is null or v_vq.selected_by is null) then
        raise exception 'the chosen vendor is not the lowest quotation: select it with a written justification first' using errcode = 'P0409';
      end if;
    else
      v_need_exception := true;
    end if;
    if v_need_exception then
      select id into v_ex from public.procurement_quotation_exceptions
       where tenant_id = p_tenant_id and status = 'approved' and used_by_po_id is null
         and ((v_ind_id is not null and indent_id = v_ind_id and (vendor_id is null or vendor_id = v_vendor)) or (v_ind_id is null and indent_id is null and vendor_id = v_vendor))
       order by decided_at, id limit 1 for update;
      if v_ex is null then
        raise exception 'at least % quotations from different vendors are required (found %); request an approved exception to proceed', v_min, v_vendors using errcode = 'P0409';
      end if;
    end if;
  end if;

  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_item := nullif(l->>'inventory_item_id', '')::uuid;
    if v_item is not null and not exists (select 1 from public.inventory_items where tenant_id = p_tenant_id and id = v_item) then raise exception 'Inventory item not found' using errcode = 'P0404'; end if;
  end loop;
  select coalesce(sum(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint)), 0)::bigint,
         coalesce(sum(round(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint) * coalesce((x->>'tax_rate_bps')::numeric, 0) / 10000)), 0)::bigint into v_sub, v_tax from jsonb_array_elements(p_data->'lines') x;
  if v_sub + v_tax <= 0 then raise exception 'order total must be positive' using errcode = '22023'; end if;
  v_no := private.fin_next_no(p_tenant_id, (p_data->>'financial_year_id')::uuid, 'PO', 'purchase_orders');
  insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, budget_line_id, subtotal_paise, tax_paise, total_paise, expected_delivery_on, created_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, v_no, v_ind_id, v_vendor, v_bl, v_sub, v_tax, v_sub + v_tax, nullif(p_data->>'expected_delivery_on', '')::date, p_actor) returning id into v_id;
  if v_ex is not null then
    update public.procurement_quotation_exceptions set used_by_po_id = v_id where id = v_ex;
    perform private.audit(p_tenant_id, 'procurement.exception_used', 'procurement_exception', v_ex::text, jsonb_build_object('po_no', v_no), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  end if;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_n := v_n + 1; v_lt := round((l->>'ordered_qty')::numeric * (l->>'unit_price_paise')::bigint)::bigint;
    v_item := nullif(l->>'inventory_item_id', '')::uuid;
    if v_item is null and v_ind_id is not null and nullif(l->>'item_code', '') is not null then
      select (array_agg(il.inventory_item_id))[1] into v_item from public.purchase_indent_lines il
       where il.tenant_id = p_tenant_id and il.indent_id = v_ind_id and il.item_code = l->>'item_code' and il.inventory_item_id is not null
       having count(distinct il.inventory_item_id) = 1;
    end if;
    insert into public.purchase_order_lines (tenant_id, po_id, line_no, item_name, item_code, ordered_qty, unit, unit_price_paise, tax_rate_bps, line_total_paise, inventory_item_id)
    values (p_tenant_id, v_id, v_n, l->>'item_name', nullif(l->>'item_code', ''), (l->>'ordered_qty')::numeric, coalesce(l->>'unit', 'pcs'), (l->>'unit_price_paise')::bigint, coalesce((l->>'tax_rate_bps')::integer, 0), v_lt, v_item);
  end loop;
  if v_ind_id is not null then update public.purchase_indents set status = 'converted_to_po', updated_at = now() where id = v_ind_id; end if;
  perform private.audit(p_tenant_id, 'procurement.po_created', 'purchase_order', v_id::text, jsonb_build_object('po_no', v_no, 'total_paise', v_sub + v_tax, 'exception_used', v_ex is not null), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_po_get(p_tenant_id, v_id);
end $$;
revoke all on function public.fin_po_create(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_po_create(uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Journal reconciliation for invoice and payment journals
-- ---------------------------------------------------------------------------
-- Every line is resolved to an account (account_id, or account_code looked up in the tenant's chart). Debits and credits must each equal
-- the invoice total. When an account list is given, every debit (or credit) line must use one of those accounts.
create function private.proc_assert_journal(p_tenant_id uuid, p_lines jsonb, p_total bigint, p_debit_accounts uuid[], p_credit_accounts uuid[])
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare l jsonb; v_acc uuid; v_d bigint := 0; v_c bigint := 0; v_dr bigint; v_cr bigint;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then raise exception 'the journal needs at least two lines' using errcode = '22023'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_dr := coalesce((l->>'debit_paise')::bigint, 0); v_cr := coalesce((l->>'credit_paise')::bigint, 0);
    v_acc := nullif(l->>'account_id', '')::uuid;
    if v_acc is null and nullif(l->>'account_code', '') is not null then
      select id into v_acc from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = l->>'account_code';
    end if;
    if v_acc is null then raise exception 'every journal line needs an account' using errcode = '22023'; end if;
    if v_dr > 0 and p_debit_accounts is not null and not (v_acc = any (p_debit_accounts)) then raise exception 'a debit line uses an account that is not allowed for this journal' using errcode = '22023'; end if;
    if v_cr > 0 and p_credit_accounts is not null and not (v_acc = any (p_credit_accounts)) then raise exception 'a credit line uses an account that is not allowed for this journal' using errcode = '22023'; end if;
    v_d := v_d + v_dr; v_c := v_c + v_cr;
  end loop;
  if v_d <> p_total or v_c <> p_total then
    raise exception 'the journal (debits %, credits %) does not reconcile to the invoice amount %', v_d, v_c, p_total using errcode = '22023';
  end if;
end $$;
revoke all on function private.proc_assert_journal(uuid, jsonb, bigint, uuid[], uuid[]) from public, anon, authenticated;

create or replace function public.fin_invoice_match_commit(p_tenant_id uuid, p_actor uuid, p_invoice_id uuid, p_result jsonb, p_override_reason text, p_journal jsonb, p_anomalies jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.vendor_invoices%rowtype; v_role text; v_passed boolean := (p_result->>'passed')::boolean; v_override boolean := false; v_status text; v_j jsonb; a jsonb; v_n integer := 0; v_payable uuid;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  select * into i from public.vendor_invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;
  if i.payment_status in ('paid', 'cancelled') then raise exception 'invoice is already %', i.payment_status using errcode = 'P0409'; end if;
  if i.match_status in ('matched', 'override_approved') then raise exception 'invoice is already %', i.match_status using errcode = 'P0409'; end if;
  if not v_passed and p_override_reason is not null then
    if v_role not in ('super_admin', 'principal') then raise exception 'only the principal can override a 3-way match exception' using errcode = '42501'; end if;
    if length(btrim(p_override_reason)) < 5 then raise exception 'an override needs a written reason' using errcode = '22023'; end if;
    v_override := true;
  end if;
  v_status := case when v_passed then 'matched' when v_override then 'override_approved' else 'discrepancy' end;
  if v_status in ('matched', 'override_approved') and p_journal is not null and jsonb_typeof(p_journal) = 'object' then
    select id into v_payable from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = '2400' and is_active;
    if v_payable is null then raise exception 'the chart of accounts has no active payables account (2400)' using errcode = '22023'; end if;
    -- the vendor payable (credit side) must carry the full invoice amount, and the whole journal must reconcile to it
    perform private.proc_assert_journal(p_tenant_id, p_journal->'lines', i.total_paise, null, array[v_payable]);
  end if;
  insert into public.invoice_matching_results (tenant_id, vendor_invoice_id, po_id, grn_ids, passed, qty_discrepancies_json, price_discrepancies_json, total_variance_paise, override_by, override_reason)
  values (p_tenant_id, i.id, i.po_id, coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_result->'grn_ids', '[]'::jsonb)) x), array[]::uuid[]), v_passed, coalesce(p_result->'qty_discrepancies', '[]'::jsonb),
          coalesce(p_result->'price_discrepancies', '[]'::jsonb), coalesce((p_result->>'total_variance_paise')::bigint, 0), case when v_override then p_actor end, case when v_override then btrim(p_override_reason) end);
  if v_status in ('matched', 'override_approved') and p_journal is not null and jsonb_typeof(p_journal) = 'object' then
    v_j := public.post_journal_entry(p_tenant_id, (p_journal->>'entry_date')::date, 'manual', i.id, p_journal->>'idempotency_key', p_journal->>'narration', p_journal->'lines', p_actor, null);
    update public.vendor_invoices set payable_journal_id = (v_j->>'entry_id')::uuid where id = i.id;
  end if;
  update public.vendor_invoices set match_status = v_status, payment_status = case when v_status in ('matched', 'override_approved') then 'approved_for_payment' else payment_status end, updated_at = now() where id = i.id;
  for a in select * from jsonb_array_elements(coalesce(p_anomalies, '[]'::jsonb)) loop
    insert into public.financial_anomalies (tenant_id, rule_code, rule_version, severity, source_type, source_id, explanation, evidence_json)
    values (p_tenant_id, a->>'rule_code', coalesce(a->>'rule_version', 'v1'), a->>'severity', a->>'source_type', (a->>'source_id')::uuid, a->>'explanation', coalesce(a->'evidence_json', '{}'::jsonb))
    on conflict (tenant_id, rule_code, source_type, source_id) do nothing;
    v_n := v_n + 1;
  end loop;
  perform private.audit(p_tenant_id, 'procurement.invoice_matched', 'vendor_invoice', i.id::text, jsonb_build_object('result', v_status, 'variance_paise', p_result->'total_variance_paise', 'override', v_override), p_actor, v_role);
  return jsonb_build_object('invoice_id', i.id, 'match_status', v_status, 'passed', v_passed, 'payable_journal_id', v_j->>'entry_id', 'anomalies_flagged', v_n);
end $$;
revoke all on function public.fin_invoice_match_commit(uuid, uuid, uuid, jsonb, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fin_invoice_match_commit(uuid, uuid, uuid, jsonb, text, jsonb, jsonb) to service_role;

create or replace function public.fin_invoice_release_payment(p_tenant_id uuid, p_actor uuid, p_invoice_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.vendor_invoices%rowtype; po public.purchase_orders%rowtype; c public.budget_commitments%rowtype; v_j jsonb; v_paid_before bigint; v_liquidate bigint := 0; v_remaining bigint; v_bank public.bank_accounts%rowtype; v_payable uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into i from public.vendor_invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;
  if i.payment_status <> 'approved_for_payment' or i.match_status not in ('matched', 'override_approved') then raise exception 'invoice is % / %, it cannot be paid', i.match_status, i.payment_status using errcode = 'P0409'; end if;
  select * into v_bank from public.bank_accounts where tenant_id = p_tenant_id and id = (p_data->>'bank_account_id')::uuid and is_active;
  if not found then raise exception 'bank account not found' using errcode = 'P0404'; end if;
  select id into v_payable from public.chart_of_accounts where tenant_id = p_tenant_id and account_code = '2400' and is_active;
  if v_payable is null then raise exception 'the chart of accounts has no active payables account (2400)' using errcode = '22023'; end if;
  -- payment clears the vendor payable and credits the chosen bank account, for exactly the invoice amount
  perform private.proc_assert_journal(p_tenant_id, p_data->'journal'->'lines', i.total_paise, array[v_payable], array[v_bank.coa_account_id]);
  v_j := public.post_journal_entry(p_tenant_id, (p_data->'journal'->>'entry_date')::date, 'manual', i.id, p_data->'journal'->>'idempotency_key', p_data->'journal'->>'narration', p_data->'journal'->'lines', p_actor, null);
  select * into po from public.purchase_orders where id = i.po_id and tenant_id = p_tenant_id for update;
  select coalesce(sum(total_paise), 0) into v_paid_before from public.vendor_invoices where tenant_id = p_tenant_id and po_id = i.po_id and payment_status = 'paid' and id <> i.id;
  v_remaining := greatest(po.total_paise - v_paid_before, 0);
  v_liquidate := least(i.total_paise, v_remaining);
  if po.budget_line_id is not null then
    select * into c from public.budget_commitments where tenant_id = p_tenant_id and source_type = 'purchase_order' and source_id = po.id for update;
    update public.budget_lines set actual_spent_paise = actual_spent_paise + i.total_paise,
           committed_paise = case when c.id is not null and c.status = 'active' then greatest(committed_paise - v_liquidate, 0) else committed_paise end, updated_at = now()
     where id = po.budget_line_id and tenant_id = p_tenant_id;
    if c.id is not null and c.status = 'active' and v_paid_before + i.total_paise >= po.total_paise then update public.budget_commitments set status = 'liquidated', updated_at = now() where id = c.id; end if;
  end if;
  update public.vendor_invoices set payment_status = 'paid', payment_journal_id = (v_j->>'entry_id')::uuid, updated_at = now() where id = i.id;
  if po.status = 'fully_received' and v_paid_before + i.total_paise >= po.total_paise then update public.purchase_orders set status = 'closed', updated_at = now() where id = po.id; end if;
  perform private.audit(p_tenant_id, 'procurement.payment_released', 'vendor_invoice', i.id::text, jsonb_build_object('invoice_no', i.invoice_no, 'total_paise', i.total_paise, 'liquidated_paise', v_liquidate), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('invoice_id', i.id, 'payment_status', 'paid', 'payment_journal_id', v_j->>'entry_id', 'entry_no', v_j->>'entry_no', 'liquidated_paise', v_liquidate);
end $$;
revoke all on function public.fin_invoice_release_payment(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_invoice_release_payment(uuid, uuid, uuid, jsonb) to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'proc_settings_get_v1(uuid)', 'proc_settings_set_v1(uuid, uuid, jsonb)', 'fin_quotation_evaluate_v1(uuid, uuid, jsonb)', 'fin_quotation_compare_v1(uuid, uuid)', 'fin_quotation_select_v1(uuid, uuid, jsonb)',
    'fin_procurement_exception_request_v1(uuid, uuid, jsonb)', 'fin_procurement_exception_decide_v1(uuid, uuid, uuid, text, text)', 'fin_procurement_exceptions_list_v1(uuid, text, integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Static copies of what the loops above did, so the migration source guard and a reader can see each one. Same end state.
alter table public.procurement_settings enable row level security;
alter table public.procurement_settings force row level security;
revoke all on public.procurement_settings from public, anon, authenticated, service_role;
grant select on public.procurement_settings to authenticated;
grant select, insert, update, delete on public.procurement_settings to service_role;
alter table public.quotation_evaluations enable row level security;
alter table public.quotation_evaluations force row level security;
revoke all on public.quotation_evaluations from public, anon, authenticated, service_role;
grant select on public.quotation_evaluations to authenticated;
grant select, insert, update, delete on public.quotation_evaluations to service_role;
alter table public.procurement_quotation_exceptions enable row level security;
alter table public.procurement_quotation_exceptions force row level security;
revoke all on public.procurement_quotation_exceptions from public, anon, authenticated, service_role;
grant select on public.procurement_quotation_exceptions to authenticated;
grant select, insert, update, delete on public.procurement_quotation_exceptions to service_role;
revoke all on function public.proc_settings_get_v1(uuid) from public, anon, authenticated;
grant execute on function public.proc_settings_get_v1(uuid) to service_role;
revoke all on function public.proc_settings_set_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.proc_settings_set_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.fin_quotation_evaluate_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_quotation_evaluate_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.fin_quotation_compare_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fin_quotation_compare_v1(uuid, uuid) to service_role;
revoke all on function public.fin_quotation_select_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_quotation_select_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.fin_procurement_exception_request_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fin_procurement_exception_request_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.fin_procurement_exception_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fin_procurement_exception_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.fin_procurement_exceptions_list_v1(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.fin_procurement_exceptions_list_v1(uuid, text, integer) to service_role;
