-- DronaIQ 065 / Module 1 slice 2A.1: security hardening. Additive; replaces one function created by the unapplied migration 064.
-- Undo: drop function public.site_bind_certificate_issuer(uuid, text); drop the index and the column below; recreate the 064 version
-- of public.site_public_disclosures (same body without self_attested).

-- 1. The public disclosure projection also carries `self_attested`, so the existing disclosure page can render from it alone and
--    never has to read cbse_disclosures (whose is_public flag defaults to true and says nothing about approval).
drop function public.site_public_disclosures(uuid);
create function public.site_public_disclosures(p_tenant uuid)
returns table (section text, item_key text, label text, value text, issued_on date, expiry_date timestamptz, display_order integer, document_url text, self_attested boolean, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.section::text, d.item_key, d.label, d.value, d.issued_on, d.expiry_date, d.display_order,
         case when p.document_public and d.document_url ~ '^https://' then d.document_url end, d.self_attested, d.updated_at
    from public.site_disclosure_publications p join public.cbse_disclosures d on d.id = p.disclosure_id and d.tenant_id = p.tenant_id
   where p.tenant_id = p_tenant and p.state = 'approved' and d.is_public
     and p.source_hash = private.site_disclosure_hash(d.id)
     and (d.expiry_date is null or d.expiry_date > now())
   order by d.section, d.display_order, d.item_key limit 500
$$;
revoke all on function public.site_public_disclosures(uuid) from public, anon, authenticated;
grant execute on function public.site_public_disclosures(uuid) to service_role;

-- 2. Certificate issuer binding. The opaque public issuer reference is issued by Module 25 and bound to a school by the platform,
--    never typed in by the school itself. Until it is bound (or Module 25 does not return it) every public check fails closed.
alter table public.site_publication_settings add column certificate_issuer_ref text;
alter table public.site_publication_settings add constraint site_pub_settings_issuer_format check (certificate_issuer_ref is null or certificate_issuer_ref ~ '^[A-Za-z0-9_-]{16,64}$');
create unique index site_pub_settings_issuer_unique on public.site_publication_settings (certificate_issuer_ref) where certificate_issuer_ref is not null;

create function public.site_bind_certificate_issuer(p_tenant uuid, p_issuer_ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenants where id = p_tenant) then raise exception 'school not found' using errcode = 'P0404'; end if;
  perform private.site_settings(p_tenant);
  update public.site_publication_settings set certificate_issuer_ref = p_issuer_ref, updated_at = now() where tenant_id = p_tenant;
  perform private.audit(p_tenant, 'site.certificate_issuer_bound', 'site_settings', p_tenant::text, jsonb_build_object('bound', p_issuer_ref is not null), null, 'platform');
end $$;
revoke all on function public.site_bind_certificate_issuer(uuid, text) from public, anon, authenticated;
grant execute on function public.site_bind_certificate_issuer(uuid, text) to service_role;
