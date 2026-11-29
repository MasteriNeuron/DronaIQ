-- DronaIQ Phase 2 / 009 — DPDP-safe campus media. The database itself refuses to publish
-- student-identifying media without verified parental consent.

create type public.media_kind as enum ('image', 'video');

create table public.campus_media (
  id                        uuid primary key default gen_random_uuid(),
  tenant_id                 uuid not null references public.tenants(id) on delete cascade,
  storage_key               text not null,
  kind                      public.media_kind not null default 'image',
  album                     text,
  caption                   text,
  alt_text                  text not null default '',
  -- Safe default: assume students are identifiable until a human says otherwise.
  contains_students         boolean not null default true,
  parental_consent_verified boolean not null default false,
  consent_verified_by       uuid,
  consent_verified_at       timestamptz,
  is_public                 boolean not null default false,
  sort_order                integer not null default 0,
  created_at                timestamptz not null default now(),
  -- Objects live under the tenant's own prefix; a row cannot point at another tenant's files.
  constraint campus_media_key_scoped check (starts_with(storage_key, 'tenants/' || tenant_id::text || '/')),
  constraint campus_media_key_no_traversal check (storage_key !~ '(^|/)\.\.(/|$)'),
  constraint campus_media_consent_audited check (not parental_consent_verified or consent_verified_at is not null),
  -- DPDP Act: no public student imagery without verifiable parental consent.
  constraint campus_media_public_requires_consent check (
    not is_public or not contains_students or parental_consent_verified)
);
create index campus_media_tenant_public_idx on public.campus_media (tenant_id, is_public, album, sort_order);

alter table public.campus_media enable row level security;
alter table public.campus_media force  row level security;
revoke all on public.campus_media from public, anon, authenticated;
grant select on public.campus_media to authenticated;
grant select, insert, update, delete on public.campus_media to service_role;

create policy campus_media_select_editors on public.campus_media
  for select to authenticated using (private.is_site_editor(tenant_id));
