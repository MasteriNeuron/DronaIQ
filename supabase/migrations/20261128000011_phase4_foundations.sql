-- DronaIQ Phase 4 / 011 — Shared foundations: plugin gate in SQL, audit helper, minimal ERP core (students, attendance).

-- Marketplace availability (what DronaIQ offers) is separate from school activation (tenant_entitlements)
-- and from event preferences (notification_preferences, migration 012).
alter table public.plugin_catalog
  add column marketplace_status text not null default 'available'
  constraint plugin_catalog_marketplace_status check (marketplace_status in ('available', 'beta', 'coming_soon', 'hidden'));
update public.plugin_catalog set marketplace_status = 'coming_soon' where key = 'attendance_adms';
update public.plugin_catalog set name = 'WhatsApp Automation Hub', description = 'Optional WhatsApp integration on the school''s own WABA; metered, prepaid wallet' where key = 'whatsapp_hub';
update public.plugin_catalog set name = 'Fee Recovery Intelligence', description = 'Fee structures, invoices, UPI QR/AutoPay collections, FIFO allocation, overdue events' where key = 'fee_recovery';
update public.plugin_catalog set name = 'Principal Command Centre & Pulse', description = 'Exception-only executive views and a 5-line daily digest' where key = 'principal_pulse';
update public.plugin_catalog set name = 'DPDP Consent & Compliance Vault', description = 'Rule 10 parental consent ledger, erasure workflow, APAAR refusals, breach log (bundled in base)' where key = 'dpdp_vault';
update public.plugin_catalog set name = 'Admission CRM Pro' where key = 'admission_crm';

-- ---------------------------------------------------------------------------
-- Plugin gate inside the database (defence in depth behind requirePlugin() in the app).
-- SQLSTATE P0403 = plugin not entitled.
-- ---------------------------------------------------------------------------
create function private.plugin_active(p_tenant_id uuid, p_plugin text, p_now timestamptz default now())
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.tenants t
    join public.tenant_entitlements e on e.tenant_id = t.id
    where t.id = p_tenant_id and t.status <> 'suspended'
      and e.plugin_key = p_plugin and e.enabled
      and (e.valid_until is null or e.valid_until > p_now)
  );
$$;
revoke all on function private.plugin_active(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function private.plugin_active(uuid, text, timestamptz) to service_role;

create function private.require_plugin(p_tenant_id uuid, p_plugin text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.plugin_active(p_tenant_id, p_plugin) then
    raise exception 'plugin not entitled: %', p_plugin using errcode = 'P0403';
  end if;
end $$;
revoke all on function private.require_plugin(uuid, text) from public, anon, authenticated;
grant execute on function private.require_plugin(uuid, text) to service_role;

-- Every state-changing Phase 4 RPC writes its own DPDP audit row, in the same transaction.
create function private.audit(
  p_tenant_id uuid, p_action text, p_resource_type text, p_resource_id text,
  p_metadata jsonb default '{}'::jsonb, p_actor uuid default null, p_actor_role text default 'system'
) returns void
language sql security definer set search_path = ''
as $$
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor, p_actor_role, p_action, p_resource_type, p_resource_id, coalesce(p_metadata, '{}'::jsonb));
$$;
revoke all on function private.audit(uuid, text, text, text, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function private.audit(uuid, text, text, text, jsonb, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Minimal ERP core that Phase 4 plugins hang off. Later ERP phases extend these tables.
-- ---------------------------------------------------------------------------
create type public.student_status as enum ('active', 'alumni', 'left');

create table public.students (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  admission_no     text not null,
  full_name        text not null,
  class_label      text not null,
  section          text,
  dob              date,
  guardian_name    text,
  guardian_phone   text,
  sibling_group_id uuid,
  status           public.student_status not null default 'active',
  left_on          date,
  retention_until  date,
  erased_at        timestamptz,
  created_at       timestamptz not null default now(),
  constraint students_admission_unique unique (tenant_id, admission_no),
  constraint students_tenant_id_id unique (tenant_id, id),
  constraint students_phone_format check (guardian_phone is null or guardian_phone ~ '^\+91[6-9][0-9]{9}$'),
  constraint students_name_not_blank check (length(btrim(full_name)) > 0)
);
create index students_tenant_class_idx   on public.students (tenant_id, class_label, status);
create index students_tenant_sibling_idx on public.students (tenant_id, sibling_group_id) where sibling_group_id is not null;

create type public.attendance_status as enum ('present', 'absent', 'late', 'leave');

create table public.attendance_daily (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null,
  day        date not null,
  status     public.attendance_status not null,
  source     text not null default 'manual',
  created_at timestamptz not null default now(),
  primary key (tenant_id, student_id, day),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);

alter table public.students         enable row level security;
alter table public.students         force  row level security;
alter table public.attendance_daily enable row level security;
alter table public.attendance_daily force  row level security;
revoke all on public.students, public.attendance_daily from public, anon, authenticated;
grant select on public.students, public.attendance_daily to authenticated;
grant select, insert, update, delete on public.students, public.attendance_daily to service_role;

create policy students_select_staff on public.students
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff','teacher']::public.membership_role[]));
create policy attendance_select_staff on public.attendance_daily
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff','teacher']::public.membership_role[]));
