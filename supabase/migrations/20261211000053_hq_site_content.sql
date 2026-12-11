-- DronaIQ 053: the DronaIQ team fills in a school's website (every section's text and the photo library) from Founder
-- HQ while setting the school up. Only the server calls these, after its own platform-admin check; each function checks
-- again, writes one audit row and touches only the given school. The server validates each block's content against
-- lib/site/blocks.ts before calling.

-- Save one section of a school's home page (or a site-wide block: header, footer). Creates it if the page has none.
create or replace function public.hq_set_site_block(p_actor uuid, p_tenant_id uuid, p_block_type text, p_content jsonb, p_enabled boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_page uuid;
  v_id uuid;
  v_global boolean := p_block_type in ('header', 'footer');
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_block_type not in ('header', 'hero', 'principal_desk', 'academics', 'notice_board', 'cbse_disclosure', 'admissions', 'faculty', 'gallery', 'footer')
    then raise exception 'unknown block type' using errcode = '22023'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then raise exception 'content must be an object' using errcode = '22023'; end if;
  if pg_column_size(p_content) > 200000 then raise exception 'content too large' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  if not v_global then
    select id into v_page from public.site_pages where tenant_id = p_tenant_id and slug = '' limit 1;
    if v_page is null then raise exception 'home page not found' using errcode = 'P0404'; end if;
  end if;
  select id into v_id from public.site_blocks
   where tenant_id = p_tenant_id and block_type = p_block_type and page_id is not distinct from v_page
   order by position limit 1;
  if v_id is null then
    insert into public.site_blocks (tenant_id, page_id, block_type, position, enabled, content)
    values (p_tenant_id, v_page, p_block_type,
            coalesce((select max(position) + 1 from public.site_blocks where tenant_id = p_tenant_id and page_id is not distinct from v_page), 0),
            coalesce(p_enabled, true), p_content)
    returning id into v_id;
  else
    update public.site_blocks set content = p_content, enabled = coalesce(p_enabled, enabled), updated_at = now() where id = v_id;
  end if;
  perform private.audit(p_tenant_id, 'hq.site_block_set', 'site_block', v_id::text, jsonb_build_object('type', p_block_type, 'enabled', p_enabled), p_actor, 'platform_admin');
  return v_id;
end $$;

-- Add a photo the team uploaded to the school's public folder. A photo showing students is public only with consent.
create or replace function public.hq_add_media(p_actor uuid, p_tenant_id uuid, p_key text, p_album text, p_caption text, p_alt text,
  p_contains_students boolean, p_consent boolean, p_public boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key is null or not starts_with(p_key, 'tenants/' || p_tenant_id::text || '/public/') or p_key ~ '(^|/)\.\.(/|$)'
    then raise exception 'bad key' using errcode = '22023'; end if;
  if length(coalesce(p_album, '')) > 40 or length(coalesce(p_caption, '')) > 120 or length(coalesce(p_alt, '')) > 200
    then raise exception 'text too long' using errcode = '22023'; end if;
  insert into public.campus_media (tenant_id, storage_key, kind, album, caption, alt_text, contains_students,
    parental_consent_verified, consent_verified_by, consent_verified_at, is_public, sort_order)
  values (p_tenant_id, p_key, 'image', nullif(btrim(p_album), ''), nullif(btrim(p_caption), ''), coalesce(btrim(p_alt), ''),
    coalesce(p_contains_students, true), coalesce(p_consent, false),
    case when p_consent then p_actor end, case when p_consent then now() end,
    coalesce(p_public, false) and (not coalesce(p_contains_students, true) or coalesce(p_consent, false)),
    coalesce((select max(sort_order) + 1 from public.campus_media where tenant_id = p_tenant_id), 0))
  returning id into v_id;
  perform private.audit(p_tenant_id, 'hq.media_add', 'campus_media', v_id::text, jsonb_build_object('album', p_album, 'public', p_public), p_actor, 'platform_admin');
  return v_id;
end $$;

-- Change a photo's album, caption, alt text, consent or visibility.
create or replace function public.hq_update_media(p_actor uuid, p_tenant_id uuid, p_id uuid, p_album text, p_caption text, p_alt text,
  p_contains_students boolean, p_consent boolean, p_public boolean, p_sort integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(coalesce(p_album, '')) > 40 or length(coalesce(p_caption, '')) > 120 or length(coalesce(p_alt, '')) > 200
    then raise exception 'text too long' using errcode = '22023'; end if;
  update public.campus_media set
    album = nullif(btrim(p_album), ''), caption = nullif(btrim(p_caption), ''), alt_text = coalesce(btrim(p_alt), ''),
    contains_students = coalesce(p_contains_students, true),
    parental_consent_verified = coalesce(p_consent, false),
    consent_verified_by = case when p_consent then coalesce(consent_verified_by, p_actor) end,
    consent_verified_at = case when p_consent then coalesce(consent_verified_at, now()) end,
    is_public = coalesce(p_public, false) and (not coalesce(p_contains_students, true) or coalesce(p_consent, false)),
    sort_order = coalesce(p_sort, sort_order)
  where id = p_id and tenant_id = p_tenant_id;
  if not found then raise exception 'media not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'hq.media_update', 'campus_media', p_id::text, jsonb_build_object('album', p_album, 'public', p_public), p_actor, 'platform_admin');
end $$;

-- Remove a photo from the school's library (the stored file is left for the storage lifecycle rule).
create or replace function public.hq_delete_media(p_actor uuid, p_tenant_id uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.campus_media where id = p_id and tenant_id = p_tenant_id;
  if not found then raise exception 'media not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'hq.media_delete', 'campus_media', p_id::text, '{}'::jsonb, p_actor, 'platform_admin');
end $$;

revoke all on function public.hq_set_site_block(uuid, uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.hq_set_site_block(uuid, uuid, text, jsonb, boolean) to service_role;
revoke all on function public.hq_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.hq_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean) to service_role;
revoke all on function public.hq_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer) from public, anon, authenticated;
grant execute on function public.hq_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer) to service_role;
revoke all on function public.hq_delete_media(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_delete_media(uuid, uuid, uuid) to service_role;
