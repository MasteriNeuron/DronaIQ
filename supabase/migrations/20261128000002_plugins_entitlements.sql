-- DronaIQ Phase 1 / 002 — Plugin registry & per-tenant entitlements.

create type public.plan_tier as enum ('trial', 'starter', 'pro', 'enterprise');

create table public.plugin_catalog (
  key         text primary key,
  name        text not null,
  description text not null default '',
  metered     boolean not null default false,
  created_at  timestamptz not null default now(),
  constraint plugin_catalog_key_format check (key ~ '^[a-z][a-z0-9_]{1,62}$')
);

insert into public.plugin_catalog (key, name, description, metered) values
  ('website_core',     'Website Core',          'Tenant website factory: themes, pages, brand config', false),
  ('cbse_disclosure',  'CBSE Mandatory Disclosure', 'Public disclosure pages and document tracking',    false),
  ('dpdp_vault',       'DPDP Vault',            'Consent, data-principal requests and audit vault',     false),
  ('fee_recovery',     'Fee Recovery',          'Fee reminders, collections and reconciliation',        false),
  ('whatsapp_hub',     'WhatsApp Hub',          'Metered WhatsApp messaging',                           true),
  ('principal_pulse',  'Principal Pulse',       'Executive dashboard and daily digest',                 false),
  ('admission_crm',    'Admission CRM',         'Lead capture and admission pipeline',                  false),
  ('attendance_adms',  'Attendance (ADMS)',     'Biometric/ADMS device attendance ingestion',           false),
  ('parent_ai',        'Parent AI',             'Metered parent-facing voice/chat assistant',           true);

create table public.tenant_entitlements (
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  plugin_key  text not null references public.plugin_catalog(key),
  enabled     boolean not null default false,
  plan_tier   public.plan_tier not null default 'trial',
  config      jsonb not null default '{}'::jsonb,
  valid_until timestamptz,
  created_at  timestamptz not null default now(),
  primary key (tenant_id, plugin_key),
  constraint tenant_entitlements_config_object check (jsonb_typeof(config) = 'object')
);

alter table public.plugin_catalog       enable row level security;
alter table public.plugin_catalog       force  row level security;
alter table public.tenant_entitlements  enable row level security;
alter table public.tenant_entitlements  force  row level security;

revoke all on public.plugin_catalog, public.tenant_entitlements from public, anon, authenticated;
grant select on public.plugin_catalog, public.tenant_entitlements to authenticated;
grant select, insert, update, delete on public.plugin_catalog, public.tenant_entitlements to service_role;

create policy plugin_catalog_select_authenticated on public.plugin_catalog
  for select to authenticated using (true);

create policy tenant_entitlements_select_member on public.tenant_entitlements
  for select to authenticated
  using (private.is_tenant_member(tenant_id));
