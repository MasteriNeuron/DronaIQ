-- DronaIQ Phase 2 / 007 — Tenant website: pages and blocks (pure configuration, zero per-school code).

create type public.site_page_status as enum ('draft', 'published');

create table public.site_pages (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  slug       text not null,
  title      text not null,
  seo        jsonb not null default '{}'::jsonb,
  status     public.site_page_status not null default 'draft',
  show_in_nav boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_pages_slug_format check (slug = '' or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$'),
  constraint site_pages_seo_object check (jsonb_typeof(seo) = 'object'),
  constraint site_pages_tenant_slug_unique unique (tenant_id, slug),
  -- Lets site_blocks reference (tenant_id, id) so a block can never point at another tenant's page.
  constraint site_pages_tenant_id_id_unique unique (tenant_id, id)
);
create index site_pages_tenant_status_idx on public.site_pages (tenant_id, status, sort_order);

create table public.site_blocks (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  -- NULL page_id = site-wide block (header / footer).
  page_id    uuid,
  block_type text not null,
  variant    text,
  position   integer not null default 0,
  enabled    boolean not null default true,
  content    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_blocks_type_known check (block_type in (
    'header', 'hero', 'principal_desk', 'academics', 'notice_board',
    'cbse_disclosure', 'admissions', 'faculty', 'gallery', 'footer')),
  constraint site_blocks_content_object check (jsonb_typeof(content) = 'object'),
  constraint site_blocks_page_fk foreign key (tenant_id, page_id)
    references public.site_pages (tenant_id, id) on delete cascade
);
create index site_blocks_tenant_page_idx on public.site_blocks (tenant_id, page_id, position);
-- At most one site-wide block per type per tenant.
create unique index site_blocks_global_unique on public.site_blocks (tenant_id, block_type) where page_id is null;

alter table public.site_pages  enable row level security;
alter table public.site_pages  force  row level security;
alter table public.site_blocks enable row level security;
alter table public.site_blocks force  row level security;

revoke all on public.site_pages, public.site_blocks from public, anon, authenticated;
grant select on public.site_pages, public.site_blocks to authenticated;
grant select, insert, update, delete on public.site_pages, public.site_blocks to service_role;

-- Staff see drafts too. Published content reaches visitors only through the server (service_role),
-- which filters by the tenant resolved from the Host header: anon never touches these tables.
create policy site_pages_select_editors on public.site_pages
  for select to authenticated using (private.is_site_editor(tenant_id));
create policy site_blocks_select_editors on public.site_blocks
  for select to authenticated using (private.is_site_editor(tenant_id));
