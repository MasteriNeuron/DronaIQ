-- Module 32: Cafeteria, mess and POS.
--
-- Owns cafeteria operations: facilities, counters, service windows, the menu, recipes, kitchen production and waste, meal plans and meal issue, and the
-- counter point of sale (shifts, orders, payment state, voids, refunds, reconciliation). It reuses, and does not copy: students and guardians (M3/M4, through
-- private.family_ok), M11 fee structures and invoices (a meal plan's charge is an M11 invoice, issued idempotently), M17 inventory (ingredients are
-- inventory_items; stock is only ever moved through inventory_record_movement_at, so there is no second stock ledger), M18 in-app notices and domain
-- events, M25 documents (licences are linked, not stored), M27 roles, M28 campus scope, and M31 hostel allocations (read at the moment of issue).
-- It does NOT post to the M12 ledger (journal_entries.source_type has no cafeteria value and M12 is not changed here), does NOT read M22 medical data
-- (no approved mess-safe interface exists), and adds no payment engine: cash and UPI are recorded by the cashier, never processed.
-- Everything here is service-role only; the app passes the signed-in school and person, and every function re-checks the role, the campus and the facility.
-- SQLSTATEs: P0404 not found, 42501 not allowed, 22023 invalid, P0409 conflict (duplicate, wrong state, sold out, stock short).

-- ===========================================================================
-- 1. Tables
-- ===========================================================================
create table public.caf_facilities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  kind text not null check (kind in ('cafeteria', 'mess', 'snack_counter')),
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 4000),
  version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create table public.caf_counters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  kind text not null check (kind in ('pos', 'kitchen', 'serving')),
  status text not null default 'active' check (status in ('active', 'closed')),
  unique (tenant_id, id), unique (tenant_id, facility_id, code), unique (tenant_id, id, facility_id),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_windows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, code text not null check (code ~ '^[a-z][a-z0-9_]{1,29}$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  starts_at time not null, ends_at time not null check (ends_at > starts_at),
  days integer[] not null default '{1,2,3,4,5,6}' check (cardinality(days) between 1 and 7 and days <@ array[1,2,3,4,5,6,7]),
  status text not null default 'active' check (status in ('active', 'retired')),
  unique (tenant_id, id), unique (tenant_id, facility_id, code), unique (tenant_id, id, facility_id),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_closures (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, closed_on date not null, reason text not null check (char_length(btrim(reason)) between 3 and 200),
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, facility_id, closed_on),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, user_id uuid not null,
  role text not null check (role in ('manager', 'mess_manager', 'kitchen', 'cashier', 'inventory', 'auditor')),
  status text not null default 'active' check (status in ('active', 'ended')),
  valid_from date not null default current_date, valid_to date check (valid_to is null or valid_to >= valid_from),
  assigned_by uuid not null, created_at timestamptz not null default now(),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create unique index caf_staff_active_uq on public.caf_staff (tenant_id, facility_id, user_id, role) where status = 'active';
create index caf_staff_user_idx on public.caf_staff (tenant_id, user_id) where status = 'active';

create table public.caf_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,29}$'), name text not null check (char_length(btrim(name)) between 2 and 80),
  sort_order integer not null default 0, status text not null default 'active' check (status in ('active', 'retired')),
  unique (tenant_id, id), unique (tenant_id, code)
);
create table public.caf_recipes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade, facility_id uuid,
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'), name text not null check (char_length(btrim(name)) between 2 and 120),
  yield_servings integer not null check (yield_servings between 1 and 10000),
  status text not null default 'active' check (status in ('active', 'retired')), version integer not null default 1,
  created_by uuid not null, updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_recipe_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  recipe_id uuid not null, ingredient_name text not null check (char_length(btrim(ingredient_name)) between 2 and 80),
  inventory_item_id uuid, qty_per_serving numeric(12,4) not null check (qty_per_serving > 0), unit text not null check (unit in ('pcs', 'box', 'kg', 'liter', 'pack', 'set')),
  unique (tenant_id, id), unique (tenant_id, recipe_id, ingredient_name),
  foreign key (tenant_id, recipe_id) references public.caf_recipes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, inventory_item_id) references public.inventory_items (tenant_id, id)
);
create table public.caf_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid, category_id uuid not null, code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  diet text not null check (diet in ('veg', 'non_veg', 'egg', 'vegan', 'jain', 'other')),
  allergens text[] not null default '{}' check (cardinality(allergens) <= 14),
  nutrition jsonb not null default '{}'::jsonb check (jsonb_typeof(nutrition) = 'object' and pg_column_size(nutrition) <= 1500),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000), tax_inclusive boolean not null default true, tax_label text check (tax_label is null or char_length(tax_label) <= 40),
  recipe_id uuid, status text not null default 'active' check (status in ('active', 'disabled', 'archived')), version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, code),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id),
  foreign key (tenant_id, category_id) references public.caf_categories (tenant_id, id),
  foreign key (tenant_id, recipe_id) references public.caf_recipes (tenant_id, id)
);
create table public.caf_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  item_id uuid not null, code text not null check (code ~ '^[a-z][a-z0-9_]{0,19}$'), label text not null check (char_length(btrim(label)) between 1 and 60),
  price_paise bigint not null check (price_paise between 0 and 100000000), status text not null default 'active' check (status in ('active', 'retired')),
  unique (tenant_id, id), unique (tenant_id, item_id, code),
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id) on delete cascade
);
create table public.caf_item_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  item_id uuid not null, version integer not null, snapshot jsonb not null, changed_by uuid not null, reason text, changed_at timestamptz not null default now(),
  unique (tenant_id, item_id, version),
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id) on delete cascade
);
create table public.caf_menu_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, window_id uuid not null, menu_date date not null, item_id uuid not null,
  planned_qty integer check (planned_qty is null or planned_qty between 1 and 100000),
  status text not null default 'available' check (status in ('available', 'sold_out', 'cancelled')),
  created_by uuid not null, updated_at timestamptz not null default now(),
  unique (tenant_id, facility_id, window_id, menu_date, item_id),
  foreign key (tenant_id, window_id, facility_id) references public.caf_windows (tenant_id, id, facility_id),
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id)
);
create index caf_menu_day_idx on public.caf_menu_entries (tenant_id, facility_id, menu_date);

create table public.caf_productions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, window_id uuid not null, prod_date date not null, item_id uuid not null, recipe_id uuid,
  planned_servings integer not null check (planned_servings between 1 and 100000),
  produced_servings integer check (produced_servings is null or produced_servings >= 0), served_servings integer check (served_servings is null or served_servings >= 0),
  leftover_servings integer check (leftover_servings is null or leftover_servings >= 0),
  status text not null default 'planned' check (status in ('planned', 'in_preparation', 'ready', 'serving', 'closed', 'cancelled')),
  notes text check (notes is null or char_length(notes) <= 500), version integer not null default 1,
  created_by uuid not null, started_by uuid, closed_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, window_id, facility_id) references public.caf_windows (tenant_id, id, facility_id),
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id),
  foreign key (tenant_id, recipe_id) references public.caf_recipes (tenant_id, id)
);
create unique index caf_prod_live_uq on public.caf_productions (tenant_id, facility_id, window_id, prod_date, item_id) where status <> 'cancelled';
create table public.caf_consumption (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  production_id uuid not null, recipe_line_id uuid, inventory_item_id uuid not null, ingredient_name text not null,
  required_qty numeric(12,2) not null check (required_qty > 0), consumed_qty numeric(12,2) not null check (consumed_qty >= 0),
  unit_cost_paise bigint not null check (unit_cost_paise >= 0), cost_paise bigint not null check (cost_paise >= 0),
  inv_reference text not null, state text not null default 'issued' check (state in ('issued', 'returned')),
  created_at timestamptz not null default now(),
  unique (tenant_id, production_id, inventory_item_id),
  foreign key (tenant_id, production_id) references public.caf_productions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, inventory_item_id) references public.inventory_items (tenant_id, id)
);
create table public.caf_waste (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, production_id uuid, item_id uuid, qty integer not null check (qty between 1 and 100000),
  reason text not null check (reason in ('expired', 'spoiled', 'overproduction', 'plate_waste', 'damaged', 'other')),
  cost_paise bigint not null default 0 check (cost_paise >= 0), note text check (note is null or char_length(note) <= 300),
  recorded_by uuid not null, idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id),
  foreign key (tenant_id, production_id) references public.caf_productions (tenant_id, id),
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id)
);

create table public.caf_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, code text not null check (code ~ '^[a-z][a-z0-9_]{1,39}$'), name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null check (kind in ('hostel', 'day_scholar', 'staff', 'guest', 'sponsored', 'subsidised')),
  window_ids uuid[] not null check (cardinality(window_ids) between 1 and 8), days integer[] not null default '{1,2,3,4,5,6}' check (days <@ array[1,2,3,4,5,6,7]),
  allow_charge boolean not null default false, fee_structure_id uuid references public.fee_structures(id),
  status text not null default 'active' check (status in ('active', 'retired')), created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, facility_id, code), unique (tenant_id, id, facility_id),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_enrollments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  plan_id uuid not null, facility_id uuid not null, subject_kind text not null check (subject_kind in ('student', 'staff', 'guest')),
  student_id uuid, staff_user_id uuid, guest_name text check (guest_name is null or char_length(btrim(guest_name)) between 2 and 80),
  hostel_id uuid, valid_from date not null, valid_to date not null check (valid_to >= valid_from and valid_to - valid_from <= 400),
  status text not null default 'active' check (status in ('active', 'suspended', 'cancelled', 'expired')),
  charge_limit_paise bigint not null default 0 check (charge_limit_paise between 0 and 10000000),
  billing_state text not null default 'not_required' check (billing_state in ('not_required', 'billed', 'blocked')), invoice_id uuid, sponsor_note text check (sponsor_note is null or char_length(sponsor_note) <= 200),
  version integer not null default 1, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((subject_kind = 'student' and student_id is not null and staff_user_id is null and guest_name is null) or (subject_kind = 'staff' and staff_user_id is not null and student_id is null and guest_name is null) or (subject_kind = 'guest' and guest_name is not null and student_id is null and staff_user_id is null)),
  foreign key (tenant_id, plan_id, facility_id) references public.caf_plans (tenant_id, id, facility_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, hostel_id) references public.hst_hostels (tenant_id, id)
);
create unique index caf_enroll_live_uq on public.caf_enrollments (tenant_id, plan_id, student_id) where status in ('active', 'suspended') and student_id is not null;
create index caf_enroll_student_idx on public.caf_enrollments (tenant_id, student_id) where student_id is not null;
create table public.caf_meal_issues (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, window_id uuid not null, counter_id uuid, service_date date not null, enrollment_id uuid,
  subject_kind text not null check (subject_kind in ('student', 'staff', 'guest')), student_id uuid, staff_user_id uuid, guest_name text,
  subject_key text generated always as (coalesce(student_id::text, staff_user_id::text, 'g:' || lower(guest_name))) stored,
  kind text not null default 'entitlement' check (kind in ('entitlement', 'exception')), reason text check (reason is null or char_length(reason) <= 300),
  issued_by uuid not null, approved_by uuid, status text not null default 'issued' check (status in ('issued', 'voided')), voided_by uuid, void_reason text,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (kind = 'entitlement' or (approved_by is not null and reason is not null)),
  foreign key (tenant_id, window_id, facility_id) references public.caf_windows (tenant_id, id, facility_id),
  foreign key (tenant_id, enrollment_id) references public.caf_enrollments (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
-- The backstop for "one entitlement meal per person, window and day": two cashiers cannot both serve the same plate to the same child.
create unique index caf_issue_once_uq on public.caf_meal_issues (tenant_id, facility_id, window_id, service_date, subject_key) where kind = 'entitlement' and status = 'issued';
create index caf_issue_day_idx on public.caf_meal_issues (tenant_id, facility_id, service_date);

create table public.caf_shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, counter_id uuid not null, cashier_id uuid not null,
  opened_at timestamptz not null default now(), opening_cash_paise bigint not null check (opening_cash_paise between 0 and 100000000),
  status text not null default 'open' check (status in ('open', 'closed')), closed_at timestamptz,
  counted_cash_paise bigint check (counted_cash_paise is null or counted_cash_paise >= 0), expected_cash_paise bigint, variance_paise bigint, close_note text check (close_note is null or char_length(close_note) <= 300),
  reviewed_by uuid, reviewed_at timestamptz, review_note text check (review_note is null or char_length(review_note) <= 300),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, counter_id, facility_id) references public.caf_counters (tenant_id, id, facility_id)
);
create unique index caf_shift_open_counter_uq on public.caf_shifts (tenant_id, counter_id) where status = 'open';
create unique index caf_shift_open_cashier_uq on public.caf_shifts (tenant_id, cashier_id) where status = 'open';
create table public.caf_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, counter_id uuid not null, shift_id uuid not null, order_no text not null,
  customer_kind text not null check (customer_kind in ('student', 'staff', 'guest')), student_id uuid, staff_user_id uuid, guest_name text check (guest_name is null or char_length(btrim(guest_name)) between 2 and 80),
  order_status text not null default 'draft' check (order_status in ('draft', 'confirmed', 'cancelled', 'voided')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'charged', 'refund_pending', 'partially_refunded', 'refunded')),
  payment_method text check (payment_method in ('cash', 'upi_manual', 'student_charge')), payment_reference text check (payment_reference is null or payment_reference ~ '^[A-Za-z0-9-]{4,40}$'),
  payment_verified boolean not null default false, tendered_paise bigint, change_paise bigint,
  subtotal_paise bigint not null check (subtotal_paise >= 0), discount_paise bigint not null default 0 check (discount_paise >= 0), discount_reason text check (discount_reason is null or char_length(discount_reason) between 3 and 200), discount_by uuid,
  tax_paise bigint not null default 0 check (tax_paise >= 0), total_paise bigint not null check (total_paise >= 0), tax_breakdown jsonb not null default '{}'::jsonb,
  charge_state text not null default 'not_charged' check (charge_state in ('not_charged', 'pending_billing', 'settled', 'waived')), charge_settled_invoice_id uuid, charge_settled_by uuid,
  created_by uuid not null, confirmed_by uuid, confirmed_at timestamptz, cancelled_by uuid, cancel_reason text, voided_by uuid, voided_at timestamptz, void_reason text,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), confirm_key text check (confirm_key is null or char_length(confirm_key) between 8 and 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key), unique (tenant_id, confirm_key), unique (tenant_id, facility_id, order_no),
  check ((customer_kind = 'student' and student_id is not null and staff_user_id is null and guest_name is null) or (customer_kind = 'staff' and staff_user_id is not null and student_id is null and guest_name is null) or (customer_kind = 'guest' and guest_name is not null and student_id is null and staff_user_id is null)),
  check (total_paise = subtotal_paise - discount_paise + case when tax_breakdown ? 'exclusive_added' then (tax_breakdown->>'exclusive_added')::bigint else 0 end),
  foreign key (tenant_id, counter_id, facility_id) references public.caf_counters (tenant_id, id, facility_id),
  foreign key (tenant_id, shift_id) references public.caf_shifts (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index caf_orders_day_idx on public.caf_orders (tenant_id, facility_id, created_at desc);
create index caf_orders_shift_idx on public.caf_orders (tenant_id, shift_id);
create table public.caf_order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null, item_id uuid not null, variant_id uuid not null, item_name text not null, variant_label text not null, allergens text[] not null default '{}',
  qty integer not null check (qty between 1 and 200), unit_price_paise bigint not null check (unit_price_paise >= 0), discount_paise bigint not null default 0 check (discount_paise >= 0),
  tax_bps integer not null check (tax_bps between 0 and 10000), tax_inclusive boolean not null, tax_paise bigint not null check (tax_paise >= 0), line_total_paise bigint not null check (line_total_paise >= 0),
  foreign key (tenant_id, order_id) references public.caf_orders (tenant_id, id) on delete cascade,
  foreign key (tenant_id, item_id) references public.caf_items (tenant_id, id),
  foreign key (tenant_id, variant_id) references public.caf_variants (tenant_id, id)
);
create index caf_lines_order_idx on public.caf_order_lines (tenant_id, order_id);
create table public.caf_refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null, amount_paise bigint not null check (amount_paise > 0), reason text not null check (char_length(btrim(reason)) between 3 and 300),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'completed')),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  completed_by uuid, completed_at timestamptz, completed_shift_id uuid, payout_reference text check (payout_reference is null or payout_reference ~ '^[A-Za-z0-9-]{4,40}$'),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  check (decided_by is null or decided_by <> requested_by),
  foreign key (tenant_id, order_id) references public.caf_orders (tenant_id, id)
);
create table public.caf_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  facility_id uuid not null, document_id uuid not null, kind text not null check (kind in ('licence', 'food_safety', 'inspection', 'pest_control', 'other')),
  valid_until date, linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, facility_id, document_id),
  foreign key (tenant_id, facility_id) references public.caf_facilities (tenant_id, id)
);
create table public.caf_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, actor_role text, facility_id uuid, campus_id uuid, student_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 3000)
);
create index caf_events_facility_idx on public.caf_events (tenant_id, facility_id, occurred_at desc);
create index caf_events_ref_idx on public.caf_events (tenant_id, ref_type, ref_id);


-- ===========================================================================
-- 1b. Row-level security: forced, and only the service role may touch the tables
-- ===========================================================================
alter table public.caf_facilities enable row level security; alter table public.caf_facilities force row level security;
alter table public.caf_counters enable row level security; alter table public.caf_counters force row level security;
alter table public.caf_windows enable row level security; alter table public.caf_windows force row level security;
alter table public.caf_closures enable row level security; alter table public.caf_closures force row level security;
alter table public.caf_staff enable row level security; alter table public.caf_staff force row level security;
alter table public.caf_categories enable row level security; alter table public.caf_categories force row level security;
alter table public.caf_recipes enable row level security; alter table public.caf_recipes force row level security;
alter table public.caf_recipe_lines enable row level security; alter table public.caf_recipe_lines force row level security;
alter table public.caf_items enable row level security; alter table public.caf_items force row level security;
alter table public.caf_variants enable row level security; alter table public.caf_variants force row level security;
alter table public.caf_item_versions enable row level security; alter table public.caf_item_versions force row level security;
alter table public.caf_menu_entries enable row level security; alter table public.caf_menu_entries force row level security;
alter table public.caf_productions enable row level security; alter table public.caf_productions force row level security;
alter table public.caf_consumption enable row level security; alter table public.caf_consumption force row level security;
alter table public.caf_waste enable row level security; alter table public.caf_waste force row level security;
alter table public.caf_plans enable row level security; alter table public.caf_plans force row level security;
alter table public.caf_enrollments enable row level security; alter table public.caf_enrollments force row level security;
alter table public.caf_meal_issues enable row level security; alter table public.caf_meal_issues force row level security;
alter table public.caf_shifts enable row level security; alter table public.caf_shifts force row level security;
alter table public.caf_orders enable row level security; alter table public.caf_orders force row level security;
alter table public.caf_order_lines enable row level security; alter table public.caf_order_lines force row level security;
alter table public.caf_refunds enable row level security; alter table public.caf_refunds force row level security;
alter table public.caf_documents enable row level security; alter table public.caf_documents force row level security;
alter table public.caf_events enable row level security; alter table public.caf_events force row level security;
revoke all on public.caf_facilities, public.caf_counters, public.caf_windows, public.caf_closures, public.caf_staff, public.caf_categories, public.caf_recipes, public.caf_recipe_lines, public.caf_items, public.caf_variants, public.caf_item_versions, public.caf_menu_entries, public.caf_productions, public.caf_consumption, public.caf_waste, public.caf_plans, public.caf_enrollments, public.caf_meal_issues, public.caf_shifts, public.caf_orders, public.caf_order_lines, public.caf_refunds, public.caf_documents, public.caf_events from public, anon, authenticated;
grant select, insert, update, delete on public.caf_facilities, public.caf_counters, public.caf_windows, public.caf_closures, public.caf_staff, public.caf_categories, public.caf_recipes, public.caf_recipe_lines, public.caf_items, public.caf_variants, public.caf_menu_entries, public.caf_productions, public.caf_consumption, public.caf_waste, public.caf_plans, public.caf_enrollments, public.caf_meal_issues, public.caf_shifts, public.caf_orders, public.caf_order_lines, public.caf_refunds, public.caf_documents to service_role;
grant select, insert on public.caf_events, public.caf_item_versions to service_role;

-- ===========================================================================
-- 2. Append-only tables
-- ===========================================================================
create function private.caf_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'this cafeteria record cannot be changed' using errcode = '42501';
end $$;
create function private.caf_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this cafeteria record cannot be changed' using errcode = '42501'; end $$;
create trigger caf_events_no_change before update or delete on public.caf_events for each row execute function private.caf_immutable();
create trigger caf_events_no_truncate before truncate on public.caf_events for each statement execute function private.caf_no_truncate();
create trigger caf_item_versions_no_change before update or delete on public.caf_item_versions for each row execute function private.caf_immutable();
create trigger caf_item_versions_no_truncate before truncate on public.caf_item_versions for each statement execute function private.caf_no_truncate();
-- A confirmed order's money cannot be rewritten: only its states, and the void and refund fields, move.
create function private.caf_order_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.order_status in ('confirmed', 'voided', 'cancelled') and (new.subtotal_paise, new.discount_paise, new.tax_paise, new.total_paise, new.customer_kind, new.facility_id, new.shift_id) is distinct from (old.subtotal_paise, old.discount_paise, old.tax_paise, old.total_paise, old.customer_kind, old.facility_id, old.shift_id) then
    raise exception 'the amounts of a confirmed order cannot change' using errcode = '42501'; end if;
  return new;
end $$;
create trigger caf_orders_guard before update on public.caf_orders for each row execute function private.caf_order_guard();
create function private.caf_lines_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select order_status into v from public.caf_orders where tenant_id = coalesce(new.tenant_id, old.tenant_id) and id = coalesce(new.order_id, old.order_id);
  if v is not null and v <> 'draft' then raise exception 'the lines of a confirmed order cannot change' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger caf_lines_guard before update or delete on public.caf_order_lines for each row execute function private.caf_lines_guard();

-- ===========================================================================
-- 3. Helpers: who may do what, in which facility, on which campus
-- ===========================================================================
create function private.caf_event(p_tenant uuid, p_actor uuid, p_action text, p_facility uuid, p_student uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.caf_events (tenant_id, action, actor_user_id, actor_role, facility_id, campus_id, student_id, ref_type, ref_id, meta)
  values (p_tenant, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1),
          p_facility, (select f.campus_id from public.caf_facilities f where f.tenant_id = p_tenant and f.id = p_facility), p_student, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.caf_is_admin(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.caf_covers(p_tenant uuid, p_actor uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return p_campus::text in (select jsonb_array_elements_text(v->'campus_ids'));
end $$;
create function private.caf_facility(p_tenant uuid, p_id uuid) returns public.caf_facilities language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities;
begin
  select * into f from public.caf_facilities where tenant_id = p_tenant and id = p_id;
  if not found then raise exception 'facility not found' using errcode = 'P0404'; end if;
  return f;
end $$;
-- Capabilities: manage (set-up, price lists, staff: administrators only), menu, kitchen, serve (issue entitlement meals), pos, approve (discounts, voids, refunds,
-- exception meals, shift review), stock (move ingredients), view, report, audit, settle (reconcile charges with M11).
create function private.caf_can(p_tenant uuid, p_actor uuid, p_facility uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities; s record; v_role text;
begin
  select * into f from public.caf_facilities where tenant_id = p_tenant and id = p_facility;
  if not found then return false; end if;
  if private.caf_is_admin(p_tenant, p_actor) then return private.caf_covers(p_tenant, p_actor, f.campus_id); end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1;
  if v_role is null or v_role in ('parent', 'student') then return false; end if;
  if v_role = 'accountant' and p_cap in ('view', 'report', 'settle') and private.caf_covers(p_tenant, p_actor, f.campus_id) then return true; end if;
  if p_cap = 'manage' then return false; end if;
  for s in select st.role from public.caf_staff st where st.tenant_id = p_tenant and st.facility_id = p_facility and st.user_id = p_actor and st.status = 'active' and (st.valid_to is null or st.valid_to >= current_date) and st.valid_from <= current_date loop
    if s.role in ('manager', 'mess_manager') and p_cap in ('setup', 'menu', 'kitchen', 'serve', 'pos', 'approve', 'stock', 'view', 'report', 'audit', 'settle') then return true; end if;
    if s.role = 'kitchen' and p_cap in ('kitchen', 'serve', 'view') then return true; end if;
    if s.role = 'cashier' and p_cap in ('pos', 'serve', 'view') then return true; end if;
    if s.role = 'inventory' and p_cap in ('stock', 'view') then return true; end if;
    if s.role = 'auditor' and p_cap in ('view', 'report', 'audit') then return true; end if;
  end loop;
  return false;
end $$;
create function private.caf_need(p_tenant uuid, p_actor uuid, p_facility uuid, p_cap text) returns public.caf_facilities language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_facility(p_tenant, p_facility);
begin
  if not private.caf_can(p_tenant, p_actor, p_facility, p_cap) then raise exception 'not allowed' using errcode = '42501'; end if;
  return f;
end $$;
create function private.caf_facilities_for(p_tenant uuid, p_actor uuid, p_cap text) returns setof public.caf_facilities language sql stable security definer set search_path = '' as $$
  select f.* from public.caf_facilities f where f.tenant_id = p_tenant and private.caf_can(p_tenant, p_actor, f.id, p_cap)
$$;
create function private.caf_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if;
  return p;
end $$;
create function private.caf_denied(p_tenant uuid, p_actor uuid, p_facility uuid, p_ref_type text, p_ref uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.caf_event(p_tenant, p_actor, 'security.' || p_reason, p_facility, null, p_ref_type, p_ref, '{}'::jsonb);
  return jsonb_build_object('denied', p_reason);
end $$;
create function private.caf_emit(p_tenant uuid, p_type text, p_payload jsonb, p_key text) returns void language sql volatile security definer set search_path = '' as $$
  select public.emit_domain_event(p_tenant, p_type, p_payload, left(p_key, 200))
$$;
-- Today and the time of day in the school's own clock (India).
create function private.caf_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function private.caf_now_time() returns time language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::time $$;
create function private.caf_notify_guardians(p_tenant uuid, p_student uuid, p_title text, p_body text) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; g record;
begin
  for g in select distinct gu.user_id from public.student_guardians sg join public.guardians gu on gu.tenant_id = sg.tenant_id and gu.id = sg.guardian_id
            where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.receives_alerts and gu.user_id is not null loop
    if private.family_ok(p_tenant, g.user_id, p_student, 'communications') then perform private.notify(p_tenant, g.user_id, 'system', p_title, p_body, null); n := n + 1; end if;
  end loop;
  return n;
end $$;
create function private.caf_notify_staff(p_tenant uuid, p_facility uuid, p_roles text[], p_title text, p_body text) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; s record;
begin
  for s in select distinct st.user_id from public.caf_staff st where st.tenant_id = p_tenant and st.facility_id = p_facility and st.status = 'active' and st.role = any(p_roles) loop
    perform private.notify(p_tenant, s.user_id, 'system', p_title, p_body, null); n := n + 1;
  end loop;
  return n;
end $$;
create function private.caf_student_campus(p_tenant uuid, p_student uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select p.campus_id from public.student_campus_placements p where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_to is null
$$;
-- Is this student a checked-in boarder of this hostel on this day and not away on leave? Read from M31's own records at the moment of issue (never a stored copy);
-- the same conditions M31's mess roster applies. A test keeps the two in agreement.
create function private.caf_hostel_resident(p_tenant uuid, p_student uuid, p_hostel uuid, p_on date) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.hst_allocations a where a.tenant_id = p_tenant and a.student_id = p_student and (p_hostel is null or a.hostel_id = p_hostel) and a.status = 'checked_in' and a.valid_from <= p_on and (a.valid_to is null or a.valid_to >= p_on)
      and not exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status in ('departed', 'overdue', 'missing') and l.departed_at::date <= p_on)
      and not exists (select 1 from public.hst_leaves l where l.tenant_id = a.tenant_id and l.allocation_id = a.id and l.status = 'approved' and p_on between l.from_at::date and l.to_at::date))
$$;

-- May this person work with this student in this facility? The student must be on the facility's campus (a school-wide facility serves every campus); an administrator or
-- finance viewer must also be scoped to that campus. Cafeteria staff are scoped by their assignment to the facility.
create function private.caf_student_ok(p_tenant uuid, p_actor uuid, p_facility uuid, p_student uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities; v_campus uuid := private.caf_student_campus(p_tenant, p_student); v_role text;
begin
  select * into f from public.caf_facilities where tenant_id = p_tenant and id = p_facility;
  if not found or v_campus is null and f.campus_id is not null then return false; end if;
  if f.campus_id is not null and f.campus_id <> v_campus then return false; end if;
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1;
  if private.caf_is_admin(p_tenant, p_actor) or v_role = 'accountant' then return private.caf_covers(p_tenant, p_actor, v_campus); end if;
  return true;
end $$;

-- ===========================================================================
-- 4. Set-up: facilities, counters, service windows, closures, staff
-- ===========================================================================
create function private.caf_caps(p_tenant uuid, p_actor uuid, p_facility uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c order by c), '{}') from unnest(array['manage', 'setup', 'menu', 'kitchen', 'serve', 'pos', 'approve', 'stock', 'view', 'report', 'audit', 'settle']) c where private.caf_can(p_tenant, p_actor, p_facility, c)
$$;
create function private.caf_any(p_tenant uuid, p_actor uuid, p_cap text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.caf_facilities f where f.tenant_id = p_tenant and private.caf_can(p_tenant, p_actor, f.id, p_cap))
$$;
-- Catalogue records belong to one facility, or (facility null) to the whole school, which only a school-wide administrator manages.
create function private.caf_catalogue_need(p_tenant uuid, p_actor uuid, p_facility uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_facility is null then
    if not (private.caf_is_admin(p_tenant, p_actor) and private.caf_covers(p_tenant, p_actor, null)) then raise exception 'not allowed' using errcode = '42501'; end if;
  else perform private.caf_need(p_tenant, p_actor, p_facility, p_cap); end if;
end $$;
create function private.caf_clean_settings(s jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; out jsonb := '{}'::jsonb;
begin
  s := coalesce(s, '{}'::jsonb);
  if jsonb_typeof(s) <> 'object' then raise exception 'settings must be an object' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(s) loop
    if k not in ('max_cashier_discount_bps', 'allow_student_charge') then raise exception 'unknown setting %', k using errcode = '22023'; end if;
  end loop;
  if s ? 'max_cashier_discount_bps' then
    if (s->>'max_cashier_discount_bps')::int not between 0 and 10000 then raise exception 'discount limit must be 0 to 10000 basis points' using errcode = '22023'; end if;
    out := out || jsonb_build_object('max_cashier_discount_bps', (s->>'max_cashier_discount_bps')::int);
  end if;
  if s ? 'allow_student_charge' then out := out || jsonb_build_object('allow_student_charge', (s->>'allow_student_charge')::boolean); end if;
  return out;
end $$;

create function public.caf_facility_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities; v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if nullif(p->>'id', '') is null then
    if not (private.caf_is_admin(p_tenant_id, p_actor_id) and private.caf_covers(p_tenant_id, p_actor_id, v_campus)) then raise exception 'not allowed' using errcode = '42501'; end if;
    insert into public.caf_facilities (tenant_id, campus_id, code, name, kind, status, settings, created_by)
    values (p_tenant_id, v_campus, p->>'code', p->>'name', p->>'kind', coalesce(p->>'status', 'active'), private.caf_clean_settings(p->'settings'), p_actor_id) returning * into f;
    perform private.caf_event(p_tenant_id, p_actor_id, 'facility.created', f.id, null, 'facility', f.id, jsonb_build_object('kind', f.kind));
  else
    f := private.caf_need(p_tenant_id, p_actor_id, (p->>'id')::uuid, 'manage');
    if p ? 'expected_version' and (p->>'expected_version')::int <> f.version then raise exception 'the facility changed since you opened it' using errcode = 'P0409'; end if;
    update public.caf_facilities set name = coalesce(p->>'name', name), status = coalesce(p->>'status', status), settings = case when p ? 'settings' then private.caf_clean_settings(p->'settings') else settings end,
           version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = f.id returning * into f;
    perform private.caf_event(p_tenant_id, p_actor_id, 'facility.updated', f.id, null, 'facility', f.id, jsonb_build_object('status', f.status));
  end if;
  return to_jsonb(f);
end $$;
create function public.caf_counter_save_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.caf_counters;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  if nullif(p->>'id', '') is null then
    insert into public.caf_counters (tenant_id, facility_id, code, name, kind) values (p_tenant_id, p_facility_id, p->>'code', p->>'name', p->>'kind') returning * into c;
  else
    update public.caf_counters set name = coalesce(p->>'name', name), status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and facility_id = p_facility_id and id = (p->>'id')::uuid returning * into c;
    if not found then raise exception 'counter not found' using errcode = 'P0404'; end if;
    if c.status = 'closed' and exists (select 1 from public.caf_shifts s where s.tenant_id = p_tenant_id and s.counter_id = c.id and s.status = 'open') then raise exception 'close the open shift first' using errcode = 'P0409'; end if;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'counter.saved', p_facility_id, null, 'counter', c.id, jsonb_build_object('status', c.status));
  return to_jsonb(c);
end $$;
create function public.caf_window_save_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.caf_windows; v_days integer[];
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  if p ? 'days' then select array_agg(x::int order by x::int) into v_days from jsonb_array_elements_text(p->'days') x; end if;
  if nullif(p->>'id', '') is null then
    insert into public.caf_windows (tenant_id, facility_id, code, name, starts_at, ends_at, days) values (p_tenant_id, p_facility_id, p->>'code', p->>'name', (p->>'starts_at')::time, (p->>'ends_at')::time, coalesce(v_days, '{1,2,3,4,5,6}')) returning * into w;
  else
    update public.caf_windows set name = coalesce(p->>'name', name), starts_at = coalesce((p->>'starts_at')::time, starts_at), ends_at = coalesce((p->>'ends_at')::time, ends_at), days = coalesce(v_days, days), status = coalesce(p->>'status', status)
     where tenant_id = p_tenant_id and facility_id = p_facility_id and id = (p->>'id')::uuid returning * into w;
    if not found then raise exception 'service window not found' using errcode = 'P0404'; end if;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'window.saved', p_facility_id, null, 'window', w.id, jsonb_build_object('code', w.code));
  return to_jsonb(w);
end $$;
create function public.caf_closure_set_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_on date, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.caf_closures;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  insert into public.caf_closures (tenant_id, facility_id, closed_on, reason, created_by) values (p_tenant_id, p_facility_id, p_on, p_reason, p_actor_id)
    on conflict (tenant_id, facility_id, closed_on) do update set reason = excluded.reason returning * into c;
  perform private.caf_event(p_tenant_id, p_actor_id, 'closure.set', p_facility_id, null, 'closure', c.id, jsonb_build_object('on', p_on));
  return to_jsonb(c);
end $$;
create function public.caf_closure_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_on date) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare n integer;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  delete from public.caf_closures where tenant_id = p_tenant_id and facility_id = p_facility_id and closed_on = p_on;
  get diagnostics n = row_count;
  if n > 0 then perform private.caf_event(p_tenant_id, p_actor_id, 'closure.removed', p_facility_id, null, 'closure', null, jsonb_build_object('on', p_on)); end if;
  return jsonb_build_object('removed', n);
end $$;
create function public.caf_staff_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_user_id uuid, p_role text, p_valid_to date default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'manage'); s public.caf_staff; v_role text;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' limit 1;
  if v_role is null or v_role in ('parent', 'student') then raise exception 'only an active staff member can be assigned' using errcode = '22023'; end if;
  if f.campus_id is not null and not private.campus_allows_user(p_tenant_id, p_user_id, f.campus_id) then raise exception 'this person is not scoped to the facility''s campus' using errcode = '22023'; end if;
  insert into public.caf_staff (tenant_id, facility_id, user_id, role, valid_to, assigned_by) values (p_tenant_id, p_facility_id, p_user_id, p_role, p_valid_to, p_actor_id)
    on conflict (tenant_id, facility_id, user_id, role) where status = 'active' do update set valid_to = excluded.valid_to returning * into s;
  perform private.caf_event(p_tenant_id, p_actor_id, 'staff.assigned', p_facility_id, null, 'staff', s.id, jsonb_build_object('role', p_role));
  return to_jsonb(s);
end $$;
create function public.caf_staff_end_v1(p_tenant_id uuid, p_actor_id uuid, p_staff_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.caf_staff;
begin
  select * into s from public.caf_staff where tenant_id = p_tenant_id and id = p_staff_id;
  if not found then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, s.facility_id, 'manage');
  if s.role = 'cashier' and exists (select 1 from public.caf_shifts x where x.tenant_id = p_tenant_id and x.cashier_id = s.user_id and x.status = 'open' and x.facility_id = s.facility_id) then raise exception 'close the cashier''s open shift first' using errcode = 'P0409'; end if;
  update public.caf_staff set status = 'ended', valid_to = least(coalesce(valid_to, current_date), current_date) where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.caf_event(p_tenant_id, p_actor_id, 'staff.ended', s.facility_id, null, 'staff', s.id, jsonb_build_object('role', s.role));
  return to_jsonb(s);
end $$;
create function public.caf_facilities_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('my_capabilities', private.caf_caps(p_tenant_id, p_actor_id, f.id)) order by f.code), '[]'::jsonb)
    from private.caf_facilities_for(p_tenant_id, p_actor_id, 'view') f
$$;
create function public.caf_facility_get_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view'); v_staff boolean := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'setup') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'audit');
begin
  return to_jsonb(f) || jsonb_build_object('my_capabilities', private.caf_caps(p_tenant_id, p_actor_id, f.id),
    'counters', coalesce((select jsonb_agg(to_jsonb(c) order by c.code) from public.caf_counters c where c.tenant_id = p_tenant_id and c.facility_id = f.id), '[]'::jsonb),
    'windows', coalesce((select jsonb_agg(to_jsonb(w) order by w.starts_at) from public.caf_windows w where w.tenant_id = p_tenant_id and w.facility_id = f.id), '[]'::jsonb),
    'closures', coalesce((select jsonb_agg(jsonb_build_object('on', x.closed_on, 'reason', x.reason) order by x.closed_on) from public.caf_closures x where x.tenant_id = p_tenant_id and x.facility_id = f.id and x.closed_on >= private.caf_today()), '[]'::jsonb),
    'staff', case when v_staff then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_id', s.user_id, 'role', s.role, 'valid_to', s.valid_to) order by s.role) from public.caf_staff s where s.tenant_id = p_tenant_id and s.facility_id = f.id and s.status = 'active'), '[]'::jsonb) else null end);
end $$;

-- ===========================================================================
-- 5. Catalogue and menu
-- ===========================================================================
create function private.caf_snap_item(p_tenant uuid, p_item uuid, p_actor uuid, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_items; v integer;
begin
  update public.caf_items set version = version + 1, updated_at = now() where tenant_id = p_tenant and id = p_item returning * into i;
  insert into public.caf_item_versions (tenant_id, item_id, version, snapshot, changed_by, reason)
  values (p_tenant, p_item, i.version, to_jsonb(i) || jsonb_build_object('variants', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'label', x.label, 'price_paise', x.price_paise, 'status', x.status) order by x.code) from public.caf_variants x where x.tenant_id = p_tenant and x.item_id = p_item), '[]'::jsonb)), p_actor, left(p_reason, 200));
end $$;
create function private.caf_norm_allergens(a jsonb) returns text[] language plpgsql immutable set search_path = '' as $$
declare r text[];
begin
  if a is null or jsonb_typeof(a) <> 'array' then return '{}'; end if;
  select coalesce(array_agg(distinct lower(btrim(x)) order by lower(btrim(x))), '{}') into r from jsonb_array_elements_text(a) x where btrim(x) <> '';
  if exists (select 1 from unnest(r) y where char_length(y) > 40) then raise exception 'an allergen name is too long' using errcode = '22023'; end if;
  return r;
end $$;
create function private.caf_item_json(p_tenant uuid, i public.caf_items) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'facility_id', i.facility_id, 'category_id', i.category_id, 'code', i.code, 'name', i.name, 'diet', i.diet, 'allergens', i.allergens, 'nutrition', i.nutrition, 'tax_bps', i.tax_bps, 'tax_inclusive', i.tax_inclusive, 'tax_label', i.tax_label, 'recipe_id', i.recipe_id, 'status', i.status, 'version', i.version) || jsonb_build_object('allergen_notice', 'Allergens are declared by the school from the recipe and are not independently verified. Anyone with an allergy must ask the cafeteria staff.',
    'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'code', v.code, 'label', v.label, 'price_paise', v.price_paise, 'status', v.status) order by v.price_paise, v.code) from public.caf_variants v where v.tenant_id = p_tenant and v.item_id = i.id), '[]'::jsonb))
$$;
create function public.caf_category_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.caf_categories;
begin
  if not (private.caf_any(p_tenant_id, p_actor_id, 'menu') or private.caf_is_admin(p_tenant_id, p_actor_id)) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.caf_categories (tenant_id, code, name, sort_order, status) values (p_tenant_id, p->>'code', p->>'name', coalesce((p->>'sort_order')::int, 0), coalesce(p->>'status', 'active'))
    on conflict (tenant_id, code) do update set name = excluded.name, sort_order = excluded.sort_order, status = excluded.status returning * into c;
  perform private.caf_event(p_tenant_id, p_actor_id, 'category.saved', null, null, 'category', c.id, jsonb_build_object('code', c.code));
  return to_jsonb(c);
end $$;
create function public.caf_categories_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.caf_any(p_tenant_id, p_actor_id, 'view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.sort_order, c.code) from public.caf_categories c where c.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.caf_item_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_items; v_fac uuid; v_rec public.caf_recipes;
begin
  if nullif(p->>'id', '') is null then
    v_fac := nullif(p->>'facility_id', '')::uuid;
    perform private.caf_catalogue_need(p_tenant_id, p_actor_id, v_fac, 'menu');
  else
    select * into i from public.caf_items where tenant_id = p_tenant_id and id = (p->>'id')::uuid;
    if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
    v_fac := i.facility_id;
    perform private.caf_catalogue_need(p_tenant_id, p_actor_id, v_fac, 'menu');
    if p ? 'expected_version' and (p->>'expected_version')::int <> i.version then raise exception 'the item changed since you opened it' using errcode = 'P0409'; end if;
  end if;
  if nullif(p->>'recipe_id', '') is not null then
    select * into v_rec from public.caf_recipes r where r.tenant_id = p_tenant_id and r.id = (p->>'recipe_id')::uuid and r.status = 'active';
    if not found then raise exception 'recipe not found' using errcode = 'P0404'; end if;
    if v_rec.facility_id is not null and v_rec.facility_id is distinct from v_fac then raise exception 'that recipe belongs to another facility' using errcode = '22023'; end if;
  end if;
  if i.id is null then
    insert into public.caf_items (tenant_id, facility_id, category_id, code, name, diet, allergens, nutrition, tax_bps, tax_inclusive, tax_label, recipe_id, created_by)
    values (p_tenant_id, v_fac, (p->>'category_id')::uuid, p->>'code', p->>'name', p->>'diet', private.caf_norm_allergens(p->'allergens'), coalesce(p->'nutrition', '{}'::jsonb), coalesce((p->>'tax_bps')::int, 0), coalesce((p->>'tax_inclusive')::boolean, true), nullif(p->>'tax_label', ''), nullif(p->>'recipe_id', '')::uuid, p_actor_id) returning * into i;
    perform private.caf_snap_item(p_tenant_id, i.id, p_actor_id, 'created');
    perform private.caf_event(p_tenant_id, p_actor_id, 'item.created', v_fac, null, 'item', i.id, jsonb_build_object('code', i.code));
  else
    update public.caf_items set category_id = coalesce((p->>'category_id')::uuid, category_id), name = coalesce(p->>'name', name), diet = coalesce(p->>'diet', diet),
           allergens = case when p ? 'allergens' then private.caf_norm_allergens(p->'allergens') else allergens end, nutrition = coalesce(p->'nutrition', nutrition),
           tax_bps = coalesce((p->>'tax_bps')::int, tax_bps), tax_inclusive = coalesce((p->>'tax_inclusive')::boolean, tax_inclusive), tax_label = case when p ? 'tax_label' then nullif(p->>'tax_label', '') else tax_label end,
           recipe_id = case when p ? 'recipe_id' then nullif(p->>'recipe_id', '')::uuid else recipe_id end where tenant_id = p_tenant_id and id = i.id;
    perform private.caf_snap_item(p_tenant_id, i.id, p_actor_id, coalesce(p->>'reason', 'updated'));
    perform private.caf_event(p_tenant_id, p_actor_id, 'item.updated', v_fac, null, 'item', i.id, '{}'::jsonb);
  end if;
  select * into i from public.caf_items where tenant_id = p_tenant_id and id = i.id;
  return private.caf_item_json(p_tenant_id, i);
end $$;
create function public.caf_variant_save_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_items; v public.caf_variants; v_old bigint;
begin
  select * into i from public.caf_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  perform private.caf_catalogue_need(p_tenant_id, p_actor_id, i.facility_id, 'approve');
  select * into v from public.caf_variants where tenant_id = p_tenant_id and item_id = i.id and (id = nullif(p->>'id', '')::uuid or (nullif(p->>'id', '') is null and code = p->>'code'));
  if found then
    v_old := v.price_paise;
    update public.caf_variants set label = coalesce(p->>'label', label), price_paise = coalesce((p->>'price_paise')::bigint, price_paise), status = coalesce(p->>'status', status) where tenant_id = p_tenant_id and id = v.id returning * into v;
  else
    insert into public.caf_variants (tenant_id, item_id, code, label, price_paise, status) values (p_tenant_id, i.id, p->>'code', p->>'label', (p->>'price_paise')::bigint, coalesce(p->>'status', 'active')) returning * into v;
  end if;
  perform private.caf_snap_item(p_tenant_id, i.id, p_actor_id, 'price list');
  perform private.caf_event(p_tenant_id, p_actor_id, case when v_old is not null and v_old <> v.price_paise then 'item.price_changed' else 'item.variant_saved' end, i.facility_id, null, 'item', i.id,
    jsonb_build_object('variant', v.code, 'from_paise', v_old, 'to_paise', v.price_paise));
  return to_jsonb(v);
end $$;
create function public.caf_item_status_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_status text, p_reason text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_items; n integer := 0;
begin
  if p_status not in ('active', 'disabled', 'archived') then raise exception 'status must be active, disabled or archived' using errcode = '22023'; end if;
  select * into i from public.caf_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  perform private.caf_catalogue_need(p_tenant_id, p_actor_id, i.facility_id, 'menu');
  if i.status = 'archived' and p_status <> 'archived' then raise exception 'an archived item stays archived' using errcode = 'P0409'; end if;
  update public.caf_items set status = p_status where tenant_id = p_tenant_id and id = i.id;
  if p_status <> 'active' then
    update public.caf_menu_entries set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and item_id = i.id and menu_date >= private.caf_today() and status <> 'cancelled';
    get diagnostics n = row_count;
  end if;
  perform private.caf_snap_item(p_tenant_id, i.id, p_actor_id, coalesce(p_reason, p_status));
  perform private.caf_event(p_tenant_id, p_actor_id, 'item.' || p_status, i.facility_id, null, 'item', i.id, jsonb_build_object('menu_entries_cancelled', n));
  select * into i from public.caf_items where tenant_id = p_tenant_id and id = i.id;
  return private.caf_item_json(p_tenant_id, i);
end $$;
create function public.caf_items_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_status text default null, p_category_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  return coalesce((select jsonb_agg(private.caf_item_json(p_tenant_id, i) order by i.name) from public.caf_items i
    where i.tenant_id = p_tenant_id and (i.facility_id is null or i.facility_id = p_facility_id) and (p_status is null or i.status = p_status) and (p_category_id is null or i.category_id = p_category_id)), '[]'::jsonb);
end $$;
create function public.caf_item_versions_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i public.caf_items;
begin
  select * into i from public.caf_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  if i.facility_id is null then
    if not private.caf_any(p_tenant_id, p_actor_id, 'menu') and not private.caf_any(p_tenant_id, p_actor_id, 'audit') then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif not (private.caf_can(p_tenant_id, p_actor_id, i.facility_id, 'menu') or private.caf_can(p_tenant_id, p_actor_id, i.facility_id, 'audit')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'changed_by', v.changed_by, 'changed_at', v.changed_at, 'reason', v.reason, 'snapshot', v.snapshot) order by v.version desc) from public.caf_item_versions v where v.tenant_id = p_tenant_id and v.item_id = i.id), '[]'::jsonb);
end $$;

create function public.caf_menu_set_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.caf_windows; v_from date := (p->>'from')::date; v_to date := coalesce((p->>'to')::date, (p->>'from')::date); d date; n integer := 0; v_items uuid[]; v_qty integer := nullif(p->>'planned_qty', '')::int; v_removed integer := 0; it uuid; ir public.caf_items;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'menu');
  if (private.caf_facility(p_tenant_id, p_facility_id)).status <> 'active' then raise exception 'the facility is not active' using errcode = 'P0409'; end if;
  select * into w from public.caf_windows where tenant_id = p_tenant_id and facility_id = p_facility_id and id = (p->>'window_id')::uuid and status = 'active';
  if not found then raise exception 'service window not found' using errcode = 'P0404'; end if;
  if v_from < private.caf_today() then raise exception 'a menu cannot be set for a past day' using errcode = '22023'; end if;
  if v_to < v_from or v_to - v_from > 30 then raise exception 'a menu range is 1 to 31 days' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_items from jsonb_array_elements_text(coalesce(p->'item_ids', '[]'::jsonb)) x;
  if cardinality(v_items) > 60 then raise exception 'too many items' using errcode = '22023'; end if;
  foreach it in array v_items loop
    select * into ir from public.caf_items i where i.tenant_id = p_tenant_id and i.id = it and (i.facility_id is null or i.facility_id = p_facility_id);
    if not found then raise exception 'item not found for this facility' using errcode = 'P0404'; end if;
    if ir.status <> 'active' then raise exception 'item % is not active', ir.code using errcode = 'P0409'; end if;
    if not exists (select 1 from public.caf_variants v where v.tenant_id = p_tenant_id and v.item_id = it and v.status = 'active') then raise exception 'item % has no active price', ir.code using errcode = '22023'; end if;
  end loop;
  for d in select g::date from generate_series(v_from, v_to, interval '1 day') g loop
    continue when extract(isodow from d)::int <> all (w.days) or exists (select 1 from public.caf_closures c where c.tenant_id = p_tenant_id and c.facility_id = p_facility_id and c.closed_on = d);
    foreach it in array v_items loop
      insert into public.caf_menu_entries (tenant_id, facility_id, window_id, menu_date, item_id, planned_qty, created_by) values (p_tenant_id, p_facility_id, w.id, d, it, v_qty, p_actor_id)
        on conflict (tenant_id, facility_id, window_id, menu_date, item_id) do update set planned_qty = excluded.planned_qty, status = case when public.caf_menu_entries.status = 'cancelled' then 'available' else public.caf_menu_entries.status end, updated_at = now();
      n := n + 1;
    end loop;
    if coalesce((p->>'replace')::boolean, false) then
      update public.caf_menu_entries set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and facility_id = p_facility_id and window_id = w.id and menu_date = d and item_id <> all (v_items) and status <> 'cancelled';
    end if;
  end loop;
  perform private.caf_event(p_tenant_id, p_actor_id, 'menu.set', p_facility_id, null, 'window', w.id, jsonb_build_object('from', v_from, 'to', v_to, 'entries', n));
  return jsonb_build_object('facility_id', p_facility_id, 'window_id', w.id, 'from', v_from, 'to', v_to, 'entries', n);
end $$;
create function public.caf_menu_entry_status_v1(p_tenant_id uuid, p_actor_id uuid, p_entry_id uuid, p_status text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.caf_menu_entries;
begin
  if p_status not in ('available', 'sold_out', 'cancelled') then raise exception 'status must be available, sold_out or cancelled' using errcode = '22023'; end if;
  select * into e from public.caf_menu_entries where tenant_id = p_tenant_id and id = p_entry_id;
  if not found then raise exception 'menu entry not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, e.facility_id, case when p_status = 'cancelled' then 'menu' else 'kitchen' end);
  update public.caf_menu_entries set status = p_status, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  perform private.caf_event(p_tenant_id, p_actor_id, 'menu.entry_' || p_status, e.facility_id, null, 'menu_entry', e.id, '{}'::jsonb);
  return to_jsonb(e);
end $$;
create function public.caf_menu_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_from date, p_to date default null, p_window_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_to date := coalesce(p_to, p_from);
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  if v_to < p_from or v_to - p_from > 30 then raise exception 'a menu range is 1 to 31 days' using errcode = '22023'; end if;
  return jsonb_build_object('facility_id', p_facility_id, 'from', p_from, 'to', v_to, 'entries', coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'date', e.menu_date, 'window_id', e.window_id, 'window_code', w.code, 'status', e.status, 'planned_qty', e.planned_qty, 'item', private.caf_item_json(p_tenant_id, i)) order by e.menu_date, w.starts_at, i.name)
      from public.caf_menu_entries e join public.caf_windows w on w.tenant_id = e.tenant_id and w.id = e.window_id join public.caf_items i on i.tenant_id = e.tenant_id and i.id = e.item_id
     where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.menu_date between p_from and v_to and e.status <> 'cancelled' and (p_window_id is null or e.window_id = p_window_id)), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 6. Recipes (ingredients are M17 inventory items; quantities are per serving)
-- ===========================================================================
create function public.caf_recipe_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.caf_recipes; v_fac uuid; l jsonb; v_item public.inventory_items;
begin
  if nullif(p->>'id', '') is null then v_fac := nullif(p->>'facility_id', '')::uuid;
  else
    select * into r from public.caf_recipes where tenant_id = p_tenant_id and id = (p->>'id')::uuid;
    if not found then raise exception 'recipe not found' using errcode = 'P0404'; end if;
    v_fac := r.facility_id;
    if p ? 'expected_version' and (p->>'expected_version')::int <> r.version then raise exception 'the recipe changed since you opened it' using errcode = 'P0409'; end if;
  end if;
  perform private.caf_catalogue_need(p_tenant_id, p_actor_id, v_fac, 'kitchen');
  if jsonb_typeof(coalesce(p->'lines', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) > 60 then raise exception 'a recipe has up to 60 lines' using errcode = '22023'; end if;
  if r.id is null then
    insert into public.caf_recipes (tenant_id, facility_id, code, name, yield_servings, created_by) values (p_tenant_id, v_fac, p->>'code', p->>'name', (p->>'yield_servings')::int, p_actor_id) returning * into r;
  else
    update public.caf_recipes set name = coalesce(p->>'name', name), yield_servings = coalesce((p->>'yield_servings')::int, yield_servings), status = coalesce(p->>'status', status), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r;
  end if;
  if p ? 'lines' then
    delete from public.caf_recipe_lines where tenant_id = p_tenant_id and recipe_id = r.id;
    for l in select * from jsonb_array_elements(p->'lines') loop
      if nullif(l->>'inventory_item_id', '') is not null then
        select * into v_item from public.inventory_items i where i.tenant_id = p_tenant_id and i.id = (l->>'inventory_item_id')::uuid and i.is_active;
        if not found then raise exception 'inventory item not found' using errcode = 'P0404'; end if;
        if v_item.unit <> l->>'unit' then raise exception 'the unit of % is % in the inventory, not %', v_item.name, v_item.unit, l->>'unit' using errcode = '22023'; end if;
      end if;
      insert into public.caf_recipe_lines (tenant_id, recipe_id, ingredient_name, inventory_item_id, qty_per_serving, unit) values (p_tenant_id, r.id, l->>'ingredient_name', nullif(l->>'inventory_item_id', '')::uuid, (l->>'qty_per_serving')::numeric, l->>'unit');
    end loop;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'recipe.saved', v_fac, null, 'recipe', r.id, jsonb_build_object('code', r.code, 'version', r.version));
  return public.caf_recipe_get_v1(p_tenant_id, p_actor_id, r.id);
end $$;
create function public.caf_recipe_get_v1(p_tenant_id uuid, p_actor_id uuid, p_recipe_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.caf_recipes; v_cost boolean;
begin
  select * into r from public.caf_recipes where tenant_id = p_tenant_id and id = p_recipe_id;
  if not found then raise exception 'recipe not found' using errcode = 'P0404'; end if;
  if r.facility_id is null then
    if not (private.caf_any(p_tenant_id, p_actor_id, 'kitchen') or private.caf_any(p_tenant_id, p_actor_id, 'menu')) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_cost := private.caf_any(p_tenant_id, p_actor_id, 'report');
  else
    if not (private.caf_can(p_tenant_id, p_actor_id, r.facility_id, 'kitchen') or private.caf_can(p_tenant_id, p_actor_id, r.facility_id, 'menu')) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_cost := private.caf_can(p_tenant_id, p_actor_id, r.facility_id, 'report');
  end if;
  return to_jsonb(r) || jsonb_build_object('lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'ingredient_name', l.ingredient_name, 'inventory_item_id', l.inventory_item_id, 'qty_per_serving', l.qty_per_serving, 'unit', l.unit) order by l.ingredient_name) from public.caf_recipe_lines l where l.tenant_id = p_tenant_id and l.recipe_id = r.id), '[]'::jsonb),
    'cost_per_serving_paise', case when v_cost then (select round(sum(l.qty_per_serving * i.unit_cost_paise))::bigint from public.caf_recipe_lines l join public.inventory_items i on i.tenant_id = l.tenant_id and i.id = l.inventory_item_id where l.tenant_id = p_tenant_id and l.recipe_id = r.id) else null end);
end $$;
create function public.caf_recipes_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'kitchen');
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'code', r.code, 'name', r.name, 'yield_servings', r.yield_servings, 'status', r.status, 'facility_id', r.facility_id, 'version', r.version) order by r.name) from public.caf_recipes r where r.tenant_id = p_tenant_id and (r.facility_id is null or r.facility_id = p_facility_id)), '[]'::jsonb);
end $$;
-- Portion and batch maths: what a number of servings needs, and whether the inventory (M17) holds it. Quantities round up to 0.01 of the inventory unit.
create function private.caf_requirements(p_tenant uuid, p_recipe uuid, p_servings integer) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('recipe_line_id', l.id, 'ingredient_name', l.ingredient_name, 'inventory_item_id', l.inventory_item_id, 'unit', l.unit, 'required_qty', ceil(l.qty_per_serving * p_servings * 100) / 100,
      'in_stock', i.current_qty, 'short', i.current_qty is not null and i.current_qty < ceil(l.qty_per_serving * p_servings * 100) / 100, 'linked', l.inventory_item_id is not null) order by l.ingredient_name), '[]'::jsonb)
    from public.caf_recipe_lines l left join public.inventory_items i on i.tenant_id = l.tenant_id and i.id = l.inventory_item_id where l.tenant_id = p_tenant and l.recipe_id = p_recipe
$$;
create function public.caf_recipe_scale_v1(p_tenant_id uuid, p_actor_id uuid, p_recipe_id uuid, p_servings integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.caf_recipes;
begin
  if p_servings is null or p_servings not between 1 and 100000 then raise exception 'servings must be 1 to 100000' using errcode = '22023'; end if;
  perform public.caf_recipe_get_v1(p_tenant_id, p_actor_id, p_recipe_id);
  select * into r from public.caf_recipes where tenant_id = p_tenant_id and id = p_recipe_id;
  return jsonb_build_object('recipe_id', r.id, 'servings', p_servings, 'batches', ceil(p_servings::numeric / r.yield_servings), 'requirements', private.caf_requirements(p_tenant_id, r.id, p_servings));
end $$;

-- ===========================================================================
-- 7. Kitchen: production plans, ingredient consumption through M17, leftovers and waste
-- ===========================================================================
-- Stock is only ever moved through M17's own movement function (public.inventory_record_movement_at). This module keeps the quantity it asked for and the
-- cost at the time, never a second stock balance. If M17 refuses (not enough stock) the whole step rolls back and nothing is recorded here.
create function private.caf_prod_json(p_tenant uuid, pr public.caf_productions, p_cost boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(pr) || jsonb_build_object('item_name', (select i.name from public.caf_items i where i.tenant_id = pr.tenant_id and i.id = pr.item_id),
    'consumption', coalesce((select jsonb_agg(jsonb_build_object('inventory_item_id', c.inventory_item_id, 'ingredient_name', c.ingredient_name, 'required_qty', c.required_qty, 'consumed_qty', c.consumed_qty, 'state', c.state, 'inventory_reference', c.inv_reference)
        || case when p_cost then jsonb_build_object('unit_cost_paise', c.unit_cost_paise, 'cost_paise', c.cost_paise) else '{}'::jsonb end order by c.ingredient_name) from public.caf_consumption c where c.tenant_id = pr.tenant_id and c.production_id = pr.id), '[]'::jsonb),
    'cost_paise', case when p_cost then (select coalesce(sum(c.cost_paise), 0) from public.caf_consumption c where c.tenant_id = pr.tenant_id and c.production_id = pr.id) else null end)
$$;
create function public.caf_production_plan_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_items; pr public.caf_productions; v_win uuid := (p->>'window_id')::uuid; v_date date := (p->>'prod_date')::date;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'kitchen');
  if not exists (select 1 from public.caf_windows w where w.tenant_id = p_tenant_id and w.facility_id = p_facility_id and w.id = v_win) then raise exception 'service window not found' using errcode = 'P0404'; end if;
  select * into i from public.caf_items x where x.tenant_id = p_tenant_id and x.id = (p->>'item_id')::uuid and (x.facility_id is null or x.facility_id = p_facility_id);
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  if i.status <> 'active' then raise exception 'the item is not active' using errcode = 'P0409'; end if;
  if v_date < private.caf_today() - 1 then raise exception 'production cannot be planned for a past day' using errcode = '22023'; end if;
  begin
    insert into public.caf_productions (tenant_id, facility_id, window_id, prod_date, item_id, recipe_id, planned_servings, notes, created_by) values (p_tenant_id, p_facility_id, v_win, v_date, i.id, i.recipe_id, (p->>'planned_servings')::int, p->>'notes', p_actor_id) returning * into pr;
  exception when unique_violation then raise exception 'this item is already planned for that window and day' using errcode = 'P0409'; end;
  perform private.caf_event(p_tenant_id, p_actor_id, 'production.planned', p_facility_id, null, 'production', pr.id, jsonb_build_object('servings', pr.planned_servings));
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report')) || jsonb_build_object('requirements', case when pr.recipe_id is null then '[]'::jsonb else private.caf_requirements(p_tenant_id, pr.recipe_id, pr.planned_servings) end);
end $$;
create function private.caf_prod_need(p_tenant uuid, p_actor uuid, p_id uuid, p_cap text) returns public.caf_productions language plpgsql volatile security definer set search_path = '' as $$
declare pr public.caf_productions;
begin
  select * into pr from public.caf_productions where tenant_id = p_tenant and id = p_id for update;
  if not found then raise exception 'production not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant, p_actor, pr.facility_id, p_cap);
  return pr;
end $$;
create function public.caf_production_start_v1(p_tenant_id uuid, p_actor_id uuid, p_production_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pr public.caf_productions := private.caf_prod_need(p_tenant_id, p_actor_id, p_production_id, 'kitchen'); l record; v_qty numeric; v_cost bigint; v_unlinked jsonb := '[]'::jsonb;
begin
  if pr.status <> 'planned' then raise exception 'production is %; only a planned production can start', pr.status using errcode = 'P0409'; end if;
  if pr.recipe_id is not null then
    for l in select rl.*, i.unit_cost_paise from public.caf_recipe_lines rl left join public.inventory_items i on i.tenant_id = rl.tenant_id and i.id = rl.inventory_item_id where rl.tenant_id = p_tenant_id and rl.recipe_id = pr.recipe_id order by rl.inventory_item_id nulls last, rl.id loop
      if l.inventory_item_id is null then v_unlinked := v_unlinked || to_jsonb(l.ingredient_name); continue; end if;
      v_qty := ceil(l.qty_per_serving * pr.planned_servings * 100) / 100;
      perform public.inventory_record_movement_at(p_tenant_id, l.inventory_item_id, null, 'issue', v_qty, 'Cafeteria', null, 'caf:prod:' || pr.id::text, 'Cafeteria production', p_actor_id, null);
      v_cost := round(v_qty * coalesce(l.unit_cost_paise, 0));
      insert into public.caf_consumption (tenant_id, production_id, recipe_line_id, inventory_item_id, ingredient_name, required_qty, consumed_qty, unit_cost_paise, cost_paise, inv_reference)
      values (p_tenant_id, pr.id, l.id, l.inventory_item_id, l.ingredient_name, v_qty, v_qty, coalesce(l.unit_cost_paise, 0), v_cost, 'caf:prod:' || pr.id::text);
    end loop;
  end if;
  update public.caf_productions set status = 'in_preparation', started_by = p_actor_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = pr.id returning * into pr;
  perform private.caf_event(p_tenant_id, p_actor_id, 'production.started', pr.facility_id, null, 'production', pr.id, jsonb_build_object('unlinked_ingredients', jsonb_array_length(v_unlinked)));
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, pr.facility_id, 'report')) || jsonb_build_object('unlinked_ingredients', v_unlinked);
end $$;
create function public.caf_production_advance_v1(p_tenant_id uuid, p_actor_id uuid, p_production_id uuid, p_to text, p_produced integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pr public.caf_productions := private.caf_prod_need(p_tenant_id, p_actor_id, p_production_id, 'kitchen');
begin
  if not ((pr.status = 'in_preparation' and p_to = 'ready') or (pr.status = 'ready' and p_to = 'serving')) then raise exception 'cannot move from % to %', pr.status, p_to using errcode = 'P0409'; end if;
  if p_to = 'ready' then
    if p_produced is null or p_produced < 0 or p_produced > pr.planned_servings * 2 then raise exception 'say how many servings were produced (0 to twice the plan)' using errcode = '22023'; end if;
    update public.caf_productions set status = 'ready', produced_servings = p_produced, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = pr.id returning * into pr;
  else
    update public.caf_productions set status = 'serving', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = pr.id returning * into pr;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'production.' || p_to, pr.facility_id, null, 'production', pr.id, jsonb_build_object('produced', pr.produced_servings));
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, pr.facility_id, 'report'));
end $$;
-- Closing reconciles the batch: produced = served + leftover + wasted. Unused raw ingredients may go back to the store (M17 return_to_store).
create function public.caf_production_close_v1(p_tenant_id uuid, p_actor_id uuid, p_production_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pr public.caf_productions := private.caf_prod_need(p_tenant_id, p_actor_id, p_production_id, 'kitchen'); v_served integer := (p->>'served_servings')::int; v_left integer := coalesce((p->>'leftover_servings')::int, 0); v_waste integer := coalesce((p->>'wasted_servings')::int, 0);
  r jsonb; c public.caf_consumption; v_ret numeric; v_total_cost bigint; v_cpp bigint;
begin
  if pr.status not in ('ready', 'serving') then raise exception 'production is %; mark it ready first', pr.status using errcode = 'P0409'; end if;
  if v_served < 0 or v_left < 0 or v_waste < 0 or v_served + v_left + v_waste <> pr.produced_servings then raise exception 'served + leftover + wasted (%) must equal the % servings produced', v_served + v_left + v_waste, pr.produced_servings using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(coalesce(p->'returned_ingredients', '[]'::jsonb)) loop
    select * into c from public.caf_consumption x where x.tenant_id = p_tenant_id and x.production_id = pr.id and x.inventory_item_id = (r->>'inventory_item_id')::uuid for update;
    if not found then raise exception 'that ingredient was not issued to this production' using errcode = 'P0404'; end if;
    v_ret := (r->>'qty')::numeric;
    if v_ret <= 0 or v_ret > c.consumed_qty then raise exception 'return between 0 and % of %', c.consumed_qty, c.ingredient_name using errcode = '22023'; end if;
    perform public.inventory_record_movement_at(p_tenant_id, c.inventory_item_id, null, 'return_to_store', v_ret, 'Cafeteria', null, 'caf:prod:' || pr.id::text || ':ret', 'Unused production ingredient returned', p_actor_id, null);
    update public.caf_consumption set consumed_qty = consumed_qty - v_ret, cost_paise = round((consumed_qty - v_ret) * unit_cost_paise), state = case when consumed_qty - v_ret = 0 then 'returned' else state end where tenant_id = p_tenant_id and id = c.id;
  end loop;
  update public.caf_productions set status = 'closed', served_servings = v_served, leftover_servings = v_left, closed_by = p_actor_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = pr.id returning * into pr;
  if v_waste > 0 then
    select coalesce(sum(cost_paise), 0) into v_total_cost from public.caf_consumption where tenant_id = p_tenant_id and production_id = pr.id;
    v_cpp := case when pr.produced_servings > 0 then round(v_total_cost::numeric / pr.produced_servings) else 0 end;
    insert into public.caf_waste (tenant_id, facility_id, production_id, item_id, qty, reason, cost_paise, recorded_by, idempotency_key) values (p_tenant_id, pr.facility_id, pr.id, pr.item_id, v_waste, coalesce(p->>'waste_reason', 'overproduction'), v_cpp * v_waste, p_actor_id, 'prod-' || pr.id::text);
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'production.closed', pr.facility_id, null, 'production', pr.id, jsonb_build_object('served', v_served, 'leftover', v_left, 'wasted', v_waste));
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, pr.facility_id, 'report'));
end $$;
create function public.caf_production_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_production_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pr public.caf_productions := private.caf_prod_need(p_tenant_id, p_actor_id, p_production_id, 'kitchen'); c public.caf_consumption;
begin
  if pr.status not in ('planned', 'in_preparation') then raise exception 'production is %; it cannot be cancelled', pr.status using errcode = 'P0409'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  for c in select * from public.caf_consumption x where x.tenant_id = p_tenant_id and x.production_id = pr.id and x.consumed_qty > 0 order by x.inventory_item_id loop
    perform public.inventory_record_movement_at(p_tenant_id, c.inventory_item_id, null, 'return_to_store', c.consumed_qty, 'Cafeteria', null, 'caf:prod:' || pr.id::text || ':cancel', 'Cancelled production ingredient returned', p_actor_id, null);
    update public.caf_consumption set consumed_qty = 0, cost_paise = 0, state = 'returned' where tenant_id = p_tenant_id and id = c.id;
  end loop;
  update public.caf_productions set status = 'cancelled', notes = left(coalesce(notes || ' | ', '') || p_reason, 500), closed_by = p_actor_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = pr.id returning * into pr;
  perform private.caf_event(p_tenant_id, p_actor_id, 'production.cancelled', pr.facility_id, null, 'production', pr.id, '{}'::jsonb);
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, pr.facility_id, 'report'));
end $$;
create function public.caf_production_get_v1(p_tenant_id uuid, p_actor_id uuid, p_production_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pr public.caf_productions;
begin
  select * into pr from public.caf_productions where tenant_id = p_tenant_id and id = p_production_id;
  if not found then raise exception 'production not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, pr.facility_id, 'view');
  return private.caf_prod_json(p_tenant_id, pr, private.caf_can(p_tenant_id, p_actor_id, pr.facility_id, 'report'));
end $$;
create function public.caf_productions_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_from date, p_to date default null, p_status text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cost boolean;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  if coalesce(p_to, p_from) < p_from or coalesce(p_to, p_from) - p_from > 92 then raise exception 'a range is up to 93 days' using errcode = '22023'; end if;
  v_cost := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report');
  return coalesce((select jsonb_agg(private.caf_prod_json(p_tenant_id, pr, v_cost) order by pr.prod_date, pr.created_at) from public.caf_productions pr where pr.tenant_id = p_tenant_id and pr.facility_id = p_facility_id and pr.prod_date between p_from and coalesce(p_to, p_from) and (p_status is null or pr.status = p_status)), '[]'::jsonb);
end $$;
create function public.caf_waste_record_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.caf_waste; v_key text := private.caf_idem(p->>'idempotency_key'); v_cost bigint := 0; v_item uuid := nullif(p->>'item_id', '')::uuid; v_prod uuid := nullif(p->>'production_id', '')::uuid; v_qty integer := (p->>'qty')::int; v_rec uuid;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'kitchen');
  select * into w from public.caf_waste where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if w.facility_id <> p_facility_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(w) || jsonb_build_object('replayed', true);
  end if;
  if v_prod is not null then
    select p2.item_id into v_item from public.caf_productions p2 where p2.tenant_id = p_tenant_id and p2.id = v_prod and p2.facility_id = p_facility_id;
    if not found then raise exception 'production not found' using errcode = 'P0404'; end if;
  end if;
  if v_item is not null then
    select i.recipe_id into v_rec from public.caf_items i where i.tenant_id = p_tenant_id and i.id = v_item;
    if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
    select coalesce(round(sum(l.qty_per_serving * coalesce(x.unit_cost_paise, 0)))::bigint, 0) * v_qty into v_cost from public.caf_recipe_lines l left join public.inventory_items x on x.tenant_id = l.tenant_id and x.id = l.inventory_item_id where l.tenant_id = p_tenant_id and l.recipe_id = v_rec;
  end if;
  insert into public.caf_waste (tenant_id, facility_id, production_id, item_id, qty, reason, cost_paise, note, recorded_by, idempotency_key) values (p_tenant_id, p_facility_id, v_prod, v_item, v_qty, p->>'reason', coalesce(v_cost, 0), nullif(p->>'note', ''), p_actor_id, v_key) returning * into w;
  perform private.caf_event(p_tenant_id, p_actor_id, 'waste.recorded', p_facility_id, null, 'waste', w.id, jsonb_build_object('qty', w.qty, 'reason', w.reason));
  return to_jsonb(w);
end $$;

-- ===========================================================================
-- 8. Meal plans, enrolments and meal issue
-- ===========================================================================
create function public.caf_plan_save_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare pl public.caf_plans; v_win uuid[]; v_days integer[];
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  if p ? 'window_ids' then
    select array_agg(distinct x::uuid) into v_win from jsonb_array_elements_text(p->'window_ids') x;
    if exists (select 1 from unnest(v_win) w where not exists (select 1 from public.caf_windows cw where cw.tenant_id = p_tenant_id and cw.facility_id = p_facility_id and cw.id = w)) then raise exception 'a service window does not belong to this facility' using errcode = 'P0404'; end if;
  end if;
  if p ? 'days' then select array_agg(distinct x::int order by x::int) into v_days from jsonb_array_elements_text(p->'days') x; end if;
  if nullif(p->>'fee_structure_id', '') is not null and not exists (select 1 from public.fee_structures fs where fs.tenant_id = p_tenant_id and fs.id = (p->>'fee_structure_id')::uuid) then raise exception 'fee structure not found' using errcode = 'P0404'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.caf_plans (tenant_id, facility_id, code, name, kind, window_ids, days, allow_charge, fee_structure_id, created_by)
    values (p_tenant_id, p_facility_id, p->>'code', p->>'name', p->>'kind', v_win, coalesce(v_days, '{1,2,3,4,5,6}'), coalesce((p->>'allow_charge')::boolean, false), nullif(p->>'fee_structure_id', '')::uuid, p_actor_id) returning * into pl;
  else
    update public.caf_plans set name = coalesce(p->>'name', name), window_ids = coalesce(v_win, window_ids), days = coalesce(v_days, days), allow_charge = coalesce((p->>'allow_charge')::boolean, allow_charge),
           fee_structure_id = case when p ? 'fee_structure_id' then nullif(p->>'fee_structure_id', '')::uuid else fee_structure_id end, status = coalesce(p->>'status', status)
     where tenant_id = p_tenant_id and facility_id = p_facility_id and id = (p->>'id')::uuid returning * into pl;
    if not found then raise exception 'plan not found' using errcode = 'P0404'; end if;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'plan.saved', p_facility_id, null, 'plan', pl.id, jsonb_build_object('kind', pl.kind, 'status', pl.status));
  return to_jsonb(pl);
end $$;
create function public.caf_plans_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  return coalesce((select jsonb_agg(to_jsonb(pl) order by pl.code) from public.caf_plans pl where pl.tenant_id = p_tenant_id and pl.facility_id = p_facility_id), '[]'::jsonb);
end $$;

create function private.caf_bill_enrollment(p_tenant uuid, e public.caf_enrollments, pl public.caf_plans) returns public.caf_enrollments language plpgsql volatile security definer set search_path = '' as $$
declare v_inv uuid;
begin
  if pl.fee_structure_id is null or e.student_id is null then
    update public.caf_enrollments set billing_state = 'not_required' where tenant_id = p_tenant and id = e.id returning * into e; return e;
  end if;
  begin
    v_inv := public.fee_issue_invoice(p_tenant, e.student_id, pl.fee_structure_id, 'MESS-' || to_char(e.valid_from, 'YYYY-MM'), e.valid_from + 7);
    update public.caf_enrollments set billing_state = 'billed', invoice_id = v_inv where tenant_id = p_tenant and id = e.id returning * into e;
  exception when others then
    -- M11 said no (not switched on, no such structure, duplicate period): the enrolment stands, the charge is marked blocked, nothing is invented
    update public.caf_enrollments set billing_state = 'blocked' where tenant_id = p_tenant and id = e.id returning * into e;
  end;
  return e;
end $$;
create function public.caf_enroll_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'approve'); pl public.caf_plans; e public.caf_enrollments; v_kind text := p->>'subject_kind'; v_stu uuid := nullif(p->>'student_id', '')::uuid; v_user uuid := nullif(p->>'staff_user_id', '')::uuid;
  v_guest text := nullif(btrim(p->>'guest_name'), ''); v_from date := (p->>'valid_from')::date; v_to date := (p->>'valid_to')::date; v_host uuid := nullif(p->>'hostel_id', '')::uuid; s public.students;
begin
  if f.status <> 'active' then raise exception 'the facility is not active' using errcode = 'P0409'; end if;
  select * into pl from public.caf_plans x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id and x.id = (p->>'plan_id')::uuid;
  if not found or pl.status <> 'active' then raise exception 'plan not found' using errcode = 'P0404'; end if;
  if v_kind = 'student' then
    select * into s from public.students x where x.tenant_id = p_tenant_id and x.id = v_stu and x.status = 'active' and x.erased_at is null;
    if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
    if not private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, v_stu) then raise exception 'not allowed' using errcode = '42501'; end if;
    if pl.kind not in ('hostel', 'day_scholar', 'sponsored', 'subsidised') then raise exception 'this plan is not for students' using errcode = '22023'; end if;
    if exists (select 1 from public.caf_enrollments x where x.tenant_id = p_tenant_id and x.plan_id = pl.id and x.student_id = v_stu and x.status in ('active', 'suspended') and daterange(x.valid_from, x.valid_to, '[]') && daterange(v_from, v_to, '[]')) then raise exception 'the student already has this plan for those dates' using errcode = 'P0409'; end if;
  elsif v_kind = 'staff' then
    if pl.kind <> 'staff' then raise exception 'this plan is not for staff' using errcode = '22023'; end if;
    if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = v_user and m.status = 'active' and m.role::text not in ('parent', 'student')) then raise exception 'staff member not found' using errcode = 'P0404'; end if;
    if exists (select 1 from public.caf_enrollments x where x.tenant_id = p_tenant_id and x.plan_id = pl.id and x.staff_user_id = v_user and x.status in ('active', 'suspended') and daterange(x.valid_from, x.valid_to, '[]') && daterange(v_from, v_to, '[]')) then raise exception 'this person already has this plan for those dates' using errcode = 'P0409'; end if;
  else
    if pl.kind not in ('guest', 'sponsored') then raise exception 'this plan is not for guests' using errcode = '22023'; end if;
    if exists (select 1 from public.caf_enrollments x where x.tenant_id = p_tenant_id and x.plan_id = pl.id and lower(x.guest_name) = lower(v_guest) and x.status in ('active', 'suspended') and daterange(x.valid_from, x.valid_to, '[]') && daterange(v_from, v_to, '[]')) then raise exception 'this guest already has this plan for those dates' using errcode = 'P0409'; end if;
  end if;
  if pl.kind = 'hostel' then
    if v_host is null or v_kind <> 'student' then raise exception 'a hostel plan needs a boarder and a hostel' using errcode = '22023'; end if;
    -- M31 is the source of truth: the student must hold a live (checked-in) allocation in that hostel
    if not exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant_id and a.student_id = v_stu and a.hostel_id = v_host and a.status = 'checked_in') then raise exception 'the student is not a checked-in boarder of that hostel' using errcode = 'P0409'; end if;
  elsif v_host is not null then raise exception 'only a hostel plan carries a hostel' using errcode = '22023'; end if;
  insert into public.caf_enrollments (tenant_id, plan_id, facility_id, subject_kind, student_id, staff_user_id, guest_name, hostel_id, valid_from, valid_to, charge_limit_paise, sponsor_note, created_by)
  values (p_tenant_id, pl.id, p_facility_id, v_kind, v_stu, v_user, v_guest, v_host, v_from, v_to, coalesce((p->>'charge_limit_paise')::bigint, 0), nullif(p->>'sponsor_note', ''), p_actor_id) returning * into e;
  if e.charge_limit_paise > 0 and not pl.allow_charge then raise exception 'this plan does not allow charges to the student account' using errcode = '22023'; end if;
  e := private.caf_bill_enrollment(p_tenant_id, e, pl);
  perform private.caf_event(p_tenant_id, p_actor_id, 'enrollment.created', p_facility_id, v_stu, 'enrollment', e.id, jsonb_build_object('plan', pl.code, 'from', e.valid_from, 'to', e.valid_to, 'billing', e.billing_state));
  if v_stu is not null then perform private.caf_notify_guardians(p_tenant_id, v_stu, 'Meal plan started', 'A meal plan (' || pl.name || ') is active from ' || e.valid_from || ' to ' || e.valid_to || '.'); end if;
  return to_jsonb(e);
end $$;
create function public.caf_enrollment_change_v1(p_tenant_id uuid, p_actor_id uuid, p_enrollment_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.caf_enrollments; v_new text := p->>'status'; v_old record; v_to date := nullif(p->>'valid_to', '')::date; v_reason text := nullif(btrim(p->>'reason'), '');
begin
  select * into e from public.caf_enrollments where tenant_id = p_tenant_id and id = p_enrollment_id for update;
  if not found then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, e.facility_id, 'approve');
  if p ? 'expected_version' and (p->>'expected_version')::int <> e.version then raise exception 'the enrolment changed since you opened it' using errcode = 'P0409'; end if;
  if e.status = 'cancelled' then raise exception 'a cancelled enrolment cannot change' using errcode = 'P0409'; end if;
  if v_new in ('suspended', 'cancelled') and (v_reason is null or char_length(v_reason) < 3) then raise exception 'a reason is required' using errcode = '22023'; end if;
  if v_new is not null and v_new not in ('active', 'suspended', 'cancelled') then raise exception 'status must be active, suspended or cancelled' using errcode = '22023'; end if;
  if v_to is not null and v_to < e.valid_from then raise exception 'the end date is before the start' using errcode = '22023'; end if;
  if v_to is not null and v_to - e.valid_from > 400 then raise exception 'a plan lasts up to 400 days' using errcode = '22023'; end if;
  select e.status as status, e.valid_to as valid_to, e.charge_limit_paise as charge_limit_paise into v_old;
  update public.caf_enrollments set status = coalesce(v_new, case when v_to is not null and v_to >= private.caf_today() and status = 'expired' then 'active' else status end), valid_to = coalesce(v_to, valid_to),
         charge_limit_paise = coalesce((p->>'charge_limit_paise')::bigint, charge_limit_paise), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = e.id returning * into e;
  if e.charge_limit_paise > 0 and not exists (select 1 from public.caf_plans pl where pl.tenant_id = p_tenant_id and pl.id = e.plan_id and pl.allow_charge) then raise exception 'this plan does not allow charges to the student account' using errcode = '22023'; end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'enrollment.changed', e.facility_id, e.student_id, 'enrollment', e.id,
    jsonb_build_object('from_status', v_old.status, 'to_status', e.status, 'from_valid_to', v_old.valid_to, 'to_valid_to', e.valid_to, 'from_limit_paise', v_old.charge_limit_paise, 'to_limit_paise', e.charge_limit_paise, 'reason', left(v_reason, 200)));
  if e.student_id is not null and (v_new is not null or v_to is not null) then perform private.caf_notify_guardians(p_tenant_id, e.student_id, 'Meal plan updated', 'The meal plan is now ' || e.status || ' until ' || e.valid_to || '.'); end if;
  return to_jsonb(e);
end $$;
create function public.caf_enrollment_bill_v1(p_tenant_id uuid, p_actor_id uuid, p_enrollment_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.caf_enrollments; pl public.caf_plans;
begin
  select * into e from public.caf_enrollments where tenant_id = p_tenant_id and id = p_enrollment_id for update;
  if not found then raise exception 'enrolment not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, e.facility_id, 'settle');
  if e.billing_state = 'billed' then return to_jsonb(e); end if;
  select * into pl from public.caf_plans where tenant_id = p_tenant_id and id = e.plan_id;
  e := private.caf_bill_enrollment(p_tenant_id, e, pl);
  perform private.caf_event(p_tenant_id, p_actor_id, 'enrollment.bill_retried', e.facility_id, e.student_id, 'enrollment', e.id, jsonb_build_object('billing', e.billing_state));
  return to_jsonb(e);
end $$;
create function public.caf_enrollments_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_status text default null, p_student_id uuid default null, p_plan_id uuid default null, p_limit integer default 100, p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'serve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(r) from (select to_jsonb(e) || jsonb_build_object('student_name', s.full_name, 'class_label', s.class_label, 'plan_code', pl.code, 'plan_kind', pl.kind) as r
      from public.caf_enrollments e join public.caf_plans pl on pl.tenant_id = e.tenant_id and pl.id = e.plan_id left join public.students s on s.tenant_id = e.tenant_id and s.id = e.student_id
     where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and (p_status is null or e.status = p_status) and (p_student_id is null or e.student_id = p_student_id) and (p_plan_id is null or e.plan_id = p_plan_id)
       and (e.student_id is null or private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, e.student_id))
     order by e.created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) q), '[]'::jsonb);
end $$;

-- Is this person entitled to a meal in this window today? One decision, used both to preview and to issue. Read live from the enrolment and (for hostel plans) from M31.
create function private.caf_check_meal(p_tenant uuid, p_facility uuid, p_window public.caf_windows, p_date date, p_kind text, p_student uuid, p_user uuid, p_guest text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare e public.caf_enrollments; pl public.caf_plans; v_dow integer := extract(isodow from p_date)::int; v_any boolean := false; v_res boolean;
begin
  if exists (select 1 from public.caf_closures c where c.tenant_id = p_tenant and c.facility_id = p_facility and c.closed_on = p_date) then return jsonb_build_object('ok', false, 'reason', 'closed_today'); end if;
  if v_dow <> all (p_window.days) then return jsonb_build_object('ok', false, 'reason', 'window_not_today'); end if;
  for e in select x.* from public.caf_enrollments x where x.tenant_id = p_tenant and x.facility_id = p_facility and x.subject_kind = p_kind
             and ((p_kind = 'student' and x.student_id = p_student) or (p_kind = 'staff' and x.staff_user_id = p_user) or (p_kind = 'guest' and lower(x.guest_name) = lower(p_guest))) order by x.valid_to desc loop
    v_any := true;
    select * into pl from public.caf_plans where tenant_id = p_tenant and id = e.plan_id;
    if e.status = 'cancelled' then continue; end if;
    if p_date < e.valid_from or p_date > e.valid_to then continue; end if;
    if e.status = 'suspended' then return jsonb_build_object('ok', false, 'reason', 'suspended', 'enrollment_id', e.id); end if;
    if e.status = 'expired' then continue; end if;
    if pl.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'plan_retired', 'enrollment_id', e.id); end if;
    if not (p_window.id = any (pl.window_ids)) then return jsonb_build_object('ok', false, 'reason', 'window_not_in_plan', 'enrollment_id', e.id); end if;
    if v_dow <> all (pl.days) then return jsonb_build_object('ok', false, 'reason', 'day_not_in_plan', 'enrollment_id', e.id); end if;
    if pl.kind = 'hostel' then
      begin
        v_res := private.caf_hostel_resident(p_tenant, p_student, e.hostel_id, p_date);
      exception when others then
        return jsonb_build_object('ok', false, 'reason', 'hostel_unavailable', 'enrollment_id', e.id);
      end;
      if not v_res then
        return jsonb_build_object('ok', false, 'enrollment_id', e.id, 'reason', case when exists (select 1 from public.hst_allocations a where a.tenant_id = p_tenant and a.student_id = p_student and a.hostel_id = e.hostel_id and a.status = 'checked_in' and a.valid_from <= p_date and (a.valid_to is null or a.valid_to >= p_date)) then 'away' else 'not_resident' end);
      end if;
    end if;
    if exists (select 1 from public.caf_meal_issues i where i.tenant_id = p_tenant and i.facility_id = p_facility and i.window_id = p_window.id and i.service_date = p_date and i.kind = 'entitlement' and i.status = 'issued'
                and i.subject_key = coalesce(p_student::text, p_user::text, 'g:' || lower(p_guest))) then return jsonb_build_object('ok', false, 'reason', 'already_issued', 'enrollment_id', e.id); end if;
    return jsonb_build_object('ok', true, 'enrollment_id', e.id, 'plan_kind', pl.kind);
  end loop;
  return jsonb_build_object('ok', false, 'reason', case when v_any then 'expired' else 'no_plan' end);
end $$;
create function private.caf_window_open(p_window public.caf_windows, p_now time) returns boolean language sql immutable set search_path = '' as $$ select p_now >= p_window.starts_at and p_now < p_window.ends_at $$;
create function public.caf_eligibility_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.caf_windows; v_kind text := p->>'subject_kind'; v_stu uuid := nullif(p->>'student_id', '')::uuid; v_date date := private.caf_today(); r jsonb;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'serve');
  select * into w from public.caf_windows x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id and x.id = (p->>'window_id')::uuid and x.status = 'active';
  if not found then raise exception 'service window not found' using errcode = 'P0404'; end if;
  if v_kind = 'student' and not private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, v_stu) then raise exception 'not allowed' using errcode = '42501'; end if;
  r := private.caf_check_meal(p_tenant_id, p_facility_id, w, v_date, v_kind, v_stu, nullif(p->>'staff_user_id', '')::uuid, nullif(btrim(p->>'guest_name'), ''));
  if (r->>'ok')::boolean and not private.caf_window_open(w, private.caf_now_time()) then r := jsonb_build_object('ok', false, 'reason', 'window_closed', 'enrollment_id', r->'enrollment_id'); end if;
  return r || jsonb_build_object('service_date', v_date, 'window_id', w.id);
end $$;
create function public.caf_issue_meal_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'serve'); w public.caf_windows; v_key text := private.caf_idem(p->>'idempotency_key'); v_kind text := p->>'subject_kind'; v_stu uuid := nullif(p->>'student_id', '')::uuid;
  v_user uuid := nullif(p->>'staff_user_id', '')::uuid; v_guest text := nullif(btrim(p->>'guest_name'), ''); v_date date := private.caf_today(); v_type text := coalesce(p->>'kind', 'entitlement'); r jsonb; i public.caf_meal_issues; v_counter uuid := nullif(p->>'counter_id', '')::uuid;
begin
  select * into i from public.caf_meal_issues x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if i.facility_id <> p_facility_id or i.window_id <> (p->>'window_id')::uuid or i.subject_key <> coalesce(v_stu::text, v_user::text, 'g:' || lower(v_guest)) then raise exception 'idempotency key already used for another meal' using errcode = 'P0409'; end if;
    return to_jsonb(i) || jsonb_build_object('replayed', true);
  end if;
  if f.status <> 'active' then raise exception 'not_eligible:facility_not_active' using errcode = 'P0409'; end if;
  select * into w from public.caf_windows x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id and x.id = (p->>'window_id')::uuid and x.status = 'active';
  if not found then raise exception 'service window not found' using errcode = 'P0404'; end if;
  if v_counter is not null and not exists (select 1 from public.caf_counters c where c.tenant_id = p_tenant_id and c.facility_id = p_facility_id and c.id = v_counter and c.status = 'active') then raise exception 'counter not found' using errcode = 'P0404'; end if;
  if v_kind = 'student' and not private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, v_stu) then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_type = 'exception' then
    if not private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') then return private.caf_denied(p_tenant_id, p_actor_id, p_facility_id, 'window', w.id, 'exception_meal_needs_manager'); end if;
    if nullif(btrim(p->>'reason'), '') is null or char_length(btrim(p->>'reason')) < 3 then raise exception 'a reason is required for an exception meal' using errcode = '22023'; end if;
    if not private.caf_window_open(w, private.caf_now_time()) then raise exception 'not_eligible:window_closed' using errcode = 'P0409'; end if;
    if v_kind = 'student' and not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = v_stu and s.status = 'active' and s.erased_at is null) then raise exception 'student not found' using errcode = 'P0404'; end if;
    r := jsonb_build_object('ok', true);
  else
    r := private.caf_check_meal(p_tenant_id, p_facility_id, w, v_date, v_kind, v_stu, v_user, v_guest);
    if (r->>'ok')::boolean and not private.caf_window_open(w, private.caf_now_time()) then r := jsonb_build_object('ok', false, 'reason', 'window_closed'); end if;
    if not (r->>'ok')::boolean then raise exception 'not_eligible:%', r->>'reason' using errcode = 'P0409'; end if;
  end if;
  begin
    insert into public.caf_meal_issues (tenant_id, facility_id, window_id, counter_id, service_date, enrollment_id, subject_kind, student_id, staff_user_id, guest_name, kind, reason, issued_by, approved_by, idempotency_key)
    values (p_tenant_id, p_facility_id, w.id, v_counter, v_date, nullif(r->>'enrollment_id', '')::uuid, v_kind, v_stu, v_user, v_guest, v_type, nullif(btrim(p->>'reason'), ''), p_actor_id, case when v_type = 'exception' then p_actor_id end, v_key) returning * into i;
  exception when unique_violation then
    if exists (select 1 from public.caf_meal_issues x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key) then
      select * into i from public.caf_meal_issues x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key; return to_jsonb(i) || jsonb_build_object('replayed', true);
    end if;
    raise exception 'not_eligible:already_issued' using errcode = 'P0409';
  end;
  perform private.caf_event(p_tenant_id, p_actor_id, case when v_type = 'exception' then 'meal.exception_issued' else 'meal.issued' end, p_facility_id, v_stu, 'meal_issue', i.id, jsonb_build_object('window', w.code, 'kind', v_type, 'subject_kind', v_kind));
  return to_jsonb(i);
end $$;
create function public.caf_issue_void_v1(p_tenant_id uuid, p_actor_id uuid, p_issue_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.caf_meal_issues;
begin
  select * into i from public.caf_meal_issues where tenant_id = p_tenant_id and id = p_issue_id for update;
  if not found then raise exception 'meal not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, i.facility_id, 'approve');
  if i.status = 'voided' then return to_jsonb(i); end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if i.issued_by = p_actor_id and not private.caf_is_admin(p_tenant_id, p_actor_id) and i.kind = 'exception' then return private.caf_denied(p_tenant_id, p_actor_id, i.facility_id, 'meal_issue', i.id, 'self_decision'); end if;
  update public.caf_meal_issues set status = 'voided', voided_by = p_actor_id, void_reason = left(p_reason, 300) where tenant_id = p_tenant_id and id = i.id returning * into i;
  perform private.caf_event(p_tenant_id, p_actor_id, 'meal.voided', i.facility_id, i.student_id, 'meal_issue', i.id, '{}'::jsonb);
  return to_jsonb(i);
end $$;
create function public.caf_issues_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_date date, p_window_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'serve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(i) || jsonb_build_object('subject_name', coalesce(s.full_name, i.guest_name), 'class_label', s.class_label, 'window_code', w.code) order by i.created_at)
      from public.caf_meal_issues i join public.caf_windows w on w.tenant_id = i.tenant_id and w.id = i.window_id left join public.students s on s.tenant_id = i.tenant_id and s.id = i.student_id
     where i.tenant_id = p_tenant_id and i.facility_id = p_facility_id and i.service_date = p_date and (p_window_id is null or i.window_id = p_window_id)
       and (i.student_id is null or private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, i.student_id))), '[]'::jsonb);
end $$;
-- The hostel mess workflow: M31's own roster contract (name, class, room, away; nothing medical) with who has been served in this window.
create function public.caf_hostel_mess_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_hostel_id uuid, p_window_id uuid, p_on date default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'serve'); w public.caf_windows; v_on date := coalesce(p_on, private.caf_today()); v_roster jsonb; v_hcampus uuid;
begin
  select * into w from public.caf_windows x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id and x.id = p_window_id;
  if not found then raise exception 'service window not found' using errcode = 'P0404'; end if;
  select campus_id into v_hcampus from public.hst_hostels h where h.tenant_id = p_tenant_id and h.id = p_hostel_id;
  if not found then raise exception 'hostel not found' using errcode = 'P0404'; end if;
  if f.campus_id is not null and v_hcampus is distinct from f.campus_id then raise exception 'that hostel is on another campus' using errcode = '22023'; end if;
  -- M31 authorises the call: the person must be able to view that hostel (admin, or its mess in-charge)
  v_roster := public.hst_mess_roster_v1(p_tenant_id, p_actor_id, p_hostel_id, v_on);
  return jsonb_build_object('hostel_id', p_hostel_id, 'on', v_on, 'window_id', w.id, 'source', 'hst_mess_roster_v1',
    'boarders', coalesce((select jsonb_agg(b || jsonb_build_object('enrolled', exists (select 1 from public.caf_enrollments e where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.student_id = (b->>'student_id')::uuid and e.status = 'active' and v_on between e.valid_from and e.valid_to),
        'served', exists (select 1 from public.caf_meal_issues i where i.tenant_id = p_tenant_id and i.facility_id = p_facility_id and i.window_id = w.id and i.service_date = v_on and i.student_id = (b->>'student_id')::uuid and i.status = 'issued'))) from jsonb_array_elements(v_roster->'boarders') b), '[]'::jsonb),
    'summary', jsonb_build_object('boarders', jsonb_array_length(v_roster->'boarders'), 'away', (select count(*) from jsonb_array_elements(v_roster->'boarders') b where (b->>'away')::boolean),
      'served', (select count(*) from public.caf_meal_issues i where i.tenant_id = p_tenant_id and i.facility_id = p_facility_id and i.window_id = w.id and i.service_date = v_on and i.status = 'issued' and i.student_id in (select (b->>'student_id')::uuid from jsonb_array_elements(v_roster->'boarders') b))));
end $$;
-- Family view: a guardian or the student sees the meals served and the plan. Same family check as the other portals.
create function public.caf_student_meals_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid, p_from date default null, p_to date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce(p_from, private.caf_today() - 30); v_to date := coalesce(p_to, private.caf_today());
begin
  if v_to < v_from or v_to - v_from > 92 then raise exception 'a range is up to 93 days' using errcode = '22023'; end if;
  if not (private.caf_family_ok(p_tenant_id, p_actor_id, p_student_id) or (private.caf_is_admin(p_tenant_id, p_actor_id) and private.caf_covers(p_tenant_id, p_actor_id, private.caf_student_campus(p_tenant_id, p_student_id)))) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('student_id', p_student_id,
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'plan', pl.name, 'kind', pl.kind, 'status', e.status, 'valid_from', e.valid_from, 'valid_to', e.valid_to, 'billing_state', e.billing_state) order by e.valid_from desc) from public.caf_enrollments e join public.caf_plans pl on pl.tenant_id = e.tenant_id and pl.id = e.plan_id where e.tenant_id = p_tenant_id and e.student_id = p_student_id), '[]'::jsonb),
    'meals', coalesce((select jsonb_agg(jsonb_build_object('service_date', i.service_date, 'window', w.name, 'kind', i.kind, 'status', i.status) order by i.service_date desc, w.starts_at) from public.caf_meal_issues i join public.caf_windows w on w.tenant_id = i.tenant_id and w.id = i.window_id where i.tenant_id = p_tenant_id and i.student_id = p_student_id and i.service_date between v_from and v_to), '[]'::jsonb));
end $$;
create function private.caf_family_ok(p_tenant uuid, p_actor uuid, p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$ select private.family_ok(p_tenant, p_actor, p_student, 'basic') $$;
-- Enrolments past their end date become 'expired' (called by the sweep; harmless to repeat).
create function public.caf_sweep_v1(p_now timestamptz default now()) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare n integer := 0; e record; v_notified integer := 0;
begin
  for e in update public.caf_enrollments set status = 'expired', version = version + 1, updated_at = now() where status in ('active', 'suspended') and valid_to < (p_now at time zone 'Asia/Kolkata')::date returning tenant_id, id, student_id, facility_id loop
    n := n + 1;
    perform private.caf_event(e.tenant_id, null, 'enrollment.expired', e.facility_id, e.student_id, 'enrollment', e.id, '{}'::jsonb);
    if e.student_id is not null then v_notified := v_notified + private.caf_notify_guardians(e.tenant_id, e.student_id, 'Meal plan ended', 'The meal plan has ended. Ask the mess office to renew it.'); end if;
  end loop;
  return jsonb_build_object('expired', n, 'notified', v_notified);
end $$;

-- ===========================================================================
-- 9. Point of sale: shifts, orders, payment state, void, refund, reconciliation
-- ===========================================================================
-- No card number, CVV, UPI credential or provider token is ever stored: a cash payment is counted money, a UPI payment is the cashier's own note of the
-- payer's transaction reference (flagged unverified), and a student charge is a receivable. Nothing here calls a payment provider.
create sequence public.caf_order_seq;
revoke all on sequence public.caf_order_seq from public, anon, authenticated;
grant usage, select on sequence public.caf_order_seq to service_role;

create function private.caf_shift_figures(p_tenant uuid, p_shift uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select * from public.caf_shifts where tenant_id = p_tenant and id = p_shift),
  o as (select * from public.caf_orders where tenant_id = p_tenant and shift_id = p_shift),
  rf as (select r.*, x.payment_method from public.caf_refunds r join public.caf_orders x on x.tenant_id = r.tenant_id and x.id = r.order_id where r.tenant_id = p_tenant and r.completed_shift_id = p_shift and r.status = 'completed')
  select jsonb_build_object('opening_cash_paise', (select opening_cash_paise from s),
    'orders_confirmed', (select count(*) from o where order_status = 'confirmed'), 'orders_voided', (select count(*) from o where order_status = 'voided'), 'voided_total_paise', (select coalesce(sum(total_paise), 0) from o where order_status = 'voided'),
    'cash_sales_paise', (select coalesce(sum(total_paise), 0) from o where order_status = 'confirmed' and payment_method = 'cash' and payment_status <> 'unpaid'),
    'upi_manual_sales_paise', (select coalesce(sum(total_paise), 0) from o where order_status = 'confirmed' and payment_method = 'upi_manual' and payment_status <> 'unpaid'),
    'student_charge_sales_paise', (select coalesce(sum(total_paise), 0) from o where order_status = 'confirmed' and payment_method = 'student_charge'),
    'cash_refunds_paise', (select coalesce(sum(amount_paise), 0) from rf where payment_method = 'cash'),
    'other_refunds_paise', (select coalesce(sum(amount_paise), 0) from rf where payment_method <> 'cash'),
    'expected_cash_paise', (select opening_cash_paise from s) + (select coalesce(sum(total_paise), 0) from o where order_status = 'confirmed' and payment_method = 'cash' and payment_status <> 'unpaid') - (select coalesce(sum(amount_paise), 0) from rf where payment_method = 'cash'))
$$;
create function private.caf_outstanding(p_tenant uuid, p_facility uuid, p_student uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(o.total_paise) from public.caf_orders o where o.tenant_id = p_tenant and o.facility_id = p_facility and o.student_id = p_student and o.order_status = 'confirmed' and o.payment_method = 'student_charge' and o.charge_state = 'pending_billing'), 0)
       - coalesce((select sum(r.amount_paise) from public.caf_refunds r join public.caf_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id where r.tenant_id = p_tenant and r.status = 'completed' and o.facility_id = p_facility and o.student_id = p_student and o.payment_method = 'student_charge' and o.charge_state = 'pending_billing'), 0)
$$;
create function public.caf_shift_open_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'pos'); v_key text := private.caf_idem(p->>'idempotency_key'); s public.caf_shifts; v_counter uuid := (p->>'counter_id')::uuid;
begin
  select * into s from public.caf_shifts where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if s.cashier_id <> p_actor_id or s.counter_id <> v_counter then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(s) || jsonb_build_object('replayed', true);
  end if;
  if f.status <> 'active' then raise exception 'the facility is not active' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.caf_counters c where c.tenant_id = p_tenant_id and c.facility_id = p_facility_id and c.id = v_counter and c.kind = 'pos' and c.status = 'active') then raise exception 'sales counter not found' using errcode = 'P0404'; end if;
  begin
    insert into public.caf_shifts (tenant_id, facility_id, counter_id, cashier_id, opening_cash_paise, idempotency_key) values (p_tenant_id, p_facility_id, v_counter, p_actor_id, (p->>'opening_cash_paise')::bigint, v_key) returning * into s;
  exception when unique_violation then
    raise exception 'a shift is already open on this counter, or you already have an open shift' using errcode = 'P0409';
  end;
  perform private.caf_event(p_tenant_id, p_actor_id, 'shift.opened', p_facility_id, null, 'shift', s.id, jsonb_build_object('opening_cash_paise', s.opening_cash_paise));
  return to_jsonb(s);
end $$;
create function public.caf_shift_close_v1(p_tenant_id uuid, p_actor_id uuid, p_shift_id uuid, p_counted_cash_paise bigint, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.caf_shifts; v_fig jsonb; v_exp bigint; v_var bigint; v_drafts integer;
begin
  select * into s from public.caf_shifts where tenant_id = p_tenant_id and id = p_shift_id for update;
  if not found then raise exception 'shift not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, s.facility_id, 'pos');
  if s.cashier_id <> p_actor_id and not private.caf_can(p_tenant_id, p_actor_id, s.facility_id, 'approve') then raise exception 'not allowed' using errcode = '42501'; end if;
  if s.status = 'closed' then raise exception 'the shift is already closed' using errcode = 'P0409'; end if;
  if p_counted_cash_paise is null or p_counted_cash_paise < 0 then raise exception 'count the drawer' using errcode = '22023'; end if;
  if exists (select 1 from public.caf_orders o where o.tenant_id = p_tenant_id and o.shift_id = s.id and o.order_status = 'confirmed' and o.payment_status = 'unpaid') then raise exception 'an order is confirmed but not paid: take payment or cancel it' using errcode = 'P0409'; end if;
  update public.caf_orders set order_status = 'cancelled', cancelled_by = p_actor_id, cancel_reason = 'shift closed', updated_at = now() where tenant_id = p_tenant_id and shift_id = s.id and order_status = 'draft';
  get diagnostics v_drafts = row_count;
  v_fig := private.caf_shift_figures(p_tenant_id, s.id); v_exp := (v_fig->>'expected_cash_paise')::bigint; v_var := p_counted_cash_paise - v_exp;
  if v_var <> 0 and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'the drawer is % paise off: a note is required', v_var using errcode = '22023'; end if;
  update public.caf_shifts set status = 'closed', closed_at = now(), counted_cash_paise = p_counted_cash_paise, expected_cash_paise = v_exp, variance_paise = v_var, close_note = left(p_note, 300) where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.caf_event(p_tenant_id, p_actor_id, 'shift.closed', s.facility_id, null, 'shift', s.id, jsonb_build_object('expected_paise', v_exp, 'counted_paise', p_counted_cash_paise, 'variance_paise', v_var, 'drafts_cancelled', v_drafts));
  return to_jsonb(s) || jsonb_build_object('figures', v_fig);
end $$;
create function public.caf_shift_review_v1(p_tenant_id uuid, p_actor_id uuid, p_shift_id uuid, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.caf_shifts;
begin
  select * into s from public.caf_shifts where tenant_id = p_tenant_id and id = p_shift_id for update;
  if not found then raise exception 'shift not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, s.facility_id, 'approve');
  if s.status <> 'closed' then raise exception 'the shift is still open' using errcode = 'P0409'; end if;
  if s.cashier_id = p_actor_id then return private.caf_denied(p_tenant_id, p_actor_id, s.facility_id, 'shift', s.id, 'self_decision'); end if;
  if s.reviewed_by is not null then return to_jsonb(s); end if;
  update public.caf_shifts set reviewed_by = p_actor_id, reviewed_at = now(), review_note = left(p_note, 300) where tenant_id = p_tenant_id and id = s.id returning * into s;
  perform private.caf_event(p_tenant_id, p_actor_id, 'shift.reviewed', s.facility_id, null, 'shift', s.id, jsonb_build_object('variance_paise', s.variance_paise));
  return to_jsonb(s);
end $$;
create function public.caf_shift_get_v1(p_tenant_id uuid, p_actor_id uuid, p_shift_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.caf_shifts;
begin
  select * into s from public.caf_shifts where tenant_id = p_tenant_id and id = p_shift_id;
  if not found then raise exception 'shift not found' using errcode = 'P0404'; end if;
  if not (s.cashier_id = p_actor_id and private.caf_can(p_tenant_id, p_actor_id, s.facility_id, 'pos') or private.caf_can(p_tenant_id, p_actor_id, s.facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, s.facility_id, 'report')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return to_jsonb(s) || jsonb_build_object('figures', private.caf_shift_figures(p_tenant_id, s.id));
end $$;
create function public.caf_shifts_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_from date, p_to date default null, p_status text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  v_all := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report');
  if not v_all and not private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'pos') then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(p_to, p_from) < p_from or coalesce(p_to, p_from) - p_from > 92 then raise exception 'a range is up to 93 days' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('figures', private.caf_shift_figures(p_tenant_id, s.id)) order by s.opened_at desc) from public.caf_shifts s
    where s.tenant_id = p_tenant_id and s.facility_id = p_facility_id and (s.opened_at at time zone 'Asia/Kolkata')::date between p_from and coalesce(p_to, p_from) and (p_status is null or s.status = p_status) and (v_all or s.cashier_id = p_actor_id)), '[]'::jsonb);
end $$;

create function private.caf_order_json(p_tenant uuid, o public.caf_orders, p_names boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) || jsonb_build_object('lines', coalesce((select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'variant_id', l.variant_id, 'item_name', l.item_name, 'variant_label', l.variant_label, 'allergens', l.allergens, 'qty', l.qty, 'unit_price_paise', l.unit_price_paise,
        'discount_paise', l.discount_paise, 'tax_bps', l.tax_bps, 'tax_inclusive', l.tax_inclusive, 'tax_paise', l.tax_paise, 'line_total_paise', l.line_total_paise) order by l.item_name, l.variant_label) from public.caf_order_lines l where l.tenant_id = o.tenant_id and l.order_id = o.id), '[]'::jsonb),
    'refunded_paise', (select coalesce(sum(r.amount_paise), 0) from public.caf_refunds r where r.tenant_id = o.tenant_id and r.order_id = o.id and r.status = 'completed'),
    'student_name', case when p_names then (select s.full_name from public.students s where s.tenant_id = o.tenant_id and s.id = o.student_id) end)
$$;
-- Orders and cashiers: a cashier works only on their own orders; a manager (approve) or finance (report) sees them all.
create function private.caf_order_need(p_tenant uuid, p_actor uuid, p_order uuid, p_for_update boolean) returns public.caf_orders language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders;
begin
  if p_for_update then select * into o from public.caf_orders where tenant_id = p_tenant and id = p_order for update; else select * into o from public.caf_orders where tenant_id = p_tenant and id = p_order; end if;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if not (private.caf_can(p_tenant, p_actor, o.facility_id, 'approve') or private.caf_can(p_tenant, p_actor, o.facility_id, 'report') or (o.created_by = p_actor and private.caf_can(p_tenant, p_actor, o.facility_id, 'pos'))) then raise exception 'not allowed' using errcode = '42501'; end if;
  return o;
end $$;

create function public.caf_order_create_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'pos'); v_key text := private.caf_idem(p->>'idempotency_key'); o public.caf_orders; sh public.caf_shifts; v_counter uuid := (p->>'counter_id')::uuid;
  v_kind text := p->>'customer_kind'; v_stu uuid := nullif(p->>'student_id', '')::uuid; v_user uuid := nullif(p->>'staff_user_id', '')::uuid; v_guest text := nullif(btrim(p->>'guest_name'), '');
  v_prep jsonb := '[]'::jsonb; rec record; v_var public.caf_variants; v_item public.caf_items; v_sub bigint := 0; v_disc bigint := 0; v_reason text := nullif(btrim(p->>'discount_reason'), ''); v_cap bigint;
  v_alloc bigint := 0; v_n integer; v_idx integer := 0; ln jsonb; v_gross bigint; v_ld bigint; v_net bigint; v_tax bigint; v_lt bigint; v_tot_tax bigint := 0; v_tot bigint := 0; v_excl bigint := 0; v_incl bigint := 0; v_rates jsonb := '{}'::jsonb; v_rk text;
begin
  select * into o from public.caf_orders where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if o.facility_id <> p_facility_id or o.counter_id <> v_counter or o.created_by <> p_actor_id then raise exception 'idempotency key already used for another order' using errcode = 'P0409'; end if;
    return private.caf_order_json(p_tenant_id, o, true) || jsonb_build_object('replayed', true);
  end if;
  if f.status <> 'active' then raise exception 'the facility is not active' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.caf_counters c where c.tenant_id = p_tenant_id and c.facility_id = p_facility_id and c.id = v_counter and c.kind = 'pos' and c.status = 'active') then raise exception 'sales counter not found' using errcode = 'P0404'; end if;
  select * into sh from public.caf_shifts where tenant_id = p_tenant_id and counter_id = v_counter and status = 'open';
  if not found then raise exception 'no_open_shift: open a shift on this counter first' using errcode = 'P0409'; end if;
  if sh.cashier_id <> p_actor_id then raise exception 'the open shift on this counter belongs to another cashier' using errcode = 'P0409'; end if;
  if v_kind = 'student' then
    if not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = v_stu and s.status = 'active' and s.erased_at is null) then raise exception 'student not found' using errcode = 'P0404'; end if;
    if not private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, v_stu) then raise exception 'not allowed' using errcode = '42501'; end if;
  elsif v_kind = 'staff' then
    if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = v_user and m.status = 'active' and m.role::text not in ('parent', 'student')) then raise exception 'staff member not found' using errcode = 'P0404'; end if;
  end if;
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') not between 1 and 40 then raise exception 'an order has 1 to 40 lines' using errcode = '22023'; end if;
  for rec in select (x->>'variant_id')::uuid as vid, sum((x->>'qty')::int) as q from jsonb_array_elements(p->'lines') x group by 1 order by 1 loop
    if rec.q not between 1 and 200 then raise exception 'quantity must be 1 to 200' using errcode = '22023'; end if;
    select * into v_var from public.caf_variants v where v.tenant_id = p_tenant_id and v.id = rec.vid and v.status = 'active';
    if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
    select * into v_item from public.caf_items i where i.tenant_id = p_tenant_id and i.id = v_var.item_id and i.status = 'active' and (i.facility_id is null or i.facility_id = p_facility_id);
    if not found then raise exception 'item_unavailable' using errcode = 'P0409'; end if;
    if exists (select 1 from public.caf_menu_entries e where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.item_id = v_item.id and e.menu_date = private.caf_today() and e.status = 'sold_out')
       and not exists (select 1 from public.caf_menu_entries e where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.item_id = v_item.id and e.menu_date = private.caf_today() and e.status = 'available') then raise exception 'sold_out: %', v_item.name using errcode = 'P0409'; end if;
    v_prep := v_prep || jsonb_build_object('variant_id', v_var.id, 'item_id', v_item.id, 'item_name', v_item.name, 'variant_label', v_var.label, 'allergens', to_jsonb(v_item.allergens), 'qty', rec.q, 'price', v_var.price_paise, 'tax_bps', v_item.tax_bps, 'incl', v_item.tax_inclusive, 'tax_label', v_item.tax_label);
    v_sub := v_sub + v_var.price_paise * rec.q;
  end loop;
  if p ? 'discount_paise' and p ? 'discount_bps' then raise exception 'give a discount in paise or in basis points, not both' using errcode = '22023'; end if;
  v_disc := case when p ? 'discount_bps' then round(v_sub * (p->>'discount_bps')::numeric / 10000) else coalesce((p->>'discount_paise')::bigint, 0) end;
  if v_disc < 0 or v_disc > v_sub then raise exception 'the discount must be between 0 and the subtotal' using errcode = '22023'; end if;
  if v_disc > 0 and (v_reason is null or char_length(v_reason) < 3) then raise exception 'a discount needs a reason' using errcode = '22023'; end if;
  v_cap := floor(v_sub * coalesce((f.settings->>'max_cashier_discount_bps')::int, 0) / 10000.0);
  if v_disc > v_cap and not private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') then return private.caf_denied(p_tenant_id, p_actor_id, p_facility_id, 'shift', sh.id, 'discount_over_limit'); end if;
  begin
    insert into public.caf_orders (tenant_id, facility_id, counter_id, shift_id, order_no, customer_kind, student_id, staff_user_id, guest_name, subtotal_paise, discount_paise, discount_reason, discount_by, total_paise, created_by, idempotency_key)
    values (p_tenant_id, p_facility_id, v_counter, sh.id, 'C' || to_char(private.caf_today(), 'YYMMDD') || '-' || lpad(nextval('public.caf_order_seq')::text, 6, '0'), v_kind, v_stu, v_user, v_guest, 0, 0, null, null, 0, p_actor_id, v_key) returning * into o;
  exception when unique_violation then
    select * into o from public.caf_orders where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then return private.caf_order_json(p_tenant_id, o, true) || jsonb_build_object('replayed', true); end if;
    raise;
  end;
  v_n := jsonb_array_length(v_prep);
  for ln in select value from jsonb_array_elements(v_prep) loop
    v_idx := v_idx + 1; v_gross := (ln->>'price')::bigint * (ln->>'qty')::int;
    v_ld := case when v_sub = 0 then 0 when v_idx = v_n then v_disc - v_alloc else floor(v_disc::numeric * v_gross / v_sub) end;
    v_alloc := v_alloc + v_ld; v_net := v_gross - v_ld;
    if (ln->>'incl')::boolean then v_tax := round(v_net * (ln->>'tax_bps')::numeric / (10000 + (ln->>'tax_bps')::int)); v_lt := v_net; v_incl := v_incl + v_tax;
    else v_tax := round(v_net * (ln->>'tax_bps')::numeric / 10000); v_lt := v_net + v_tax; v_excl := v_excl + v_tax; end if;
    insert into public.caf_order_lines (tenant_id, order_id, item_id, variant_id, item_name, variant_label, allergens, qty, unit_price_paise, discount_paise, tax_bps, tax_inclusive, tax_paise, line_total_paise)
    values (p_tenant_id, o.id, (ln->>'item_id')::uuid, (ln->>'variant_id')::uuid, ln->>'item_name', ln->>'variant_label', coalesce((select array_agg(x) from jsonb_array_elements_text(ln->'allergens') x), '{}'), (ln->>'qty')::int, (ln->>'price')::bigint, v_ld, (ln->>'tax_bps')::int, (ln->>'incl')::boolean, v_tax, v_lt);
    v_tot_tax := v_tot_tax + v_tax; v_tot := v_tot + v_lt;
    v_rk := (ln->>'tax_bps') || '/' || (ln->>'incl');
    v_rates := jsonb_set(v_rates, array[v_rk], jsonb_build_object('label', coalesce(ln->>'tax_label', 'Tax'), 'rate_bps', (ln->>'tax_bps')::int, 'inclusive', (ln->>'incl')::boolean,
      'taxable_paise', coalesce((v_rates->v_rk->>'taxable_paise')::bigint, 0) + v_net, 'tax_paise', coalesce((v_rates->v_rk->>'tax_paise')::bigint, 0) + v_tax), true);
  end loop;
  update public.caf_orders set subtotal_paise = v_sub, discount_paise = v_disc, discount_reason = case when v_disc > 0 then v_reason end, discount_by = case when v_disc > 0 then p_actor_id end, tax_paise = v_tot_tax, total_paise = v_tot,
         tax_breakdown = jsonb_build_object('by_rate', coalesce((select jsonb_agg(value order by (value->>'rate_bps')::int) from jsonb_each(v_rates)), '[]'::jsonb), 'inclusive_included', v_incl, 'exclusive_added', v_excl) where tenant_id = p_tenant_id and id = o.id returning * into o;
  perform private.caf_event(p_tenant_id, p_actor_id, 'order.created', p_facility_id, v_stu, 'order', o.id, jsonb_build_object('order_no', o.order_no, 'total_paise', o.total_paise, 'discount_paise', o.discount_paise));
  return private.caf_order_json(p_tenant_id, o, true);
end $$;

create function private.caf_pay(p_tenant uuid, p_actor uuid, o public.caf_orders, p jsonb) returns public.caf_orders language plpgsql volatile security definer set search_path = '' as $$
declare f public.caf_facilities; v_method text := p->>'payment_method'; v_tend bigint := nullif(p->>'tendered_paise', '')::bigint; v_ref text := nullif(btrim(p->>'payment_reference'), ''); e public.caf_enrollments; v_out bigint;
begin
  select * into f from public.caf_facilities where tenant_id = p_tenant and id = o.facility_id;
  if v_method = 'cash' then
    if o.total_paise > 0 and (v_tend is null or v_tend < o.total_paise) then raise exception 'the cash given is less than the total' using errcode = '22023'; end if;
    update public.caf_orders set payment_method = 'cash', payment_status = 'paid', payment_verified = true, tendered_paise = coalesce(v_tend, 0), change_paise = greatest(coalesce(v_tend, 0) - o.total_paise, 0), updated_at = now() where tenant_id = p_tenant and id = o.id returning * into o;
  elsif v_method = 'upi_manual' then
    if v_ref is null or v_ref !~ '^[A-Za-z0-9-]{4,40}$' then raise exception 'enter the payer''s UPI transaction reference (4 to 40 letters, digits or hyphens)' using errcode = '22023'; end if;
    update public.caf_orders set payment_method = 'upi_manual', payment_status = 'paid', payment_verified = false, payment_reference = v_ref, updated_at = now() where tenant_id = p_tenant and id = o.id returning * into o;
  elsif v_method = 'student_charge' then
    if o.customer_kind <> 'student' then raise exception 'only a student can be charged to their account' using errcode = '22023'; end if;
    if not coalesce((f.settings->>'allow_student_charge')::boolean, false) then raise exception 'this facility does not allow student charges' using errcode = 'P0409'; end if;
    select e2.* into e from public.caf_enrollments e2 join public.caf_plans pl on pl.tenant_id = e2.tenant_id and pl.id = e2.plan_id
     where e2.tenant_id = p_tenant and e2.facility_id = o.facility_id and e2.student_id = o.student_id and e2.status = 'active' and private.caf_today() between e2.valid_from and e2.valid_to and pl.allow_charge and e2.charge_limit_paise > 0 order by e2.charge_limit_paise desc limit 1 for update of e2;
    if not found then raise exception 'charge_not_allowed: the student has no plan that allows charges' using errcode = 'P0409'; end if;
    v_out := private.caf_outstanding(p_tenant, o.facility_id, o.student_id);
    if v_out + o.total_paise > e.charge_limit_paise then raise exception 'charge_limit_exceeded: outstanding % + % is over the limit %', v_out, o.total_paise, e.charge_limit_paise using errcode = 'P0409'; end if;
    update public.caf_orders set payment_method = 'student_charge', payment_status = 'charged', payment_verified = true, charge_state = 'pending_billing', updated_at = now() where tenant_id = p_tenant and id = o.id returning * into o;
  else raise exception 'payment method must be cash, upi_manual or student_charge' using errcode = '22023'; end if;
  perform private.caf_event(p_tenant, p_actor, 'order.paid', o.facility_id, o.student_id, 'order', o.id, jsonb_build_object('method', o.payment_method, 'total_paise', o.total_paise, 'verified', o.payment_verified));
  return o;
end $$;
create function private.caf_do_confirm(p_tenant uuid, p_actor uuid, o public.caf_orders, p_key text) returns public.caf_orders language plpgsql volatile security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.caf_shifts s where s.tenant_id = p_tenant and s.id = o.shift_id and s.status = 'open') then raise exception 'the shift of this order is closed' using errcode = 'P0409'; end if;
  begin
    update public.caf_orders set order_status = 'confirmed', confirmed_by = p_actor, confirmed_at = now(), confirm_key = p_key, updated_at = now() where tenant_id = p_tenant and id = o.id returning * into o;
  exception when unique_violation then raise exception 'confirmation key already used for another order' using errcode = 'P0409'; end;
  perform private.caf_event(p_tenant, p_actor, 'order.confirmed', o.facility_id, o.student_id, 'order', o.id, jsonb_build_object('order_no', o.order_no));
  return o;
end $$;
create function public.caf_order_confirm_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p_confirm_key text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, true); v_key text := private.caf_idem(p_confirm_key);
begin
  if o.created_by <> p_actor_id then raise exception 'only the cashier who made the order can confirm it' using errcode = '42501'; end if;
  if o.order_status = 'confirmed' and o.confirm_key = v_key then return private.caf_order_json(p_tenant_id, o, true) || jsonb_build_object('replayed', true); end if;
  if o.order_status <> 'draft' then raise exception 'the order is %; only a draft can be confirmed', o.order_status using errcode = 'P0409'; end if;
  o := private.caf_do_confirm(p_tenant_id, p_actor_id, o, v_key);
  return private.caf_order_json(p_tenant_id, o, true);
end $$;
create function public.caf_order_pay_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, true);
begin
  if o.created_by <> p_actor_id then raise exception 'only the cashier who made the order can take payment' using errcode = '42501'; end if;
  if o.order_status = 'confirmed' and o.payment_status <> 'unpaid' then
    if o.payment_method = p->>'payment_method' then return private.caf_order_json(p_tenant_id, o, true) || jsonb_build_object('replayed', true); end if;
    raise exception 'the order is already paid by %', o.payment_method using errcode = 'P0409';
  end if;
  if o.order_status <> 'confirmed' then raise exception 'the order is %; confirm it before payment', o.order_status using errcode = 'P0409'; end if;
  if not exists (select 1 from public.caf_shifts s where s.tenant_id = p_tenant_id and s.id = o.shift_id and s.status = 'open') then raise exception 'the shift of this order is closed' using errcode = 'P0409'; end if;
  o := private.caf_pay(p_tenant_id, p_actor_id, o, p);
  return private.caf_order_json(p_tenant_id, o, true);
end $$;
-- Confirm and take payment in one step (the usual counter sale); the same keys make it safe to repeat.
create function public.caf_order_checkout_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, true); v_key text := private.caf_idem(p->>'confirm_key');
begin
  if o.created_by <> p_actor_id then raise exception 'only the cashier who made the order can take payment' using errcode = '42501'; end if;
  if o.order_status = 'confirmed' and o.confirm_key = v_key and o.payment_status <> 'unpaid' then
    if o.payment_method = p->>'payment_method' then return private.caf_order_json(p_tenant_id, o, true) || jsonb_build_object('replayed', true); end if;
    raise exception 'the order is already paid by %', o.payment_method using errcode = 'P0409';
  end if;
  if o.order_status = 'draft' then o := private.caf_do_confirm(p_tenant_id, p_actor_id, o, v_key);
  elsif o.order_status <> 'confirmed' or o.payment_status <> 'unpaid' then raise exception 'the order is % / %', o.order_status, o.payment_status using errcode = 'P0409'; end if;
  o := private.caf_pay(p_tenant_id, p_actor_id, o, p);
  return private.caf_order_json(p_tenant_id, o, true);
end $$;
create function public.caf_order_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, true);
begin
  if o.order_status = 'cancelled' then return private.caf_order_json(p_tenant_id, o, true); end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if o.order_status = 'confirmed' and o.payment_status = 'unpaid' then null;
  elsif o.order_status <> 'draft' then raise exception 'a paid order is voided or refunded, not cancelled' using errcode = 'P0409'; end if;
  update public.caf_orders set order_status = 'cancelled', cancelled_by = p_actor_id, cancel_reason = left(p_reason, 200), updated_at = now() where tenant_id = p_tenant_id and id = o.id returning * into o;
  perform private.caf_event(p_tenant_id, p_actor_id, 'order.cancelled', o.facility_id, o.student_id, 'order', o.id, '{}'::jsonb);
  return private.caf_order_json(p_tenant_id, o, true);
end $$;
-- A void undoes a paid sale on the same open shift. It needs a manager who did not make the sale; a cashier cannot void their own order.
create function public.caf_order_void_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders;
begin
  select * into o from public.caf_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, o.facility_id, 'pos');
  if o.order_status = 'voided' then return private.caf_order_json(p_tenant_id, o, true); end if;
  if not private.caf_can(p_tenant_id, p_actor_id, o.facility_id, 'approve') then return private.caf_denied(p_tenant_id, p_actor_id, o.facility_id, 'order', o.id, 'void_needs_manager'); end if;
  if o.created_by = p_actor_id then return private.caf_denied(p_tenant_id, p_actor_id, o.facility_id, 'order', o.id, 'self_decision'); end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if o.order_status <> 'confirmed' or o.payment_status not in ('paid', 'charged') then raise exception 'only a paid, unrefunded order can be voided' using errcode = 'P0409'; end if;
  if not exists (select 1 from public.caf_shifts s where s.tenant_id = p_tenant_id and s.id = o.shift_id and s.status = 'open') then raise exception 'the shift is closed: use a refund' using errcode = 'P0409'; end if;
  if exists (select 1 from public.caf_refunds r where r.tenant_id = p_tenant_id and r.order_id = o.id and r.status in ('requested', 'approved', 'completed')) then raise exception 'the order has a refund in progress' using errcode = 'P0409'; end if;
  update public.caf_orders set order_status = 'voided', payment_status = case when payment_status = 'charged' then payment_status else 'refunded' end, charge_state = case when charge_state = 'pending_billing' then 'waived' else charge_state end,
         voided_by = p_actor_id, voided_at = now(), void_reason = left(p_reason, 200), updated_at = now() where tenant_id = p_tenant_id and id = o.id returning * into o;
  perform private.caf_event(p_tenant_id, p_actor_id, 'order.voided', o.facility_id, o.student_id, 'order', o.id, jsonb_build_object('method', o.payment_method, 'total_paise', o.total_paise, 'manual_return_needed', o.payment_method = 'upi_manual'));
  return private.caf_order_json(p_tenant_id, o, true);
end $$;

create function public.caf_refund_request_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare o public.caf_orders; r public.caf_refunds; v_key text := private.caf_idem(p->>'idempotency_key'); v_amt bigint := (p->>'amount_paise')::bigint; v_used bigint;
begin
  select * into o from public.caf_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  perform private.caf_need(p_tenant_id, p_actor_id, o.facility_id, 'pos');
  select * into r from public.caf_refunds where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then
    if r.order_id <> o.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if;
    return to_jsonb(r) || jsonb_build_object('replayed', true);
  end if;
  if o.order_status <> 'confirmed' or o.payment_status not in ('paid', 'charged', 'partially_refunded', 'refund_pending') then raise exception 'this order cannot be refunded' using errcode = 'P0409'; end if;
  select coalesce(sum(amount_paise), 0) into v_used from public.caf_refunds where tenant_id = p_tenant_id and order_id = o.id and status in ('requested', 'approved', 'completed');
  if v_amt <= 0 or v_amt > o.total_paise - v_used then raise exception 'the refund is over what is left of the order (% paise)', o.total_paise - v_used using errcode = '22023'; end if;
  insert into public.caf_refunds (tenant_id, order_id, amount_paise, reason, requested_by, idempotency_key) values (p_tenant_id, o.id, v_amt, p->>'reason', p_actor_id, v_key) returning * into r;
  update public.caf_orders set payment_status = 'refund_pending', updated_at = now() where tenant_id = p_tenant_id and id = o.id;
  perform private.caf_event(p_tenant_id, p_actor_id, 'refund.requested', o.facility_id, o.student_id, 'refund', r.id, jsonb_build_object('order_no', o.order_no, 'amount_paise', v_amt));
  return to_jsonb(r);
end $$;
-- Approval: a manager who is neither the person who asked nor the cashier who made the sale.
create function public.caf_refund_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_refund_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.caf_refunds; o public.caf_orders; v_open integer;
begin
  select * into r from public.caf_refunds where tenant_id = p_tenant_id and id = p_refund_id for update;
  if not found then raise exception 'refund not found' using errcode = 'P0404'; end if;
  select * into o from public.caf_orders where tenant_id = p_tenant_id and id = r.order_id for update;
  perform private.caf_need(p_tenant_id, p_actor_id, o.facility_id, 'approve');
  if r.status <> 'requested' then raise exception 'the refund is %', r.status using errcode = 'P0409'; end if;
  if r.requested_by = p_actor_id or o.created_by = p_actor_id then return private.caf_denied(p_tenant_id, p_actor_id, o.facility_id, 'refund', r.id, 'self_decision'); end if;
  update public.caf_refunds set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(p_note, 300) where tenant_id = p_tenant_id and id = r.id returning * into r;
  if not p_approve then
    select count(*) into v_open from public.caf_refunds x where x.tenant_id = p_tenant_id and x.order_id = o.id and x.status in ('requested', 'approved');
    if v_open = 0 then update public.caf_orders set payment_status = case when exists (select 1 from public.caf_refunds x where x.tenant_id = p_tenant_id and x.order_id = o.id and x.status = 'completed') then 'partially_refunded' else case when o.payment_method = 'student_charge' then 'charged' else 'paid' end end, updated_at = now() where tenant_id = p_tenant_id and id = o.id; end if;
  end if;
  perform private.caf_event(p_tenant_id, p_actor_id, case when p_approve then 'refund.approved' else 'refund.rejected' end, o.facility_id, o.student_id, 'refund', r.id, jsonb_build_object('amount_paise', r.amount_paise));
  return to_jsonb(r);
end $$;
-- Completing records that the money was handed back (cash from the drawer of the actor's open shift) or that a manual UPI return was made (the reference is the cashier's note).
create function public.caf_refund_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_refund_id uuid, p_payout_reference text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.caf_refunds; o public.caf_orders; sh public.caf_shifts; v_done bigint;
begin
  select * into r from public.caf_refunds where tenant_id = p_tenant_id and id = p_refund_id for update;
  if not found then raise exception 'refund not found' using errcode = 'P0404'; end if;
  select * into o from public.caf_orders where tenant_id = p_tenant_id and id = r.order_id for update;
  perform private.caf_need(p_tenant_id, p_actor_id, o.facility_id, 'pos');
  if r.status = 'completed' then return to_jsonb(r); end if;
  if r.status <> 'approved' then raise exception 'the refund is %; it must be approved first', r.status using errcode = 'P0409'; end if;
  if o.payment_method = 'cash' then
    select * into sh from public.caf_shifts s where s.tenant_id = p_tenant_id and s.facility_id = o.facility_id and s.cashier_id = p_actor_id and s.status = 'open';
    if not found then raise exception 'open a shift on a counter to pay cash out of the drawer' using errcode = 'P0409'; end if;
  elsif o.payment_method = 'upi_manual' then
    if p_payout_reference is null or p_payout_reference !~ '^[A-Za-z0-9-]{4,40}$' then raise exception 'enter the reference of the manual UPI return' using errcode = '22023'; end if;
  end if;
  update public.caf_refunds set status = 'completed', completed_by = p_actor_id, completed_at = now(), completed_shift_id = sh.id, payout_reference = p_payout_reference where tenant_id = p_tenant_id and id = r.id returning * into r;
  select coalesce(sum(amount_paise), 0) into v_done from public.caf_refunds where tenant_id = p_tenant_id and order_id = o.id and status = 'completed';
  update public.caf_orders set payment_status = case when v_done >= o.total_paise then 'refunded' when exists (select 1 from public.caf_refunds x where x.tenant_id = p_tenant_id and x.order_id = o.id and x.status in ('requested', 'approved')) then 'refund_pending' else 'partially_refunded' end, updated_at = now() where tenant_id = p_tenant_id and id = o.id;
  perform private.caf_event(p_tenant_id, p_actor_id, 'refund.completed', o.facility_id, o.student_id, 'refund', r.id, jsonb_build_object('amount_paise', r.amount_paise, 'method', o.payment_method, 'provider_call', false));
  return to_jsonb(r);
end $$;
create function public.caf_refunds_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_status text default null, p_from date default null, p_to date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  if not (private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'pos')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('order_no', o.order_no, 'order_total_paise', o.total_paise, 'payment_method', o.payment_method) order by r.created_at desc)
    from public.caf_refunds r join public.caf_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
   where r.tenant_id = p_tenant_id and o.facility_id = p_facility_id and (p_status is null or r.status = p_status) and (p_from is null or (r.created_at at time zone 'Asia/Kolkata')::date >= p_from) and (p_to is null or (r.created_at at time zone 'Asia/Kolkata')::date <= p_to)
     and (private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report') or r.requested_by = p_actor_id)), '[]'::jsonb);
end $$;
create function public.caf_order_get_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, false);
begin
  return private.caf_order_json(p_tenant_id, o, private.caf_can(p_tenant_id, p_actor_id, o.facility_id, 'pos') or private.caf_can(p_tenant_id, p_actor_id, o.facility_id, 'approve'));
end $$;
create function public.caf_orders_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_from date, p_to date default null, p_status text default null, p_shift_id uuid default null, p_limit integer default 100, p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean; v_pos boolean;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  v_all := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report'); v_pos := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'pos');
  if not (v_all or v_pos) then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(p_to, p_from) < p_from or coalesce(p_to, p_from) - p_from > 92 then raise exception 'a range is up to 93 days' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(private.caf_order_json(p_tenant_id, o, v_pos or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve')) - 'lines' order by o.created_at desc) from (select * from public.caf_orders x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id
      and (x.created_at at time zone 'Asia/Kolkata')::date between p_from and coalesce(p_to, p_from) and (p_status is null or x.order_status = p_status) and (p_shift_id is null or x.shift_id = p_shift_id) and (v_all or x.created_by = p_actor_id)
      and (x.student_id is null or private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, x.student_id)) order by x.created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) o), '[]'::jsonb);
end $$;
-- Receipt data for printing or showing: no student name, class or id; a student is just "Student". Allergen text is the declared, unverified list.
create function public.caf_receipt_v1(p_tenant_id uuid, p_actor_id uuid, p_order_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.caf_orders := private.caf_order_need(p_tenant_id, p_actor_id, p_order_id, false); f public.caf_facilities;
begin
  select * into f from public.caf_facilities where tenant_id = p_tenant_id and id = o.facility_id;
  return jsonb_build_object('facility', f.name, 'order_no', o.order_no, 'issued_at', coalesce(o.confirmed_at, o.created_at), 'status', o.order_status, 'payment_status', o.payment_status, 'payment_method', o.payment_method, 'payment_verified', o.payment_verified,
    'customer', case o.customer_kind when 'student' then 'Student' when 'staff' then 'Staff' else o.guest_name end,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('name', l.item_name, 'variant', l.variant_label, 'qty', l.qty, 'unit_price_paise', l.unit_price_paise, 'line_total_paise', l.line_total_paise, 'tax_bps', l.tax_bps) order by l.item_name, l.variant_label) from public.caf_order_lines l where l.tenant_id = p_tenant_id and l.order_id = o.id), '[]'::jsonb),
    'subtotal_paise', o.subtotal_paise, 'discount_paise', o.discount_paise, 'tax_paise', o.tax_paise, 'tax_breakdown', o.tax_breakdown, 'total_paise', o.total_paise, 'tendered_paise', o.tendered_paise, 'change_paise', o.change_paise,
    'refunded_paise', (select coalesce(sum(r.amount_paise), 0) from public.caf_refunds r where r.tenant_id = p_tenant_id and r.order_id = o.id and r.status = 'completed'),
    'footer', 'Allergen information is declared by the school and is not independently verified. UPI payments are noted by the cashier and are not verified by the school system.');
end $$;

-- Charges to student accounts that are waiting for billing (M11 cannot take an ad-hoc amount, so finance raises an invoice there and links it here).
create function public.caf_charges_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'settle');
  return coalesce((select jsonb_agg(jsonb_build_object('student_id', x.student_id, 'student_name', s.full_name, 'class_label', s.class_label, 'orders', x.n, 'outstanding_paise', private.caf_outstanding(p_tenant_id, p_facility_id, x.student_id)) order by s.full_name)
    from (select o.student_id, count(*) n from public.caf_orders o where o.tenant_id = p_tenant_id and o.facility_id = p_facility_id and o.order_status = 'confirmed' and o.payment_method = 'student_charge' and o.charge_state = 'pending_billing' group by o.student_id) x
    join public.students s on s.tenant_id = p_tenant_id and s.id = x.student_id where private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, x.student_id)), '[]'::jsonb);
end $$;
create function public.caf_charge_settle_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_stu uuid := (p->>'student_id')::uuid; v_inv uuid := (p->>'invoice_id')::uuid; n integer;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'settle');
  if not private.caf_student_ok(p_tenant_id, p_actor_id, p_facility_id, v_stu) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.student_invoices si where si.tenant_id = p_tenant_id and si.id = v_inv and si.student_id = v_stu) then raise exception 'invoice not found for this student' using errcode = 'P0404'; end if;
  update public.caf_orders set charge_state = 'settled', charge_settled_invoice_id = v_inv, charge_settled_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and facility_id = p_facility_id and student_id = v_stu and payment_method = 'student_charge' and charge_state = 'pending_billing' and order_status = 'confirmed';
  get diagnostics n = row_count;
  perform private.caf_event(p_tenant_id, p_actor_id, 'charges.settled', p_facility_id, v_stu, 'invoice', v_inv, jsonb_build_object('orders', n));
  return jsonb_build_object('student_id', v_stu, 'invoice_id', v_inv, 'orders_settled', n);
end $$;

-- ===========================================================================
-- 10. Reports, dashboard, audit
-- ===========================================================================
-- Reports read this module's own records and nothing else; a figure that cannot be known is null, never estimated silently. A report spans only the facilities the
-- caller may report on (campus scope applies), and carries no student name, class or id.
create function private.caf_report_scope(p_tenant uuid, p_actor uuid, p_facility uuid, p_cap text) returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v uuid[];
begin
  if p_facility is not null then
    perform private.caf_need(p_tenant, p_actor, p_facility, p_cap);
    return array[p_facility];
  end if;
  select coalesce(array_agg(f.id), '{}') into v from private.caf_facilities_for(p_tenant, p_actor, p_cap) f;
  if cardinality(v) = 0 then raise exception 'not allowed' using errcode = '42501'; end if;
  return v;
end $$;
create function public.caf_report_v1(p_tenant_id uuid, p_actor_id uuid, p_report text, p_facility_id uuid, p_from date, p_to date default null, p_group text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_fac uuid[]; v_to date := coalesce(p_to, p_from); v_rows jsonb; v_group text := coalesce(p_group, 'day'); v_max integer;
begin
  v_max := case when p_report = 'sales' and v_group = 'month' then 400 else 92 end;
  if p_report is null or p_from is null then raise exception 'a report and a start date are required' using errcode = '22023'; end if;
  if v_to < p_from or v_to - p_from > v_max then raise exception 'the range is too long for this report' using errcode = '22023'; end if;
  v_fac := private.caf_report_scope(p_tenant_id, p_actor_id, p_facility_id, case when p_report = 'audit' then 'audit' else 'report' end);
  if p_report = 'sales' then
    if v_group not in ('day', 'month', 'campus', 'facility', 'counter', 'window', 'method') then raise exception 'group by day, month, campus, facility, counter, window or method' using errcode = '22023'; end if;
    select coalesce(jsonb_agg(r order by r->>'group'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('group', g, 'orders', count(*), 'subtotal_paise', sum(subtotal_paise), 'discount_paise', sum(discount_paise), 'tax_paise', sum(tax_paise), 'sales_paise', sum(total_paise), 'refunds_paise', coalesce(sum(refunded), 0), 'net_paise', sum(total_paise) - coalesce(sum(refunded), 0)) r
      from (select o.*, case v_group when 'day' then to_char((o.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') when 'month' then to_char(o.created_at at time zone 'Asia/Kolkata', 'YYYY-MM') when 'campus' then coalesce(f.campus_id::text, 'no campus')
              when 'facility' then f.code when 'counter' then c.code when 'method' then coalesce(o.payment_method, 'none')
              else coalesce((select w.code from public.caf_windows w where w.tenant_id = o.tenant_id and w.facility_id = o.facility_id and (o.created_at at time zone 'Asia/Kolkata')::time >= w.starts_at and (o.created_at at time zone 'Asia/Kolkata')::time < w.ends_at order by w.starts_at limit 1), 'outside_windows') end as g,
              (select sum(rf.amount_paise) from public.caf_refunds rf where rf.tenant_id = o.tenant_id and rf.order_id = o.id and rf.status = 'completed') as refunded
            from public.caf_orders o join public.caf_facilities f on f.tenant_id = o.tenant_id and f.id = o.facility_id join public.caf_counters c on c.tenant_id = o.tenant_id and c.id = o.counter_id
           where o.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and o.order_status = 'confirmed' and o.payment_status <> 'unpaid' and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to) x group by g) q;
  elsif p_report = 'popular_items' then
    select coalesce(jsonb_agg(r order by (r->>'qty')::int desc), '[]'::jsonb) into v_rows from (select jsonb_build_object('item', l.item_name, 'variant', l.variant_label, 'qty', sum(l.qty), 'revenue_paise', sum(l.line_total_paise - l.tax_paise)) r
      from public.caf_order_lines l join public.caf_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id where l.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and o.order_status = 'confirmed' and o.payment_status <> 'unpaid' and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to
      group by l.item_name, l.variant_label order by sum(l.qty) desc limit 50) q;
  elsif p_report = 'entitlement_utilisation' then
    select coalesce(jsonb_agg(r order by r->>'plan'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('facility_id', pl.facility_id, 'plan', pl.code, 'kind', pl.kind,
        'active_enrolments', (select count(*) from public.caf_enrollments e where e.tenant_id = pl.tenant_id and e.plan_id = pl.id and e.status = 'active' and e.valid_from <= v_to and e.valid_to >= p_from),
        'meals_issued', (select count(*) from public.caf_meal_issues i join public.caf_enrollments e on e.tenant_id = i.tenant_id and e.id = i.enrollment_id where i.tenant_id = pl.tenant_id and e.plan_id = pl.id and i.status = 'issued' and i.kind = 'entitlement' and i.service_date between p_from and v_to),
        'exception_meals', (select count(*) from public.caf_meal_issues i where i.tenant_id = pl.tenant_id and i.facility_id = pl.facility_id and i.kind = 'exception' and i.status = 'issued' and i.service_date between p_from and v_to),
        'possible_meals', (select coalesce(sum(greatest(least(e.valid_to, v_to) - greatest(e.valid_from, p_from) + 1, 0)), 0) from public.caf_enrollments e where e.tenant_id = pl.tenant_id and e.plan_id = pl.id and e.status in ('active', 'expired', 'suspended')) * cardinality(pl.window_ids) * cardinality(pl.days) / 7.0) r
      from public.caf_plans pl where pl.tenant_id = p_tenant_id and pl.facility_id = any (v_fac)) q;
  elsif p_report = 'hostel_mess' then
    select coalesce(jsonb_agg(r order by r->>'date', r->>'window'), '[]'::jsonb) into v_rows from (select jsonb_build_object('date', i.service_date, 'window', w.code, 'hostel_id', e.hostel_id, 'served', count(*)) r
      from public.caf_meal_issues i join public.caf_enrollments e on e.tenant_id = i.tenant_id and e.id = i.enrollment_id join public.caf_plans pl on pl.tenant_id = e.tenant_id and pl.id = e.plan_id join public.caf_windows w on w.tenant_id = i.tenant_id and w.id = i.window_id
     where i.tenant_id = p_tenant_id and i.facility_id = any (v_fac) and pl.kind = 'hostel' and i.status = 'issued' and i.service_date between p_from and v_to group by i.service_date, w.code, e.hostel_id) q;
  elsif p_report = 'customer_mix' then
    select jsonb_build_object('orders', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (select o.customer_kind k, count(*) n from public.caf_orders o where o.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and o.order_status = 'confirmed' and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to group by 1) a),
      'meals', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (select i.subject_kind k, count(*) n from public.caf_meal_issues i where i.tenant_id = p_tenant_id and i.facility_id = any (v_fac) and i.status = 'issued' and i.service_date between p_from and v_to group by 1) b)) into v_rows;
  elsif p_report = 'production' then
    select coalesce(jsonb_agg(r order by r->>'date'), '[]'::jsonb) into v_rows from (select jsonb_build_object('date', pr.prod_date, 'item', i.name, 'status', pr.status, 'planned', pr.planned_servings, 'produced', pr.produced_servings, 'served', pr.served_servings, 'leftover', pr.leftover_servings,
        'wasted', (select coalesce(sum(w.qty), 0) from public.caf_waste w where w.tenant_id = pr.tenant_id and w.production_id = pr.id), 'ingredient_cost_paise', (select coalesce(sum(c.cost_paise), 0) from public.caf_consumption c where c.tenant_id = pr.tenant_id and c.production_id = pr.id),
        'ingredients_required_vs_consumed', coalesce((select jsonb_agg(jsonb_build_object('ingredient', c.ingredient_name, 'required', c.required_qty, 'consumed', c.consumed_qty)) from public.caf_consumption c where c.tenant_id = pr.tenant_id and c.production_id = pr.id), '[]'::jsonb)) r
      from public.caf_productions pr join public.caf_items i on i.tenant_id = pr.tenant_id and i.id = pr.item_id where pr.tenant_id = p_tenant_id and pr.facility_id = any (v_fac) and pr.prod_date between p_from and v_to and pr.status <> 'cancelled') q;
  elsif p_report = 'waste' then
    select jsonb_build_object('by_reason', (select coalesce(jsonb_agg(jsonb_build_object('reason', reason, 'qty', q, 'cost_paise', c)), '[]'::jsonb) from (select w.reason, sum(w.qty) q, sum(w.cost_paise) c from public.caf_waste w where w.tenant_id = p_tenant_id and w.facility_id = any (v_fac) and (w.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to group by 1) a),
      'total_cost_paise', (select coalesce(sum(w.cost_paise), 0) from public.caf_waste w where w.tenant_id = p_tenant_id and w.facility_id = any (v_fac) and (w.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to)) into v_rows;
  elsif p_report = 'ingredient_consumption' then
    select coalesce(jsonb_agg(r order by r->>'ingredient'), '[]'::jsonb) into v_rows from (select jsonb_build_object('ingredient', c.ingredient_name, 'inventory_item_id', c.inventory_item_id, 'consumed_qty', sum(c.consumed_qty), 'cost_paise', sum(c.cost_paise)) r
      from public.caf_consumption c join public.caf_productions pr on pr.tenant_id = c.tenant_id and pr.id = c.production_id where c.tenant_id = p_tenant_id and pr.facility_id = any (v_fac) and pr.prod_date between p_from and v_to and pr.status <> 'cancelled' group by c.ingredient_name, c.inventory_item_id) q;
  elsif p_report = 'food_cost_margin' then
    -- Estimated: the recipe's cost per serving at today's M17 unit cost against what was sold. An item with no recipe or no inventory link has null cost and margin.
    select coalesce(jsonb_agg(r order by r->>'item'), '[]'::jsonb) into v_rows from (
      select jsonb_build_object('item', s.item_name, 'qty_sold', s.q, 'revenue_paise', s.rev, 'recipe_cost_per_serving_paise', rc.cost, 'estimated_food_cost_paise', case when rc.cost is null then null else rc.cost * s.q end,
             'estimated_margin_paise', case when rc.cost is null then null else s.rev - rc.cost * s.q end, 'cost_basis', 'recipe cost per serving at current M17 unit cost') r
        from (select l.item_id, l.item_name, sum(l.qty) q, sum(l.line_total_paise - l.tax_paise) rev from public.caf_order_lines l join public.caf_orders o on o.tenant_id = l.tenant_id and o.id = l.order_id
               where l.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and o.order_status = 'confirmed' and o.payment_status <> 'unpaid' and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to group by l.item_id, l.item_name) s
        left join lateral (select case when count(*) = 0 or bool_or(rl.inventory_item_id is null) then null else round(sum(rl.qty_per_serving * ii.unit_cost_paise))::bigint end as cost
                             from public.caf_items it join public.caf_recipe_lines rl on rl.tenant_id = it.tenant_id and rl.recipe_id = it.recipe_id left join public.inventory_items ii on ii.tenant_id = rl.tenant_id and ii.id = rl.inventory_item_id where it.tenant_id = p_tenant_id and it.id = s.item_id) rc on true) q;
  elsif p_report = 'shifts' then
    select coalesce(jsonb_agg(r order by r->>'opened_at'), '[]'::jsonb) into v_rows from (select jsonb_build_object('shift_id', s.id, 'facility_id', s.facility_id, 'counter_id', s.counter_id, 'opened_at', s.opened_at, 'status', s.status, 'opening_cash_paise', s.opening_cash_paise, 'expected_cash_paise', s.expected_cash_paise, 'counted_cash_paise', s.counted_cash_paise,
        'variance_paise', s.variance_paise, 'reviewed', s.reviewed_by is not null, 'close_note', s.close_note) r from public.caf_shifts s where s.tenant_id = p_tenant_id and s.facility_id = any (v_fac) and (s.opened_at at time zone 'Asia/Kolkata')::date between p_from and v_to) q;
  elsif p_report = 'refunds_voids' then
    select jsonb_build_object('refunds', (select coalesce(jsonb_agg(jsonb_build_object('refund_id', r.id, 'order_no', o.order_no, 'amount_paise', r.amount_paise, 'status', r.status, 'reason', r.reason, 'requested_by', r.requested_by, 'decided_by', r.decided_by, 'at', r.created_at) order by r.created_at), '[]'::jsonb)
        from public.caf_refunds r join public.caf_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id where r.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and (r.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to),
      'voids', (select coalesce(jsonb_agg(jsonb_build_object('order_no', o.order_no, 'total_paise', o.total_paise, 'reason', o.void_reason, 'voided_by', o.voided_by, 'created_by', o.created_by, 'at', o.voided_at) order by o.voided_at), '[]'::jsonb)
        from public.caf_orders o where o.tenant_id = p_tenant_id and o.facility_id = any (v_fac) and o.order_status = 'voided' and (o.voided_at at time zone 'Asia/Kolkata')::date between p_from and v_to)) into v_rows;
  elsif p_report = 'campus_performance' then
    select coalesce(jsonb_agg(r order by r->>'facility'), '[]'::jsonb) into v_rows from (select jsonb_build_object('facility', f.code, 'campus_id', f.campus_id,
        'sales_paise', (select coalesce(sum(o.total_paise), 0) from public.caf_orders o where o.tenant_id = f.tenant_id and o.facility_id = f.id and o.order_status = 'confirmed' and o.payment_status <> 'unpaid' and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to),
        'meals_issued', (select count(*) from public.caf_meal_issues i where i.tenant_id = f.tenant_id and i.facility_id = f.id and i.status = 'issued' and i.service_date between p_from and v_to),
        'waste_cost_paise', (select coalesce(sum(w.cost_paise), 0) from public.caf_waste w where w.tenant_id = f.tenant_id and w.facility_id = f.id and (w.created_at at time zone 'Asia/Kolkata')::date between p_from and v_to),
        'cash_variance_paise', (select coalesce(sum(s.variance_paise), 0) from public.caf_shifts s where s.tenant_id = f.tenant_id and s.facility_id = f.id and s.status = 'closed' and (s.opened_at at time zone 'Asia/Kolkata')::date between p_from and v_to)) r
      from public.caf_facilities f where f.tenant_id = p_tenant_id and f.id = any (v_fac)) q;
  else raise exception 'unknown report %', p_report using errcode = '22023'; end if;
  perform private.caf_event(p_tenant_id, p_actor_id, 'report.read', p_facility_id, null, 'report', null, jsonb_build_object('report', p_report, 'from', p_from, 'to', v_to));
  return jsonb_build_object('report', p_report, 'from', p_from, 'to', v_to, 'group', case when p_report = 'sales' then v_group end, 'facilities', cardinality(v_fac), 'rows', v_rows);
end $$;

create function public.caf_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.caf_facilities := private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view'); v_today date := private.caf_today(); v_money boolean := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'report') or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve');
  v_kit boolean := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'kitchen'); v_appr boolean := private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'approve');
begin
  return jsonb_build_object('facility', to_jsonb(f), 'today', v_today, 'my_capabilities', private.caf_caps(p_tenant_id, p_actor_id, f.id),
    'menu_today', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select e.status, count(*) n from public.caf_menu_entries e where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.menu_date = v_today group by 1) a),
    'closed_today', exists (select 1 from public.caf_closures c where c.tenant_id = p_tenant_id and c.facility_id = p_facility_id and c.closed_on = v_today),
    'open_shifts', case when v_money or private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'pos') then (select coalesce(jsonb_agg(jsonb_build_object('shift_id', s.id, 'counter_id', s.counter_id, 'opened_at', s.opened_at) ) filter (where v_money or s.cashier_id = p_actor_id), '[]'::jsonb) from public.caf_shifts s where s.tenant_id = p_tenant_id and s.facility_id = p_facility_id and s.status = 'open') end,
    'meals_today', case when private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'serve') or v_money then (select coalesce(jsonb_object_agg(w.code, n), '{}'::jsonb) from (select i.window_id, count(*) n from public.caf_meal_issues i where i.tenant_id = p_tenant_id and i.facility_id = p_facility_id and i.service_date = v_today and i.status = 'issued' group by 1) a join public.caf_windows w on w.tenant_id = p_tenant_id and w.id = a.window_id) end,
    'sales_today', case when v_money then (select jsonb_build_object('orders', count(*), 'sales_paise', coalesce(sum(o.total_paise), 0)) from public.caf_orders o where o.tenant_id = p_tenant_id and o.facility_id = p_facility_id and o.order_status = 'confirmed' and o.payment_status <> 'unpaid' and (o.created_at at time zone 'Asia/Kolkata')::date = v_today) end,
    'productions_today', case when v_kit or v_money then (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select pr.status, count(*) n from public.caf_productions pr where pr.tenant_id = p_tenant_id and pr.facility_id = p_facility_id and pr.prod_date = v_today group by 1) a) end,
    'stock_short_for_today', case when v_kit then (select coalesce(jsonb_agg(distinct req->>'ingredient_name'), '[]'::jsonb) from public.caf_productions pr cross join lateral jsonb_array_elements(case when pr.recipe_id is null then '[]'::jsonb else private.caf_requirements(pr.tenant_id, pr.recipe_id, pr.planned_servings) end) req where pr.tenant_id = p_tenant_id and pr.facility_id = p_facility_id and pr.prod_date = v_today and pr.status = 'planned' and (req->>'short')::boolean) end,
    'pending_refunds', case when v_appr then (select count(*) from public.caf_refunds r join public.caf_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id where r.tenant_id = p_tenant_id and o.facility_id = p_facility_id and r.status = 'requested') end,
    'shifts_to_review', case when v_appr then (select count(*) from public.caf_shifts s where s.tenant_id = p_tenant_id and s.facility_id = p_facility_id and s.status = 'closed' and s.reviewed_by is null) end,
    'enrolments_ending_7_days', case when v_appr then (select count(*) from public.caf_enrollments e where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.status = 'active' and e.valid_to between v_today and v_today + 7) end,
    'documents_expiring_30_days', case when private.caf_can(p_tenant_id, p_actor_id, p_facility_id, 'setup') then (select count(*) from public.caf_documents d where d.tenant_id = p_tenant_id and d.facility_id = p_facility_id and d.valid_until is not null and d.valid_until <= v_today + 30) end);
end $$;
create function public.caf_audit_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_from date, p_to date default null, p_action_prefix text default null, p_limit integer default 200) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'audit');
  if coalesce(p_to, p_from) < p_from or coalesce(p_to, p_from) - p_from > 92 then raise exception 'a range is up to 93 days' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', e.occurred_at, 'action', e.action, 'actor_user_id', e.actor_user_id, 'actor_role', e.actor_role, 'ref_type', e.ref_type, 'ref_id', e.ref_id, 'meta', e.meta) order by e.occurred_at desc)
    from (select * from public.caf_events x where x.tenant_id = p_tenant_id and x.facility_id = p_facility_id and (x.occurred_at at time zone 'Asia/Kolkata')::date between p_from and coalesce(p_to, p_from) and (p_action_prefix is null or x.action like p_action_prefix || '%') order by x.occurred_at desc limit least(greatest(p_limit, 1), 500)) e), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 11. Notices (M18) and licence documents (M25)
-- ===========================================================================
-- Notices go through M18's in-app notice function and domain event; this module adds no delivery worker. Nobody is named in the event.
create function public.caf_announce_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_key text := private.caf_idem(p->>'idempotency_key'); v_aud text := coalesce(p->>'audience', 'enrolled'); v_kind text := p->>'kind'; v_title text := btrim(p->>'title'); v_body text := btrim(p->>'body'); n integer := 0; s record;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'menu');
  if v_kind not in ('menu', 'plan_reminder', 'service_change') or v_aud not in ('enrolled', 'expiring', 'staff') then raise exception 'unknown kind or audience' using errcode = '22023'; end if;
  if char_length(coalesce(v_title, '')) not between 3 and 120 or char_length(coalesce(v_body, '')) not between 3 and 600 then raise exception 'a title (3 to 120) and a message (3 to 600 characters) are required' using errcode = '22023'; end if;
  if exists (select 1 from public.caf_events e where e.tenant_id = p_tenant_id and e.action = 'notice.sent' and e.meta->>'key' = v_key) then return jsonb_build_object('replayed', true); end if;
  if v_aud = 'staff' then n := private.caf_notify_staff(p_tenant_id, p_facility_id, array['manager', 'mess_manager', 'kitchen', 'cashier', 'inventory'], v_title, v_body);
  else
    -- one notice per guardian, however many children they have on a plan
    for s in select distinct gu.user_id from public.caf_enrollments e join public.student_guardians sg on sg.tenant_id = e.tenant_id and sg.student_id = e.student_id and sg.receives_alerts join public.guardians gu on gu.tenant_id = sg.tenant_id and gu.id = sg.guardian_id
              where e.tenant_id = p_tenant_id and e.facility_id = p_facility_id and e.student_id is not null and e.status = 'active' and gu.user_id is not null and private.family_ok(p_tenant_id, gu.user_id, e.student_id, 'communications')
                and (v_aud = 'enrolled' or e.valid_to between private.caf_today() and private.caf_today() + coalesce((p->>'within_days')::int, 7)) limit 1000 loop
      perform private.notify(p_tenant_id, s.user_id, 'system', v_title, v_body, null); n := n + 1;
    end loop;
  end if;
  perform private.caf_emit(p_tenant_id, 'cafeteria.' || v_kind, jsonb_build_object('facility_id', p_facility_id, 'audience', v_aud), 'caf-' || v_key);
  perform private.caf_event(p_tenant_id, p_actor_id, 'notice.sent', p_facility_id, null, 'facility', p_facility_id, jsonb_build_object('key', v_key, 'kind', v_kind, 'audience', v_aud, 'recipients', n));
  return jsonb_build_object('kind', v_kind, 'audience', v_aud, 'recipients', n);
end $$;
create function public.caf_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.caf_documents; v_doc uuid := (p->>'document_id')::uuid;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  if not exists (select 1 from public.documents x where x.tenant_id = p_tenant_id and x.id = v_doc and x.status = 'active' and x.category not in ('medical', 'identity')) then raise exception 'document not found' using errcode = 'P0404'; end if;
  insert into public.caf_documents (tenant_id, facility_id, document_id, kind, valid_until, linked_by) values (p_tenant_id, p_facility_id, v_doc, p->>'kind', nullif(p->>'valid_until', '')::date, p_actor_id)
    on conflict (tenant_id, facility_id, document_id) do update set kind = excluded.kind, valid_until = excluded.valid_until returning * into d;
  perform private.caf_event(p_tenant_id, p_actor_id, 'document.linked', p_facility_id, null, 'document', v_doc, jsonb_build_object('kind', d.kind));
  return to_jsonb(d);
end $$;
create function public.caf_document_unlink_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid, p_document_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare n integer;
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'setup');
  delete from public.caf_documents where tenant_id = p_tenant_id and facility_id = p_facility_id and document_id = p_document_id;
  get diagnostics n = row_count;
  if n > 0 then perform private.caf_event(p_tenant_id, p_actor_id, 'document.unlinked', p_facility_id, null, 'document', p_document_id, '{}'::jsonb); end if;
  return jsonb_build_object('removed', n);
end $$;
create function public.caf_documents_v1(p_tenant_id uuid, p_actor_id uuid, p_facility_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.caf_need(p_tenant_id, p_actor_id, p_facility_id, 'view');
  return coalesce((select jsonb_agg(jsonb_build_object('document_id', d.document_id, 'kind', d.kind, 'valid_until', d.valid_until, 'title', x.title, 'document_status', x.status, 'expiring_30_days', d.valid_until is not null and d.valid_until <= private.caf_today() + 30, 'expired', d.valid_until is not null and d.valid_until < private.caf_today()) order by d.kind, x.title)
    from public.caf_documents d join public.documents x on x.tenant_id = d.tenant_id and x.id = d.document_id where d.tenant_id = p_tenant_id and d.facility_id = p_facility_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.caf_immutable() from public, anon, authenticated;
grant execute on function private.caf_immutable() to service_role;
revoke all on function private.caf_no_truncate() from public, anon, authenticated;
grant execute on function private.caf_no_truncate() to service_role;
revoke all on function private.caf_order_guard() from public, anon, authenticated;
grant execute on function private.caf_order_guard() to service_role;
revoke all on function private.caf_lines_guard() from public, anon, authenticated;
grant execute on function private.caf_lines_guard() to service_role;
revoke all on function private.caf_event(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.caf_event(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.caf_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_is_admin(uuid,uuid) to service_role;
revoke all on function private.caf_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.caf_facility(uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_facility(uuid,uuid) to service_role;
revoke all on function private.caf_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.caf_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.caf_facilities_for(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_facilities_for(uuid,uuid,text) to service_role;
revoke all on function private.caf_idem(text) from public, anon, authenticated;
grant execute on function private.caf_idem(text) to service_role;
revoke all on function private.caf_denied(uuid,uuid,uuid,text,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_denied(uuid,uuid,uuid,text,uuid,text) to service_role;
revoke all on function private.caf_emit(uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function private.caf_emit(uuid,text,jsonb,text) to service_role;
revoke all on function private.caf_today() from public, anon, authenticated;
grant execute on function private.caf_today() to service_role;
revoke all on function private.caf_now_time() from public, anon, authenticated;
grant execute on function private.caf_now_time() to service_role;
revoke all on function private.caf_notify_guardians(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function private.caf_notify_guardians(uuid,uuid,text,text) to service_role;
revoke all on function private.caf_notify_staff(uuid,uuid,text[],text,text) from public, anon, authenticated;
grant execute on function private.caf_notify_staff(uuid,uuid,text[],text,text) to service_role;
revoke all on function private.caf_student_campus(uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_student_campus(uuid,uuid) to service_role;
revoke all on function private.caf_hostel_resident(uuid,uuid,uuid,date) from public, anon, authenticated;
grant execute on function private.caf_hostel_resident(uuid,uuid,uuid,date) to service_role;
revoke all on function private.caf_student_ok(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_student_ok(uuid,uuid,uuid,uuid) to service_role;
revoke all on function private.caf_caps(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_caps(uuid,uuid,uuid) to service_role;
revoke all on function private.caf_any(uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_any(uuid,uuid,text) to service_role;
revoke all on function private.caf_catalogue_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_catalogue_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.caf_clean_settings(jsonb) from public, anon, authenticated;
grant execute on function private.caf_clean_settings(jsonb) to service_role;
revoke all on function public.caf_facility_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_facility_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_counter_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_counter_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_window_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_window_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_closure_set_v1(uuid,uuid,uuid,date,text) from public, anon, authenticated;
grant execute on function public.caf_closure_set_v1(uuid,uuid,uuid,date,text) to service_role;
revoke all on function public.caf_closure_remove_v1(uuid,uuid,uuid,date) from public, anon, authenticated;
grant execute on function public.caf_closure_remove_v1(uuid,uuid,uuid,date) to service_role;
revoke all on function public.caf_staff_assign_v1(uuid,uuid,uuid,uuid,text,date) from public, anon, authenticated;
grant execute on function public.caf_staff_assign_v1(uuid,uuid,uuid,uuid,text,date) to service_role;
revoke all on function public.caf_staff_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_staff_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_facilities_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_facilities_v1(uuid,uuid) to service_role;
revoke all on function public.caf_facility_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_facility_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.caf_snap_item(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_snap_item(uuid,uuid,uuid,text) to service_role;
revoke all on function private.caf_norm_allergens(jsonb) from public, anon, authenticated;
grant execute on function private.caf_norm_allergens(jsonb) to service_role;
revoke all on function private.caf_item_json(uuid,public.caf_items) from public, anon, authenticated;
grant execute on function private.caf_item_json(uuid,public.caf_items) to service_role;
revoke all on function public.caf_category_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_category_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_categories_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_categories_v1(uuid,uuid) to service_role;
revoke all on function public.caf_item_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_item_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_variant_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_variant_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_item_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.caf_item_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.caf_items_v1(uuid,uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.caf_items_v1(uuid,uuid,uuid,text,uuid) to service_role;
revoke all on function public.caf_item_versions_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_item_versions_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_menu_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_menu_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_menu_entry_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_menu_entry_status_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_menu_v1(uuid,uuid,uuid,date,date,uuid) from public, anon, authenticated;
grant execute on function public.caf_menu_v1(uuid,uuid,uuid,date,date,uuid) to service_role;
revoke all on function public.caf_recipe_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_recipe_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_recipe_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_recipe_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_recipes_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_recipes_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.caf_requirements(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function private.caf_requirements(uuid,uuid,integer) to service_role;
revoke all on function public.caf_recipe_scale_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.caf_recipe_scale_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function private.caf_prod_json(uuid,public.caf_productions,boolean) from public, anon, authenticated;
grant execute on function private.caf_prod_json(uuid,public.caf_productions,boolean) to service_role;
revoke all on function public.caf_production_plan_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_production_plan_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.caf_prod_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_prod_need(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_production_start_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_production_start_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_production_advance_v1(uuid,uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.caf_production_advance_v1(uuid,uuid,uuid,text,integer) to service_role;
revoke all on function public.caf_production_close_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_production_close_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_production_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_production_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_production_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_production_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_productions_v1(uuid,uuid,uuid,date,date,text) from public, anon, authenticated;
grant execute on function public.caf_productions_v1(uuid,uuid,uuid,date,date,text) to service_role;
revoke all on function public.caf_waste_record_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_waste_record_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_plan_save_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_plan_save_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_plans_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_plans_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.caf_bill_enrollment(uuid,public.caf_enrollments,public.caf_plans) from public, anon, authenticated;
grant execute on function private.caf_bill_enrollment(uuid,public.caf_enrollments,public.caf_plans) to service_role;
revoke all on function public.caf_enroll_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_enroll_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_enrollment_change_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_enrollment_change_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_enrollment_bill_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_enrollment_bill_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_enrollments_v1(uuid,uuid,uuid,text,uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.caf_enrollments_v1(uuid,uuid,uuid,text,uuid,uuid,integer,integer) to service_role;
revoke all on function private.caf_check_meal(uuid,uuid,public.caf_windows,date,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_check_meal(uuid,uuid,public.caf_windows,date,text,uuid,uuid,text) to service_role;
revoke all on function private.caf_window_open(public.caf_windows,time) from public, anon, authenticated;
grant execute on function private.caf_window_open(public.caf_windows,time) to service_role;
revoke all on function public.caf_eligibility_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_eligibility_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_issue_meal_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_issue_meal_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_issue_void_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_issue_void_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_issues_v1(uuid,uuid,uuid,date,uuid) from public, anon, authenticated;
grant execute on function public.caf_issues_v1(uuid,uuid,uuid,date,uuid) to service_role;
revoke all on function public.caf_hostel_mess_v1(uuid,uuid,uuid,uuid,uuid,date) from public, anon, authenticated;
grant execute on function public.caf_hostel_mess_v1(uuid,uuid,uuid,uuid,uuid,date) to service_role;
revoke all on function public.caf_student_meals_v1(uuid,uuid,uuid,date,date) from public, anon, authenticated;
grant execute on function public.caf_student_meals_v1(uuid,uuid,uuid,date,date) to service_role;
revoke all on function private.caf_family_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_family_ok(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_sweep_v1(timestamptz) from public, anon, authenticated;
grant execute on function public.caf_sweep_v1(timestamptz) to service_role;
revoke all on function private.caf_shift_figures(uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_shift_figures(uuid,uuid) to service_role;
revoke all on function private.caf_outstanding(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.caf_outstanding(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_shift_open_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_shift_open_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_shift_close_v1(uuid,uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.caf_shift_close_v1(uuid,uuid,uuid,bigint,text) to service_role;
revoke all on function public.caf_shift_review_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_shift_review_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_shift_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_shift_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_shifts_v1(uuid,uuid,uuid,date,date,text) from public, anon, authenticated;
grant execute on function public.caf_shifts_v1(uuid,uuid,uuid,date,date,text) to service_role;
revoke all on function private.caf_order_json(uuid,public.caf_orders,boolean) from public, anon, authenticated;
grant execute on function private.caf_order_json(uuid,public.caf_orders,boolean) to service_role;
revoke all on function private.caf_order_need(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function private.caf_order_need(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.caf_order_create_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_order_create_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.caf_pay(uuid,uuid,public.caf_orders,jsonb) from public, anon, authenticated;
grant execute on function private.caf_pay(uuid,uuid,public.caf_orders,jsonb) to service_role;
revoke all on function private.caf_do_confirm(uuid,uuid,public.caf_orders,text) from public, anon, authenticated;
grant execute on function private.caf_do_confirm(uuid,uuid,public.caf_orders,text) to service_role;
revoke all on function public.caf_order_confirm_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_order_confirm_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_order_pay_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_order_pay_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_order_checkout_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_order_checkout_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_order_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_order_cancel_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_order_void_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_order_void_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_refund_request_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_refund_request_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_refund_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.caf_refund_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.caf_refund_complete_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.caf_refund_complete_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_refunds_v1(uuid,uuid,uuid,text,date,date) from public, anon, authenticated;
grant execute on function public.caf_refunds_v1(uuid,uuid,uuid,text,date,date) to service_role;
revoke all on function public.caf_order_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_order_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_orders_v1(uuid,uuid,uuid,date,date,text,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.caf_orders_v1(uuid,uuid,uuid,date,date,text,uuid,integer,integer) to service_role;
revoke all on function public.caf_receipt_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_receipt_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_charges_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_charges_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_charge_settle_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_charge_settle_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.caf_report_scope(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.caf_report_scope(uuid,uuid,uuid,text) to service_role;
revoke all on function public.caf_report_v1(uuid,uuid,text,uuid,date,date,text) from public, anon, authenticated;
grant execute on function public.caf_report_v1(uuid,uuid,text,uuid,date,date,text) to service_role;
revoke all on function public.caf_dashboard_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_dashboard_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.caf_audit_v1(uuid,uuid,uuid,date,date,text,integer) from public, anon, authenticated;
grant execute on function public.caf_audit_v1(uuid,uuid,uuid,date,date,text,integer) to service_role;
revoke all on function public.caf_announce_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_announce_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_document_link_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.caf_document_link_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.caf_document_unlink_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_document_unlink_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.caf_documents_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.caf_documents_v1(uuid,uuid,uuid) to service_role;
