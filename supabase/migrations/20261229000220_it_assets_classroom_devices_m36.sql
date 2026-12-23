-- Module 36: IT Assets & Classroom Devices.
-- Built on the M34 branch. Reuses, never duplicates: M3 students, M13 staff_profiles, M17 vendors and fixed_assets (finance/procurement record), M23 fac_locations (rooms),
-- M25 documents, M27 roles, M28 campus scope, M18 notices, M30 connections. M36 is authoritative for an IT asset's lifecycle once registered.
-- No password, unlock code, activation key or provider secret is ever stored: free text is refused if it looks like one, and a licence keeps only a reference to a secret manager entry.
-- Posture has two sources and they are never merged: what a person typed (manual) and what an M30 connection supplied (provider). Only provider data can read as verified.

-- ---- duties and settings ----------------------------------------------------
create table public.itm_duties (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('it_admin', 'campus_it_admin', 'asset_manager', 'technician', 'classroom_coordinator', 'department_manager', 'finance_viewer', 'auditor', 'external_technician')),
  campus_id uuid, status text not null default 'active' check (status in ('active', 'ended')),
  expires_at timestamptz, granted_by uuid not null, ended_by uuid, created_at timestamptz not null default now(), ended_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  check ((status = 'ended') = (ended_at is not null)),
  check (role <> 'campus_it_admin' or campus_id is not null),
  check (role <> 'external_technician' or expires_at is not null)
);
create unique index itm_duties_live_uq on public.itm_duties (tenant_id, user_id, role, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';
create table public.itm_settings (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  allow_student_assignment boolean not null default false, updated_by uuid, updated_at timestamptz not null default now(), primary key (tenant_id)
);

-- ---- the registry -----------------------------------------------------------
create table public.itm_assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid not null, asset_tag text not null check (asset_tag ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120), description text check (description is null or char_length(description) <= 600),
  type text not null check (type in ('desktop', 'laptop', 'tablet', 'chromebook', 'interactive_panel', 'projector', 'display', 'printer', 'scanner', 'server', 'network_switch', 'wifi_ap', 'av_equipment', 'lab_computer', 'other')),
  type_label text check (type_label is null or char_length(type_label) between 2 and 60), check (type <> 'other' or type_label is not null),
  manufacturer text check (manufacturer is null or char_length(manufacturer) <= 80), model text check (model is null or char_length(model) <= 80),
  serial_no text check (serial_no is null or serial_no ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,59}$'),
  purchase_date date, commissioned_on date, warranty_expires_on date, warranty_note text check (warranty_note is null or char_length(warranty_note) <= 300),
  vendor_id uuid, purchase_ref text check (purchase_ref is null or char_length(purchase_ref) <= 80), fixed_asset_id uuid,
  location_id uuid, location_note text check (location_note is null or char_length(location_note) <= 200),
  condition text not null default 'good' check (condition in ('new', 'good', 'fair', 'poor', 'damaged')),
  op_status text not null default 'operational' check (op_status in ('operational', 'degraded', 'down', 'unavailable')),
  lifecycle text not null default 'registered' check (lifecycle in ('received', 'registered', 'configured', 'available', 'assigned', 'in_service', 'under_repair', 'unavailable', 'returned', 'retired', 'disposed')),
  restricted boolean not null default false, restricted_reason text check (restricted_reason is null or char_length(restricted_reason) <= 200),
  retire_requested_by uuid, retire_requested_at timestamptz, retire_reason text check (retire_reason is null or char_length(retire_reason) <= 300),
  retired_by uuid, retired_at timestamptz,
  wipe_status text not null default 'not_recorded' check (wipe_status in ('not_recorded', 'not_applicable', 'confirmed', 'not_confirmed')), wipe_ref text check (wipe_ref is null or char_length(wipe_ref) <= 100), wipe_by uuid, wipe_at timestamptz,
  disposal_method text check (disposal_method is null or char_length(disposal_method) <= 100), disposed_by uuid, disposed_at timestamptz,
  version integer not null default 1, idempotency_key text, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id),
  foreign key (tenant_id, fixed_asset_id) references public.fixed_assets (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  check (wipe_status <> 'confirmed' or (wipe_ref is not null and wipe_by is not null and wipe_at is not null)),
  check (lifecycle <> 'disposed' or (wipe_status <> 'not_recorded' and disposed_at is not null))
);
create unique index itm_assets_tag_uq on public.itm_assets (tenant_id, lower(asset_tag));
create unique index itm_assets_serial_uq on public.itm_assets (tenant_id, lower(coalesce(manufacturer, '')), lower(serial_no)) where serial_no is not null;
create unique index itm_assets_fixed_uq on public.itm_assets (tenant_id, fixed_asset_id) where fixed_asset_id is not null;
create unique index itm_assets_idem_uq on public.itm_assets (tenant_id, idempotency_key) where idempotency_key is not null;
create index itm_assets_campus_idx on public.itm_assets (tenant_id, campus_id, lifecycle);
create index itm_assets_loc_idx on public.itm_assets (tenant_id, location_id);
create table public.itm_lifecycle (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, from_state text, to_state text not null, reason text check (reason is null or char_length(reason) <= 300), actor_user_id uuid, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id)
);
create index itm_lifecycle_idx on public.itm_lifecycle (tenant_id, asset_id, created_at);
create table public.itm_audit (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default clock_timestamp(), action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid, campus_id uuid, asset_id uuid, ref_type text, ref_id uuid,
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 1500)
);
create index itm_audit_idx on public.itm_audit (tenant_id, occurred_at desc);
create index itm_audit_asset_idx on public.itm_audit (tenant_id, asset_id, occurred_at desc);

-- ---- assignment, relocation, inspection -------------------------------------
create table public.itm_assignments (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, kind text not null check (kind in ('staff', 'room', 'lab', 'student')),
  staff_id uuid, location_id uuid, student_id uuid,
  status text not null default 'active' check (status in ('active', 'returned', 'transferred')),
  issued_on date not null default current_date, issue_condition text not null check (issue_condition in ('new', 'good', 'fair', 'poor', 'damaged')),
  accessories text[] not null default '{}' check (cardinality(accessories) <= 15), reason text check (reason is null or char_length(reason) <= 300),
  ack_at timestamptz, ack_by_user uuid, ack_kind text check (ack_kind in ('self', 'recorded_by_issuer')),
  returned_on date, return_condition text check (return_condition in ('new', 'good', 'fair', 'poor', 'damaged')), return_note text check (return_note is null or char_length(return_note) <= 300),
  assigned_by uuid not null, idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default now(), closed_at timestamptz,
  unique (tenant_id, id), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id),
  foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id),
  check ((kind = 'staff') = (staff_id is not null)), check ((kind in ('room', 'lab')) = (location_id is not null)), check ((kind = 'student') = (student_id is not null)),
  check ((status = 'active') = (closed_at is null))
);
create unique index itm_assign_one_active_uq on public.itm_assignments (tenant_id, asset_id) where status = 'active';
create index itm_assign_staff_idx on public.itm_assignments (tenant_id, staff_id) where status = 'active';
create index itm_assign_loc_idx on public.itm_assignments (tenant_id, location_id) where status = 'active';
create table public.itm_relocations (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, from_campus_id uuid, to_campus_id uuid not null, from_location_id uuid, to_location_id uuid, reason text not null check (char_length(btrim(reason)) between 3 and 300),
  moved_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id)
);
create index itm_reloc_idx on public.itm_relocations (tenant_id, asset_id, created_at);
create table public.itm_inspections (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, condition text not null check (condition in ('new', 'good', 'fair', 'poor', 'damaged')), end_of_life boolean not null default false, replace_recommended boolean not null default false,
  note text check (note is null or char_length(note) <= 400), inspected_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id)
);
create index itm_insp_idx on public.itm_inspections (tenant_id, asset_id, created_at);

-- ---- classrooms and laboratories (the room itself stays in M23 fac_locations) ---
create table public.itm_room_profiles (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid not null, kind text not null check (kind in ('classroom', 'smart_classroom', 'lab', 'other')), config_note text check (config_note is null or char_length(config_note) <= 400),
  network_asset_id uuid, updated_by uuid not null, updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, location_id), foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  foreign key (tenant_id, network_asset_id) references public.itm_assets (tenant_id, id)
);
create table public.itm_readiness (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  location_id uuid not null, display_ok boolean not null, audio_ok boolean not null, network_ok boolean not null, power_ok boolean not null, ready boolean not null,
  note text check (note is null or char_length(note) <= 300), checked_by uuid not null, checked_on date not null default current_date, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, location_id) references public.fac_locations (tenant_id, id),
  check (ready = (display_ok and audio_ok and network_ok and power_ok))
);
create index itm_ready_idx on public.itm_readiness (tenant_id, location_id, created_at desc);

-- ---- service desk (IT device faults only; building faults are M23's) -----------
create table public.itm_tickets (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid not null, ticket_no text not null, asset_id uuid, kind text not null check (kind in ('fault', 'support_request', 'repair')),
  status text not null default 'open' check (status in ('open', 'assigned', 'diagnosing', 'awaiting_vendor', 'repaired', 'verified', 'closed', 'cancelled')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')), title text not null check (char_length(btrim(title)) between 3 and 150),
  description text check (description is null or char_length(description) <= 800), reporter_user_id uuid not null,
  technician_user_id uuid, diagnosis text check (diagnosis is null or char_length(diagnosis) <= 800), vendor_id uuid, vendor_ref text check (vendor_ref is null or char_length(vendor_ref) <= 80),
  replace_recommended boolean not null default false, facilities_request_id uuid, downtime_from timestamptz, downtime_to timestamptz,
  resolution text check (resolution is null or char_length(resolution) <= 800), verified_by uuid, verified_at timestamptz, version integer not null default 1,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), closed_at timestamptz,
  unique (tenant_id, id), unique (tenant_id, ticket_no), unique (tenant_id, idempotency_key),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id), foreign key (tenant_id, facilities_request_id) references public.fac_requests (tenant_id, id),
  check (downtime_to is null or downtime_from is null or downtime_to >= downtime_from), check (verified_by is null or verified_by is distinct from technician_user_id)
);
create index itm_tickets_idx on public.itm_tickets (tenant_id, status, created_at desc);
create index itm_tickets_asset_idx on public.itm_tickets (tenant_id, asset_id);
create table public.itm_ticket_events (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  ticket_id uuid not null, kind text not null check (kind in ('created', 'status', 'assign', 'diagnosis', 'vendor', 'downtime', 'note', 'verified')), body text check (body is null or char_length(body) <= 800),
  actor_user_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, ticket_id) references public.itm_tickets (tenant_id, id)
);
create index itm_tev_idx on public.itm_ticket_events (tenant_id, ticket_id, created_at);

-- ---- warranty, AMC, vendors (vendors themselves stay in M17) ----------------------
create table public.itm_contracts (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid not null, kind text not null check (kind in ('extended_warranty', 'amc', 'support')), asset_id uuid, vendor_id uuid, provider_name text check (provider_name is null or char_length(provider_name) <= 120),
  reference text check (reference is null or char_length(reference) <= 80), coverage text check (coverage is null or char_length(coverage) <= 400), contact_ref text check (contact_ref is null or char_length(contact_ref) <= 120),
  starts_on date not null, ends_on date not null, status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  remind_days integer not null default 30 check (remind_days between 1 and 365), last_reminded_on date, created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id), check (ends_on >= starts_on), check (vendor_id is not null or provider_name is not null)
);
create index itm_contracts_idx on public.itm_contracts (tenant_id, ends_on) where status = 'active';
create table public.itm_vendor_reviews (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  vendor_id uuid not null, ticket_id uuid, rating integer not null check (rating between 1 and 5), note text check (note is null or char_length(note) <= 300), reviewed_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id), foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id), foreign key (tenant_id, ticket_id) references public.itm_tickets (tenant_id, id)
);

-- ---- software and licences (no key is ever stored) ---------------------------------
create table public.itm_software (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120), publisher text check (publisher is null or char_length(publisher) <= 120), version text check (version is null or char_length(version) <= 40),
  category text not null default 'application' check (category in ('operating_system', 'application', 'security', 'learning', 'utility', 'other')), status text not null default 'active' check (status in ('active', 'retired')),
  created_by uuid not null, created_at timestamptz not null default now(), unique (tenant_id, id)
);
create unique index itm_software_uq on public.itm_software (tenant_id, lower(name), lower(coalesce(version, '')));
create table public.itm_licences (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  software_id uuid not null, campus_id uuid, licence_type text not null check (licence_type in ('per_device', 'per_user', 'site', 'subscription', 'open_source')), seats integer check (seats is null or seats between 1 and 1000000),
  valid_from date, valid_to date, vendor_id uuid, purchase_ref text check (purchase_ref is null or char_length(purchase_ref) <= 80),
  secret_ref text check (secret_ref is null or secret_ref ~ '^[a-z0-9][a-z0-9:/_-]{2,99}$'),
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')), remind_days integer not null default 30 check (remind_days between 1 and 365), last_reminded_on date,
  created_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, software_id) references public.itm_software (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, vendor_id) references public.vendors (tenant_id, id), check (valid_to is null or valid_from is null or valid_to >= valid_from),
  check (licence_type in ('site', 'open_source') or seats is not null)
);
create index itm_lic_idx on public.itm_licences (tenant_id, valid_to) where status = 'active';
create table public.itm_installs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  licence_id uuid not null, asset_id uuid, user_id uuid, source text not null default 'manual' check (source in ('manual', 'provider')), connection_id uuid,
  installed_on date not null default current_date, removed_on date, recorded_by uuid, created_at timestamptz not null default now(),
  unique (tenant_id, id), foreign key (tenant_id, licence_id) references public.itm_licences (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id),
  check (asset_id is not null or user_id is not null), check (source <> 'provider' or connection_id is not null), check (removed_on is null or removed_on >= installed_on)
);
create unique index itm_installs_live_uq on public.itm_installs (tenant_id, licence_id, coalesce(asset_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid)) where removed_on is null;

-- ---- security posture (manual and provider are separate rows and never merged) ----
create table public.itm_posture (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, source text not null check (source in ('manual', 'provider')), connection_id uuid,
  encryption text not null default 'unknown' check (encryption in ('unknown', 'enabled', 'disabled')), os_name text check (os_name is null or char_length(os_name) <= 60), os_version text check (os_version is null or char_length(os_version) <= 60),
  patch_status text not null default 'unknown' check (patch_status in ('unknown', 'current', 'behind', 'critical')), endpoint_protection text not null default 'unknown' check (endpoint_protection in ('unknown', 'active', 'inactive', 'absent')),
  compliance text not null default 'unknown' check (compliance in ('unknown', 'compliant', 'non_compliant')), risk_class text not null default 'unclassified' check (risk_class in ('unclassified', 'low', 'medium', 'high')),
  last_checkin timestamptz, recorded_by uuid, updated_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, asset_id, source), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, connection_id) references public.int_connections (tenant_id, id), check ((source = 'provider') = (connection_id is not null))
);
create table public.itm_incidents (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, kind text not null check (kind in ('lost', 'stolen', 'compromised', 'other')), status text not null default 'reported' check (status in ('reported', 'confirmed', 'recovered', 'closed')),
  security_ref text check (security_ref is null or char_length(security_ref) <= 80), note text check (note is null or char_length(note) <= 400), reported_by uuid not null, resolved_by uuid, resolution_note text check (resolution_note is null or char_length(resolution_note) <= 300),
  created_at timestamptz not null default now(), closed_at timestamptz, unique (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id)
);
create index itm_inc_idx on public.itm_incidents (tenant_id, asset_id, status);
create table public.itm_revocations (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  asset_id uuid not null, reason text not null check (char_length(btrim(reason)) between 3 and 300), status text not null default 'requested' check (status in ('requested', 'actioned', 'declined')),
  requested_by uuid not null, decided_by uuid, decision_note text check (decision_note is null or char_length(decision_note) <= 300), created_at timestamptz not null default now(), decided_at timestamptz,
  unique (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id)
);

-- ---- physical verification ---------------------------------------------------------
create table public.itm_audit_campaigns (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  campus_id uuid not null, name text not null check (char_length(btrim(name)) between 3 and 120), scope_type text check (scope_type is null or scope_type in ('chromebook', 'laptop', 'desktop', 'tablet', 'lab_computer', 'projector', 'interactive_panel', 'printer', 'network_switch', 'wifi_ap', 'av_equipment', 'display', 'scanner', 'server', 'other')),
  status text not null default 'draft' check (status in ('draft', 'open', 'submitted', 'approved', 'closed')), due_on date, created_by uuid not null, approved_by uuid, approved_at timestamptz, closed_at timestamptz,
  created_at timestamptz not null default now(), unique (tenant_id, id), foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id), check (approved_by is null or approved_by <> created_by)
);
create table public.itm_audit_items (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  campaign_id uuid not null, asset_id uuid not null, assigned_to uuid, expected_location_id uuid, expected_serial text,
  result text not null default 'pending' check (result in ('pending', 'verified', 'missing', 'location_mismatch', 'serial_mismatch', 'condition_issue')),
  found_location_id uuid, found_serial text, condition text check (condition in ('new', 'good', 'fair', 'poor', 'damaged')), note text check (note is null or char_length(note) <= 300),
  verified_by uuid, verified_at timestamptz, resolution text check (resolution is null or char_length(resolution) <= 300), resolved_by uuid, resolved_at timestamptz,
  unique (tenant_id, id), unique (tenant_id, campaign_id, asset_id), foreign key (tenant_id, campaign_id) references public.itm_audit_campaigns (tenant_id, id), foreign key (tenant_id, asset_id) references public.itm_assets (tenant_id, id),
  foreign key (tenant_id, expected_location_id) references public.fac_locations (tenant_id, id), foreign key (tenant_id, found_location_id) references public.fac_locations (tenant_id, id)
);
create index itm_aitems_idx on public.itm_audit_items (tenant_id, campaign_id, result);

-- ---- documents (M25 keeps the file; the parent is authorised first) -------------------
create table public.itm_documents (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade,
  ref_type text not null check (ref_type in ('asset', 'contract', 'licence', 'ticket')), ref_id uuid not null, document_id uuid not null,
  kind text not null check (kind in ('invoice', 'warranty', 'contract', 'licence', 'service_report', 'disposal', 'other')), linked_by uuid not null, created_at timestamptz not null default now(),
  unique (tenant_id, id), unique (tenant_id, ref_type, ref_id, document_id), foreign key (tenant_id, document_id) references public.documents (tenant_id, id)
);

-- ---- locked down ---------------------------------------------------------------------
alter table public.itm_duties enable row level security; alter table public.itm_duties force row level security;
revoke all on public.itm_duties from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_duties to service_role;
alter table public.itm_settings enable row level security; alter table public.itm_settings force row level security;
revoke all on public.itm_settings from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_settings to service_role;
alter table public.itm_assets enable row level security; alter table public.itm_assets force row level security;
revoke all on public.itm_assets from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_assets to service_role;
alter table public.itm_lifecycle enable row level security; alter table public.itm_lifecycle force row level security;
revoke all on public.itm_lifecycle from public, anon, authenticated, service_role; grant select, insert on public.itm_lifecycle to service_role;
alter table public.itm_audit enable row level security; alter table public.itm_audit force row level security;
revoke all on public.itm_audit from public, anon, authenticated, service_role; grant select, insert on public.itm_audit to service_role;
alter table public.itm_assignments enable row level security; alter table public.itm_assignments force row level security;
revoke all on public.itm_assignments from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_assignments to service_role;
alter table public.itm_relocations enable row level security; alter table public.itm_relocations force row level security;
revoke all on public.itm_relocations from public, anon, authenticated, service_role; grant select, insert on public.itm_relocations to service_role;
alter table public.itm_inspections enable row level security; alter table public.itm_inspections force row level security;
revoke all on public.itm_inspections from public, anon, authenticated, service_role; grant select, insert on public.itm_inspections to service_role;
alter table public.itm_room_profiles enable row level security; alter table public.itm_room_profiles force row level security;
revoke all on public.itm_room_profiles from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_room_profiles to service_role;
alter table public.itm_readiness enable row level security; alter table public.itm_readiness force row level security;
revoke all on public.itm_readiness from public, anon, authenticated, service_role; grant select, insert on public.itm_readiness to service_role;
alter table public.itm_tickets enable row level security; alter table public.itm_tickets force row level security;
revoke all on public.itm_tickets from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_tickets to service_role;
alter table public.itm_ticket_events enable row level security; alter table public.itm_ticket_events force row level security;
revoke all on public.itm_ticket_events from public, anon, authenticated, service_role; grant select, insert on public.itm_ticket_events to service_role;
alter table public.itm_contracts enable row level security; alter table public.itm_contracts force row level security;
revoke all on public.itm_contracts from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_contracts to service_role;
alter table public.itm_vendor_reviews enable row level security; alter table public.itm_vendor_reviews force row level security;
revoke all on public.itm_vendor_reviews from public, anon, authenticated, service_role; grant select, insert on public.itm_vendor_reviews to service_role;
alter table public.itm_software enable row level security; alter table public.itm_software force row level security;
revoke all on public.itm_software from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_software to service_role;
alter table public.itm_licences enable row level security; alter table public.itm_licences force row level security;
revoke all on public.itm_licences from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_licences to service_role;
alter table public.itm_installs enable row level security; alter table public.itm_installs force row level security;
revoke all on public.itm_installs from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_installs to service_role;
alter table public.itm_posture enable row level security; alter table public.itm_posture force row level security;
revoke all on public.itm_posture from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_posture to service_role;
alter table public.itm_incidents enable row level security; alter table public.itm_incidents force row level security;
revoke all on public.itm_incidents from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_incidents to service_role;
alter table public.itm_revocations enable row level security; alter table public.itm_revocations force row level security;
revoke all on public.itm_revocations from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_revocations to service_role;
alter table public.itm_audit_campaigns enable row level security; alter table public.itm_audit_campaigns force row level security;
revoke all on public.itm_audit_campaigns from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_audit_campaigns to service_role;
alter table public.itm_audit_items enable row level security; alter table public.itm_audit_items force row level security;
revoke all on public.itm_audit_items from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_audit_items to service_role;
alter table public.itm_documents enable row level security; alter table public.itm_documents force row level security;
revoke all on public.itm_documents from public, anon, authenticated, service_role; grant select, insert, update, delete on public.itm_documents to service_role;

create function private.itm_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this history is append-only' using errcode = '42501'; end $$;
create function private.itm_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'this history is append-only' using errcode = '42501'; end $$;
create trigger itm_audit_ro before update or delete on public.itm_audit for each row execute function private.itm_immutable();
create trigger itm_audit_nt before truncate on public.itm_audit for each statement execute function private.itm_no_truncate();
create trigger itm_inspections_ro before update or delete on public.itm_inspections for each row execute function private.itm_immutable();
create trigger itm_inspections_nt before truncate on public.itm_inspections for each statement execute function private.itm_no_truncate();
create trigger itm_lifecycle_ro before update or delete on public.itm_lifecycle for each row execute function private.itm_immutable();
create trigger itm_lifecycle_nt before truncate on public.itm_lifecycle for each statement execute function private.itm_no_truncate();
create trigger itm_readiness_ro before update or delete on public.itm_readiness for each row execute function private.itm_immutable();
create trigger itm_readiness_nt before truncate on public.itm_readiness for each statement execute function private.itm_no_truncate();
create trigger itm_relocations_ro before update or delete on public.itm_relocations for each row execute function private.itm_immutable();
create trigger itm_relocations_nt before truncate on public.itm_relocations for each statement execute function private.itm_no_truncate();
create trigger itm_ticket_events_ro before update or delete on public.itm_ticket_events for each row execute function private.itm_immutable();
create trigger itm_ticket_events_nt before truncate on public.itm_ticket_events for each statement execute function private.itm_no_truncate();
create trigger itm_vendor_reviews_ro before update or delete on public.itm_vendor_reviews for each row execute function private.itm_immutable();
create trigger itm_vendor_reviews_nt before truncate on public.itm_vendor_reviews for each statement execute function private.itm_no_truncate();

-- ===========================================================================
-- 2. Helpers: duties, capabilities, visibility, audit
-- ===========================================================================
create function private.itm_log(p_tenant uuid, p_actor uuid, p_action text, p_campus uuid, p_asset uuid, p_ref_type text, p_ref uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.itm_audit (tenant_id, action, actor_user_id, campus_id, asset_id, ref_type, ref_id, meta) values (p_tenant, p_action, p_actor, p_campus, p_asset, p_ref_type, p_ref, coalesce(p_meta, '{}'::jsonb))
$$;
create function private.itm_denied(p_tenant uuid, p_actor uuid, p_campus uuid, p_asset uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin perform private.itm_log(p_tenant, p_actor, 'security.' || p_reason, p_campus, p_asset, null, null, '{}'::jsonb); return jsonb_build_object('denied', p_reason); end $$;
create function private.itm_role(p_tenant uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1
$$;
create function private.itm_staff(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.itm_role(p_tenant, p_user) not in ('parent', 'student', 'alumni'), false)
$$;
create function private.itm_is_admin(p_tenant uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.designation is null and m.role::text in ('super_admin', 'principal'))
$$;
create function private.itm_covers(p_tenant uuid, p_user uuid, p_campus uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' or p_campus is null then return false; end if;
  return coalesce(p_campus::text in (select jsonb_array_elements_text(v->'campus_ids')), false);
end $$;
create function private.itm_duty(p_tenant uuid, p_user uuid, p_roles text[], p_campus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.itm_staff(p_tenant, p_user) and private.itm_covers(p_tenant, p_user, p_campus) and exists (
    select 1 from public.itm_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles) and (d.expires_at is null or d.expires_at > now()) and (d.campus_id is null or d.campus_id = p_campus))
$$;
create function private.itm_duty_any(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select private.itm_staff(p_tenant, p_user) and exists (select 1 from public.itm_duties d where d.tenant_id = p_tenant and d.user_id = p_user and d.status = 'active' and d.role = any (p_roles) and (d.expires_at is null or d.expires_at > now()))
$$;
-- Capability by duty. A principal, administrator or teaching role adds nothing here.
create function private.itm_can(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_roles text[];
begin
  v_roles := case p_cap
    when 'view_full' then array['it_admin', 'campus_it_admin', 'asset_manager', 'technician', 'classroom_coordinator', 'auditor']
    when 'view_basic' then array['it_admin', 'campus_it_admin', 'asset_manager', 'technician', 'classroom_coordinator', 'auditor', 'finance_viewer', 'department_manager']
    when 'asset_write' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'asset_correct' then array['it_admin', 'campus_it_admin']
    when 'assign' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'assign_room' then array['it_admin', 'campus_it_admin', 'asset_manager', 'classroom_coordinator']
    when 'transfer' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'override' then array['it_admin', 'campus_it_admin']
    when 'retire_request' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'retire_approve' then array['it_admin', 'campus_it_admin']
    when 'dispose' then array['it_admin', 'campus_it_admin']
    when 'ticket_work' then array['it_admin', 'campus_it_admin', 'technician', 'external_technician']
    when 'ticket_manage' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'inspect' then array['it_admin', 'campus_it_admin', 'asset_manager', 'technician']
    when 'contract' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'software' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'security_view' then array['it_admin', 'campus_it_admin', 'technician', 'auditor']
    when 'security_manage' then array['it_admin', 'campus_it_admin', 'technician']
    when 'audit_manage' then array['it_admin', 'campus_it_admin', 'asset_manager']
    when 'audit_verify' then array['it_admin', 'campus_it_admin', 'asset_manager', 'technician', 'auditor', 'classroom_coordinator', 'department_manager']
    when 'report' then array['it_admin', 'campus_it_admin', 'asset_manager', 'finance_viewer', 'auditor']
    when 'audit_log' then array['it_admin', 'auditor']
    when 'room_manage' then array['it_admin', 'campus_it_admin', 'asset_manager', 'classroom_coordinator']
    else array[]::text[] end;
  return private.itm_duty(p_tenant, p_user, v_roles, p_campus);
end $$;
create function private.itm_need(p_tenant uuid, p_user uuid, p_campus uuid, p_cap text) returns void language plpgsql stable security definer set search_path = '' as $$
begin if not coalesce(private.itm_can(p_tenant, p_user, p_campus, p_cap), false) then raise exception 'not allowed' using errcode = '42501'; end if; end $$;
create function private.itm_idem(p text) returns text language plpgsql immutable set search_path = '' as $$
begin if p is null or char_length(p) < 8 or char_length(p) > 100 then raise exception 'an idempotency key of 8 to 100 characters is required' using errcode = '22023'; end if; return p; end $$;
create function private.itm_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- Free text may never carry a password, unlock code, key or token. A refusal says so without echoing the text.
create function private.itm_txt(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := nullif(btrim(p), '');
begin
  if v is null then return null; end if;
  if v ~* '(password|passwd|pwd|passcode|unlock ?code|\mpin\M|activation ?key|licen[sc]e ?key|product ?key|api ?key|secret|token|recovery ?key)\s*[:=]' or v ~ '[A-Za-z0-9]{4,6}(-[A-Za-z0-9]{4,6}){3,}' then
    raise exception 'this text looks like a password, code or key; secrets are never stored here' using errcode = '22023';
  end if;
  return v;
end $$;
create function private.itm_asset(p_tenant uuid, p_id uuid) returns public.itm_assets language plpgsql stable security definer set search_path = '' as $$
declare a public.itm_assets;
begin select * into a from public.itm_assets where tenant_id = p_tenant and id = p_id; if not found then raise exception 'asset not found' using errcode = 'P0404'; end if; return a; end $$;
-- What this person may see of an asset: full, basic (no serial number or disposal detail), own (a device assigned to them), or none.
create function private.itm_level(p_tenant uuid, p_user uuid, a public.itm_assets) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if private.itm_can(p_tenant, p_user, a.campus_id, 'view_full') then return 'full'; end if;
  if private.itm_can(p_tenant, p_user, a.campus_id, 'view_basic') then return 'basic'; end if;
  if exists (select 1 from public.itm_assignments x join public.staff_profiles s on s.tenant_id = x.tenant_id and s.id = x.staff_id where x.tenant_id = p_tenant and x.asset_id = a.id and x.status = 'active' and s.user_id = p_user) then return 'own'; end if;
  if exists (select 1 from public.itm_tickets t where t.tenant_id = p_tenant and t.asset_id = a.id and t.technician_user_id = p_user and t.status not in ('closed', 'cancelled')) and private.itm_duty_any(p_tenant, p_user, array['external_technician']) then return 'basic'; end if;
  return 'none';
end $$;
create function private.itm_asset_need(p_tenant uuid, p_user uuid, p_id uuid, p_cap text) returns public.itm_assets language plpgsql stable security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset(p_tenant, p_id);
begin
  if p_cap = 'any' then if private.itm_level(p_tenant, p_user, a) = 'none' then raise exception 'asset not found' using errcode = 'P0404'; end if;
  elsif not coalesce(private.itm_can(p_tenant, p_user, a.campus_id, p_cap), false) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  return a;
end $$;
create function private.itm_aj(a public.itm_assets, p_level text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j jsonb;
begin
  j := jsonb_build_object('id', a.id, 'asset_tag', a.asset_tag, 'name', a.name, 'type', a.type, 'type_label', a.type_label, 'manufacturer', a.manufacturer, 'model', a.model, 'condition', a.condition, 'op_status', a.op_status,
    'lifecycle', a.lifecycle, 'campus_id', a.campus_id, 'location_id', a.location_id, 'location_note', a.location_note, 'restricted', a.restricted, 'version', a.version);
  if p_level = 'own' then return j; end if;
  j := j || jsonb_build_object('description', a.description, 'purchase_date', a.purchase_date, 'commissioned_on', a.commissioned_on, 'warranty_expires_on', a.warranty_expires_on, 'warranty_note', a.warranty_note, 'vendor_id', a.vendor_id,
    'purchase_ref', a.purchase_ref, 'fixed_asset_id', a.fixed_asset_id, 'created_at', a.created_at, 'updated_at', a.updated_at, 'retire_requested_at', a.retire_requested_at);
  if p_level = 'basic' then return j; end if;
  return j || jsonb_build_object('serial_no', a.serial_no, 'restricted_reason', a.restricted_reason, 'retire_requested_by', a.retire_requested_by, 'retire_reason', a.retire_reason, 'wipe_status', a.wipe_status, 'wipe_ref', a.wipe_ref, 'wipe_at', a.wipe_at, 'disposed_at', a.disposed_at, 'disposal_method', a.disposal_method);
end $$;
-- The only way a lifecycle state changes: validated here, logged append-only.
create function private.itm_move(p_tenant uuid, p_actor uuid, a public.itm_assets, p_to text, p_reason text) returns public.itm_assets language plpgsql volatile security definer set search_path = '' as $$
declare v_ok boolean; r public.itm_assets;
begin
  v_ok := case a.lifecycle
    when 'received' then p_to in ('registered')
    when 'registered' then p_to in ('configured')
    when 'configured' then p_to in ('available')
    when 'available' then p_to in ('assigned', 'unavailable', 'under_repair', 'retired')
    when 'assigned' then p_to in ('in_service', 'returned', 'under_repair', 'unavailable')
    when 'in_service' then p_to in ('returned', 'under_repair', 'unavailable')
    when 'under_repair' then p_to in ('available', 'unavailable', 'retired', 'in_service', 'returned')
    when 'unavailable' then p_to in ('available', 'under_repair', 'retired')
    when 'returned' then p_to in ('available', 'under_repair', 'retired')
    when 'retired' then p_to in ('disposed')
    else false end;
  if not coalesce(v_ok, false) then raise exception 'a % device cannot become %', a.lifecycle, p_to using errcode = 'P0409'; end if;
  update public.itm_assets set lifecycle = p_to, version = version + 1, updated_at = now() where tenant_id = p_tenant and id = a.id returning * into r;
  insert into public.itm_lifecycle (tenant_id, asset_id, from_state, to_state, reason, actor_user_id) values (p_tenant, a.id, a.lifecycle, p_to, left(p_reason, 300), p_actor);
  return r;
end $$;

-- ===========================================================================
-- 3. Duties and settings
-- ===========================================================================
create function public.itm_duty_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_user_id uuid, p_role text, p_campus_id uuid default null, p_expires_at timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare d public.itm_duties;
begin
  if not private.itm_is_admin(p_tenant_id, p_actor_id) or not private.itm_covers(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not private.itm_staff(p_tenant_id, p_user_id) then raise exception 'only active school staff can hold an IT duty' using errcode = '22023'; end if;
  if p_user_id = p_actor_id and p_role in ('it_admin', 'campus_it_admin') then return private.itm_denied(p_tenant_id, p_actor_id, p_campus_id, null, 'self_grant'); end if;
  if p_role = 'external_technician' and (p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '90 days') then raise exception 'an external technician needs an expiry within 90 days' using errcode = '22023'; end if;
  if p_role <> 'external_technician' and p_expires_at is not null then raise exception 'only an external technician duty expires' using errcode = '22023'; end if;
  insert into public.itm_duties (tenant_id, user_id, role, campus_id, expires_at, granted_by) values (p_tenant_id, p_user_id, p_role, p_campus_id, p_expires_at, p_actor_id) returning * into d;
  perform private.itm_log(p_tenant_id, p_actor_id, 'duty.granted', p_campus_id, null, 'itm_duty', d.id, jsonb_build_object('role', p_role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.itm_duty_end_v1(p_tenant_id uuid, p_actor_id uuid, p_duty_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.itm_duties;
begin
  select * into d from public.itm_duties where tenant_id = p_tenant_id and id = p_duty_id for update;
  if not found then raise exception 'duty not found' using errcode = 'P0404'; end if;
  if not private.itm_is_admin(p_tenant_id, p_actor_id) or not private.itm_covers(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if d.status = 'ended' then raise exception 'the duty has already ended' using errcode = 'P0409'; end if;
  update public.itm_duties set status = 'ended', ended_by = p_actor_id, ended_at = now() where tenant_id = p_tenant_id and id = d.id returning * into d;
  perform private.itm_log(p_tenant_id, p_actor_id, 'duty.ended', d.campus_id, null, 'itm_duty', d.id, jsonb_build_object('role', d.role));
  return to_jsonb(d) - 'tenant_id';
end $$;
create function public.itm_duty_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.itm_is_admin(p_tenant_id, p_actor_id) or private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'auditor'])) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) - 'tenant_id' order by d.created_at desc) from public.itm_duties d where d.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.itm_my_duties_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('role', d.role, 'campus_id', d.campus_id, 'expires_at', d.expires_at)), '[]'::jsonb) from public.itm_duties d
  where d.tenant_id = p_tenant_id and d.user_id = p_actor_id and d.status = 'active' and (d.expires_at is null or d.expires_at > now()) and private.itm_staff(p_tenant_id, p_actor_id)
$$;
create function public.itm_settings_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.itm_settings;
begin
  if p is null then
    if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
    select * into s from public.itm_settings where tenant_id = p_tenant_id; return jsonb_build_object('allow_student_assignment', coalesce(s.allow_student_assignment, false));
  end if;
  if not (private.itm_is_admin(p_tenant_id, p_actor_id) or private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin'])) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.itm_settings (tenant_id, allow_student_assignment, updated_by) values (p_tenant_id, coalesce((p->>'allow_student_assignment')::boolean, false), p_actor_id)
    on conflict (tenant_id) do update set allow_student_assignment = excluded.allow_student_assignment, updated_by = p_actor_id, updated_at = now() returning * into s;
  perform private.itm_log(p_tenant_id, p_actor_id, 'settings.changed', null, null, 'itm_settings', null, jsonb_build_object('allow_student_assignment', s.allow_student_assignment));
  return jsonb_build_object('allow_student_assignment', s.allow_student_assignment);
end $$;

-- ===========================================================================
-- 4. Asset registry
-- ===========================================================================
create function private.itm_loc_ok(p_tenant uuid, p_loc uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_loc is not null and not exists (select 1 from public.fac_locations l where l.tenant_id = p_tenant and l.id = p_loc and l.status = 'active' and (l.campus_id is null or l.campus_id = p_campus)) then raise exception 'room not found for this campus' using errcode = '22023'; end if;
end $$;
create function public.itm_asset_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets; v_campus uuid := (p->>'campus_id')::uuid; v_key text := nullif(p->>'idempotency_key', ''); v_state text := coalesce(p->>'lifecycle', 'registered');
begin
  perform private.itm_need(p_tenant_id, p_actor_id, v_campus, 'asset_write');
  if v_state not in ('received', 'registered') then raise exception 'a device starts as received or registered' using errcode = '22023'; end if;
  if v_key is not null then
    perform pg_advisory_xact_lock(hashtext('itm_idem:' || p_tenant_id::text || v_key));
    select * into a from public.itm_assets where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then return private.itm_aj(a, 'full') || jsonb_build_object('replayed', true); end if;
  end if;
  perform private.itm_loc_ok(p_tenant_id, nullif(p->>'location_id', '')::uuid, v_campus);
  insert into public.itm_assets (tenant_id, campus_id, asset_tag, name, description, type, type_label, manufacturer, model, serial_no, purchase_date, commissioned_on, warranty_expires_on, warranty_note, vendor_id, purchase_ref,
    fixed_asset_id, location_id, location_note, condition, op_status, lifecycle, idempotency_key, created_by)
  values (p_tenant_id, v_campus, p->>'asset_tag', private.itm_txt(p->>'name'), private.itm_txt(p->>'description'), p->>'type', private.itm_txt(p->>'type_label'), private.itm_txt(p->>'manufacturer'), private.itm_txt(p->>'model'), nullif(btrim(p->>'serial_no'), ''),
    (p->>'purchase_date')::date, (p->>'commissioned_on')::date, (p->>'warranty_expires_on')::date, private.itm_txt(p->>'warranty_note'), nullif(p->>'vendor_id', '')::uuid, private.itm_txt(p->>'purchase_ref'),
    nullif(p->>'fixed_asset_id', '')::uuid, nullif(p->>'location_id', '')::uuid, private.itm_txt(p->>'location_note'), coalesce(p->>'condition', 'new'), coalesce(p->>'op_status', 'operational'), v_state, v_key, p_actor_id) returning * into a;
  insert into public.itm_lifecycle (tenant_id, asset_id, from_state, to_state, reason, actor_user_id) values (p_tenant_id, a.id, null, a.lifecycle, 'registered', p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.created', a.campus_id, a.id, 'itm_asset', a.id, jsonb_build_object('type', a.type));
  return private.itm_aj(a, 'full');
end $$;
-- Registering a device that M17/finance already capitalised: M36 takes the lifecycle from here, finance keeps its record.
create function public.itm_asset_from_fixed_v1(p_tenant_id uuid, p_actor_id uuid, p_fixed_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare f public.fixed_assets; v_campus uuid; v jsonb;
begin
  select * into f from public.fixed_assets where tenant_id = p_tenant_id and id = p_fixed_asset_id;
  if not found then raise exception 'finance asset not found' using errcode = 'P0404'; end if;
  if f.category not in ('it_hardware', 'av_smartboard') then raise exception 'only an IT or audio-visual finance asset can be registered here' using errcode = '22023'; end if;
  v_campus := coalesce(f.campus_id, nullif(p->>'campus_id', '')::uuid);
  if v_campus is null then raise exception 'say which campus the device is at' using errcode = '22023'; end if;
  v := jsonb_build_object('campus_id', v_campus, 'asset_tag', f.asset_tag, 'name', f.name, 'type', p->>'type', 'type_label', p->>'type_label', 'serial_no', f.serial_no, 'purchase_date', f.purchase_date, 'warranty_expires_on', f.warranty_expires_on,
    'fixed_asset_id', f.id, 'location_id', p->>'location_id', 'lifecycle', coalesce(p->>'lifecycle', 'registered'), 'condition', coalesce(p->>'condition', 'good'), 'purchase_ref', p->>'purchase_ref', 'manufacturer', split_part(coalesce(f.brand_model, ''), ' ', 1));
  return public.itm_asset_create_v1(p_tenant_id, p_actor_id, v) || jsonb_build_object('source', 'fixed_asset');
end $$;
create function public.itm_asset_get_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'any'); v text := private.itm_level(p_tenant_id, p_actor_id, a);
begin
  if v = 'full' then perform private.itm_log(p_tenant_id, p_actor_id, 'asset.read', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb); end if;
  return private.itm_aj(a, v) || jsonb_build_object('your_access', v,
    'assignment', (select jsonb_build_object('id', x.id, 'kind', x.kind, 'staff_id', case when v <> 'own' then x.staff_id end, 'location_id', x.location_id, 'issued_on', x.issued_on, 'acknowledged', x.ack_at is not null)
                   from public.itm_assignments x where x.tenant_id = p_tenant_id and x.asset_id = a.id and x.status = 'active'));
end $$;
create function public.itm_assets_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_q text := nullif(btrim(p->>'q'), '');
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.itm_aj(x, private.itm_level(p_tenant_id, p_actor_id, x)) order by x.asset_tag)
    from (select * from public.itm_assets s where s.tenant_id = p_tenant_id
            and (nullif(p->>'campus_id', '') is null or s.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'type', '') is null or s.type = p->>'type') and (nullif(p->>'lifecycle', '') is null or s.lifecycle = p->>'lifecycle')
            and (nullif(p->>'location_id', '') is null or s.location_id = (p->>'location_id')::uuid)
            and (v_q is null or s.asset_tag ilike '%' || v_q || '%' or s.name ilike '%' || v_q || '%')
            and private.itm_level(p_tenant_id, p_actor_id, s) <> 'none' order by s.asset_tag limit v_limit offset v_off) x), '[]'::jsonb);
end $$;
create function public.itm_asset_update_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'asset_write');
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'the device changed; reload it' using errcode = 'P0409'; end if;
  if a.lifecycle in ('retired', 'disposed') then raise exception 'a % device cannot be edited', a.lifecycle using errcode = 'P0409'; end if;
  if p ? 'location_id' then raise exception 'use the relocate step to move a device, so the move is recorded' using errcode = '22023'; end if;
  update public.itm_assets set name = coalesce(private.itm_txt(p->>'name'), name), description = case when p ? 'description' then private.itm_txt(p->>'description') else description end,
    manufacturer = case when p ? 'manufacturer' then private.itm_txt(p->>'manufacturer') else manufacturer end, model = case when p ? 'model' then private.itm_txt(p->>'model') else model end,
    purchase_date = case when p ? 'purchase_date' then (p->>'purchase_date')::date else purchase_date end, commissioned_on = case when p ? 'commissioned_on' then (p->>'commissioned_on')::date else commissioned_on end,
    warranty_expires_on = case when p ? 'warranty_expires_on' then (p->>'warranty_expires_on')::date else warranty_expires_on end, warranty_note = case when p ? 'warranty_note' then private.itm_txt(p->>'warranty_note') else warranty_note end,
    vendor_id = case when p ? 'vendor_id' then nullif(p->>'vendor_id', '')::uuid else vendor_id end, purchase_ref = case when p ? 'purchase_ref' then private.itm_txt(p->>'purchase_ref') else purchase_ref end,
    location_note = case when p ? 'location_note' then private.itm_txt(p->>'location_note') else location_note end,
    condition = coalesce(p->>'condition', condition), op_status = coalesce(p->>'op_status', op_status), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.updated', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  return private.itm_aj(a, 'full');
end $$;
-- A tag or serial number is only ever changed here, by an administrator, with a reason, and the old value stays in the audit.
create function public.itm_asset_correct_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_field text, p_value text, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'asset_correct'); v_old text;
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if a.lifecycle = 'disposed' then raise exception 'a disposed device cannot be corrected' using errcode = 'P0409'; end if;
  if p_field = 'asset_tag' then v_old := a.asset_tag; update public.itm_assets set asset_tag = p_value, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  elsif p_field = 'serial_no' then v_old := a.serial_no; update public.itm_assets set serial_no = nullif(btrim(p_value), ''), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  elsif p_field = 'manufacturer' then v_old := a.manufacturer; update public.itm_assets set manufacturer = private.itm_txt(p_value), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  else raise exception 'only the tag, serial number or manufacturer can be corrected' using errcode = '22023'; end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.corrected', a.campus_id, a.id, 'itm_asset', a.id, jsonb_build_object('field', p_field, 'old', v_old, 'new', left(p_value, 80), 'reason', left(btrim(p_reason), 200)));
  return private.itm_aj(a, 'full');
end $$;
create function public.itm_asset_duplicates_v1(p_tenant_id uuid, p_actor_id uuid, p_serial_no text default null, p_asset_tag text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'asset_manager', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'asset_tag', a.asset_tag, 'campus_id', a.campus_id, 'lifecycle', a.lifecycle)) from public.itm_assets a
    where a.tenant_id = p_tenant_id and private.itm_covers(p_tenant_id, p_actor_id, a.campus_id) and ((p_serial_no is not null and lower(a.serial_no) = lower(p_serial_no)) or (p_asset_tag is not null and lower(a.asset_tag) = lower(p_asset_tag)))), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 5. Lifecycle
-- ===========================================================================
create function public.itm_asset_transition_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_to text, p_reason text default null, p_expected_version integer default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'asset_write');
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if p_expected_version is not null and p_expected_version <> a.version then raise exception 'the device changed; reload it' using errcode = 'P0409'; end if;
  if p_to = 'in_service' and not exists (select 1 from public.itm_assignments x where x.tenant_id = p_tenant_id and x.asset_id = a.id and x.status = 'active') then raise exception 'only an assigned device can be in service' using errcode = 'P0409'; end if;
  if p_to in ('assigned', 'returned', 'retired', 'disposed') then raise exception 'use the assign, return, retire or dispose steps for %', p_to using errcode = '22023'; end if;
  if a.restricted and p_to in ('available', 'in_service') then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'restricted_device'); end if;
  if p_to = 'available' and a.lifecycle in ('under_repair') and exists (select 1 from public.itm_tickets t where t.tenant_id = p_tenant_id and t.asset_id = a.id and t.status not in ('verified', 'closed', 'cancelled')) then raise exception 'finish the open repair first' using errcode = 'P0409'; end if;
  a := private.itm_move(p_tenant_id, p_actor_id, a, p_to, p_reason);
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.' || p_to, a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  return private.itm_aj(a, 'full');
end $$;
create function public.itm_asset_history_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'view_full');
begin
  return jsonb_build_object('lifecycle', coalesce((select jsonb_agg(jsonb_build_object('from_state', l.from_state, 'to_state', l.to_state, 'reason', l.reason, 'actor_user_id', l.actor_user_id, 'at', l.created_at) order by l.created_at) from public.itm_lifecycle l where l.tenant_id = p_tenant_id and l.asset_id = a.id), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.status, 'staff_id', x.staff_id, 'location_id', x.location_id, 'student_id', x.student_id, 'issued_on', x.issued_on, 'issue_condition', x.issue_condition, 'returned_on', x.returned_on, 'return_condition', x.return_condition, 'accessories', x.accessories, 'acknowledged_at', x.ack_at) order by x.created_at) from public.itm_assignments x where x.tenant_id = p_tenant_id and x.asset_id = a.id), '[]'::jsonb),
    'relocations', coalesce((select jsonb_agg(jsonb_build_object('from_campus_id', r.from_campus_id, 'to_campus_id', r.to_campus_id, 'from_location_id', r.from_location_id, 'to_location_id', r.to_location_id, 'reason', r.reason, 'at', r.created_at) order by r.created_at) from public.itm_relocations r where r.tenant_id = p_tenant_id and r.asset_id = a.id), '[]'::jsonb),
    'inspections', coalesce((select jsonb_agg(jsonb_build_object('condition', i.condition, 'end_of_life', i.end_of_life, 'replace_recommended', i.replace_recommended, 'note', i.note, 'at', i.created_at) order by i.created_at) from public.itm_inspections i where i.tenant_id = p_tenant_id and i.asset_id = a.id), '[]'::jsonb),
    'service', coalesce((select jsonb_agg(jsonb_build_object('ticket_id', t.id, 'ticket_no', t.ticket_no, 'kind', t.kind, 'status', t.status, 'title', t.title, 'downtime_from', t.downtime_from, 'downtime_to', t.downtime_to, 'resolution', t.resolution) order by t.created_at) from public.itm_tickets t where t.tenant_id = p_tenant_id and t.asset_id = a.id), '[]'::jsonb));
end $$;
create function public.itm_inspection_add_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'inspect'); i public.itm_inspections;
begin
  if a.lifecycle = 'disposed' then raise exception 'a disposed device cannot be inspected' using errcode = 'P0409'; end if;
  insert into public.itm_inspections (tenant_id, asset_id, condition, end_of_life, replace_recommended, note, inspected_by) values (p_tenant_id, a.id, p->>'condition', coalesce((p->>'end_of_life')::boolean, false), coalesce((p->>'replace_recommended')::boolean, false), private.itm_txt(p->>'note'), p_actor_id) returning * into i;
  update public.itm_assets set condition = i.condition, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.inspected', a.campus_id, a.id, 'itm_inspection', i.id, jsonb_build_object('condition', i.condition));
  return to_jsonb(i) - 'tenant_id';
end $$;
-- Retirement is asked for by one person and approved by another; nothing is retired by a single hand.
create function public.itm_retire_request_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'retire_request');
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if a.lifecycle not in ('available', 'under_repair', 'unavailable', 'returned') then raise exception 'return the device before retiring it' using errcode = 'P0409'; end if;
  if a.retire_requested_by is not null then raise exception 'a retirement is already waiting for approval' using errcode = 'P0409'; end if;
  update public.itm_assets set retire_requested_by = p_actor_id, retire_requested_at = now(), retire_reason = private.itm_txt(p_reason), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.retire_requested', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  return private.itm_aj(a, 'full');
end $$;
create function public.itm_retire_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_approve boolean, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'retire_approve');
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if a.retire_requested_by is null then raise exception 'no retirement is waiting' using errcode = 'P0409'; end if;
  if a.retire_requested_by = p_actor_id then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'self_approval'); end if;
  if p_approve then
    a := private.itm_move(p_tenant_id, p_actor_id, a, 'retired', coalesce(a.retire_reason, p_note));
    update public.itm_assets set retired_by = p_actor_id, retired_at = now(), op_status = 'unavailable' where tenant_id = p_tenant_id and id = a.id returning * into a;
    perform private.itm_log(p_tenant_id, p_actor_id, 'asset.retired', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  else
    if p_note is null or char_length(btrim(p_note)) < 3 then raise exception 'a reason is required to decline' using errcode = '22023'; end if;
    update public.itm_assets set retire_requested_by = null, retire_requested_at = null, retire_reason = null, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
    perform private.itm_log(p_tenant_id, p_actor_id, 'asset.retire_declined', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  end if;
  return private.itm_aj(a, 'full');
end $$;
-- Disposal records what happened. A wipe is "confirmed" only when an authorised person gives the process reference; otherwise it stays unconfirmed and says so.
create function public.itm_dispose_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'dispose'); v_wipe text := p->>'wipe_status';
begin
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if a.lifecycle <> 'retired' then raise exception 'only a retired device can be disposed' using errcode = 'P0409'; end if;
  if coalesce(v_wipe, '') not in ('not_applicable', 'confirmed', 'not_confirmed') then raise exception 'say whether the data wipe was confirmed, not applicable or not confirmed' using errcode = '22023'; end if;
  if v_wipe = 'confirmed' and (nullif(btrim(p->>'wipe_ref'), '') is null or not private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'security_manage')) then raise exception 'a confirmed wipe needs the process reference and a person authorised to confirm it' using errcode = '22023'; end if;
  if a.retired_by = p_actor_id then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'self_disposal'); end if;
  update public.itm_assets set wipe_status = v_wipe, wipe_ref = case when v_wipe = 'confirmed' then private.itm_txt(p->>'wipe_ref') end, wipe_by = case when v_wipe = 'confirmed' then p_actor_id end, wipe_at = case when v_wipe = 'confirmed' then now() end,
    disposal_method = private.itm_txt(p->>'method'), disposed_by = p_actor_id, disposed_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  a := private.itm_move(p_tenant_id, p_actor_id, a, 'disposed', p->>'method');
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.disposed', a.campus_id, a.id, 'itm_asset', a.id, jsonb_build_object('wipe_status', v_wipe));
  return private.itm_aj(a, 'full');
end $$;

-- ===========================================================================
-- 6. Assignment and transfer: one active assignment per device, always
-- ===========================================================================
create function private.itm_assign_core(p_tenant uuid, p_actor uuid, a public.itm_assets, p jsonb, p_key text) returns public.itm_assignments language plpgsql volatile security definer set search_path = '' as $$
declare x public.itm_assignments; v_kind text := p->>'kind'; v_staff uuid := nullif(p->>'staff_id', '')::uuid; v_loc uuid := nullif(p->>'location_id', '')::uuid; v_stu uuid := nullif(p->>'student_id', '')::uuid; v_cond text := coalesce(p->>'issue_condition', a.condition);
  v_over boolean := coalesce((p->>'override')::boolean, false); v_user uuid;
begin
  if a.restricted then raise exception 'restricted_device' using errcode = '42501'; end if;
  if a.lifecycle <> 'available' then raise exception 'only an available device can be assigned (it is %)', a.lifecycle using errcode = 'P0409'; end if;
  if (a.op_status in ('down', 'unavailable') or a.condition = 'damaged') then
    if not v_over or not private.itm_can(p_tenant, p_actor, a.campus_id, 'override') or char_length(coalesce(btrim(p->>'reason'), '')) < 10 then raise exception 'a faulty or damaged device cannot be assigned without an approved override and a reason' using errcode = '22023'; end if;
    perform private.itm_log(p_tenant, p_actor, 'assignment.override', a.campus_id, a.id, 'itm_asset', a.id, jsonb_build_object('op_status', a.op_status, 'condition', a.condition));
  end if;
  if v_kind = 'staff' then
    select s.user_id into v_user from public.staff_profiles s where s.tenant_id = p_tenant and s.id = v_staff and s.status = 'active';
    if not found then raise exception 'staff member not found' using errcode = 'P0404'; end if;
  elsif v_kind in ('room', 'lab') then
    perform private.itm_loc_ok(p_tenant, v_loc, a.campus_id);
    if v_loc is null then raise exception 'a room is required' using errcode = '22023'; end if;
  elsif v_kind = 'student' then
    if not coalesce((select s.allow_student_assignment from public.itm_settings s where s.tenant_id = p_tenant), false) then raise exception 'the school has not allowed devices to be issued to students' using errcode = '22023'; end if;
    if a.type not in ('tablet', 'chromebook', 'laptop') then raise exception 'only a tablet, chromebook or laptop can be issued to a student' using errcode = '22023'; end if;
    perform private.itm_student_ok(p_tenant, v_stu, a.campus_id);
    if char_length(coalesce(btrim(p->>'reason'), '')) < 5 then raise exception 'a reason is required to issue a device to a student' using errcode = '22023'; end if;
  else raise exception 'unknown assignment kind' using errcode = '22023'; end if;
  insert into public.itm_assignments (tenant_id, asset_id, kind, staff_id, location_id, student_id, issue_condition, accessories, reason, assigned_by, idempotency_key)
  values (p_tenant, a.id, v_kind, v_staff, v_loc, v_stu, v_cond, coalesce((select array_agg(left(btrim(e), 60)) from jsonb_array_elements_text(coalesce(p->'accessories', '[]'::jsonb)) e), '{}'), private.itm_txt(p->>'reason'), p_actor, p_key) returning * into x;
  a := private.itm_move(p_tenant, p_actor, a, 'assigned', v_kind);
  if v_loc is not null then update public.itm_assets set location_id = v_loc where tenant_id = p_tenant and id = a.id; end if;
  if v_user is not null and v_user <> p_actor then perform private.notify(p_tenant, v_user, 'system', 'A device was assigned to you', 'Please open IT assets and acknowledge it.', null); end if;
  return x;
end $$;
create function private.itm_student_ok(p_tenant uuid, p_student uuid, p_campus uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.erased_at is null and s.status::text = 'active') then raise exception 'student not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.student_campus_placements x where x.tenant_id = p_tenant and x.student_id = p_student and x.campus_id = p_campus and x.valid_from <= private.itm_today() and (x.valid_to is null or x.valid_to >= private.itm_today())) then raise exception 'the student is not at this campus' using errcode = '22023'; end if;
end $$;
create function public.itm_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset(p_tenant_id, p_asset_id); v_key text := private.itm_idem(p->>'idempotency_key'); x public.itm_assignments; v_kind text := p->>'kind';
begin
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, case when v_kind in ('room', 'lab') then 'assign_room' else 'assign' end), false) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtext('itm_idem:' || p_tenant_id::text || v_key));
  select * into x from public.itm_assignments where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if x.assigned_by <> p_actor_id or x.asset_id <> a.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(x) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if a.restricted then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'restricted_device'); end if;
  x := private.itm_assign_core(p_tenant_id, p_actor_id, a, p, v_key);
  perform private.itm_log(p_tenant_id, p_actor_id, 'assignment.created', a.campus_id, a.id, 'itm_assignment', x.id, jsonb_build_object('kind', x.kind));
  return to_jsonb(x) - 'tenant_id' - 'idempotency_key';
end $$;
create function public.itm_return_v1(p_tenant_id uuid, p_actor_id uuid, p_assignment_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.itm_assignments; a public.itm_assets;
begin
  select * into x from public.itm_assignments where tenant_id = p_tenant_id and id = p_assignment_id for update;
  if not found then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  a := private.itm_asset(p_tenant_id, x.asset_id);
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, case when x.kind in ('room', 'lab') then 'assign_room' else 'assign' end), false) then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  if x.status <> 'active' then raise exception 'the assignment is %', x.status using errcode = 'P0409'; end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  update public.itm_assignments set status = 'returned', returned_on = private.itm_today(), return_condition = p->>'return_condition', return_note = private.itm_txt(p->>'note'), closed_at = now() where tenant_id = p_tenant_id and id = x.id returning * into x;
  a := private.itm_move(p_tenant_id, p_actor_id, a, 'returned', 'returned');
  update public.itm_assets set condition = x.return_condition, version = version + 1 where tenant_id = p_tenant_id and id = a.id;
  perform private.itm_log(p_tenant_id, p_actor_id, 'assignment.returned', a.campus_id, a.id, 'itm_assignment', x.id, jsonb_build_object('condition', x.return_condition));
  return to_jsonb(x) - 'tenant_id' - 'idempotency_key';
end $$;
-- A transfer closes the old assignment and opens the new one in one step; if the target is another campus the move is recorded and the person must cover both.
create function public.itm_transfer_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset(p_tenant_id, p_asset_id); v_key text := private.itm_idem(p->>'idempotency_key'); x public.itm_assignments; o public.itm_assignments; v_to uuid := coalesce(nullif(p->>'to_campus_id', '')::uuid, a.campus_id); v_from uuid := a.campus_id; v_from_loc uuid := a.location_id;
begin
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'transfer'), false) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if char_length(coalesce(btrim(p->>'reason'), '')) < 5 then raise exception 'a reason is required for a transfer' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('itm_idem:' || p_tenant_id::text || v_key));
  select * into x from public.itm_assignments where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if x.assigned_by <> p_actor_id or x.asset_id <> a.id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return to_jsonb(x) - 'tenant_id' || jsonb_build_object('replayed', true); end if;
  if v_to <> a.campus_id and not private.itm_can(p_tenant_id, p_actor_id, v_to, 'transfer') then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'transfer_target_campus'); end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if a.restricted then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'restricted_device'); end if;
  select * into o from public.itm_assignments where tenant_id = p_tenant_id and asset_id = a.id and status = 'active' for update;
  if found then
    update public.itm_assignments set status = 'transferred', returned_on = private.itm_today(), return_condition = coalesce(p->>'return_condition', a.condition), closed_at = now() where tenant_id = p_tenant_id and id = o.id;
    a := private.itm_move(p_tenant_id, p_actor_id, a, 'returned', 'transfer');
    a := private.itm_move(p_tenant_id, p_actor_id, a, 'available', 'transfer');
  elsif a.lifecycle <> 'available' then raise exception 'only an assigned or available device can be transferred' using errcode = 'P0409'; end if;
  if v_to <> v_from then
    update public.itm_assets set campus_id = v_to, location_id = null, version = version + 1 where tenant_id = p_tenant_id and id = a.id returning * into a;
    insert into public.itm_relocations (tenant_id, asset_id, from_campus_id, to_campus_id, from_location_id, to_location_id, reason, moved_by) values (p_tenant_id, a.id, v_from, v_to, v_from_loc, null, left(btrim(p->>'reason'), 300), p_actor_id);
  end if;
  x := private.itm_assign_core(p_tenant_id, p_actor_id, a, p, v_key);
  perform private.itm_log(p_tenant_id, p_actor_id, 'assignment.transferred', v_to, a.id, 'itm_assignment', x.id, jsonb_build_object('cross_campus', v_to <> v_from));
  return to_jsonb(x) - 'tenant_id' - 'idempotency_key';
end $$;
-- Acknowledgement: the staff member themselves, or the issuer recording it for them (a student always by the issuer). It is a fact, never assumed.
create function public.itm_ack_v1(p_tenant_id uuid, p_actor_id uuid, p_assignment_id uuid, p_on_behalf boolean default false) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare x public.itm_assignments; a public.itm_assets; v_user uuid; v_kind text;
begin
  select * into x from public.itm_assignments where tenant_id = p_tenant_id and id = p_assignment_id for update;
  if not found then raise exception 'assignment not found' using errcode = 'P0404'; end if;
  a := private.itm_asset(p_tenant_id, x.asset_id);
  if x.kind = 'staff' then select s.user_id into v_user from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = x.staff_id; end if;
  if not p_on_behalf and v_user is not null and v_user = p_actor_id then v_kind := 'self';
  elsif p_on_behalf and coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, case when x.kind in ('room', 'lab') then 'assign_room' else 'assign' end), false) then v_kind := 'recorded_by_issuer';
  else raise exception 'assignment not found' using errcode = 'P0404'; end if;
  if x.status <> 'active' then raise exception 'the assignment is %', x.status using errcode = 'P0409'; end if;
  if x.ack_at is not null then return jsonb_build_object('acknowledged_at', x.ack_at, 'replayed', true); end if;
  update public.itm_assignments set ack_at = now(), ack_by_user = p_actor_id, ack_kind = v_kind where tenant_id = p_tenant_id and id = x.id returning * into x;
  perform private.itm_log(p_tenant_id, p_actor_id, 'assignment.acknowledged', a.campus_id, a.id, 'itm_assignment', x.id, jsonb_build_object('how', v_kind));
  return jsonb_build_object('acknowledged_at', x.ack_at, 'how', v_kind);
end $$;
create function public.itm_assignments_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'asset_id', x.asset_id, 'kind', x.kind, 'status', x.status, 'staff_id', x.staff_id, 'location_id', x.location_id, 'issued_on', x.issued_on, 'acknowledged', x.ack_at is not null, 'returned_on', x.returned_on) order by x.created_at desc)
    from (select * from public.itm_assignments s join lateral (select a.campus_id from public.itm_assets a where a.tenant_id = s.tenant_id and a.id = s.asset_id) c on true where s.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or s.status = p->>'status') and (nullif(p->>'asset_id', '') is null or s.asset_id = (p->>'asset_id')::uuid)
            and private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'view_full') order by s.created_at desc limit v_limit offset v_off) x), '[]'::jsonb);
end $$;
-- A staff member's own devices (no duty needed): what is assigned to them, and whether they acknowledged it.
create function public.itm_my_devices_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('assignment_id', x.id, 'asset_id', a.id, 'asset_tag', a.asset_tag, 'name', a.name, 'type', a.type, 'model', a.model, 'condition', a.condition, 'issued_on', x.issued_on, 'accessories', x.accessories, 'acknowledged', x.ack_at is not null, 'restricted', a.restricted))
    from public.itm_assignments x join public.staff_profiles s on s.tenant_id = x.tenant_id and s.id = x.staff_id join public.itm_assets a on a.tenant_id = x.tenant_id and a.id = x.asset_id
    where x.tenant_id = p_tenant_id and x.status = 'active' and s.user_id = p_actor_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 7. Classroom and laboratory technology (the room itself is M23's fac_locations)
-- ===========================================================================
create function private.itm_room(p_tenant uuid, p_loc uuid) returns public.fac_locations language plpgsql stable security definer set search_path = '' as $$
declare l public.fac_locations;
begin select * into l from public.fac_locations where tenant_id = p_tenant and id = p_loc; if not found or l.campus_id is null then raise exception 'room not found' using errcode = 'P0404'; end if; return l; end $$;
create function public.itm_asset_relocate_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_to_location_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset(p_tenant_id, p_asset_id); v_from uuid;
begin
  if not (coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'asset_write'), false) or coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'room_manage'), false)) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = a.id for update;
  if a.lifecycle in ('retired', 'disposed') then raise exception 'a % device cannot be moved', a.lifecycle using errcode = 'P0409'; end if;
  if exists (select 1 from public.itm_assignments x where x.tenant_id = p_tenant_id and x.asset_id = a.id and x.status = 'active' and x.kind in ('room', 'lab')) then raise exception 'transfer a room or lab device instead of moving it' using errcode = 'P0409'; end if;
  perform private.itm_loc_ok(p_tenant_id, p_to_location_id, a.campus_id); v_from := a.location_id;
  update public.itm_assets set location_id = p_to_location_id, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id returning * into a;
  insert into public.itm_relocations (tenant_id, asset_id, from_campus_id, to_campus_id, from_location_id, to_location_id, reason, moved_by) values (p_tenant_id, a.id, a.campus_id, a.campus_id, v_from, p_to_location_id, left(btrim(p_reason), 300), p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'asset.relocated', a.campus_id, a.id, 'itm_asset', a.id, '{}'::jsonb);
  return private.itm_aj(a, 'full');
end $$;
create function public.itm_room_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.fac_locations := private.itm_room(p_tenant_id, (p->>'location_id')::uuid); r public.itm_room_profiles;
begin
  perform private.itm_need(p_tenant_id, p_actor_id, l.campus_id, 'room_manage');
  if nullif(p->>'network_asset_id', '') is not null and not exists (select 1 from public.itm_assets a where a.tenant_id = p_tenant_id and a.id = (p->>'network_asset_id')::uuid and a.campus_id = l.campus_id and a.type in ('network_switch', 'wifi_ap')) then raise exception 'the network equipment must be a switch or access point at this campus' using errcode = '22023'; end if;
  insert into public.itm_room_profiles (tenant_id, location_id, kind, config_note, network_asset_id, updated_by) values (p_tenant_id, l.id, p->>'kind', private.itm_txt(p->>'config_note'), nullif(p->>'network_asset_id', '')::uuid, p_actor_id)
    on conflict (tenant_id, location_id) do update set kind = excluded.kind, config_note = excluded.config_note, network_asset_id = excluded.network_asset_id, updated_by = p_actor_id, updated_at = now() returning * into r;
  perform private.itm_log(p_tenant_id, p_actor_id, 'room.saved', l.campus_id, null, 'itm_room', r.id, jsonb_build_object('kind', r.kind));
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.itm_room_get_v1(p_tenant_id uuid, p_actor_id uuid, p_location_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.fac_locations := private.itm_room(p_tenant_id, p_location_id);
begin
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'view_basic'), false) then raise exception 'room not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('location', jsonb_build_object('id', l.id, 'name', l.name, 'code', l.code, 'campus_id', l.campus_id, 'kind', l.kind), 'profile', (select to_jsonb(r) - 'tenant_id' from public.itm_room_profiles r where r.tenant_id = p_tenant_id and r.location_id = l.id),
    'devices', coalesce((select jsonb_agg(private.itm_aj(a, private.itm_level(p_tenant_id, p_actor_id, a)) order by a.asset_tag) from public.itm_assets a where a.tenant_id = p_tenant_id and a.location_id = l.id and a.lifecycle not in ('retired', 'disposed')), '[]'::jsonb),
    'readiness', (select to_jsonb(x) - 'tenant_id' from (select * from public.itm_readiness d where d.tenant_id = p_tenant_id and d.location_id = l.id order by d.created_at desc limit 1) x));
end $$;
create function public.itm_rooms_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('location_id', l.id, 'name', l.name, 'campus_id', l.campus_id, 'kind', r.kind, 'device_count', (select count(*) from public.itm_assets a where a.tenant_id = l.tenant_id and a.location_id = l.id and a.lifecycle not in ('retired', 'disposed')),
      'ready', (select d.ready from public.itm_readiness d where d.tenant_id = l.tenant_id and d.location_id = l.id order by d.created_at desc limit 1), 'checked_on', (select d.checked_on from public.itm_readiness d where d.tenant_id = l.tenant_id and d.location_id = l.id order by d.created_at desc limit 1)) order by l.name)
    from public.itm_room_profiles r join public.fac_locations l on l.tenant_id = r.tenant_id and l.id = r.location_id
    where r.tenant_id = p_tenant_id and (nullif(p->>'campus_id', '') is null or l.campus_id = (p->>'campus_id')::uuid) and (nullif(p->>'kind', '') is null or r.kind = p->>'kind') and private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'view_basic')), '[]'::jsonb);
end $$;
create function public.itm_readiness_add_v1(p_tenant_id uuid, p_actor_id uuid, p_location_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.fac_locations := private.itm_room(p_tenant_id, p_location_id); d public.itm_readiness; v boolean[];
begin
  if not (coalesce(private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'room_manage'), false) or coalesce(private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'inspect'), false)) then raise exception 'room not found' using errcode = 'P0404'; end if;
  insert into public.itm_readiness (tenant_id, location_id, display_ok, audio_ok, network_ok, power_ok, ready, note, checked_by)
  values (p_tenant_id, l.id, (p->>'display_ok')::boolean, (p->>'audio_ok')::boolean, (p->>'network_ok')::boolean, (p->>'power_ok')::boolean,
    (p->>'display_ok')::boolean and (p->>'audio_ok')::boolean and (p->>'network_ok')::boolean and (p->>'power_ok')::boolean, private.itm_txt(p->>'note'), p_actor_id) returning * into d;
  perform private.itm_log(p_tenant_id, p_actor_id, 'room.readiness', l.campus_id, null, 'itm_readiness', d.id, jsonb_build_object('ready', d.ready));
  return to_jsonb(d) - 'tenant_id';
end $$;

-- ===========================================================================
-- 8. Service desk: IT device faults and repairs (building faults stay with M23)
-- ===========================================================================
create function private.itm_tk(p_tenant uuid, p_id uuid) returns public.itm_tickets language plpgsql stable security definer set search_path = '' as $$
declare t public.itm_tickets;
begin select * into t from public.itm_tickets where tenant_id = p_tenant and id = p_id; if not found then raise exception 'request not found' using errcode = 'P0404'; end if; return t; end $$;
-- 'manage' (assign, close), 'work' (the technician on it, or a manager), 'view' (also the reporter), else none
create function private.itm_tk_level(p_tenant uuid, p_user uuid, t public.itm_tickets) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(private.itm_can(p_tenant, p_user, t.campus_id, 'ticket_manage'), false) then return 'manage'; end if;
  if t.technician_user_id = p_user and coalesce(private.itm_can(p_tenant, p_user, t.campus_id, 'ticket_work'), false) then return 'work'; end if;
  if t.reporter_user_id = p_user then return 'view'; end if;
  if coalesce(private.itm_can(p_tenant, p_user, t.campus_id, 'ticket_work'), false) and private.itm_duty(p_tenant, p_user, array['it_admin', 'campus_it_admin', 'technician'], t.campus_id) then return 'view'; end if;
  if coalesce(private.itm_can(p_tenant, p_user, t.campus_id, 'view_full'), false) then return 'view'; end if;
  return 'none';
end $$;
create function private.itm_tk_need(p_tenant uuid, p_user uuid, p_id uuid, p_need text) returns public.itm_tickets language plpgsql stable security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk(p_tenant, p_id); v text := private.itm_tk_level(p_tenant, p_user, t);
begin
  if v = 'none' or (p_need = 'manage' and v <> 'manage') or (p_need = 'work' and v not in ('manage', 'work')) then raise exception 'request not found' using errcode = 'P0404'; end if;
  return t;
end $$;
create function private.itm_tkj(t public.itm_tickets) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'ticket_no', t.ticket_no, 'campus_id', t.campus_id, 'asset_id', t.asset_id, 'kind', t.kind, 'status', t.status, 'priority', t.priority, 'title', t.title, 'description', t.description, 'reporter_user_id', t.reporter_user_id,
    'technician_user_id', t.technician_user_id, 'diagnosis', t.diagnosis, 'vendor_id', t.vendor_id, 'vendor_ref', t.vendor_ref, 'replace_recommended', t.replace_recommended, 'facilities_request_id', t.facilities_request_id,
    'downtime_from', t.downtime_from, 'downtime_to', t.downtime_to, 'resolution', t.resolution, 'verified_by', t.verified_by, 'verified_at', t.verified_at, 'version', t.version, 'created_at', t.created_at, 'closed_at', t.closed_at)
$$;
create function private.itm_tev(p_tenant uuid, p_ticket uuid, p_kind text, p_body text, p_actor uuid) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.itm_ticket_events (tenant_id, ticket_id, kind, body, actor_user_id) values (p_tenant, p_ticket, p_kind, left(p_body, 800), p_actor)
$$;
create function public.itm_ticket_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets; a public.itm_assets; v_key text := private.itm_idem(p->>'idempotency_key'); v_campus uuid; v_n integer; u record; v_kind text := coalesce(p->>'kind', 'fault');
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('itm_idem:' || p_tenant_id::text || v_key));
  select * into t from public.itm_tickets where tenant_id = p_tenant_id and idempotency_key = v_key;
  if found then if t.reporter_user_id <> p_actor_id then raise exception 'idempotency key already used' using errcode = 'P0409'; end if; return private.itm_tkj(t) || jsonb_build_object('replayed', true); end if;
  if nullif(p->>'asset_id', '') is not null then
    a := private.itm_asset(p_tenant_id, (p->>'asset_id')::uuid);
    if private.itm_level(p_tenant_id, p_actor_id, a) = 'none' then raise exception 'asset not found' using errcode = 'P0404'; end if;
    v_campus := a.campus_id;
  else
    if v_kind <> 'support_request' then raise exception 'a fault or repair names the device' using errcode = '22023'; end if;
    v_campus := (p->>'campus_id')::uuid;
    if v_campus is null or not private.itm_covers(p_tenant_id, p_actor_id, v_campus) then raise exception 'say which campus the request is for' using errcode = '22023'; end if;
  end if;
  if nullif(p->>'facilities_request_id', '') is not null and not exists (select 1 from public.fac_requests r where r.tenant_id = p_tenant_id and r.id = (p->>'facilities_request_id')::uuid) then raise exception 'facilities request not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtext('itm_ticket_no:' || p_tenant_id::text));
  select count(*) + 1 into v_n from public.itm_tickets where tenant_id = p_tenant_id;
  insert into public.itm_tickets (tenant_id, campus_id, ticket_no, asset_id, kind, priority, title, description, reporter_user_id, facilities_request_id, idempotency_key)
  values (p_tenant_id, v_campus, 'IT-' || lpad(v_n::text, 5, '0'), a.id, v_kind, coalesce(p->>'priority', 'normal'), private.itm_txt(p->>'title'), private.itm_txt(p->>'description'), p_actor_id, nullif(p->>'facilities_request_id', '')::uuid, v_key) returning * into t;
  perform private.itm_tev(p_tenant_id, t.id, 'created', null, p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.created', t.campus_id, t.asset_id, 'itm_ticket', t.id, jsonb_build_object('kind', t.kind, 'priority', t.priority));
  for u in select distinct d.user_id from public.itm_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and d.role in ('it_admin', 'campus_it_admin', 'asset_manager') and (d.campus_id is null or d.campus_id = v_campus) and d.user_id <> p_actor_id loop
    perform private.notify(p_tenant_id, u.user_id, 'system', 'A new IT request needs attention', 'Open the IT service desk.', null);
  end loop;
  return private.itm_tkj(t);
end $$;
create function public.itm_ticket_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_technician_user_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'manage');
begin
  select * into t from public.itm_tickets where tenant_id = p_tenant_id and id = t.id for update;
  if t.status not in ('open', 'assigned', 'diagnosing') then raise exception 'the request is %', t.status using errcode = 'P0409'; end if;
  if not coalesce(private.itm_can(p_tenant_id, p_technician_user_id, t.campus_id, 'ticket_work'), false) then raise exception 'that person is not a technician for this campus' using errcode = '22023'; end if;
  update public.itm_tickets set technician_user_id = p_technician_user_id, status = case when status = 'open' then 'assigned' else status end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  perform private.itm_tev(p_tenant_id, t.id, 'assign', null, p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.assigned', t.campus_id, t.asset_id, 'itm_ticket', t.id, '{}'::jsonb);
  if p_technician_user_id <> p_actor_id then perform private.notify(p_tenant_id, p_technician_user_id, 'system', 'An IT request was assigned to you', 'Open the IT service desk.', null); end if;
  return private.itm_tkj(t);
end $$;
-- Moves a request forward. The technician diagnoses and repairs; a different person verifies. A device under repair is marked so, and comes back only after verification.
create function public.itm_ticket_progress_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'work'); a public.itm_assets; v_to text := p->>'status'; v_ok boolean;
begin
  select * into t from public.itm_tickets where tenant_id = p_tenant_id and id = t.id for update;
  if p ? 'expected_version' and (p->>'expected_version')::integer <> t.version then raise exception 'the request changed; reload it' using errcode = 'P0409'; end if;
  if v_to is not null then
    v_ok := case t.status when 'assigned' then v_to in ('diagnosing') when 'diagnosing' then v_to in ('awaiting_vendor', 'repaired') when 'awaiting_vendor' then v_to in ('diagnosing', 'repaired') else false end;
    if not coalesce(v_ok, false) then raise exception 'a % request cannot become %', t.status, v_to using errcode = 'P0409'; end if;
  elsif t.status in ('open', 'verified', 'closed', 'cancelled', 'repaired') then raise exception 'the request is %', t.status using errcode = 'P0409'; end if;
  if nullif(p->>'vendor_id', '') is not null and not exists (select 1 from public.vendors v where v.tenant_id = p_tenant_id and v.id = (p->>'vendor_id')::uuid) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  update public.itm_tickets set status = coalesce(v_to, status), diagnosis = case when p ? 'diagnosis' then private.itm_txt(p->>'diagnosis') else diagnosis end, vendor_id = case when p ? 'vendor_id' then nullif(p->>'vendor_id', '')::uuid else vendor_id end,
    vendor_ref = case when p ? 'vendor_ref' then private.itm_txt(p->>'vendor_ref') else vendor_ref end, replace_recommended = coalesce((p->>'replace_recommended')::boolean, replace_recommended),
    downtime_from = coalesce(case when p ? 'downtime_from' then (p->>'downtime_from')::timestamptz end, downtime_from, case when v_to = 'diagnosing' then now() end),
    resolution = case when p ? 'resolution' then private.itm_txt(p->>'resolution') else resolution end, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  if t.asset_id is not null and v_to = 'diagnosing' then
    select * into a from public.itm_assets where tenant_id = p_tenant_id and id = t.asset_id for update;
    if a.lifecycle in ('available', 'assigned', 'in_service', 'unavailable') then a := private.itm_move(p_tenant_id, p_actor_id, a, 'under_repair', t.ticket_no); end if;
    update public.itm_assets set op_status = 'down', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
  end if;
  perform private.itm_tev(p_tenant_id, t.id, case when v_to is not null then 'status' when p ? 'diagnosis' then 'diagnosis' else 'note' end, coalesce(v_to, left(coalesce(p->>'note', ''), 300)), p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.progress', t.campus_id, t.asset_id, 'itm_ticket', t.id, jsonb_build_object('status', t.status));
  if v_to = 'repaired' then perform private.notify(p_tenant_id, t.reporter_user_id, 'system', 'Your IT request was repaired', 'Please open the IT service desk to confirm.', null); end if;
  return private.itm_tkj(t);
end $$;
-- Verification: someone other than the technician confirms the repair; the device returns to service and downtime closes.
create function public.itm_ticket_verify_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk(p_tenant_id, p_ticket_id); a public.itm_assets; v text := private.itm_tk_level(p_tenant_id, p_actor_id, t);
begin
  if v = 'none' or (v = 'work') then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into t from public.itm_tickets where tenant_id = p_tenant_id and id = t.id for update;
  if t.technician_user_id = p_actor_id then return private.itm_denied(p_tenant_id, p_actor_id, t.campus_id, t.asset_id, 'self_verification'); end if;
  if t.status <> 'repaired' then raise exception 'the request is %', t.status using errcode = 'P0409'; end if;
  update public.itm_tickets set status = 'verified', verified_by = p_actor_id, verified_at = now(), downtime_to = coalesce(downtime_to, now()), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  if t.asset_id is not null then
    select * into a from public.itm_assets where tenant_id = p_tenant_id and id = t.asset_id for update;
    if a.lifecycle = 'under_repair' and not a.restricted then
      a := private.itm_move(p_tenant_id, p_actor_id, a, case when exists (select 1 from public.itm_assignments x where x.tenant_id = p_tenant_id and x.asset_id = a.id and x.status = 'active') then 'in_service' else 'available' end, t.ticket_no);
    end if;
    update public.itm_assets set op_status = 'operational', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
  end if;
  if t.vendor_id is not null and nullif(p->>'vendor_rating', '') is not null and coalesce(private.itm_can(p_tenant_id, p_actor_id, t.campus_id, 'ticket_manage'), false) then
    insert into public.itm_vendor_reviews (tenant_id, vendor_id, ticket_id, rating, note, reviewed_by) values (p_tenant_id, t.vendor_id, t.id, (p->>'vendor_rating')::integer, private.itm_txt(p->>'vendor_note'), p_actor_id);
  end if;
  perform private.itm_tev(p_tenant_id, t.id, 'verified', null, p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.verified', t.campus_id, t.asset_id, 'itm_ticket', t.id, '{}'::jsonb);
  return private.itm_tkj(t);
end $$;
create function public.itm_ticket_close_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_cancel boolean default false, p_note text default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk(p_tenant_id, p_ticket_id); v text := private.itm_tk_level(p_tenant_id, p_actor_id, t);
begin
  if not (v = 'manage' or (p_cancel and t.reporter_user_id = p_actor_id)) then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into t from public.itm_tickets where tenant_id = p_tenant_id and id = t.id for update;
  if p_cancel then
    if t.status not in ('open', 'assigned', 'diagnosing') then raise exception 'the request is %', t.status using errcode = 'P0409'; end if;
    if p_note is null or char_length(btrim(p_note)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
    update public.itm_tickets set status = 'cancelled', closed_at = now(), resolution = private.itm_txt(p_note), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
    if t.asset_id is not null and exists (select 1 from public.itm_assets a where a.tenant_id = p_tenant_id and a.id = t.asset_id and a.lifecycle = 'under_repair') then
      raise exception 'verify or reassign a repair that already took the device out of service' using errcode = 'P0409';
    end if;
  else
    if t.status <> 'verified' then raise exception 'verify the repair before closing the request' using errcode = 'P0409'; end if;
    update public.itm_tickets set status = 'closed', closed_at = now(), version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = t.id returning * into t;
  end if;
  perform private.itm_tev(p_tenant_id, t.id, 'status', t.status, p_actor_id);
  perform private.itm_log(p_tenant_id, p_actor_id, 'ticket.' || t.status, t.campus_id, t.asset_id, 'itm_ticket', t.id, '{}'::jsonb);
  return private.itm_tkj(t);
end $$;
create function public.itm_ticket_note_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid, p_body text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'view');
begin
  if p_body is null or char_length(btrim(p_body)) < 2 then raise exception 'a note is required' using errcode = '22023'; end if;
  perform private.itm_tev(p_tenant_id, t.id, 'note', private.itm_txt(p_body), p_actor_id);
  return jsonb_build_object('ok', true);
end $$;
create function public.itm_ticket_get_v1(p_tenant_id uuid, p_actor_id uuid, p_ticket_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.itm_tickets := private.itm_tk_need(p_tenant_id, p_actor_id, p_ticket_id, 'view');
begin
  return private.itm_tkj(t) || jsonb_build_object('your_access', private.itm_tk_level(p_tenant_id, p_actor_id, t), 'asset', (select jsonb_build_object('asset_tag', a.asset_tag, 'name', a.name, 'type', a.type) from public.itm_assets a where a.tenant_id = p_tenant_id and a.id = t.asset_id),
    'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'body', e.body, 'actor_user_id', e.actor_user_id, 'at', e.created_at) order by e.created_at) from public.itm_ticket_events e where e.tenant_id = p_tenant_id and e.ticket_id = t.id), '[]'::jsonb));
end $$;
create function public.itm_tickets_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0);
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.itm_tkj(x) order by x.created_at desc) from (select * from public.itm_tickets s where s.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or s.status = p->>'status')
    and (nullif(p->>'asset_id', '') is null or s.asset_id = (p->>'asset_id')::uuid) and (coalesce((p->>'mine')::boolean, false) = false or s.reporter_user_id = p_actor_id or s.technician_user_id = p_actor_id)
    and private.itm_tk_level(p_tenant_id, p_actor_id, s) <> 'none' order by s.created_at desc limit v_limit offset v_off) x), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 9. Warranty, AMC, vendor performance (vendors themselves stay in M17)
-- ===========================================================================
create function public.itm_contract_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_contracts; v_campus uuid := (p->>'campus_id')::uuid;
begin
  perform private.itm_need(p_tenant_id, p_actor_id, v_campus, 'contract');
  if nullif(p->>'asset_id', '') is not null and not exists (select 1 from public.itm_assets a where a.tenant_id = p_tenant_id and a.id = (p->>'asset_id')::uuid and a.campus_id = v_campus) then raise exception 'device not found at this campus' using errcode = 'P0404'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.itm_contracts (tenant_id, campus_id, kind, asset_id, vendor_id, provider_name, reference, coverage, contact_ref, starts_on, ends_on, remind_days, created_by)
    values (p_tenant_id, v_campus, p->>'kind', nullif(p->>'asset_id', '')::uuid, nullif(p->>'vendor_id', '')::uuid, private.itm_txt(p->>'provider_name'), private.itm_txt(p->>'reference'), private.itm_txt(p->>'coverage'), private.itm_txt(p->>'contact_ref'),
      (p->>'starts_on')::date, (p->>'ends_on')::date, coalesce((p->>'remind_days')::integer, 30), p_actor_id) returning * into c;
  else
    update public.itm_contracts set ends_on = coalesce((p->>'ends_on')::date, ends_on), coverage = case when p ? 'coverage' then private.itm_txt(p->>'coverage') else coverage end, status = coalesce(p->>'status', status), remind_days = coalesce((p->>'remind_days')::integer, remind_days),
      last_reminded_on = case when p ? 'ends_on' then null else last_reminded_on end where tenant_id = p_tenant_id and id = (p->>'id')::uuid and campus_id = v_campus returning * into c;
    if not found then raise exception 'contract not found' using errcode = 'P0404'; end if;
  end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'contract.saved', c.campus_id, c.asset_id, 'itm_contract', c.id, jsonb_build_object('kind', c.kind));
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.itm_contracts_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' order by c.ends_on) from public.itm_contracts c where c.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or c.status = p->>'status')
    and (nullif(p->>'asset_id', '') is null or c.asset_id = (p->>'asset_id')::uuid) and (private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'contract') or private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report'))), '[]'::jsonb);
end $$;
create function public.itm_expiring_v1(p_tenant_id uuid, p_actor_id uuid, p_days integer default 60) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  p_days := least(greatest(coalesce(p_days, 60), 1), 365);
  return jsonb_build_object(
    'warranties', coalesce((select jsonb_agg(jsonb_build_object('asset_id', a.id, 'asset_tag', a.asset_tag, 'campus_id', a.campus_id, 'expires_on', a.warranty_expires_on) order by a.warranty_expires_on) from public.itm_assets a where a.tenant_id = p_tenant_id and a.warranty_expires_on between private.itm_today() and private.itm_today() + p_days
      and a.lifecycle not in ('retired', 'disposed') and private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'view_basic')), '[]'::jsonb),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'campus_id', c.campus_id, 'ends_on', c.ends_on) order by c.ends_on) from public.itm_contracts c where c.tenant_id = p_tenant_id and c.status = 'active' and c.ends_on between private.itm_today() and private.itm_today() + p_days
      and private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'contract')), '[]'::jsonb),
    'licences', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'software_id', l.software_id, 'valid_to', l.valid_to) order by l.valid_to) from public.itm_licences l where l.tenant_id = p_tenant_id and l.status = 'active' and l.valid_to between private.itm_today() and private.itm_today() + p_days
      and private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'software')), '[]'::jsonb));
end $$;
create function public.itm_vendor_review_v1(p_tenant_id uuid, p_actor_id uuid, p_vendor_id uuid, p_rating integer, p_note text default null, p_ticket_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.itm_vendor_reviews;
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'asset_manager']) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.vendors v where v.tenant_id = p_tenant_id and v.id = p_vendor_id) then raise exception 'vendor not found' using errcode = 'P0404'; end if;
  insert into public.itm_vendor_reviews (tenant_id, vendor_id, ticket_id, rating, note, reviewed_by) values (p_tenant_id, p_vendor_id, p_ticket_id, p_rating, private.itm_txt(p_note), p_actor_id) returning * into r;
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.itm_vendor_performance_v1(p_tenant_id uuid, p_actor_id uuid, p_vendor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'asset_manager', 'finance_viewer', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('vendor_id', p_vendor_id, 'reviews', (select count(*) from public.itm_vendor_reviews r where r.tenant_id = p_tenant_id and r.vendor_id = p_vendor_id),
    'average_rating', (select round(avg(rating)::numeric, 2) from public.itm_vendor_reviews r where r.tenant_id = p_tenant_id and r.vendor_id = p_vendor_id),
    'repairs', (select count(*) from public.itm_tickets t where t.tenant_id = p_tenant_id and t.vendor_id = p_vendor_id),
    'median_repair_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from t.verified_at - t.created_at) / 3600))::numeric, 1) from public.itm_tickets t where t.tenant_id = p_tenant_id and t.vendor_id = p_vendor_id and t.verified_at is not null));
end $$;

-- ===========================================================================
-- 10. Software catalogue and licences (no key is stored; only a reference to a secret manager entry)
-- ===========================================================================
create function public.itm_software_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.itm_software;
begin
  perform private.itm_need(p_tenant_id, p_actor_id, null, 'software');
  if nullif(p->>'id', '') is null then
    insert into public.itm_software (tenant_id, name, publisher, version, category, created_by) values (p_tenant_id, private.itm_txt(p->>'name'), private.itm_txt(p->>'publisher'), private.itm_txt(p->>'version'), coalesce(p->>'category', 'application'), p_actor_id) returning * into s;
  else
    update public.itm_software set publisher = case when p ? 'publisher' then private.itm_txt(p->>'publisher') else publisher end, status = coalesce(p->>'status', status), category = coalesce(p->>'category', category) where tenant_id = p_tenant_id and id = (p->>'id')::uuid returning * into s;
    if not found then raise exception 'software not found' using errcode = 'P0404'; end if;
  end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'software.saved', null, null, 'itm_software', s.id, '{}'::jsonb);
  return to_jsonb(s) - 'tenant_id';
end $$;
create function public.itm_software_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'asset_manager', 'technician', 'auditor', 'finance_viewer']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) - 'tenant_id' order by s.name) from public.itm_software s where s.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;
create function public.itm_licence_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.itm_licences; v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_ref text := nullif(btrim(p->>'secret_ref'), '');
begin
  perform private.itm_need(p_tenant_id, p_actor_id, v_campus, 'software');
  if v_ref is not null and (v_ref !~ '^[a-z0-9][a-z0-9:/_-]{2,99}$' or v_ref ~ '[A-Za-z0-9]{4,6}(-[A-Za-z0-9]{4,6}){3,}') then raise exception 'a licence key is never stored: give only the name of its secret manager entry' using errcode = '22023'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.itm_licences (tenant_id, software_id, campus_id, licence_type, seats, valid_from, valid_to, vendor_id, purchase_ref, secret_ref, remind_days, created_by)
    values (p_tenant_id, (p->>'software_id')::uuid, v_campus, p->>'licence_type', (p->>'seats')::integer, (p->>'valid_from')::date, (p->>'valid_to')::date, nullif(p->>'vendor_id', '')::uuid, private.itm_txt(p->>'purchase_ref'), v_ref, coalesce((p->>'remind_days')::integer, 30), p_actor_id) returning * into l;
  else
    update public.itm_licences set seats = coalesce((p->>'seats')::integer, seats), valid_to = coalesce((p->>'valid_to')::date, valid_to), status = coalesce(p->>'status', status), secret_ref = case when p ? 'secret_ref' then v_ref else secret_ref end,
      last_reminded_on = case when p ? 'valid_to' then null else last_reminded_on end where tenant_id = p_tenant_id and id = (p->>'id')::uuid returning * into l;
    if not found then raise exception 'licence not found' using errcode = 'P0404'; end if;
  end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'licence.saved', l.campus_id, null, 'itm_licence', l.id, '{}'::jsonb);
  return private.itm_licj(l);
end $$;
-- A licence never shows its secret reference to anyone who reads the list; only whether one is on file.
create function private.itm_licj(l public.itm_licences) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'software_id', l.software_id, 'campus_id', l.campus_id, 'licence_type', l.licence_type, 'seats', l.seats, 'valid_from', l.valid_from, 'valid_to', l.valid_to, 'vendor_id', l.vendor_id, 'purchase_ref', l.purchase_ref,
    'status', l.status, 'has_secret_ref', l.secret_ref is not null,
    'seats_in_use', (select count(*) from public.itm_installs i where i.tenant_id = l.tenant_id and i.licence_id = l.id and i.removed_on is null),
    'compliance', case when l.status = 'cancelled' then 'cancelled' when l.valid_to < private.itm_today() then 'expired'
      when l.seats is not null and (select count(*) from public.itm_installs i where i.tenant_id = l.tenant_id and i.licence_id = l.id and i.removed_on is null) > l.seats then 'over_licensed'
      when l.valid_to is not null and l.valid_to <= private.itm_today() + l.remind_days then 'expiring' else 'compliant' end)
$$;
create function public.itm_licences_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(private.itm_licj(l) order by l.valid_to nulls last) from public.itm_licences l where l.tenant_id = p_tenant_id and (nullif(p->>'software_id', '') is null or l.software_id = (p->>'software_id')::uuid)
    and (private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'software') or private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'report'))), '[]'::jsonb);
end $$;
create function public.itm_install_record_v1(p_tenant_id uuid, p_actor_id uuid, p_licence_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.itm_licences; i public.itm_installs; v_asset uuid := nullif(p->>'asset_id', '')::uuid; v_user uuid := nullif(p->>'user_id', '')::uuid; v_used integer;
begin
  select * into l from public.itm_licences where tenant_id = p_tenant_id and id = p_licence_id for update;
  if not found or not coalesce(private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'software'), false) then raise exception 'licence not found' using errcode = 'P0404'; end if;
  if l.status <> 'active' or l.valid_to < private.itm_today() then raise exception 'the licence is not active' using errcode = 'P0409'; end if;
  if l.licence_type = 'per_device' and v_asset is null then raise exception 'a per-device licence is installed on a device' using errcode = '22023'; end if;
  if l.licence_type = 'per_user' and v_user is null then raise exception 'a per-user licence is given to a user' using errcode = '22023'; end if;
  if v_asset is not null and not exists (select 1 from public.itm_assets a where a.tenant_id = p_tenant_id and a.id = v_asset and a.lifecycle not in ('retired', 'disposed') and (l.campus_id is null or a.campus_id = l.campus_id) and private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'software')) then raise exception 'device not found' using errcode = 'P0404'; end if;
  if v_user is not null and not private.itm_staff(p_tenant_id, v_user) then raise exception 'user not found' using errcode = 'P0404'; end if;
  select count(*) into v_used from public.itm_installs x where x.tenant_id = p_tenant_id and x.licence_id = l.id and x.removed_on is null;
  if l.seats is not null and v_used >= l.seats then raise exception 'no seats remain on this licence' using errcode = '22023'; end if;
  insert into public.itm_installs (tenant_id, licence_id, asset_id, user_id, recorded_by) values (p_tenant_id, l.id, v_asset, v_user, p_actor_id) returning * into i;
  perform private.itm_log(p_tenant_id, p_actor_id, 'install.recorded', l.campus_id, v_asset, 'itm_install', i.id, jsonb_build_object('source', 'manual'));
  return to_jsonb(i) - 'tenant_id';
end $$;
create function public.itm_install_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_install_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.itm_installs; l public.itm_licences;
begin
  select * into i from public.itm_installs where tenant_id = p_tenant_id and id = p_install_id for update;
  if not found then raise exception 'install not found' using errcode = 'P0404'; end if;
  select * into l from public.itm_licences where tenant_id = p_tenant_id and id = i.licence_id;
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'software'), false) then raise exception 'install not found' using errcode = 'P0404'; end if;
  if i.removed_on is not null then raise exception 'already removed' using errcode = 'P0409'; end if;
  update public.itm_installs set removed_on = greatest(i.installed_on, private.itm_today()) where tenant_id = p_tenant_id and id = i.id returning * into i;
  perform private.itm_log(p_tenant_id, p_actor_id, 'install.removed', l.campus_id, i.asset_id, 'itm_install', i.id, '{}'::jsonb);
  return to_jsonb(i) - 'tenant_id';
end $$;

-- ===========================================================================
-- 11. Security posture, incidents, revocation (manual and provider are never merged)
-- ===========================================================================
create function private.itm_postj(r public.itm_posture) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('source', r.source, 'encryption', r.encryption, 'os_name', r.os_name, 'os_version', r.os_version, 'patch_status', r.patch_status, 'endpoint_protection', r.endpoint_protection,
    'compliance', r.compliance, 'risk_class', r.risk_class, 'last_checkin', r.last_checkin, 'updated_at', r.updated_at,
    'verification', case when r.source = 'provider' then 'provider_reported' else 'manual_unverified' end)
$$;
create function public.itm_posture_set_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'security_manage'); r public.itm_posture;
begin
  insert into public.itm_posture (tenant_id, asset_id, source, encryption, os_name, os_version, patch_status, endpoint_protection, compliance, risk_class, last_checkin, recorded_by)
  values (p_tenant_id, a.id, 'manual', coalesce(p->>'encryption', 'unknown'), private.itm_txt(p->>'os_name'), private.itm_txt(p->>'os_version'), coalesce(p->>'patch_status', 'unknown'), coalesce(p->>'endpoint_protection', 'unknown'),
    coalesce(p->>'compliance', 'unknown'), coalesce(p->>'risk_class', 'unclassified'), (p->>'last_checkin')::timestamptz, p_actor_id)
  on conflict (tenant_id, asset_id, source) do update set encryption = excluded.encryption, os_name = excluded.os_name, os_version = excluded.os_version, patch_status = excluded.patch_status, endpoint_protection = excluded.endpoint_protection,
    compliance = excluded.compliance, risk_class = excluded.risk_class, last_checkin = excluded.last_checkin, recorded_by = p_actor_id, updated_at = now() returning * into r;
  perform private.itm_log(p_tenant_id, p_actor_id, 'posture.manual', a.campus_id, a.id, 'itm_posture', r.id, '{}'::jsonb);
  return private.itm_postj(r);
end $$;
-- A device is shown "verified" only when an M30 connection reported it, recently, as compliant. A hand-typed record never reads as secure.
create function public.itm_posture_get_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'security_view'); m public.itm_posture; v public.itm_posture;
begin
  select * into m from public.itm_posture where tenant_id = p_tenant_id and asset_id = a.id and source = 'manual';
  select * into v from public.itm_posture where tenant_id = p_tenant_id and asset_id = a.id and source = 'provider';
  perform private.itm_log(p_tenant_id, p_actor_id, 'posture.read', a.campus_id, a.id, 'itm_posture', null, '{}'::jsonb);
  return jsonb_build_object('asset_id', a.id, 'manual', case when m.id is not null then private.itm_postj(m) end, 'provider', case when v.id is not null then private.itm_postj(v) end,
    'verified_secure', coalesce(v.id is not null and v.compliance = 'compliant' and v.encryption = 'enabled' and v.endpoint_protection = 'active' and v.last_checkin > now() - interval '7 days', false),
    'note', 'Only provider-reported data from an approved integration can be treated as verified; manual entries are the school''s own record.');
end $$;
-- For the M30 sync worker only (service role). The connection must be an active M30 connection of this school. No provider call is made here, and no MDM connection kind exists in M30 today.
create function public.itm_posture_ingest_v1(p_tenant_id uuid, p_connection_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets; r public.itm_posture;
begin
  if not exists (select 1 from public.int_connections c where c.tenant_id = p_tenant_id and c.id = p_connection_id and c.status = 'active') then raise exception 'integration connection is not active' using errcode = '42501'; end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = p_asset_id and lifecycle not in ('retired', 'disposed');
  if not found then raise exception 'asset not found' using errcode = 'P0404'; end if;
  insert into public.itm_posture (tenant_id, asset_id, source, connection_id, encryption, os_name, os_version, patch_status, endpoint_protection, compliance, risk_class, last_checkin)
  values (p_tenant_id, a.id, 'provider', p_connection_id, coalesce(p->>'encryption', 'unknown'), left(p->>'os_name', 60), left(p->>'os_version', 60), coalesce(p->>'patch_status', 'unknown'), coalesce(p->>'endpoint_protection', 'unknown'),
    coalesce(p->>'compliance', 'unknown'), coalesce(p->>'risk_class', 'unclassified'), (p->>'last_checkin')::timestamptz)
  on conflict (tenant_id, asset_id, source) do update set connection_id = excluded.connection_id, encryption = excluded.encryption, os_name = excluded.os_name, os_version = excluded.os_version, patch_status = excluded.patch_status,
    endpoint_protection = excluded.endpoint_protection, compliance = excluded.compliance, risk_class = excluded.risk_class, last_checkin = excluded.last_checkin, updated_at = now() returning * into r;
  perform private.itm_log(p_tenant_id, null, 'posture.provider', a.campus_id, a.id, 'itm_posture', r.id, '{}'::jsonb);
  return private.itm_postj(r);
end $$;
create function public.itm_install_ingest_v1(p_tenant_id uuid, p_connection_id uuid, p_licence_id uuid, p_asset_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.itm_installs;
begin
  if not exists (select 1 from public.int_connections c where c.tenant_id = p_tenant_id and c.id = p_connection_id and c.status = 'active') then raise exception 'integration connection is not active' using errcode = '42501'; end if;
  insert into public.itm_installs (tenant_id, licence_id, asset_id, source, connection_id) values (p_tenant_id, p_licence_id, p_asset_id, 'provider', p_connection_id) on conflict do nothing returning * into i;
  perform private.itm_log(p_tenant_id, null, 'install.provider', null, p_asset_id, 'itm_install', i.id, '{}'::jsonb);
  return jsonb_build_object('recorded', i.id is not null);
end $$;
create function public.itm_incident_report_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'any'); i public.itm_incidents; v_kind text := p->>'kind'; u record;
begin
  if p_actor_id is null or not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.itm_incidents (tenant_id, asset_id, kind, security_ref, note, reported_by) values (p_tenant_id, a.id, v_kind, private.itm_txt(p->>'security_ref'), private.itm_txt(p->>'note'), p_actor_id) returning * into i;
  if v_kind in ('lost', 'stolen', 'compromised') then
    update public.itm_assets set restricted = true, restricted_reason = left(v_kind || ' - reported', 200), op_status = 'unavailable', version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
    for u in select distinct d.user_id from public.itm_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and d.role in ('it_admin', 'campus_it_admin') and (d.campus_id is null or d.campus_id = a.campus_id) and d.user_id <> p_actor_id loop
      perform private.notify(p_tenant_id, u.user_id, 'system', 'A device was reported lost or stolen', 'Open IT assets to review it.', null);
    end loop;
  end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'incident.reported', a.campus_id, a.id, 'itm_incident', i.id, jsonb_build_object('kind', v_kind));
  return jsonb_build_object('id', i.id, 'kind', i.kind, 'status', i.status, 'asset_restricted', v_kind in ('lost', 'stolen', 'compromised'));
end $$;
create function public.itm_incident_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_incident_id uuid, p_status text, p_note text default null, p_lift_restriction boolean default false) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare i public.itm_incidents; a public.itm_assets;
begin
  select * into i from public.itm_incidents where tenant_id = p_tenant_id and id = p_incident_id for update;
  if not found then raise exception 'incident not found' using errcode = 'P0404'; end if;
  a := private.itm_asset_need(p_tenant_id, p_actor_id, i.asset_id, 'security_manage');
  if i.status = 'closed' then raise exception 'the incident is closed' using errcode = 'P0409'; end if;
  if p_status not in ('confirmed', 'recovered', 'closed') then raise exception 'invalid status' using errcode = '22023'; end if;
  if p_status = 'closed' and (p_note is null or char_length(btrim(p_note)) < 3) then raise exception 'a closing note is required' using errcode = '22023'; end if;
  if p_lift_restriction and (not coalesce(private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'override'), false) or p_status not in ('recovered', 'closed')) then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'lift_restriction'); end if;
  update public.itm_incidents set status = p_status, resolved_by = p_actor_id, resolution_note = private.itm_txt(p_note), closed_at = case when p_status = 'closed' then now() end where tenant_id = p_tenant_id and id = i.id returning * into i;
  if p_lift_restriction then
    update public.itm_assets set restricted = false, restricted_reason = null, version = version + 1, updated_at = now() where tenant_id = p_tenant_id and id = a.id;
  end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'incident.' || p_status, a.campus_id, a.id, 'itm_incident', i.id, jsonb_build_object('lifted', p_lift_restriction));
  return jsonb_build_object('id', i.id, 'status', i.status);
end $$;
create function public.itm_incidents_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'technician', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'asset_id', i.asset_id, 'kind', i.kind, 'status', i.status, 'security_ref', i.security_ref, 'created_at', i.created_at) order by i.created_at desc)
    from public.itm_incidents i join public.itm_assets a on a.tenant_id = i.tenant_id and a.id = i.asset_id where i.tenant_id = p_tenant_id and (p_status is null or i.status = p_status) and private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'security_view')), '[]'::jsonb);
end $$;
-- A revocation request is a record. DronaIQ cannot revoke access on a vendor system; "actioned" means an administrator states it was done elsewhere.
create function public.itm_revocation_request_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid, p_reason text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.itm_assets := private.itm_asset_need(p_tenant_id, p_actor_id, p_asset_id, 'security_manage'); r public.itm_revocations;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  insert into public.itm_revocations (tenant_id, asset_id, reason, requested_by) values (p_tenant_id, a.id, private.itm_txt(p_reason), p_actor_id) returning * into r;
  perform private.itm_log(p_tenant_id, p_actor_id, 'revocation.requested', a.campus_id, a.id, 'itm_revocation', r.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;
create function public.itm_revocation_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_actioned boolean, p_note text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare r public.itm_revocations; a public.itm_assets;
begin
  select * into r from public.itm_revocations where tenant_id = p_tenant_id and id = p_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  a := private.itm_asset_need(p_tenant_id, p_actor_id, r.asset_id, 'override');
  if r.status <> 'requested' then raise exception 'already decided' using errcode = 'P0409'; end if;
  if r.requested_by = p_actor_id then return private.itm_denied(p_tenant_id, p_actor_id, a.campus_id, a.id, 'self_approval'); end if;
  if p_note is null or char_length(btrim(p_note)) < 3 then raise exception 'a note is required' using errcode = '22023'; end if;
  update public.itm_revocations set status = case when p_actioned then 'actioned' else 'declined' end, decided_by = p_actor_id, decision_note = private.itm_txt(p_note), decided_at = now() where tenant_id = p_tenant_id and id = r.id returning * into r;
  perform private.itm_log(p_tenant_id, p_actor_id, 'revocation.' || r.status, a.campus_id, a.id, 'itm_revocation', r.id, '{}'::jsonb);
  return to_jsonb(r) - 'tenant_id';
end $$;

-- ===========================================================================
-- 12. Verification audits
-- ===========================================================================
create function private.itm_camp(p_tenant uuid, p_user uuid, p_id uuid, p_cap text) returns public.itm_audit_campaigns language plpgsql stable security definer set search_path = '' as $$
declare c public.itm_audit_campaigns;
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant and id = p_id;
  if not found or not (coalesce(private.itm_can(p_tenant, p_user, c.campus_id, p_cap), false) or (p_cap = 'audit_manage' and false)) then raise exception 'audit not found' using errcode = 'P0404'; end if;
  return c;
end $$;
create function public.itm_audit_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns; v_campus uuid := (p->>'campus_id')::uuid; n integer;
begin
  perform private.itm_need(p_tenant_id, p_actor_id, v_campus, 'audit_manage');
  insert into public.itm_audit_campaigns (tenant_id, campus_id, name, scope_type, due_on, created_by) values (p_tenant_id, v_campus, private.itm_txt(p->>'name'), nullif(p->>'scope_type', ''), (p->>'due_on')::date, p_actor_id) returning * into c;
  insert into public.itm_audit_items (tenant_id, campaign_id, asset_id, expected_location_id, expected_serial)
    select p_tenant_id, c.id, a.id, a.location_id, a.serial_no from public.itm_assets a where a.tenant_id = p_tenant_id and a.campus_id = v_campus and a.lifecycle not in ('received', 'retired', 'disposed') and (c.scope_type is null or a.type = c.scope_type);
  get diagnostics n = row_count;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.created', v_campus, null, 'itm_audit_campaign', c.id, jsonb_build_object('items', n));
  return to_jsonb(c) - 'tenant_id' || jsonb_build_object('item_count', n);
end $$;
create function public.itm_audit_open_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns := private.itm_camp(p_tenant_id, p_actor_id, p_id, 'audit_manage');
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = c.id for update;
  if c.status <> 'draft' then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  update public.itm_audit_campaigns set status = 'open' where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.opened', c.campus_id, null, 'itm_audit_campaign', c.id, '{}'::jsonb);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.itm_audit_assign_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_user_id uuid, p_location_id uuid default null) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns := private.itm_camp(p_tenant_id, p_actor_id, p_id, 'audit_manage'); n integer;
begin
  if c.status not in ('draft', 'open') then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  if not coalesce(private.itm_can(p_tenant_id, p_user_id, c.campus_id, 'audit_verify'), false) then raise exception 'that person cannot verify devices for this campus' using errcode = '22023'; end if;
  update public.itm_audit_items set assigned_to = p_user_id where tenant_id = p_tenant_id and campaign_id = c.id and result = 'pending' and (p_location_id is null or expected_location_id = p_location_id);
  get diagnostics n = row_count;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.assigned', c.campus_id, null, 'itm_audit_campaign', c.id, jsonb_build_object('items', n));
  return jsonb_build_object('assigned', n);
end $$;
create function public.itm_audit_verify_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p jsonb) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare it public.itm_audit_items; c public.itm_audit_campaigns; a public.itm_assets; v_result text := p->>'result'; v_loc uuid := nullif(p->>'found_location_id', '')::uuid; v_serial text := nullif(btrim(p->>'found_serial'), '');
begin
  select * into it from public.itm_audit_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'audit item not found' using errcode = 'P0404'; end if;
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = it.campaign_id;
  if not coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'audit_verify'), false) or (it.assigned_to is not null and it.assigned_to <> p_actor_id and not coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'audit_manage'), false)) then raise exception 'audit item not found' using errcode = 'P0404'; end if;
  if c.status <> 'open' then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  if it.result <> 'pending' then raise exception 'this item has already been recorded' using errcode = 'P0409'; end if;
  if v_result not in ('verified', 'missing', 'condition_issue') then raise exception 'result must be verified, missing or condition_issue; mismatches are detected from what is found' using errcode = '22023'; end if;
  select * into a from public.itm_assets where tenant_id = p_tenant_id and id = it.asset_id;
  if v_result <> 'missing' then
    if v_serial is not null and lower(v_serial) is distinct from lower(coalesce(it.expected_serial, '')) then v_result := 'serial_mismatch';
    elsif v_loc is not null and (not exists (select 1 from public.fac_locations l where l.tenant_id = p_tenant_id and l.id = v_loc and l.campus_id = c.campus_id) or v_loc is distinct from it.expected_location_id) then v_result := 'location_mismatch'; end if;
  end if;
  update public.itm_audit_items set result = v_result, found_location_id = case when v_loc is not null and exists (select 1 from public.fac_locations l where l.tenant_id = p_tenant_id and l.id = v_loc) then v_loc end, found_serial = left(v_serial, 60), condition = p->>'condition', note = private.itm_txt(p->>'note'),
    verified_by = p_actor_id, verified_at = now() where tenant_id = p_tenant_id and id = it.id returning * into it;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.item', c.campus_id, a.id, 'itm_audit_item', it.id, jsonb_build_object('result', it.result));
  return jsonb_build_object('id', it.id, 'result', it.result, 'discrepancy', it.result <> 'verified');
end $$;
create function public.itm_audit_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_resolution text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare it public.itm_audit_items; c public.itm_audit_campaigns;
begin
  select * into it from public.itm_audit_items where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'audit item not found' using errcode = 'P0404'; end if;
  c := private.itm_camp(p_tenant_id, p_actor_id, it.campaign_id, 'audit_manage');
  if it.result in ('pending', 'verified') then raise exception 'there is no discrepancy to resolve' using errcode = 'P0409'; end if;
  if c.status not in ('open', 'submitted') then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  if p_resolution is null or char_length(btrim(p_resolution)) < 5 then raise exception 'a resolution is required' using errcode = '22023'; end if;
  update public.itm_audit_items set resolution = private.itm_txt(p_resolution), resolved_by = p_actor_id, resolved_at = now() where tenant_id = p_tenant_id and id = it.id returning * into it;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.resolved', c.campus_id, it.asset_id, 'itm_audit_item', it.id, '{}'::jsonb);
  return jsonb_build_object('id', it.id, 'resolved', true);
end $$;
create function public.itm_audit_submit_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns := private.itm_camp(p_tenant_id, p_actor_id, p_id, 'audit_manage');
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = c.id for update;
  if c.status <> 'open' then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  if exists (select 1 from public.itm_audit_items i where i.tenant_id = p_tenant_id and i.campaign_id = c.id and i.result = 'pending') then raise exception 'every device must be checked before the audit is submitted' using errcode = 'P0409'; end if;
  update public.itm_audit_campaigns set status = 'submitted' where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.submitted', c.campus_id, null, 'itm_audit_campaign', c.id, '{}'::jsonb);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.itm_audit_approve_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns := private.itm_camp(p_tenant_id, p_actor_id, p_id, 'retire_approve');
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = c.id for update;
  if c.status <> 'submitted' then raise exception 'the audit is %', c.status using errcode = 'P0409'; end if;
  if c.created_by = p_actor_id then return private.itm_denied(p_tenant_id, p_actor_id, c.campus_id, null, 'self_approval'); end if;
  if exists (select 1 from public.itm_audit_items i where i.tenant_id = p_tenant_id and i.campaign_id = c.id and i.result <> 'verified' and i.resolved_at is null) then raise exception 'every discrepancy needs a recorded resolution first' using errcode = 'P0409'; end if;
  update public.itm_audit_campaigns set status = 'approved', approved_by = p_actor_id, approved_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.approved', c.campus_id, null, 'itm_audit_campaign', c.id, '{}'::jsonb);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.itm_audit_close_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.itm_audit_campaigns := private.itm_camp(p_tenant_id, p_actor_id, p_id, 'audit_manage');
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = c.id for update;
  if c.status <> 'approved' then raise exception 'the audit must be approved before it is closed' using errcode = 'P0409'; end if;
  update public.itm_audit_campaigns set status = 'closed', closed_at = now() where tenant_id = p_tenant_id and id = c.id returning * into c;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.closed', c.campus_id, null, 'itm_audit_campaign', c.id, '{}'::jsonb);
  return to_jsonb(c) - 'tenant_id';
end $$;
create function public.itm_audit_get_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.itm_audit_campaigns; v_mgr boolean;
begin
  select * into c from public.itm_audit_campaigns where tenant_id = p_tenant_id and id = p_id;
  if not found or not (coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'audit_verify'), false) or coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report'), false)) then raise exception 'audit not found' using errcode = 'P0404'; end if;
  v_mgr := coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'audit_manage'), false) or coalesce(private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report'), false);
  return to_jsonb(c) - 'tenant_id' || jsonb_build_object('summary', (select jsonb_object_agg(r, n) from (select result r, count(*) n from public.itm_audit_items where tenant_id = p_tenant_id and campaign_id = c.id group by result) s),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'asset_id', i.asset_id, 'asset_tag', a.asset_tag, 'result', i.result, 'assigned_to', i.assigned_to, 'expected_location_id', i.expected_location_id, 'found_location_id', i.found_location_id, 'resolution', i.resolution, 'resolved', i.resolved_at is not null) order by a.asset_tag)
      from public.itm_audit_items i join public.itm_assets a on a.tenant_id = i.tenant_id and a.id = i.asset_id where i.tenant_id = p_tenant_id and i.campaign_id = c.id and (v_mgr or i.assigned_to = p_actor_id)), '[]'::jsonb));
end $$;
create function public.itm_audits_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(c) - 'tenant_id' order by c.created_at desc) from public.itm_audit_campaigns c where c.tenant_id = p_tenant_id and (p_status is null or c.status = p_status)
    and (private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'audit_manage') or private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report')
      or exists (select 1 from public.itm_audit_items i where i.tenant_id = c.tenant_id and i.campaign_id = c.id and i.assigned_to = p_actor_id))), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 13. Documents (M25 holds the file; the parent record is authorised first)
-- ===========================================================================
create function private.itm_doc_parent(p_tenant uuid, p_user uuid, p_type text, p_id uuid, p_write boolean) returns void language plpgsql stable security definer set search_path = '' as $$
declare v_campus uuid; v_ok boolean := false;
begin
  if p_type = 'asset' then select campus_id into v_campus from public.itm_assets where tenant_id = p_tenant and id = p_id; v_ok := coalesce(private.itm_can(p_tenant, p_user, v_campus, case when p_write then 'asset_write' else 'view_full' end), false);
  elsif p_type = 'contract' then select campus_id into v_campus from public.itm_contracts where tenant_id = p_tenant and id = p_id; v_ok := coalesce(private.itm_can(p_tenant, p_user, v_campus, 'contract'), false) or (not p_write and coalesce(private.itm_can(p_tenant, p_user, v_campus, 'report'), false));
  elsif p_type = 'licence' then select coalesce(campus_id, (select min(id) from public.campuses where tenant_id = p_tenant)) into v_campus from public.itm_licences where tenant_id = p_tenant and id = p_id; v_ok := coalesce(private.itm_can(p_tenant, p_user, v_campus, 'software'), false);
  elsif p_type = 'ticket' then select campus_id into v_campus from public.itm_tickets where tenant_id = p_tenant and id = p_id; v_ok := (p_write and coalesce(private.itm_can(p_tenant, p_user, v_campus, 'ticket_work'), false)) or (not p_write and private.itm_tk_level(p_tenant, p_user, private.itm_tk(p_tenant, p_id)) <> 'none'); end if;
  if v_campus is null or not v_ok then raise exception 'record not found' using errcode = 'P0404'; end if;
end $$;
create function public.itm_document_link_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid, p_document_id uuid, p_kind text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.itm_documents;
begin
  perform private.itm_doc_parent(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, true);
  if not exists (select 1 from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id and x.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  insert into public.itm_documents (tenant_id, ref_type, ref_id, document_id, kind, linked_by) values (p_tenant_id, p_ref_type, p_ref_id, p_document_id, p_kind, p_actor_id) on conflict (tenant_id, ref_type, ref_id, document_id) do nothing returning * into d;
  perform private.itm_log(p_tenant_id, p_actor_id, 'document.linked', null, case when p_ref_type = 'asset' then p_ref_id end, 'itm_' || p_ref_type, p_ref_id, jsonb_build_object('kind', p_kind));
  return jsonb_build_object('linked', d.id is not null);
end $$;
create function public.itm_documents_v1(p_tenant_id uuid, p_actor_id uuid, p_ref_type text, p_ref_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.itm_doc_parent(p_tenant_id, p_actor_id, p_ref_type, p_ref_id, false);
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'document_id', d.document_id, 'kind', d.kind, 'linked_at', d.created_at) order by d.created_at) from public.itm_documents d where d.tenant_id = p_tenant_id and d.ref_type = p_ref_type and d.ref_id = p_ref_id), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 14. Reports and the audit trail (counts only; no secret, no student or staff detail, security findings only for those cleared)
-- ===========================================================================
create function public.itm_report_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_sec boolean := private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'technician', 'auditor']);
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'campus_it_admin', 'asset_manager', 'finance_viewer', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  return (with va as (select * from public.itm_assets a where a.tenant_id = p_tenant_id and (v_campus is null or a.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'report')),
    vt as (select * from public.itm_tickets t where t.tenant_id = p_tenant_id and (v_campus is null or t.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, t.campus_id, 'report'))
  select jsonb_build_object(
    'total', (select count(*) from va),
    'by_type', coalesce((select jsonb_object_agg(type, n) from (select type, count(*) n from va group by type) s), '{}'::jsonb),
    'by_campus', coalesce((select jsonb_object_agg(campus_id::text, n) from (select campus_id, count(*) n from va group by campus_id) s), '{}'::jsonb),
    'by_location', coalesce((select jsonb_object_agg(location_id::text, n) from (select location_id, count(*) n from va where location_id is not null group by location_id) s), '{}'::jsonb),
    'by_lifecycle', coalesce((select jsonb_object_agg(lifecycle, n) from (select lifecycle, count(*) n from va group by lifecycle) s), '{}'::jsonb),
    'assigned', (select count(*) from va where lifecycle in ('assigned', 'in_service')), 'available', (select count(*) from va where lifecycle = 'available'),
    'warranty_expiring_60d', (select count(*) from va where warranty_expires_on between private.itm_today() and private.itm_today() + 60 and lifecycle not in ('retired', 'disposed')),
    'warranty_expired', (select count(*) from va where warranty_expires_on < private.itm_today() and lifecycle not in ('retired', 'disposed')),
    'contracts_expiring_60d', (select count(*) from public.itm_contracts c where c.tenant_id = p_tenant_id and c.status = 'active' and c.ends_on between private.itm_today() and private.itm_today() + 60 and (v_campus is null or c.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report')),
    'repairs', jsonb_build_object('total', (select count(*) from vt), 'open', (select count(*) from vt where status not in ('verified', 'closed', 'cancelled')),
      'median_turnaround_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from verified_at - created_at) / 3600))::numeric, 1) from vt where verified_at is not null),
      'downtime_hours', (select round(coalesce(sum(extract(epoch from downtime_to - downtime_from) / 3600), 0)::numeric, 1) from vt where downtime_to is not null and downtime_from is not null)),
    'damaged', (select count(*) from va where condition = 'damaged'), 'restricted', (select count(*) from va where restricted),
    'licences', coalesce((select jsonb_agg(jsonb_build_object('software_id', l.software_id, 'seats', l.seats, 'in_use', (select count(*) from public.itm_installs i where i.tenant_id = l.tenant_id and i.licence_id = l.id and i.removed_on is null), 'valid_to', l.valid_to))
        from public.itm_licences l where l.tenant_id = p_tenant_id and l.status = 'active' and private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'report')), '[]'::jsonb),
    'classroom_readiness', jsonb_build_object('rooms', (select count(*) from public.itm_room_profiles r join public.fac_locations l on l.tenant_id = r.tenant_id and l.id = r.location_id where r.tenant_id = p_tenant_id and (v_campus is null or l.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'report')),
      'ready', (select count(*) from public.itm_room_profiles r join public.fac_locations l on l.tenant_id = r.tenant_id and l.id = r.location_id where r.tenant_id = p_tenant_id and (v_campus is null or l.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, l.campus_id, 'report')
        and coalesce((select d.ready from public.itm_readiness d where d.tenant_id = r.tenant_id and d.location_id = r.location_id order by d.created_at desc limit 1), false))),
    'audits', coalesce((select jsonb_object_agg(status, n) from (select c.status, count(*) n from public.itm_audit_campaigns c where c.tenant_id = p_tenant_id and (v_campus is null or c.campus_id = v_campus) and private.itm_can(p_tenant_id, p_actor_id, c.campus_id, 'report') group by c.status) s), '{}'::jsonb),
    'procurement_links', jsonb_build_object('with_finance_record', (select count(*) from va where fixed_asset_id is not null), 'with_purchase_ref_only', (select count(*) from va where fixed_asset_id is null and purchase_ref is not null), 'unlinked', (select count(*) from va where fixed_asset_id is null and purchase_ref is null)),
    'compliance', case when v_sec then jsonb_build_object('provider_compliant', (select count(*) from public.itm_posture x join va on va.id = x.asset_id where x.source = 'provider' and x.compliance = 'compliant'),
      'provider_non_compliant', (select count(*) from public.itm_posture x join va on va.id = x.asset_id where x.source = 'provider' and x.compliance = 'non_compliant'), 'no_provider_data', (select count(*) from va where not exists (select 1 from public.itm_posture x where x.tenant_id = va.tenant_id and x.asset_id = va.id and x.source = 'provider'))) end));
end $$;
create function public.itm_audit_view_v1(p_tenant_id uuid, p_actor_id uuid, p_asset_id uuid default null, p_limit integer default 100) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.itm_duty_any(p_tenant_id, p_actor_id, array['it_admin', 'auditor']) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform private.itm_log(p_tenant_id, p_actor_id, 'audit.viewed', null, p_asset_id, null, null, '{}'::jsonb);
  return coalesce((select jsonb_agg(jsonb_build_object('at', x.occurred_at, 'action', x.action, 'actor_user_id', x.actor_user_id, 'campus_id', x.campus_id, 'asset_id', x.asset_id, 'ref_type', x.ref_type, 'ref_id', x.ref_id) order by x.occurred_at desc)
    from (select * from public.itm_audit a where a.tenant_id = p_tenant_id and (p_asset_id is null or a.asset_id = p_asset_id) and (a.campus_id is null or private.itm_covers(p_tenant_id, p_actor_id, a.campus_id)) order by a.occurred_at desc limit least(greatest(p_limit, 1), 500)) x), '[]'::jsonb);
end $$;
create function public.itm_dashboard_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.itm_staff(p_tenant_id, p_actor_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('my_devices', (select count(*) from public.itm_assignments x join public.staff_profiles s on s.tenant_id = x.tenant_id and s.id = x.staff_id where x.tenant_id = p_tenant_id and x.status = 'active' and s.user_id = p_actor_id),
    'open_requests_mine', (select count(*) from public.itm_tickets t where t.tenant_id = p_tenant_id and t.reporter_user_id = p_actor_id and t.status not in ('closed', 'cancelled')),
    'duties', public.itm_my_duties_v1(p_tenant_id, p_actor_id),
    'open_requests', (select count(*) from public.itm_tickets t where t.tenant_id = p_tenant_id and t.status not in ('verified', 'closed', 'cancelled') and private.itm_tk_level(p_tenant_id, p_actor_id, t) in ('manage', 'work')),
    'devices_visible', (select count(*) from public.itm_assets a where a.tenant_id = p_tenant_id and private.itm_can(p_tenant_id, p_actor_id, a.campus_id, 'view_basic')));
end $$;

-- ===========================================================================
-- 15. Daily sweep (service role only; reminders go to M18 in-app notices, queued is not delivered)
-- ===========================================================================
create function public.itm_sweep_v1(p_tenant_id uuid) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_today date := private.itm_today(); n_con integer := 0; n_lic integer := 0; n_rem integer := 0; n_dut integer := 0; c record; u record;
begin
  perform pg_advisory_xact_lock(hashtext('itm_sweep:' || p_tenant_id::text));
  update public.itm_duties set status = 'ended', ended_at = now() where tenant_id = p_tenant_id and status = 'active' and expires_at is not null and expires_at <= now();
  get diagnostics n_dut = row_count;
  update public.itm_contracts set status = 'expired' where tenant_id = p_tenant_id and status = 'active' and ends_on < v_today; get diagnostics n_con = row_count;
  update public.itm_licences set status = 'expired' where tenant_id = p_tenant_id and status = 'active' and valid_to is not null and valid_to < v_today; get diagnostics n_lic = row_count;
  for c in select 'contract' k, id, campus_id from public.itm_contracts where tenant_id = p_tenant_id and status = 'active' and last_reminded_on is null and ends_on <= v_today + remind_days
           union all select 'licence', id, campus_id from public.itm_licences where tenant_id = p_tenant_id and status = 'active' and last_reminded_on is null and valid_to is not null and valid_to <= v_today + remind_days loop
    for u in select distinct d.user_id from public.itm_duties d where d.tenant_id = p_tenant_id and d.status = 'active' and d.role in ('it_admin', 'campus_it_admin', 'asset_manager') and (d.campus_id is null or c.campus_id is null or d.campus_id = c.campus_id) loop
      perform private.notify(p_tenant_id, u.user_id, 'system', 'An IT ' || c.k || ' is due for renewal', 'Open IT assets to review it.', null); n_rem := n_rem + 1;
    end loop;
    if c.k = 'contract' then update public.itm_contracts set last_reminded_on = v_today where tenant_id = p_tenant_id and id = c.id; else update public.itm_licences set last_reminded_on = v_today where tenant_id = p_tenant_id and id = c.id; end if;
  end loop;
  perform private.itm_log(p_tenant_id, null, 'sweep.run', null, null, null, null, jsonb_build_object('contracts_expired', n_con, 'licences_expired', n_lic, 'reminders_queued', n_rem, 'duties_ended', n_dut));
  return jsonb_build_object('contracts_expired', n_con, 'licences_expired', n_lic, 'reminders_queued', n_rem, 'duties_ended', n_dut);
end $$;
-- The cron entry: every school that uses the module, one at a time. No school or person comes from the request.
create function public.itm_sweep_all_v1() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare t record; n integer := 0;
begin
  for t in select distinct tenant_id from public.itm_assets union select distinct tenant_id from public.itm_duties loop
    perform public.itm_sweep_v1(t.tenant_id); n := n + 1;
  end loop;
  return jsonb_build_object('schools', n);
end $$;

-- ===========================================================================
-- 99. Grants: the service role only
-- ===========================================================================
revoke all on function private.itm_immutable() from public, anon, authenticated;
grant execute on function private.itm_immutable() to service_role;
revoke all on function private.itm_no_truncate() from public, anon, authenticated;
grant execute on function private.itm_no_truncate() to service_role;
revoke all on function private.itm_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.itm_log(uuid,uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;
revoke all on function private.itm_denied(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_denied(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function private.itm_role(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_role(uuid,uuid) to service_role;
revoke all on function private.itm_staff(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_staff(uuid,uuid) to service_role;
revoke all on function private.itm_is_admin(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_is_admin(uuid,uuid) to service_role;
revoke all on function private.itm_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.itm_duty(uuid,uuid,text[],uuid) from public, anon, authenticated;
grant execute on function private.itm_duty(uuid,uuid,text[],uuid) to service_role;
revoke all on function private.itm_duty_any(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function private.itm_duty_any(uuid,uuid,text[]) to service_role;
revoke all on function private.itm_can(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_can(uuid,uuid,uuid,text) to service_role;
revoke all on function private.itm_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.itm_idem(text) from public, anon, authenticated;
grant execute on function private.itm_idem(text) to service_role;
revoke all on function private.itm_today() from public, anon, authenticated;
grant execute on function private.itm_today() to service_role;
revoke all on function private.itm_txt(text) from public, anon, authenticated;
grant execute on function private.itm_txt(text) to service_role;
revoke all on function private.itm_asset(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_asset(uuid,uuid) to service_role;
revoke all on function private.itm_level(uuid,uuid,public.itm_assets) from public, anon, authenticated;
grant execute on function private.itm_level(uuid,uuid,public.itm_assets) to service_role;
revoke all on function private.itm_asset_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_asset_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.itm_aj(public.itm_assets,text) from public, anon, authenticated;
grant execute on function private.itm_aj(public.itm_assets,text) to service_role;
revoke all on function private.itm_move(uuid,uuid,public.itm_assets,text,text) from public, anon, authenticated;
grant execute on function private.itm_move(uuid,uuid,public.itm_assets,text,text) to service_role;
revoke all on function public.itm_duty_assign_v1(uuid,uuid,uuid,text,uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.itm_duty_assign_v1(uuid,uuid,uuid,text,uuid,timestamptz) to service_role;
revoke all on function public.itm_duty_end_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_duty_end_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_duty_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_duty_list_v1(uuid,uuid) to service_role;
revoke all on function public.itm_my_duties_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_my_duties_v1(uuid,uuid) to service_role;
revoke all on function public.itm_settings_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_settings_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.itm_loc_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_loc_ok(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_asset_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_asset_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_asset_from_fixed_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_asset_from_fixed_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_asset_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_asset_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_assets_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_assets_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_asset_update_v1(uuid,uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.itm_asset_update_v1(uuid,uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.itm_asset_correct_v1(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.itm_asset_correct_v1(uuid,uuid,uuid,text,text,text) to service_role;
revoke all on function public.itm_asset_duplicates_v1(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.itm_asset_duplicates_v1(uuid,uuid,text,text) to service_role;
revoke all on function public.itm_asset_transition_v1(uuid,uuid,uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.itm_asset_transition_v1(uuid,uuid,uuid,text,text,integer) to service_role;
revoke all on function public.itm_asset_history_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_asset_history_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_inspection_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_inspection_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_retire_request_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_retire_request_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_retire_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.itm_retire_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.itm_dispose_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_dispose_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.itm_assign_core(uuid,uuid,public.itm_assets,jsonb,text) from public, anon, authenticated;
grant execute on function private.itm_assign_core(uuid,uuid,public.itm_assets,jsonb,text) to service_role;
revoke all on function private.itm_student_ok(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_student_ok(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_assign_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_assign_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_return_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_return_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_transfer_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_transfer_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_ack_v1(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.itm_ack_v1(uuid,uuid,uuid,boolean) to service_role;
revoke all on function public.itm_assignments_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_assignments_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_my_devices_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_my_devices_v1(uuid,uuid) to service_role;
revoke all on function private.itm_room(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_room(uuid,uuid) to service_role;
revoke all on function public.itm_asset_relocate_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_asset_relocate_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_room_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_room_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_room_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_room_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_rooms_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_rooms_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_readiness_add_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_readiness_add_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function private.itm_tk(uuid,uuid) from public, anon, authenticated;
grant execute on function private.itm_tk(uuid,uuid) to service_role;
revoke all on function private.itm_tk_level(uuid,uuid,public.itm_tickets) from public, anon, authenticated;
grant execute on function private.itm_tk_level(uuid,uuid,public.itm_tickets) to service_role;
revoke all on function private.itm_tk_need(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_tk_need(uuid,uuid,uuid,text) to service_role;
revoke all on function private.itm_tkj(public.itm_tickets) from public, anon, authenticated;
grant execute on function private.itm_tkj(public.itm_tickets) to service_role;
revoke all on function private.itm_tev(uuid,uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function private.itm_tev(uuid,uuid,text,text,uuid) to service_role;
revoke all on function public.itm_ticket_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_ticket_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_ticket_assign_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_ticket_assign_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.itm_ticket_progress_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_ticket_progress_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_ticket_verify_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_ticket_verify_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_ticket_close_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.itm_ticket_close_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.itm_ticket_note_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_ticket_note_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_ticket_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_ticket_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_tickets_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_tickets_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_contract_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_contract_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_contracts_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_contracts_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_expiring_v1(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.itm_expiring_v1(uuid,uuid,integer) to service_role;
revoke all on function public.itm_vendor_review_v1(uuid,uuid,uuid,integer,text,uuid) from public, anon, authenticated;
grant execute on function public.itm_vendor_review_v1(uuid,uuid,uuid,integer,text,uuid) to service_role;
revoke all on function public.itm_vendor_performance_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_vendor_performance_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_software_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_software_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_software_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_software_list_v1(uuid,uuid) to service_role;
revoke all on function public.itm_licence_save_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_licence_save_v1(uuid,uuid,jsonb) to service_role;
revoke all on function private.itm_licj(public.itm_licences) from public, anon, authenticated;
grant execute on function private.itm_licj(public.itm_licences) to service_role;
revoke all on function public.itm_licences_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_licences_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_install_record_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_install_record_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_install_remove_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_install_remove_v1(uuid,uuid,uuid) to service_role;
revoke all on function private.itm_postj(public.itm_posture) from public, anon, authenticated;
grant execute on function private.itm_postj(public.itm_posture) to service_role;
revoke all on function public.itm_posture_set_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_posture_set_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_posture_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_posture_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_posture_ingest_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_posture_ingest_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_install_ingest_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_install_ingest_v1(uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.itm_incident_report_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_incident_report_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_incident_resolve_v1(uuid,uuid,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.itm_incident_resolve_v1(uuid,uuid,uuid,text,text,boolean) to service_role;
revoke all on function public.itm_incidents_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_incidents_v1(uuid,uuid,text) to service_role;
revoke all on function public.itm_revocation_request_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_revocation_request_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_revocation_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.itm_revocation_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function private.itm_camp(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function private.itm_camp(uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_audit_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_audit_create_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_audit_open_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_open_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audit_assign_v1(uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_assign_v1(uuid,uuid,uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audit_verify_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_audit_verify_v1(uuid,uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_audit_resolve_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_audit_resolve_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.itm_audit_submit_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_submit_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audit_approve_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_approve_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audit_close_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_close_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audit_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_audit_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.itm_audits_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_audits_v1(uuid,uuid,text) to service_role;
revoke all on function private.itm_doc_parent(uuid,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function private.itm_doc_parent(uuid,uuid,text,uuid,boolean) to service_role;
revoke all on function public.itm_document_link_v1(uuid,uuid,text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.itm_document_link_v1(uuid,uuid,text,uuid,uuid,text) to service_role;
revoke all on function public.itm_documents_v1(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.itm_documents_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.itm_report_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.itm_report_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.itm_audit_view_v1(uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.itm_audit_view_v1(uuid,uuid,uuid,integer) to service_role;
revoke all on function public.itm_dashboard_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.itm_dashboard_v1(uuid,uuid) to service_role;
revoke all on function public.itm_sweep_v1(uuid) from public, anon, authenticated;
grant execute on function public.itm_sweep_v1(uuid) to service_role;
revoke all on function public.itm_sweep_all_v1() from public, anon, authenticated;
grant execute on function public.itm_sweep_all_v1() to service_role;
