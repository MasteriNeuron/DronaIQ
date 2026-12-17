-- DronaIQ 058: a school uploads its own logo (staff console → Website content → School logo). It shows on the school's
-- sign-in pages, the student details form and the website header. Stored as brand_config.logo (a key under the
-- school's own public folder). Same caller rule as migration 057; one audit row per change.

create or replace function public.school_set_logo(p_actor uuid, p_tenant_id uuid, p_key text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key is not null and (length(p_key) > 300 or not starts_with(p_key, 'tenants/' || p_tenant_id::text || '/public/') or p_key ~ '(^|/)\.\.(/|$)' or p_key ~ '//')
    then raise exception 'bad key' using errcode = '22023'; end if;
  update public.tenants
     set brand_config = case when p_key is null then coalesce(brand_config, '{}'::jsonb) - 'logo'
                             else jsonb_set(coalesce(brand_config, '{}'::jsonb), '{logo}', to_jsonb(p_key)) end
   where id = p_tenant_id;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'school.logo_set', 'tenant', p_tenant_id::text, jsonb_build_object('cleared', p_key is null), p_actor, 'school_admin');
end $$;

revoke all on function public.school_set_logo(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.school_set_logo(uuid, uuid, text) to service_role;
