-- DronaIQ Module 12 / 012001 — Finance & Accounting (Complete Backend Completion)
--
-- Strictly additive migration in Module 12's dedicated `012xxx` namespace
-- (collision-free with base 001..046, M25 047/025002, M09 048..051, M10 010xxx, M11 011xxx).
-- Preserves 100% of existing 035 (chart_of_accounts, financial_years, accounting_periods,
-- journal_entries, journal_entry_lines, bank_accounts, reconciliation_matches) and
-- 036 (budgets, vendors, purchase_orders, grn, vendor_invoices, forecasts, anomalies).
--
-- Security & Integrity Invariants:
--  * ENABLE + FORCE ROW LEVEL SECURITY on all 6 new tenant-scoped tables.
--  * tenant_id uuid not null references public.tenants(id) on delete cascade + tenant-leading indexes.
--  * All money in integer paise (bigint). Balanced double-entry enforced via public.post_journal_entry.
--  * Clients (authenticated) are SELECT-only; PUBLIC/anon receive zero privileges.
--  * Every SECURITY DEFINER function pins SET search_path = '' and grants EXECUTE to service_role only.

-- ---------------------------------------------------------------------------
-- 0. Additive campus / cost-centre dimension columns on journal_entry_lines
-- ---------------------------------------------------------------------------
alter table public.journal_entry_lines
  add column if not exists campus_code    text not null default '',
  add column if not exists cost_centre_id uuid;

-- ---------------------------------------------------------------------------
-- 1. Cost centres (multi-campus accounting without duplicating campus authority)
-- ---------------------------------------------------------------------------
create table public.cost_centres (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
  name        text not null check (length(btrim(name)) between 2 and 120),
  campus_code text not null default '',
  parent_id   uuid,
  is_active   boolean not null default true,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  constraint cost_centres_unique unique (tenant_id, code),
  constraint cost_centres_tenant_id_id unique (tenant_id, id),
  constraint cost_centres_not_own_parent check (parent_id is null or parent_id <> id),
  foreign key (tenant_id, parent_id) references public.cost_centres (tenant_id, id) on delete set null (parent_id)
);
create index cost_centres_tenant_campus_idx on public.cost_centres (tenant_id, campus_code, is_active);

alter table public.cost_centres enable row level security;
alter table public.cost_centres force  row level security;
revoke all on public.cost_centres from public, anon, authenticated, service_role;
grant select on public.cost_centres to authenticated;
grant select, insert, update on public.cost_centres to service_role;
create policy cost_centres_select_finance on public.cost_centres for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 2. Configurable GST & TDS tax codes
-- ---------------------------------------------------------------------------
create table public.tax_codes (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  code              text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
  name              text not null check (length(btrim(name)) between 2 and 120),
  tax_type          text not null check (tax_type in ('gst', 'cgst', 'sgst', 'igst', 'tds', 'cess', 'exempt')),
  rate_bps          integer not null check (rate_bps between 0 and 10000),
  ledger_account_id uuid not null,
  is_active         boolean not null default true,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  constraint tax_codes_unique unique (tenant_id, code),
  constraint tax_codes_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, ledger_account_id) references public.chart_of_accounts (tenant_id, id) on delete restrict
);
create index tax_codes_tenant_type_idx on public.tax_codes (tenant_id, tax_type, is_active);

alter table public.tax_codes enable row level security;
alter table public.tax_codes force  row level security;
revoke all on public.tax_codes from public, anon, authenticated, service_role;
grant select on public.tax_codes to authenticated;
grant select, insert, update on public.tax_codes to service_role;
create policy tax_codes_select_finance on public.tax_codes for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- 3. Income, expense, payment, receipt & contra vouchers (maker-checker)
-- ---------------------------------------------------------------------------
create table public.finance_vouchers (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  voucher_no        text not null,
  voucher_type      text not null check (voucher_type in ('income', 'expense', 'payment', 'receipt', 'contra')),
  voucher_date      date not null,
  campus_code       text not null default '',
  cost_centre_id    uuid,
  party_name        text,
  debit_account_id  uuid not null,
  credit_account_id uuid not null,
  base_amount_paise bigint not null check (base_amount_paise > 0),
  tax_code_id       uuid,
  tax_amount_paise  bigint not null default 0 check (tax_amount_paise >= 0),
  tds_code_id       uuid,
  tds_amount_paise  bigint not null default 0 check (tds_amount_paise >= 0),
  net_amount_paise  bigint generated always as (base_amount_paise + tax_amount_paise - tds_amount_paise) stored,
  narration         text not null check (length(btrim(narration)) between 3 and 500),
  status            text not null default 'pending_approval' check (status in ('draft', 'pending_approval', 'posted', 'rejected', 'cancelled')),
  journal_entry_id  uuid,
  idempotency_key   text not null check (length(btrim(idempotency_key)) between 4 and 160),
  created_by        uuid not null,
  approved_by       uuid,
  decision_reason   text,
  decided_at        timestamptz,
  created_at        timestamptz not null default now(),
  constraint finance_vouchers_no_unique unique (tenant_id, voucher_no),
  constraint finance_vouchers_idem_unique unique (tenant_id, idempotency_key),
  constraint finance_vouchers_distinct_accounts check (debit_account_id <> credit_account_id),
  constraint finance_vouchers_maker_checker check (approved_by is null or approved_by <> created_by),
  constraint finance_vouchers_tds_cap check (tds_amount_paise <= base_amount_paise + tax_amount_paise),
  foreign key (tenant_id, cost_centre_id) references public.cost_centres (tenant_id, id) on delete set null (cost_centre_id),
  foreign key (tenant_id, debit_account_id) references public.chart_of_accounts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, credit_account_id) references public.chart_of_accounts (tenant_id, id) on delete restrict,
  foreign key (tenant_id, tax_code_id) references public.tax_codes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, tds_code_id) references public.tax_codes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, journal_entry_id) references public.journal_entries (tenant_id, id) on delete restrict
);
create index finance_vouchers_lookup_idx on public.finance_vouchers (tenant_id, voucher_date desc, status, voucher_type);

alter table public.finance_vouchers enable row level security;
alter table public.finance_vouchers force  row level security;
revoke all on public.finance_vouchers from public, anon, authenticated, service_role;
grant select on public.finance_vouchers to authenticated;
grant select, insert, update on public.finance_vouchers to service_role;
create policy finance_vouchers_select_finance on public.finance_vouchers for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'trustee']));

create function private.guard_posted_voucher_immutable()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.status in ('posted', 'rejected') then
    raise exception 'posted or rejected voucher cannot be deleted' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and old.status = 'posted' then
    raise exception 'posted voucher is immutable; post a reversing journal entry instead' using errcode = '55000';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.guard_posted_voucher_immutable() from public, anon, authenticated;
create trigger finance_vouchers_immutable_guard before update or delete on public.finance_vouchers
  for each row execute function private.guard_posted_voucher_immutable();

-- ---------------------------------------------------------------------------
-- 4. Controlled period reopening requests (maker-checker)
-- ---------------------------------------------------------------------------
create table public.period_reopen_requests (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  period_id       uuid not null,
  reason          text not null check (length(btrim(reason)) between 10 and 500),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by    uuid not null,
  decided_by      uuid,
  decision_reason text,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  constraint period_reopen_maker_checker check (decided_by is null or decided_by <> requested_by),
  foreign key (tenant_id, period_id) references public.accounting_periods (tenant_id, id) on delete cascade
);
create index period_reopen_requests_idx on public.period_reopen_requests (tenant_id, status, created_at desc);

alter table public.period_reopen_requests enable row level security;
alter table public.period_reopen_requests force  row level security;
revoke all on public.period_reopen_requests from public, anon, authenticated, service_role;
grant select on public.period_reopen_requests to authenticated;
grant select, insert, update on public.period_reopen_requests to service_role;
create policy period_reopen_requests_select_finance on public.period_reopen_requests for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- ---------------------------------------------------------------------------
-- 5. Scheduled & recurring journal templates (restart-safe, idempotent)
-- ---------------------------------------------------------------------------
create table public.recurring_journal_templates (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  name          text not null check (length(btrim(name)) between 2 and 120),
  frequency     text not null check (frequency in ('monthly', 'quarterly', 'annual')),
  next_run_date date not null,
  campus_code   text not null default '',
  narration     text not null check (length(btrim(narration)) between 3 and 500),
  lines_json    jsonb not null check (jsonb_typeof(lines_json) = 'array' and jsonb_array_length(lines_json) >= 2),
  is_active     boolean not null default true,
  last_run_at   timestamptz,
  last_entry_id uuid,
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  constraint recurring_journal_templates_unique unique (tenant_id, name),
  foreign key (tenant_id, last_entry_id) references public.journal_entries (tenant_id, id) on delete set null (last_entry_id)
);
create index recurring_journal_templates_due_idx on public.recurring_journal_templates (tenant_id, is_active, next_run_date);

alter table public.recurring_journal_templates enable row level security;
alter table public.recurring_journal_templates force  row level security;
revoke all on public.recurring_journal_templates from public, anon, authenticated, service_role;
grant select on public.recurring_journal_templates to authenticated;
grant select, insert, update on public.recurring_journal_templates to service_role;
create policy recurring_journal_templates_select_finance on public.recurring_journal_templates for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- ---------------------------------------------------------------------------
-- 6. Cross-module event accounting ledger (idempotent bridge for M11/M13/M15/M17)
-- ---------------------------------------------------------------------------
create table public.finance_event_postings (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  source_module    text not null check (source_module in ('m11_fees', 'm13_payroll', 'm15_transport', 'm17_procurement', 'other')),
  source_event_id  text not null check (length(btrim(source_event_id)) between 3 and 200),
  event_type       text not null,
  journal_entry_id uuid not null,
  amount_paise     bigint not null check (amount_paise > 0),
  posted_at        timestamptz not null default now(),
  constraint finance_event_postings_unique unique (tenant_id, source_module, source_event_id),
  foreign key (tenant_id, journal_entry_id) references public.journal_entries (tenant_id, id) on delete restrict
);
create index finance_event_postings_lookup_idx on public.finance_event_postings (tenant_id, source_module, posted_at desc);

alter table public.finance_event_postings enable row level security;
alter table public.finance_event_postings force  row level security;
revoke all on public.finance_event_postings from public, anon, authenticated, service_role;
grant select on public.finance_event_postings to authenticated;
grant select, insert on public.finance_event_postings to service_role;
create policy finance_event_postings_select_finance on public.finance_event_postings for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'trustee']));

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 1: Decide & post voucher (maker-checker + GST/TDS + balanced journal)
-- ---------------------------------------------------------------------------
create function public.fin_voucher_decide_and_post(
  p_tenant_id       uuid,
  p_voucher_id      uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v      public.finance_vouchers%rowtype;
  v_tax  public.tax_codes%rowtype;
  v_tds  public.tax_codes%rowtype;
  v_dim  jsonb;
  v_lines jsonb;
  v_res  jsonb;
  v_jid  uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal']);
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;

  select * into v from public.finance_vouchers where tenant_id = p_tenant_id and id = p_voucher_id for update;
  if not found then raise exception 'voucher not found' using errcode = 'P0404'; end if;
  if v.status <> 'pending_approval' then raise exception 'voucher is already %', v.status using errcode = 'P0409'; end if;
  if v.created_by = p_actor_user_id then
    raise exception 'maker-checker prohibits approving your own voucher' using errcode = 'P0403';
  end if;

  if p_decision = 'rejected' then
    update public.finance_vouchers
       set status = 'rejected', approved_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = now()
     where id = v.id;
    return jsonb_build_object('voucher_id', v.id, 'status', 'rejected');
  end if;

  v_dim := jsonb_build_object('campus_code', v.campus_code, 'cost_centre_id', v.cost_centre_id, 'voucher_no', v.voucher_no);

  -- Build balanced double-entry lines (including GST input/output & TDS payable when configured).
  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v.debit_account_id, 'debit_paise', v.base_amount_paise, 'credit_paise', 0, 'dimension_json', v_dim, 'line_memo', v.narration)
  );

  if v.tax_amount_paise > 0 and v.tax_code_id is not null then
    select * into v_tax from public.tax_codes where tenant_id = p_tenant_id and id = v.tax_code_id;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_tax.ledger_account_id, 'debit_paise', v.tax_amount_paise, 'credit_paise', 0, 'dimension_json', v_dim, 'line_memo', v_tax.code || ' tax')
    );
  end if;

  if v.tds_amount_paise > 0 and v.tds_code_id is not null then
    select * into v_tds from public.tax_codes where tenant_id = p_tenant_id and id = v.tds_code_id;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_tds.ledger_account_id, 'debit_paise', 0, 'credit_paise', v.tds_amount_paise, 'dimension_json', v_dim, 'line_memo', v_tds.code || ' TDS')
    );
  end if;

  v_lines := v_lines || jsonb_build_array(
    jsonb_build_object('account_id', v.credit_account_id, 'debit_paise', 0, 'credit_paise', v.net_amount_paise, 'dimension_json', v_dim, 'line_memo', v.narration)
  );

  v_res := public.post_journal_entry(
    p_tenant_id, v.voucher_date, 'manual', v.id, 'voucher:' || v.id::text,
    v.voucher_type || ' voucher ' || v.voucher_no || ': ' || v.narration,
    v_lines, p_actor_user_id, null
  );
  v_jid := (v_res->>'entry_id')::uuid;

  update public.finance_vouchers
     set status = 'posted', approved_by = p_actor_user_id, decision_reason = btrim(p_decision_reason),
         decided_at = now(), journal_entry_id = v_jid
   where id = v.id;

  perform public.emit_domain_event(
    p_tenant_id, 'finance.voucher.posted',
    jsonb_build_object('schema_version', 1, 'voucher_id', v.id, 'voucher_no', v.voucher_no, 'journal_entry_id', v_jid, 'net_amount_paise', v.net_amount_paise),
    'finance.voucher.posted:' || v.id::text
  );

  return jsonb_build_object('voucher_id', v.id, 'status', 'posted', 'journal_entry_id', v_jid, 'entry_no', v_res->>'entry_no');
end;
$$;
revoke all on function public.fin_voucher_decide_and_post(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fin_voucher_decide_and_post(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 2: Controlled period reopening (maker-checker)
-- ---------------------------------------------------------------------------
create function public.fin_period_reopen_decide(
  p_tenant_id       uuid,
  p_request_id      uuid,
  p_actor_user_id   uuid,
  p_decision        text,
  p_decision_reason text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.period_reopen_requests%rowtype;
  p public.accounting_periods%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal']);
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;

  select * into r from public.period_reopen_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'reopen request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'request is already %', r.status using errcode = 'P0409'; end if;
  if r.requested_by = p_actor_user_id then
    raise exception 'maker-checker prohibits deciding your own period reopen request' using errcode = 'P0403';
  end if;

  update public.period_reopen_requests
     set status = p_decision, decided_by = p_actor_user_id, decision_reason = btrim(p_decision_reason), decided_at = now()
   where id = r.id;

  if p_decision = 'approved' then
    select * into p from public.accounting_periods where tenant_id = p_tenant_id and id = r.period_id for update;
    if p.status = 'open' then
      return jsonb_build_object('request_id', r.id, 'period_id', r.period_id, 'status', 'approved', 'period_status', 'open');
    end if;
    update public.accounting_periods set status = 'open' where id = p.id;
    update public.financial_years set status = 'open', updated_at = now()
     where tenant_id = p_tenant_id and id = p.financial_year_id and status in ('closing', 'closed');
    perform private.audit(p_tenant_id, 'finance.period_reopened_controlled', 'accounting_period', p.id::text,
      jsonb_build_object('request_id', r.id, 'reason', r.reason, 'prev_status', p.status), p_actor_user_id, private.fin_actor_role(p_tenant_id, p_actor_user_id));
    perform public.emit_domain_event(
      p_tenant_id, 'finance.period.reopened',
      jsonb_build_object('schema_version', 1, 'period_id', p.id, 'request_id', r.id, 'prev_status', p.status),
      'finance.period.reopened:' || r.id::text
    );
  end if;

  return jsonb_build_object('request_id', r.id, 'period_id', r.period_id, 'status', p_decision);
end;
$$;
revoke all on function public.fin_period_reopen_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.fin_period_reopen_decide(uuid, uuid, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 3: Idempotent scheduled/recurring journal execution
-- ---------------------------------------------------------------------------
create function public.fin_run_recurring_journals(
  p_tenant_id     uuid,
  p_as_of         date,
  p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t     public.recurring_journal_templates%rowtype;
  v_res jsonb;
  v_jid uuid;
  v_cnt integer := 0;
  v_nxt date;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal', 'accountant', 'system']);
  for t in
    select * from public.recurring_journal_templates
     where tenant_id = p_tenant_id and is_active = true and next_run_date <= p_as_of
     order by next_run_date, created_at
     for update
  loop
    v_res := public.post_journal_entry(
      p_tenant_id, t.next_run_date, 'manual', t.id,
      'recurring:' || t.id::text || ':' || t.next_run_date::text,
      t.narration,
      (select coalesce(jsonb_agg(l || jsonb_build_object('dimension_json', coalesce(l->'dimension_json', '{}'::jsonb) || jsonb_build_object('campus_code', t.campus_code))), '[]'::jsonb)
         from jsonb_array_elements(t.lines_json) l),
      p_actor_user_id, null
    );
    v_jid := (v_res->>'entry_id')::uuid;

    v_nxt := case t.frequency
      when 'monthly' then (t.next_run_date + interval '1 month')::date
      when 'quarterly' then (t.next_run_date + interval '3 months')::date
      else (t.next_run_date + interval '1 year')::date
    end;
    update public.recurring_journal_templates
       set next_run_date = v_nxt, last_run_at = now(), last_entry_id = v_jid
     where id = t.id;
    v_cnt := v_cnt + 1;
  end loop;
  return jsonb_build_object('posted_count', v_cnt, 'as_of', p_as_of);
end;
$$;
revoke all on function public.fin_run_recurring_journals(uuid, date, uuid) from public, anon, authenticated;
grant execute on function public.fin_run_recurring_journals(uuid, date, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- ATOMIC RPC 4: Idempotent cross-module event posting bridge (M11/M13/M15/M17)
-- ---------------------------------------------------------------------------
create function public.fin_post_module_event(
  p_tenant_id       uuid,
  p_source_module   text,
  p_source_event_id text,
  p_event_type      text,
  p_entry_date      date,
  p_narration       text,
  p_lines           jsonb,
  p_amount_paise    bigint,
  p_campus_code     text default '',
  p_actor_user_id   uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.finance_event_postings%rowtype;
  v_source_type text;
  v_res jsonb;
  v_jid uuid;
begin
  select * into v_existing from public.finance_event_postings
   where tenant_id = p_tenant_id and source_module = p_source_module and source_event_id = p_source_event_id;
  if found then
    return jsonb_build_object('journal_entry_id', v_existing.journal_entry_id, 'replayed', true);
  end if;

  v_source_type := case p_event_type
    when 'fee.payment.received' then 'fee_payment'
    when 'fee.demand.generated' then 'fee_demand'
    when 'fee.payment.reversed' then 'manual'
    else 'manual'
  end;

  v_res := public.post_journal_entry(
    p_tenant_id, p_entry_date, v_source_type, null,
    'evt:' || p_source_module || ':' || p_source_event_id,
    p_narration,
    case when coalesce(p_campus_code, '') <> '' then
      (select coalesce(jsonb_agg(l || jsonb_build_object('dimension_json', coalesce(l->'dimension_json', '{}'::jsonb) || jsonb_build_object('campus_code', p_campus_code))), '[]'::jsonb)
         from jsonb_array_elements(p_lines) l)
    else p_lines end,
    p_actor_user_id, null
  );
  v_jid := (v_res->>'entry_id')::uuid;

  insert into public.finance_event_postings (tenant_id, source_module, source_event_id, event_type, journal_entry_id, amount_paise)
  values (p_tenant_id, p_source_module, p_source_event_id, p_event_type, v_jid, p_amount_paise);

  return jsonb_build_object('journal_entry_id', v_jid, 'entry_no', v_res->>'entry_no', 'replayed', false);
end;
$$;
revoke all on function public.fin_post_module_event(uuid, text, text, text, date, text, jsonb, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.fin_post_module_event(uuid, text, text, text, date, text, jsonb, bigint, text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- REPORT RPC 5: Multi-campus financial consolidation
-- ---------------------------------------------------------------------------
create function public.fin_campus_consolidation(
  p_tenant_id         uuid,
  p_financial_year_id uuid,
  p_as_of             date default current_date
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'campus_code', x.campus_code,
    'account_type', x.account_type,
    'debit_paise', x.debit_paise,
    'credit_paise', x.credit_paise,
    'net_paise', x.net_paise
  ) order by x.campus_code, x.account_type), '[]'::jsonb)
  from (
    select coalesce(nullif(l.campus_code, ''), nullif(l.dimension_json->>'campus_code', ''), 'DEFAULT') as campus_code,
           a.account_type,
           sum(l.debit_paise)::bigint as debit_paise,
           sum(l.credit_paise)::bigint as credit_paise,
           case when a.normal_balance = 'debit'
                then (sum(l.debit_paise) - sum(l.credit_paise))::bigint
                else (sum(l.credit_paise) - sum(l.debit_paise))::bigint
           end as net_paise
      from public.journal_entry_lines l
      join public.journal_entries j on j.tenant_id = l.tenant_id and j.id = l.journal_entry_id
      join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
     where l.tenant_id = p_tenant_id
       and j.financial_year_id = p_financial_year_id
       and j.entry_date <= p_as_of
     group by 1, a.account_type, a.normal_balance
  ) x;
$$;
revoke all on function public.fin_campus_consolidation(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fin_campus_consolidation(uuid, uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- REPORT RPC 6: Cash-flow statement from posted bank/clearing movements
-- ---------------------------------------------------------------------------
create function public.fin_cash_flow_statement(
  p_tenant_id         uuid,
  p_financial_year_id uuid,
  p_as_of             date default current_date
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with cash_lines as (
    select j.source_type,
           l.debit_paise,
           l.credit_paise
      from public.journal_entry_lines l
      join public.journal_entries j on j.tenant_id = l.tenant_id and j.id = l.journal_entry_id
      join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
     where l.tenant_id = p_tenant_id
       and j.financial_year_id = p_financial_year_id
       and j.entry_date <= p_as_of
       and a.sub_type in ('bank', 'upi_clearing')
  )
  select jsonb_build_object(
    'financial_year_id', p_financial_year_id,
    'as_of', p_as_of,
    'inflows_paise', coalesce(sum(debit_paise), 0)::bigint,
    'outflows_paise', coalesce(sum(credit_paise), 0)::bigint,
    'net_cash_change_paise', (coalesce(sum(debit_paise), 0) - coalesce(sum(credit_paise), 0))::bigint,
    'operating_net_paise', (coalesce(sum(debit_paise - credit_paise) filter (where source_type in ('fee_payment', 'fee_demand', 'refund', 'gateway_settlement', 'bank_reconciliation', 'manual', 'reversal')), 0))::bigint,
    'opening_balance_paise', (coalesce(sum(debit_paise - credit_paise) filter (where source_type = 'opening_balance'), 0))::bigint
  )
  from cash_lines;
$$;
revoke all on function public.fin_cash_flow_statement(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fin_cash_flow_statement(uuid, uuid, date) to service_role;
