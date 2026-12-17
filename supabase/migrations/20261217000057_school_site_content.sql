-- DronaIQ 057: the school edits its own website from the staff console (owner's request, 17 Dec 2026): every section's
-- text, the photo library, and fonts and text size. Same rules as the DronaIQ team's functions in migration 053, but the
-- caller must be an ACTIVE principal, office staff or school super admin of THIS school. The server checks the role
-- and validates each block against lib/site/blocks.ts first; each function checks again and writes one audit row.
-- Also adds `fsz` (text size: s, m, l, xl) to the design keys a school may save.

create or replace function private.can_edit_school_site(p_tenant_id uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_memberships m
                  where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active'
                    and m.role::text in ('principal', 'admin_staff', 'super_admin'))
$$;
revoke all on function private.can_edit_school_site(uuid, uuid) from public, anon, authenticated;

create or replace function public.school_set_site_block(p_actor uuid, p_tenant_id uuid, p_block_type text, p_content jsonb, p_enabled boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_page uuid;
  v_id uuid;
  v_global boolean := p_block_type in ('header', 'footer');
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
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
  perform private.audit(p_tenant_id, 'school.site_block_set', 'site_block', v_id::text, jsonb_build_object('type', p_block_type, 'enabled', p_enabled), p_actor, 'school_admin');
  return v_id;
end $$;

create or replace function public.school_add_media(p_actor uuid, p_tenant_id uuid, p_key text, p_album text, p_caption text, p_alt text,
  p_contains_students boolean, p_consent boolean, p_public boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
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
  perform private.audit(p_tenant_id, 'school.media_add', 'campus_media', v_id::text, jsonb_build_object('album', p_album, 'public', p_public), p_actor, 'school_admin');
  return v_id;
end $$;

create or replace function public.school_update_media(p_actor uuid, p_tenant_id uuid, p_id uuid, p_album text, p_caption text, p_alt text,
  p_contains_students boolean, p_consent boolean, p_public boolean, p_sort integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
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
  perform private.audit(p_tenant_id, 'school.media_update', 'campus_media', p_id::text, jsonb_build_object('album', p_album, 'public', p_public), p_actor, 'school_admin');
end $$;

create or replace function public.school_delete_media(p_actor uuid, p_tenant_id uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.campus_media where id = p_id and tenant_id = p_tenant_id;
  if not found then raise exception 'media not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'school.media_delete', 'campus_media', p_id::text, '{}'::jsonb, p_actor, 'school_admin');
end $$;

revoke all on function public.school_set_site_block(uuid, uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.school_set_site_block(uuid, uuid, text, jsonb, boolean) to service_role;
revoke all on function public.school_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.school_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean) to service_role;
revoke all on function public.school_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer) from public, anon, authenticated;
grant execute on function public.school_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer) to service_role;
revoke all on function public.school_delete_media(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.school_delete_media(uuid, uuid, uuid) to service_role;


create or replace function public.school_set_site_design(p_actor uuid, p_tenant_id uuid, p_design jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  k text;
  v jsonb;
  allowed constant text[] := array['layout', 'palette', 'hero', 'nav', 'button', 'nums', 'why', 'fac', 'adm', 'events', 'clubs', 'faq', 'tour', 'accr', 'news', 'contact', 'foot', 'desk', 'acad', 'notice', 'admf', 'facu', 'gal', 'topbar', 'mv', 'achv', 'lks', 'lkb', 'lka', 'lkh', 'lkt', 'acc', 'fsz'];
  clean jsonb := '{}'::jsonb;
  cleared text[] := '{}';
begin
  if not exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active' and m.role::text in ('principal', 'admin_staff', 'super_admin')
  ) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_design is null or jsonb_typeof(p_design) <> 'object' then raise exception 'design must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(p_design) loop
    if not (k = any (allowed)) then raise exception 'unknown design key %', k using errcode = '22023'; end if;
    if v = 'null'::jsonb or v = '""'::jsonb then cleared := cleared || k;
    elsif jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[A-Za-z0-9-]{1,40}$' then raise exception 'bad value for %', k using errcode = '22023';
    else clean := clean || jsonb_build_object(k, v);
    end if;
  end loop;
  update public.tenants
     set brand_config = jsonb_set(coalesce(brand_config, '{}'::jsonb), '{design}',
                                  ((coalesce(brand_config -> 'design', '{}'::jsonb)) - cleared) || clean)
   where id = p_tenant_id;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'site.design_set', 'tenant', p_tenant_id::text, jsonb_build_object('set', clean, 'cleared', to_jsonb(cleared)), p_actor, 'school_admin');
end $$;
