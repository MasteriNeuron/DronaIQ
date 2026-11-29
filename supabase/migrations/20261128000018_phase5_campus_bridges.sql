-- DronaIQ Phase 5 / 018 — Local campus bridges: TallyPrime sync queue, ADMS biometric push, transport compliance file + partner GPS ingest.
-- Everything is tenant-scoped, FORCE RLS, service_role-only writes, plugin-gated in SQL, audited into dpdp_audit_logs.
-- Never stored: fingerprint/face templates (ADMS FP/FACE/USER tables are discarded), raw GPS coordinates.

insert into public.plugin_catalog (key, name, description, metered) values
  ('tally_connector',      'TallyPrime Connector',        'Fee receipts become TallyPrime receipt vouchers via an open-auditable Windows agent', false),
  ('transport_compliance', 'Transport Compliance File',   'Contractor bus documents, 30-day expiry alerts, GPS/CCTV uptime from the school''s existing trackers', false)
on conflict (key) do nothing;
update public.plugin_catalog set marketplace_status = 'available', name = 'Biometric Attendance (eSSL / ZKTeco ADMS)',
  description = 'Existing eSSL/ZKTeco devices push attendance logs over Wi-Fi/4G; no static IP, no new hardware' where key = 'attendance_adms';

-- ===========================================================================
-- TallyPrime
-- ===========================================================================
create type public.tally_item_status as enum ('pending', 'leased', 'done', 'dead');

create table public.tally_connectors (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  name          text not null,
  status        text not null default 'active',
  key_version   integer not null default 1,
  agent_version text,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  constraint tally_connectors_name check (char_length(name) between 2 and 80),
  constraint tally_connectors_status check (status in ('active', 'revoked')),
  constraint tally_connectors_tenant_id_key unique (tenant_id, id)
);
create index tally_connectors_tenant_idx on public.tally_connectors (tenant_id, created_at);

-- One stable external GUID per (kind, source). A rename never creates a new row: it bumps name_version on the SAME guid.
create table public.tally_ledger_map (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  kind         text not null,
  source_key   text not null,
  tally_guid   uuid not null default gen_random_uuid(),
  tally_name   text not null,
  parent_group text not null,
  name_version integer not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint tally_ledger_map_kind check (kind in ('student', 'receipt_account')),
  constraint tally_ledger_map_source_unique unique (tenant_id, kind, source_key),
  constraint tally_ledger_map_guid_unique unique (tenant_id, tally_guid)
);

create table public.tally_sync_queue (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  kind            text not null,
  source_key      text not null,
  guid            uuid not null default gen_random_uuid(),
  payload         jsonb not null,
  status          public.tally_item_status not null default 'pending',
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_until     timestamptz,
  connector_id    uuid,
  last_error      text,
  tally_response  text,
  created_at      timestamptz not null default now(),
  done_at         timestamptz,
  constraint tally_sync_queue_kind check (kind in ('ledger', 'receipt_voucher')),
  constraint tally_sync_queue_source_unique unique (tenant_id, kind, source_key),
  constraint tally_sync_queue_connector_fk foreign key (tenant_id, connector_id) references public.tally_connectors (tenant_id, id)
);
create index tally_sync_queue_claim_idx on public.tally_sync_queue (tenant_id, status, next_attempt_at, seq);

-- ===========================================================================
-- ADMS biometric push
-- ===========================================================================
create table public.adms_devices (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  serial_number text not null,
  name          text not null,
  status        text not null default 'active',
  key_version   integer not null default 1,
  last_seen_at  timestamptz,
  last_ip_hash  text,
  firmware      text,
  push_ver      text,
  last_stamp    bigint not null default 0,
  created_at    timestamptz not null default now(),
  constraint adms_devices_serial check (serial_number ~ '^[A-Za-z0-9_-]{4,40}$'),
  constraint adms_devices_status check (status in ('active', 'disabled')),
  constraint adms_devices_serial_unique unique (tenant_id, serial_number),
  constraint adms_devices_tenant_id_key unique (tenant_id, id)
);

create table public.adms_pin_map (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  pin        text not null,
  student_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, pin),
  constraint adms_pin_map_pin check (pin ~ '^[A-Za-z0-9]{1,24}$'),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);

create table public.attendance_punches (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  device_id   uuid not null,
  pin         text not null,
  punched_at  timestamptz not null,
  verify_mode integer,
  status_code integer,
  direction   text not null default 'unknown',
  student_id  uuid,
  created_at  timestamptz not null default now(),
  constraint attendance_punches_direction check (direction in ('in', 'out', 'unknown')),
  constraint attendance_punches_unique unique (tenant_id, device_id, pin, punched_at),
  foreign key (tenant_id, device_id) references public.adms_devices (tenant_id, id)
);
create index attendance_punches_day_idx on public.attendance_punches (tenant_id, punched_at desc);

-- ===========================================================================
-- Transport compliance file
-- ===========================================================================
create table public.transport_vehicles (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  reg_no              text not null,
  contractor_name     text,
  route_label         text,
  seats               integer,
  expected_daily_pings integer not null default 480,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  constraint transport_vehicles_reg check (reg_no ~ '^[A-Z0-9]{6,12}$'),
  constraint transport_vehicles_pings check (expected_daily_pings between 1 and 100000),
  constraint transport_vehicles_reg_unique unique (tenant_id, reg_no),
  constraint transport_vehicles_tenant_id_key unique (tenant_id, id)
);

create table public.transport_staff (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  role               text not null,
  full_name          text not null,
  gender             text not null,
  phone_last4        text,
  contractor_name    text,
  heavy_vehicle_since date,
  vehicle_id         uuid,
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  constraint transport_staff_role check (role in ('driver', 'attendant')),
  constraint transport_staff_gender check (gender in ('female', 'male', 'other')),
  constraint transport_staff_phone check (phone_last4 is null or phone_last4 ~ '^[0-9]{4}$'),
  constraint transport_staff_tenant_id_key unique (tenant_id, id),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id)
);
create index transport_staff_vehicle_idx on public.transport_staff (tenant_id, vehicle_id);

create table public.transport_partners (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  name         text not null,
  provider     text not null default 'oem',
  status       text not null default 'active',
  key_version  integer not null default 1,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now(),
  constraint transport_partners_status check (status in ('active', 'revoked')),
  constraint transport_partners_name check (char_length(name) between 2 and 80),
  constraint transport_partners_tenant_id_key unique (tenant_id, id)
);
create index transport_partners_tenant_idx on public.transport_partners (tenant_id, created_at);

-- Aggregates only. Coordinates are discarded at the edge: DronaIQ proves uptime and speed compliance, it does not track children.
create table public.transport_telemetry_daily (
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  vehicle_id      uuid not null,
  day             date not null,
  gps_pings       integer not null default 0,
  cctv_pings      integer not null default 0,
  cctv_ok_pings   integer not null default 0,
  overspeed_pings integer not null default 0,
  max_speed_kmph  numeric(5,1),
  first_ping_at   timestamptz,
  last_ping_at    timestamptz,
  updated_at      timestamptz not null default now(),
  primary key (tenant_id, vehicle_id, day),
  constraint transport_telemetry_counts check (gps_pings >= 0 and cctv_pings >= 0 and cctv_ok_pings between 0 and cctv_pings and overspeed_pings >= 0),
  foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete cascade
);

-- Extend the Phase 4 document table: vehicle OR staff subject, issue date, governor limit, private storage key.
alter table public.transport_documents
  alter column vehicle_ref drop not null,
  add column vehicle_id     uuid,
  add column staff_id       uuid,
  add column issued_on      date,
  add column doc_ref_last4  text,
  add column max_speed_kmph integer,
  add column file_key       text,
  add column updated_at     timestamptz not null default now(),
  add constraint transport_documents_vehicle_fk foreign key (tenant_id, vehicle_id) references public.transport_vehicles (tenant_id, id) on delete cascade,
  add constraint transport_documents_staff_fk foreign key (tenant_id, staff_id) references public.transport_staff (tenant_id, id) on delete cascade,
  add constraint transport_documents_one_subject check (vehicle_id is null or staff_id is null),
  add constraint transport_documents_governor check (doc_type::text <> 'speed_governor' or (max_speed_kmph is not null and max_speed_kmph <= 40)),
  add constraint transport_documents_ref check (doc_ref_last4 is null or doc_ref_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  add constraint transport_documents_file_prefix check (file_key is null or file_key like 'tenants/' || tenant_id::text || '/%');
alter table public.transport_documents drop constraint transport_documents_unique;
create unique index transport_documents_subject_unique on public.transport_documents
  (tenant_id, doc_type, coalesce(vehicle_id, staff_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(vehicle_ref, ''));

-- ===========================================================================
-- Row level security
-- ===========================================================================
alter table public.tally_connectors          enable row level security;
alter table public.tally_connectors          force  row level security;
alter table public.tally_ledger_map          enable row level security;
alter table public.tally_ledger_map          force  row level security;
alter table public.tally_sync_queue          enable row level security;
alter table public.tally_sync_queue          force  row level security;
alter table public.adms_devices              enable row level security;
alter table public.adms_devices              force  row level security;
alter table public.adms_pin_map              enable row level security;
alter table public.adms_pin_map              force  row level security;
alter table public.attendance_punches        enable row level security;
alter table public.attendance_punches        force  row level security;
alter table public.transport_vehicles        enable row level security;
alter table public.transport_vehicles        force  row level security;
alter table public.transport_staff           enable row level security;
alter table public.transport_staff           force  row level security;
alter table public.transport_partners        enable row level security;
alter table public.transport_partners        force  row level security;
alter table public.transport_telemetry_daily enable row level security;
alter table public.transport_telemetry_daily force  row level security;

revoke all on public.tally_connectors from public, anon, authenticated;
revoke all on public.tally_ledger_map from public, anon, authenticated;
revoke all on public.tally_sync_queue from public, anon, authenticated;
revoke all on public.adms_devices from public, anon, authenticated;
revoke all on public.adms_pin_map from public, anon, authenticated;
revoke all on public.attendance_punches from public, anon, authenticated;
revoke all on public.transport_vehicles from public, anon, authenticated;
revoke all on public.transport_staff from public, anon, authenticated;
revoke all on public.transport_partners from public, anon, authenticated;
revoke all on public.transport_telemetry_daily from public, anon, authenticated;

grant select on public.tally_connectors, public.tally_ledger_map, public.tally_sync_queue, public.adms_devices, public.adms_pin_map,
  public.attendance_punches, public.transport_vehicles, public.transport_staff, public.transport_partners, public.transport_telemetry_daily to authenticated;
grant select, insert, update, delete on public.tally_connectors, public.tally_ledger_map, public.tally_sync_queue, public.adms_devices, public.adms_pin_map,
  public.attendance_punches, public.transport_vehicles, public.transport_staff, public.transport_partners, public.transport_telemetry_daily to service_role;

create policy tally_connectors_select on public.tally_connectors for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy tally_ledger_map_select on public.tally_ledger_map for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy tally_sync_queue_select on public.tally_sync_queue for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy adms_devices_select on public.adms_devices for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy adms_pin_map_select on public.adms_pin_map for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy attendance_punches_select on public.attendance_punches for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff','teacher']::public.membership_role[]));
create policy transport_vehicles_select on public.transport_vehicles for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy transport_staff_select on public.transport_staff for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy transport_partners_select on public.transport_partners for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy transport_telemetry_select on public.transport_telemetry_daily for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));

-- The Pulse view now also labels staff documents; the 30/60-day windows are unchanged.
create or replace view public.pulse_expiring_documents with (security_invoker = true) as
  select d.tenant_id, 'cbse'::text as source, d.label, (d.expiry_date at time zone 'Asia/Kolkata')::date as expires_on,
         ((d.expiry_date at time zone 'Asia/Kolkata')::date - current_date) as days_left
  from public.cbse_disclosures d where d.expiry_date is not null and (d.expiry_date at time zone 'Asia/Kolkata')::date <= current_date + 60
  union all
  select t.tenant_id, 'transport', t.doc_type::text || ' · ' || coalesce(t.vehicle_ref, v.reg_no, s.full_name, '-'), t.expires_on, (t.expires_on - current_date)
  from public.transport_documents t
  left join public.transport_vehicles v on v.tenant_id = t.tenant_id and v.id = t.vehicle_id
  left join public.transport_staff s on s.tenant_id = t.tenant_id and s.id = t.staff_id
  where t.expires_on <= current_date + 60;

-- ===========================================================================
-- TallyPrime RPCs (service_role only). SQLSTATE P0403 = plugin not entitled, P0404 = not found.
-- ===========================================================================
create function private.tally_ensure_ledger(p_tenant_id uuid, p_kind text, p_source_key text, p_name text, p_parent text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_guid uuid;
begin
  insert into public.tally_ledger_map (tenant_id, kind, source_key, tally_name, parent_group)
  values (p_tenant_id, p_kind, p_source_key, p_name, p_parent)
  on conflict (tenant_id, kind, source_key) do nothing
  returning tally_guid into v_guid;
  if v_guid is not null then
    insert into public.tally_sync_queue (tenant_id, kind, source_key, guid, payload)
    values (p_tenant_id, 'ledger', p_kind || ':' || p_source_key || ':v1', v_guid,
            jsonb_build_object('action', 'create', 'guid', v_guid, 'name', p_name, 'parent', p_parent))
    on conflict (tenant_id, kind, source_key) do nothing;
    return v_guid;
  end if;
  select m.tally_guid into v_guid from public.tally_ledger_map m where m.tenant_id = p_tenant_id and m.kind = p_kind and m.source_key = p_source_key;
  return v_guid;
end $$;

-- Every successful fee payment: emit fee.payment.received (outbox) and, when the school uses the Tally connector, queue the receipt voucher
-- in the SAME transaction, so a payment can never exist without its voucher.
create function private.fee_payment_after_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  s public.students%rowtype;
  v_party uuid; v_acct uuid; v_acct_name text;
  v_guid uuid := gen_random_uuid();
begin
  if new.status <> 'succeeded' then return new; end if;
  select * into s from public.students st where st.tenant_id = new.tenant_id and st.id = new.student_id;
  perform public.emit_domain_event(new.tenant_id, 'fee.payment.received',
    jsonb_build_object('payment_id', new.id, 'student_id', new.student_id, 'amount_paise', new.amount_paise, 'method', new.method::text,
                       'student_name', s.full_name, 'guardian_phone', s.guardian_phone, 'guardian_name', s.guardian_name),
    'fee.payment.received:' || new.id::text);
  if private.plugin_active(new.tenant_id, 'tally_connector') then
    v_party := private.tally_ensure_ledger(new.tenant_id, 'student', new.student_id::text, s.full_name || ' (' || s.admission_no || ')', 'Sundry Debtors');
    v_acct_name := 'Fee Receipts - ' || initcap(replace(new.method::text, '_', ' '));
    v_acct := private.tally_ensure_ledger(new.tenant_id, 'receipt_account', new.method::text, v_acct_name, 'Bank Accounts');
    insert into public.tally_sync_queue (tenant_id, kind, source_key, guid, payload)
    values (new.tenant_id, 'receipt_voucher', new.id::text, v_guid, jsonb_build_object(
      'voucher_guid', v_guid, 'voucher_number', 'DIQ-' || upper(left(new.id::text, 8)),
      'date', to_char(new.received_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), 'amount_paise', new.amount_paise,
      'party_guid', v_party, 'account_guid', v_acct,
      'narration', 'Fee receipt ' || s.full_name || ' (' || s.admission_no || ') via ' || new.method::text))
    on conflict (tenant_id, kind, source_key) do nothing;
    perform private.audit(new.tenant_id, 'tally.voucher.queued', 'fee_payment', new.id::text, jsonb_build_object('voucher_guid', v_guid), null, 'system');
  end if;
  return new;
end $$;
create trigger fee_payments_after_insert after insert on public.fee_payments
  for each row execute function private.fee_payment_after_insert();

create function public.tally_connector_create(p_tenant_id uuid, p_name text, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  insert into public.tally_connectors (tenant_id, name) values (p_tenant_id, p_name) returning id into v_id;
  perform private.audit(p_tenant_id, 'tally.connector.created', 'tally_connector', v_id::text, jsonb_build_object('name', p_name), p_actor, 'staff');
  return v_id;
end $$;

-- Credential lookup for request authentication (no plugin check here: the caller verifies the credential first).
create function public.tally_connector_lookup(p_connector_id uuid)
returns table (tenant_id uuid, status text, key_version integer)
language sql stable security definer set search_path = ''
as $$ select c.tenant_id, c.status, c.key_version from public.tally_connectors c where c.id = p_connector_id; $$;

create function public.tally_connector_set_status(p_tenant_id uuid, p_connector_id uuid, p_action text, p_actor uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  if p_action = 'revoke' then
    update public.tally_connectors set status = 'revoked' where tenant_id = p_tenant_id and id = p_connector_id;
  elsif p_action = 'rotate' then
    update public.tally_connectors set key_version = key_version + 1 where tenant_id = p_tenant_id and id = p_connector_id and status = 'active';
  else
    raise exception 'unknown action' using errcode = '22023';
  end if;
  if not found then raise exception 'connector not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'tally.connector.' || p_action, 'tally_connector', p_connector_id::text, '{}'::jsonb, p_actor, 'staff');
end $$;

-- Lease the next items. A voucher is never leased while an earlier ledger master is not done (its ledger might not exist in Tally yet).
create function public.tally_claim(p_tenant_id uuid, p_connector_id uuid, p_limit integer default 10, p_lease_seconds integer default 300, p_agent_version text default null)
returns table (id uuid, seq bigint, kind text, guid uuid, payload jsonb, attempts integer)
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  update public.tally_connectors c set last_seen_at = now(), agent_version = coalesce(p_agent_version, c.agent_version)
   where c.tenant_id = p_tenant_id and c.id = p_connector_id and c.status = 'active';
  if not found then raise exception 'connector not active' using errcode = 'P0404'; end if;
  update public.tally_sync_queue q set status = 'dead', last_error = coalesce(q.last_error, 'lease expired after max attempts')
   where q.tenant_id = p_tenant_id and q.status = 'leased' and q.lease_until < now() and q.attempts >= 5;
  return query
  with c as (
    select x.id from public.tally_sync_queue x
     where x.tenant_id = p_tenant_id
       and ((x.status = 'pending' and x.next_attempt_at <= now()) or (x.status = 'leased' and x.lease_until < now() and x.attempts < 5))
       and (x.kind = 'ledger' or not exists (select 1 from public.tally_sync_queue l where l.tenant_id = x.tenant_id and l.kind = 'ledger' and l.status <> 'done' and l.seq < x.seq))
     order by x.seq limit greatest(1, least(p_limit, 50))
     for update skip locked)
  update public.tally_sync_queue q set status = 'leased', lease_until = now() + make_interval(secs => p_lease_seconds),
         connector_id = p_connector_id, attempts = q.attempts + 1
    from c where q.id = c.id
  returning q.id, q.seq, q.kind, q.guid, q.payload, q.attempts;
end $$;

-- The agent reports each item. p_ledger_names maps guid -> the name Tally currently shows, so a ledger renamed inside Tally is followed, never duplicated.
create function public.tally_report(p_tenant_id uuid, p_connector_id uuid, p_item_id uuid, p_ok boolean, p_error text default null, p_response text default null, p_ledger_names jsonb default '{}'::jsonb)
returns text
language plpgsql security definer set search_path = ''
as $$
declare q public.tally_sync_queue%rowtype; n record;
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  select * into q from public.tally_sync_queue x where x.tenant_id = p_tenant_id and x.id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  for n in select key, value from jsonb_each_text(coalesce(p_ledger_names, '{}'::jsonb)) loop
    update public.tally_ledger_map m set tally_name = left(n.value, 200), updated_at = now()
     where m.tenant_id = p_tenant_id and m.tally_guid::text = n.key and m.tally_name <> left(n.value, 200);
  end loop;
  if q.status in ('done', 'dead') then return q.status::text; end if;
  if q.status <> 'leased' or q.connector_id is distinct from p_connector_id then raise exception 'item not leased to this connector' using errcode = 'P0404'; end if;
  if p_ok then
    update public.tally_sync_queue set status = 'done', done_at = now(), tally_response = left(p_response, 2000), last_error = null, lease_until = null where id = q.id;
    perform private.audit(p_tenant_id, 'tally.item.synced', 'tally_sync_item', q.id::text, jsonb_build_object('kind', q.kind), null, 'system');
    return 'done';
  end if;
  if q.attempts >= 5 then
    update public.tally_sync_queue set status = 'dead', last_error = left(p_error, 1000), tally_response = left(p_response, 2000), lease_until = null where id = q.id;
    perform private.audit(p_tenant_id, 'tally.item.dead', 'tally_sync_item', q.id::text, jsonb_build_object('kind', q.kind), null, 'system');
    perform public.emit_domain_event(p_tenant_id, 'tally.sync.dead', jsonb_build_object('item_id', q.id, 'kind', q.kind), 'tally.sync.dead:' || q.id::text);
    return 'dead';
  end if;
  update public.tally_sync_queue set status = 'pending', last_error = left(p_error, 1000), tally_response = left(p_response, 2000), lease_until = null,
         next_attempt_at = now() + make_interval(mins => q.attempts * q.attempts) where id = q.id;
  return 'pending';
end $$;

create function public.tally_requeue_dead(p_tenant_id uuid, p_actor uuid default null)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v integer;
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  update public.tally_sync_queue set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null where tenant_id = p_tenant_id and status = 'dead';
  get diagnostics v = row_count;
  perform private.audit(p_tenant_id, 'tally.queue.requeued', 'tally_sync_queue', null, jsonb_build_object('items', v), p_actor, 'staff');
  return v;
end $$;

-- A rename inside DronaIQ keeps the SAME guid and queues an 'alter' item; Tally-side renames arrive via tally_report.
create function public.tally_rename_ledger(p_tenant_id uuid, p_kind text, p_source_key text, p_new_name text, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare m public.tally_ledger_map%rowtype;
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  update public.tally_ledger_map x set tally_name = p_new_name, name_version = x.name_version + 1, updated_at = now()
   where x.tenant_id = p_tenant_id and x.kind = p_kind and x.source_key = p_source_key returning * into m;
  if not found then raise exception 'ledger not mapped' using errcode = 'P0404'; end if;
  insert into public.tally_sync_queue (tenant_id, kind, source_key, guid, payload)
  values (p_tenant_id, 'ledger', p_kind || ':' || p_source_key || ':v' || m.name_version, m.tally_guid,
          jsonb_build_object('action', 'alter', 'guid', m.tally_guid, 'name', p_new_name, 'parent', m.parent_group))
  on conflict (tenant_id, kind, source_key) do nothing;
  perform private.audit(p_tenant_id, 'tally.ledger.renamed', 'tally_ledger', m.tally_guid::text, jsonb_build_object('kind', p_kind), p_actor, 'staff');
  return m.tally_guid;
end $$;

-- Resolves the ledger names for a voucher payload at post time (guid -> current name).
create function public.tally_ledger_names(p_tenant_id uuid, p_guids uuid[])
returns table (tally_guid uuid, tally_name text, parent_group text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'tally_connector');
  return query select m.tally_guid, m.tally_name, m.parent_group from public.tally_ledger_map m where m.tenant_id = p_tenant_id and m.tally_guid = any (p_guids);
end $$;

-- ===========================================================================
-- ADMS RPCs
-- ===========================================================================
create function public.adms_device_register(p_tenant_id uuid, p_serial text, p_name text, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  insert into public.adms_devices (tenant_id, serial_number, name) values (p_tenant_id, p_serial, p_name) returning id into v_id;
  perform private.audit(p_tenant_id, 'adms.device.registered', 'adms_device', v_id::text, jsonb_build_object('serial', p_serial), p_actor, 'staff');
  return v_id;
end $$;

create function public.adms_device_lookup(p_tenant_id uuid, p_serial text)
returns table (id uuid, status text, key_version integer, last_stamp bigint, entitled boolean)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.status, d.key_version, d.last_stamp, private.plugin_active(d.tenant_id, 'attendance_adms')
  from public.adms_devices d where d.tenant_id = p_tenant_id and d.serial_number = p_serial;
$$;

create function public.adms_device_set_status(p_tenant_id uuid, p_device_id uuid, p_action text, p_actor uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  if p_action = 'disable' then update public.adms_devices set status = 'disabled' where tenant_id = p_tenant_id and id = p_device_id;
  elsif p_action = 'enable' then update public.adms_devices set status = 'active' where tenant_id = p_tenant_id and id = p_device_id;
  elsif p_action = 'rotate' then update public.adms_devices set key_version = key_version + 1 where tenant_id = p_tenant_id and id = p_device_id;
  else raise exception 'unknown action' using errcode = '22023'; end if;
  if not found then raise exception 'device not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'adms.device.' || p_action, 'adms_device', p_device_id::text, '{}'::jsonb, p_actor, 'staff');
end $$;

create function public.adms_touch(p_tenant_id uuid, p_device_id uuid, p_ip_hash text, p_firmware text default null, p_push_ver text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  update public.adms_devices d set last_seen_at = now(), last_ip_hash = p_ip_hash, firmware = coalesce(left(p_firmware, 80), d.firmware), push_ver = coalesce(left(p_push_ver, 40), d.push_ver)
   where d.tenant_id = p_tenant_id and d.id = p_device_id and d.status = 'active';
  if not found then raise exception 'device not active' using errcode = 'P0404'; end if;
end $$;

create function public.adms_map_pin(p_tenant_id uuid, p_pin text, p_student_id uuid, p_actor uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  insert into public.adms_pin_map (tenant_id, pin, student_id) values (p_tenant_id, p_pin, p_student_id)
  on conflict (tenant_id, pin) do update set student_id = excluded.student_id;
  perform private.audit(p_tenant_id, 'adms.pin.mapped', 'adms_pin', p_pin, jsonb_build_object('student_id', p_student_id), p_actor, 'staff');
end $$;

-- Normalise punches: idempotent per (device, pin, instant), one attendance.punch.received event per NEW punch, mapped students marked present.
-- p_punches: [{pin, ts (ISO 8601 with offset), verify, status}]. Biometric templates are never accepted here.
create function public.adms_ingest_punches(p_tenant_id uuid, p_device_id uuid, p_punches jsonb, p_stamp bigint default null)
returns table (accepted integer, duplicates integer, rejected integer)
language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb; v_pin text; v_ts timestamptz; v_status integer; v_dir text; v_student uuid; v_id uuid;
  a integer := 0; d integer := 0; r integer := 0;
begin
  perform private.require_plugin(p_tenant_id, 'attendance_adms');
  if not exists (select 1 from public.adms_devices x where x.tenant_id = p_tenant_id and x.id = p_device_id and x.status = 'active') then
    raise exception 'device not active' using errcode = 'P0404';
  end if;
  if jsonb_typeof(p_punches) <> 'array' or jsonb_array_length(p_punches) > 1000 then raise exception 'invalid punches' using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(p_punches) loop
    begin
      v_pin := e ->> 'pin';
      v_ts := (e ->> 'ts')::timestamptz;
      v_status := nullif(e ->> 'status', '')::integer;
    exception when others then r := r + 1; continue;
    end;
    if v_pin is null or v_pin !~ '^[A-Za-z0-9]{1,24}$' or v_ts > now() + interval '1 day' or v_ts < now() - interval '400 days' then r := r + 1; continue; end if;
    v_dir := case when v_status in (0, 3, 4) then 'in' when v_status in (1, 2, 5) then 'out' else 'unknown' end;
    select m.student_id into v_student from public.adms_pin_map m where m.tenant_id = p_tenant_id and m.pin = v_pin;
    insert into public.attendance_punches (tenant_id, device_id, pin, punched_at, verify_mode, status_code, direction, student_id)
    values (p_tenant_id, p_device_id, v_pin, v_ts, nullif(e ->> 'verify', '')::integer, v_status, v_dir, v_student)
    on conflict (tenant_id, device_id, pin, punched_at) do nothing
    returning id into v_id;
    if v_id is null then d := d + 1; continue; end if;
    a := a + 1;
    perform public.emit_domain_event(p_tenant_id, 'attendance.punch.received',
      jsonb_build_object('punch_id', v_id, 'device_id', p_device_id, 'pin', v_pin, 'punched_at', v_ts, 'direction', v_dir, 'student_id', v_student),
      'attendance.punch.received:' || v_id::text);
    if v_student is not null and v_dir <> 'out' then
      insert into public.attendance_daily (tenant_id, student_id, day, status, source)
      values (p_tenant_id, v_student, (v_ts at time zone 'Asia/Kolkata')::date, 'present', 'biometric')
      on conflict (tenant_id, student_id, day) do nothing;
    end if;
    v_id := null;
  end loop;
  if p_stamp is not null then update public.adms_devices x set last_stamp = greatest(x.last_stamp, p_stamp) where x.tenant_id = p_tenant_id and x.id = p_device_id; end if;
  perform private.audit(p_tenant_id, 'attendance.punches.ingested', 'adms_device', p_device_id::text,
    jsonb_build_object('accepted', a, 'duplicates', d, 'rejected', r), null, 'system');
  return query select a, d, r;
end $$;

-- ===========================================================================
-- Transport compliance RPCs
-- ===========================================================================
create function public.transport_upsert_vehicle(p_tenant_id uuid, p_reg_no text, p_contractor text default null, p_route text default null, p_seats integer default null, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_reg text := upper(regexp_replace(p_reg_no, '[^A-Za-z0-9]', '', 'g'));
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  insert into public.transport_vehicles (tenant_id, reg_no, contractor_name, route_label, seats) values (p_tenant_id, v_reg, p_contractor, p_route, p_seats)
  on conflict (tenant_id, reg_no) do update set contractor_name = coalesce(excluded.contractor_name, public.transport_vehicles.contractor_name),
    route_label = coalesce(excluded.route_label, public.transport_vehicles.route_label), seats = coalesce(excluded.seats, public.transport_vehicles.seats), active = true
  returning id into v_id;
  perform private.audit(p_tenant_id, 'transport.vehicle.upserted', 'transport_vehicle', v_id::text, jsonb_build_object('reg_no', v_reg), p_actor, 'staff');
  return v_id;
end $$;

create function public.transport_upsert_staff(p_tenant_id uuid, p_role text, p_full_name text, p_gender text, p_vehicle_id uuid default null,
  p_heavy_since date default null, p_phone_last4 text default null, p_contractor text default null, p_id uuid default null, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  if p_id is null then
    insert into public.transport_staff (tenant_id, role, full_name, gender, vehicle_id, heavy_vehicle_since, phone_last4, contractor_name)
    values (p_tenant_id, p_role, p_full_name, p_gender, p_vehicle_id, p_heavy_since, p_phone_last4, p_contractor) returning id into v_id;
  else
    update public.transport_staff s set role = p_role, full_name = p_full_name, gender = p_gender, vehicle_id = p_vehicle_id, heavy_vehicle_since = p_heavy_since,
           phone_last4 = p_phone_last4, contractor_name = p_contractor
     where s.tenant_id = p_tenant_id and s.id = p_id returning s.id into v_id;
    if v_id is null then raise exception 'staff not found' using errcode = 'P0404'; end if;
  end if;
  perform private.audit(p_tenant_id, 'transport.staff.upserted', 'transport_staff', v_id::text, jsonb_build_object('role', p_role), p_actor, 'staff');
  return v_id;
end $$;

create function public.transport_record_document(p_tenant_id uuid, p_doc_type text, p_vehicle_id uuid default null, p_staff_id uuid default null,
  p_issued_on date default null, p_expires_on date default null, p_doc_ref_last4 text default null, p_max_speed_kmph integer default null,
  p_file_key text default null, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_role text; v_reg text;
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  if p_expires_on is null then raise exception 'expires_on required' using errcode = '22023'; end if;
  if p_doc_type in ('fitness', 'permit', 'insurance', 'puc', 'ais140_gps', 'speed_governor') then
    if p_vehicle_id is null or p_staff_id is not null then raise exception 'vehicle document needs a vehicle' using errcode = '22023'; end if;
  elsif p_doc_type in ('driver_license', 'police_verification', 'medical_fitness') then
    if p_staff_id is null or p_vehicle_id is not null then raise exception 'staff document needs a staff member' using errcode = '22023'; end if;
    select s.role into v_role from public.transport_staff s where s.tenant_id = p_tenant_id and s.id = p_staff_id;
    if v_role is null then raise exception 'staff not found' using errcode = 'P0404'; end if;
    if p_doc_type = 'driver_license' and v_role <> 'driver' then raise exception 'licence belongs to a driver' using errcode = '22023'; end if;
    -- Annual eye / medical check: must be issued and valid for at most a year.
    if p_doc_type = 'medical_fitness' and (p_issued_on is null or p_expires_on > p_issued_on + 366) then
      raise exception 'medical fitness is annual: issued_on required and validity at most 1 year' using errcode = '22023';
    end if;
  else
    raise exception 'unsupported document type' using errcode = '22023';
  end if;
  if p_vehicle_id is not null then
    select v.reg_no into v_reg from public.transport_vehicles v where v.tenant_id = p_tenant_id and v.id = p_vehicle_id;
    if v_reg is null then raise exception 'vehicle not found' using errcode = 'P0404'; end if;
  end if;
  insert into public.transport_documents (tenant_id, vehicle_ref, doc_type, expires_on, vehicle_id, staff_id, issued_on, doc_ref_last4, max_speed_kmph, file_key)
  values (p_tenant_id, v_reg, p_doc_type::public.transport_doc_type, p_expires_on, p_vehicle_id, p_staff_id, p_issued_on, p_doc_ref_last4, p_max_speed_kmph, p_file_key)
  on conflict (tenant_id, doc_type, coalesce(vehicle_id, staff_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(vehicle_ref, ''))
  do update set expires_on = excluded.expires_on, issued_on = excluded.issued_on, doc_ref_last4 = excluded.doc_ref_last4,
                max_speed_kmph = excluded.max_speed_kmph, file_key = excluded.file_key, updated_at = now()
  returning id into v_id;
  perform private.audit(p_tenant_id, 'transport.document.recorded', 'transport_document', v_id::text,
    jsonb_build_object('doc_type', p_doc_type, 'expires_on', p_expires_on), p_actor, 'staff');
  return v_id;
end $$;

-- 30 / 7 / 0 (expired) day thresholds, only the latest applicable one per document and expiry date, idempotent.
create function public.transport_emit_expiry_events(p_tenant_id uuid, p_as_of date default current_date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare r record; v_n integer := 0; v_th integer; v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  for r in
    select t.id, t.doc_type::text as doc_type, t.expires_on, coalesce(t.vehicle_ref, v.reg_no, s.full_name) as subject, (t.expires_on - p_as_of) as days_left
    from public.transport_documents t
    left join public.transport_vehicles v on v.tenant_id = t.tenant_id and v.id = t.vehicle_id
    left join public.transport_staff s on s.tenant_id = t.tenant_id and s.id = t.staff_id
    where t.tenant_id = p_tenant_id and t.expires_on - p_as_of <= 30
  loop
    v_th := case when r.days_left <= 0 then 0 when r.days_left <= 7 then 7 else 30 end;
    select public.emit_domain_event(p_tenant_id, 'transport.document.expiring',
      jsonb_build_object('document_id', r.id, 'doc_type', r.doc_type, 'subject', r.subject, 'expires_on', r.expires_on, 'days_left', r.days_left, 'threshold', v_th),
      'transport.document.expiring:' || r.id::text || ':' || r.expires_on::text || ':' || v_th::text) into v_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create function public.transport_run_daily(p_as_of date default current_date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t uuid; n integer := 0; ev integer := 0;
begin
  for t in select x.id from public.tenants x where private.plugin_active(x.id, 'transport_compliance') loop
    n := n + 1;
    ev := ev + public.transport_emit_expiry_events(t, p_as_of);
  end loop;
  return jsonb_build_object('tenants', n, 'evaluated', ev);
end $$;

create function public.transport_partner_create(p_tenant_id uuid, p_name text, p_provider text default 'oem', p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  insert into public.transport_partners (tenant_id, name, provider) values (p_tenant_id, p_name, left(p_provider, 40)) returning id into v_id;
  perform private.audit(p_tenant_id, 'transport.partner.created', 'transport_partner', v_id::text, jsonb_build_object('provider', p_provider), p_actor, 'staff');
  return v_id;
end $$;

create function public.transport_partner_lookup(p_partner_id uuid)
returns table (tenant_id uuid, status text, key_version integer)
language sql stable security definer set search_path = ''
as $$ select p.tenant_id, p.status, p.key_version from public.transport_partners p where p.id = p_partner_id; $$;

create function public.transport_partner_set_status(p_tenant_id uuid, p_partner_id uuid, p_action text, p_actor uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  if p_action = 'revoke' then update public.transport_partners set status = 'revoked' where tenant_id = p_tenant_id and id = p_partner_id;
  elsif p_action = 'rotate' then update public.transport_partners set key_version = key_version + 1 where tenant_id = p_tenant_id and id = p_partner_id and status = 'active';
  else raise exception 'unknown action' using errcode = '22023'; end if;
  if not found then raise exception 'partner not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'transport.partner.' || p_action, 'transport_partner', p_partner_id::text, '{}'::jsonb, p_actor, 'staff');
end $$;

-- Additive daily merge of a partner batch. The caller (edge) has already de-duplicated by batch id via webhook_record().
create function public.transport_ingest_telemetry(p_tenant_id uuid, p_partner_id uuid, p_vehicle_reg text, p_day date,
  p_gps_pings integer, p_cctv_pings integer, p_cctv_ok integer, p_overspeed integer, p_max_speed numeric, p_first timestamptz, p_last timestamptz)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_vehicle uuid; v_reg text := upper(regexp_replace(p_vehicle_reg, '[^A-Za-z0-9]', '', 'g'));
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  if not exists (select 1 from public.transport_partners p where p.tenant_id = p_tenant_id and p.id = p_partner_id and p.status = 'active') then
    raise exception 'partner not active' using errcode = 'P0404';
  end if;
  update public.transport_partners set last_seen_at = now() where tenant_id = p_tenant_id and id = p_partner_id;
  select v.id into v_vehicle from public.transport_vehicles v where v.tenant_id = p_tenant_id and v.reg_no = v_reg and v.active;
  if v_vehicle is null then return false; end if;
  insert into public.transport_telemetry_daily (tenant_id, vehicle_id, day, gps_pings, cctv_pings, cctv_ok_pings, overspeed_pings, max_speed_kmph, first_ping_at, last_ping_at)
  values (p_tenant_id, v_vehicle, p_day, p_gps_pings, p_cctv_pings, least(p_cctv_ok, p_cctv_pings), p_overspeed, p_max_speed, p_first, p_last)
  on conflict (tenant_id, vehicle_id, day) do update set
    gps_pings = public.transport_telemetry_daily.gps_pings + excluded.gps_pings,
    cctv_pings = public.transport_telemetry_daily.cctv_pings + excluded.cctv_pings,
    cctv_ok_pings = public.transport_telemetry_daily.cctv_ok_pings + excluded.cctv_ok_pings,
    overspeed_pings = public.transport_telemetry_daily.overspeed_pings + excluded.overspeed_pings,
    max_speed_kmph = greatest(public.transport_telemetry_daily.max_speed_kmph, excluded.max_speed_kmph),
    first_ping_at = least(public.transport_telemetry_daily.first_ping_at, excluded.first_ping_at),
    last_ping_at = greatest(public.transport_telemetry_daily.last_ping_at, excluded.last_ping_at), updated_at = now();
  if p_overspeed > 0 then
    -- The 40 km/h governor should make this impossible: any overspeed ping means the governor is missing, failed or bypassed.
    perform public.emit_domain_event(p_tenant_id, 'transport.speed.violation',
      jsonb_build_object('vehicle', v_reg, 'day', p_day, 'max_speed_kmph', p_max_speed),
      'transport.speed.violation:' || v_vehicle::text || ':' || p_day::text);
  end if;
  perform private.audit(p_tenant_id, 'transport.telemetry.ingested', 'transport_vehicle', v_vehicle::text, jsonb_build_object('day', p_day, 'pings', p_gps_pings), null, 'system');
  return true;
end $$;

-- Per-bus compliance file: documents, driver experience, female attendant, 7-day GPS uptime. Exceptions only.
create function public.transport_compliance_summary(p_tenant_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v record; d record; t text; issues text[]; out_v jsonb := '[]'::jsonb;
  n_bad integer := 0; n_all integer := 0; drivers integer; fem integer; up numeric; has_tel boolean;
begin
  perform private.require_plugin(p_tenant_id, 'transport_compliance');
  for v in select * from public.transport_vehicles x where x.tenant_id = p_tenant_id and x.active order by x.reg_no loop
    n_all := n_all + 1; issues := '{}';
    foreach t in array array['fitness', 'permit', 'insurance', 'puc', 'ais140_gps', 'speed_governor'] loop
      if not exists (select 1 from public.transport_documents td where td.tenant_id = p_tenant_id and td.vehicle_id = v.id and td.doc_type::text = t) then
        issues := issues || ('doc_missing:' || t);
      elsif exists (select 1 from public.transport_documents td where td.tenant_id = p_tenant_id and td.vehicle_id = v.id and td.doc_type::text = t and td.expires_on < p_as_of) then
        issues := issues || ('doc_expired:' || t);
      end if;
    end loop;
    select count(*) into drivers from public.transport_staff s where s.tenant_id = p_tenant_id and s.vehicle_id = v.id and s.role = 'driver' and s.active;
    if drivers = 0 then issues := issues || 'no_driver'::text; end if;
    for d in select s.id, s.heavy_vehicle_since from public.transport_staff s where s.tenant_id = p_tenant_id and s.vehicle_id = v.id and s.role = 'driver' and s.active loop
      if d.heavy_vehicle_since is null or d.heavy_vehicle_since > p_as_of - interval '5 years' then issues := issues || 'driver_experience_below_5y'::text; end if;
      foreach t in array array['driver_license', 'police_verification', 'medical_fitness'] loop
        if not exists (select 1 from public.transport_documents td where td.tenant_id = p_tenant_id and td.staff_id = d.id and td.doc_type::text = t) then
          issues := issues || ('driver_doc_missing:' || t);
        elsif exists (select 1 from public.transport_documents td where td.tenant_id = p_tenant_id and td.staff_id = d.id and td.doc_type::text = t and td.expires_on < p_as_of) then
          issues := issues || ('driver_doc_expired:' || t);
        end if;
      end loop;
    end loop;
    select count(*) into fem from public.transport_staff s where s.tenant_id = p_tenant_id and s.vehicle_id = v.id and s.role = 'attendant' and s.gender = 'female' and s.active;
    if fem = 0 then issues := issues || 'no_female_attendant'::text; end if;
    for d in select s.id from public.transport_staff s where s.tenant_id = p_tenant_id and s.vehicle_id = v.id and s.role = 'attendant' and s.active loop
      if not exists (select 1 from public.transport_documents td where td.tenant_id = p_tenant_id and td.staff_id = d.id and td.doc_type::text = 'police_verification' and td.expires_on >= p_as_of) then
        issues := issues || 'attendant_police_verification'::text;
      end if;
    end loop;
    select count(*) > 0, coalesce(100.0 * sum(least(x.gps_pings, v.expected_daily_pings)) / (v.expected_daily_pings * 7), 0) into has_tel, up
      from public.transport_telemetry_daily x where x.tenant_id = p_tenant_id and x.vehicle_id = v.id and x.day > p_as_of - 7 and x.day <= p_as_of;
    if not has_tel then issues := issues || 'gps_no_data'::text; elsif up < 80 then issues := issues || 'gps_uptime_low'::text; end if;
    if exists (select 1 from public.transport_telemetry_daily x where x.tenant_id = p_tenant_id and x.vehicle_id = v.id and x.day > p_as_of - 7 and x.overspeed_pings > 0) then
      issues := issues || 'overspeed_detected'::text;
    end if;
    if array_length(issues, 1) is not null then
      n_bad := n_bad + 1;
      out_v := out_v || jsonb_build_object('reg_no', v.reg_no, 'contractor', v.contractor_name, 'issues', to_jsonb(array(select distinct i from unnest(issues) i order by i)));
    end if;
  end loop;
  return jsonb_build_object('total', n_all, 'noncompliant', n_bad, 'vehicles', out_v);
end $$;

-- Privileges: every function is service_role only.
revoke all on function private.tally_ensure_ledger(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function private.tally_ensure_ledger(uuid, text, text, text, text) to service_role;
revoke all on function private.fee_payment_after_insert() from public, anon, authenticated;
grant execute on function private.fee_payment_after_insert() to service_role;
revoke all on function public.tally_connector_create(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.tally_connector_create(uuid, text, uuid) to service_role;
revoke all on function public.tally_connector_lookup(uuid) from public, anon, authenticated;
grant execute on function public.tally_connector_lookup(uuid) to service_role;
revoke all on function public.tally_connector_set_status(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.tally_connector_set_status(uuid, uuid, text, uuid) to service_role;
revoke all on function public.tally_claim(uuid, uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.tally_claim(uuid, uuid, integer, integer, text) to service_role;
revoke all on function public.tally_report(uuid, uuid, uuid, boolean, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.tally_report(uuid, uuid, uuid, boolean, text, text, jsonb) to service_role;
revoke all on function public.tally_requeue_dead(uuid, uuid) from public, anon, authenticated;
grant execute on function public.tally_requeue_dead(uuid, uuid) to service_role;
revoke all on function public.tally_rename_ledger(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.tally_rename_ledger(uuid, text, text, text, uuid) to service_role;
revoke all on function public.tally_ledger_names(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.tally_ledger_names(uuid, uuid[]) to service_role;
revoke all on function public.adms_device_register(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.adms_device_register(uuid, text, text, uuid) to service_role;
revoke all on function public.adms_device_lookup(uuid, text) from public, anon, authenticated;
grant execute on function public.adms_device_lookup(uuid, text) to service_role;
revoke all on function public.adms_device_set_status(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.adms_device_set_status(uuid, uuid, text, uuid) to service_role;
revoke all on function public.adms_touch(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.adms_touch(uuid, uuid, text, text, text) to service_role;
revoke all on function public.adms_map_pin(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.adms_map_pin(uuid, text, uuid, uuid) to service_role;
revoke all on function public.adms_ingest_punches(uuid, uuid, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.adms_ingest_punches(uuid, uuid, jsonb, bigint) to service_role;
revoke all on function public.transport_upsert_vehicle(uuid, text, text, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.transport_upsert_vehicle(uuid, text, text, text, integer, uuid) to service_role;
revoke all on function public.transport_upsert_staff(uuid, text, text, text, uuid, date, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.transport_upsert_staff(uuid, text, text, text, uuid, date, text, text, uuid, uuid) to service_role;
revoke all on function public.transport_record_document(uuid, text, uuid, uuid, date, date, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.transport_record_document(uuid, text, uuid, uuid, date, date, text, integer, text, uuid) to service_role;
revoke all on function public.transport_emit_expiry_events(uuid, date) from public, anon, authenticated;
grant execute on function public.transport_emit_expiry_events(uuid, date) to service_role;
revoke all on function public.transport_run_daily(date) from public, anon, authenticated;
grant execute on function public.transport_run_daily(date) to service_role;
revoke all on function public.transport_partner_create(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.transport_partner_create(uuid, text, text, uuid) to service_role;
revoke all on function public.transport_partner_lookup(uuid) from public, anon, authenticated;
grant execute on function public.transport_partner_lookup(uuid) to service_role;
revoke all on function public.transport_partner_set_status(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.transport_partner_set_status(uuid, uuid, text, uuid) to service_role;
revoke all on function public.transport_ingest_telemetry(uuid, uuid, text, date, integer, integer, integer, integer, numeric, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.transport_ingest_telemetry(uuid, uuid, text, date, integer, integer, integer, integer, numeric, timestamptz, timestamptz) to service_role;
revoke all on function public.transport_compliance_summary(uuid, date) from public, anon, authenticated;
grant execute on function public.transport_compliance_summary(uuid, date) to service_role;

-- Like webhook_record, but a previously FAILED (or abandoned) delivery is handed out again, so a partner retry after a crash is applied, not lost.
create function public.webhook_claim(p_tenant_id uuid, p_provider text, p_external_id text, p_payload jsonb)
returns table (event_id uuid, should_process boolean)
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_status public.webhook_status;
begin
  insert into public.webhook_events (tenant_id, provider, external_id, payload)
  values (p_tenant_id, p_provider, p_external_id, p_payload)
  on conflict (tenant_id, provider, external_id) do nothing
  returning id into v_id;
  if v_id is not null then return query select v_id, true; return; end if;
  select w.id, w.status into v_id, v_status from public.webhook_events w
   where w.tenant_id = p_tenant_id and w.provider = p_provider and w.external_id = p_external_id for update;
  -- 'received' only counts as abandoned after 5 minutes, so two concurrent deliveries can never both apply.
  if v_status = 'failed' or (v_status = 'received' and (select w.received_at from public.webhook_events w where w.id = v_id) < now() - interval '5 minutes') then
    update public.webhook_events w set status = 'received', error = null, received_at = now() where w.id = v_id;
    return query select v_id, true;
  end if;
  return query select v_id, false;
end $$;
revoke all on function public.webhook_claim(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.webhook_claim(uuid, text, text, jsonb) to service_role;
