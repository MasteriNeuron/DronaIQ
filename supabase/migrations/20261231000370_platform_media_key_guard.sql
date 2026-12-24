-- Platform assurance: /api/media/read-url signs private keys of a school for office staff, but a Module 25 file must only be opened through Module 25
-- (per-document decision, 60-second links for restricted files, access log). Its key is visible inside every signed link, so the route asks here first.
-- Returns only true or false. The server role has no direct access to document_versions, and keeps none.
-- Recovery: drop function public.docs_storage_key_managed_v1(uuid, text). The route then answers 503 and signs nothing.
create or replace function public.docs_storage_key_managed_v1(p_tenant_id uuid, p_storage_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.document_versions v where v.tenant_id = p_tenant_id and v.storage_key = p_storage_key);
$$;
revoke all on function public.docs_storage_key_managed_v1(uuid, text) from public, anon, authenticated;
grant execute on function public.docs_storage_key_managed_v1(uuid, text) to service_role;
