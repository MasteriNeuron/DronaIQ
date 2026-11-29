-- DronaIQ Phase 2 / 006 — Verified custom domains, final theme ids, site-editor helper.

-- A custom domain only routes traffic once ownership has been verified (DNS TXT/CNAME check by the server).
alter table public.tenants add column custom_domain_verified_at timestamptz;
alter table public.tenants add constraint tenants_domain_verified_needs_domain
  check (custom_domain_verified_at is null or custom_domain is not null);

-- Align the theme enum with the five production presets (styles/themes.css).
alter type public.theme_id rename value 'heritage_ivory'   to 'evergreen-heritage';
alter type public.theme_id rename value 'royal_navy'       to 'royal-oxford';
alter type public.theme_id rename value 'emerald_crest'    to 'gurukul-terracotta';
alter type public.theme_id rename value 'midnight_gold'    to 'linear-slate';
alter type public.theme_id rename value 'crimson_scholar'  to 'scholar-burgundy';

create function private.is_site_editor(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_tenant_member(
    p_tenant_id,
    array['super_admin','principal','admin_staff']::public.membership_role[]
  );
$$;
revoke all on function private.is_site_editor(uuid) from public, anon;
grant execute on function private.is_site_editor(uuid) to authenticated, service_role;
