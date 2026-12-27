-- HQ school photo upload. The old HQ route handed out PUBLIC upload links and is retired (410). The DronaIQ team now uploads through
-- the same private asset lifecycle the school uses: nothing is public until the school's principal approves it. The team can verify and
-- read back only the files it uploaded itself, and can only declare that a photo shows students, never that it does not.

create function private.hq_can_edit_site(p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  -- Same roles as hq:site.edit (lib/authz/org.ts). platform_admins.role arrives with migration 061, hence to_jsonb.
  select public.is_platform_admin(p_actor) and exists (
    select 1 from public.platform_admins a where a.user_id = p_actor
      and coalesce(to_jsonb(a) ->> 'role', case when to_jsonb(a) ->> 'is_super' = 'true' then 'owner' else 'platform_admin' end)
          in ('owner', 'super_admin', 'platform_admin'))
$$;
revoke all on function private.hq_can_edit_site(uuid) from public, anon, authenticated;
grant execute on function private.hq_can_edit_site(uuid) to service_role;

create function private.hq_owns_upload(p_tenant uuid, p_actor uuid, p_asset uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hq_can_edit_site(p_actor)
     and exists (select 1 from public.site_assets s join public.tenants t on t.id = s.tenant_id
                  where s.id = p_asset and s.tenant_id = p_tenant and s.uploaded_by = p_actor and s.deleted_at is null and t.status <> 'suspended')
$$;
revoke all on function private.hq_owns_upload(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.hq_owns_upload(uuid, uuid, uuid) to service_role;

create or replace function public.site_asset_register(p_actor uuid, p_tenant uuid, p_category text, p_original_filename text, p_mime text, p_size bigint, p_storage_key text,
                                           p_contains_students boolean default false, p_alt_text text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_safe text; r public.site_assets; v_cap bigint; v_hq boolean := false;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then
    -- The DronaIQ team may add website images (nothing else) for a school that is not suspended.
    if not private.hq_can_edit_site(p_actor) or p_category not in ('gallery', 'event', 'page_image', 'banner') or coalesce(p_mime, '') not like 'image/%'
       or not exists (select 1 from public.tenants where id = p_tenant and status <> 'suspended') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    v_hq := true;
  end if;
  v_cap := case when p_mime in ('image/jpeg','image/png','image/webp','image/avif') then 8388608 when p_mime = 'application/pdf' then 15728640 when p_mime = 'video/mp4' then 104857600 else 0 end;
  if v_cap = 0 then raise exception 'file type not allowed' using errcode = '22023'; end if;
  if p_size is null or p_size <= 0 or p_size > v_cap then raise exception 'file size not allowed' using errcode = '22023'; end if;
  if p_category = 'private_document' and p_mime like 'video/%' then raise exception 'combination not allowed' using errcode = '22023'; end if;
  v_safe := left(trim(both '-' from regexp_replace(lower(coalesce(p_original_filename, 'file')), '[^a-z0-9._]+', '-', 'g')), 80);
  if v_safe = '' or v_safe ~ '^\.' then v_safe := 'file'; end if;
  insert into public.site_assets (tenant_id, category, storage_key, original_filename, safe_filename, mime_type, declared_size, contains_students, alt_text, uploaded_by)
  values (p_tenant, p_category, p_storage_key, left(p_original_filename, 200), v_safe, p_mime, p_size, coalesce(p_contains_students, false), left(p_alt_text, 300), p_actor)
  returning * into r;
  perform private.site_asset_hist(r, 'register', null, p_actor, null);
  if v_hq then perform private.audit(p_tenant, 'hq.site_asset_uploaded', 'site_asset', r.id::text, jsonb_build_object('category', p_category, 'mime', p_mime, 'size', p_size), p_actor, 'platform_admin'); end if;
  return r.id;
end $$;

create or replace function public.site_asset_complete(p_actor uuid, p_tenant uuid, p_asset uuid, p_ok boolean, p_size bigint, p_sha256 text, p_width integer, p_height integer, p_error text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_dup uuid; v_hq boolean := false;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then
    if not private.hq_owns_upload(p_tenant, p_actor, p_asset) then raise exception 'forbidden' using errcode = '42501'; end if;
    v_hq := true;
  end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.processing_status not in ('uploading', 'failed') then return jsonb_build_object('status', r.processing_status, 'duplicate_of', r.duplicate_of); end if;   -- idempotent
  if not p_ok or p_size is distinct from r.declared_size then
    update public.site_assets set processing_status = 'failed', processing_error = left(coalesce(p_error, 'size or content did not match what was declared'), 200), version = version + 1, updated_at = now() where id = r.id returning * into r;
    perform private.site_asset_hist(r, 'verify_failed', r.visibility, p_actor, r.processing_error);
    if v_hq then perform private.audit(p_tenant, 'hq.site_asset_rejected_file', 'site_asset', r.id::text, jsonb_build_object('error', r.processing_error), p_actor, 'platform_admin'); end if;
    return jsonb_build_object('status', 'failed');
  end if;
  select id into v_dup from public.site_assets where tenant_id = p_tenant and content_sha256 = p_sha256 and id <> r.id and deleted_at is null and visibility <> 'rejected' order by created_at limit 1;
  update public.site_assets set processing_status = 'verified', byte_size = p_size, content_sha256 = p_sha256, width = p_width, height = p_height, duplicate_of = v_dup,
         scan_status = case when scan_status = 'not_scanned' then 'pending' else scan_status end, version = version + 1, updated_at = now()
   where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'verified', r.visibility, p_actor, null);
  if v_hq then perform private.audit(p_tenant, 'hq.site_asset_verified', 'site_asset', r.id::text, jsonb_build_object('size', p_size), p_actor, 'platform_admin'); end if;
  return jsonb_build_object('status', 'verified', 'duplicate_of', v_dup);
end $$;

create or replace function public.site_asset_get(p_actor uuid, p_tenant uuid, p_asset uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.site_assets;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) and not private.hq_owns_upload(p_tenant, p_actor, p_asset) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant and deleted_at is null;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('id', r.id, 'category', r.category, 'storage_key', r.storage_key, 'mime_type', r.mime_type, 'declared_size', r.declared_size, 'byte_size', r.byte_size,
    'width', r.width, 'height', r.height, 'alt_text', r.alt_text, 'caption', r.caption, 'visibility', r.visibility, 'processing_status', r.processing_status, 'processing_error', r.processing_error,
    'scan_status', r.scan_status, 'contains_students', r.contains_students, 'consent_state', r.consent_state, 'public_ready', r.public_ready_at is not null, 'duplicate_of', r.duplicate_of,
    'replaced_by', r.replaced_by, 'created_at', r.created_at, 'version', r.version);
end $$;

create or replace function public.site_asset_declare_students(p_actor uuid, p_tenant uuid, p_asset uuid, p_contains boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) and not (p_contains is true and private.hq_owns_upload(p_tenant, p_actor, p_asset)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_contains is null then raise exception 'a yes or no is needed' using errcode = '22023'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant and deleted_at is null for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.contains_students = p_contains then return; end if;
  if r.visibility = 'approved_public' then raise exception 'withdraw the asset before changing this' using errcode = '55000'; end if;
  if not p_contains and not private.site_can_approve(p_tenant, p_actor) then raise exception 'only a principal can confirm that no students are shown' using errcode = '42501'; end if;
  update public.site_assets
     set contains_students = p_contains,
         consent_state = case when p_contains and consent_state = 'not_required' then 'missing' when not p_contains and consent_state in ('missing', 'source_unavailable') then 'not_required' else consent_state end,
         version = version + 1, updated_at = now()
   where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'declare_students', r.visibility, p_actor, case when p_contains then 'students shown' else 'no students (principal)' end);
end $$;

-- A look at a private file the team uploaded: returns its key and records who looked.
create function public.hq_asset_read(p_actor uuid, p_tenant uuid, p_asset uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_key text;
begin
  if not private.hq_owns_upload(p_tenant, p_actor, p_asset) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  select storage_key into v_key from public.site_assets where tenant_id = p_tenant and id = p_asset;
  perform private.audit(p_tenant, 'hq.site_asset_viewed', 'site_asset', p_asset::text, '{}'::jsonb, p_actor, 'platform_admin');
  return v_key;
end $$;
revoke all on function public.hq_asset_read(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_asset_read(uuid, uuid, uuid) to service_role;
