-- Module 1, Slice 2B.1: close the legacy media publication bypass.
--
-- Before this migration a site editor could publish a gallery photo through campus_media without the asset lifecycle of migration 066:
-- the four upload routes wrote straight into the public folder (the object is world readable at once), and school_add_media /
-- school_update_media / hq_add_media / hq_update_media accepted the caller's own claim that students were absent or that consent was
-- verified. This migration makes the database the choke point:
--   * a campus_media row can be public only when it is linked to a site_asset that is approved, copied and (for student images) has
--     consent verified by the consent source; the old "consent verified" flag is derived, never asserted by the caller;
--   * rows that predate the lifecycle are "legacy_unreviewed": never served until a principal reviews them (no consent is implied);
--   * the public gallery is read through one function that applies the same rules;
--   * a withdrawn / deleted / consent-invalidated asset takes its gallery rows out of the public list in the same transaction.
-- Additive columns and replaced functions only. Nothing here touches storage; the storage move for legacy objects is an explicit,
-- principal-triggered event (website.media.legacy_secure_requested).

alter table public.campus_media
  add column asset_id      uuid,
  add column legacy_state  text not null default 'legacy_unreviewed',
  add column classified_by uuid,
  add column classified_at timestamptz,
  add column secured_at    timestamptz,
  add column consent_ref   text;

alter table public.campus_media
  add constraint campus_media_asset_fk foreign key (tenant_id, asset_id) references public.site_assets (tenant_id, id),
  add constraint campus_media_legacy_state check (legacy_state in ('legacy_unreviewed', 'classified_no_students', 'secured', 'linked_asset')),
  add constraint campus_media_link_state check ((asset_id is null) = (legacy_state <> 'linked_asset')),
  add constraint campus_media_classified_audited check (legacy_state <> 'classified_no_students' or (classified_by is not null and classified_at is not null and not contains_students)),
  add constraint campus_media_secured_not_public check (legacy_state <> 'secured' or (not is_public and secured_at is not null));
create unique index campus_media_asset_unique on public.campus_media (tenant_id, asset_id) where asset_id is not null;

-- Backfill (before the guard exists): student photos that were public stop being public. The consent flag they carried was typed in by
-- the uploader and is not evidence. Nothing is deleted; their state stays legacy_unreviewed and the principal's report lists them.
do $$
declare t record;
begin
  for t in select tenant_id, count(*) as n from public.campus_media where is_public and contains_students group by tenant_id loop
    perform private.audit(t.tenant_id, 'site.media_legacy_unpublished', 'campus_media', t.tenant_id::text,
      jsonb_build_object('rows', t.n, 'reason', 'student image without verified consent source'), null, 'system');
  end loop;
  update public.campus_media set is_public = false where is_public and contains_students;
  -- the self-asserted flag no longer means anything; the audited-consent constraint stays satisfied because verified_at is cleared too
  update public.campus_media set parental_consent_verified = false, consent_verified_by = null, consent_verified_at = null where parental_consent_verified;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Guard on every write to campus_media (any caller, including a future code path that forgets the RPCs).
-- ---------------------------------------------------------------------------------------------------------------------
create function private.site_asset_gallery_ok(a public.site_assets) returns boolean
language sql immutable set search_path = '' as $$
  select a.visibility = 'approved_public' and a.public_ready_at is not null and a.deleted_at is null
     and a.public_key is not null and a.scan_status <> 'infected'
     and (not a.contains_students or a.consent_state = 'verified')
$$;

create function private.campus_media_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a public.site_assets; v_ok boolean; v_was boolean;
begin
  v_was := tg_op = 'UPDATE' and old.is_public;
  if tg_op = 'UPDATE' and new.asset_id is distinct from old.asset_id then
    raise exception 'the link to the asset cannot be changed' using errcode = '55000';
  end if;

  if new.asset_id is null then
    -- Legacy / unlinked rows can never become public, and can never carry verified consent, through an ordinary write.
    if tg_op = 'INSERT' then
      new.parental_consent_verified := false; new.consent_verified_by := null; new.consent_verified_at := null;
      new.is_public := false; new.legacy_state := 'legacy_unreviewed'; new.classified_by := null; new.classified_at := null; new.secured_at := null;
    else
      if new.parental_consent_verified and not old.parental_consent_verified then
        raise exception 'consent can only come from the verified consent source' using errcode = '42501';
      end if;
      if new.is_public and not old.is_public then
        raise exception 'publishing needs an approved asset in the asset lifecycle' using errcode = '55000';
      end if;
      if new.legacy_state is distinct from old.legacy_state then
        if old.legacy_state = 'secured' or new.legacy_state = 'linked_asset' or new.legacy_state = 'legacy_unreviewed' then
          raise exception 'invalid legacy state change' using errcode = '55000';
        end if;
        if new.legacy_state = 'classified_no_students' and old.contains_students then
          raise exception 'a row marked as showing students cannot be reclassified; upload it through the asset lifecycle' using errcode = '55000';
        end if;
      end if;
    end if;
    if new.legacy_state not in ('legacy_unreviewed', 'classified_no_students', 'secured') then new.legacy_state := 'legacy_unreviewed'; end if;
    return new;
  end if;

  -- Linked row: everything about students and consent is read from the asset.
  select * into a from public.site_assets where tenant_id = new.tenant_id and id = new.asset_id for share;   -- waits for a concurrent withdrawal to commit
  if a.id is null then raise exception 'asset not found' using errcode = '23503'; end if;
  v_ok := private.site_asset_gallery_ok(a);
  new.legacy_state := 'linked_asset';
  new.contains_students := a.contains_students;
  new.parental_consent_verified := (a.consent_state = 'verified');
  new.consent_verified_by := null;
  new.consent_verified_at := case when a.consent_state = 'verified' then coalesce(a.consent_checked_at, now()) end;
  new.consent_ref := a.consent_ref;
  new.storage_key := a.storage_key;
  if new.is_public and not v_ok then
    if not v_was then raise exception 'the asset is not approved for public use' using errcode = '55000'; end if;
    new.is_public := false;                                    -- fail closed if the asset stopped being publishable
  end if;
  return new;
end $$;

create trigger campus_media_guard before insert or update on public.campus_media
  for each row execute function private.campus_media_guard();

-- An asset that stops being publishable takes its gallery rows down in the same transaction, and the public pages are refreshed.
create function private.campus_media_follow_asset() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  select count(*) into v_n from public.campus_media where tenant_id = new.tenant_id and asset_id = new.id and is_public;
  if not exists (select 1 from public.campus_media where tenant_id = new.tenant_id and asset_id = new.id) then return new; end if;
  update public.campus_media set sort_order = sort_order where tenant_id = new.tenant_id and asset_id = new.id;   -- re-runs the guard
  if v_n > 0 and not private.site_asset_gallery_ok(new) then
    perform public.emit_domain_event(new.tenant_id, 'website.gallery.changed',
      jsonb_build_object('asset_id', new.id, 'rows', v_n), 'website.gallery.changed:' || new.id::text || ':' || new.version::text);
  end if;
  return new;
end $$;

create trigger site_assets_gallery_follow after update on public.site_assets
  for each row execute function private.campus_media_follow_asset();

-- ---------------------------------------------------------------------------------------------------------------------
-- Writers. The old functions accepted contains_students / consent / a public storage key from the caller: they are removed.
-- ---------------------------------------------------------------------------------------------------------------------
drop function public.school_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean);
drop function public.school_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer);
drop function public.hq_add_media(uuid, uuid, text, text, text, text, boolean, boolean, boolean);
drop function public.hq_update_media(uuid, uuid, uuid, text, text, text, boolean, boolean, boolean, integer);

create function private.site_media_add(p_actor uuid, p_tenant uuid, p_asset uuid, p_album text, p_caption text, p_alt text, p_public boolean, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a public.site_assets; v_id uuid;
begin
  if length(coalesce(p_album, '')) > 40 or length(coalesce(p_caption, '')) > 120 or length(coalesce(p_alt, '')) > 200
    then raise exception 'text too long' using errcode = '22023'; end if;
  select * into a from public.site_assets where id = p_asset and tenant_id = p_tenant and deleted_at is null;
  if a.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if a.mime_type not like 'image/%' or a.category not in ('gallery', 'event', 'page_image', 'banner')
    then raise exception 'this asset cannot be used in the gallery' using errcode = '22023'; end if;
  insert into public.campus_media (tenant_id, storage_key, kind, album, caption, alt_text, asset_id, legacy_state, is_public, sort_order)
  values (p_tenant, a.storage_key, 'image', nullif(btrim(p_album), ''), nullif(btrim(p_caption), ''), coalesce(btrim(p_alt), coalesce(a.alt_text, '')),
          a.id, 'linked_asset', coalesce(p_public, false),
          coalesce((select max(sort_order) + 1 from public.campus_media where tenant_id = p_tenant), 0))
  returning id into v_id;
  perform private.audit(p_tenant, 'site.media_add', 'campus_media', v_id::text, jsonb_build_object('asset_id', a.id, 'public', coalesce(p_public, false)), p_actor, p_role);
  return v_id;
end $$;

create function private.site_media_update(p_actor uuid, p_tenant uuid, p_id uuid, p_album text, p_caption text, p_alt text, p_public boolean, p_sort integer, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if length(coalesce(p_album, '')) > 40 or length(coalesce(p_caption, '')) > 120 or length(coalesce(p_alt, '')) > 200
    then raise exception 'text too long' using errcode = '22023'; end if;
  -- Lock order is always asset first, gallery row second (withdrawal updates the asset, then its rows). Taking the asset lock here, before the row
  -- is locked by the update, keeps a withdrawal racing this call from deadlocking: it waits instead of being aborted.
  perform 1 from public.site_assets a where a.tenant_id = p_tenant and a.id = (select m.asset_id from public.campus_media m where m.id = p_id and m.tenant_id = p_tenant) for share;
  update public.campus_media set album = nullif(btrim(p_album), ''), caption = nullif(btrim(p_caption), ''), alt_text = coalesce(btrim(p_alt), ''),
         is_public = coalesce(p_public, false), sort_order = coalesce(p_sort, sort_order)
   where id = p_id and tenant_id = p_tenant;
  if not found then raise exception 'media not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant, 'site.media_update', 'campus_media', p_id::text, jsonb_build_object('public', coalesce(p_public, false)), p_actor, p_role);
end $$;

create function public.school_add_media(p_actor uuid, p_tenant_id uuid, p_asset_id uuid, p_album text, p_caption text, p_alt text, p_public boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.site_media_add(p_actor, p_tenant_id, p_asset_id, p_album, p_caption, p_alt, p_public, 'school_admin');
end $$;

create function public.school_update_media(p_actor uuid, p_tenant_id uuid, p_id uuid, p_album text, p_caption text, p_alt text, p_public boolean, p_sort integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.site_media_update(p_actor, p_tenant_id, p_id, p_album, p_caption, p_alt, p_public, p_sort, 'school_admin');
end $$;

create function public.hq_add_media(p_actor uuid, p_tenant_id uuid, p_asset_id uuid, p_album text, p_caption text, p_alt text, p_public boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.site_media_add(p_actor, p_tenant_id, p_asset_id, p_album, p_caption, p_alt, p_public, 'platform_admin');
end $$;

create function public.hq_update_media(p_actor uuid, p_tenant_id uuid, p_id uuid, p_album text, p_caption text, p_alt text, p_public boolean, p_sort integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.site_media_update(p_actor, p_tenant_id, p_id, p_album, p_caption, p_alt, p_public, p_sort, 'platform_admin');
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The one public read. Linked rows come from the asset's reviewed public copy; legacy rows only after a principal has recorded that
-- the photo shows no students. Unreviewed legacy rows and student photos without verified consent are never returned.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_public_gallery(p_tenant uuid)
returns table (id uuid, album text, caption text, alt_text text, sort_order integer, kind text, public_key text, source text, width integer, height integer, contains_students boolean, consent_verified boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.album, m.caption, coalesce(nullif(m.alt_text, ''), a.alt_text, ''), m.sort_order, m.kind::text, a.public_key, 'asset', a.width, a.height, m.contains_students, m.parental_consent_verified
    from public.campus_media m join public.site_assets a on a.tenant_id = m.tenant_id and a.id = m.asset_id
   where m.tenant_id = p_tenant and m.is_public and private.site_asset_gallery_ok(a)
  union all
  select m.id, m.album, m.caption, m.alt_text, m.sort_order, m.kind::text, m.storage_key, 'legacy', null::integer, null::integer, m.contains_students, m.parental_consent_verified
    from public.campus_media m
   where m.tenant_id = p_tenant and m.is_public and m.asset_id is null and m.legacy_state = 'classified_no_students'
     and not m.contains_students and starts_with(m.storage_key, 'tenants/' || p_tenant::text || '/public/')
   order by sort_order, id
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Legacy rows: principal-only report, classification and withdrawal. None of these can verify consent.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_media_legacy_report(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'legacy_rows', count(*),
    'unreviewed', count(*) filter (where legacy_state = 'legacy_unreviewed'),
    'classified_no_students', count(*) filter (where legacy_state = 'classified_no_students'),
    'secured', count(*) filter (where legacy_state = 'secured'),
    'student_rows', count(*) filter (where contains_students),
    'public_object_exposed', count(*) filter (where legacy_state in ('legacy_unreviewed', 'classified_no_students') and starts_with(storage_key, 'tenants/' || p_tenant::text || '/public/')),
    'items', coalesce(jsonb_agg(jsonb_build_object('id', id, 'storage_key', storage_key, 'album', album, 'caption', caption, 'contains_students', contains_students,
      'was_public', is_public, 'legacy_state', legacy_state,
      'served', is_public and legacy_state = 'classified_no_students' and not contains_students) order by created_at) filter (where true), '[]'::jsonb))
    into v from (select * from public.campus_media where tenant_id = p_tenant and asset_id is null order by created_at limit 500) m;
  return v;
end $$;

create function public.site_media_legacy_classify(p_actor uuid, p_tenant uuid, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_bad integer;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 200 then raise exception 'between 1 and 200 ids' using errcode = '22023'; end if;
  select count(*) into v_bad from public.campus_media where tenant_id = p_tenant and id = any (p_ids) and (asset_id is not null or contains_students or legacy_state <> 'legacy_unreviewed');
  if v_bad > 0 then raise exception 'some rows cannot be classified (linked, marked as showing students, or already reviewed)' using errcode = '55000'; end if;
  update public.campus_media set legacy_state = 'classified_no_students', classified_by = p_actor, classified_at = now()
   where tenant_id = p_tenant and id = any (p_ids) and asset_id is null and legacy_state = 'legacy_unreviewed' and not contains_students;
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant, 'site.media_legacy_classified', 'campus_media', p_tenant::text, jsonb_build_object('rows', v_n, 'note', 'principal confirmed no students; this is not consent'), p_actor, private.site_role(p_tenant, p_actor));
  return v_n;
end $$;

-- Takes legacy rows out of the public list and asks the server to move their public objects into the private folder.
create function public.site_media_legacy_secure(p_actor uuid, p_tenant uuid, p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_keys text[]; v_ids uuid[]; v_n integer;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 200 then raise exception 'between 1 and 200 ids' using errcode = '22023'; end if;
  select coalesce(array_agg(id), array[]::uuid[]), coalesce(array_agg(storage_key), array[]::text[]) into v_ids, v_keys
    from public.campus_media where tenant_id = p_tenant and id = any (p_ids) and asset_id is null and legacy_state in ('legacy_unreviewed', 'classified_no_students')
     and starts_with(storage_key, 'tenants/' || p_tenant::text || '/public/');
  update public.campus_media set is_public = false, legacy_state = 'secured', secured_at = now() where tenant_id = p_tenant and id = any (v_ids);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform public.emit_domain_event(p_tenant, 'website.media.legacy_secure_requested', jsonb_build_object('media_ids', v_ids, 'public_keys', v_keys),
      'website.media.legacy_secure:' || p_tenant::text || ':' || encode(sha256(convert_to(array_to_string(v_ids, ','), 'UTF8')), 'hex'));
  end if;
  perform private.audit(p_tenant, 'site.media_legacy_secured', 'campus_media', p_tenant::text, jsonb_build_object('rows', v_n), p_actor, private.site_role(p_tenant, p_actor));
  return jsonb_build_object('secured', v_n);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function private.site_asset_gallery_ok(public.site_assets) from public, anon, authenticated;
grant execute on function private.site_asset_gallery_ok(public.site_assets) to service_role;
revoke all on function private.campus_media_guard() from public, anon, authenticated;
revoke all on function private.campus_media_follow_asset() from public, anon, authenticated;
revoke all on function private.site_media_add(uuid, uuid, uuid, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function private.site_media_add(uuid, uuid, uuid, text, text, text, boolean, text) to service_role;
revoke all on function private.site_media_update(uuid, uuid, uuid, text, text, text, boolean, integer, text) from public, anon, authenticated;
grant execute on function private.site_media_update(uuid, uuid, uuid, text, text, text, boolean, integer, text) to service_role;
revoke all on function public.school_add_media(uuid, uuid, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.school_add_media(uuid, uuid, uuid, text, text, text, boolean) to service_role;
revoke all on function public.school_update_media(uuid, uuid, uuid, text, text, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.school_update_media(uuid, uuid, uuid, text, text, text, boolean, integer) to service_role;
revoke all on function public.hq_add_media(uuid, uuid, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.hq_add_media(uuid, uuid, uuid, text, text, text, boolean) to service_role;
revoke all on function public.hq_update_media(uuid, uuid, uuid, text, text, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.hq_update_media(uuid, uuid, uuid, text, text, text, boolean, integer) to service_role;
revoke all on function public.site_public_gallery(uuid) from public, anon, authenticated;
grant execute on function public.site_public_gallery(uuid) to service_role;
revoke all on function public.site_media_legacy_report(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_media_legacy_report(uuid, uuid) to service_role;
revoke all on function public.site_media_legacy_classify(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.site_media_legacy_classify(uuid, uuid, uuid[]) to service_role;
revoke all on function public.site_media_legacy_secure(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.site_media_legacy_secure(uuid, uuid, uuid[]) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- The school logo is served from the public folder too: it may only point at the reviewed public copy of an approved image asset.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.school_set_logo(p_actor uuid, p_tenant_id uuid, p_key text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_edit_school_site(p_tenant_id, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_key is not null and (length(p_key) > 300 or not starts_with(p_key, 'tenants/' || p_tenant_id::text || '/public/') or p_key ~ '(^|/)\.\.(/|$)' or p_key ~ '//')
    then raise exception 'bad key' using errcode = '22023'; end if;
  if p_key is not null and not exists (select 1 from public.site_assets a
       where a.tenant_id = p_tenant_id and a.public_key = p_key and a.mime_type like 'image/%' and a.category not in ('private_document', 'other') and a.visibility = 'approved_public'
         and a.public_ready_at is not null and a.deleted_at is null) then
    raise exception 'the logo must be an approved image asset' using errcode = '55000';
  end if;
  update public.tenants
     set brand_config = case when p_key is null then coalesce(brand_config, '{}'::jsonb) - 'logo'
                             else jsonb_set(coalesce(brand_config, '{}'::jsonb), '{logo}', to_jsonb(p_key)) end
   where id = p_tenant_id;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'school.logo_set', 'tenant', p_tenant_id::text, jsonb_build_object('cleared', p_key is null), p_actor, 'school_admin');
end $$;
revoke all on function public.school_set_logo(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.school_set_logo(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Declaring that a photo shows students (the old "contains students" checkbox). Anyone who may edit the site may say YES; only a principal
-- may say NO, and never on an asset that is already public (withdraw it first). Saying yes puts the asset behind the consent gate.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_asset_declare_students(p_actor uuid, p_tenant uuid, p_asset uuid, p_contains boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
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
revoke all on function public.site_asset_declare_students(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.site_asset_declare_students(uuid, uuid, uuid, boolean) to service_role;
