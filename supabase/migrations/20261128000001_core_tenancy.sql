-- DronaIQ Phase 1 / 001 — Core tenancy: tenants, memberships, RLS helper.
-- Zero-trust: clients get SELECT-only access through RLS; every write goes
-- through the server (service_role) or a SECURITY DEFINER RPC.

-- ---------------------------------------------------------------------------
-- Privilege baseline: nothing is granted by default.
-- ---------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Internal schema for helpers; never exposed through the Data API.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.institution_type  as enum ('k12_school', 'college');
create type public.education_board    as enum ('CBSE', 'ICSE', 'STATE', 'IB');
create type public.tenant_status      as enum ('trial', 'active', 'suspended');
create type public.theme_id           as enum (
  'heritage_ivory', 'royal_navy', 'emerald_crest', 'crimson_scholar', 'midnight_gold'
);
create type public.membership_role    as enum (
  'super_admin', 'trustee', 'principal', 'admin_staff', 'teacher', 'parent'
);
create type public.membership_status  as enum ('invited', 'active', 'suspended');

-- ---------------------------------------------------------------------------
-- tenants (root of the tenancy tree; its own id IS the tenant id)
-- ---------------------------------------------------------------------------
create table public.tenants (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null,
  custom_domain    text,
  institution_type public.institution_type not null default 'k12_school',
  board            public.education_board  not null,
  name             text not null,
  city             text,
  state            text,
  student_band     text,
  status           public.tenant_status not null default 'trial',
  theme_id         public.theme_id not null default 'heritage_ivory',
  brand_config     jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  constraint tenants_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  constraint tenants_custom_domain_lower check (custom_domain is null or custom_domain = lower(custom_domain)),
  constraint tenants_name_not_blank check (length(btrim(name)) > 0),
  constraint tenants_brand_config_object check (jsonb_typeof(brand_config) = 'object')
);
create unique index tenants_slug_key          on public.tenants (slug);
create unique index tenants_custom_domain_key on public.tenants (custom_domain) where custom_domain is not null;

-- ---------------------------------------------------------------------------
-- tenant_memberships
-- ---------------------------------------------------------------------------
create table public.tenant_memberships (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.membership_role   not null,
  status     public.membership_status not null default 'invited',
  created_at timestamptz not null default now(),
  constraint tenant_memberships_unique unique (tenant_id, user_id)
);
create index tenant_memberships_tenant_role_idx on public.tenant_memberships (tenant_id, role, status);
create index tenant_memberships_user_idx        on public.tenant_memberships (user_id, status);

-- ---------------------------------------------------------------------------
-- RLS helper. SECURITY DEFINER + empty search_path; every reference is
-- schema-qualified. It only reads the CALLER'S OWN membership rows, so it never
-- recurses into a policy that calls it, even with FORCE ROW LEVEL SECURITY.
-- ---------------------------------------------------------------------------
create function private.is_tenant_member(
  p_tenant_id uuid,
  p_roles     public.membership_role[] default null
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenant_memberships m
    where m.tenant_id = p_tenant_id
      and m.user_id   = (select auth.uid())
      and m.status    = 'active'
      and (p_roles is null or m.role = any (p_roles))
  );
$$;
revoke all on function private.is_tenant_member(uuid, public.membership_role[]) from public, anon;
grant execute on function private.is_tenant_member(uuid, public.membership_role[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS + privileges
-- ---------------------------------------------------------------------------
alter table public.tenants            enable row level security;
alter table public.tenants            force  row level security;
alter table public.tenant_memberships enable row level security;
alter table public.tenant_memberships force  row level security;

revoke all on public.tenants, public.tenant_memberships from public, anon, authenticated;
grant select on public.tenants, public.tenant_memberships to authenticated;
grant select, insert, update, delete on public.tenants, public.tenant_memberships to service_role;

create policy tenants_select_member on public.tenants
  for select to authenticated
  using (private.is_tenant_member(id));

-- A user sees only their own membership rows. Tenant-wide staff directories are
-- served by the server (service_role) after an explicit role check.
create policy tenant_memberships_select_own on public.tenant_memberships
  for select to authenticated
  using (user_id = (select auth.uid()));
