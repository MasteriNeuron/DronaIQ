-- DronaIQ Phase 3B / 036 — Budget control and commitments, source-to-pay procurement with 3-way invoice matching,
-- deterministic cash-flow forecasts and scenarios, and financial anomaly review queues.
--
-- Builds on 035 (chart of accounts, financial years, journal, bank accounts). All amounts are integer paise (bigint).
-- Human-in-the-loop: purchase orders, budget revisions, 3-way exception overrides, vendor payments and anomaly resolutions are
-- decisions only a person with the right role can take; the database re-checks the actor's role inside every RPC.
-- SQLSTATEs: P0404 not found, P0409 wrong state / duplicate, P0417 budget shortfall, 22023 invalid, 42501 not allowed.

-- ---------------------------------------------------------------------------
-- A. Budgets and commitments
-- ---------------------------------------------------------------------------
create table public.budgets (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  financial_year_id     uuid not null,
  name                  text not null,
  scope_type            text not null default 'school',
  department_name       text,
  status                text not null default 'draft',
  total_allocated_paise bigint not null default 0,
  approved_by           uuid,
  approved_at           timestamptz,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint budgets_scope check (scope_type in ('school', 'department', 'activity')),
  constraint budgets_status check (status in ('draft', 'approved', 'locked')),
  constraint budgets_total check (total_allocated_paise >= 0),
  constraint budgets_name check (length(btrim(name)) between 1 and 120),
  constraint budgets_name_unique unique (tenant_id, financial_year_id, name),
  constraint budgets_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id)
);

create table public.budget_lines (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  budget_id           uuid not null,
  coa_account_id      uuid not null,
  category_label      text not null,
  allocated_paise     bigint not null,
  revised_paise       bigint not null,
  committed_paise     bigint not null default 0,
  actual_spent_paise  bigint not null default 0,
  available_paise     bigint generated always as (revised_paise - committed_paise - actual_spent_paise) stored,
  alert_threshold_pct smallint not null default 85,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint budget_lines_amounts check (allocated_paise >= 0 and revised_paise >= 0 and committed_paise >= 0 and actual_spent_paise >= 0),
  constraint budget_lines_threshold check (alert_threshold_pct between 1 and 100),
  constraint budget_lines_label check (length(btrim(category_label)) > 0),
  constraint budget_lines_unique unique (tenant_id, budget_id, coa_account_id),
  constraint budget_lines_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, budget_id)      references public.budgets (tenant_id, id) on delete cascade,
  foreign key (tenant_id, coa_account_id) references public.chart_of_accounts (tenant_id, id)
);
create index budget_lines_account_idx on public.budget_lines (tenant_id, coa_account_id);

create table public.budget_revisions (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  budget_line_id uuid not null,
  previous_paise bigint not null,
  new_paise      bigint not null,
  delta_paise    bigint not null,
  reason         text not null,
  approved_by    uuid not null,
  approved_at    timestamptz not null default now(),
  constraint budget_revisions_delta check (delta_paise = new_paise - previous_paise),
  constraint budget_revisions_reason check (length(btrim(reason)) >= 3),
  foreign key (tenant_id, budget_line_id) references public.budget_lines (tenant_id, id) on delete cascade
);
create index budget_revisions_line_idx on public.budget_revisions (tenant_id, budget_line_id, approved_at desc);

create table public.budget_commitments (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  budget_line_id uuid not null,
  source_type    text not null,
  source_id      uuid not null,
  amount_paise   bigint not null,
  status         text not null default 'active',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint budget_commitments_source check (source_type in ('purchase_order', 'manual_encumbrance')),
  constraint budget_commitments_amount check (amount_paise > 0),
  constraint budget_commitments_status check (status in ('active', 'liquidated', 'released')),
  constraint budget_commitments_unique unique (tenant_id, source_type, source_id),
  foreign key (tenant_id, budget_line_id) references public.budget_lines (tenant_id, id) on delete cascade
);
create index budget_commitments_line_idx on public.budget_commitments (tenant_id, budget_line_id, status);

-- ---------------------------------------------------------------------------
-- B. Procurement
-- ---------------------------------------------------------------------------
create table public.vendors (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  vendor_code         text not null,
  name                text not null,
  gstin               text,
  pan_number          text,
  contact_name        text,
  contact_phone       text,
  contact_email       text,
  bank_account_last4  text,
  bank_ifsc           text,
  payment_terms_days  smallint not null default 30,
  is_approved         boolean not null default false,
  status              text not null default 'active',
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint vendors_code unique (tenant_id, vendor_code),
  constraint vendors_tenant_id_id unique (tenant_id, id),
  constraint vendors_status check (status in ('active', 'suspended', 'blacklisted')),
  constraint vendors_name check (length(btrim(name)) between 1 and 160),
  constraint vendors_terms check (payment_terms_days between 0 and 365),
  constraint vendors_gstin check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  constraint vendors_pan check (pan_number is null or pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint vendors_last4 check (bank_account_last4 is null or bank_account_last4 ~ '^[0-9]{4}$'),
  constraint vendors_ifsc check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$')
);

create table public.purchase_indents (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  financial_year_id     uuid not null,
  indent_no             text not null,
  department_name       text not null,
  budget_line_id        uuid,
  purpose               text not null,
  estimated_total_paise bigint not null,
  budget_check_status   text not null default 'no_budget_linked',
  status                text not null default 'pending_approval',
  requested_by          uuid not null,
  approved_by           uuid,
  approval_note         text,
  approved_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint purchase_indents_total check (estimated_total_paise >= 0),
  constraint purchase_indents_check check (budget_check_status in ('within_budget', 'shortfall_requires_approval', 'no_budget_linked')),
  constraint purchase_indents_status check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'converted_to_po', 'cancelled')),
  constraint purchase_indents_no unique (tenant_id, indent_no),
  constraint purchase_indents_tenant_id_id unique (tenant_id, id),
  constraint purchase_indents_dept check (length(btrim(department_name)) > 0 and length(btrim(purpose)) > 0),
  constraint purchase_indents_maker_checker check (approved_by is null or approved_by <> requested_by),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id),
  foreign key (tenant_id, budget_line_id)    references public.budget_lines (tenant_id, id)
);
create index purchase_indents_status_idx on public.purchase_indents (tenant_id, status, created_at desc);

create table public.purchase_indent_lines (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  indent_id                  uuid not null,
  line_no                    smallint not null,
  item_name                  text not null,
  item_code                  text,
  quantity                   numeric(10,2) not null,
  unit                       text not null default 'pcs',
  estimated_unit_price_paise bigint not null,
  line_total_paise           bigint not null,
  constraint purchase_indent_lines_qty check (quantity > 0),
  constraint purchase_indent_lines_amounts check (estimated_unit_price_paise >= 0 and line_total_paise >= 0),
  constraint purchase_indent_lines_unique unique (tenant_id, indent_id, line_no),
  foreign key (tenant_id, indent_id) references public.purchase_indents (tenant_id, id) on delete cascade
);

create table public.vendor_quotations (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  indent_id              uuid not null,
  vendor_id              uuid not null,
  quote_ref              text,
  quoted_total_paise     bigint not null,
  valid_until            date,
  delivery_days          smallint,
  attachment_storage_key text,
  line_quotes_json       jsonb not null default '[]'::jsonb,
  is_selected            boolean not null default false,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  constraint vendor_quotations_total check (quoted_total_paise > 0),
  constraint vendor_quotations_lines check (jsonb_typeof(line_quotes_json) = 'array'),
  constraint vendor_quotations_days check (delivery_days is null or delivery_days >= 0),
  foreign key (tenant_id, indent_id) references public.purchase_indents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id)
);
create index vendor_quotations_indent_idx on public.vendor_quotations (tenant_id, indent_id);
create unique index vendor_quotations_one_selected on public.vendor_quotations (tenant_id, indent_id) where is_selected;

create table public.purchase_orders (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  financial_year_id      uuid not null,
  po_no                  text not null,
  indent_id              uuid,
  vendor_id              uuid not null,
  budget_line_id         uuid,
  subtotal_paise         bigint not null,
  tax_paise              bigint not null default 0,
  total_paise            bigint not null,
  expected_delivery_on   date,
  status                 text not null default 'pending_approval',
  budget_override_reason text,
  created_by             uuid not null,
  approved_by            uuid,
  approved_at            timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint purchase_orders_amounts check (subtotal_paise >= 0 and tax_paise >= 0 and total_paise > 0 and total_paise = subtotal_paise + tax_paise),
  constraint purchase_orders_status check (status in ('draft', 'pending_approval', 'approved', 'partially_received', 'fully_received', 'closed', 'cancelled')),
  constraint purchase_orders_no unique (tenant_id, po_no),
  constraint purchase_orders_tenant_id_id unique (tenant_id, id),
  constraint purchase_orders_maker_checker check (approved_by is null or approved_by <> created_by),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id),
  foreign key (tenant_id, indent_id)         references public.purchase_indents (tenant_id, id),
  foreign key (tenant_id, vendor_id)         references public.vendors (tenant_id, id),
  foreign key (tenant_id, budget_line_id)    references public.budget_lines (tenant_id, id)
);
create index purchase_orders_status_idx on public.purchase_orders (tenant_id, status, created_at desc);
create index purchase_orders_vendor_idx on public.purchase_orders (tenant_id, vendor_id);

create table public.purchase_order_lines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  po_id            uuid not null,
  line_no          smallint not null,
  item_name        text not null,
  item_code        text,
  ordered_qty      numeric(10,2) not null,
  received_qty     numeric(10,2) not null default 0,
  unit             text not null default 'pcs',
  unit_price_paise bigint not null,
  tax_rate_bps     integer not null default 0,
  line_total_paise bigint not null,
  constraint purchase_order_lines_qty check (ordered_qty > 0 and received_qty >= 0),
  constraint purchase_order_lines_amounts check (unit_price_paise >= 0 and tax_rate_bps >= 0 and line_total_paise >= 0),
  constraint purchase_order_lines_unique unique (tenant_id, po_id, line_no),
  constraint purchase_order_lines_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, po_id) references public.purchase_orders (tenant_id, id) on delete cascade
);

create table public.goods_receipt_notes (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  grn_no               text not null,
  po_id                uuid not null,
  received_on          date not null,
  delivery_challan_no  text,
  inspection_status    text not null default 'passed',
  notes                text,
  received_by          uuid not null,
  created_at           timestamptz not null default now(),
  constraint goods_receipt_notes_status check (inspection_status in ('passed', 'partial_reject', 'rejected')),
  constraint goods_receipt_notes_no unique (tenant_id, grn_no),
  constraint goods_receipt_notes_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, po_id) references public.purchase_orders (tenant_id, id)
);
create index goods_receipt_notes_po_idx on public.goods_receipt_notes (tenant_id, po_id);

create table public.goods_receipt_lines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  grn_id           uuid not null,
  po_line_id       uuid not null,
  received_qty     numeric(10,2) not null,
  accepted_qty     numeric(10,2) not null,
  rejected_qty     numeric(10,2) not null default 0,
  rejection_reason text,
  constraint goods_receipt_lines_qty check (received_qty >= 0 and accepted_qty >= 0 and rejected_qty >= 0),
  constraint goods_receipt_lines_add_up check (accepted_qty + rejected_qty = received_qty),
  constraint goods_receipt_lines_reason check (rejected_qty = 0 or length(btrim(coalesce(rejection_reason, ''))) >= 3),
  foreign key (tenant_id, grn_id)     references public.goods_receipt_notes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, po_line_id) references public.purchase_order_lines (tenant_id, id)
);
create index goods_receipt_lines_grn_idx on public.goods_receipt_lines (tenant_id, grn_id);
create index goods_receipt_lines_po_line_idx on public.goods_receipt_lines (tenant_id, po_line_id);

create table public.vendor_invoices (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  vendor_id              uuid not null,
  po_id                  uuid,
  invoice_no             text not null,
  invoice_date           date not null,
  due_date               date not null,
  subtotal_paise         bigint not null,
  tax_paise              bigint not null default 0,
  total_paise            bigint not null,
  lines_json             jsonb not null default '[]'::jsonb,
  attachment_storage_key text,
  match_status           text not null default 'pending',
  payment_status         text not null default 'unpaid',
  payable_journal_id     uuid,
  payment_journal_id     uuid,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint vendor_invoices_amounts check (subtotal_paise >= 0 and tax_paise >= 0 and total_paise > 0 and total_paise = subtotal_paise + tax_paise),
  constraint vendor_invoices_match check (match_status in ('pending', 'matched', 'discrepancy', 'override_approved', 'disputed')),
  constraint vendor_invoices_payment check (payment_status in ('unpaid', 'approved_for_payment', 'paid', 'cancelled')),
  constraint vendor_invoices_lines check (jsonb_typeof(lines_json) = 'array'),
  constraint vendor_invoices_dates check (due_date >= invoice_date),
  -- the same vendor invoice number can never be entered twice
  constraint vendor_invoices_unique unique (tenant_id, vendor_id, invoice_no),
  constraint vendor_invoices_tenant_id_id unique (tenant_id, id),
  constraint vendor_invoices_paid_needs_match check (payment_status <> 'paid' or match_status in ('matched', 'override_approved')),
  foreign key (tenant_id, vendor_id)          references public.vendors (tenant_id, id),
  foreign key (tenant_id, po_id)              references public.purchase_orders (tenant_id, id),
  foreign key (tenant_id, payable_journal_id) references public.journal_entries (tenant_id, id),
  foreign key (tenant_id, payment_journal_id) references public.journal_entries (tenant_id, id)
);
create index vendor_invoices_status_idx on public.vendor_invoices (tenant_id, match_status, payment_status, due_date);
create index vendor_invoices_vendor_idx on public.vendor_invoices (tenant_id, vendor_id, invoice_date desc);

create table public.invoice_matching_results (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  vendor_invoice_id      uuid not null,
  po_id                  uuid not null,
  grn_ids                uuid[] not null default array[]::uuid[],
  passed                 boolean not null,
  qty_discrepancies_json jsonb not null default '[]'::jsonb,
  price_discrepancies_json jsonb not null default '[]'::jsonb,
  total_variance_paise   bigint not null default 0,
  override_by            uuid,
  override_reason        text,
  evaluated_at           timestamptz not null default now(),
  constraint invoice_matching_results_json check (jsonb_typeof(qty_discrepancies_json) = 'array' and jsonb_typeof(price_discrepancies_json) = 'array'),
  constraint invoice_matching_results_override check (override_by is null or length(btrim(coalesce(override_reason, ''))) >= 5),
  foreign key (tenant_id, vendor_invoice_id) references public.vendor_invoices (tenant_id, id) on delete cascade,
  foreign key (tenant_id, po_id)             references public.purchase_orders (tenant_id, id)
);
create index invoice_matching_results_invoice_idx on public.invoice_matching_results (tenant_id, vendor_invoice_id, evaluated_at desc);

-- attachments are internal object keys, never URLs or paths
create function private.fin_storage_key_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare k text := new.attachment_storage_key;
begin
  if k is not null and (k ~ '^[a-zA-Z][a-zA-Z0-9+.-]*:' or k ~ '^[/\\]' or k like '%..%' or k ~ '[\\\x00-\x1f]' or length(k) not between 3 and 500) then
    raise exception 'attachment_storage_key must be an internal object key' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.fin_storage_key_guard() from public, anon, authenticated;
create trigger vendor_quotations_key_guard before insert or update of attachment_storage_key on public.vendor_quotations for each row execute function private.fin_storage_key_guard();
create trigger vendor_invoices_key_guard before insert or update of attachment_storage_key on public.vendor_invoices for each row execute function private.fin_storage_key_guard();

-- ---------------------------------------------------------------------------
-- C. Forecasts, scenarios and anomalies
-- ---------------------------------------------------------------------------
create table public.cash_flow_forecasts (
  id                          uuid primary key default gen_random_uuid(),
  tenant_id                   uuid not null references public.tenants(id) on delete cascade,
  financial_year_id           uuid not null,
  horizon_days                smallint not null,
  opening_cash_paise          bigint not null,
  total_expected_inflow_paise bigint not null,
  total_expected_outflow_paise bigint not null,
  closing_cash_paise          bigint not null,
  lowest_projected_cash_paise bigint not null,
  lowest_cash_date            date,
  has_shortfall               boolean not null default false,
  assumptions_json            jsonb not null,
  buckets_json                jsonb not null,
  generated_by                uuid,
  generated_at                timestamptz not null default now(),
  constraint cash_flow_forecasts_horizon check (horizon_days in (30, 60, 90)),
  constraint cash_flow_forecasts_json check (jsonb_typeof(assumptions_json) = 'object' and jsonb_typeof(buckets_json) = 'array'),
  constraint cash_flow_forecasts_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, financial_year_id) references public.financial_years (tenant_id, id)
);
create index cash_flow_forecasts_fy_idx on public.cash_flow_forecasts (tenant_id, financial_year_id, generated_at desc);

create table public.financial_scenarios (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  base_forecast_id uuid,
  name             text not null,
  assumptions_json jsonb not null,
  result_json      jsonb not null,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  constraint financial_scenarios_name check (length(btrim(name)) between 1 and 120),
  constraint financial_scenarios_json check (jsonb_typeof(assumptions_json) = 'object' and jsonb_typeof(result_json) = 'object'),
  foreign key (tenant_id, base_forecast_id) references public.cash_flow_forecasts (tenant_id, id) on delete set null (base_forecast_id)
);
create index financial_scenarios_created_idx on public.financial_scenarios (tenant_id, created_at desc);

-- Review alerts only. Nothing here is an accusation: a flagged item is a question for a person to answer.
create table public.financial_anomalies (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  rule_code       text not null,
  rule_version    text not null default 'v1',
  severity        text not null,
  source_type     text not null,
  source_id       uuid not null,
  explanation     text not null,
  evidence_json   jsonb not null,
  status          text not null default 'open',
  assigned_to     uuid,
  reviewed_by     uuid,
  resolution_note text,
  detected_at     timestamptz not null default now(),
  resolved_at     timestamptz,
  constraint financial_anomalies_rule check (rule_code in ('duplicate_invoice_pattern', 'budget_overrun', 'vendor_price_spike', 'large_refund', 'settlement_variance', 'unusual_posting_hour')),
  constraint financial_anomalies_severity check (severity in ('info', 'warning', 'high')),
  constraint financial_anomalies_status check (status in ('open', 'under_review', 'confirmed_valid', 'action_taken', 'dismissed')),
  constraint financial_anomalies_evidence check (jsonb_typeof(evidence_json) = 'object'),
  constraint financial_anomalies_resolved check ((status in ('confirmed_valid', 'action_taken', 'dismissed')) = (resolved_at is not null)),
  constraint financial_anomalies_note check (resolved_at is null or length(btrim(coalesce(resolution_note, ''))) >= 3),
  constraint financial_anomalies_source_unique unique (tenant_id, rule_code, source_type, source_id),
  constraint financial_anomalies_tenant_id_id unique (tenant_id, id)
);
create index financial_anomalies_status_idx on public.financial_anomalies (tenant_id, status, severity, detected_at desc);

-- ---------------------------------------------------------------------------
-- RLS: SELECT only. Finance staff see money; the procurement desk (admin_staff) also sees the purchasing documents it works on.
-- ---------------------------------------------------------------------------
alter table public.budgets                  enable row level security;
alter table public.budgets                  force  row level security;
alter table public.budget_lines             enable row level security;
alter table public.budget_lines             force  row level security;
alter table public.budget_revisions         enable row level security;
alter table public.budget_revisions         force  row level security;
alter table public.budget_commitments       enable row level security;
alter table public.budget_commitments       force  row level security;
alter table public.vendors                  enable row level security;
alter table public.vendors                  force  row level security;
alter table public.purchase_indents         enable row level security;
alter table public.purchase_indents         force  row level security;
alter table public.purchase_indent_lines    enable row level security;
alter table public.purchase_indent_lines    force  row level security;
alter table public.vendor_quotations        enable row level security;
alter table public.vendor_quotations        force  row level security;
alter table public.purchase_orders          enable row level security;
alter table public.purchase_orders          force  row level security;
alter table public.purchase_order_lines     enable row level security;
alter table public.purchase_order_lines     force  row level security;
alter table public.goods_receipt_notes      enable row level security;
alter table public.goods_receipt_notes      force  row level security;
alter table public.goods_receipt_lines      enable row level security;
alter table public.goods_receipt_lines      force  row level security;
alter table public.vendor_invoices          enable row level security;
alter table public.vendor_invoices          force  row level security;
alter table public.invoice_matching_results enable row level security;
alter table public.invoice_matching_results force  row level security;
alter table public.cash_flow_forecasts      enable row level security;
alter table public.cash_flow_forecasts      force  row level security;
alter table public.financial_scenarios      enable row level security;
alter table public.financial_scenarios      force  row level security;
alter table public.financial_anomalies      enable row level security;
alter table public.financial_anomalies      force  row level security;

revoke all on public.budgets, public.budget_lines, public.budget_revisions, public.budget_commitments, public.vendors, public.purchase_indents, public.purchase_indent_lines,
              public.vendor_quotations, public.purchase_orders, public.purchase_order_lines, public.goods_receipt_notes, public.goods_receipt_lines, public.vendor_invoices,
              public.invoice_matching_results, public.cash_flow_forecasts, public.financial_scenarios, public.financial_anomalies from public, anon, authenticated;
grant select on public.budgets, public.budget_lines, public.budget_revisions, public.budget_commitments, public.vendors, public.purchase_indents, public.purchase_indent_lines,
                public.vendor_quotations, public.purchase_orders, public.purchase_order_lines, public.goods_receipt_notes, public.goods_receipt_lines, public.vendor_invoices,
                public.invoice_matching_results, public.cash_flow_forecasts, public.financial_scenarios, public.financial_anomalies to authenticated;
grant select, insert, update, delete on public.budgets, public.budget_lines, public.budget_revisions, public.budget_commitments, public.vendors, public.purchase_indents, public.purchase_indent_lines,
                                         public.vendor_quotations, public.purchase_orders, public.purchase_order_lines, public.goods_receipt_notes, public.goods_receipt_lines, public.vendor_invoices,
                                         public.invoice_matching_results, public.cash_flow_forecasts, public.financial_scenarios, public.financial_anomalies to service_role;

create policy budgets_select on public.budgets for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy budget_lines_select on public.budget_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy budget_revisions_select on public.budget_revisions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy budget_commitments_select on public.budget_commitments for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy vendors_select on public.vendors for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy purchase_indents_select on public.purchase_indents for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy purchase_indent_lines_select on public.purchase_indent_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy vendor_quotations_select on public.vendor_quotations for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy purchase_orders_select on public.purchase_orders for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy purchase_order_lines_select on public.purchase_order_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy goods_receipt_notes_select on public.goods_receipt_notes for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy goods_receipt_lines_select on public.goods_receipt_lines for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant', 'admin_staff']));
create policy vendor_invoices_select on public.vendor_invoices for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy invoice_matching_select on public.invoice_matching_results for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy cash_flow_forecasts_select on public.cash_flow_forecasts for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy financial_scenarios_select on public.financial_scenarios for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));
create policy financial_anomalies_select on public.financial_anomalies for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'accountant']));

-- ---------------------------------------------------------------------------
-- RPCs: budgets
-- ---------------------------------------------------------------------------
create function private.fin_next_no(p_tenant_id uuid, p_fy_id uuid, p_prefix text, p_table text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare fy public.financial_years%rowtype; v_n bigint;
begin
  select * into fy from public.financial_years where id = p_fy_id and tenant_id = p_tenant_id;
  if not found then raise exception 'financial year not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || p_table || ':' || p_fy_id::text, 0));
  if p_table = 'goods_receipt_notes' then
    select count(*) + 1 into v_n from public.goods_receipt_notes g join public.purchase_orders po on po.tenant_id = g.tenant_id and po.id = g.po_id where g.tenant_id = p_tenant_id and po.financial_year_id = p_fy_id;
  else
    execute format('select count(*) + 1 from public.%I where tenant_id = $1 and financial_year_id = $2', p_table) into v_n using p_tenant_id, p_fy_id;
  end if;
  return p_prefix || '/' || to_char(fy.starts_on, 'YYYY') || '-' || to_char(fy.ends_on, 'YY') || '/' || lpad(v_n::text, 6, '0');
end $$;
revoke all on function private.fin_next_no(uuid, uuid, text, text) from public, anon, authenticated;

create function public.fin_budget_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; l jsonb; v_total bigint := 0;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a budget needs at least one line' using errcode = '22023'; end if;
  insert into public.budgets (tenant_id, financial_year_id, name, scope_type, department_name, created_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, p_data->>'name', coalesce(p_data->>'scope_type', 'school'), nullif(p_data->>'department_name', ''), p_actor) returning id into v_id;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    insert into public.budget_lines (tenant_id, budget_id, coa_account_id, category_label, allocated_paise, revised_paise, alert_threshold_pct)
    values (p_tenant_id, v_id, (l->>'coa_account_id')::uuid, l->>'category_label', (l->>'allocated_paise')::bigint, (l->>'allocated_paise')::bigint, coalesce((l->>'alert_threshold_pct')::smallint, 85));
    v_total := v_total + (l->>'allocated_paise')::bigint;
  end loop;
  update public.budgets set total_allocated_paise = v_total where id = v_id;
  perform private.audit(p_tenant_id, 'finance.budget_created', 'budget', v_id::text, jsonb_build_object('total_paise', v_total), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_budget_get(p_tenant_id, v_id);
end $$;

create function public.fin_budget_get(p_tenant_id uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(b) || jsonb_build_object('lines', coalesce((select jsonb_agg(to_jsonb(l) || jsonb_build_object('account_code', a.account_code, 'account_name', a.name) order by a.account_code)
           from public.budget_lines l join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.coa_account_id where l.tenant_id = b.tenant_id and l.budget_id = b.id), '[]'::jsonb))
    from public.budgets b where b.id = p_id and b.tenant_id = p_tenant_id;
$$;

create function public.fin_budgets_list(p_tenant_id uuid, p_financial_year_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(public.fin_budget_get(p_tenant_id, b.id) order by b.created_at desc), '[]'::jsonb)
    from public.budgets b where b.tenant_id = p_tenant_id and (p_financial_year_id is null or b.financial_year_id = p_financial_year_id);
$$;

create function public.fin_budget_approve(p_tenant_id uuid, p_actor uuid, p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.budgets%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into b from public.budgets where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'budget not found' using errcode = 'P0404'; end if;
  if b.status <> 'draft' then raise exception 'budget is already %', b.status using errcode = 'P0409'; end if;
  update public.budgets set status = 'approved', approved_by = p_actor, approved_at = now(), updated_at = now() where id = b.id;
  perform private.audit(p_tenant_id, 'finance.budget_approved', 'budget', b.id::text, jsonb_build_object('total_paise', b.total_allocated_paise), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_budget_get(p_tenant_id, b.id);
end $$;

create function public.fin_budget_revise(p_tenant_id uuid, p_actor uuid, p_line_id uuid, p_new_paise bigint, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare l public.budget_lines%rowtype; b public.budgets%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into l from public.budget_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'budget line not found' using errcode = 'P0404'; end if;
  select * into b from public.budgets where id = l.budget_id and tenant_id = p_tenant_id;
  if b.status <> 'approved' then raise exception 'only an approved budget can be revised (status is %)', b.status using errcode = 'P0409'; end if;
  if p_new_paise < 0 or p_new_paise < l.committed_paise + l.actual_spent_paise then raise exception 'revised amount cannot be below what is already committed and spent (%)', l.committed_paise + l.actual_spent_paise using errcode = '22023'; end if;
  if p_new_paise = l.revised_paise then raise exception 'revised amount is unchanged' using errcode = '22023'; end if;
  insert into public.budget_revisions (tenant_id, budget_line_id, previous_paise, new_paise, delta_paise, reason, approved_by) values (p_tenant_id, l.id, l.revised_paise, p_new_paise, p_new_paise - l.revised_paise, btrim(p_reason), p_actor);
  update public.budget_lines set revised_paise = p_new_paise, updated_at = now() where id = l.id;
  update public.budgets set total_allocated_paise = (select coalesce(sum(revised_paise), 0) from public.budget_lines where tenant_id = p_tenant_id and budget_id = l.budget_id), updated_at = now() where id = l.budget_id and tenant_id = p_tenant_id;
  perform private.audit(p_tenant_id, 'finance.budget_revised', 'budget_line', l.id::text, jsonb_build_object('from', l.revised_paise, 'to', p_new_paise, 'reason', left(btrim(p_reason), 200)), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_budget_get(p_tenant_id, l.budget_id);
end $$;

create function public.fin_budget_variance_data(p_tenant_id uuid, p_financial_year_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('budget_line_id', l.id, 'budget_id', b.id, 'budget_name', b.name, 'category_label', l.category_label, 'account_code', a.account_code,
           'allocated_paise', l.allocated_paise, 'revised_paise', l.revised_paise, 'committed_paise', l.committed_paise, 'actual_spent_paise', l.actual_spent_paise, 'alert_threshold_pct', l.alert_threshold_pct) order by b.name, a.account_code), '[]'::jsonb)
    from public.budget_lines l join public.budgets b on b.tenant_id = l.tenant_id and b.id = l.budget_id join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.coa_account_id
   where l.tenant_id = p_tenant_id and b.status in ('approved', 'locked') and (p_financial_year_id is null or b.financial_year_id = p_financial_year_id);
$$;

-- ---------------------------------------------------------------------------
-- RPCs: vendors, indents, quotations
-- ---------------------------------------------------------------------------
create function public.fin_vendor_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := nullif(p_data->>'id', '')::uuid; v_role text; v_row jsonb;
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if v_id is null then
    insert into public.vendors (tenant_id, vendor_code, name, gstin, pan_number, contact_name, contact_phone, contact_email, bank_account_last4, bank_ifsc, payment_terms_days, created_by)
    values (p_tenant_id, p_data->>'vendor_code', p_data->>'name', nullif(p_data->>'gstin', ''), nullif(p_data->>'pan_number', ''), nullif(p_data->>'contact_name', ''), nullif(p_data->>'contact_phone', ''), nullif(p_data->>'contact_email', ''),
            nullif(p_data->>'bank_account_last4', ''), nullif(p_data->>'bank_ifsc', ''), coalesce((p_data->>'payment_terms_days')::smallint, 30), p_actor) returning to_jsonb(vendors.*) into v_row;
  else
    -- approving, suspending or blacklisting a vendor is a finance decision, not a desk edit
    if (p_data ? 'is_approved' or p_data ? 'status') and v_role not in ('super_admin', 'principal', 'accountant') then raise exception 'only finance can approve or suspend a vendor' using errcode = '42501'; end if;
    update public.vendors v set name = coalesce(p_data->>'name', v.name), gstin = case when p_data ? 'gstin' then nullif(p_data->>'gstin', '') else v.gstin end,
           pan_number = case when p_data ? 'pan_number' then nullif(p_data->>'pan_number', '') else v.pan_number end, contact_name = case when p_data ? 'contact_name' then nullif(p_data->>'contact_name', '') else v.contact_name end,
           contact_phone = case when p_data ? 'contact_phone' then nullif(p_data->>'contact_phone', '') else v.contact_phone end, contact_email = case when p_data ? 'contact_email' then nullif(p_data->>'contact_email', '') else v.contact_email end,
           bank_account_last4 = case when p_data ? 'bank_account_last4' then nullif(p_data->>'bank_account_last4', '') else v.bank_account_last4 end, bank_ifsc = case when p_data ? 'bank_ifsc' then nullif(p_data->>'bank_ifsc', '') else v.bank_ifsc end,
           payment_terms_days = coalesce((p_data->>'payment_terms_days')::smallint, v.payment_terms_days), is_approved = coalesce((p_data->>'is_approved')::boolean, v.is_approved),
           status = coalesce(p_data->>'status', v.status), updated_at = now()
     where v.id = v_id and v.tenant_id = p_tenant_id returning to_jsonb(v.*) into v_row;
    if v_row is null then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  end if;
  perform private.audit(p_tenant_id, case when v_id is null then 'procurement.vendor_created' else 'procurement.vendor_updated' end, 'vendor', v_row->>'id', jsonb_build_object('approved', v_row->'is_approved', 'status', v_row->'status'), p_actor, v_role);
  return v_row;
end $$;

create function public.fin_vendors_list(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(v) order by v.name), '[]'::jsonb) from public.vendors v where v.tenant_id = p_tenant_id;
$$;

create function public.fin_vendor_perf_data(p_tenant_id uuid, p_vendor_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.vendors where tenant_id = p_tenant_id and id = p_vendor_id) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  return jsonb_build_object(
    'pos', coalesce((select jsonb_agg(jsonb_build_object('id', po.id, 'expected_delivery_on', po.expected_delivery_on, 'status', po.status, 'total_paise', po.total_paise)) from public.purchase_orders po where po.tenant_id = p_tenant_id and po.vendor_id = p_vendor_id and po.status not in ('draft', 'pending_approval', 'cancelled')), '[]'::jsonb),
    'grns', coalesce((select jsonb_agg(jsonb_build_object('po_id', g.po_id, 'received_on', g.received_on, 'received_qty', x.rq, 'accepted_qty', x.aq))
        from public.goods_receipt_notes g join public.purchase_orders po on po.tenant_id = g.tenant_id and po.id = g.po_id
        join lateral (select sum(received_qty) rq, sum(accepted_qty) aq from public.goods_receipt_lines gl where gl.tenant_id = g.tenant_id and gl.grn_id = g.id) x on true
       where g.tenant_id = p_tenant_id and po.vendor_id = p_vendor_id), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'match_status', i.match_status, 'total_paise', i.total_paise)) from public.vendor_invoices i where i.tenant_id = p_tenant_id and i.vendor_id = p_vendor_id), '[]'::jsonb),
    'price_points', coalesce((select jsonb_agg(jsonb_build_object('item_code', pl.item_code, 'date', po.created_at::date, 'unit_price_paise', pl.unit_price_paise) order by po.created_at)
        from public.purchase_order_lines pl join public.purchase_orders po on po.tenant_id = pl.tenant_id and po.id = pl.po_id
       where pl.tenant_id = p_tenant_id and po.vendor_id = p_vendor_id and pl.item_code is not null and po.status not in ('draft', 'pending_approval', 'cancelled')), '[]'::jsonb));
end $$;

create function public.fin_indent_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_no text; l jsonb; v_n integer := 0; v_total bigint := 0; v_lt bigint; bl public.budget_lines%rowtype; v_check text := 'no_budget_linked'; v_bl uuid := nullif(p_data->>'budget_line_id', '')::uuid;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'an indent needs at least one item' using errcode = '22023'; end if;
  select coalesce(sum(round((x->>'quantity')::numeric * (x->>'estimated_unit_price_paise')::bigint)), 0)::bigint into v_total from jsonb_array_elements(p_data->'lines') x;
  if v_bl is not null then
    select * into bl from public.budget_lines where id = v_bl and tenant_id = p_tenant_id;
    if not found then raise exception 'budget line not found' using errcode = 'P0404'; end if;
    v_check := case when v_total <= bl.available_paise then 'within_budget' else 'shortfall_requires_approval' end;
  end if;
  v_no := private.fin_next_no(p_tenant_id, (p_data->>'financial_year_id')::uuid, 'IND', 'purchase_indents');
  insert into public.purchase_indents (tenant_id, financial_year_id, indent_no, department_name, budget_line_id, purpose, estimated_total_paise, budget_check_status, requested_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, v_no, p_data->>'department_name', v_bl, p_data->>'purpose', v_total, v_check, p_actor) returning id into v_id;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_n := v_n + 1; v_lt := round((l->>'quantity')::numeric * (l->>'estimated_unit_price_paise')::bigint)::bigint;
    insert into public.purchase_indent_lines (tenant_id, indent_id, line_no, item_name, item_code, quantity, unit, estimated_unit_price_paise, line_total_paise)
    values (p_tenant_id, v_id, v_n, l->>'item_name', nullif(l->>'item_code', ''), (l->>'quantity')::numeric, coalesce(l->>'unit', 'pcs'), (l->>'estimated_unit_price_paise')::bigint, v_lt);
  end loop;
  perform private.audit(p_tenant_id, 'procurement.indent_created', 'purchase_indent', v_id::text, jsonb_build_object('indent_no', v_no, 'total_paise', v_total, 'budget_check', v_check), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(i) from public.purchase_indents i where i.id = v_id);
end $$;

create function public.fin_indents_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.*, (select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no), '[]'::jsonb) from public.purchase_indent_lines l where l.tenant_id = i.tenant_id and l.indent_id = i.id) as lines
      from public.purchase_indents i where i.tenant_id = p_tenant_id and (not coalesce(p_filters, '{}'::jsonb) ? 'status' or i.status = p_filters->>'status')
     order by i.created_at desc, i.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

create function public.fin_indent_decide(p_tenant_id uuid, p_actor uuid, p_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.purchase_indents%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into i from public.purchase_indents where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'indent not found' using errcode = 'P0404'; end if;
  if i.status <> 'pending_approval' then raise exception 'indent is already %', i.status using errcode = 'P0409'; end if;
  if i.requested_by = p_actor then raise exception 'the person who raised an indent cannot approve it' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if p_decision = 'reject' and (p_note is null or length(btrim(p_note)) < 3) then raise exception 'a reason is required to reject' using errcode = '22023'; end if;
  update public.purchase_indents set status = case when p_decision = 'approve' then 'approved' else 'rejected' end, approved_by = p_actor, approval_note = nullif(btrim(coalesce(p_note, '')), ''), approved_at = now(), updated_at = now() where id = i.id;
  perform private.audit(p_tenant_id, 'procurement.indent_' || p_decision, 'purchase_indent', i.id::text, jsonb_build_object('indent_no', i.indent_no), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.purchase_indents x where x.id = i.id);
end $$;

create function public.fin_quotation_add(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb; v_sel boolean := coalesce((p_data->>'is_selected')::boolean, false); v_ind public.purchase_indents%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  select * into v_ind from public.purchase_indents where id = (p_data->>'indent_id')::uuid and tenant_id = p_tenant_id;
  if not found then raise exception 'indent not found' using errcode = 'P0404'; end if;
  if v_ind.status not in ('pending_approval', 'approved') then raise exception 'indent is %', v_ind.status using errcode = 'P0409'; end if;
  if v_sel then update public.vendor_quotations set is_selected = false where tenant_id = p_tenant_id and indent_id = v_ind.id; end if;
  insert into public.vendor_quotations (tenant_id, indent_id, vendor_id, quote_ref, quoted_total_paise, valid_until, delivery_days, attachment_storage_key, line_quotes_json, is_selected, created_by)
  values (p_tenant_id, v_ind.id, (p_data->>'vendor_id')::uuid, nullif(p_data->>'quote_ref', ''), (p_data->>'quoted_total_paise')::bigint, nullif(p_data->>'valid_until', '')::date, nullif(p_data->>'delivery_days', '')::smallint,
          nullif(p_data->>'attachment_storage_key', ''), coalesce(p_data->'line_quotes_json', '[]'::jsonb), v_sel, p_actor) returning to_jsonb(vendor_quotations.*) into v_row;
  perform private.audit(p_tenant_id, 'procurement.quotation_added', 'vendor_quotation', v_row->>'id', jsonb_build_object('total_paise', v_row->'quoted_total_paise'), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: purchase orders, GRN
-- ---------------------------------------------------------------------------
create function public.fin_po_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_no text; l jsonb; v_n integer := 0; v_sub bigint := 0; v_tax bigint := 0; v_lt bigint; v_lx bigint; v_ind public.purchase_indents%rowtype; v_ind_id uuid := nullif(p_data->>'indent_id', '')::uuid; v_bl uuid := nullif(p_data->>'budget_line_id', '')::uuid;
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
  select coalesce(sum(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint)), 0)::bigint,
         coalesce(sum(round(round((x->>'ordered_qty')::numeric * (x->>'unit_price_paise')::bigint) * coalesce((x->>'tax_rate_bps')::numeric, 0) / 10000)), 0)::bigint into v_sub, v_tax from jsonb_array_elements(p_data->'lines') x;
  if v_sub + v_tax <= 0 then raise exception 'order total must be positive' using errcode = '22023'; end if;
  v_no := private.fin_next_no(p_tenant_id, (p_data->>'financial_year_id')::uuid, 'PO', 'purchase_orders');
  insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, budget_line_id, subtotal_paise, tax_paise, total_paise, expected_delivery_on, created_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, v_no, v_ind_id, (p_data->>'vendor_id')::uuid, v_bl, v_sub, v_tax, v_sub + v_tax, nullif(p_data->>'expected_delivery_on', '')::date, p_actor) returning id into v_id;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    v_n := v_n + 1; v_lt := round((l->>'ordered_qty')::numeric * (l->>'unit_price_paise')::bigint)::bigint;
    insert into public.purchase_order_lines (tenant_id, po_id, line_no, item_name, item_code, ordered_qty, unit, unit_price_paise, tax_rate_bps, line_total_paise)
    values (p_tenant_id, v_id, v_n, l->>'item_name', nullif(l->>'item_code', ''), (l->>'ordered_qty')::numeric, coalesce(l->>'unit', 'pcs'), (l->>'unit_price_paise')::bigint, coalesce((l->>'tax_rate_bps')::integer, 0), v_lt);
  end loop;
  if v_ind_id is not null then update public.purchase_indents set status = 'converted_to_po', updated_at = now() where id = v_ind_id; end if;
  perform private.audit(p_tenant_id, 'procurement.po_created', 'purchase_order', v_id::text, jsonb_build_object('po_no', v_no, 'total_paise', v_sub + v_tax), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_po_get(p_tenant_id, v_id);
end $$;

create function public.fin_po_get(p_tenant_id uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(po) || jsonb_build_object('vendor_name', v.name, 'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.line_no) from public.purchase_order_lines l where l.tenant_id = po.tenant_id and l.po_id = po.id), '[]'::jsonb))
    from public.purchase_orders po join public.vendors v on v.tenant_id = po.tenant_id and v.id = po.vendor_id where po.id = p_id and po.tenant_id = p_tenant_id;
$$;

create function public.fin_pos_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(public.fin_po_get(p_tenant_id, x.id)) from (
    select po.id from public.purchase_orders po where po.tenant_id = p_tenant_id and (not coalesce(p_filters, '{}'::jsonb) ? 'status' or po.status = p_filters->>'status')
     order by po.created_at desc, po.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

-- Principal only. Checks the vendor and the budget, then commits the money in one transaction.
create function public.approve_purchase_order(p_tenant_id uuid, p_po_id uuid, p_actor_user_id uuid, p_budget_override_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare po public.purchase_orders%rowtype; v public.vendors%rowtype; bl public.budget_lines%rowtype; b public.budgets%rowtype; v_override boolean := false;
begin
  perform private.fin_require_role(p_tenant_id, p_actor_user_id, array['super_admin', 'principal']);
  select * into po from public.purchase_orders where id = p_po_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'purchase order not found' using errcode = 'P0404'; end if;
  if po.status <> 'pending_approval' then raise exception 'purchase order is already %', po.status using errcode = 'P0409'; end if;
  if po.created_by = p_actor_user_id then raise exception 'the person who raised a purchase order cannot approve it' using errcode = '42501'; end if;
  select * into v from public.vendors where id = po.vendor_id and tenant_id = p_tenant_id;
  if not v.is_approved or v.status <> 'active' then raise exception 'vendor % is not approved and active', v.vendor_code using errcode = 'P0409'; end if;
  if po.budget_line_id is not null then
    select * into bl from public.budget_lines where id = po.budget_line_id and tenant_id = p_tenant_id for update;
    select * into b from public.budgets where id = bl.budget_id and tenant_id = p_tenant_id;
    if b.status not in ('approved', 'locked') then raise exception 'the linked budget is %, not approved', b.status using errcode = 'P0409'; end if;
    if po.total_paise > bl.available_paise then
      if p_budget_override_reason is null or length(btrim(p_budget_override_reason)) < 5 then
        raise exception 'budget shortfall of % paise; a principal override reason is required', po.total_paise - bl.available_paise using errcode = 'P0417';
      end if;
      v_override := true;
    end if;
    update public.budget_lines set committed_paise = committed_paise + po.total_paise, updated_at = now() where id = bl.id;
    insert into public.budget_commitments (tenant_id, budget_line_id, source_type, source_id, amount_paise) values (p_tenant_id, bl.id, 'purchase_order', po.id, po.total_paise);
    if v_override then
      insert into public.financial_anomalies (tenant_id, rule_code, severity, source_type, source_id, explanation, evidence_json)
      values (p_tenant_id, 'budget_overrun', 'warning', 'purchase_order', po.id, 'This purchase order was approved with a budget override. It is flagged so the overspend is reviewed, and may be perfectly valid.',
              jsonb_build_object('po_no', po.po_no, 'po_total_paise', po.total_paise, 'available_before_paise', bl.available_paise, 'shortfall_paise', po.total_paise - bl.available_paise, 'reason', left(btrim(p_budget_override_reason), 300)))
      on conflict (tenant_id, rule_code, source_type, source_id) do nothing;
    end if;
  end if;
  update public.purchase_orders set status = 'approved', approved_by = p_actor_user_id, approved_at = now(), budget_override_reason = case when v_override then btrim(p_budget_override_reason) else null end, updated_at = now() where id = po.id;
  perform private.audit(p_tenant_id, 'procurement.po_approved', 'purchase_order', po.id::text, jsonb_build_object('po_no', po.po_no, 'total_paise', po.total_paise, 'override', v_override), p_actor_user_id, private.fin_actor_role(p_tenant_id, p_actor_user_id));
  return public.fin_po_get(p_tenant_id, po.id);
end $$;

create function public.fin_po_cancel(p_tenant_id uuid, p_actor uuid, p_po_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare po public.purchase_orders%rowtype; c public.budget_commitments%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into po from public.purchase_orders where id = p_po_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'purchase order not found' using errcode = 'P0404'; end if;
  if po.status not in ('pending_approval', 'approved') then raise exception 'purchase order is %, it can no longer be cancelled', po.status using errcode = 'P0409'; end if;
  select * into c from public.budget_commitments where tenant_id = p_tenant_id and source_type = 'purchase_order' and source_id = po.id and status = 'active' for update;
  if found then
    update public.budget_commitments set status = 'released', updated_at = now() where id = c.id;
    update public.budget_lines set committed_paise = greatest(committed_paise - c.amount_paise, 0), updated_at = now() where id = c.budget_line_id and tenant_id = p_tenant_id;
  end if;
  update public.purchase_orders set status = 'cancelled', updated_at = now() where id = po.id;
  perform private.audit(p_tenant_id, 'procurement.po_cancelled', 'purchase_order', po.id::text, jsonb_build_object('reason', left(coalesce(p_reason, ''), 200)), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return public.fin_po_get(p_tenant_id, po.id);
end $$;

create function public.fin_grn_record(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare po public.purchase_orders%rowtype; v_grn uuid; v_no text; l jsonb; pl public.purchase_order_lines%rowtype; v_rej numeric := 0; v_rec numeric := 0; v_open integer; v_status text;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'admin_staff']);
  select * into po from public.purchase_orders where id = (p_data->>'po_id')::uuid and tenant_id = p_tenant_id for update;
  if not found then raise exception 'purchase order not found' using errcode = 'P0404'; end if;
  if po.status not in ('approved', 'partially_received') then raise exception 'purchase order is %, goods can only be received against an approved order', po.status using errcode = 'P0409'; end if;
  if jsonb_typeof(p_data->'lines') <> 'array' or jsonb_array_length(p_data->'lines') = 0 then raise exception 'a receipt needs at least one line' using errcode = '22023'; end if;
  v_no := private.fin_next_no(p_tenant_id, po.financial_year_id, 'GRN', 'goods_receipt_notes');
  insert into public.goods_receipt_notes (tenant_id, grn_no, po_id, received_on, delivery_challan_no, notes, received_by)
  values (p_tenant_id, v_no, po.id, (p_data->>'received_on')::date, nullif(p_data->>'delivery_challan_no', ''), nullif(p_data->>'notes', ''), p_actor) returning id into v_grn;
  for l in select * from jsonb_array_elements(p_data->'lines') loop
    select * into pl from public.purchase_order_lines where id = (l->>'po_line_id')::uuid and tenant_id = p_tenant_id and po_id = po.id for update;
    if not found then raise exception 'receipt line does not belong to this order' using errcode = '22023'; end if;
    if pl.received_qty + (l->>'received_qty')::numeric > pl.ordered_qty then raise exception 'cannot receive more than was ordered for %', pl.item_name using errcode = '22023'; end if;
    insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty, rejected_qty, rejection_reason)
    values (p_tenant_id, v_grn, pl.id, (l->>'received_qty')::numeric, (l->>'accepted_qty')::numeric, coalesce((l->>'rejected_qty')::numeric, 0), nullif(l->>'rejection_reason', ''));
    update public.purchase_order_lines set received_qty = received_qty + (l->>'received_qty')::numeric where id = pl.id;
    v_rej := v_rej + coalesce((l->>'rejected_qty')::numeric, 0); v_rec := v_rec + (l->>'received_qty')::numeric;
  end loop;
  select count(*) into v_open from public.purchase_order_lines where tenant_id = p_tenant_id and po_id = po.id and received_qty < ordered_qty;
  update public.purchase_orders set status = case when v_open = 0 then 'fully_received' else 'partially_received' end, updated_at = now() where id = po.id returning status into v_status;
  update public.goods_receipt_notes set inspection_status = case when v_rec > 0 and v_rej >= v_rec then 'rejected' when v_rej > 0 then 'partial_reject' else 'passed' end where id = v_grn;
  perform private.audit(p_tenant_id, 'procurement.grn_recorded', 'goods_receipt_note', v_grn::text, jsonb_build_object('grn_no', v_no, 'po_no', po.po_no, 'received', v_rec, 'rejected', v_rej), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return jsonb_build_object('grn_id', v_grn, 'grn_no', v_no, 'po_status', v_status, 'received_qty', v_rec, 'rejected_qty', v_rej);
end $$;

-- ---------------------------------------------------------------------------
-- RPCs: invoices, matching, payment
-- ---------------------------------------------------------------------------
create function public.fin_invoice_create(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  if not exists (select 1 from public.vendors where tenant_id = p_tenant_id and id = (p_data->>'vendor_id')::uuid) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  if nullif(p_data->>'po_id', '') is not null and not exists (select 1 from public.purchase_orders where tenant_id = p_tenant_id and id = (p_data->>'po_id')::uuid and vendor_id = (p_data->>'vendor_id')::uuid) then
    raise exception 'purchase order not found for this vendor' using errcode = 'P0404';
  end if;
  begin
    insert into public.vendor_invoices (tenant_id, vendor_id, po_id, invoice_no, invoice_date, due_date, subtotal_paise, tax_paise, total_paise, lines_json, attachment_storage_key, created_by)
    values (p_tenant_id, (p_data->>'vendor_id')::uuid, nullif(p_data->>'po_id', '')::uuid, btrim(p_data->>'invoice_no'), (p_data->>'invoice_date')::date, (p_data->>'due_date')::date, (p_data->>'subtotal_paise')::bigint,
            coalesce((p_data->>'tax_paise')::bigint, 0), (p_data->>'total_paise')::bigint, coalesce(p_data->'lines_json', '[]'::jsonb), nullif(p_data->>'attachment_storage_key', ''), p_actor) returning to_jsonb(vendor_invoices.*) into v_row;
  exception when unique_violation then
    raise exception 'this vendor invoice number has already been entered' using errcode = 'P0409';
  end;
  perform private.audit(p_tenant_id, 'procurement.invoice_entered', 'vendor_invoice', v_row->>'id', jsonb_build_object('invoice_no', v_row->'invoice_no', 'total_paise', v_row->'total_paise'), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return v_row;
end $$;

create function public.fin_invoices_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.id, i.vendor_id, v.name as vendor_name, i.po_id, i.invoice_no, i.invoice_date, i.due_date, i.subtotal_paise, i.tax_paise, i.total_paise, i.match_status, i.payment_status, i.payable_journal_id, i.payment_journal_id, i.created_at
      from public.vendor_invoices i join public.vendors v on v.tenant_id = i.tenant_id and v.id = i.vendor_id
     where i.tenant_id = p_tenant_id and (not coalesce(p_filters, '{}'::jsonb) ? 'match_status' or i.match_status = p_filters->>'match_status') and (not coalesce(p_filters, '{}'::jsonb) ? 'payment_status' or i.payment_status = p_filters->>'payment_status')
     order by i.invoice_date desc, i.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

create function public.fin_invoice_match_context(p_tenant_id uuid, p_invoice_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare i public.vendor_invoices%rowtype;
begin
  select * into i from public.vendor_invoices where id = p_invoice_id and tenant_id = p_tenant_id;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;
  if i.po_id is null then raise exception 'an invoice must be linked to a purchase order before it can be matched' using errcode = '22023'; end if;
  return jsonb_build_object('invoice', to_jsonb(i),
    'po', (select jsonb_build_object('id', po.id, 'po_no', po.po_no, 'budget_line_id', po.budget_line_id, 'total_paise', po.total_paise, 'status', po.status) from public.purchase_orders po where po.tenant_id = p_tenant_id and po.id = i.po_id),
    'po_lines', coalesce((select jsonb_agg(jsonb_build_object('po_line_id', l.id, 'item_name', l.item_name, 'item_code', l.item_code, 'ordered_qty', l.ordered_qty, 'unit_price_paise', l.unit_price_paise) order by l.line_no) from public.purchase_order_lines l where l.tenant_id = p_tenant_id and l.po_id = i.po_id), '[]'::jsonb),
    'grn_accepted', coalesce((select jsonb_object_agg(x.po_line_id::text, x.aq) from (select gl.po_line_id, sum(gl.accepted_qty) aq from public.goods_receipt_lines gl join public.goods_receipt_notes g on g.tenant_id = gl.tenant_id and g.id = gl.grn_id
                                where gl.tenant_id = p_tenant_id and g.po_id = i.po_id group by gl.po_line_id) x), '{}'::jsonb),
    'grn_ids', coalesce((select jsonb_agg(g.id) from public.goods_receipt_notes g where g.tenant_id = p_tenant_id and g.po_id = i.po_id), '[]'::jsonb),
    'expense_account_code', (select a.account_code from public.purchase_orders po join public.budget_lines bl on bl.tenant_id = po.tenant_id and bl.id = po.budget_line_id join public.chart_of_accounts a on a.tenant_id = bl.tenant_id and a.id = bl.coa_account_id where po.tenant_id = p_tenant_id and po.id = i.po_id),
    'recent_vendor_invoices', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'invoice_no', o.invoice_no, 'invoice_date', o.invoice_date, 'total_paise', o.total_paise)) from public.vendor_invoices o
                                         where o.tenant_id = p_tenant_id and o.vendor_id = i.vendor_id and o.id <> i.id and o.invoice_date between i.invoice_date - 7 and i.invoice_date + 7), '[]'::jsonb),
    'price_history', coalesce((select jsonb_agg(jsonb_build_object('item_code', pl.item_code, 'unit_price_paise', pl.unit_price_paise)) from public.purchase_order_lines pl join public.purchase_orders po on po.tenant_id = pl.tenant_id and po.id = pl.po_id
                                where pl.tenant_id = p_tenant_id and po.vendor_id = i.vendor_id and po.id <> i.po_id and pl.item_code is not null and po.status not in ('draft', 'pending_approval', 'cancelled')), '[]'::jsonb));
end $$;

create function public.fin_invoice_match_commit(p_tenant_id uuid, p_actor uuid, p_invoice_id uuid, p_result jsonb, p_override_reason text, p_journal jsonb, p_anomalies jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.vendor_invoices%rowtype; v_role text; v_passed boolean := (p_result->>'passed')::boolean; v_override boolean := false; v_status text; v_j jsonb; a jsonb; v_n integer := 0;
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

-- Principal only. Pays the vendor, liquidates the purchase-order commitment and records the spend, atomically.
create function public.fin_invoice_release_payment(p_tenant_id uuid, p_actor uuid, p_invoice_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare i public.vendor_invoices%rowtype; po public.purchase_orders%rowtype; c public.budget_commitments%rowtype; v_j jsonb; v_paid_before bigint; v_liquidate bigint := 0; v_remaining bigint;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into i from public.vendor_invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'invoice not found' using errcode = 'P0404'; end if;
  if i.payment_status <> 'approved_for_payment' or i.match_status not in ('matched', 'override_approved') then raise exception 'invoice is % / %, it cannot be paid', i.match_status, i.payment_status using errcode = 'P0409'; end if;
  if not exists (select 1 from public.bank_accounts where tenant_id = p_tenant_id and id = (p_data->>'bank_account_id')::uuid and is_active) then raise exception 'bank account not found' using errcode = 'P0404'; end if;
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

-- ---------------------------------------------------------------------------
-- RPCs: forecast inputs, saves, anomalies, insights
-- ---------------------------------------------------------------------------
create function public.fin_forecast_inputs(p_tenant_id uuid, p_financial_year_id uuid, p_as_of date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  return jsonb_build_object('as_of', p_as_of,
    'opening_cash_paise', coalesce((select sum(case when a.normal_balance = 'debit' then l.debit_paise - l.credit_paise else l.credit_paise - l.debit_paise end)
        from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
       where l.tenant_id = p_tenant_id and a.sub_type in ('bank', 'upi_clearing') and e.entry_date <= p_as_of), 0),
    'fee_inflows', coalesce((select jsonb_agg(jsonb_build_object('due_date', i.due_date, 'amount_paise', i.balance_paise)) from public.student_invoices i where i.tenant_id = p_tenant_id and i.balance_paise > 0 and i.status::text <> 'void'), '[]'::jsonb),
    'vendor_invoices', coalesce((select jsonb_agg(jsonb_build_object('due_date', i.due_date, 'amount_paise', i.total_paise)) from public.vendor_invoices i where i.tenant_id = p_tenant_id and i.payment_status in ('unpaid', 'approved_for_payment') and i.match_status <> 'disputed'), '[]'::jsonb),
    'po_commitments', coalesce((select jsonb_agg(jsonb_build_object('expected_on', coalesce(po.expected_delivery_on, p_as_of + 30), 'amount_paise', greatest(po.total_paise - coalesce((select sum(vi.total_paise) from public.vendor_invoices vi where vi.tenant_id = po.tenant_id and vi.po_id = po.id), 0), 0)))
        from public.purchase_orders po where po.tenant_id = p_tenant_id and po.status in ('approved', 'partially_received', 'fully_received')
         and po.total_paise > coalesce((select sum(vi.total_paise) from public.vendor_invoices vi where vi.tenant_id = po.tenant_id and vi.po_id = po.id), 0)), '[]'::jsonb),
    'pending_refunds', coalesce((select jsonb_agg(jsonb_build_object('amount_paise', r.amount_paise)) from public.payment_refunds r where r.tenant_id = p_tenant_id and r.status in ('pending_approval', 'approved')), '[]'::jsonb),
    'monthly_salary_paise', coalesce((select (sum(l.debit_paise - l.credit_paise) / 3)::bigint from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
       where l.tenant_id = p_tenant_id and a.account_code = '5100' and e.entry_date > p_as_of - 90 and e.entry_date <= p_as_of), 0),
    'active_students', (select count(*) from public.students where tenant_id = p_tenant_id and status::text = 'active'));
end $$;

create function public.fin_forecast_save(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  insert into public.cash_flow_forecasts (tenant_id, financial_year_id, horizon_days, opening_cash_paise, total_expected_inflow_paise, total_expected_outflow_paise, closing_cash_paise, lowest_projected_cash_paise, lowest_cash_date, has_shortfall, assumptions_json, buckets_json, generated_by)
  values (p_tenant_id, (p_data->>'financial_year_id')::uuid, (p_data->>'horizon_days')::smallint, (p_data->>'opening_cash_paise')::bigint, (p_data->>'total_expected_inflow_paise')::bigint, (p_data->>'total_expected_outflow_paise')::bigint,
          (p_data->>'closing_cash_paise')::bigint, (p_data->>'lowest_projected_cash_paise')::bigint, nullif(p_data->>'lowest_cash_date', '')::date, coalesce((p_data->>'has_shortfall')::boolean, false), p_data->'assumptions_json', p_data->'buckets_json', p_actor)
  returning to_jsonb(cash_flow_forecasts.*) into v_row;
  return v_row;
end $$;

create function public.fin_scenario_save(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  insert into public.financial_scenarios (tenant_id, base_forecast_id, name, assumptions_json, result_json, created_by)
  values (p_tenant_id, nullif(p_data->>'base_forecast_id', '')::uuid, p_data->>'name', p_data->'assumptions_json', p_data->'result_json', p_actor) returning to_jsonb(financial_scenarios.*) into v_row;
  return v_row;
end $$;

create function public.fin_anomalies_record(p_tenant_id uuid, p_actor uuid, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a jsonb; v_new integer := 0; v_n integer;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant', 'system']);
  for a in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into public.financial_anomalies (tenant_id, rule_code, rule_version, severity, source_type, source_id, explanation, evidence_json)
    values (p_tenant_id, a->>'rule_code', coalesce(a->>'rule_version', 'v1'), a->>'severity', a->>'source_type', (a->>'source_id')::uuid, a->>'explanation', coalesce(a->'evidence_json', '{}'::jsonb))
    on conflict (tenant_id, rule_code, source_type, source_id) do nothing;
    get diagnostics v_n = row_count; v_new := v_new + v_n;
  end loop;
  return jsonb_build_object('flagged', v_new);
end $$;

create function public.fin_scan_data(p_tenant_id uuid, p_since date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'amount_paise', r.amount_paise, 'processed_at', r.processed_at)) from public.payment_refunds r where r.tenant_id = p_tenant_id and r.status = 'processed' and r.processed_at::date >= p_since), '[]'::jsonb),
    'settlements', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'variance_paise', m.variance_paise, 'gross_paise', m.gross_amount_paise)) from public.reconciliation_matches m where m.tenant_id = p_tenant_id and m.variance_paise <> 0 and m.matched_at::date >= p_since), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'entry_no', e.entry_no, 'posted_at', e.posted_at, 'posted_by', e.posted_by)) from public.journal_entries e where e.tenant_id = p_tenant_id and e.posted_by is not null and e.posted_at::date >= p_since), '[]'::jsonb));
$$;

create function public.fin_anomalies_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select a.* from public.financial_anomalies a where a.tenant_id = p_tenant_id and (not coalesce(p_filters, '{}'::jsonb) ? 'status' or a.status = p_filters->>'status') and (not coalesce(p_filters, '{}'::jsonb) ? 'severity' or a.severity = p_filters->>'severity')
     order by case a.severity when 'high' then 3 when 'warning' then 2 else 1 end desc, a.detected_at desc, a.id limit greatest(least(coalesce(p_limit, 50), 200), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
$$;

create function public.fin_anomaly_resolve(p_tenant_id uuid, p_actor uuid, p_id uuid, p_status text, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.financial_anomalies%rowtype; v_final boolean;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal', 'accountant']);
  select * into a from public.financial_anomalies where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'anomaly not found' using errcode = 'P0404'; end if;
  if a.status in ('confirmed_valid', 'action_taken', 'dismissed') then raise exception 'anomaly is already %', a.status using errcode = 'P0409'; end if;
  if p_status not in ('under_review', 'confirmed_valid', 'action_taken', 'dismissed') then raise exception 'invalid status' using errcode = '22023'; end if;
  v_final := p_status in ('confirmed_valid', 'action_taken', 'dismissed');
  if v_final and (p_note is null or length(btrim(p_note)) < 3) then raise exception 'a resolution note is required' using errcode = '22023'; end if;
  update public.financial_anomalies set status = p_status, reviewed_by = p_actor, assigned_to = coalesce(assigned_to, p_actor), resolution_note = case when v_final then btrim(p_note) else resolution_note end, resolved_at = case when v_final then now() else null end where id = a.id;
  perform private.audit(p_tenant_id, 'finance.anomaly_' || p_status, 'financial_anomaly', a.id::text, jsonb_build_object('rule', a.rule_code), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return (select to_jsonb(x) from public.financial_anomalies x where x.id = a.id);
end $$;

create function public.fin_insights_data(p_tenant_id uuid, p_financial_year_id uuid, p_as_of date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'cash_paise', coalesce((select sum(case when a.normal_balance = 'debit' then l.debit_paise - l.credit_paise else l.credit_paise - l.debit_paise end)
        from public.journal_entry_lines l join public.journal_entries e on e.tenant_id = l.tenant_id and e.id = l.journal_entry_id join public.chart_of_accounts a on a.tenant_id = l.tenant_id and a.id = l.account_id
       where l.tenant_id = p_tenant_id and a.sub_type in ('bank', 'upi_clearing') and e.entry_date <= p_as_of), 0),
    'forecast', (select to_jsonb(f) - 'buckets_json' from public.cash_flow_forecasts f where f.tenant_id = p_tenant_id and f.financial_year_id = p_financial_year_id order by f.generated_at desc limit 1),
    'open_anomalies', coalesce((select jsonb_object_agg(s.severity, s.n) from (select severity, count(*) n from public.financial_anomalies where tenant_id = p_tenant_id and status in ('open', 'under_review') group by severity) s), '{}'::jsonb),
    'pending', jsonb_build_object(
      'indents', (select count(*) from public.purchase_indents where tenant_id = p_tenant_id and status = 'pending_approval'),
      'purchase_orders', (select count(*) from public.purchase_orders where tenant_id = p_tenant_id and status = 'pending_approval'),
      'invoice_discrepancies', (select count(*) from public.vendor_invoices where tenant_id = p_tenant_id and match_status = 'discrepancy'),
      'payments_awaiting_release', (select count(*) from public.vendor_invoices where tenant_id = p_tenant_id and payment_status = 'approved_for_payment')),
    'budget_lines', public.fin_budget_variance_data(p_tenant_id, p_financial_year_id));
$$;

create function public.fin_budget_line_get(p_tenant_id uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(l) from public.budget_lines l where l.tenant_id = p_tenant_id and l.id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.fin_budget_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_budget_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_budgets_list(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_budget_approve(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_budget_revise(uuid, uuid, uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.fin_budget_variance_data(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_vendor_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_vendors_list(uuid) from public, anon, authenticated;
revoke all on function public.fin_vendor_perf_data(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_indent_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_indents_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fin_indent_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.fin_quotation_add(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_po_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_po_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_pos_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.approve_purchase_order(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.fin_po_cancel(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.fin_grn_record(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_invoice_create(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_invoices_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fin_invoice_match_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_invoice_match_commit(uuid, uuid, uuid, jsonb, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fin_invoice_release_payment(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_forecast_inputs(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.fin_forecast_save(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_scenario_save(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_anomalies_record(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fin_scan_data(uuid, date) from public, anon, authenticated;
revoke all on function public.fin_anomalies_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.fin_anomaly_resolve(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.fin_insights_data(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.fin_budget_line_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fin_budget_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_budget_get(uuid, uuid) to service_role;
grant execute on function public.fin_budgets_list(uuid, uuid) to service_role;
grant execute on function public.fin_budget_approve(uuid, uuid, uuid) to service_role;
grant execute on function public.fin_budget_revise(uuid, uuid, uuid, bigint, text) to service_role;
grant execute on function public.fin_budget_variance_data(uuid, uuid) to service_role;
grant execute on function public.fin_vendor_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_vendors_list(uuid) to service_role;
grant execute on function public.fin_vendor_perf_data(uuid, uuid) to service_role;
grant execute on function public.fin_indent_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_indents_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.fin_indent_decide(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.fin_quotation_add(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_po_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_po_get(uuid, uuid) to service_role;
grant execute on function public.fin_pos_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.approve_purchase_order(uuid, uuid, uuid, text) to service_role;
grant execute on function public.fin_po_cancel(uuid, uuid, uuid, text) to service_role;
grant execute on function public.fin_grn_record(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_invoice_create(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_invoices_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.fin_invoice_match_context(uuid, uuid) to service_role;
grant execute on function public.fin_invoice_match_commit(uuid, uuid, uuid, jsonb, text, jsonb, jsonb) to service_role;
grant execute on function public.fin_invoice_release_payment(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_forecast_inputs(uuid, uuid, date) to service_role;
grant execute on function public.fin_forecast_save(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_scenario_save(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_anomalies_record(uuid, uuid, jsonb) to service_role;
grant execute on function public.fin_scan_data(uuid, date) to service_role;
grant execute on function public.fin_anomalies_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.fin_anomaly_resolve(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.fin_insights_data(uuid, uuid, date) to service_role;
grant execute on function public.fin_budget_line_get(uuid, uuid) to service_role;
