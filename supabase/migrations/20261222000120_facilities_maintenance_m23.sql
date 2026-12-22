-- Module 23: Facilities and Maintenance.
-- This module adds the work around the buildings: locations, requests, work orders, schedules, inspections, compliance, costs, spare parts and downtime. It does NOT add an asset
-- register, a stock system or a vendor master: equipment is public.fixed_assets (M17), spare parts are public.inventory_items issued through M17's own movement function, vendors
-- are public.vendors (M17), files are public.documents (M25), notices go through private.notify (M18), the campus rule is private.campus_allows_user (M28), and posting an expense
-- calls M12's public.post_journal_entry. Every table is locked: row level security forced, no client grant, so the only way in is the service-role functions below.
--
-- Who may do what is decided inside the functions:
--   principal, super_admin   everything on the campuses they cover; approve high-impact work; review emergencies; post expenses together with the accountant
--   facility manager         (fac_staff role 'manager') requests, work orders under the approval limit, assignment, schedules, parts, costs under the limit, vendors
--   technician / inspector   (fac_staff roles) their own and their team's work, progress, parts requests, labour cost; inspectors run inspections
--   contractor               a login mapped to an M17 vendor (fac_vendor_users): only work orders assigned to that vendor, and nothing else
--   teacher, office staff    submit requests, report a breakdown or hazard, follow their own requests
--   accountant               read costs and budgets; post an approved cost to the ledger
--   parent, student          nothing

-- ===========================================================================
-- 1. Tables
-- ===========================================================================
create table public.fac_settings (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  approval_threshold_paise bigint not null default 1000000 check (approval_threshold_paise >= 0),
  updated_by uuid, updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

create table public.fac_teams (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  lead_user_id uuid,
  active boolean not null default true,
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index fac_teams_name_uq on public.fac_teams (tenant_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where active;

create table public.fac_staff (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('manager', 'technician', 'inspector')),
  campus_id uuid,
  team_id uuid,
  skills text[] not null default '{}' check (cardinality(skills) <= 12),
  active boolean not null default true,
  granted_by uuid not null, granted_at timestamptz not null default now(), revoked_at timestamptz,
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, team_id) references public.fac_teams (tenant_id, id)
);
create unique index fac_staff_active_uq on public.fac_staff (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where active;
create index fac_staff_user_idx on public.fac_staff (tenant_id, user_id) where active;

create table public.fac_vendor_users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  vendor_id uuid not null,
  user_id uuid not null,
  active boolean not null default true,
  granted_by uuid not null, granted_at timestamptz not null default now(),
  unique (tenant_id, vendor_id, user_id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id)
);
create index fac_vendor_users_user_idx on public.fac_vendor_users (tenant_id, user_id) where active;

create table public.fac_locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  parent_id uuid,
  kind text not null check (kind in ('building', 'floor', 'room', 'area', 'outdoor')),
  code text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  floor_no integer check (floor_no is null or floor_no between -5 and 60),
  capacity integer check (capacity is null or capacity between 0 and 5000),
  use_type text check (use_type is null or char_length(use_type) <= 60),
  safety_critical boolean not null default false,
  status text not null default 'active' check (status in ('active', 'closed')),
  condition text not null default 'good' check (condition in ('good', 'fair', 'poor', 'unsafe')),
  version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, parent_id) references public.fac_locations (tenant_id, id)
);
create unique index fac_locations_code_uq on public.fac_locations (tenant_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(code));
create index fac_locations_parent_idx on public.fac_locations (tenant_id, parent_id);

create table public.fac_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_no text not null,
  campus_id uuid,
  location_id uuid,
  asset_id uuid,
  category text not null check (category in ('electrical', 'plumbing', 'civil', 'hvac', 'it_av', 'furniture', 'cleaning', 'safety', 'grounds', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text check (description is null or char_length(description) <= 2000),
  safety_risk boolean not null default false,
  status text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'converted', 'cancelled', 'duplicate')),
  requested_by uuid not null,
  desk_ticket_id uuid,
  incident_ref text check (incident_ref is null or incident_ref ~ '^m22:incident:[0-9a-f-]{36}$'),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  decided_by uuid, decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  work_order_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, request_no), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id)
);
create index fac_requests_status_idx on public.fac_requests (tenant_id, campus_id, status, created_at desc);
create index fac_requests_by_idx on public.fac_requests (tenant_id, requested_by, created_at desc);

create table public.fac_checklists (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  name text not null check (char_length(btrim(name)) between 3 and 120),
  kind text not null check (kind in ('safety', 'preventive', 'inspection')),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 60 and length(items::text) <= 12000),
  active boolean not null default true,
  version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);

create table public.fac_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  kind text not null default 'preventive' check (kind in ('preventive', 'inspection')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  location_id uuid, asset_id uuid,
  category text not null default 'other' check (category in ('electrical', 'plumbing', 'civil', 'hvac', 'it_av', 'furniture', 'cleaning', 'safety', 'grounds', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  inspection_kind text check (inspection_kind is null or inspection_kind in ('safety', 'fire', 'electrical', 'structural', 'routine', 'hygiene')),
  interval_days integer not null check (interval_days between 1 and 730),
  lead_days integer not null default 7 check (lead_days between 0 and 60),
  next_due_on date not null,
  checklist_id uuid, team_id uuid,
  estimated_cost_paise bigint not null default 0 check (estimated_cost_paise >= 0),
  active boolean not null default true,
  version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (location_id is not null or asset_id is not null),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, checklist_id) references public.fac_checklists (tenant_id, id),
  foreign key (tenant_id, team_id) references public.fac_teams (tenant_id, id)
);
create index fac_schedules_due_idx on public.fac_schedules (tenant_id, next_due_on) where active;

create table public.fac_inspections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  insp_no text not null,
  kind text not null check (kind in ('safety', 'fire', 'electrical', 'structural', 'routine', 'hygiene')),
  location_id uuid, asset_id uuid, schedule_id uuid, checklist_id uuid,
  due_on date not null,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  status text not null default 'scheduled' check (status in ('scheduled', 'in_progress', 'completed', 'cancelled')),
  inspector_id uuid,
  results jsonb check (results is null or jsonb_typeof(results) = 'array'),
  outcome text check (outcome is null or outcome in ('pass', 'pass_with_issues', 'fail')),
  notes text check (notes is null or char_length(notes) <= 1500),
  completed_at timestamptz, followup_wo_id uuid,
  idempotency_key text, version integer not null default 1,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (location_id is not null or asset_id is not null),
  unique (tenant_id, id), unique (tenant_id, insp_no),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, schedule_id) references public.fac_schedules (tenant_id, id)
);
create unique index fac_inspections_sched_uq on public.fac_inspections (tenant_id, schedule_id, due_on) where schedule_id is not null;
create unique index fac_inspections_key_uq on public.fac_inspections (tenant_id, idempotency_key) where idempotency_key is not null;
create index fac_inspections_due_idx on public.fac_inspections (tenant_id, campus_id, status, due_on);

create table public.fac_work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  wo_no text not null,
  campus_id uuid,
  location_id uuid, asset_id uuid, request_id uuid, schedule_id uuid, inspection_id uuid,
  kind text not null check (kind in ('corrective', 'preventive', 'emergency', 'inspection_followup')),
  category text not null check (category in ('electrical', 'plumbing', 'civil', 'hvac', 'it_av', 'furniture', 'cleaning', 'safety', 'grounds', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null check (status in ('pending_approval', 'approved', 'assigned', 'in_progress', 'on_hold', 'completed', 'closed', 'cancelled', 'rejected')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text check (description is null or char_length(description) <= 2000),
  safety_critical boolean not null default false,
  estimated_cost_paise bigint not null default 0 check (estimated_cost_paise >= 0),
  requires_approval boolean not null default false,
  created_by uuid not null,
  approved_by uuid, approved_at timestamptz, approval_note text,
  assigned_team_id uuid, assigned_user_id uuid, vendor_id uuid,
  scheduled_for date, due_by timestamptz,
  started_at timestamptz, completed_at timestamptz, closed_at timestamptz, closed_by uuid,
  completion_note text check (completion_note is null or char_length(completion_note) <= 2000),
  emergency boolean not null default false, emergency_reviewed_by uuid, emergency_reviewed_at timestamptz,
  schedule_due_on date,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (location_id is not null or asset_id is not null),
  unique (tenant_id, id), unique (tenant_id, wo_no), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, request_id) references public.fac_requests (tenant_id, id),
  foreign key (tenant_id, schedule_id) references public.fac_schedules (tenant_id, id),
  foreign key (tenant_id, inspection_id) references public.fac_inspections (tenant_id, id),
  foreign key (tenant_id, assigned_team_id) references public.fac_teams (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id)
);
create unique index fac_wo_request_uq on public.fac_work_orders (tenant_id, request_id) where request_id is not null and status not in ('cancelled', 'rejected');
create unique index fac_wo_schedule_uq on public.fac_work_orders (tenant_id, schedule_id, schedule_due_on) where schedule_id is not null;
create index fac_wo_queue_idx on public.fac_work_orders (tenant_id, campus_id, status, priority);
create index fac_wo_assignee_idx on public.fac_work_orders (tenant_id, assigned_user_id) where status in ('assigned', 'in_progress', 'on_hold');
create index fac_wo_vendor_idx on public.fac_work_orders (tenant_id, vendor_id) where vendor_id is not null;
alter table public.fac_requests add constraint fac_requests_wo_fk foreign key (tenant_id, work_order_id) references public.fac_work_orders (tenant_id, id);
alter table public.fac_inspections add constraint fac_inspections_wo_fk foreign key (tenant_id, followup_wo_id) references public.fac_work_orders (tenant_id, id);

create table public.fac_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  entity_kind text not null check (entity_kind in ('request', 'work_order', 'location', 'inspection', 'schedule', 'compliance', 'cost', 'part', 'contract')),
  entity_id uuid not null,
  kind text not null check (char_length(kind) between 2 and 40),
  actor_user_id uuid not null,
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and length(detail::text) <= 800),
  at timestamptz not null default clock_timestamp()
);
create index fac_events_entity_idx on public.fac_events (tenant_id, entity_kind, entity_id, seq);

create table public.fac_compliance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, location_id uuid,
  kind text not null check (kind in ('fire_noc', 'electrical_safety', 'lift_certificate', 'structural_audit', 'water_quality', 'pest_control', 'building_licence', 'boiler_pressure', 'other')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  authority text check (authority is null or char_length(authority) <= 160),
  issued_on date, expires_on date not null,
  reminder_days integer not null default 30 check (reminder_days between 0 and 365),
  last_reminded_on date,
  status text not null default 'active' check (status in ('active', 'revoked')),
  document_ref text check (document_ref is null or document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id)
);
create index fac_compliance_exp_idx on public.fac_compliance (tenant_id, expires_on) where status = 'active';

create table public.fac_parts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  wo_id uuid not null, item_id uuid not null, location_id uuid not null,
  qty_requested numeric(12,2) not null check (qty_requested > 0),
  qty_issued numeric(12,2) not null default 0 check (qty_issued >= 0),
  qty_returned numeric(12,2) not null default 0 check (qty_returned >= 0 and qty_returned <= qty_issued),
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'issued', 'cancelled')),
  unit_cost_paise bigint not null default 0 check (unit_cost_paise >= 0),
  note text check (note is null or char_length(note) <= 300),
  requested_by uuid not null, decided_by uuid, decided_at timestamptz, issued_by uuid, issued_at timestamptz,
  txn_id uuid,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, wo_id) references public.fac_work_orders (tenant_id, id),
  foreign key (tenant_id, item_id) references public.inventory_items (tenant_id, id),
  foreign key (tenant_id, location_id) references public.inventory_locations (tenant_id, id)
);
create index fac_parts_wo_idx on public.fac_parts (tenant_id, wo_id);

create table public.fac_costs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  wo_id uuid not null,
  category text not null,
  kind text not null check (kind in ('labour', 'parts', 'vendor', 'other')),
  amount_paise bigint not null check (amount_paise >= 0),
  vendor_id uuid, part_id uuid,
  description text check (description is null or char_length(description) <= 300),
  invoice_ref text check (invoice_ref is null or char_length(invoice_ref) <= 60),
  document_ref text check (document_ref is null or document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  cost_date date not null default current_date,
  status text not null default 'recorded' check (status in ('recorded', 'approved', 'rejected', 'posted', 'void')),
  over_budget boolean not null default false,
  recorded_by uuid not null, approved_by uuid, approved_at timestamptz, decision_note text,
  journal_entry_id uuid, posted_by uuid, posted_at timestamptz,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, wo_id) references public.fac_work_orders (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id)
);
create index fac_costs_wo_idx on public.fac_costs (tenant_id, wo_id);
create index fac_costs_status_idx on public.fac_costs (tenant_id, campus_id, status);

create table public.fac_budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  year_label text not null check (year_label ~ '^[0-9]{4}-[0-9]{2}$'),
  starts_on date not null, ends_on date not null,
  category text not null check (category in ('electrical', 'plumbing', 'civil', 'hvac', 'it_av', 'furniture', 'cleaning', 'safety', 'grounds', 'other')),
  amount_paise bigint not null check (amount_paise >= 0),
  created_by uuid not null, updated_at timestamptz not null default now(),
  check (ends_on > starts_on),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create unique index fac_budgets_uq on public.fac_budgets (tenant_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), year_label, category);

create table public.fac_downtime (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, location_id uuid, asset_id uuid, wo_id uuid,
  impact text not null default 'unavailable' check (impact in ('unavailable', 'degraded')),
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  started_at timestamptz not null default now(), ended_at timestamptz,
  opened_by uuid not null, closed_by uuid,
  check (location_id is not null or asset_id is not null),
  check (ended_at is null or ended_at >= started_at),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, wo_id) references public.fac_work_orders (tenant_id, id)
);
create index fac_downtime_open_idx on public.fac_downtime (tenant_id, campus_id) where ended_at is null;
create index fac_downtime_loc_idx on public.fac_downtime (tenant_id, location_id, started_at desc);
create unique index fac_downtime_wo_uq on public.fac_downtime (tenant_id, wo_id) where wo_id is not null and ended_at is null;

create table public.fac_service_contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, vendor_id uuid not null, asset_id uuid, location_id uuid,
  kind text not null check (kind in ('amc', 'warranty', 'service')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  starts_on date not null, ends_on date not null,
  cost_paise bigint not null default 0 check (cost_paise >= 0),
  reminder_days integer not null default 30 check (reminder_days between 0 and 365),
  last_reminded_on date,
  document_ref text check (document_ref is null or document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  status text not null default 'active' check (status in ('active', 'ended')),
  created_by uuid not null, created_at timestamptz not null default now(),
  check (ends_on >= starts_on), check (asset_id is not null or location_id is not null),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id),
  foreign key (tenant_id, asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id)
);
create index fac_contracts_end_idx on public.fac_service_contracts (tenant_id, ends_on) where status = 'active';

create table public.fac_service_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid, wo_id uuid not null, vendor_id uuid not null, contract_id uuid, asset_id uuid,
  visit_on date not null default current_date,
  summary text not null check (char_length(btrim(summary)) between 3 and 1000),
  warranty_claim boolean not null default false,
  under_cover boolean not null default false,
  cost_paise bigint not null default 0 check (cost_paise >= 0),
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, wo_id, vendor_id),
  foreign key (tenant_id, wo_id) references public.fac_work_orders (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id),
  foreign key (tenant_id, contract_id) references public.fac_service_contracts (tenant_id, id)
);

create table public.fac_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid,
  entity_kind text not null check (entity_kind in ('work_order', 'inspection', 'contract', 'compliance', 'request', 'location')),
  entity_id uuid not null,
  doc_kind text not null check (doc_kind in ('inspection_report', 'warranty', 'invoice', 'photo', 'certificate', 'service_report', 'other')),
  label text check (label is null or char_length(label) <= 120),
  document_ref text not null check (document_ref ~ '^m25:doc:[0-9a-f-]{36}$'),
  status text not null default 'active' check (status in ('active', 'removed')),
  created_by uuid not null, created_at timestamptz not null default now(), removed_by uuid, removed_at timestamptz
);
create unique index fac_documents_uq on public.fac_documents (tenant_id, entity_kind, entity_id, document_ref) where status = 'active';

create table public.fac_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  run_date date not null, summary jsonb not null default '{}'::jsonb, run_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, run_date)
);

-- ===========================================================================
-- 2. Locked: forced row level security, no client grant, the record of what happened cannot be edited
-- ===========================================================================
alter table public.fac_settings enable row level security; alter table public.fac_settings force row level security;
alter table public.fac_teams enable row level security; alter table public.fac_teams force row level security;
alter table public.fac_staff enable row level security; alter table public.fac_staff force row level security;
alter table public.fac_vendor_users enable row level security; alter table public.fac_vendor_users force row level security;
alter table public.fac_locations enable row level security; alter table public.fac_locations force row level security;
alter table public.fac_requests enable row level security; alter table public.fac_requests force row level security;
alter table public.fac_checklists enable row level security; alter table public.fac_checklists force row level security;
alter table public.fac_schedules enable row level security; alter table public.fac_schedules force row level security;
alter table public.fac_inspections enable row level security; alter table public.fac_inspections force row level security;
alter table public.fac_work_orders enable row level security; alter table public.fac_work_orders force row level security;
alter table public.fac_events enable row level security; alter table public.fac_events force row level security;
alter table public.fac_compliance enable row level security; alter table public.fac_compliance force row level security;
alter table public.fac_parts enable row level security; alter table public.fac_parts force row level security;
alter table public.fac_costs enable row level security; alter table public.fac_costs force row level security;
alter table public.fac_budgets enable row level security; alter table public.fac_budgets force row level security;
alter table public.fac_downtime enable row level security; alter table public.fac_downtime force row level security;
alter table public.fac_service_contracts enable row level security; alter table public.fac_service_contracts force row level security;
alter table public.fac_service_records enable row level security; alter table public.fac_service_records force row level security;
alter table public.fac_documents enable row level security; alter table public.fac_documents force row level security;
alter table public.fac_runs enable row level security; alter table public.fac_runs force row level security;
revoke all on public.fac_settings, public.fac_teams, public.fac_staff, public.fac_vendor_users, public.fac_locations, public.fac_requests, public.fac_checklists, public.fac_schedules, public.fac_inspections, public.fac_work_orders, public.fac_events, public.fac_compliance, public.fac_parts, public.fac_costs, public.fac_budgets, public.fac_downtime, public.fac_service_contracts, public.fac_service_records, public.fac_documents, public.fac_runs from public, anon, authenticated, service_role;
grant select on public.fac_settings, public.fac_teams, public.fac_staff, public.fac_vendor_users, public.fac_locations, public.fac_requests, public.fac_checklists, public.fac_schedules, public.fac_inspections, public.fac_work_orders, public.fac_events, public.fac_compliance, public.fac_parts, public.fac_costs, public.fac_budgets, public.fac_downtime, public.fac_service_contracts, public.fac_service_records, public.fac_documents, public.fac_runs to service_role;

create function private.fac_append_only() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'facilities history is append-only' using errcode = 'P0414'; end $$;
revoke all on function private.fac_append_only() from public, anon, authenticated;
create trigger fac_events_immutable before update or delete on public.fac_events for each row execute function private.fac_append_only();
create trigger fac_events_no_truncate before truncate on public.fac_events for each statement execute function private.fac_append_only();

-- ===========================================================================
-- 3. Helpers (private)
-- ===========================================================================
create function private.fac_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function private.fac_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.fac_is_lead(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.fac_role(p_tenant, p_user) in ('super_admin', 'principal'), false)
$$;
-- A contractor's login is for their assigned work orders only: someone with a vendor login, no facility role and no principal role is not "staff" for any other facilities screen.
create function private.fac_is_contractor_only(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fac_vendor_users v where v.tenant_id = p_tenant and v.user_id = p_user and v.active) and not private.fac_is_lead(p_tenant, p_user)
     and not exists (select 1 from public.fac_staff s where s.tenant_id = p_tenant and s.user_id = p_user and s.active)
$$;
create function private.fac_is_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.fac_role(p_tenant, p_user) not in ('parent', 'student'), false) and not private.fac_is_contractor_only(p_tenant, p_user)
$$;
create function private.fac_campus_ok(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.campus_allows_user(p_tenant, p_user, p_campus)
$$;
-- A facility role held at this campus (a role with no campus covers every campus the person's M28 scope allows).
create function private.fac_has(p_tenant uuid, p_user uuid, p_role text, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.fac_role(p_tenant, p_user) is not null and exists (select 1 from public.fac_staff s where s.tenant_id = p_tenant and s.user_id = p_user and s.role = p_role and s.active
            and (s.campus_id is null or p_campus is null or s.campus_id = p_campus)) and private.fac_campus_ok(p_tenant, p_user, p_campus)
$$;
create function private.fac_has_any(p_tenant uuid, p_user uuid, p_role text) returns boolean language sql stable security definer set search_path = '' as $$
  select private.fac_role(p_tenant, p_user) is not null and exists (select 1 from public.fac_staff s where s.tenant_id = p_tenant and s.user_id = p_user and s.role = p_role and s.active)
$$;
create function private.fac_is_manager(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select (private.fac_is_lead(p_tenant, p_user) and private.fac_campus_ok(p_tenant, p_user, p_campus)) or private.fac_has(p_tenant, p_user, 'manager', p_campus)
$$;
create function private.fac_manager_anywhere(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.fac_is_lead(p_tenant, p_user) or private.fac_has_any(p_tenant, p_user, 'manager')
$$;
create function private.fac_vendors_of(p_tenant uuid, p_user uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(v.vendor_id), '{}') from public.fac_vendor_users v join public.vendors x on x.tenant_id = v.tenant_id and x.id = v.vendor_id
   where v.tenant_id = p_tenant and v.user_id = p_user and v.active and x.status = 'active' and private.fac_role(p_tenant, p_user) is not null
$$;
create function private.fac_threshold(p_tenant uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select approval_threshold_paise from public.fac_settings where tenant_id = p_tenant), 1000000)
$$;

create function private.fac_audit(p_tenant uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_campus uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  select private.library_audit(p_tenant, p_actor, coalesce(private.fac_role(p_tenant, p_actor), 'unknown'), p_action, p_type, p_id::text, coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('campus_id', p_campus))
$$;
create function private.fac_event(p_tenant uuid, p_campus uuid, p_kind text, p_id uuid, p_event text, p_actor uuid, p_detail jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.fac_events (tenant_id, campus_id, entity_kind, entity_id, kind, actor_user_id, detail) values (p_tenant, p_campus, p_kind, p_id, p_event, p_actor, coalesce(p_detail, '{}'::jsonb))
$$;
create function private.fac_next_no(p_tenant uuid, p_prefix text, p_table text, p_col text) returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_n integer; v_day text := to_char(private.fac_today(), 'YYYYMMDD');
begin
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || ':' || p_prefix || v_day, 23));
  execute format('select count(*) + 1 from public.%I where tenant_id = $1 and %I like $2', p_table, p_col) into v_n using p_tenant, p_prefix || '/' || v_day || '/%';
  return p_prefix || '/' || v_day || '/' || lpad(v_n::text, 3, '0');
end $$;

-- Tell the principals and the facility people who can act on this campus.
create function private.fac_notify_roles(p_tenant uuid, p_campus uuid, p_roles text[], p_title text, p_body text, p_url text default null, p_except uuid default null) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  for r in select distinct u.user_id from (
      select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('principal', 'super_admin')
      union select s.user_id from public.fac_staff s where s.tenant_id = p_tenant and s.active and s.role = any (p_roles) and (s.campus_id is null or p_campus is null or s.campus_id = p_campus)) u loop
    if r.user_id is distinct from p_except and private.fac_campus_ok(p_tenant, r.user_id, p_campus) then perform private.notify(p_tenant, r.user_id, 'system', p_title, p_body, p_url); v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
create function private.fac_notify_user(p_tenant uuid, p_user uuid, p_title text, p_body text, p_url text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin if p_user is not null and private.fac_role(p_tenant, p_user) is not null then perform private.notify(p_tenant, p_user, 'system', p_title, p_body, p_url); end if; end $$;

-- Read a location and make sure it exists, is on a campus the person may act on, and (when given) matches the campus. Out of scope is "not found".
create function private.fac_loc_campus(p_tenant uuid, p_user uuid, p_location uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare l public.fac_locations%rowtype;
begin
  select * into l from public.fac_locations x where x.tenant_id = p_tenant and x.id = p_location;
  if not found or not private.fac_campus_ok(p_tenant, p_user, l.campus_id) then raise exception 'location not found' using errcode = 'P0404'; end if;
  return l.campus_id;
end $$;
create function private.fac_asset_campus(p_tenant uuid, p_user uuid, p_asset uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_c uuid; v_found boolean;
begin
  select true, a.campus_id into v_found, v_c from public.fixed_assets a where a.tenant_id = p_tenant and a.id = p_asset;
  if v_found is not true or not private.fac_campus_ok(p_tenant, p_user, v_c) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  return v_c;
end $$;
-- The campus a request or work order belongs to: the location's, else the asset's. A location and an asset together must agree.
create function private.fac_target_campus(p_tenant uuid, p_user uuid, p_location uuid, p_asset uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_l uuid; v_a uuid;
begin
  if p_location is null and p_asset is null then raise exception 'a location or an asset is required' using errcode = '22023'; end if;
  if p_location is not null then v_l := private.fac_loc_campus(p_tenant, p_user, p_location); end if;
  if p_asset is not null then v_a := private.fac_asset_campus(p_tenant, p_user, p_asset); end if;
  if p_location is not null and p_asset is not null and v_l is distinct from v_a then raise exception 'the asset and the location are on different campuses' using errcode = '22023'; end if;
  return case when p_location is not null then v_l else v_a end;
end $$;

-- How a person relates to a work order: full (principal or manager of its campus), work (assigned technician or their team), contractor (the assigned vendor), own (they asked for it), none.
create function private.fac_wo_access(p_tenant uuid, p_user uuid, w public.fac_work_orders) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if private.fac_role(p_tenant, p_user) is null then return 'none'; end if;
  if w.vendor_id is not null and w.vendor_id = any (private.fac_vendors_of(p_tenant, p_user)) and w.status not in ('pending_approval', 'cancelled', 'rejected') then return 'contractor'; end if;
  if not private.fac_campus_ok(p_tenant, p_user, w.campus_id) then return 'none'; end if;
  if private.fac_is_manager(p_tenant, p_user, w.campus_id) then return 'full'; end if;
  if w.assigned_user_id = p_user or (w.assigned_team_id is not null and exists (select 1 from public.fac_staff s where s.tenant_id = p_tenant and s.user_id = p_user and s.active and s.team_id = w.assigned_team_id))
     or (w.assigned_user_id is null and w.assigned_team_id is null and private.fac_has(p_tenant, p_user, 'technician', w.campus_id) and w.status in ('approved', 'assigned')) then return 'work'; end if;
  if w.request_id is not null and exists (select 1 from public.fac_requests r where r.tenant_id = p_tenant and r.id = w.request_id and r.requested_by = p_user) then return 'own'; end if;
  if w.created_by = p_user then return 'own'; end if;
  return 'none';
end $$;

-- ===========================================================================
-- 4. People: facility roles, teams, contractor logins, settings
-- ===========================================================================
create function public.facility_settings_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  if p is not null and p <> '{}'::jsonb then
    if not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    begin
      insert into public.fac_settings (tenant_id, approval_threshold_paise, updated_by) values (p_tenant_id, (p->>'approval_threshold_paise')::bigint, p_actor_id)
      on conflict (tenant_id) do update set approval_threshold_paise = excluded.approval_threshold_paise, updated_by = p_actor_id, updated_at = now();
    exception when check_violation or invalid_text_representation or not_null_violation then raise exception 'invalid settings' using errcode = '22023'; end;
    perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.settings.saved', 'fac_settings', p_tenant_id, null, jsonb_build_object('threshold', p->>'approval_threshold_paise'));
  end if;
  return jsonb_build_object('approval_threshold_paise', private.fac_threshold(p_tenant_id));
end $$;

create function public.facility_staff_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid := nullif(p->>'user_id', '')::uuid; v_role text := p->>'role'; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_team uuid := nullif(p->>'team_id', '')::uuid; v_action text := coalesce(p->>'action', 'grant'); s public.fac_staff%rowtype;
begin
  if not private.fac_is_lead(p_tenant_id, p_actor_id) or not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_user is null or v_role not in ('manager', 'technician', 'inspector') or v_action not in ('grant', 'revoke') then raise exception 'user_id, role and action are required' using errcode = '22023'; end if;
  if private.fac_role(p_tenant_id, v_user) is null or private.fac_role(p_tenant_id, v_user) in ('parent', 'student') then raise exception 'the person must be an active member of the school staff' using errcode = '22023'; end if;
  if v_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if v_team is not null and not exists (select 1 from public.fac_teams t where t.tenant_id = p_tenant_id and t.id = v_team and t.active) then raise exception 'team not found' using errcode = 'P0404'; end if;
  if v_action = 'grant' then
    begin
      insert into public.fac_staff (tenant_id, user_id, role, campus_id, team_id, skills, granted_by) values (p_tenant_id, v_user, v_role, v_campus, v_team, coalesce(array(select jsonb_array_elements_text(p->'skills')), '{}'), p_actor_id) on conflict do nothing returning * into s;
    exception when check_violation then raise exception 'invalid skills' using errcode = '22023'; end;
    if s.id is null then
      update public.fac_staff x set team_id = coalesce(v_team, x.team_id), skills = case when p ? 'skills' then coalesce(array(select jsonb_array_elements_text(p->'skills')), '{}') else x.skills end
       where x.tenant_id = p_tenant_id and x.user_id = v_user and x.role = v_role and x.active and coalesce(x.campus_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_campus, '00000000-0000-0000-0000-000000000000'::uuid) returning * into s;
    end if;
  else
    update public.fac_staff set active = false, revoked_at = now() where tenant_id = p_tenant_id and user_id = v_user and role = v_role and active and coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(v_campus, '00000000-0000-0000-0000-000000000000'::uuid) returning * into s;
    if s.id is null then raise exception 'role not found' using errcode = 'P0404'; end if;
  end if;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.staff.' || v_action, 'fac_staff', s.id, v_campus, jsonb_build_object('role', v_role, 'user_id', v_user));
  return jsonb_build_object('id', s.id, 'user_id', s.user_id, 'role', s.role, 'campus_id', s.campus_id, 'team_id', s.team_id, 'active', s.active);
end $$;

create function public.facility_staff_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_id', s.user_id, 'role', s.role, 'campus_id', s.campus_id, 'team_id', s.team_id, 'skills', s.skills,
        'name', (select sp.full_name from public.staff_profiles sp where sp.tenant_id = s.tenant_id and sp.user_id = s.user_id limit 1)) order by s.role, s.granted_at)
     from public.fac_staff s where s.tenant_id = p_tenant_id and s.active and private.fac_campus_ok(p_tenant_id, p_actor_id, s.campus_id)), '[]'::jsonb));
end $$;

create function public.facility_team_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := nullif(p->>'campus_id', '')::uuid; t public.fac_teams%rowtype; v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  begin
    if v_id is null then insert into public.fac_teams (tenant_id, campus_id, name, lead_user_id, created_by) values (p_tenant_id, v_campus, btrim(p->>'name'), nullif(p->>'lead_user_id', '')::uuid, p_actor_id) returning * into t;
    else update public.fac_teams set name = coalesce(btrim(p->>'name'), name), lead_user_id = case when p ? 'lead_user_id' then nullif(p->>'lead_user_id', '')::uuid else lead_user_id end, active = coalesce((p->>'active')::boolean, active)
          where tenant_id = p_tenant_id and id = v_id and campus_id is not distinct from v_campus returning * into t;
      if not found then raise exception 'team not found' using errcode = 'P0404'; end if;
    end if;
  exception when check_violation or not_null_violation then raise exception 'invalid team values' using errcode = '22023';
         when unique_violation then raise exception 'a team with that name already exists' using errcode = 'P0409'; end;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.team.saved', 'fac_teams', t.id, v_campus);
  return jsonb_build_object('id', t.id, 'name', t.name, 'campus_id', t.campus_id, 'active', t.active);
end $$;

create function public.facility_team_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'technician') or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'campus_id', t.campus_id, 'lead_user_id', t.lead_user_id,
       'members', (select count(*) from public.fac_staff s where s.tenant_id = t.tenant_id and s.team_id = t.id and s.active)) order by t.name)
     from public.fac_teams t where t.tenant_id = p_tenant_id and t.active and private.fac_campus_ok(p_tenant_id, p_actor_id, t.campus_id)), '[]'::jsonb));
end $$;

-- A contractor's login is tied to an M17 vendor. That is the only thing the login can see: the work assigned to that vendor.
create function public.facility_vendor_user_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_vendor uuid := nullif(p->>'vendor_id', '')::uuid; v_user uuid := nullif(p->>'user_id', '')::uuid; v_action text := coalesce(p->>'action', 'grant'); x public.fac_vendor_users%rowtype;
begin
  if not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_vendor is null or v_user is null or v_action not in ('grant', 'revoke') then raise exception 'vendor_id, user_id and action are required' using errcode = '22023'; end if;
  if not exists (select 1 from public.vendors v where v.tenant_id = p_tenant_id and v.id = v_vendor and v.status = 'active') then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  if private.fac_role(p_tenant_id, v_user) is null then raise exception 'the person needs an active login for this school' using errcode = '22023'; end if;
  if v_action = 'grant' then
    insert into public.fac_vendor_users (tenant_id, vendor_id, user_id, granted_by) values (p_tenant_id, v_vendor, v_user, p_actor_id)
    on conflict (tenant_id, vendor_id, user_id) do update set active = true returning * into x;
  else
    update public.fac_vendor_users set active = false where tenant_id = p_tenant_id and vendor_id = v_vendor and user_id = v_user returning * into x;
    if x.id is null then raise exception 'contractor login not found' using errcode = 'P0404'; end if;
  end if;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.contractor.' || v_action, 'fac_vendor_users', x.id, null, jsonb_build_object('vendor_id', v_vendor, 'user_id', v_user));
  return jsonb_build_object('id', x.id, 'vendor_id', x.vendor_id, 'user_id', x.user_id, 'active', x.active);
end $$;

create function public.facility_vendor_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'vendor_code', v.vendor_code, 'name', v.name, 'status', v.status, 'is_approved', v.is_approved,
      'open_work_orders', (select count(*) from public.fac_work_orders w where w.tenant_id = v.tenant_id and w.vendor_id = v.id and w.status in ('approved', 'assigned', 'in_progress', 'on_hold')),
      'active_contracts', (select count(*) from public.fac_service_contracts c where c.tenant_id = v.tenant_id and c.vendor_id = v.id and c.status = 'active' and c.ends_on >= private.fac_today()),
      'logins', (select count(*) from public.fac_vendor_users u where u.tenant_id = v.tenant_id and u.vendor_id = v.id and u.active)) order by v.name)
     from public.vendors v where v.tenant_id = p_tenant_id), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 5. Locations (buildings, floors, rooms, areas), condition, equipment and contracts
-- ===========================================================================
create function private.fac_loc_json(l public.fac_locations) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'campus_id', l.campus_id, 'parent_id', l.parent_id, 'kind', l.kind, 'code', l.code, 'name', l.name, 'floor_no', l.floor_no, 'capacity', l.capacity, 'use_type', l.use_type,
    'safety_critical', l.safety_critical, 'status', l.status, 'condition', l.condition, 'version', l.version)
$$;

create function public.facility_location_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare l public.fac_locations%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_parent uuid := nullif(p->>'parent_id', '')::uuid; v_kind text := p->>'kind'; par public.fac_locations%rowtype;
begin
  if v_id is not null then
    select * into l from public.fac_locations x where x.tenant_id = p_tenant_id and x.id = v_id for update;
    if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, l.campus_id) then raise exception 'location not found' using errcode = 'P0404'; end if;
    if not private.fac_is_manager(p_tenant_id, p_actor_id, l.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    if p_expected_version is not null and l.version <> p_expected_version then raise exception 'the location was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
    begin
      update public.fac_locations set name = coalesce(btrim(p->>'name'), name), capacity = case when p ? 'capacity' then (p->>'capacity')::integer else capacity end, use_type = case when p ? 'use_type' then p->>'use_type' else use_type end,
        safety_critical = coalesce((p->>'safety_critical')::boolean, safety_critical), status = coalesce(p->>'status', status), floor_no = case when p ? 'floor_no' then (p->>'floor_no')::integer else floor_no end, version = version + 1, updated_at = now()
       where id = l.id returning * into l;
    exception when check_violation or invalid_text_representation then raise exception 'invalid location values' using errcode = '22023'; end;
    perform private.fac_event(p_tenant_id, l.campus_id, 'location', l.id, 'updated', p_actor_id, jsonb_build_object('status', l.status));
  else
    if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    if v_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_campus and c.status <> 'closed') then raise exception 'campus not found' using errcode = 'P0404'; end if;
    if v_kind = 'building' and v_parent is not null then raise exception 'a building has no parent' using errcode = '22023'; end if;
    if v_kind in ('floor', 'room') and v_parent is null then raise exception 'a % needs a parent', v_kind using errcode = '22023'; end if;
    if v_parent is not null then
      select * into par from public.fac_locations x where x.tenant_id = p_tenant_id and x.id = v_parent;
      if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, par.campus_id) then raise exception 'parent location not found' using errcode = 'P0404'; end if;
      if par.campus_id is distinct from v_campus then raise exception 'a location must be on the same campus as its parent' using errcode = '22023'; end if;
      if (v_kind = 'floor' and par.kind <> 'building') or (v_kind = 'room' and par.kind not in ('floor', 'building', 'area')) or par.kind in ('room') then raise exception 'a % cannot sit under a %', v_kind, par.kind using errcode = '22023'; end if;
    end if;
    begin
      insert into public.fac_locations (tenant_id, campus_id, parent_id, kind, code, name, floor_no, capacity, use_type, safety_critical, created_by)
      values (p_tenant_id, v_campus, v_parent, v_kind, p->>'code', btrim(p->>'name'), (p->>'floor_no')::integer, (p->>'capacity')::integer, p->>'use_type', coalesce((p->>'safety_critical')::boolean, false), p_actor_id) returning * into l;
    exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid location values' using errcode = '22023';
           when unique_violation then raise exception 'that location code is already used on this campus' using errcode = 'P0409'; end;
    perform private.fac_event(p_tenant_id, l.campus_id, 'location', l.id, 'created', p_actor_id, jsonb_build_object('kind', l.kind, 'code', l.code));
  end if;
  perform private.fac_audit(p_tenant_id, p_actor_id, case when v_id is null then 'facilities.location.created' else 'facilities.location.updated' end, 'fac_locations', l.id, l.campus_id, jsonb_build_object('kind', l.kind));
  return private.fac_loc_json(l);
end $$;

create function public.facility_location_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 200), 1000); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_loc_json(l) order by l.campus_id nulls first, l.kind, l.code) from (
    select * from public.fac_locations x where x.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) and (p->>'campus_id' is null or x.campus_id = (p->>'campus_id')::uuid)
       and (p->>'parent_id' is null or x.parent_id = (p->>'parent_id')::uuid) and (p->>'kind' is null or x.kind = p->>'kind') and (p->>'condition' is null or x.condition = p->>'condition') order by x.campus_id nulls first, x.kind, x.code limit v_limit offset v_offset) l), '[]'::jsonb));
end $$;

create function public.facility_location_get_v1(p_tenant_id uuid, p_actor_id uuid, p_location_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.fac_locations%rowtype; v_mgr boolean;
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  select * into l from public.fac_locations x where x.tenant_id = p_tenant_id and x.id = p_location_id;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, l.campus_id) then raise exception 'location not found' using errcode = 'P0404'; end if;
  v_mgr := private.fac_is_manager(p_tenant_id, p_actor_id, l.campus_id);
  return private.fac_loc_json(l) || jsonb_build_object('children', coalesce((select jsonb_agg(private.fac_loc_json(c) order by c.code) from public.fac_locations c where c.tenant_id = p_tenant_id and c.parent_id = l.id), '[]'::jsonb),
    'open_downtime', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'impact', d.impact, 'reason', d.reason, 'started_at', d.started_at)) from public.fac_downtime d where d.tenant_id = p_tenant_id and d.location_id = l.id and d.ended_at is null), '[]'::jsonb),
    'open_work_orders', case when v_mgr then (select count(*) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.location_id = l.id and w.status in ('pending_approval', 'approved', 'assigned', 'in_progress', 'on_hold')) end,
    'compliance', case when v_mgr then coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'expires_on', c.expires_on, 'status', c.status) order by c.expires_on) from public.fac_compliance c where c.tenant_id = p_tenant_id and c.location_id = l.id), '[]'::jsonb) end,
    'history', case when v_mgr then coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'actor_user_id', e.actor_user_id, 'detail', e.detail, 'at', e.at) order by e.seq desc) from (select * from public.fac_events x where x.tenant_id = p_tenant_id and x.entity_kind = 'location' and x.entity_id = l.id order by x.seq desc limit 30) e), '[]'::jsonb) end);
end $$;

create function public.facility_condition_set_v1(p_tenant_id uuid, p_actor_id uuid, p_location_id uuid, p_condition text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare l public.fac_locations%rowtype;
begin
  select * into l from public.fac_locations x where x.tenant_id = p_tenant_id and x.id = p_location_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, l.campus_id) then raise exception 'location not found' using errcode = 'P0404'; end if;
  if not (private.fac_is_manager(p_tenant_id, p_actor_id, l.campus_id) or private.fac_has(p_tenant_id, p_actor_id, 'inspector', l.campus_id)) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p_condition not in ('good', 'fair', 'poor', 'unsafe') then raise exception 'invalid condition' using errcode = '22023'; end if;
  if p_condition = l.condition then return private.fac_loc_json(l) || jsonb_build_object('replay', true); end if;
  update public.fac_locations set condition = p_condition, version = version + 1, updated_at = now() where id = l.id returning * into l;
  perform private.fac_event(p_tenant_id, l.campus_id, 'location', l.id, 'condition_changed', p_actor_id, jsonb_build_object('condition', p_condition, 'note', left(p_note, 200)));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.location.condition', 'fac_locations', l.id, l.campus_id, jsonb_build_object('condition', p_condition));
  if p_condition = 'unsafe' then perform private.fac_notify_roles(p_tenant_id, l.campus_id, array['manager'], 'Location marked unsafe', l.name || ' (' || l.code || ') was marked unsafe.', '/portal/facilities/locations/' || l.id); end if;
  return private.fac_loc_json(l) || jsonb_build_object('replay', false);
end $$;

-- Equipment is M17's register. This is the maintenance view of it: condition, warranty and AMC dates, and the work currently open against each item.
create function public.facility_asset_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 100), 500); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'technician') or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select a.id, a.asset_tag, a.name, a.category, a.brand_model, a.campus_id, a.location_label, a.condition, a.status, a.warranty_expires_on, a.amc_expires_on,
           (a.warranty_expires_on - private.fac_today()) as warranty_days_left, (a.amc_expires_on - private.fac_today()) as amc_days_left,
           (select count(*) from public.fac_work_orders w where w.tenant_id = a.tenant_id and w.asset_id = a.id and w.status in ('pending_approval', 'approved', 'assigned', 'in_progress', 'on_hold')) as open_work_orders,
           exists (select 1 from public.fac_downtime d where d.tenant_id = a.tenant_id and d.asset_id = a.id and d.ended_at is null) as down
      from public.fixed_assets a where a.tenant_id = p_tenant_id and a.status <> 'disposed' and private.fac_campus_ok(p_tenant_id, p_actor_id, a.campus_id)
       and (p->>'campus_id' is null or a.campus_id = (p->>'campus_id')::uuid) and (p->>'condition' is null or a.condition = p->>'condition')
       and (p->>'warranty_expiring_days' is null or a.warranty_expires_on between private.fac_today() and private.fac_today() + (p->>'warranty_expiring_days')::integer)
       and (p->>'q' is null or a.name ilike '%' || (p->>'q') || '%' or a.asset_tag ilike '%' || (p->>'q') || '%')
     order by a.asset_tag limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.facility_contract_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_service_contracts%rowtype; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_campus uuid; v_id uuid := nullif(p->>'id', '')::uuid; v_vendor uuid := nullif(p->>'vendor_id', '')::uuid; v_ref text := nullif(p->>'document_ref', '');
begin
  if v_id is not null then
    select * into c from public.fac_service_contracts x where x.tenant_id = p_tenant_id and x.id = v_id for update;
    if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'contract not found' using errcode = 'P0404'; end if;
    if not private.fac_is_manager(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    update public.fac_service_contracts set status = coalesce(p->>'status', status), ends_on = coalesce((p->>'ends_on')::date, ends_on), cost_paise = coalesce((p->>'cost_paise')::bigint, cost_paise) where id = c.id returning * into c;
  else
    v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
    if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    if not exists (select 1 from public.vendors v where v.tenant_id = p_tenant_id and v.id = v_vendor and v.status = 'active') then raise exception 'vendor not found' using errcode = 'P0404'; end if;
    if v_ref is not null and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id::text = substring(v_ref from 9) and d.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
    begin
      insert into public.fac_service_contracts (tenant_id, campus_id, vendor_id, asset_id, location_id, kind, title, starts_on, ends_on, cost_paise, reminder_days, document_ref, created_by)
      values (p_tenant_id, v_campus, v_vendor, v_asset, v_loc, p->>'kind', btrim(p->>'title'), (p->>'starts_on')::date, (p->>'ends_on')::date, coalesce((p->>'cost_paise')::bigint, 0), coalesce((p->>'reminder_days')::integer, 30), v_ref, p_actor_id) returning * into c;
    exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid contract values' using errcode = '22023'; end;
  end if;
  perform private.fac_event(p_tenant_id, c.campus_id, 'contract', c.id, case when v_id is null then 'created' else 'updated' end, p_actor_id, jsonb_build_object('kind', c.kind, 'ends_on', c.ends_on));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.contract.saved', 'fac_service_contracts', c.id, c.campus_id, jsonb_build_object('kind', c.kind));
  return jsonb_build_object('id', c.id, 'kind', c.kind, 'vendor_id', c.vendor_id, 'ends_on', c.ends_on, 'status', c.status);
end $$;

create function public.facility_contract_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'vendor_id', c.vendor_id, 'vendor', v.name, 'asset_id', c.asset_id, 'location_id', c.location_id, 'campus_id', c.campus_id,
       'starts_on', c.starts_on, 'ends_on', c.ends_on, 'days_left', c.ends_on - private.fac_today(), 'cost_paise', c.cost_paise, 'status', c.status, 'document_ref', c.document_ref) order by c.ends_on)
     from public.fac_service_contracts c join public.vendors v on v.tenant_id = c.tenant_id and v.id = c.vendor_id
     where c.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (p->>'status' is null or c.status = p->>'status')
       and (p->>'expiring_days' is null or c.ends_on <= private.fac_today() + (p->>'expiring_days')::integer)), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 6. Maintenance requests
-- ===========================================================================
create function private.fac_req_json(r public.fac_requests) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'request_no', r.request_no, 'campus_id', r.campus_id, 'location_id', r.location_id, 'asset_id', r.asset_id, 'category', r.category, 'priority', r.priority, 'title', r.title, 'description', r.description,
    'safety_risk', r.safety_risk, 'status', r.status, 'requested_by', r.requested_by, 'desk_ticket_id', r.desk_ticket_id, 'incident_ref', r.incident_ref, 'decision_note', r.decision_note, 'work_order_id', r.work_order_id, 'created_at', r.created_at)
$$;

create function public.facility_request_submit_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.fac_requests%rowtype; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_campus uuid; v_key text := p->>'idempotency_key'; v_pri text; v_safety boolean := coalesce((p->>'safety_risk')::boolean, false);
        v_desk uuid := nullif(p->>'desk_ticket_id', '')::uuid; v_inc text := nullif(p->>'incident_ref', '');
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':freq:' || v_key, 23));
  select * into r from public.fac_requests x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if r.requested_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return private.fac_req_json(r) || jsonb_build_object('replay', true);
  end if;
  v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
  if v_desk is not null and not exists (select 1 from public.feedback_tickets t where t.tenant_id = p_tenant_id and t.id = v_desk) then raise exception 'service-desk ticket not found' using errcode = 'P0404'; end if;
  if v_inc is not null and not exists (select 1 from public.med_incidents i where i.tenant_id = p_tenant_id and i.id::text = substring(v_inc from 12)) then raise exception 'incident not found' using errcode = 'P0404'; end if;
  v_pri := case when v_safety and coalesce(p->>'priority', 'normal') in ('low', 'normal') then 'high' else coalesce(p->>'priority', 'normal') end;
  begin
    insert into public.fac_requests (tenant_id, request_no, campus_id, location_id, asset_id, category, priority, title, description, safety_risk, requested_by, desk_ticket_id, incident_ref, idempotency_key)
    values (p_tenant_id, private.fac_next_no(p_tenant_id, 'MR', 'fac_requests', 'request_no'), v_campus, v_loc, v_asset, p->>'category', v_pri, btrim(p->>'title'), p->>'description', v_safety, p_actor_id, v_desk, v_inc, v_key) returning * into r;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid request values' using errcode = '22023'; end;
  perform private.fac_event(p_tenant_id, v_campus, 'request', r.id, 'submitted', p_actor_id, jsonb_build_object('priority', r.priority, 'safety_risk', r.safety_risk));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.request.submitted', 'fac_requests', r.id, v_campus, jsonb_build_object('category', r.category, 'priority', r.priority));
  perform private.fac_notify_roles(p_tenant_id, v_campus, array['manager'], case when v_safety then 'Safety-related maintenance request' else 'New maintenance request' end, r.request_no || ': ' || r.title, '/portal/facilities/requests/' || r.id, p_actor_id);
  return private.fac_req_json(r) || jsonb_build_object('replay', false);
end $$;

create function public.facility_request_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_mgr boolean;
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  v_mgr := private.fac_manager_anywhere(p_tenant_id, p_actor_id);
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_req_json(r) order by r.created_at desc) from (
    select * from public.fac_requests x where x.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id)
       and ((v_mgr and private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id)) or x.requested_by = p_actor_id)
       and (p->>'status' is null or x.status = p->>'status') and (p->>'campus_id' is null or x.campus_id = (p->>'campus_id')::uuid) and (p->>'priority' is null or x.priority = p->>'priority')
       and (coalesce((p->>'mine')::boolean, false) is false or x.requested_by = p_actor_id)
     order by x.created_at desc limit v_limit offset v_offset) r), '[]'::jsonb));
end $$;

create function public.facility_request_get_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.fac_requests%rowtype;
begin
  select * into r from public.fac_requests x where x.tenant_id = p_tenant_id and x.id = p_request_id;
  if not found or private.fac_role(p_tenant_id, p_actor_id) is null or not private.fac_campus_ok(p_tenant_id, p_actor_id, r.campus_id)
     or not (r.requested_by = p_actor_id or private.fac_is_manager(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'request not found' using errcode = 'P0404'; end if;
  return private.fac_req_json(r) || jsonb_build_object('events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'actor_user_id', e.actor_user_id, 'at', e.at) order by e.seq) from public.fac_events e where e.tenant_id = p_tenant_id and e.entity_kind = 'request' and e.entity_id = r.id), '[]'::jsonb),
    'work_order', (select jsonb_build_object('id', w.id, 'wo_no', w.wo_no, 'status', w.status, 'scheduled_for', w.scheduled_for, 'completed_at', w.completed_at) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.id = r.work_order_id));
end $$;

create function public.facility_request_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.fac_requests%rowtype; v_new text;
begin
  select * into r from public.fac_requests x where x.tenant_id = p_tenant_id and x.id = p_request_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, r.campus_id) then raise exception 'request not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, r.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  v_new := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' when 'duplicate' then 'duplicate' else null end;
  if v_new is null then raise exception 'decision must be approve, reject or duplicate' using errcode = '22023'; end if;
  if v_new <> 'approved' and (p_note is null or char_length(btrim(p_note)) < 5) then raise exception 'a reason is required' using errcode = '22023'; end if;
  if r.status = v_new then return private.fac_req_json(r) || jsonb_build_object('replay', true); end if;
  if r.status <> 'submitted' then raise exception 'the request was already %', r.status using errcode = 'P0409'; end if;
  update public.fac_requests set status = v_new, decided_by = p_actor_id, decided_at = now(), decision_note = left(btrim(p_note), 500), updated_at = now() where id = r.id returning * into r;
  perform private.fac_event(p_tenant_id, r.campus_id, 'request', r.id, v_new, p_actor_id);
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.request.' || v_new, 'fac_requests', r.id, r.campus_id);
  perform private.fac_notify_user(p_tenant_id, r.requested_by, 'Your maintenance request was ' || v_new, r.request_no || ': ' || r.title, '/portal/facilities/requests/' || r.id);
  return private.fac_req_json(r) || jsonb_build_object('replay', false);
end $$;

create function public.facility_request_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.fac_requests%rowtype;
begin
  select * into r from public.fac_requests x where x.tenant_id = p_tenant_id and x.id = p_request_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, r.campus_id) or not (r.requested_by = p_actor_id or private.fac_is_manager(p_tenant_id, p_actor_id, r.campus_id)) then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status = 'cancelled' then return private.fac_req_json(r) || jsonb_build_object('replay', true); end if;
  if r.status not in ('submitted', 'approved') then raise exception 'the request was already %', r.status using errcode = 'P0409'; end if;
  update public.fac_requests set status = 'cancelled', decision_note = left(p_note, 500), updated_at = now() where id = r.id returning * into r;
  perform private.fac_event(p_tenant_id, r.campus_id, 'request', r.id, 'cancelled', p_actor_id);
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.request.cancelled', 'fac_requests', r.id, r.campus_id);
  return private.fac_req_json(r) || jsonb_build_object('replay', false);
end $$;

-- ===========================================================================
-- 7. Work orders
-- ===========================================================================
create function private.fac_wo_json(w public.fac_work_orders, p_acc text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'wo_no', w.wo_no, 'title', w.title, 'status', w.status, 'priority', w.priority, 'kind', w.kind, 'category', w.category, 'campus_id', w.campus_id, 'scheduled_for', w.scheduled_for,
      'due_by', w.due_by, 'completed_at', w.completed_at, 'version', w.version, 'access', p_acc,
      'location_id', w.location_id, 'location', (select l.name from public.fac_locations l where l.tenant_id = w.tenant_id and l.id = w.location_id), 'asset_id', w.asset_id,
      'asset', (select a.name || ' (' || a.asset_tag || ')' from public.fixed_assets a where a.tenant_id = w.tenant_id and a.id = w.asset_id))
   || case when p_acc in ('full', 'work', 'contractor') then jsonb_build_object('description', w.description, 'started_at', w.started_at, 'completion_note', w.completion_note, 'safety_critical', w.safety_critical, 'emergency', w.emergency) else '{}'::jsonb end
   || case when p_acc in ('full', 'work') then jsonb_build_object('assigned_team_id', w.assigned_team_id, 'assigned_user_id', w.assigned_user_id, 'vendor_id', w.vendor_id, 'request_id', w.request_id, 'schedule_id', w.schedule_id, 'inspection_id', w.inspection_id, 'requires_approval', w.requires_approval) else '{}'::jsonb end
   || case when p_acc = 'full' then jsonb_build_object('estimated_cost_paise', w.estimated_cost_paise, 'created_by', w.created_by, 'approved_by', w.approved_by, 'approved_at', w.approved_at, 'approval_note', w.approval_note, 'closed_at', w.closed_at, 'closed_by', w.closed_by,
        'emergency_reviewed_by', w.emergency_reviewed_by, 'emergency_reviewed_at', w.emergency_reviewed_at) else '{}'::jsonb end
$$;

-- The one place a work order is written. Used by manual creation, emergencies, the preventive schedule and failed inspections, so every path gets the same numbering, history and audit.
create function private.fac_wo_insert(p_tenant uuid, p_actor uuid, p_campus uuid, p_location uuid, p_asset uuid, p_request uuid, p_schedule uuid, p_inspection uuid, p_kind text, p_category text, p_priority text, p_title text, p_desc text,
  p_safety boolean, p_est bigint, p_status text, p_key text, p_due timestamptz, p_scheduled date, p_sched_due date, p_team uuid, p_user uuid, p_vendor uuid, p_requires boolean) returns public.fac_work_orders
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype;
begin
  begin
    insert into public.fac_work_orders (tenant_id, wo_no, campus_id, location_id, asset_id, request_id, schedule_id, inspection_id, kind, category, priority, status, title, description, safety_critical, estimated_cost_paise, requires_approval, created_by,
      assigned_team_id, assigned_user_id, vendor_id, scheduled_for, due_by, schedule_due_on, emergency, idempotency_key)
    values (p_tenant, private.fac_next_no(p_tenant, 'WO', 'fac_work_orders', 'wo_no'), p_campus, p_location, p_asset, p_request, p_schedule, p_inspection, p_kind, p_category, p_priority, p_status, btrim(p_title), p_desc, p_safety, p_est, p_requires, p_actor,
      p_team, p_user, p_vendor, p_scheduled, p_due, p_sched_due, p_kind = 'emergency', p_key) returning * into w;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid work order values' using errcode = '22023'; end;
  perform private.fac_event(p_tenant, p_campus, 'work_order', w.id, 'created', p_actor, jsonb_build_object('kind', p_kind, 'priority', p_priority, 'status', p_status));
  perform private.fac_audit(p_tenant, p_actor, 'facilities.work_order.created', 'fac_work_orders', w.id, p_campus, jsonb_build_object('kind', p_kind, 'priority', p_priority));
  return w;
end $$;

create function private.fac_check_vendor(p_tenant uuid, p_vendor uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_vendor is not null and not exists (select 1 from public.vendors v where v.tenant_id = p_tenant and v.id = p_vendor and v.status = 'active' and v.is_approved) then raise exception 'the vendor is not an approved, active vendor' using errcode = '22023'; end if;
end $$;
create function private.fac_check_tech(p_tenant uuid, p_user uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is not null and not (private.fac_has(p_tenant, p_user, 'technician', p_campus) or private.fac_has(p_tenant, p_user, 'manager', p_campus) or private.fac_has(p_tenant, p_user, 'inspector', p_campus)) then raise exception 'that person is not a facility technician on this campus' using errcode = '22023'; end if;
end $$;
create function private.fac_open_downtime(p_tenant uuid, p_actor uuid, p_campus uuid, p_location uuid, p_asset uuid, p_wo uuid, p_impact text, p_reason text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.fac_downtime (tenant_id, campus_id, location_id, asset_id, wo_id, impact, reason, opened_by) values (p_tenant, p_campus, p_location, p_asset, p_wo, coalesce(p_impact, 'unavailable'), btrim(p_reason), p_actor) on conflict do nothing returning id into v_id;
  if v_id is not null and p_location is not null then perform private.fac_event(p_tenant, p_campus, 'location', p_location, 'downtime_started', p_actor, jsonb_build_object('impact', coalesce(p_impact, 'unavailable'))); end if;
  return v_id;
end $$;

create function public.facility_wo_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; r public.fac_requests%rowtype; v_key text := p->>'idempotency_key'; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_req uuid := nullif(p->>'request_id', '')::uuid;
        v_campus uuid; v_est bigint := coalesce((p->>'estimated_cost_paise')::bigint, 0); v_safety boolean := coalesce((p->>'safety_critical')::boolean, false); v_vendor uuid := nullif(p->>'vendor_id', '')::uuid; v_team uuid := nullif(p->>'assigned_team_id', '')::uuid;
        v_user uuid := nullif(p->>'assigned_user_id', '')::uuid; v_need boolean; v_status text; v_cat text := p->>'category'; v_pri text := coalesce(p->>'priority', 'normal'); v_title text := p->>'title'; v_desc text := p->>'description'; v_dt jsonb := p->'downtime';
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':fwo:' || v_key, 23));
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if not private.fac_is_manager(p_tenant_id, p_actor_id, w.campus_id) then raise exception 'work order not found' using errcode = 'P0404'; end if;
    return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', true);
  end if;
  if v_req is not null then
    select * into r from public.fac_requests x where x.tenant_id = p_tenant_id and x.id = v_req for update;
    if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, r.campus_id) then raise exception 'request not found' using errcode = 'P0404'; end if;
    if r.status not in ('submitted', 'approved') then raise exception 'the request was already %', r.status using errcode = 'P0409'; end if;
    v_loc := coalesce(v_loc, r.location_id); v_asset := coalesce(v_asset, r.asset_id); v_cat := coalesce(v_cat, r.category); v_title := coalesce(v_title, r.title); v_desc := coalesce(v_desc, r.description);
    v_pri := coalesce(p->>'priority', r.priority); v_safety := v_safety or r.safety_risk;
  end if;
  v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
  if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p->>'kind' = 'emergency' then raise exception 'emergencies are declared with facility_emergency_declare_v1' using errcode = '22023'; end if;
  if v_loc is not null and exists (select 1 from public.fac_locations l where l.tenant_id = p_tenant_id and l.id = v_loc and l.safety_critical) then v_safety := true; end if;
  perform private.fac_check_vendor(p_tenant_id, v_vendor); perform private.fac_check_tech(p_tenant_id, v_user, v_campus);
  if v_team is not null and not exists (select 1 from public.fac_teams t where t.tenant_id = p_tenant_id and t.id = v_team and t.active) then raise exception 'team not found' using errcode = 'P0404'; end if;
  -- High-impact work (vendor, safety-critical or over the approval limit) needs a principal other than the person who raised it. A principal's own order needs no second signature.
  v_need := (v_safety or v_est > private.fac_threshold(p_tenant_id) or v_vendor is not null) and not private.fac_is_lead(p_tenant_id, p_actor_id);
  v_status := case when v_need then 'pending_approval' when v_user is not null or v_team is not null or v_vendor is not null then 'assigned' else 'approved' end;
  w := private.fac_wo_insert(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, v_req, null, null, coalesce(p->>'kind', 'corrective'), coalesce(v_cat, 'other'), v_pri, v_title, v_desc, v_safety, v_est, v_status, v_key, (p->>'due_by')::timestamptz, (p->>'scheduled_for')::date, null, v_team, v_user, v_vendor, v_need);
  if v_req is not null then update public.fac_requests set status = 'converted', work_order_id = w.id, decided_by = coalesce(decided_by, p_actor_id), decided_at = coalesce(decided_at, now()), updated_at = now() where id = r.id;
    perform private.fac_event(p_tenant_id, v_campus, 'request', r.id, 'converted', p_actor_id, jsonb_build_object('wo_no', w.wo_no));
    perform private.fac_notify_user(p_tenant_id, r.requested_by, 'Your maintenance request is now a work order', w.wo_no || ': ' || w.title, '/portal/facilities/requests/' || r.id); end if;
  if v_dt is not null and jsonb_typeof(v_dt) = 'object' then perform private.fac_open_downtime(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, w.id, v_dt->>'impact', coalesce(v_dt->>'reason', w.title)); end if;
  if v_need then perform private.fac_notify_roles(p_tenant_id, v_campus, array[]::text[], 'Work order needs approval', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id, p_actor_id);
  elsif w.status = 'assigned' then perform private.fac_notify_user(p_tenant_id, w.assigned_user_id, 'Work order assigned to you', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id);
    perform private.fac_notify_vendor(p_tenant_id, w.vendor_id, 'New work assigned to your company', w.wo_no || ': ' || w.title, '/portal/contractor/work/' || w.id); end if;
  return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', false);
end $$;

create function public.facility_wo_approve_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_new text;
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  v_new := case p_decision when 'approve' then 'approved' else 'rejected' end;
  if w.status = v_new or (v_new = 'approved' and w.status in ('assigned', 'in_progress', 'on_hold', 'completed', 'closed') and w.approved_by is not null) then return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', true); end if;
  if w.status <> 'pending_approval' then raise exception 'the work order is %, not waiting for approval', w.status using errcode = 'P0409'; end if;
  if w.created_by = p_actor_id then raise exception 'the person who raised the work order cannot approve it' using errcode = 'P0409'; end if;
  if v_new = 'rejected' and (p_note is null or char_length(btrim(p_note)) < 5) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.fac_work_orders set status = case when v_new = 'rejected' then 'rejected' when assigned_user_id is not null or assigned_team_id is not null or vendor_id is not null then 'assigned' else 'approved' end,
         approved_by = p_actor_id, approved_at = now(), approval_note = left(btrim(p_note), 500), version = version + 1, updated_at = now() where id = w.id returning * into w;
  if v_new = 'rejected' and w.request_id is not null then update public.fac_requests set status = 'rejected', decision_note = 'Work order rejected: ' || left(btrim(p_note), 300), updated_at = now() where id = w.request_id; end if;
  perform private.fac_event(p_tenant_id, w.campus_id, 'work_order', w.id, v_new, p_actor_id, jsonb_build_object('note', left(p_note, 200)));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.work_order.' || v_new, 'fac_work_orders', w.id, w.campus_id);
  perform private.fac_notify_user(p_tenant_id, w.created_by, 'Work order ' || v_new, w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id);
  if v_new = 'approved' then perform private.fac_notify_user(p_tenant_id, w.assigned_user_id, 'Work order assigned to you', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id);
    perform private.fac_notify_vendor(p_tenant_id, w.vendor_id, 'New work assigned to your company', w.wo_no || ': ' || w.title, '/portal/contractor/work/' || w.id); end if;
  return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', false);
end $$;

create function public.facility_wo_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_team uuid := nullif(p->>'assigned_team_id', '')::uuid; v_user uuid := nullif(p->>'assigned_user_id', '')::uuid; v_vendor uuid := nullif(p->>'vendor_id', '')::uuid; vu record;
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, w.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p_expected_version is not null and w.version <> p_expected_version then raise exception 'the work order was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  if w.status not in ('approved', 'assigned', 'on_hold') then raise exception 'a work order that is % cannot be assigned', w.status using errcode = 'P0409'; end if;
  if v_user is null and v_team is null and v_vendor is null then raise exception 'name a technician, a team or a vendor' using errcode = '22023'; end if;
  perform private.fac_check_vendor(p_tenant_id, v_vendor); perform private.fac_check_tech(p_tenant_id, v_user, w.campus_id);
  if v_team is not null and not exists (select 1 from public.fac_teams t where t.tenant_id = p_tenant_id and t.id = v_team and t.active and (t.campus_id is null or t.campus_id is not distinct from w.campus_id)) then raise exception 'team not found' using errcode = 'P0404'; end if;
  if v_vendor is not null and w.requires_approval = false and (w.safety_critical or w.estimated_cost_paise > private.fac_threshold(p_tenant_id)) and not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'assigning a vendor to high-impact work needs a principal' using errcode = 'P0409'; end if;
  update public.fac_work_orders set assigned_user_id = v_user, assigned_team_id = v_team, vendor_id = v_vendor, status = case when status = 'on_hold' then status else 'assigned' end, version = version + 1, updated_at = now() where id = w.id returning * into w;
  perform private.fac_event(p_tenant_id, w.campus_id, 'work_order', w.id, 'assigned', p_actor_id, jsonb_build_object('user', v_user, 'team', v_team, 'vendor', v_vendor));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.work_order.assigned', 'fac_work_orders', w.id, w.campus_id, jsonb_build_object('user', v_user, 'team', v_team, 'vendor', v_vendor));
  perform private.fac_notify_user(p_tenant_id, v_user, 'Work order assigned to you', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id);
  if v_team is not null then perform private.fac_notify_user(p_tenant_id, s.user_id, 'Work order assigned to your team', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id) from public.fac_staff s where s.tenant_id = p_tenant_id and s.team_id = v_team and s.active and s.user_id is distinct from v_user; end if;
  perform private.fac_notify_vendor(p_tenant_id, v_vendor, 'New work assigned to your company', w.wo_no || ': ' || w.title, '/portal/contractor/work/' || w.id);
  return private.fac_wo_json(w, 'full');
end $$;

create function private.fac_notify_vendor(p_tenant uuid, p_vendor uuid, p_title text, p_body text, p_url text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare vu record;
begin
  if p_vendor is null then return; end if;
  for vu in select u.user_id from public.fac_vendor_users u where u.tenant_id = p_tenant and u.vendor_id = p_vendor and u.active loop perform private.fac_notify_user(p_tenant, vu.user_id, p_title, p_body, p_url); end loop;
end $$;

create function private.fac_close_downtime(p_tenant uuid, p_actor uuid, p_wo uuid) returns integer language plpgsql volatile security definer set search_path = '' as $$
declare n integer; d record;
begin
  n := 0;
  for d in update public.fac_downtime set ended_at = now(), closed_by = p_actor where tenant_id = p_tenant and wo_id = p_wo and ended_at is null returning campus_id, location_id loop
    n := n + 1;
    if d.location_id is not null then perform private.fac_event(p_tenant, d.campus_id, 'location', d.location_id, 'downtime_ended', p_actor, jsonb_build_object('wo', p_wo)); end if;
  end loop;
  return n;
end $$;

create function public.facility_wo_transition_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid, p_action text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_acc text; v_note text := nullif(btrim(coalesce(p->>'note', '')), ''); v_new text; a public.fixed_assets%rowtype; v_vname text; v_cost bigint; v_cover boolean := false; v_n integer; v_vendors uuid[];
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id for update;
  if not found then raise exception 'work order not found' using errcode = 'P0404'; end if;
  v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w);
  if v_acc = 'none' then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if p_action not in ('start', 'hold', 'resume', 'complete', 'close', 'reopen', 'cancel') then raise exception 'unknown action' using errcode = '22023'; end if;
  if p_action in ('close', 'reopen', 'cancel') and v_acc <> 'full' then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p_action in ('start', 'hold', 'resume', 'complete') and v_acc not in ('full', 'work', 'contractor') then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p ? 'expected_version' and (p->>'expected_version')::integer <> w.version then raise exception 'the work order was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  -- the same action twice is the same result
  if (p_action = 'start' and w.status in ('in_progress', 'completed', 'closed')) or (p_action = 'hold' and w.status = 'on_hold') or (p_action = 'complete' and w.status in ('completed', 'closed')) or (p_action = 'close' and w.status = 'closed') or (p_action = 'cancel' and w.status = 'cancelled') then
    return private.fac_wo_json(w, v_acc) || jsonb_build_object('replay', true);
  end if;
  if p_action = 'start' then
    if w.status not in ('assigned', 'approved') or (w.status = 'approved' and v_acc = 'contractor') then raise exception 'a work order that is % cannot be started', w.status using errcode = 'P0409'; end if;
    update public.fac_work_orders set status = 'in_progress', started_at = coalesce(started_at, now()), assigned_user_id = case when v_acc = 'work' and assigned_user_id is null then p_actor_id else assigned_user_id end, version = version + 1, updated_at = now() where id = w.id returning * into w;
  elsif p_action = 'hold' then
    if w.status <> 'in_progress' then raise exception 'only work in progress can be put on hold' using errcode = 'P0409'; end if;
    if v_note is null or char_length(v_note) < 3 then raise exception 'say why the work is on hold' using errcode = '22023'; end if;
    update public.fac_work_orders set status = 'on_hold', version = version + 1, updated_at = now() where id = w.id returning * into w;
  elsif p_action = 'resume' then
    if w.status <> 'on_hold' then raise exception 'only work on hold can be resumed' using errcode = 'P0409'; end if;
    update public.fac_work_orders set status = 'in_progress', version = version + 1, updated_at = now() where id = w.id returning * into w;
  elsif p_action = 'complete' then
    if w.status <> 'in_progress' then raise exception 'only work in progress can be completed' using errcode = 'P0409'; end if;
    if v_note is null or char_length(v_note) < 5 then raise exception 'a completion note is required' using errcode = '22023'; end if;
    update public.fac_work_orders set status = 'completed', completed_at = now(), completion_note = left(v_note, 2000), version = version + 1, updated_at = now() where id = w.id returning * into w;
    v_n := private.fac_close_downtime(p_tenant_id, p_actor_id, w.id);
    select coalesce(sum(amount_paise), 0) into v_cost from public.fac_costs c where c.tenant_id = p_tenant_id and c.wo_id = w.id and c.status <> 'void' and c.status <> 'rejected';
    if w.asset_id is not null then
      select * into a from public.fixed_assets x where x.tenant_id = p_tenant_id and x.id = w.asset_id;
      select v.name into v_vname from public.vendors v where v.tenant_id = p_tenant_id and v.id = w.vendor_id;
      insert into public.asset_maintenance_logs (tenant_id, asset_id, maintenance_type, vendor_name, cost_paise, reported_on, completed_on, status, notes, logged_by, campus_id)
      values (p_tenant_id, w.asset_id, case when w.kind = 'preventive' then 'preventive' else 'repair' end, v_vname, v_cost, w.created_at::date, private.fac_today(), 'completed', left('M23 ' || w.wo_no || ': ' || v_note, 500), p_actor_id, w.campus_id);
      v_cover := coalesce(a.warranty_expires_on >= private.fac_today(), false) or coalesce(a.amc_expires_on >= private.fac_today(), false);
    end if;
    if w.vendor_id is not null then
      v_cover := v_cover or exists (select 1 from public.fac_service_contracts c where c.tenant_id = p_tenant_id and c.vendor_id = w.vendor_id and c.status = 'active' and private.fac_today() between c.starts_on and c.ends_on and (c.asset_id = w.asset_id or c.location_id = w.location_id));
      insert into public.fac_service_records (tenant_id, campus_id, wo_id, vendor_id, contract_id, asset_id, summary, warranty_claim, under_cover, cost_paise, created_by)
      values (p_tenant_id, w.campus_id, w.id, w.vendor_id, (select c.id from public.fac_service_contracts c where c.tenant_id = p_tenant_id and c.vendor_id = w.vendor_id and c.status = 'active' and private.fac_today() between c.starts_on and c.ends_on and (c.asset_id = w.asset_id or c.location_id = w.location_id) order by c.ends_on limit 1),
              w.asset_id, left(v_note, 1000), coalesce((p->>'warranty_claim')::boolean, false) and v_cover, v_cover, 0, p_actor_id) on conflict (tenant_id, wo_id, vendor_id) do nothing;
    end if;
    perform private.fac_notify_roles(p_tenant_id, w.campus_id, array['manager'], 'Work completed: please verify', w.wo_no || ': ' || w.title, '/portal/facilities/work-orders/' || w.id, p_actor_id);
  elsif p_action = 'close' then
    if w.status <> 'completed' then raise exception 'only completed work can be closed' using errcode = 'P0409'; end if;
    if exists (select 1 from public.fac_parts x where x.tenant_id = p_tenant_id and x.wo_id = w.id and x.status in ('requested', 'approved')) then raise exception 'settle the open spare-parts requests first' using errcode = 'P0409'; end if;
    if w.emergency and w.emergency_reviewed_at is null then raise exception 'an emergency work order needs the principal''s review before it can be closed' using errcode = 'P0409'; end if;
    update public.fac_work_orders set status = 'closed', closed_at = now(), closed_by = p_actor_id, version = version + 1, updated_at = now() where id = w.id returning * into w;
  elsif p_action = 'reopen' then
    if w.status <> 'completed' then raise exception 'only completed work can be reopened' using errcode = 'P0409'; end if;
    if v_note is null or char_length(v_note) < 5 then raise exception 'say what is still wrong' using errcode = '22023'; end if;
    update public.fac_work_orders set status = 'in_progress', completed_at = null, version = version + 1, updated_at = now() where id = w.id returning * into w;
  else
    if w.status in ('closed', 'cancelled', 'rejected', 'completed') then raise exception 'a work order that is % cannot be cancelled', w.status using errcode = 'P0409'; end if;
    if v_note is null or char_length(v_note) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
    update public.fac_work_orders set status = 'cancelled', version = version + 1, updated_at = now() where id = w.id returning * into w;
    update public.fac_parts set status = 'cancelled', version = version + 1 where tenant_id = p_tenant_id and wo_id = w.id and status in ('requested', 'approved');
    perform private.fac_close_downtime(p_tenant_id, p_actor_id, w.id);
    if w.request_id is not null then update public.fac_requests set status = 'cancelled', decision_note = 'Work order cancelled', updated_at = now() where tenant_id = p_tenant_id and id = w.request_id; end if;
  end if;
  perform private.fac_event(p_tenant_id, w.campus_id, 'work_order', w.id, p_action, p_actor_id, jsonb_build_object('note', left(v_note, 300), 'status', w.status));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.work_order.' || p_action, 'fac_work_orders', w.id, w.campus_id, jsonb_build_object('status', w.status));
  if p_action in ('start', 'complete', 'cancel', 'reopen') and w.request_id is not null then
    perform private.fac_notify_user(p_tenant_id, (select r.requested_by from public.fac_requests r where r.tenant_id = p_tenant_id and r.id = w.request_id), 'Work order ' || w.status || ': ' || w.wo_no, w.title, '/portal/facilities/requests/' || w.request_id);
  end if;
  return private.fac_wo_json(w, v_acc) || jsonb_build_object('replay', false);
end $$;

create function public.facility_wo_note_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_acc text;
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id;
  if not found then raise exception 'work order not found' using errcode = 'P0404'; end if;
  v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w);
  if v_acc = 'none' then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if v_acc = 'own' then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if p_note is null or char_length(btrim(p_note)) < 3 then raise exception 'the note is too short' using errcode = '22023'; end if;
  perform private.fac_event(p_tenant_id, w.campus_id, 'work_order', w.id, 'note', p_actor_id, jsonb_build_object('note', left(btrim(p_note), 500)));
  return jsonb_build_object('id', w.id, 'ok', true);
end $$;

create function public.facility_wo_get_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_acc text;
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id;
  if not found then raise exception 'work order not found' using errcode = 'P0404'; end if;
  v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w);
  if v_acc = 'none' then raise exception 'work order not found' using errcode = 'P0404'; end if;
  return private.fac_wo_json(w, v_acc)
    || case when v_acc in ('full', 'work', 'contractor') then jsonb_build_object('events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'actor_user_id', case when v_acc = 'contractor' then null else e.actor_user_id end, 'detail', case when v_acc = 'contractor' then (e.detail - 'user' - 'vendor') else e.detail end, 'at', e.at) order by e.seq)
         from public.fac_events e where e.tenant_id = p_tenant_id and e.entity_kind = 'work_order' and e.entity_id = w.id), '[]'::jsonb),
       'downtime', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'impact', d.impact, 'started_at', d.started_at, 'ended_at', d.ended_at)) from public.fac_downtime d where d.tenant_id = p_tenant_id and d.wo_id = w.id), '[]'::jsonb),
       'documents', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'doc_kind', f.doc_kind, 'label', f.label, 'document_ref', f.document_ref)) from public.fac_documents f where f.tenant_id = p_tenant_id and f.entity_kind = 'work_order' and f.entity_id = w.id and f.status = 'active'), '[]'::jsonb)) else '{}'::jsonb end
    || case when v_acc in ('full', 'work') then jsonb_build_object('parts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'item_id', x.item_id, 'item', (select i.name from public.inventory_items i where i.tenant_id = x.tenant_id and i.id = x.item_id), 'location_id', x.location_id, 'qty_requested', x.qty_requested, 'qty_issued', x.qty_issued, 'qty_returned', x.qty_returned, 'status', x.status, 'version', x.version) order by x.created_at)
         from public.fac_parts x where x.tenant_id = p_tenant_id and x.wo_id = w.id), '[]'::jsonb)) else '{}'::jsonb end
    || case when v_acc = 'full' then jsonb_build_object('costs', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'amount_paise', c.amount_paise, 'status', c.status, 'over_budget', c.over_budget, 'vendor_id', c.vendor_id, 'invoice_ref', c.invoice_ref, 'journal_entry_id', c.journal_entry_id) order by c.created_at) from public.fac_costs c where c.tenant_id = p_tenant_id and c.wo_id = w.id), '[]'::jsonb),
         'service_records', coalesce((select jsonb_agg(jsonb_build_object('vendor_id', s.vendor_id, 'summary', s.summary, 'under_cover', s.under_cover, 'warranty_claim', s.warranty_claim, 'visit_on', s.visit_on)) from public.fac_service_records s where s.tenant_id = p_tenant_id and s.wo_id = w.id), '[]'::jsonb)) else '{}'::jsonb end
    || case when v_acc = 'contractor' then jsonb_build_object('my_costs', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'amount_paise', c.amount_paise, 'status', c.status, 'invoice_ref', c.invoice_ref)) from public.fac_costs c where c.tenant_id = p_tenant_id and c.wo_id = w.id and c.recorded_by = p_actor_id), '[]'::jsonb)) else '{}'::jsonb end;
end $$;

create function public.facility_wo_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_mine boolean := coalesce((p->>'mine')::boolean, false);
begin
  if private.fac_role(p_tenant_id, p_actor_id) is null or private.fac_role(p_tenant_id, p_actor_id) in ('parent', 'student') then raise exception 'facility_access: role' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_wo_json(x.w, x.acc) order by x.pr, (x.w).created_at desc) from (
    select w, private.fac_wo_access(p_tenant_id, p_actor_id, w) as acc, case w.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end as pr
      from public.fac_work_orders w where w.tenant_id = p_tenant_id and (p->>'status' is null or w.status = p->>'status') and (p->>'campus_id' is null or w.campus_id = (p->>'campus_id')::uuid)
       and (p->>'priority' is null or w.priority = p->>'priority') and (p->>'kind' is null or w.kind = p->>'kind') and (p->>'location_id' is null or w.location_id = (p->>'location_id')::uuid) and (p->>'asset_id' is null or w.asset_id = (p->>'asset_id')::uuid)
       and (not v_mine or w.assigned_user_id = p_actor_id) and (coalesce((p->>'open_only')::boolean, false) is false or w.status in ('pending_approval', 'approved', 'assigned', 'in_progress', 'on_hold'))
     order by case w.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, w.created_at desc limit v_limit * 3 offset 0) x
    where x.acc <> 'none' limit v_limit offset v_offset), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 8. Emergency and breakdown response
-- ===========================================================================
create function public.facility_emergency_declare_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype; v_key text := p->>'idempotency_key'; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_campus uuid; v_injury boolean := coalesce((p->>'injury')::boolean, false); v_title text := p->>'title'; v_n integer; v_cat text := coalesce(p->>'category', 'other');
begin
  if not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':femg:' || v_key, 23));
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if w.created_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return private.fac_wo_json(w, 'own') || jsonb_build_object('wo_no', w.wo_no, 'replay', true);
  end if;
  v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
  if v_title is null or char_length(btrim(v_title)) < 3 then raise exception 'describe what happened' using errcode = '22023'; end if;
  w := private.fac_wo_insert(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, null, null, null, 'emergency', v_cat, 'urgent', v_title, p->>'description', true, 0, 'approved', v_key, now() + interval '4 hours', private.fac_today(), null, null, null, null, false);
  perform private.fac_open_downtime(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, w.id, coalesce(p->>'impact', 'unavailable'), v_title);
  if v_loc is not null and coalesce(p->>'impact', 'unavailable') = 'unavailable' then update public.fac_locations set condition = 'unsafe', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = v_loc and condition <> 'unsafe' and coalesce((p->>'mark_unsafe')::boolean, false); end if;
  v_n := private.fac_notify_roles(p_tenant_id, v_campus, array['manager', 'technician'], 'EMERGENCY: ' || w.wo_no, v_title, '/portal/facilities/work-orders/' || w.id, p_actor_id);
  if v_injury then perform private.med_notify_staff(p_tenant_id, v_campus, array['medical'], 'Facility emergency with possible injury', w.wo_no || ': ' || v_title || '. Record the incident in the medical module.', '/portal/medical/incidents'); end if;
  perform private.fac_event(p_tenant_id, v_campus, 'work_order', w.id, 'emergency_declared', p_actor_id, jsonb_build_object('injury', v_injury, 'notified', v_n));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.emergency.declared', 'fac_work_orders', w.id, v_campus, jsonb_build_object('injury', v_injury));
  return private.fac_wo_json(w, 'own') || jsonb_build_object('wo_no', w.wo_no, 'notified', v_n, 'replay', false);
end $$;

create function public.facility_emergency_review_v1(p_tenant_id uuid, p_actor_id uuid, p_wo_id uuid, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.fac_work_orders%rowtype;
begin
  select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = p_wo_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if not private.fac_is_lead(p_tenant_id, p_actor_id) or not w.emergency then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if w.emergency_reviewed_at is not null then return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', true); end if;
  if w.created_by = p_actor_id then raise exception 'the person who declared the emergency cannot review it' using errcode = 'P0409'; end if;
  if p_note is null or char_length(btrim(p_note)) < 5 then raise exception 'a review note is required' using errcode = '22023'; end if;
  update public.fac_work_orders set emergency_reviewed_by = p_actor_id, emergency_reviewed_at = now(), version = version + 1, updated_at = now() where id = w.id returning * into w;
  perform private.fac_event(p_tenant_id, w.campus_id, 'work_order', w.id, 'emergency_reviewed', p_actor_id, jsonb_build_object('note', left(btrim(p_note), 300)));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.emergency.reviewed', 'fac_work_orders', w.id, w.campus_id);
  return private.fac_wo_json(w, 'full') || jsonb_build_object('replay', false);
end $$;

-- ===========================================================================
-- 9. Downtime and availability
-- ===========================================================================
create function public.facility_downtime_open_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_campus uuid; v_id uuid;
begin
  v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
  if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  begin v_id := private.fac_open_downtime(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, null, p->>'impact', coalesce(p->>'reason', '')); exception when check_violation then raise exception 'invalid downtime values' using errcode = '22023'; end;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.downtime.opened', 'fac_downtime', v_id, v_campus);
  return jsonb_build_object('id', v_id);
end $$;

create function public.facility_downtime_close_v1(p_tenant_id uuid, p_actor_id uuid, p_downtime_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.fac_downtime%rowtype;
begin
  select * into d from public.fac_downtime x where x.tenant_id = p_tenant_id and x.id = p_downtime_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'downtime not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if d.ended_at is not null then return jsonb_build_object('id', d.id, 'ended_at', d.ended_at, 'replay', true); end if;
  update public.fac_downtime set ended_at = now(), closed_by = p_actor_id where id = d.id returning * into d;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.downtime.closed', 'fac_downtime', d.id, d.campus_id);
  return jsonb_build_object('id', d.id, 'ended_at', d.ended_at, 'replay', false);
end $$;

-- Hours each location (or piece of equipment) was out of service in a period, and the share of the period it was available.
create function public.facility_availability_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := coalesce((p->>'from')::timestamptz, now() - interval '30 days'); v_to timestamptz := coalesce((p->>'to')::timestamptz, now());
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_to <= v_from then raise exception 'the period is empty' using errcode = '22023'; end if;
  return jsonb_build_object('from', v_from, 'to', v_to, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.down_hours desc) from (
    select d.location_id, d.asset_id, coalesce((select l.name from public.fac_locations l where l.tenant_id = d.tenant_id and l.id = d.location_id), (select a.name from public.fixed_assets a where a.tenant_id = d.tenant_id and a.id = d.asset_id)) as name, d.campus_id,
           count(*) as incidents, round((sum(extract(epoch from (least(coalesce(d.ended_at, v_to), v_to) - greatest(d.started_at, v_from))) / 3600.0))::numeric, 2) as down_hours,
           round((100 - 100 * sum(extract(epoch from (least(coalesce(d.ended_at, v_to), v_to) - greatest(d.started_at, v_from)))) / extract(epoch from (v_to - v_from)))::numeric, 2) as availability_pct
      from public.fac_downtime d where d.tenant_id = p_tenant_id and d.started_at < v_to and coalesce(d.ended_at, v_to) > v_from and private.fac_campus_ok(p_tenant_id, p_actor_id, d.campus_id)
       and (p->>'campus_id' is null or d.campus_id = (p->>'campus_id')::uuid) group by d.tenant_id, d.location_id, d.asset_id, d.campus_id) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 10. Checklists, preventive schedules and inspections
-- ===========================================================================
create function public.facility_checklist_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_checklists%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_campus uuid := nullif(p->>'campus_id', '')::uuid; i jsonb;
begin
  if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' then raise exception 'items must be a list' using errcode = '22023'; end if;
  for i in select * from jsonb_array_elements(p->'items') loop
    if jsonb_typeof(i) <> 'object' or char_length(btrim(coalesce(i->>'label', ''))) < 3 then raise exception 'every item needs a label' using errcode = '22023'; end if;
  end loop;
  begin
    if v_id is null then
      insert into public.fac_checklists (tenant_id, campus_id, name, kind, items, created_by) values (p_tenant_id, v_campus, btrim(p->>'name'), p->>'kind', p->'items', p_actor_id) returning * into c;
    else
      update public.fac_checklists set name = coalesce(btrim(p->>'name'), name), items = p->'items', active = coalesce((p->>'active')::boolean, active), version = version + 1, updated_at = now()
       where tenant_id = p_tenant_id and id = v_id and campus_id is not distinct from v_campus returning * into c;
      if not found then raise exception 'checklist not found' using errcode = 'P0404'; end if;
    end if;
  exception when check_violation or not_null_violation then raise exception 'invalid checklist values' using errcode = '22023'; end;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.checklist.saved', 'fac_checklists', c.id, v_campus, jsonb_build_object('version', c.version));
  return jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'items', c.items, 'version', c.version, 'active', c.active, 'campus_id', c.campus_id);
end $$;

create function public.facility_checklist_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector') or private.fac_has_any(p_tenant_id, p_actor_id, 'technician')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'items', c.items, 'version', c.version, 'campus_id', c.campus_id) order by c.name)
    from public.fac_checklists c where c.tenant_id = p_tenant_id and c.active and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id)), '[]'::jsonb));
end $$;

create function public.facility_schedule_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.fac_schedules%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_campus uuid; v_kind text := coalesce(p->>'kind', 'preventive');
        v_chk uuid := nullif(p->>'checklist_id', '')::uuid; v_team uuid := nullif(p->>'team_id', '')::uuid;
begin
  if v_id is not null then
    select * into s from public.fac_schedules x where x.tenant_id = p_tenant_id and x.id = v_id for update;
    if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, s.campus_id) then raise exception 'schedule not found' using errcode = 'P0404'; end if;
    if not private.fac_is_manager(p_tenant_id, p_actor_id, s.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    begin
      update public.fac_schedules set title = coalesce(btrim(p->>'title'), title), interval_days = coalesce((p->>'interval_days')::integer, interval_days), lead_days = coalesce((p->>'lead_days')::integer, lead_days),
        next_due_on = coalesce((p->>'next_due_on')::date, next_due_on), active = coalesce((p->>'active')::boolean, active), priority = coalesce(p->>'priority', priority), version = version + 1, updated_at = now() where id = s.id returning * into s;
    exception when check_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid schedule values' using errcode = '22023'; end;
  else
    v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
    if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    if v_kind = 'inspection' and p->>'inspection_kind' is null then raise exception 'inspection_kind is required for an inspection schedule' using errcode = '22023'; end if;
    if v_chk is not null and not exists (select 1 from public.fac_checklists c where c.tenant_id = p_tenant_id and c.id = v_chk and c.active and (c.campus_id is null or c.campus_id is not distinct from v_campus)) then raise exception 'checklist not found' using errcode = 'P0404'; end if;
    if v_team is not null and not exists (select 1 from public.fac_teams t where t.tenant_id = p_tenant_id and t.id = v_team and t.active and (t.campus_id is null or t.campus_id is not distinct from v_campus)) then raise exception 'team not found' using errcode = 'P0404'; end if;
    begin
      insert into public.fac_schedules (tenant_id, campus_id, kind, title, location_id, asset_id, category, priority, inspection_kind, interval_days, lead_days, next_due_on, checklist_id, team_id, estimated_cost_paise, created_by)
      values (p_tenant_id, v_campus, v_kind, btrim(p->>'title'), v_loc, v_asset, coalesce(p->>'category', 'other'), coalesce(p->>'priority', 'normal'), p->>'inspection_kind', (p->>'interval_days')::integer, coalesce((p->>'lead_days')::integer, 7), (p->>'next_due_on')::date, v_chk, v_team, coalesce((p->>'estimated_cost_paise')::bigint, 0), p_actor_id) returning * into s;
    exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid schedule values' using errcode = '22023'; end;
  end if;
  perform private.fac_event(p_tenant_id, s.campus_id, 'schedule', s.id, case when v_id is null then 'created' else 'updated' end, p_actor_id, jsonb_build_object('next_due_on', s.next_due_on));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.schedule.saved', 'fac_schedules', s.id, s.campus_id, jsonb_build_object('kind', s.kind));
  return jsonb_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'interval_days', s.interval_days, 'lead_days', s.lead_days, 'next_due_on', s.next_due_on, 'active', s.active, 'campus_id', s.campus_id, 'version', s.version);
end $$;

create function public.facility_schedule_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'campus_id', s.campus_id, 'location_id', s.location_id, 'asset_id', s.asset_id, 'category', s.category, 'inspection_kind', s.inspection_kind,
       'interval_days', s.interval_days, 'lead_days', s.lead_days, 'next_due_on', s.next_due_on, 'days_to_due', s.next_due_on - private.fac_today(), 'active', s.active, 'checklist_id', s.checklist_id, 'team_id', s.team_id) order by s.next_due_on)
     from public.fac_schedules s where s.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, s.campus_id) and (p->>'active' is null or s.active = (p->>'active')::boolean) and (p->>'kind' is null or s.kind = p->>'kind')), '[]'::jsonb));
end $$;

create function private.fac_insp_json(i public.fac_inspections) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'insp_no', i.insp_no, 'kind', i.kind, 'campus_id', i.campus_id, 'location_id', i.location_id, 'asset_id', i.asset_id, 'schedule_id', i.schedule_id, 'due_on', i.due_on, 'status', i.status, 'items', i.items,
    'results', i.results, 'outcome', i.outcome, 'notes', i.notes, 'inspector_id', i.inspector_id, 'completed_at', i.completed_at, 'followup_wo_id', i.followup_wo_id, 'version', i.version)
$$;

-- One inspection from a schedule, a checklist or the default single-line check. Both the daily job and manual scheduling use it.
create function private.fac_insp_make(p_tenant uuid, p_actor uuid, p_campus uuid, p_loc uuid, p_asset uuid, p_sched uuid, p_chk uuid, p_kind text, p_due date, p_inspector uuid, p_key text) returns public.fac_inspections
language plpgsql volatile security definer set search_path = '' as $$
declare i public.fac_inspections%rowtype; v_items jsonb;
begin
  select c.items into v_items from public.fac_checklists c where c.tenant_id = p_tenant and c.id = p_chk;
  v_items := coalesce(v_items, '[{"label": "General condition and safety", "critical": true}]'::jsonb);
  begin
    insert into public.fac_inspections (tenant_id, campus_id, insp_no, kind, location_id, asset_id, schedule_id, checklist_id, due_on, items, inspector_id, idempotency_key, created_by)
    values (p_tenant, p_campus, private.fac_next_no(p_tenant, 'IN', 'fac_inspections', 'insp_no'), p_kind, p_loc, p_asset, p_sched, p_chk, p_due, v_items, p_inspector, p_key, p_actor) returning * into i;
  exception when check_violation or not_null_violation then raise exception 'invalid inspection values' using errcode = '22023'; end;
  perform private.fac_event(p_tenant, p_campus, 'inspection', i.id, 'scheduled', p_actor, jsonb_build_object('due_on', p_due));
  perform private.fac_audit(p_tenant, p_actor, 'facilities.inspection.scheduled', 'fac_inspections', i.id, p_campus, jsonb_build_object('kind', p_kind));
  return i;
end $$;

create function public.facility_inspection_schedule_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.fac_inspections%rowtype; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_campus uuid; v_key text := p->>'idempotency_key'; v_chk uuid := nullif(p->>'checklist_id', '')::uuid; v_insp uuid := nullif(p->>'inspector_id', '')::uuid;
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':finsp:' || v_key, 23));
  select * into i from public.fac_inspections x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if not private.fac_is_manager(p_tenant_id, p_actor_id, i.campus_id) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
    return private.fac_insp_json(i) || jsonb_build_object('replay', true);
  end if;
  v_campus := private.fac_target_campus(p_tenant_id, p_actor_id, v_loc, v_asset);
  if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_chk is not null and not exists (select 1 from public.fac_checklists c where c.tenant_id = p_tenant_id and c.id = v_chk and c.active and (c.campus_id is null or c.campus_id is not distinct from v_campus)) then raise exception 'checklist not found' using errcode = 'P0404'; end if;
  if v_insp is not null and not (private.fac_has(p_tenant_id, v_insp, 'inspector', v_campus) or private.fac_has(p_tenant_id, v_insp, 'manager', v_campus)) then raise exception 'that person is not an inspector on this campus' using errcode = '22023'; end if;
  i := private.fac_insp_make(p_tenant_id, p_actor_id, v_campus, v_loc, v_asset, null, v_chk, coalesce(p->>'kind', 'routine'), coalesce((p->>'due_on')::date, private.fac_today()), v_insp, v_key);
  perform private.fac_notify_user(p_tenant_id, v_insp, 'Inspection assigned to you', i.insp_no || ' due ' || i.due_on, '/portal/facilities/inspections/' || i.id);
  return private.fac_insp_json(i) || jsonb_build_object('replay', false);
end $$;

create function private.fac_insp_can(p_tenant uuid, p_user uuid, i public.fac_inspections) returns boolean language sql stable security definer set search_path = '' as $$
  select private.fac_campus_ok(p_tenant, p_user, i.campus_id) and (private.fac_is_manager(p_tenant, p_user, i.campus_id) or private.fac_has(p_tenant, p_user, 'inspector', i.campus_id))
$$;

create function public.facility_inspection_start_v1(p_tenant_id uuid, p_actor_id uuid, p_inspection_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.fac_inspections%rowtype;
begin
  select * into i from public.fac_inspections x where x.tenant_id = p_tenant_id and x.id = p_inspection_id for update;
  if not found or not private.fac_insp_can(p_tenant_id, p_actor_id, i) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
  if i.inspector_id is not null and i.inspector_id <> p_actor_id and not private.fac_is_manager(p_tenant_id, p_actor_id, i.campus_id) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
  if i.status = 'in_progress' and i.inspector_id = p_actor_id then return private.fac_insp_json(i) || jsonb_build_object('replay', true); end if;
  if i.status <> 'scheduled' then raise exception 'the inspection is %', i.status using errcode = 'P0409'; end if;
  update public.fac_inspections set status = 'in_progress', inspector_id = p_actor_id, version = version + 1, updated_at = now() where id = i.id returning * into i;
  perform private.fac_event(p_tenant_id, i.campus_id, 'inspection', i.id, 'started', p_actor_id);
  return private.fac_insp_json(i) || jsonb_build_object('replay', false);
end $$;

-- A failing critical item opens a corrective work order (once, however many times this is sent) and marks the location poor.
create function public.facility_inspection_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_inspection_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.fac_inspections%rowtype; r jsonb; n integer; k integer; v_fail integer := 0; v_crit integer := 0; v_out text; w public.fac_work_orders%rowtype; v_res jsonb := p->'results'; v_title text; v_safety boolean;
begin
  select * into i from public.fac_inspections x where x.tenant_id = p_tenant_id and x.id = p_inspection_id for update;
  if not found or not private.fac_insp_can(p_tenant_id, p_actor_id, i) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
  if i.status = 'completed' then return private.fac_insp_json(i) || jsonb_build_object('replay', true); end if;
  if i.status not in ('scheduled', 'in_progress') then raise exception 'the inspection is %', i.status using errcode = 'P0409'; end if;
  if i.inspector_id is not null and i.inspector_id <> p_actor_id and not private.fac_is_manager(p_tenant_id, p_actor_id, i.campus_id) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
  n := jsonb_array_length(i.items);
  if jsonb_typeof(v_res) is distinct from 'array' or jsonb_array_length(v_res) <> n then raise exception 'give one result for each of the % checklist items', n using errcode = '22023'; end if;
  for k in 0 .. n - 1 loop
    r := v_res -> k;
    if coalesce(r->>'result', '') not in ('pass', 'fail', 'na') then raise exception 'each result must be pass, fail or na' using errcode = '22023'; end if;
    if r->>'result' = 'fail' then v_fail := v_fail + 1; if coalesce((i.items -> k ->> 'critical')::boolean, false) then v_crit := v_crit + 1; end if;
      if char_length(btrim(coalesce(r->>'note', ''))) < 3 then raise exception 'say what failed on item %', k + 1 using errcode = '22023'; end if; end if;
  end loop;
  v_out := case when v_crit > 0 then 'fail' when v_fail > 0 then 'pass_with_issues' else 'pass' end;
  update public.fac_inspections set status = 'completed', inspector_id = coalesce(inspector_id, p_actor_id), results = v_res, outcome = v_out, notes = left(btrim(p->>'notes'), 1500), completed_at = now(), version = version + 1, updated_at = now() where id = i.id returning * into i;
  if v_out <> 'pass' and i.location_id is not null then
    update public.fac_locations set condition = case when v_out = 'fail' and condition <> 'unsafe' then 'poor' when v_out = 'pass_with_issues' and condition = 'good' then 'fair' else condition end, version = version + 1, updated_at = now()
     where tenant_id = p_tenant_id and id = i.location_id and condition <> case when v_out = 'fail' then 'poor' else 'fair' end and not (condition = 'unsafe') and not (v_out = 'pass_with_issues' and condition <> 'good');
  end if;
  if v_out = 'fail' then
    v_title := 'Fix inspection findings: ' || i.insp_no;
    v_safety := i.kind in ('safety', 'fire', 'electrical', 'structural');
    select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.idempotency_key = 'm23:insp:' || i.id;
    if not found then
      w := private.fac_wo_insert(p_tenant_id, p_actor_id, i.campus_id, i.location_id, i.asset_id, null, null, i.id, 'inspection_followup', case i.kind when 'electrical' then 'electrical' when 'fire' then 'safety' when 'safety' then 'safety' when 'structural' then 'civil' else 'other' end,
        'high', v_title, 'Failed items: ' || (select string_agg((i.items -> (e.ord - 1)::int) ->> 'label', '; ') from jsonb_array_elements(v_res) with ordinality e(v, ord) where e.v ->> 'result' = 'fail'),
        v_safety, 0, case when v_safety and not private.fac_is_lead(p_tenant_id, p_actor_id) then 'pending_approval' else 'approved' end, 'm23:insp:' || i.id, now() + interval '3 days', null, null, null, null, null, v_safety and not private.fac_is_lead(p_tenant_id, p_actor_id));
    end if;
    update public.fac_inspections set followup_wo_id = w.id where id = i.id returning * into i;
    perform private.fac_notify_roles(p_tenant_id, i.campus_id, array['manager'], 'Inspection failed: ' || i.insp_no, w.wo_no || ' was opened for the findings.', '/portal/facilities/work-orders/' || w.id, p_actor_id);
  end if;
  perform private.fac_event(p_tenant_id, i.campus_id, 'inspection', i.id, 'completed', p_actor_id, jsonb_build_object('outcome', v_out, 'failed', v_fail, 'critical', v_crit));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.inspection.completed', 'fac_inspections', i.id, i.campus_id, jsonb_build_object('outcome', v_out));
  return private.fac_insp_json(i) || jsonb_build_object('replay', false);
end $$;

create function public.facility_inspection_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_insp_json(x) order by x.due_on desc) from (
    select * from public.fac_inspections i where i.tenant_id = p_tenant_id and private.fac_insp_can(p_tenant_id, p_actor_id, i) and (p->>'status' is null or i.status = p->>'status') and (p->>'campus_id' is null or i.campus_id = (p->>'campus_id')::uuid)
      and (p->>'outcome' is null or i.outcome = p->>'outcome') and (coalesce((p->>'mine')::boolean, false) is false or i.inspector_id = p_actor_id) order by i.due_on desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.facility_inspection_get_v1(p_tenant_id uuid, p_actor_id uuid, p_inspection_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i public.fac_inspections%rowtype;
begin
  select * into i from public.fac_inspections x where x.tenant_id = p_tenant_id and x.id = p_inspection_id;
  if not found or not private.fac_insp_can(p_tenant_id, p_actor_id, i) then raise exception 'inspection not found' using errcode = 'P0404'; end if;
  return private.fac_insp_json(i) || jsonb_build_object('documents', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'doc_kind', f.doc_kind, 'label', f.label, 'document_ref', f.document_ref)) from public.fac_documents f where f.tenant_id = p_tenant_id and f.entity_kind = 'inspection' and f.entity_id = i.id and f.status = 'active'), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'actor_user_id', e.actor_user_id, 'at', e.at) order by e.seq) from public.fac_events e where e.tenant_id = p_tenant_id and e.entity_kind = 'inspection' and e.entity_id = i.id), '[]'::jsonb));
end $$;

-- The scheduler: makes the preventive work orders and inspections that fall due within each schedule's lead time. Safe to run any number of times in a day.
create function public.facility_schedule_run_v1(p_tenant_id uuid, p_actor_id uuid, p_on date default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s public.fac_schedules%rowtype; v_today date := coalesce(p_on, private.fac_today()); v_made_wo integer := 0; v_made_in integer := 0; w public.fac_work_orders%rowtype; i public.fac_inspections%rowtype; v_due date; v_n integer;
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  for s in select * from public.fac_schedules x where x.tenant_id = p_tenant_id and x.active and x.next_due_on - x.lead_days <= v_today order by x.next_due_on for update skip locked loop
    continue when not private.fac_is_manager(p_tenant_id, p_actor_id, s.campus_id);
    v_due := s.next_due_on;
    if s.kind = 'preventive' then
      select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.schedule_id = s.id and x.schedule_due_on = v_due;
      if not found then
        w := private.fac_wo_insert(p_tenant_id, p_actor_id, s.campus_id, s.location_id, s.asset_id, null, s.id, null, 'preventive', s.category, s.priority, s.title, 'Scheduled maintenance due ' || v_due, false, s.estimated_cost_paise,
          case when s.team_id is not null then 'assigned' else 'approved' end, 'm23:sched:' || s.id || ':' || v_due, (v_due + 1)::timestamptz, v_due, v_due, s.team_id, null, null, false);
        v_made_wo := v_made_wo + 1;
        v_n := private.fac_notify_roles(p_tenant_id, s.campus_id, array['manager', 'technician'], 'Preventive maintenance due ' || v_due, w.wo_no || ': ' || s.title, '/portal/facilities/work-orders/' || w.id, null);
        perform private.fac_event(p_tenant_id, s.campus_id, 'schedule', s.id, 'generated', p_actor_id, jsonb_build_object('wo_no', w.wo_no, 'due', v_due));
      end if;
    else
      if not exists (select 1 from public.fac_inspections x where x.tenant_id = p_tenant_id and x.schedule_id = s.id and x.due_on = v_due) then
        i := private.fac_insp_make(p_tenant_id, p_actor_id, s.campus_id, s.location_id, s.asset_id, s.id, s.checklist_id, coalesce(s.inspection_kind, 'routine'), v_due, null, null);
        v_made_in := v_made_in + 1;
        perform private.fac_notify_roles(p_tenant_id, s.campus_id, array['manager', 'inspector'], 'Inspection due ' || v_due, i.insp_no || ': ' || s.title, '/portal/facilities/inspections/' || i.id, null);
        perform private.fac_event(p_tenant_id, s.campus_id, 'schedule', s.id, 'generated', p_actor_id, jsonb_build_object('insp_no', i.insp_no, 'due', v_due));
      end if;
    end if;
    update public.fac_schedules set next_due_on = v_due + interval_days, version = version + 1, updated_at = now() where id = s.id;
  end loop;
  return jsonb_build_object('on', v_today, 'work_orders_created', v_made_wo, 'inspections_created', v_made_in);
end $$;

-- ===========================================================================
-- 11. Safety and statutory compliance
-- ===========================================================================
create function public.facility_compliance_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_compliance%rowtype; v_id uuid := nullif(p->>'id', '')::uuid; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_ref text := nullif(p->>'document_ref', '');
begin
  if v_loc is not null then v_campus := private.fac_loc_campus(p_tenant_id, p_actor_id, v_loc); end if;
  if v_ref is not null and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and 'm25:doc:' || d.id::text = v_ref and d.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  if v_id is not null then
    select * into c from public.fac_compliance x where x.tenant_id = p_tenant_id and x.id = v_id for update;
    if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'compliance record not found' using errcode = 'P0404'; end if;
    if not private.fac_is_manager(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    begin update public.fac_compliance set expires_on = coalesce((p->>'expires_on')::date, expires_on), issued_on = coalesce((p->>'issued_on')::date, issued_on), status = coalesce(p->>'status', status), document_ref = coalesce(v_ref, document_ref), reminder_days = coalesce((p->>'reminder_days')::integer, reminder_days), last_reminded_on = null, updated_at = now() where id = c.id returning * into c;
    exception when check_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid compliance values' using errcode = '22023'; end;
  else
    if not private.fac_is_manager(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
    begin insert into public.fac_compliance (tenant_id, campus_id, location_id, kind, title, authority, issued_on, expires_on, reminder_days, document_ref, created_by)
      values (p_tenant_id, v_campus, v_loc, p->>'kind', btrim(p->>'title'), p->>'authority', (p->>'issued_on')::date, (p->>'expires_on')::date, coalesce((p->>'reminder_days')::integer, 30), v_ref, p_actor_id) returning * into c;
    exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then raise exception 'invalid compliance values' using errcode = '22023'; end;
  end if;
  perform private.fac_event(p_tenant_id, c.campus_id, 'compliance', c.id, case when v_id is null then 'created' else 'updated' end, p_actor_id, jsonb_build_object('kind', c.kind, 'expires_on', c.expires_on));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.compliance.saved', 'fac_compliance', c.id, c.campus_id, jsonb_build_object('kind', c.kind));
  return jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'expires_on', c.expires_on, 'status', c.status, 'campus_id', c.campus_id, 'location_id', c.location_id, 'document_ref', c.document_ref);
end $$;

create function public.facility_compliance_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'inspector')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'title', c.title, 'authority', c.authority, 'campus_id', c.campus_id, 'location_id', c.location_id, 'issued_on', c.issued_on, 'expires_on', c.expires_on,
       'days_left', c.expires_on - private.fac_today(), 'state', case when c.status = 'revoked' then 'revoked' when c.expires_on < private.fac_today() then 'expired' when c.expires_on - private.fac_today() <= c.reminder_days then 'expiring' else 'valid' end, 'document_ref', c.document_ref) order by c.expires_on)
     from public.fac_compliance c where c.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (p->>'campus_id' is null or c.campus_id = (p->>'campus_id')::uuid)
       and (p->>'expiring_days' is null or c.expires_on <= private.fac_today() + (p->>'expiring_days')::integer) and (p->>'kind' is null or c.kind = p->>'kind')), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 12. Spare parts: request, approval, issue from M17 stock, return
-- ===========================================================================
create function private.fac_part_json(x public.fac_parts) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'wo_id', x.wo_id, 'item_id', x.item_id, 'location_id', x.location_id, 'qty_requested', x.qty_requested, 'qty_issued', x.qty_issued, 'qty_returned', x.qty_returned, 'status', x.status, 'unit_cost_paise', x.unit_cost_paise,
    'txn_id', x.txn_id, 'requested_by', x.requested_by, 'version', x.version)
$$;

create function public.facility_part_request_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare x public.fac_parts%rowtype; w public.fac_work_orders%rowtype; v_key text := p->>'idempotency_key'; v_wo uuid := nullif(p->>'wo_id', '')::uuid; v_item uuid := nullif(p->>'item_id', '')::uuid; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_qty numeric; v_acc text; v_cost bigint; v_lc uuid; v_found boolean;
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  begin v_qty := (p->>'quantity')::numeric; exception when invalid_text_representation then raise exception 'quantity must be a number' using errcode = '22023'; end;
  if v_qty is null or v_qty <= 0 or v_qty > 100000 then raise exception 'quantity must be positive' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':fpart:' || v_key, 23));
  select * into x from public.fac_parts y where y.tenant_id = p_tenant_id and y.idempotency_key = v_key;
  if found then
    if x.requested_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return private.fac_part_json(x) || jsonb_build_object('replay', true);
  end if;
  select * into w from public.fac_work_orders y where y.tenant_id = p_tenant_id and y.id = v_wo for update;
  if not found then raise exception 'work order not found' using errcode = 'P0404'; end if;
  v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w);
  if v_acc not in ('full', 'work') then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if w.status not in ('approved', 'assigned', 'in_progress', 'on_hold') then raise exception 'parts cannot be requested for a work order that is %', w.status using errcode = 'P0409'; end if;
  select true, i.unit_cost_paise into v_found, v_cost from public.inventory_items i where i.tenant_id = p_tenant_id and i.id = v_item;
  if v_found is not true then raise exception 'inventory item not found' using errcode = 'P0404'; end if;
  select l.campus_id into v_lc from public.inventory_locations l where l.tenant_id = p_tenant_id and l.id = v_loc;
  if not found or (v_lc is not null and v_lc is distinct from w.campus_id) then raise exception 'stock location not found' using errcode = 'P0404'; end if;
  insert into public.fac_parts (tenant_id, campus_id, wo_id, item_id, location_id, qty_requested, unit_cost_paise, note, requested_by, idempotency_key)
  values (p_tenant_id, w.campus_id, w.id, v_item, v_loc, v_qty, coalesce(v_cost, 0), left(p->>'note', 300), p_actor_id, v_key) returning * into x;
  perform private.fac_event(p_tenant_id, w.campus_id, 'part', x.id, 'requested', p_actor_id, jsonb_build_object('wo', w.wo_no, 'qty', v_qty));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.part.requested', 'fac_parts', x.id, w.campus_id, jsonb_build_object('wo', w.wo_no, 'qty', v_qty));
  perform private.fac_notify_roles(p_tenant_id, w.campus_id, array['manager'], 'Spare parts requested', w.wo_no || ': ' || v_qty || ' x item', '/portal/facilities/work-orders/' || w.id, p_actor_id);
  return private.fac_part_json(x) || jsonb_build_object('replay', false);
end $$;

create function public.facility_part_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_part_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare x public.fac_parts%rowtype; v_new text;
begin
  select * into x from public.fac_parts y where y.tenant_id = p_tenant_id and y.id = p_part_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'parts request not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  v_new := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else null end;
  if v_new is null then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if x.status = v_new then return private.fac_part_json(x) || jsonb_build_object('replay', true); end if;
  if x.status <> 'requested' and not (x.status = 'approved' and v_new = 'rejected') then raise exception 'the parts request is already %', x.status using errcode = 'P0409'; end if;
  if x.requested_by = p_actor_id and not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'you cannot approve your own parts request' using errcode = 'P0409'; end if;
  if v_new = 'rejected' and (p_note is null or char_length(btrim(p_note)) < 5) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.fac_parts set status = v_new, decided_by = p_actor_id, decided_at = now(), version = version + 1 where id = x.id returning * into x;
  perform private.fac_event(p_tenant_id, x.campus_id, 'part', x.id, v_new, p_actor_id, jsonb_build_object('note', left(p_note, 200)));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.part.' || v_new, 'fac_parts', x.id, x.campus_id);
  perform private.fac_notify_user(p_tenant_id, x.requested_by, 'Parts request ' || v_new, 'Your spare-parts request was ' || v_new || '.', '/portal/facilities/work-orders/' || x.wo_id);
  return private.fac_part_json(x) || jsonb_build_object('replay', false);
end $$;

-- The stock leaves M17's store in the same transaction as the work-order cost is booked: either both happen or neither does. M17 raises P0409 when the store is short.
create function public.facility_part_issue_v1(p_tenant_id uuid, p_actor_id uuid, p_part_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare x public.fac_parts%rowtype; w public.fac_work_orders%rowtype; m jsonb; v_txn uuid; v_budget_over boolean := false;
begin
  select * into x from public.fac_parts y where y.tenant_id = p_tenant_id and y.id = p_part_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'parts request not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if x.status = 'issued' then return private.fac_part_json(x) || jsonb_build_object('replay', true); end if;
  if x.status <> 'approved' then raise exception 'only an approved parts request can be issued; it is %', x.status using errcode = 'P0409'; end if;
  select * into w from public.fac_work_orders y where y.tenant_id = p_tenant_id and y.id = x.wo_id for update;
  if w.status not in ('approved', 'assigned', 'in_progress', 'on_hold') then raise exception 'the work order is %', w.status using errcode = 'P0409'; end if;
  m := public.inventory_record_movement_at(p_tenant_id, x.item_id, x.location_id, 'issue', x.qty_requested, 'Facilities', null, w.wo_no, left('M23 spare parts for ' || w.wo_no, 300), p_actor_id, null);
  v_txn := nullif(m->>'transaction_id', '')::uuid;
  update public.fac_parts set status = 'issued', qty_issued = qty_requested, issued_by = p_actor_id, issued_at = now(), txn_id = v_txn, version = version + 1 where id = x.id returning * into x;
  insert into public.fac_costs (tenant_id, campus_id, wo_id, category, kind, amount_paise, part_id, description, status, recorded_by, idempotency_key, over_budget)
  values (p_tenant_id, x.campus_id, w.id, w.category, 'parts', round(x.qty_issued * x.unit_cost_paise)::bigint, x.id, 'Spare parts issued from stock', 'recorded', p_actor_id, 'm23:part:' || x.id, private.fac_over_budget(p_tenant_id, x.campus_id, w.category, round(x.qty_issued * x.unit_cost_paise)::bigint));
  perform private.fac_event(p_tenant_id, x.campus_id, 'part', x.id, 'issued', p_actor_id, jsonb_build_object('txn', v_txn, 'qty', x.qty_issued));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.part.issued', 'fac_parts', x.id, x.campus_id, jsonb_build_object('txn', v_txn, 'wo', w.wo_no));
  perform private.fac_notify_user(p_tenant_id, x.requested_by, 'Spare parts issued', 'Parts for ' || w.wo_no || ' are ready.', '/portal/facilities/work-orders/' || w.id);
  return private.fac_part_json(x) || jsonb_build_object('replay', false);
end $$;

create function public.facility_part_return_v1(p_tenant_id uuid, p_actor_id uuid, p_part_id uuid, p_quantity numeric, p_idempotency_key text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare x public.fac_parts%rowtype; w public.fac_work_orders%rowtype; m jsonb; v_amt bigint;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'quantity must be positive' using errcode = '22023'; end if;
  select * into x from public.fac_parts y where y.tenant_id = p_tenant_id and y.id = p_part_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'parts request not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if exists (select 1 from public.fac_costs c where c.tenant_id = p_tenant_id and c.idempotency_key = 'm23:return:' || x.id || ':' || p_idempotency_key) then return private.fac_part_json(x) || jsonb_build_object('replay', true); end if;
  if x.status <> 'issued' then raise exception 'nothing was issued on this request' using errcode = 'P0409'; end if;
  if p_quantity > x.qty_issued - x.qty_returned then raise exception 'only % can still be returned', x.qty_issued - x.qty_returned using errcode = 'P0409'; end if;
  select * into w from public.fac_work_orders y where y.tenant_id = p_tenant_id and y.id = x.wo_id for update;
  if exists (select 1 from public.fac_costs c where c.tenant_id = p_tenant_id and c.part_id = x.id and c.status in ('approved', 'posted')) then raise exception 'the cost of these parts is already approved; raise a correction instead' using errcode = 'P0409'; end if;
  m := public.inventory_record_movement_at(p_tenant_id, x.item_id, x.location_id, 'return_to_store', p_quantity, 'Facilities', null, w.wo_no, left('M23 unused parts returned from ' || w.wo_no, 300), p_actor_id, null);
  update public.fac_parts set qty_returned = qty_returned + p_quantity, version = version + 1 where id = x.id returning * into x;
  v_amt := round((x.qty_issued - x.qty_returned) * x.unit_cost_paise)::bigint;
  update public.fac_costs set amount_paise = v_amt, over_budget = private.fac_over_budget(p_tenant_id, x.campus_id, w.category, v_amt) where tenant_id = p_tenant_id and part_id = x.id and status = 'recorded';
  insert into public.fac_costs (tenant_id, campus_id, wo_id, category, kind, amount_paise, part_id, description, status, recorded_by, idempotency_key, cost_date)
  values (p_tenant_id, x.campus_id, w.id, w.category, 'other', 0, x.id, 'Unused parts returned to stock (' || p_quantity || ')', 'void', p_actor_id, 'm23:return:' || x.id || ':' || p_idempotency_key, private.fac_today());
  perform private.fac_event(p_tenant_id, x.campus_id, 'part', x.id, 'returned', p_actor_id, jsonb_build_object('qty', p_quantity, 'txn', m->>'transaction_id'));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.part.returned', 'fac_parts', x.id, x.campus_id, jsonb_build_object('qty', p_quantity));
  return private.fac_part_json(x) || jsonb_build_object('replay', false);
end $$;

create function public.facility_part_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if private.fac_role(p_tenant_id, p_actor_id) is null or not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or private.fac_has_any(p_tenant_id, p_actor_id, 'technician')) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_part_json(y) || jsonb_build_object('item', (select i.name from public.inventory_items i where i.tenant_id = y.tenant_id and i.id = y.item_id)) order by y.created_at desc) from (
    select * from public.fac_parts x where x.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id)
       and (private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id) or x.requested_by = p_actor_id) and (p->>'status' is null or x.status = p->>'status') and (p->>'wo_id' is null or x.wo_id = (p->>'wo_id')::uuid)
     order by x.created_at desc limit v_limit offset v_offset) y), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 13. Costs, budgets and posting to the ledger
-- ===========================================================================
create function private.fac_year_of(p_date date) returns text language sql immutable set search_path = '' as $$
  select case when extract(month from p_date) >= 4 then extract(year from p_date)::int || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
              else (extract(year from p_date)::int - 1) || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0') end
$$;

-- Would this cost take the category past its budget for the school year? (No budget set means no limit.)
create function private.fac_over_budget(p_tenant uuid, p_campus uuid, p_category text, p_amount bigint) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare b public.fac_budgets%rowtype; v_spent bigint;
begin
  select * into b from public.fac_budgets x where x.tenant_id = p_tenant and x.campus_id is not distinct from p_campus and x.category = p_category and x.year_label = private.fac_year_of(private.fac_today());
  if not found then return false; end if;
  select coalesce(sum(c.amount_paise), 0) into v_spent from public.fac_costs c where c.tenant_id = p_tenant and c.campus_id is not distinct from p_campus and c.category = p_category and c.status not in ('void', 'rejected') and c.cost_date between b.starts_on and b.ends_on;
  return v_spent + p_amount > b.amount_paise;
end $$;

create function private.fac_cost_json(c public.fac_costs) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'wo_id', c.wo_id, 'campus_id', c.campus_id, 'category', c.category, 'kind', c.kind, 'amount_paise', c.amount_paise, 'vendor_id', c.vendor_id, 'part_id', c.part_id, 'description', c.description, 'invoice_ref', c.invoice_ref,
    'document_ref', c.document_ref, 'cost_date', c.cost_date, 'status', c.status, 'over_budget', c.over_budget, 'recorded_by', c.recorded_by, 'approved_by', c.approved_by, 'journal_entry_id', c.journal_entry_id)
$$;

-- Who can add a cost: the manager, the assigned technician (labour and other) and the assigned contractor (their own vendor invoice).
create function public.facility_cost_add_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_costs%rowtype; w public.fac_work_orders%rowtype; v_key text := p->>'idempotency_key'; v_wo uuid := nullif(p->>'wo_id', '')::uuid; v_acc text; v_amt bigint; v_kind text := p->>'kind'; v_vendor uuid; v_ref text := nullif(p->>'document_ref', '');
begin
  if v_key is null or char_length(v_key) < 8 then raise exception 'idempotency_key is required' using errcode = '22023'; end if;
  begin v_amt := (p->>'amount_paise')::bigint; exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'amount_paise must be a whole number' using errcode = '22023'; end;
  if v_amt is null or v_amt < 0 or v_amt > 100000000000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':fcost:' || v_key, 23));
  select * into c from public.fac_costs x where x.tenant_id = p_tenant_id and x.idempotency_key = v_key;
  if found then
    if c.recorded_by <> p_actor_id then raise exception 'idempotency_key was used by someone else' using errcode = 'P0409'; end if;
    return private.fac_cost_json(c) || jsonb_build_object('replay', true);
  end if;
  select * into w from public.fac_work_orders y where y.tenant_id = p_tenant_id and y.id = v_wo for update;
  if not found then raise exception 'work order not found' using errcode = 'P0404'; end if;
  v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w);
  if v_acc not in ('full', 'work', 'contractor') then raise exception 'work order not found' using errcode = 'P0404'; end if;
  if v_kind not in ('labour', 'vendor', 'other') then raise exception 'kind must be labour, vendor or other (parts are costed when issued)' using errcode = '22023'; end if;
  if v_acc = 'contractor' and v_kind <> 'vendor' then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_acc = 'work' and v_kind = 'vendor' then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if w.status in ('closed', 'cancelled', 'rejected', 'pending_approval') then raise exception 'costs cannot be added to a work order that is %', w.status using errcode = 'P0409'; end if;
  if v_kind = 'vendor' then v_vendor := w.vendor_id; if v_vendor is null then raise exception 'the work order has no vendor' using errcode = '22023'; end if; end if;
  if v_ref is not null and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and 'm25:doc:' || d.id::text = v_ref and d.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  begin
    insert into public.fac_costs (tenant_id, campus_id, wo_id, category, kind, amount_paise, vendor_id, description, invoice_ref, document_ref, cost_date, recorded_by, idempotency_key, over_budget)
    values (p_tenant_id, w.campus_id, w.id, w.category, v_kind, v_amt, v_vendor, left(p->>'description', 300), left(p->>'invoice_ref', 60), v_ref, coalesce((p->>'cost_date')::date, private.fac_today()), p_actor_id, v_key, private.fac_over_budget(p_tenant_id, w.campus_id, w.category, v_amt)) returning * into c;
  exception when check_violation or invalid_datetime_format then raise exception 'invalid cost values' using errcode = '22023'; end;
  perform private.fac_event(p_tenant_id, w.campus_id, 'cost', c.id, 'recorded', p_actor_id, jsonb_build_object('wo', w.wo_no, 'amount', v_amt, 'kind', v_kind));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.cost.recorded', 'fac_costs', c.id, w.campus_id, jsonb_build_object('wo', w.wo_no, 'amount_paise', v_amt));
  return private.fac_cost_json(c) || jsonb_build_object('replay', false);
end $$;

-- Approve or reject a recorded cost. The person who recorded it never approves it. A cost over the approval limit or over budget needs a principal.
create function public.facility_cost_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_cost_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_costs%rowtype; v_new text;
begin
  select * into c from public.fac_costs x where x.tenant_id = p_tenant_id and x.id = p_cost_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'cost not found' using errcode = 'P0404'; end if;
  if not private.fac_is_manager(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  v_new := case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else null end;
  if v_new is null then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if c.status = v_new then return private.fac_cost_json(c) || jsonb_build_object('replay', true); end if;
  if c.status <> 'recorded' then raise exception 'the cost is already %', c.status using errcode = 'P0409'; end if;
  if c.recorded_by = p_actor_id then raise exception 'you cannot approve a cost you recorded' using errcode = 'P0409'; end if;
  if v_new = 'approved' and (c.over_budget or c.amount_paise > private.fac_threshold(p_tenant_id)) and not private.fac_is_lead(p_tenant_id, p_actor_id) then raise exception 'a cost over the approval limit or over budget needs a principal' using errcode = 'P0409'; end if;
  if v_new = 'rejected' and (p_note is null or char_length(btrim(p_note)) < 5) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.fac_costs set status = v_new, approved_by = p_actor_id, approved_at = now(), decision_note = left(btrim(p_note), 300) where id = c.id returning * into c;
  perform private.fac_event(p_tenant_id, c.campus_id, 'cost', c.id, v_new, p_actor_id, jsonb_build_object('note', left(p_note, 200)));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.cost.' || v_new, 'fac_costs', c.id, c.campus_id, jsonb_build_object('amount_paise', c.amount_paise));
  perform private.fac_notify_user(p_tenant_id, c.recorded_by, 'Cost ' || v_new, 'A cost you recorded was ' || v_new || '.', '/portal/facilities/work-orders/' || c.wo_id);
  return private.fac_cost_json(c) || jsonb_build_object('replay', false);
end $$;

-- Posting the expense is M12's job: the entry is booked there through its own function, with an idempotency key tied to this cost, so a retry or a race books it once.
create function public.facility_cost_post_v1(p_tenant_id uuid, p_actor_id uuid, p_cost_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare c public.fac_costs%rowtype; v_debit uuid := nullif(p->>'expense_account_id', '')::uuid; v_credit uuid := nullif(p->>'payable_account_id', '')::uuid; v_role text; v_je jsonb; v_je_id uuid; v_date date := coalesce((p->>'entry_date')::date, private.fac_today()); w public.fac_work_orders%rowtype;
begin
  v_role := private.fac_role(p_tenant_id, p_actor_id);
  if v_role not in ('accountant', 'principal', 'super_admin') then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  select * into c from public.fac_costs x where x.tenant_id = p_tenant_id and x.id = p_cost_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) then raise exception 'cost not found' using errcode = 'P0404'; end if;
  if c.status = 'posted' then return private.fac_cost_json(c) || jsonb_build_object('replay', true); end if;
  if c.status <> 'approved' then raise exception 'only an approved cost can be posted; it is %', c.status using errcode = 'P0409'; end if;
  if c.approved_by = p_actor_id then raise exception 'the person who approved the cost cannot post it' using errcode = 'P0409'; end if;
  if c.amount_paise = 0 then raise exception 'a zero cost has nothing to post' using errcode = '22023'; end if;
  if v_debit is null or v_credit is null or v_debit = v_credit then raise exception 'expense_account_id and payable_account_id must be two different accounts' using errcode = '22023'; end if;
  select * into w from public.fac_work_orders y where y.tenant_id = p_tenant_id and y.id = c.wo_id;
  v_je := public.post_journal_entry(p_tenant_id, v_date, 'manual', c.id, 'm23:cost:' || c.id, left('Facilities ' || w.wo_no || ' ' || coalesce(c.description, c.kind), 200),
     jsonb_build_array(jsonb_build_object('account_id', v_debit, 'debit_paise', c.amount_paise, 'credit_paise', 0), jsonb_build_object('account_id', v_credit, 'debit_paise', 0, 'credit_paise', c.amount_paise)), p_actor_id, null);
  v_je_id := coalesce(nullif(v_je->>'entry_id', '')::uuid, nullif(v_je->>'id', '')::uuid, nullif(v_je->>'journal_entry_id', '')::uuid);
  update public.fac_costs set status = 'posted', posted_by = p_actor_id, posted_at = now(), journal_entry_id = v_je_id where id = c.id returning * into c;
  perform private.fac_event(p_tenant_id, c.campus_id, 'cost', c.id, 'posted', p_actor_id, jsonb_build_object('journal_entry_id', v_je_id));
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.cost.posted', 'fac_costs', c.id, c.campus_id, jsonb_build_object('journal_entry_id', v_je_id, 'amount_paise', c.amount_paise));
  return private.fac_cost_json(c) || jsonb_build_object('replay', false);
end $$;

create function public.facility_cost_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 50), 200); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_role text := private.fac_role(p_tenant_id, p_actor_id);
begin
  if v_role is null or not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or v_role = 'accountant') then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(private.fac_cost_json(x) order by x.created_at desc) from (
    select * from public.fac_costs c where c.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (p->>'status' is null or c.status = p->>'status') and (p->>'wo_id' is null or c.wo_id = (p->>'wo_id')::uuid)
       and (p->>'campus_id' is null or c.campus_id = (p->>'campus_id')::uuid) and (p->>'category' is null or c.category = p->>'category') order by c.created_at desc limit v_limit offset v_offset) x), '[]'::jsonb));
end $$;

create function public.facility_budget_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_campus uuid := nullif(p->>'campus_id', '')::uuid; b public.fac_budgets%rowtype; v_year text := p->>'year_label'; v_start int;
begin
  if not private.fac_is_lead(p_tenant_id, p_actor_id) or not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_year is null or v_year !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'year_label must look like 2026-27' using errcode = '22023'; end if;
  v_start := substring(v_year from 1 for 4)::int;
  if (v_start + 1) % 100 <> substring(v_year from 6 for 2)::int then raise exception 'year_label must be consecutive years, like 2026-27' using errcode = '22023'; end if;
  if v_campus is not null and not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  begin
    insert into public.fac_budgets (tenant_id, campus_id, year_label, starts_on, ends_on, category, amount_paise, created_by) values (p_tenant_id, v_campus, v_year, make_date(v_start, 4, 1), make_date(v_start + 1, 3, 31), p->>'category', (p->>'amount_paise')::bigint, p_actor_id)
    on conflict (tenant_id, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid), year_label, category) do update set amount_paise = excluded.amount_paise, updated_at = now() returning * into b;
  exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'invalid budget values' using errcode = '22023'; end;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.budget.saved', 'fac_budgets', b.id, v_campus, jsonb_build_object('year', v_year, 'category', b.category, 'amount_paise', b.amount_paise));
  return jsonb_build_object('id', b.id, 'campus_id', b.campus_id, 'year_label', b.year_label, 'category', b.category, 'amount_paise', b.amount_paise);
end $$;

-- Budget against actual: for each category, what was set, what has been spent (costs not void or rejected), what is approved and posted, and what is left.
create function public.facility_budget_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_year text := coalesce(p->>'year_label', private.fac_year_of(private.fac_today())); v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_start int; v_from date; v_to date;
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or coalesce(private.fac_role(p_tenant_id, p_actor_id) = 'accountant', false)) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if v_year !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'year_label must look like 2026-27' using errcode = '22023'; end if;
  v_start := substring(v_year from 1 for 4)::int; v_from := make_date(v_start, 4, 1); v_to := make_date(v_start + 1, 3, 31);
  return jsonb_build_object('year_label', v_year, 'campus_id', v_campus, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.category) from (
    select cat.category, coalesce(b.amount_paise, 0) as budget_paise,
      coalesce(sum(c.amount_paise) filter (where c.status not in ('void', 'rejected')), 0) as spent_paise,
      coalesce(sum(c.amount_paise) filter (where c.status in ('approved', 'posted')), 0) as approved_paise,
      coalesce(sum(c.amount_paise) filter (where c.status = 'posted'), 0) as posted_paise,
      coalesce(b.amount_paise, 0) - coalesce(sum(c.amount_paise) filter (where c.status not in ('void', 'rejected')), 0) as remaining_paise
    from unnest(array['electrical', 'plumbing', 'civil', 'hvac', 'it_av', 'furniture', 'cleaning', 'safety', 'grounds', 'other']) as cat(category)
    left join public.fac_budgets b on b.tenant_id = p_tenant_id and b.category = cat.category and b.year_label = v_year and b.campus_id is not distinct from v_campus
    left join public.fac_costs c on c.tenant_id = p_tenant_id and c.category = cat.category and c.campus_id is not distinct from v_campus and c.cost_date between v_from and v_to
    group by cat.category, b.amount_paise) x), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 14. Documents (M25 files linked to facilities records)
-- ===========================================================================
create function public.facility_doc_link_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_kind text := p->>'entity_kind'; v_id uuid := nullif(p->>'entity_id', '')::uuid; v_ref text := p->>'document_ref'; v_campus uuid; f public.fac_documents%rowtype; w public.fac_work_orders%rowtype; v_acc text; v_ok boolean := false; v_found boolean := false;
begin
  if v_kind not in ('work_order', 'inspection', 'contract', 'compliance', 'request', 'location') or v_id is null or v_ref is null then raise exception 'entity_kind, entity_id and document_ref are required' using errcode = '22023'; end if;
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and 'm25:doc:' || d.id::text = v_ref and d.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  if v_kind = 'work_order' then
    select * into w from public.fac_work_orders x where x.tenant_id = p_tenant_id and x.id = v_id;
    if found then v_found := true; v_campus := w.campus_id; v_acc := private.fac_wo_access(p_tenant_id, p_actor_id, w); v_ok := v_acc in ('full', 'work', 'contractor'); end if;
  elsif v_kind = 'inspection' then select true, x.campus_id into v_found, v_campus from public.fac_inspections x where x.tenant_id = p_tenant_id and x.id = v_id; v_ok := coalesce(v_found, false) and private.fac_insp_can(p_tenant_id, p_actor_id, (select i from public.fac_inspections i where i.tenant_id = p_tenant_id and i.id = v_id));
  elsif v_kind = 'contract' then select true, x.campus_id into v_found, v_campus from public.fac_service_contracts x where x.tenant_id = p_tenant_id and x.id = v_id; v_ok := coalesce(v_found, false) and private.fac_is_manager(p_tenant_id, p_actor_id, v_campus);
  elsif v_kind = 'compliance' then select true, x.campus_id into v_found, v_campus from public.fac_compliance x where x.tenant_id = p_tenant_id and x.id = v_id; v_ok := coalesce(v_found, false) and private.fac_is_manager(p_tenant_id, p_actor_id, v_campus);
  elsif v_kind = 'request' then select true, x.campus_id into v_found, v_campus from public.fac_requests x where x.tenant_id = p_tenant_id and x.id = v_id and (x.requested_by = p_actor_id or private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id)); v_ok := coalesce(v_found, false);
  else select true, x.campus_id into v_found, v_campus from public.fac_locations x where x.tenant_id = p_tenant_id and x.id = v_id; v_ok := coalesce(v_found, false) and private.fac_is_manager(p_tenant_id, p_actor_id, v_campus); end if;
  if v_found is not true or not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then if not (v_kind = 'work_order' and v_acc = 'contractor') then raise exception 'record not found' using errcode = 'P0404'; end if; end if;
  if not v_ok then raise exception 'record not found' using errcode = 'P0404'; end if;
  begin
    insert into public.fac_documents (tenant_id, campus_id, entity_kind, entity_id, doc_kind, label, document_ref, created_by) values (p_tenant_id, v_campus, v_kind, v_id, coalesce(p->>'doc_kind', 'other'), left(p->>'label', 120), v_ref, p_actor_id) returning * into f;
  exception when unique_violation then select * into f from public.fac_documents x where x.tenant_id = p_tenant_id and x.entity_kind = v_kind and x.entity_id = v_id and x.document_ref = v_ref and x.status = 'active'; return jsonb_build_object('id', f.id, 'document_ref', f.document_ref, 'replay', true);
            when check_violation then raise exception 'invalid document values' using errcode = '22023'; end;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.document.linked', 'fac_documents', f.id, v_campus, jsonb_build_object('entity_kind', v_kind));
  return jsonb_build_object('id', f.id, 'entity_kind', f.entity_kind, 'entity_id', f.entity_id, 'doc_kind', f.doc_kind, 'document_ref', f.document_ref, 'replay', false);
end $$;

create function public.facility_doc_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_doc_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare f public.fac_documents%rowtype;
begin
  select * into f from public.fac_documents x where x.tenant_id = p_tenant_id and x.id = p_doc_id for update;
  if not found or not private.fac_campus_ok(p_tenant_id, p_actor_id, f.campus_id) then raise exception 'document link not found' using errcode = 'P0404'; end if;
  if not (private.fac_is_manager(p_tenant_id, p_actor_id, f.campus_id) or f.created_by = p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if f.status = 'removed' then return jsonb_build_object('id', f.id, 'replay', true); end if;
  update public.fac_documents set status = 'removed', removed_by = p_actor_id, removed_at = now() where id = f.id;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.document.removed', 'fac_documents', f.id, f.campus_id);
  return jsonb_build_object('id', f.id, 'replay', false);
end $$;

-- ===========================================================================
-- 15. Dashboard, reports and audit history
-- ===========================================================================
create function public.facility_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_today date := private.fac_today(); v_mgr boolean;
begin
  if private.fac_role(p_tenant_id, p_actor_id) is null or not private.fac_is_staff(p_tenant_id, p_actor_id) then raise exception 'facility_access: role' using errcode = '42501'; end if;
  if not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  v_mgr := private.fac_manager_anywhere(p_tenant_id, p_actor_id);
  if not v_mgr then
    return jsonb_build_object('scope', 'personal', 'my_open_work_orders', (select count(*) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.assigned_user_id = p_actor_id and w.status in ('assigned', 'in_progress', 'on_hold')),
      'my_open_requests', (select count(*) from public.fac_requests r where r.tenant_id = p_tenant_id and r.requested_by = p_actor_id and r.status in ('submitted', 'approved')),
      'my_inspections_due', (select count(*) from public.fac_inspections i where i.tenant_id = p_tenant_id and i.inspector_id = p_actor_id and i.status in ('scheduled', 'in_progress')));
  end if;
  return jsonb_build_object('scope', 'facilities', 'campus_id', v_campus,
    'requests_waiting', (select count(*) from public.fac_requests r where r.tenant_id = p_tenant_id and r.status = 'submitted' and private.fac_campus_ok(p_tenant_id, p_actor_id, r.campus_id) and (v_campus is null or r.campus_id = v_campus)),
    'work_orders_by_status', coalesce((select jsonb_object_agg(s.status, s.n) from (select w.status, count(*) n from public.fac_work_orders w where w.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus)
        and w.status in ('pending_approval', 'approved', 'assigned', 'in_progress', 'on_hold', 'completed') group by w.status) s), '{}'::jsonb),
    'overdue_work_orders', (select count(*) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.status in ('approved', 'assigned', 'in_progress', 'on_hold') and w.due_by < now() and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus)),
    'open_emergencies', (select count(*) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.emergency and w.status not in ('closed', 'cancelled') and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus)),
    'emergencies_to_review', (select count(*) from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.emergency and w.emergency_reviewed_at is null and w.status not in ('cancelled') and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus)),
    'inspections_due_week', (select count(*) from public.fac_inspections i where i.tenant_id = p_tenant_id and i.status in ('scheduled', 'in_progress') and i.due_on <= v_today + 7 and private.fac_campus_ok(p_tenant_id, p_actor_id, i.campus_id) and (v_campus is null or i.campus_id = v_campus)),
    'preventive_due_30d', (select count(*) from public.fac_schedules s where s.tenant_id = p_tenant_id and s.active and s.next_due_on <= v_today + 30 and private.fac_campus_ok(p_tenant_id, p_actor_id, s.campus_id) and (v_campus is null or s.campus_id = v_campus)),
    'compliance_expiring_60d', (select count(*) from public.fac_compliance c where c.tenant_id = p_tenant_id and c.status = 'active' and c.expires_on <= v_today + 60 and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (v_campus is null or c.campus_id = v_campus)),
    'contracts_expiring_60d', (select count(*) from public.fac_service_contracts c where c.tenant_id = p_tenant_id and c.status = 'active' and c.ends_on <= v_today + 60 and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (v_campus is null or c.campus_id = v_campus)),
    'locations_down', (select count(*) from public.fac_downtime d where d.tenant_id = p_tenant_id and d.ended_at is null and private.fac_campus_ok(p_tenant_id, p_actor_id, d.campus_id) and (v_campus is null or d.campus_id = v_campus)),
    'unsafe_locations', (select count(*) from public.fac_locations l where l.tenant_id = p_tenant_id and l.condition = 'unsafe' and private.fac_campus_ok(p_tenant_id, p_actor_id, l.campus_id) and (v_campus is null or l.campus_id = v_campus)),
    'parts_waiting', (select count(*) from public.fac_parts x where x.tenant_id = p_tenant_id and x.status in ('requested', 'approved') and private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) and (v_campus is null or x.campus_id = v_campus)),
    'costs_to_approve', (select count(*) from public.fac_costs c where c.tenant_id = p_tenant_id and c.status = 'recorded' and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (v_campus is null or c.campus_id = v_campus)));
end $$;

create function public.facility_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce((p->>'from')::date, private.fac_today() - 30); v_to date := coalesce((p->>'to')::date, private.fac_today()); v_campus uuid := nullif(p->>'campus_id', '')::uuid;
begin
  if not (private.fac_manager_anywhere(p_tenant_id, p_actor_id) or coalesce(private.fac_role(p_tenant_id, p_actor_id) = 'accountant', false)) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  if v_to < v_from or v_to - v_from > 800 then raise exception 'the period is invalid' using errcode = '22023'; end if;
  if not private.fac_campus_ok(p_tenant_id, p_actor_id, v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('from', v_from, 'to', v_to,
    'by_category', coalesce((select jsonb_agg(to_jsonb(x) order by x.category) from (select w.category, count(*) as opened, count(*) filter (where w.status in ('completed', 'closed')) as completed, count(*) filter (where w.kind = 'emergency') as emergencies,
        count(*) filter (where w.kind = 'preventive') as preventive, count(*) filter (where w.kind in ('corrective', 'inspection_followup')) as corrective,
        round(avg(extract(epoch from (w.completed_at - w.created_at)) / 3600.0) filter (where w.completed_at is not null)::numeric, 1) as avg_hours_to_complete
      from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.created_at::date between v_from and v_to and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus) group by w.category) x), '[]'::jsonb),
    'by_vendor', coalesce((select jsonb_agg(to_jsonb(x) order by x.spend_paise desc) from (select v.id as vendor_id, v.name, count(distinct w.id) as work_orders, coalesce(sum(c.amount_paise) filter (where c.status not in ('void', 'rejected')), 0) as spend_paise
      from public.fac_work_orders w join public.vendors v on v.tenant_id = w.tenant_id and v.id = w.vendor_id left join public.fac_costs c on c.tenant_id = w.tenant_id and c.wo_id = w.id and c.kind = 'vendor'
      where w.tenant_id = p_tenant_id and w.created_at::date between v_from and v_to and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus) group by v.id, v.name) x), '[]'::jsonb),
    'inspections', coalesce((select jsonb_object_agg(coalesce(i.outcome, i.status), i.n) from (select outcome, status, count(*) n from public.fac_inspections i2 where i2.tenant_id = p_tenant_id and i2.due_on between v_from and v_to and private.fac_campus_ok(p_tenant_id, p_actor_id, i2.campus_id) and (v_campus is null or i2.campus_id = v_campus) group by outcome, status) i), '{}'::jsonb),
    'repeat_breakdowns', coalesce((select jsonb_agg(to_jsonb(x) order by x.breakdowns desc) from (select w.asset_id, a.asset_tag, a.name, count(*) as breakdowns from public.fac_work_orders w join public.fixed_assets a on a.tenant_id = w.tenant_id and a.id = w.asset_id
      where w.tenant_id = p_tenant_id and w.kind in ('corrective', 'emergency') and w.created_at::date between v_from and v_to and private.fac_campus_ok(p_tenant_id, p_actor_id, w.campus_id) and (v_campus is null or w.campus_id = v_campus) group by w.asset_id, a.asset_tag, a.name having count(*) >= 2 limit 20) x), '[]'::jsonb),
    'cost_total_paise', (select coalesce(sum(c.amount_paise), 0) from public.fac_costs c where c.tenant_id = p_tenant_id and c.status not in ('void', 'rejected') and c.cost_date between v_from and v_to and private.fac_campus_ok(p_tenant_id, p_actor_id, c.campus_id) and (v_campus is null or c.campus_id = v_campus)));
end $$;

-- Every recorded event on a record, newest last. Managers see the whole record; the event's kind and time are all a contractor or a requester would get from facility_wo_get_v1.
create function public.facility_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(coalesce((p->>'limit')::integer, 100), 500); v_offset integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  return jsonb_build_object('limit', v_limit, 'offset', v_offset, 'items', coalesce((select jsonb_agg(jsonb_build_object('seq', e.seq, 'entity_kind', e.entity_kind, 'entity_id', e.entity_id, 'campus_id', e.campus_id, 'kind', e.kind, 'actor_user_id', e.actor_user_id, 'detail', e.detail, 'at', e.at) order by e.seq) from (
    select * from public.fac_events x where x.tenant_id = p_tenant_id and private.fac_campus_ok(p_tenant_id, p_actor_id, x.campus_id) and private.fac_is_manager(p_tenant_id, p_actor_id, x.campus_id)
       and (p->>'entity_kind' is null or x.entity_kind = p->>'entity_kind') and (p->>'entity_id' is null or x.entity_id = (p->>'entity_id')::uuid) and (p->>'campus_id' is null or x.campus_id = (p->>'campus_id')::uuid)
       and (p->>'actor_user_id' is null or x.actor_user_id = (p->>'actor_user_id')::uuid) and (p->>'from' is null or x.at >= (p->>'from')::timestamptz) and (p->>'to' is null or x.at < (p->>'to')::timestamptz)
     order by x.seq desc limit v_limit offset v_offset) e), '[]'::jsonb));
end $$;

-- The daily job: schedules, expiry reminders and overdue notices. Run once a day per school; running it again the same day only repeats the (idempotent) schedule step.
create function public.facility_maintenance_v1(p_tenant_id uuid, p_actor_id uuid, p_on date default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := coalesce(p_on, private.fac_today()); v_sched jsonb; c record; v_comp integer := 0; v_con integer := 0; v_over integer := 0; v_sum jsonb; v_first boolean;
begin
  if not private.fac_manager_anywhere(p_tenant_id, p_actor_id) then raise exception 'facility_access: not permitted' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':fmaint:' || v_today, 23));
  v_sched := public.facility_schedule_run_v1(p_tenant_id, p_actor_id, v_today);
  for c in select * from public.fac_compliance x where x.tenant_id = p_tenant_id and x.status = 'active' and x.expires_on - x.reminder_days <= v_today and (x.last_reminded_on is null or x.last_reminded_on < v_today - 6) for update loop
    perform private.fac_notify_roles(p_tenant_id, c.campus_id, array['manager', 'inspector'], case when c.expires_on < v_today then 'Compliance EXPIRED: ' else 'Compliance expiring: ' end || c.title, 'Expires on ' || c.expires_on, '/portal/facilities/compliance/' || c.id, null);
    update public.fac_compliance set last_reminded_on = v_today where id = c.id; v_comp := v_comp + 1;
  end loop;
  for c in select * from public.fac_service_contracts x where x.tenant_id = p_tenant_id and x.status = 'active' and x.ends_on - x.reminder_days <= v_today and (x.last_reminded_on is null or x.last_reminded_on < v_today - 6) for update loop
    perform private.fac_notify_roles(p_tenant_id, c.campus_id, array['manager'], case when c.ends_on < v_today then 'Service contract ended: ' else 'Service contract ending: ' end || c.title, 'Ends on ' || c.ends_on, '/portal/facilities/contracts/' || c.id, null);
    update public.fac_service_contracts set last_reminded_on = v_today where id = c.id; v_con := v_con + 1;
  end loop;
  select count(*) into v_over from public.fac_work_orders w where w.tenant_id = p_tenant_id and w.status in ('approved', 'assigned', 'in_progress', 'on_hold') and w.due_by < v_today::timestamptz;
  v_sum := jsonb_build_object('schedule', v_sched, 'compliance_reminders', v_comp, 'contract_reminders', v_con, 'overdue_work_orders', v_over);
  insert into public.fac_runs (tenant_id, run_date, summary, run_by) values (p_tenant_id, v_today, v_sum, p_actor_id) on conflict (tenant_id, run_date) do update set summary = excluded.summary;
  perform private.fac_audit(p_tenant_id, p_actor_id, 'facilities.maintenance.run', 'fac_runs', p_tenant_id, null, v_sum);
  return v_sum;
end $$;

-- ===========================================================================
-- 16. Function privileges: service role only
-- ===========================================================================
revoke all on function private.fac_append_only() from public, anon, authenticated;
revoke all on function private.fac_today() from public, anon, authenticated;
revoke all on function private.fac_role(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_is_lead(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_is_contractor_only(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_is_staff(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_campus_ok(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_has(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function private.fac_has_any(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.fac_is_manager(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_manager_anywhere(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_vendors_of(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_threshold(uuid) from public, anon, authenticated;
revoke all on function private.fac_audit(uuid, uuid, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.fac_event(uuid, uuid, text, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.fac_next_no(uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.fac_notify_roles(uuid, uuid, text[], text, text, text, uuid) from public, anon, authenticated;
revoke all on function private.fac_notify_user(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.fac_loc_campus(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_asset_campus(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_target_campus(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_wo_access(uuid, uuid, public.fac_work_orders) from public, anon, authenticated;
revoke all on function public.facility_settings_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_settings_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_staff_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_staff_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_staff_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_staff_list_v1(uuid, uuid) to service_role;
revoke all on function public.facility_team_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_team_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_team_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_team_list_v1(uuid, uuid) to service_role;
revoke all on function public.facility_vendor_user_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_vendor_user_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_vendor_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_vendor_list_v1(uuid, uuid) to service_role;
revoke all on function private.fac_loc_json(public.fac_locations) from public, anon, authenticated;
revoke all on function public.facility_location_save_v1(uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.facility_location_save_v1(uuid, uuid, jsonb, integer) to service_role;
revoke all on function public.facility_location_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_location_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_location_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_location_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_condition_set_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.facility_condition_set_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.facility_asset_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_asset_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_contract_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_contract_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_contract_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_contract_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function private.fac_req_json(public.fac_requests) from public, anon, authenticated;
revoke all on function public.facility_request_submit_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_request_submit_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_request_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_request_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_request_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_request_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_request_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.facility_request_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.facility_request_cancel_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.facility_request_cancel_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function private.fac_wo_json(public.fac_work_orders, text) from public, anon, authenticated;
revoke all on function private.fac_wo_insert(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, boolean, bigint, text, text, timestamptz, date, date, uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.fac_check_vendor(uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_check_tech(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.fac_open_downtime(uuid, uuid, uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.facility_wo_create_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_wo_create_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_wo_approve_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.facility_wo_approve_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.facility_wo_assign_v1(uuid, uuid, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.facility_wo_assign_v1(uuid, uuid, uuid, jsonb, integer) to service_role;
revoke all on function private.fac_notify_vendor(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.fac_close_downtime(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.facility_wo_transition_v1(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.facility_wo_transition_v1(uuid, uuid, uuid, text, jsonb) to service_role;
revoke all on function public.facility_wo_note_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.facility_wo_note_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.facility_wo_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_wo_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_wo_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_wo_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_emergency_declare_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_emergency_declare_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_emergency_review_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.facility_emergency_review_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.facility_downtime_open_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_downtime_open_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_downtime_close_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_downtime_close_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_availability_report_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_availability_report_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_checklist_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_checklist_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_checklist_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_checklist_list_v1(uuid, uuid) to service_role;
revoke all on function public.facility_schedule_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_schedule_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_schedule_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_schedule_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function private.fac_insp_json(public.fac_inspections) from public, anon, authenticated;
revoke all on function private.fac_insp_make(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, date, uuid, text) from public, anon, authenticated;
revoke all on function public.facility_inspection_schedule_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_inspection_schedule_v1(uuid, uuid, jsonb) to service_role;
revoke all on function private.fac_insp_can(uuid, uuid, public.fac_inspections) from public, anon, authenticated;
revoke all on function public.facility_inspection_start_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_inspection_start_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_inspection_complete_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_inspection_complete_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_inspection_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_inspection_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_inspection_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_inspection_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_schedule_run_v1(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.facility_schedule_run_v1(uuid, uuid, date) to service_role;
revoke all on function public.facility_compliance_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_compliance_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_compliance_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_compliance_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function private.fac_part_json(public.fac_parts) from public, anon, authenticated;
revoke all on function public.facility_part_request_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_part_request_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_part_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.facility_part_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.facility_part_issue_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_part_issue_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_part_return_v1(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.facility_part_return_v1(uuid, uuid, uuid, numeric, text) to service_role;
revoke all on function public.facility_part_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_part_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function private.fac_year_of(date) from public, anon, authenticated;
revoke all on function private.fac_over_budget(uuid, uuid, text, bigint) from public, anon, authenticated;
revoke all on function private.fac_cost_json(public.fac_costs) from public, anon, authenticated;
revoke all on function public.facility_cost_add_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_cost_add_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_cost_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.facility_cost_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.facility_cost_post_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_cost_post_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_cost_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_cost_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_budget_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_budget_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_budget_report_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_budget_report_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_doc_link_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_doc_link_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_doc_remove_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.facility_doc_remove_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.facility_dashboard_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_dashboard_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_report_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_report_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_audit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.facility_audit_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.facility_maintenance_v1(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.facility_maintenance_v1(uuid, uuid, date) to service_role;
