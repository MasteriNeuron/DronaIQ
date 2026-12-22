-- DronaIQ Module 25 / 047
-- Documents & Certificates — Secure Certificate Lifecycle, No-Dues Orchestration,
-- Versioned Templates, Serial Ledger, Immutable Snapshots, Private Vault Metadata,
-- Signature Records, Verification Token Digests & Controlled Cancellation/Reissue.
--
-- Backwards-compatible and strictly additive: preserves all existing 023 tables,
-- RPCs, grants and tests (certificate_sequences, certificate_templates,
-- issued_certificates, certificate_verification_logs).
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes/keys leading with (tenant_id, ...).
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * Client roles (authenticated) are SELECT-only; anon/PUBLIC get nothing.
--  * Every SECURITY DEFINER function pins SET search_path = '' and revokes EXECUTE from PUBLIC, anon.

-- ---------------------------------------------------------------------------
-- 1. Configurable certificate type catalogue
-- ---------------------------------------------------------------------------
create table public.certificate_type_configs (
  id                          uuid primary key default gen_random_uuid(),
  tenant_id                   uuid not null references public.tenants(id) on delete cascade,
  code                        text not null check (code ~ '^[a-z][a-z0-9_]{1,48}$'),
  label                       text not null check (length(btrim(label)) > 0),
  category                    text not null check (category in ('student', 'financial', 'achievement', 'staff', 'institutional')),
  campus_code                 text not null default '',
  board_code                  text,
  prefix                      text not null check (prefix ~ '^[A-Z0-9]{2,12}$'),
  requires_no_dues            boolean not null default false,
  required_clearances         text[] not null default array[]::text[],
  requires_principal_approval boolean not null default true,
  requires_maker_checker      boolean not null default true,
  allow_self_request          boolean not null default false,
  allow_duplicate             boolean not null default true,
  serial_policy_mode          text not null default 'sequential_standard' check (serial_policy_mode in ('sequential_gapless', 'sequential_standard')),
  default_expiry_days         integer check (default_expiry_days is null or default_expiry_days between 1 and 36500),
  retention_days              integer not null default 3650 check (retention_days between 30 and 36500),
  required_fields             text[] not null default array['full_name']::text[],
  policy_pack_version         text not null default 'v1',
  is_active                   boolean not null default true,
  metadata                    jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by                  uuid,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  constraint certificate_type_configs_unique unique (tenant_id, code, campus_code),
  constraint certificate_type_configs_tenant_id_id unique (tenant_id, id)
);

create index certificate_type_configs_tenant_cat_idx
  on public.certificate_type_configs (tenant_id, category, is_active);

alter table public.certificate_type_configs enable row level security;
alter table public.certificate_type_configs force  row level security;
revoke all on public.certificate_type_configs from public, anon, authenticated, service_role;
grant select on public.certificate_type_configs to authenticated;
grant select, insert, update, delete on public.certificate_type_configs to service_role;

create policy certificate_type_configs_select_member on public.certificate_type_configs
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant', 'teacher'])
    or (private.is_tenant_member(tenant_id) and allow_self_request and is_active)
  );

-- ---------------------------------------------------------------------------
-- 2. Versioned & lockable certificate templates
-- ---------------------------------------------------------------------------
create table public.certificate_template_versions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  template_id         uuid,
  type_code           text not null check (type_code ~ '^[a-z][a-z0-9_]{1,48}$'),
  campus_code         text not null default '',
  board_code          text,
  academic_session_id uuid,
  version_number      integer not null check (version_number >= 1),
  name                text not null check (length(btrim(name)) > 0),
  locale              text not null default 'en' check (locale in ('en', 'hi', 'bilingual')),
  body_template       text not null check (length(btrim(body_template)) >= 10),
  field_schema        jsonb not null default '[]'::jsonb check (jsonb_typeof(field_schema) = 'array'),
  date_format         text not null default 'DD-MM-YYYY',
  number_format       text not null default 'en-IN',
  approval_status     text not null default 'draft' check (approval_status in ('draft', 'approved', 'archived')),
  is_locked           boolean not null default false,
  effective_from      date,
  effective_to        date,
  approved_by         uuid,
  approved_at         timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint certificate_template_versions_dates check (effective_to is null or effective_from is null or effective_to >= effective_from),
  constraint certificate_template_versions_unique unique (tenant_id, type_code, campus_code, locale, version_number),
  constraint certificate_template_versions_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, template_id) references public.certificate_templates (tenant_id, id) on delete set null (template_id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete set null (academic_session_id)
);

create index certificate_template_versions_lookup_idx
  on public.certificate_template_versions (tenant_id, type_code, campus_code, approval_status, version_number desc);

alter table public.certificate_template_versions enable row level security;
alter table public.certificate_template_versions force  row level security;
revoke all on public.certificate_template_versions from public, anon, authenticated, service_role;
grant select on public.certificate_template_versions to authenticated;
grant select, insert, update, delete on public.certificate_template_versions to service_role;

create policy certificate_template_versions_select_staff on public.certificate_template_versions
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'teacher']));

-- Template version locking guard: once used for issuance (is_locked=true), content cannot be altered or deleted.
create function private.guard_locked_certificate_template_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_locked then
      raise exception 'locked certificate template version cannot be deleted' using errcode = '55000';
    end if;
    return old;
  end if;
  if old.is_locked then
    if new.body_template is distinct from old.body_template
       or new.field_schema is distinct from old.field_schema
       or new.type_code is distinct from old.type_code
       or new.campus_code is distinct from old.campus_code
       or new.locale is distinct from old.locale
       or new.version_number is distinct from old.version_number
       or new.date_format is distinct from old.date_format
       or new.number_format is distinct from old.number_format
       or new.is_locked = false then
      raise exception 'locked certificate template version is immutable' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_locked_certificate_template_version() from public, anon, authenticated;

create trigger certificate_template_versions_lock_guard
  before update or delete on public.certificate_template_versions
  for each row execute function private.guard_locked_certificate_template_version();

-- ---------------------------------------------------------------------------
-- 3. Configurable serial-number policies
-- ---------------------------------------------------------------------------
create table public.certificate_serial_policies (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  scope_type          text not null default 'certificate_type' check (scope_type in ('tenant', 'campus', 'certificate_type', 'session')),
  campus_code         text not null default '',
  type_code           text not null check (type_code ~ '^[a-z][a-z0-9_]{1,48}$'),
  academic_year_label text not null check (length(btrim(academic_year_label)) > 0),
  prefix              text not null check (prefix ~ '^[A-Z0-9]{2,12}$'),
  suffix              text not null default '' check (length(suffix) <= 12),
  separator           text not null default '/' check (separator in ('/', '-', '_')),
  pad_width           integer not null default 4 check (pad_width between 2 and 10),
  reset_policy        text not null default 'session' check (reset_policy in ('yearly', 'session', 'continuous')),
  policy_mode         text not null default 'sequential_standard' check (policy_mode in ('sequential_gapless', 'sequential_standard')),
  next_number         integer not null default 1 check (next_number >= 1),
  is_active           boolean not null default true,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint certificate_serial_policies_unique unique (tenant_id, campus_code, type_code, academic_year_label),
  constraint certificate_serial_policies_tenant_id_id unique (tenant_id, id)
);

create index certificate_serial_policies_tenant_lookup_idx
  on public.certificate_serial_policies (tenant_id, type_code, academic_year_label, is_active);

alter table public.certificate_serial_policies enable row level security;
alter table public.certificate_serial_policies force  row level security;
revoke all on public.certificate_serial_policies from public, anon, authenticated, service_role;
grant select on public.certificate_serial_policies to authenticated;
grant select, insert, update, delete on public.certificate_serial_policies to service_role;

create policy certificate_serial_policies_select_admin on public.certificate_serial_policies
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 4. Certificate requests (full state machine + idempotency + optimistic locking)
-- ---------------------------------------------------------------------------
create table public.certificate_requests (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  idempotency_key         text not null check (length(btrim(idempotency_key)) between 4 and 128),
  type_code               text not null check (type_code ~ '^[a-z][a-z0-9_]{1,48}$'),
  category                text not null check (category in ('student', 'financial', 'achievement', 'staff', 'institutional')),
  campus_code             text not null default '',
  academic_session_id     uuid,
  academic_year_label     text not null check (length(btrim(academic_year_label)) > 0),
  subject_type            text not null default 'student' check (subject_type in ('student', 'staff', 'institutional')),
  student_id              uuid,
  staff_id                uuid,
  requested_by_user_id    uuid not null,
  requested_by_role       text not null,
  request_channel         text not null default 'admin' check (request_channel in ('parent_portal', 'student_portal', 'registrar', 'admin', 'api')),
  template_version_id     uuid,
  policy_pack_version     text not null default 'v1',
  reason                  text check (reason is null or length(reason) <= 1000),
  supporting_documents    jsonb not null default '[]'::jsonb check (jsonb_typeof(supporting_documents) = 'array'),
  canonical_data_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(canonical_data_snapshot) = 'object'),
  status                  text not null default 'draft' check (status in (
    'draft', 'submitted', 'under_review', 'awaiting_clearance', 'changes_requested',
    'on_hold', 'approved', 'generated', 'signed', 'issued', 'rejected', 'cancelled', 'expired'
  )),
  assigned_reviewer_id    uuid,
  due_at                  timestamptz,
  submitted_at            timestamptz,
  reviewed_at             timestamptz,
  approved_at             timestamptz,
  approved_by             uuid,
  generated_at            timestamptz,
  signed_at               timestamptz,
  issued_at               timestamptz,
  issued_certificate_id   uuid,
  original_certificate_id uuid,
  is_duplicate_request    boolean not null default false,
  is_reissue_request      boolean not null default false,
  override_reason         text,
  override_by             uuid,
  override_at             timestamptz,
  hold_reason             text,
  rejection_reason        text,
  cancellation_reason     text,
  correlation_id          text,
  version                 integer not null default 1 check (version >= 1),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint certificate_requests_idempotency_unique unique (tenant_id, idempotency_key),
  constraint certificate_requests_tenant_id_id unique (tenant_id, id),
  constraint certificate_requests_subject_match check (
    (subject_type = 'student' and student_id is not null and staff_id is null)
    or (subject_type = 'staff' and staff_id is not null and student_id is null)
    or (subject_type = 'institutional' and student_id is null and staff_id is null)
  ),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete set null (academic_session_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete set null (staff_id),
  foreign key (tenant_id, template_version_id) references public.certificate_template_versions (tenant_id, id) on delete set null (template_version_id),
  foreign key (tenant_id, issued_certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (issued_certificate_id),
  foreign key (tenant_id, original_certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (original_certificate_id)
);

create index certificate_requests_tenant_status_idx
  on public.certificate_requests (tenant_id, status, type_code, created_at desc);
create index certificate_requests_tenant_student_idx
  on public.certificate_requests (tenant_id, student_id, created_at desc)
  where student_id is not null;
create index certificate_requests_tenant_requester_idx
  on public.certificate_requests (tenant_id, requested_by_user_id, created_at desc);

alter table public.certificate_requests enable row level security;
alter table public.certificate_requests force  row level security;
revoke all on public.certificate_requests from public, anon, authenticated, service_role;
grant select on public.certificate_requests to authenticated;
grant select, insert, update, delete on public.certificate_requests to service_role;

create policy certificate_requests_select_scoped on public.certificate_requests
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['accountant']) and (category = 'financial' or status = 'awaiting_clearance'))
    or (private.is_tenant_member(tenant_id) and requested_by_user_id = (select auth.uid()))
    or (student_id is not null and private.is_guardian_of(tenant_id, student_id))
    or (student_id is not null and private.member_role_in(tenant_id, array['student'])
        and exists (select 1 from public.students s where s.tenant_id = certificate_requests.tenant_id and s.id = certificate_requests.student_id and s.user_id = (select auth.uid())))
    or (staff_id is not null and private.is_tenant_member(tenant_id)
        and exists (select 1 from public.staff_profiles sp where sp.tenant_id = certificate_requests.tenant_id and sp.id = certificate_requests.staff_id and sp.user_id = (select auth.uid())))
  );

-- ---------------------------------------------------------------------------
-- 5. Append-only request status transition history
-- ---------------------------------------------------------------------------
create table public.certificate_request_history (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  request_id    uuid not null,
  from_status   text,
  to_status     text not null,
  actor_user_id uuid not null,
  actor_role    text not null,
  reason        text,
  metadata      jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at    timestamptz not null default now(),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete cascade
);

create index certificate_request_history_tenant_req_idx
  on public.certificate_request_history (tenant_id, request_id, created_at desc);

alter table public.certificate_request_history enable row level security;
alter table public.certificate_request_history force  row level security;
revoke all on public.certificate_request_history from public, anon, authenticated, service_role;
grant select on public.certificate_request_history to authenticated;
grant select, insert on public.certificate_request_history to service_role;

create policy certificate_request_history_select_admin on public.certificate_request_history
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 6. Parallel multi-department No-Dues clearance orchestration
-- ---------------------------------------------------------------------------
create table public.certificate_no_dues_clearances (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  request_id           uuid not null,
  department           text not null check (department in ('fees', 'library', 'transport', 'hostel', 'other')),
  department_label     text not null check (length(btrim(department_label)) > 0),
  source_module        text not null,
  external_status      text not null default 'verified' check (external_status in ('verified', 'pending_integration', 'manual')),
  status               text not null default 'pending' check (status in ('pending', 'cleared', 'disputed', 'waived', 'not_applicable')),
  requested_at         timestamptz not null default now(),
  decided_at           timestamptz,
  decided_by_user_id   uuid,
  decided_by_role      text,
  reason               text,
  supporting_reference text,
  waiver_reason        text,
  waived_by            uuid,
  metadata             jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint certificate_no_dues_unique unique (tenant_id, request_id, department, department_label),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete cascade
);

create index certificate_no_dues_tenant_req_idx
  on public.certificate_no_dues_clearances (tenant_id, request_id, status);

alter table public.certificate_no_dues_clearances enable row level security;
alter table public.certificate_no_dues_clearances force  row level security;
revoke all on public.certificate_no_dues_clearances from public, anon, authenticated, service_role;
grant select on public.certificate_no_dues_clearances to authenticated;
grant select, insert, update on public.certificate_no_dues_clearances to service_role;

create policy certificate_no_dues_select_scoped on public.certificate_no_dues_clearances
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (private.member_role_in(tenant_id, array['accountant']) and department = 'fees')
  );

-- ---------------------------------------------------------------------------
-- 7. Serial-number allocation ledger (append-only deletion guard)
-- ---------------------------------------------------------------------------
create table public.certificate_serial_ledger (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  policy_id           uuid,
  request_id          uuid,
  certificate_id      uuid,
  type_code           text not null,
  campus_code         text not null default '',
  academic_year_label text not null,
  sequence_number     integer not null check (sequence_number >= 1),
  serial_no           text not null check (length(btrim(serial_no)) > 0),
  status              text not null check (status in ('reserved', 'allocated', 'issued', 'voided', 'cancelled')),
  reason              text,
  actor_user_id       uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint certificate_serial_ledger_serial_unique unique (tenant_id, serial_no),
  constraint certificate_serial_ledger_cert_unique unique (tenant_id, certificate_id),
  foreign key (tenant_id, policy_id) references public.certificate_serial_policies (tenant_id, id) on delete set null (policy_id),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete set null (request_id),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id)
);

create index certificate_serial_ledger_tenant_type_idx
  on public.certificate_serial_ledger (tenant_id, type_code, academic_year_label, sequence_number desc);

alter table public.certificate_serial_ledger enable row level security;
alter table public.certificate_serial_ledger force  row level security;
revoke all on public.certificate_serial_ledger from public, anon, authenticated, service_role;
grant select on public.certificate_serial_ledger to authenticated;
grant select, insert, update on public.certificate_serial_ledger to service_role;

create policy certificate_serial_ledger_select_admin on public.certificate_serial_ledger
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 8. Maker-checker approvals ledger (append-only)
-- ---------------------------------------------------------------------------
create table public.certificate_approvals (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  request_id       uuid,
  certificate_id   uuid,
  stage            text not null check (stage in ('registrar_review', 'principal_approval', 'cancellation_review', 'duplicate_review', 'exception_override')),
  decision         text not null check (decision in ('approved', 'rejected', 'changes_requested', 'on_hold')),
  approver_user_id uuid not null,
  approver_role    text not null,
  reason           text,
  metadata         jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  decided_at       timestamptz not null default now(),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete cascade
);

create index certificate_approvals_tenant_req_idx
  on public.certificate_approvals (tenant_id, request_id, decided_at desc);

alter table public.certificate_approvals enable row level security;
alter table public.certificate_approvals force  row level security;
revoke all on public.certificate_approvals from public, anon, authenticated, service_role;
grant select on public.certificate_approvals to authenticated;
grant select, insert on public.certificate_approvals to service_role;

create policy certificate_approvals_select_admin on public.certificate_approvals
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 9. Private document vault artifacts & download audit logs
-- ---------------------------------------------------------------------------
create table public.certificate_vault_artifacts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  request_id       uuid,
  certificate_id   uuid,
  campus_code      text not null default '',
  student_id       uuid,
  staff_id         uuid,
  artifact_kind    text not null check (artifact_kind in ('draft_pdf', 'generated_pdf', 'signed_pdf', 'supporting_doc', 'evidence')),
  storage_provider text not null check (storage_provider in ('s3_private', 'supabase_private', 'local_mock')),
  storage_key      text not null check (
    storage_key like 'tenants/' || tenant_id::text || '/private/%'
    and storage_key not like '%..%'
    and storage_key not like '%//%'
    and position(chr(92) in storage_key) = 0
  ),
  mime_type        text not null check (mime_type in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')),
  size_bytes       bigint not null check (size_bytes > 0 and size_bytes <= 15728640),
  sha256_hash      text not null check (sha256_hash ~ '^[0-9a-f]{64}$'),
  status           text not null default 'active' check (status in ('active', 'archived', 'deleted_by_retention')),
  retention_until  date,
  uploaded_by      uuid not null,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz,
  constraint certificate_vault_artifacts_key_unique unique (tenant_id, storage_key),
  constraint certificate_vault_artifacts_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete set null (request_id),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete set null (staff_id)
);

create index certificate_vault_artifacts_tenant_cert_idx
  on public.certificate_vault_artifacts (tenant_id, certificate_id, artifact_kind, created_at desc);

alter table public.certificate_vault_artifacts enable row level security;
alter table public.certificate_vault_artifacts force  row level security;
revoke all on public.certificate_vault_artifacts from public, anon, authenticated, service_role;
grant select on public.certificate_vault_artifacts to authenticated;
grant select, insert, update on public.certificate_vault_artifacts to service_role;

create policy certificate_vault_artifacts_select_scoped on public.certificate_vault_artifacts
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff'])
    or (student_id is not null and private.is_guardian_of(tenant_id, student_id) and artifact_kind in ('generated_pdf', 'signed_pdf'))
    or (student_id is not null and private.member_role_in(tenant_id, array['student'])
        and artifact_kind in ('generated_pdf', 'signed_pdf')
        and exists (select 1 from public.students s where s.tenant_id = certificate_vault_artifacts.tenant_id and s.id = certificate_vault_artifacts.student_id and s.user_id = (select auth.uid())))
    or (staff_id is not null and private.is_tenant_member(tenant_id)
        and artifact_kind in ('generated_pdf', 'signed_pdf')
        and exists (select 1 from public.staff_profiles sp where sp.tenant_id = certificate_vault_artifacts.tenant_id and sp.id = certificate_vault_artifacts.staff_id and sp.user_id = (select auth.uid())))
  );

create table public.certificate_download_logs (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  artifact_id            uuid not null,
  certificate_id         uuid,
  actor_user_id          uuid not null,
  actor_role             text not null,
  ip_hash                text,
  user_agent             text,
  signed_url_ttl_seconds integer not null check (signed_url_ttl_seconds between 30 and 900),
  downloaded_at          timestamptz not null default now(),
  foreign key (tenant_id, artifact_id) references public.certificate_vault_artifacts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id)
);

create index certificate_download_logs_tenant_cert_idx
  on public.certificate_download_logs (tenant_id, certificate_id, downloaded_at desc);

alter table public.certificate_download_logs enable row level security;
alter table public.certificate_download_logs force  row level security;
revoke all on public.certificate_download_logs from public, anon, authenticated, service_role;
grant select on public.certificate_download_logs to authenticated;
grant select, insert on public.certificate_download_logs to service_role;

create policy certificate_download_logs_select_admin on public.certificate_download_logs
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 10. Digital-signature provider metadata (DSC / PKI / eSign)
-- ---------------------------------------------------------------------------
create table public.certificate_signature_records (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  request_id          uuid,
  certificate_id      uuid,
  artifact_id         uuid,
  provider_key        text not null check (length(btrim(provider_key)) > 0),
  provider_category   text not null check (provider_category in ('dsc', 'pki', 'esign', 'mock_local')),
  provider_reference  text,
  signer_user_id      uuid not null,
  signer_role         text not null,
  status              text not null default 'pending' check (status in ('pending', 'signed', 'failed', 'rejected', 'expired')),
  artifact_sha256     text not null check (artifact_sha256 ~ '^[0-9a-f]{64}$'),
  validation_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(validation_metadata) = 'object'),
  failure_reason      text,
  is_mock             boolean not null default false,
  signed_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint certificate_signature_records_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete set null (request_id),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id),
  foreign key (tenant_id, artifact_id) references public.certificate_vault_artifacts (tenant_id, id) on delete set null (artifact_id)
);

create index certificate_signature_records_tenant_cert_idx
  on public.certificate_signature_records (tenant_id, certificate_id, created_at desc);

alter table public.certificate_signature_records enable row level security;
alter table public.certificate_signature_records force  row level security;
revoke all on public.certificate_signature_records from public, anon, authenticated, service_role;
grant select on public.certificate_signature_records to authenticated;
grant select, insert, update on public.certificate_signature_records to service_role;

create policy certificate_signature_records_select_admin on public.certificate_signature_records
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 11. Strictly immutable issued certificate snapshots
-- ---------------------------------------------------------------------------
create table public.certificate_issued_snapshots (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  certificate_id          uuid not null,
  request_id              uuid,
  template_version_id     uuid,
  type_code               text not null,
  category                text not null check (category in ('student', 'financial', 'achievement', 'staff', 'institutional')),
  campus_code             text not null default '',
  academic_year_label     text not null,
  serial_no               text not null,
  canonical_snapshot      jsonb not null check (jsonb_typeof(canonical_snapshot) = 'object'),
  rendered_body           text not null,
  payload_sha256          text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  artifact_sha256         text check (artifact_sha256 is null or artifact_sha256 ~ '^[0-9a-f]{64}$'),
  signature_record_id     uuid,
  is_duplicate_copy       boolean not null default false,
  replaces_certificate_id uuid,
  duplicate_reason        text,
  issuer_user_id          uuid not null,
  approver_user_id        uuid not null,
  issued_at               timestamptz not null,
  created_at              timestamptz not null default now(),
  constraint certificate_issued_snapshots_cert_unique unique (tenant_id, certificate_id),
  constraint certificate_issued_snapshots_serial_unique unique (tenant_id, serial_no),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict,
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete set null (request_id),
  foreign key (tenant_id, template_version_id) references public.certificate_template_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, signature_record_id) references public.certificate_signature_records (tenant_id, id) on delete restrict,
  foreign key (tenant_id, replaces_certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict
);

create index certificate_issued_snapshots_tenant_issued_idx
  on public.certificate_issued_snapshots (tenant_id, type_code, issued_at desc);

alter table public.certificate_issued_snapshots enable row level security;
alter table public.certificate_issued_snapshots force  row level security;
revoke all on public.certificate_issued_snapshots from public, anon, authenticated, service_role;
grant select on public.certificate_issued_snapshots to authenticated;
grant select, insert on public.certificate_issued_snapshots to service_role;

create policy certificate_issued_snapshots_select_admin on public.certificate_issued_snapshots
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 12. Protected verification token digest store (raw QR tokens never stored)
-- ---------------------------------------------------------------------------
create table public.certificate_verification_tokens (
  id                           uuid primary key default gen_random_uuid(),
  tenant_id                    uuid not null references public.tenants(id) on delete cascade,
  certificate_id               uuid not null,
  token_digest                 text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  token_prefix                 text not null check (length(token_prefix) between 4 and 16),
  verification_status          text not null default 'valid' check (verification_status in ('valid', 'cancelled', 'superseded', 'expired', 'revoked')),
  superseded_by_certificate_id uuid,
  expires_at                   timestamptz,
  revoked_at                   timestamptz,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict,
  foreign key (tenant_id, superseded_by_certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict
);

create index certificate_verification_tokens_tenant_cert_idx
  on public.certificate_verification_tokens (tenant_id, certificate_id, verification_status);

alter table public.certificate_verification_tokens enable row level security;
alter table public.certificate_verification_tokens force  row level security;
revoke all on public.certificate_verification_tokens from public, anon, authenticated, service_role;
grant select on public.certificate_verification_tokens to authenticated;
grant select, insert, update on public.certificate_verification_tokens to service_role;

create policy certificate_verification_tokens_select_admin on public.certificate_verification_tokens
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- 13. Controlled cancellation & reissue workflow ledger
-- ---------------------------------------------------------------------------
create table public.certificate_cancellations (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  certificate_id             uuid not null,
  request_id                 uuid,
  original_serial_no         text not null,
  status                     text not null default 'requested' check (status in ('requested', 'under_review', 'approved_cancelled', 'rejected')),
  reason                     text not null check (length(btrim(reason)) >= 3),
  supporting_evidence        jsonb not null default '[]'::jsonb check (jsonb_typeof(supporting_evidence) = 'array'),
  requested_by_user_id       uuid not null,
  reviewed_by_user_id        uuid,
  approved_by_user_id        uuid,
  replacement_certificate_id uuid,
  requested_at               timestamptz not null default now(),
  reviewed_at                timestamptz,
  cancelled_at               timestamptz,
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict,
  foreign key (tenant_id, request_id) references public.certificate_requests (tenant_id, id) on delete set null (request_id),
  foreign key (tenant_id, replacement_certificate_id) references public.issued_certificates (tenant_id, id) on delete restrict
);

create index certificate_cancellations_tenant_cert_idx
  on public.certificate_cancellations (tenant_id, certificate_id, requested_at desc);

alter table public.certificate_cancellations enable row level security;
alter table public.certificate_cancellations force  row level security;
revoke all on public.certificate_cancellations from public, anon, authenticated, service_role;
grant select on public.certificate_cancellations to authenticated;
grant select, insert, update on public.certificate_cancellations to service_role;

create policy certificate_cancellations_select_admin on public.certificate_cancellations
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

-- ---------------------------------------------------------------------------
-- Immutability triggers on append-only audit / ledger / snapshot tables
-- ---------------------------------------------------------------------------
create function private.forbid_certificate_record_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception '% is immutable (% forbidden)', tg_table_name, tg_op using errcode = '55000';
end;
$$;
revoke all on function private.forbid_certificate_record_mutation() from public, anon, authenticated;

create trigger certificate_issued_snapshots_immutable
  before update or delete on public.certificate_issued_snapshots
  for each row execute function private.forbid_certificate_record_mutation();

create trigger certificate_request_history_immutable
  before update or delete on public.certificate_request_history
  for each row execute function private.forbid_certificate_record_mutation();

create trigger certificate_approvals_immutable
  before update or delete on public.certificate_approvals
  for each row execute function private.forbid_certificate_record_mutation();

create trigger certificate_download_logs_immutable
  before update or delete on public.certificate_download_logs
  for each row execute function private.forbid_certificate_record_mutation();

create function private.guard_certificate_serial_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'certificate_serial_ledger entries cannot be deleted' using errcode = '55000';
  end if;
  if new.serial_no is distinct from old.serial_no
     or new.sequence_number is distinct from old.sequence_number
     or new.tenant_id is distinct from old.tenant_id then
    raise exception 'certificate_serial_ledger identity fields cannot be modified' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_certificate_serial_ledger() from public, anon, authenticated;

create trigger certificate_serial_ledger_guard
  before update or delete on public.certificate_serial_ledger
  for each row execute function private.guard_certificate_serial_ledger();

-- ---------------------------------------------------------------------------
-- Atomic RPC: seed default configurable certificate types (idempotent)
-- ---------------------------------------------------------------------------
create function public.seed_default_certificate_types(p_tenant_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  if p_tenant_id is null then
    raise exception 'tenant_id is required' using errcode = '22023';
  end if;

  insert into public.certificate_type_configs (
    tenant_id, code, label, category, prefix, requires_no_dues, required_clearances,
    requires_principal_approval, requires_maker_checker, allow_self_request, required_fields
  ) values
    (p_tenant_id, 'tc', 'Transfer Certificate', 'student', 'TC', true, array['fees','library','transport'], true, true, true, array['full_name','admission_no','class_label','academic_year','reason_for_leaving']),
    (p_tenant_id, 'slc', 'School Leaving Certificate', 'student', 'SLC', true, array['fees','library','transport'], true, true, true, array['full_name','admission_no','class_label','academic_year','reason_for_leaving']),
    (p_tenant_id, 'bonafide', 'Bonafide Certificate', 'student', 'BON', false, array[]::text[], true, true, true, array['full_name','admission_no','class_label','academic_year']),
    (p_tenant_id, 'character', 'Character Certificate', 'student', 'CHR', false, array[]::text[], true, true, true, array['full_name','admission_no','class_label','academic_year','conduct']),
    (p_tenant_id, 'conduct', 'Conduct Certificate', 'student', 'CND', false, array[]::text[], true, true, true, array['full_name','admission_no','class_label','academic_year','conduct']),
    (p_tenant_id, 'study', 'Study Certificate', 'student', 'STD', false, array[]::text[], true, true, true, array['full_name','admission_no','class_label','academic_year']),
    (p_tenant_id, 'migration', 'Migration Certificate', 'student', 'MIG', true, array['fees','library'], true, true, true, array['full_name','admission_no','class_label','academic_year']),
    (p_tenant_id, 'fee_paid', 'Fee Payment Certificate', 'financial', 'FEE', false, array[]::text[], true, true, true, array['full_name','admission_no','class_label','academic_year']),
    (p_tenant_id, 'tuition_statement', 'Tuition Fee Statement', 'financial', 'TFS', false, array[]::text[], true, true, true, array['full_name','admission_no','academic_year']),
    (p_tenant_id, 'tax_fee_certificate', 'Tax Purpose Fee Certificate', 'financial', 'TAX', false, array[]::text[], true, true, true, array['full_name','admission_no','academic_year']),
    (p_tenant_id, 'participation', 'Participation Certificate', 'achievement', 'PAR', false, array[]::text[], false, true, false, array['full_name','class_label','academic_year']),
    (p_tenant_id, 'merit', 'Merit Certificate', 'achievement', 'MRT', false, array[]::text[], true, true, false, array['full_name','class_label','academic_year']),
    (p_tenant_id, 'competition', 'Competition Certificate', 'achievement', 'CMP', false, array[]::text[], false, true, false, array['full_name','class_label','academic_year']),
    (p_tenant_id, 'sports', 'Sports Certificate', 'achievement', 'SPT', false, array[]::text[], false, true, false, array['full_name','class_label','academic_year']),
    (p_tenant_id, 'achievement', 'Achievement Certificate', 'achievement', 'ACH', false, array[]::text[], true, true, false, array['full_name','class_label','academic_year']),
    (p_tenant_id, 'staff_service', 'Staff Service Certificate', 'staff', 'SVC', false, array[]::text[], true, true, false, array['full_name','employee_code','academic_year']),
    (p_tenant_id, 'staff_experience', 'Staff Experience Certificate', 'staff', 'EXP', false, array[]::text[], true, true, false, array['full_name','employee_code','academic_year'])
  on conflict (tenant_id, code, campus_code) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.seed_default_certificate_types(uuid) from public, anon, authenticated;
grant execute on function public.seed_default_certificate_types(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Atomic concurrency-safe serial allocation v2 (policy-driven + auditable ledger)
-- ---------------------------------------------------------------------------
create function public.allocate_certificate_serial_v2(
  p_tenant_id      uuid,
  p_type_code      text,
  p_year           text,
  p_prefix         text,
  p_campus_code    text default '',
  p_request_id     uuid default null,
  p_certificate_id uuid default null,
  p_actor_user_id  uuid default null
) returns table (serial_no text, sequence_number integer, policy_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campus   text := coalesce(p_campus_code, '');
  v_prefix   text := upper(btrim(coalesce(p_prefix, p_type_code)));
  v_policy   public.certificate_serial_policies%rowtype;
  v_existing public.certificate_serial_ledger%rowtype;
  v_seq      integer;
  v_serial   text;
begin
  if p_tenant_id is null or length(btrim(coalesce(p_type_code, ''))) = 0 or length(btrim(coalesce(p_year, ''))) = 0 then
    raise exception 'tenant_id, type_code and academic_year_label are required' using errcode = '22023';
  end if;

  if p_certificate_id is not null then
    select * into v_existing from public.certificate_serial_ledger
     where tenant_id = p_tenant_id and certificate_id = p_certificate_id limit 1;
    if found then
      return query select v_existing.serial_no, v_existing.sequence_number, v_existing.policy_id;
      return;
    end if;
  end if;

  insert into public.certificate_serial_policies (tenant_id, scope_type, campus_code, type_code, academic_year_label, prefix, next_number)
  values (p_tenant_id, case when v_campus <> '' then 'campus' else 'certificate_type' end, v_campus, p_type_code, p_year, v_prefix, 1)
  on conflict (tenant_id, campus_code, type_code, academic_year_label) do nothing;

  select * into v_policy from public.certificate_serial_policies
   where tenant_id = p_tenant_id and campus_code = v_campus and type_code = p_type_code and academic_year_label = p_year
   for update;

  v_seq := v_policy.next_number;
  v_serial := v_policy.prefix
    || case when v_campus <> '' then v_policy.separator || upper(v_campus) else '' end
    || v_policy.separator || p_year
    || v_policy.separator || lpad(v_seq::text, v_policy.pad_width, '0')
    || case when length(v_policy.suffix) > 0 then v_policy.separator || v_policy.suffix else '' end;

  update public.certificate_serial_policies
     set next_number = v_seq + 1, updated_at = now()
   where id = v_policy.id;

  insert into public.certificate_serial_ledger (
    tenant_id, policy_id, request_id, certificate_id, type_code, campus_code,
    academic_year_label, sequence_number, serial_no, status, actor_user_id
  ) values (
    p_tenant_id, v_policy.id, p_request_id, p_certificate_id, p_type_code, v_campus,
    p_year, v_seq, v_serial, 'allocated', p_actor_user_id
  );

  return query select v_serial, v_seq, v_policy.id;
end;
$$;
revoke all on function public.allocate_certificate_serial_v2(uuid, text, text, text, text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.allocate_certificate_serial_v2(uuid, text, text, text, text, uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Public verification RPC v2 (SHA-256 token digest lookup, service_role only)
-- ---------------------------------------------------------------------------
create function public.verify_certificate_token_v2(p_token_digest text)
returns table (
  certificate_id       uuid,
  tenant_id            uuid,
  school_name          text,
  school_slug          text,
  type_code            text,
  category             text,
  serial_no            text,
  academic_year_label  text,
  is_duplicate_copy    boolean,
  verification_status  text,
  issued_at            timestamptz,
  revoked_at           timestamptz,
  expires_at           timestamptz,
  superseded_by_serial text,
  payload_sha256       text,
  canonical_snapshot   jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.tenant_id,
    t.name,
    t.slug,
    coalesce(s.type_code, c.certificate_type),
    coalesce(s.category, 'student'),
    coalesce(s.serial_no, c.serial_no),
    coalesce(s.academic_year_label, c.academic_year_label),
    coalesce(s.is_duplicate_copy, c.is_duplicate_copy),
    case
      when vt.verification_status = 'valid' and vt.expires_at is not null and vt.expires_at <= now() then 'expired'
      when vt.verification_status = 'valid' and c.status = 'revoked' then 'revoked'
      else vt.verification_status
    end as verification_status,
    coalesce(s.issued_at, c.issued_at),
    coalesce(vt.revoked_at, c.revoked_at),
    vt.expires_at,
    sup.serial_no as superseded_by_serial,
    coalesce(s.payload_sha256, c.payload_sha256),
    coalesce(s.canonical_snapshot, c.recipient_snapshot_json)
  from public.certificate_verification_tokens vt
  join public.issued_certificates c on c.tenant_id = vt.tenant_id and c.id = vt.certificate_id
  join public.tenants t on t.id = vt.tenant_id
  left join public.certificate_issued_snapshots s on s.tenant_id = c.tenant_id and s.certificate_id = c.id
  left join public.issued_certificates sup on sup.tenant_id = vt.tenant_id and sup.id = vt.superseded_by_certificate_id
  where vt.token_digest = p_token_digest
  limit 1;
$$;
revoke all on function public.verify_certificate_token_v2(text) from public, anon, authenticated;
grant execute on function public.verify_certificate_token_v2(text) to service_role;
