-- DronaIQ 066 / Module 1 slice 2B: website asset lifecycle (metadata, visibility, consent gate, references, replacement, deletion).
-- Additive. Existing `campus_media` (gallery) is untouched. Storage objects are NOT changed by the database; the server copies and
-- deletes objects when it processes the events written here, and the database never reports an asset "public" before that copy exists.
-- Undo: drop the three tables, the functions named site_asset_* and the trigger on site_page_revisions created below, and the column
-- site_publication_settings.require_clean_scan.

alter table public.site_publication_settings add column require_clean_scan boolean not null default false;

create table public.site_assets (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  category         text not null,
  storage_provider text not null default 's3',
  storage_key      text not null,                       -- always the PRIVATE object; uploads never land in the public folder
  public_key       text,                                -- set only when a reviewed copy exists in the public folder
  original_filename text,
  safe_filename    text not null,
  mime_type        text not null,
  declared_size    bigint not null,
  byte_size        bigint,
  width            integer, height integer,
  content_sha256   text,
  duplicate_of     uuid,
  alt_text         text, caption text,
  visibility       text not null default 'private',
  processing_status text not null default 'uploading',
  processing_error text,
  scan_status      text not null default 'not_scanned',
  contains_students boolean not null default false,
  consent_state    text not null default 'not_required',
  consent_ref      text,
  consent_checked_at timestamptz,
  uploaded_by      uuid not null,
  created_at       timestamptz not null default now(),
  submitted_by     uuid, submitted_at timestamptz,
  approved_by      uuid, approved_at timestamptz, review_note text,
  public_ready_at  timestamptz,
  withdrawn_at     timestamptz,
  replaced_by      uuid,
  archived_at      timestamptz, archived_by uuid,
  retention_until  timestamptz,
  deleted_at       timestamptz,
  version          integer not null default 1,
  updated_at       timestamptz not null default now(),
  constraint site_assets_tenant_id_unique unique (tenant_id, id),
  constraint site_assets_key_unique unique (storage_provider, storage_key),
  constraint site_assets_category check (category in ('school_logo','campus_logo','banner','gallery','event','circular_attachment','disclosure_document','page_image','public_document','private_document','other')),
  constraint site_assets_visibility check (visibility in ('private','internal','pending_publication','approved_public','archived','rejected')),
  constraint site_assets_processing check (processing_status in ('uploading','uploaded','verified','failed','quarantined')),
  constraint site_assets_scan check (scan_status in ('not_scanned','pending','clean','infected','error')),
  constraint site_assets_consent check (consent_state in ('not_required','verified','missing','withdrawn','source_unavailable')),
  constraint site_assets_mime check (mime_type in ('image/jpeg','image/png','image/webp','image/avif','application/pdf','video/mp4')),
  constraint site_assets_size check (declared_size > 0 and declared_size <= 104857600 and (byte_size is null or byte_size > 0)),
  constraint site_assets_sha check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint site_assets_private_key check (storage_key ~ ('^tenants/' || tenant_id::text || '/private/[0-9a-f-]{36}\.(jpg|png|webp|avif|pdf|mp4)$')),
  constraint site_assets_public_key check (public_key is null or public_key ~ ('^tenants/' || tenant_id::text || '/public/[0-9a-f-]{36}\.(jpg|png|webp|avif|pdf|mp4)$')),
  constraint site_assets_dims check ((width is null) = (height is null) and (width is null or (width between 1 and 20000 and height between 1 and 20000 and width::bigint * height <= 100000000))),
  constraint site_assets_public_needs_approval check (public_ready_at is null or (visibility = 'approved_public' and public_key is not null and approved_by is not null and processing_status = 'verified')),
  constraint site_assets_public_category check (visibility <> 'approved_public' or category not in ('private_document', 'other')),
  constraint site_assets_students_consent check (visibility <> 'approved_public' or not contains_students or consent_state = 'verified'),
  constraint site_assets_scan_not_infected check (visibility <> 'approved_public' or scan_status <> 'infected'),
  constraint site_assets_dup_fk foreign key (tenant_id, duplicate_of) references public.site_assets (tenant_id, id),
  constraint site_assets_replaced_fk foreign key (tenant_id, replaced_by) references public.site_assets (tenant_id, id)
);
create index site_assets_tenant_idx on public.site_assets (tenant_id, visibility, created_at desc) where deleted_at is null;
create index site_assets_hash_idx on public.site_assets (tenant_id, content_sha256) where content_sha256 is not null and deleted_at is null;
create index site_assets_consent_idx on public.site_assets (tenant_id, consent_ref) where consent_ref is not null;

create table public.site_asset_references (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  asset_id    uuid not null,
  ref_kind    text not null,
  ref_id      uuid not null,
  usage       text not null default 'public',
  page_slug   text,
  created_at  timestamptz not null default now(),
  released_at timestamptz,
  broken_at   timestamptz,
  constraint site_asset_refs_asset_fk foreign key (tenant_id, asset_id) references public.site_assets (tenant_id, id) on delete cascade,
  constraint site_asset_refs_kind check (ref_kind in ('page_revision','circular','disclosure','site_setting')),
  constraint site_asset_refs_usage check (usage in ('public','private')),
  constraint site_asset_refs_unique unique (asset_id, ref_kind, ref_id)
);
create index site_asset_refs_asset_idx on public.site_asset_references (tenant_id, asset_id) where released_at is null;

create table public.site_asset_history (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  asset_id   uuid not null,
  action     text not null,
  from_visibility text, to_visibility text,
  actor      uuid, reason text,
  created_at timestamptz not null default now()
);
create index site_asset_history_idx on public.site_asset_history (tenant_id, asset_id, created_at desc);
create trigger site_asset_history_append_only before update or delete on public.site_asset_history for each row execute function private.append_only();

alter table public.site_assets enable row level security;
alter table public.site_assets force  row level security;
revoke all on public.site_assets from public, anon, authenticated;
grant select on public.site_assets to authenticated;
grant select, insert, update, delete on public.site_assets to service_role;
create policy site_assets_select_editors on public.site_assets for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_asset_references enable row level security;
alter table public.site_asset_references force  row level security;
revoke all on public.site_asset_references from public, anon, authenticated;
grant select on public.site_asset_references to authenticated;
grant select, insert, update, delete on public.site_asset_references to service_role;
create policy site_asset_references_select_editors on public.site_asset_references for select to authenticated using (private.is_site_editor(tenant_id));
alter table public.site_asset_history enable row level security;
alter table public.site_asset_history force  row level security;
revoke all on public.site_asset_history from public, anon, authenticated;
grant select on public.site_asset_history to authenticated;
grant select, insert, update, delete on public.site_asset_history to service_role;
create policy site_asset_history_select_editors on public.site_asset_history for select to authenticated using (private.is_site_editor(tenant_id));

create function private.site_asset_hist(p_asset public.site_assets, p_action text, p_from text, p_actor uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into public.site_asset_history (tenant_id, asset_id, action, from_visibility, to_visibility, actor, reason) values (p_asset.tenant_id, p_asset.id, p_action, p_from, p_asset.visibility, p_actor, p_reason)
$$;

-- Slugs of the pages whose live revision uses an asset, so caches are refreshed page by page and never site-wide.
create function private.site_asset_live_slugs(p_asset uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct r.page_slug) filter (where r.page_slug is not null), array[]::text[])
    from (select * from public.site_asset_references x where x.asset_id = p_asset and x.released_at is null and x.ref_kind = 'page_revision' order by x.created_at desc limit 20) r
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Upload: register -> (server uploads/reads the private object) -> complete
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_asset_register(p_actor uuid, p_tenant uuid, p_category text, p_original_filename text, p_mime text, p_size bigint, p_storage_key text,
                                           p_contains_students boolean default false, p_alt_text text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_safe text; r public.site_assets; v_cap bigint;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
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
  return r.id;
end $$;

create function public.site_asset_complete(p_actor uuid, p_tenant uuid, p_asset uuid, p_ok boolean, p_size bigint, p_sha256 text, p_width integer, p_height integer, p_error text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_dup uuid;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.processing_status not in ('uploading', 'failed') then return jsonb_build_object('status', r.processing_status, 'duplicate_of', r.duplicate_of); end if;   -- idempotent
  if not p_ok or p_size is distinct from r.declared_size then
    update public.site_assets set processing_status = 'failed', processing_error = left(coalesce(p_error, 'size or content did not match what was declared'), 200), version = version + 1, updated_at = now() where id = r.id returning * into r;
    perform private.site_asset_hist(r, 'verify_failed', r.visibility, p_actor, r.processing_error);
    return jsonb_build_object('status', 'failed');
  end if;
  select id into v_dup from public.site_assets where tenant_id = p_tenant and content_sha256 = p_sha256 and id <> r.id and deleted_at is null and visibility <> 'rejected' order by created_at limit 1;
  update public.site_assets set processing_status = 'verified', byte_size = p_size, content_sha256 = p_sha256, width = p_width, height = p_height, duplicate_of = v_dup,
         scan_status = case when scan_status = 'not_scanned' then 'pending' else scan_status end, version = version + 1, updated_at = now()
   where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'verified', r.visibility, p_actor, null);
  return jsonb_build_object('status', 'verified', 'duplicate_of', v_dup);
end $$;

create function public.site_asset_set_scan(p_tenant uuid, p_asset uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('pending', 'clean', 'infected', 'error') then raise exception 'unknown scan status' using errcode = '22023'; end if;
  update public.site_assets set scan_status = p_status, processing_status = case when p_status = 'infected' then 'quarantined' else processing_status end,
         visibility = case when p_status = 'infected' then 'rejected' else visibility end, version = version + 1, updated_at = now()
   where id = p_asset and tenant_id = p_tenant;
  if p_status = 'infected' then
    perform public.emit_domain_event(p_tenant, 'website.asset.withdrawn', jsonb_build_object('asset_id', p_asset, 'public_key', (select public_key from public.site_assets where id = p_asset), 'slugs', private.site_asset_live_slugs(p_asset)), 'website.asset.infected:' || p_asset);
  end if;
end $$;

create function public.site_asset_update_meta(p_actor uuid, p_tenant uuid, p_asset uuid, p_alt text, p_caption text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.site_assets set alt_text = left(p_alt, 300), caption = left(p_caption, 500), version = version + 1, updated_at = now() where id = p_asset and tenant_id = p_tenant and deleted_at is null;
  if not found then raise exception 'asset not found' using errcode = 'P0404'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Consent gate (Module 4 owns consent; the server records only what that owner answered)
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_asset_set_consent(p_tenant uuid, p_asset uuid, p_state text, p_consent_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets;
begin
  if p_state not in ('not_required', 'verified', 'missing', 'withdrawn', 'source_unavailable') then raise exception 'unknown consent state' using errcode = '22023'; end if;
  if p_state = 'verified' and (p_consent_ref is null or length(btrim(p_consent_ref)) < 3) then raise exception 'a consent reference is required' using errcode = '22023'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.contains_students and p_state = 'not_required' then raise exception 'media with students always needs consent' using errcode = '22023'; end if;
  if r.visibility = 'approved_public' and p_state <> 'verified' and r.contains_students then
    perform private.site_asset_withdraw_core(r.id, null, 'consent is no longer verified (' || p_state || ')');
  end if;
  update public.site_assets set consent_state = p_state, consent_ref = coalesce(p_consent_ref, consent_ref), consent_checked_at = now(), version = version + 1, updated_at = now() where id = r.id;
end $$;

-- Every public asset that rests on a withdrawn consent comes down at once.
create function public.site_asset_consent_withdrawn(p_tenant uuid, p_consent_ref text, p_reason text default 'consent withdrawn') returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select id from public.site_assets where tenant_id = p_tenant and consent_ref = p_consent_ref and deleted_at is null for update loop
    if exists (select 1 from public.site_assets where id = r.id and visibility = 'approved_public') then perform private.site_asset_withdraw_core(r.id, null, p_reason); end if;   -- first take it down,
    update public.site_assets set consent_state = 'withdrawn', consent_checked_at = now(), version = version + 1 where id = r.id;                                             -- then record why
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Publication state machine: private -> pending_publication -> approved_public (-> private again on withdrawal) | rejected | archived
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_asset_submit(p_actor uuid, p_tenant uuid, p_asset uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_old text;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null or r.deleted_at is not null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.visibility not in ('private', 'internal') then raise exception 'cannot submit from state %', r.visibility using errcode = '55000'; end if;
  if r.processing_status <> 'verified' then raise exception 'the file has not been verified yet' using errcode = '55000'; end if;
  if r.category in ('private_document', 'other') then raise exception 'this kind of file is never public' using errcode = '55000'; end if;
  if r.mime_type like 'image/%' and (r.alt_text is null or length(btrim(r.alt_text)) < 3) then raise exception 'alt text is required for a public image' using errcode = '22023'; end if;
  v_old := r.visibility;
  update public.site_assets set visibility = 'pending_publication', submitted_by = p_actor, submitted_at = now(), version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'submit', v_old, p_actor, null);
end $$;

create function public.site_asset_approve(p_actor uuid, p_tenant uuid, p_asset uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; st public.site_publication_settings;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null or r.deleted_at is not null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.visibility <> 'pending_publication' then raise exception 'cannot approve from state %', r.visibility using errcode = '55000'; end if;
  if r.submitted_by = p_actor and (select count(*) from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('principal','super_admin')) > 1
    then raise exception 'the submitter cannot approve their own asset' using errcode = '42501'; end if;
  st := private.site_settings(p_tenant);
  if r.contains_students and r.consent_state <> 'verified' then raise exception 'publication consent for the students shown is not verified (%)', r.consent_state using errcode = '55000'; end if;
  if r.scan_status = 'infected' then raise exception 'the file failed scanning' using errcode = '55000'; end if;
  if st.require_clean_scan and r.scan_status <> 'clean' then raise exception 'this school requires a clean malware scan and it has not been completed (%)', r.scan_status using errcode = '55000'; end if;
  update public.site_assets set visibility = 'approved_public', approved_by = p_actor, approved_at = now(), review_note = p_note, public_key = replace(storage_key, '/private/', '/public/'),
         public_ready_at = null, withdrawn_at = null, version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'approve', 'pending_publication', p_actor, p_note);
  perform private.audit(p_tenant, 'site.asset_approved', 'site_asset', r.id::text, jsonb_build_object('category', r.category, 'students', r.contains_students), p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.asset.publish_requested', jsonb_build_object('asset_id', r.id, 'storage_key', r.storage_key, 'public_key', r.public_key, 'mime_type', r.mime_type, 'slugs', array[]::text[]), 'website.asset.publish_requested:' || r.id || ':' || r.version);
end $$;

-- Called by the server after the reviewed copy exists in the public folder. Only then does the asset become servable.
create function public.site_asset_mark_public_ready(p_tenant uuid, p_asset uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.site_assets set public_ready_at = now(), version = version + 1, updated_at = now()
   where id = p_asset and tenant_id = p_tenant and visibility = 'approved_public' and public_key is not null and public_ready_at is null;
  return found;
end $$;

create function public.site_asset_reject(p_actor uuid, p_tenant uuid, p_asset uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_old text;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_note is null or length(btrim(p_note)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if r.visibility <> 'pending_publication' then raise exception 'cannot reject from state %', r.visibility using errcode = '55000'; end if;
  v_old := r.visibility;
  update public.site_assets set visibility = 'rejected', review_note = p_note, version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'reject', v_old, p_actor, p_note);
end $$;

-- Withdrawal is the controlled way to take a public asset down, even while pages still use it: those references are flagged broken and
-- the pages' caches refresh. The page revisions themselves are not edited (published revisions are immutable).
create function private.site_asset_withdraw_core(p_asset uuid, p_actor uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_old text; v_key text; v_slugs text[];
begin
  select * into r from public.site_assets where id = p_asset for update;
  if r.id is null or r.visibility <> 'approved_public' then return; end if;                    -- idempotent
  v_old := r.visibility; v_key := r.public_key; v_slugs := private.site_asset_live_slugs(r.id);
  update public.site_asset_references set broken_at = now() where asset_id = r.id and released_at is null and broken_at is null;
  update public.site_assets set visibility = 'private', public_ready_at = null, public_key = null, withdrawn_at = now(), version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'withdraw', v_old, p_actor, p_reason);
  perform private.audit(r.tenant_id, 'site.asset_withdrawn', 'site_asset', r.id::text, jsonb_build_object('reason', left(p_reason, 200)), p_actor, coalesce(private.site_role(r.tenant_id, p_actor), 'system'));
  perform public.emit_domain_event(r.tenant_id, 'website.asset.withdrawn', jsonb_build_object('asset_id', r.id, 'public_key', v_key, 'slugs', v_slugs), 'website.asset.withdrawn:' || r.id || ':' || r.version);
end $$;

create function public.site_asset_withdraw(p_actor uuid, p_tenant uuid, p_asset uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.site_assets where id = p_asset and tenant_id = p_tenant) then raise exception 'asset not found' using errcode = 'P0404'; end if;
  perform private.site_asset_withdraw_core(p_asset, p_actor, p_reason);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- References, replacement, archive, delete
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_asset_usage(p_actor uuid, p_tenant uuid, p_asset uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', ref_kind, 'page_slug', page_slug, 'usage', usage, 'broken', broken_at is not null, 'since', created_at) order by created_at desc)
                     from (select * from public.site_asset_references where tenant_id = p_tenant and asset_id = p_asset and released_at is null order by created_at desc limit 100) x), '[]'::jsonb);
end $$;

create function public.site_asset_replace(p_actor uuid, p_tenant uuid, p_old uuid, p_new uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.site_assets; n public.site_assets;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.site_assets where id = p_old and tenant_id = p_tenant for update;
  select * into n from public.site_assets where id = p_new and tenant_id = p_tenant;
  if o.id is null or n.id is null or p_old = p_new then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if n.visibility <> 'approved_public' or n.public_ready_at is null then raise exception 'the replacement must be published first' using errcode = '55000'; end if;
  if o.category <> n.category then raise exception 'the replacement must be the same kind of asset' using errcode = '22023'; end if;
  update public.site_assets set replaced_by = p_new, version = version + 1, updated_at = now() where id = o.id returning * into o;
  perform private.site_asset_hist(o, 'replace', o.visibility, p_actor, 'replaced by ' || p_new);
  return public.site_asset_usage(p_actor, p_tenant, p_old);       -- pages that still need a new revision using the replacement
end $$;

create function public.site_asset_archive(p_actor uuid, p_tenant uuid, p_asset uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_old text;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  if exists (select 1 from public.site_asset_references where asset_id = r.id and released_at is null and ref_kind = 'page_revision' and usage = 'public' and broken_at is null)
     and r.visibility = 'approved_public' then
    raise exception 'a published page still uses this asset: replace it or withdraw it first' using errcode = '55000'; end if;
  if r.visibility = 'approved_public' then perform private.site_asset_withdraw_core(r.id, p_actor, coalesce(p_reason, 'archived')); end if;
  v_old := r.visibility;
  update public.site_assets set visibility = 'archived', archived_at = now(), archived_by = p_actor, version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'archive', v_old, p_actor, p_reason);
end $$;

create function public.site_asset_delete_preview(p_actor uuid, p_tenant uuid, p_asset uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.site_assets; v_refs integer; v_reasons text[] := array[]::text[];
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  select count(*) into v_refs from public.site_asset_references where asset_id = r.id and released_at is null;
  if r.deleted_at is not null then v_reasons := array_append(v_reasons, 'already deleted'::text); end if;
  if r.visibility in ('approved_public', 'pending_publication') then v_reasons := array_append(v_reasons, 'asset is public or awaiting publication: withdraw or archive it first'::text); end if;
  if v_refs > 0 then v_reasons := array_append(v_reasons, (v_refs::text || ' content references still use it')); end if;
  if r.retention_until is not null and r.retention_until > now() then v_reasons := array_append(v_reasons, 'retention period has not ended'::text); end if;
  return jsonb_build_object('can_delete', cardinality(v_reasons) = 0, 'blocked_by', v_reasons, 'references', v_refs, 'visibility', r.visibility, 'has_public_copy', r.public_key is not null);
end $$;

create function public.site_asset_delete(p_actor uuid, p_tenant uuid, p_asset uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_assets; v_prev jsonb;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_prev := public.site_asset_delete_preview(p_actor, p_tenant, p_asset);
  if not (v_prev ->> 'can_delete')::boolean then raise exception 'cannot delete: %', v_prev ->> 'blocked_by' using errcode = '55000'; end if;
  select * into r from public.site_assets where id = p_asset for update;
  update public.site_assets set deleted_at = now(), original_filename = null, alt_text = null, caption = null, version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform private.site_asset_hist(r, 'delete', r.visibility, p_actor, null);
  perform private.audit(p_tenant, 'site.asset_deleted', 'site_asset', r.id::text, '{}'::jsonb, p_actor, private.site_role(p_tenant, p_actor));
  perform public.emit_domain_event(p_tenant, 'website.asset.purge_requested', jsonb_build_object('asset_id', r.id, 'storage_key', r.storage_key, 'public_key', r.public_key, 'slugs', array[]::text[]), 'website.asset.purge_requested:' || r.id);
end $$;

-- Verified, unreferenced assets older than p_days; and a few integrity counters. Bounded.
create function public.site_asset_orphans(p_actor uuid, p_tenant uuid, p_days integer default 7, p_limit integer default 100) returns table (id uuid, category text, visibility text, created_at timestamptz, safe_filename text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select a.id, a.category, a.visibility, a.created_at, a.safe_filename from public.site_assets a
    where a.tenant_id = p_tenant and a.deleted_at is null and a.visibility not in ('archived') and a.created_at < now() - make_interval(days => greatest(p_days, 0))
      and not exists (select 1 from public.site_asset_references r where r.asset_id = a.id and r.released_at is null)
    order by a.created_at limit greatest(1, least(p_limit, 500));
end $$;

create function public.site_asset_integrity(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'public_waiting_for_copy', (select count(*) from public.site_assets where tenant_id = p_tenant and visibility = 'approved_public' and public_ready_at is null and approved_at < now() - interval '15 minutes'),
    'broken_references', (select count(*) from public.site_asset_references where tenant_id = p_tenant and released_at is null and broken_at is not null),
    'unscanned_public', (select count(*) from public.site_assets where tenant_id = p_tenant and visibility = 'approved_public' and scan_status <> 'clean'),
    'failed_uploads', (select count(*) from public.site_assets where tenant_id = p_tenant and processing_status = 'failed' and deleted_at is null));
end $$;

-- Safe public lookup: only a published, copied, unarchived asset; nothing internal.
create function public.site_public_asset(p_tenant uuid, p_asset uuid) returns table (public_key text, mime_type text, width integer, height integer, alt_text text, caption text)
language sql stable security definer set search_path = '' as $$
  select a.public_key, a.mime_type, a.width, a.height, a.alt_text, a.caption from public.site_assets a
   where a.id = p_asset and a.tenant_id = p_tenant and a.visibility = 'approved_public' and a.public_ready_at is not null and a.deleted_at is null
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Page revisions: content may point at assets with the token "asset:<uuid>". Publishing is refused unless every one is public and
-- ready; once published, those uses are recorded so the asset cannot be archived or deleted from under the page.
-- ---------------------------------------------------------------------------------------------------------------------
create function private.site_rev_asset_ids(p_blocks jsonb) returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct substr(v #>> '{}', 7)::uuid), array[]::uuid[])
    from jsonb_path_query(p_blocks, 'strict $.**') v
   where jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^asset:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

create function private.site_rev_assets_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[]; v_bad integer; v_slug text;
begin
  if new.state = 'published' and old.state is distinct from 'published' then
    v_ids := private.site_rev_asset_ids(new.blocks);
    if cardinality(v_ids) > 0 then
      select count(*) into v_bad from unnest(v_ids) u(id) where not exists (
        select 1 from public.site_assets a where a.id = u.id and a.tenant_id = new.tenant_id and a.visibility = 'approved_public' and a.public_ready_at is not null and a.deleted_at is null);
      if v_bad > 0 then raise exception '% asset(s) used by this page are not published or are not ready', v_bad using errcode = '55000'; end if;
    end if;
  end if;
  return new;
end $$;
create trigger site_rev_assets_guard before update of state on public.site_page_revisions for each row execute function private.site_rev_assets_guard();

create function private.site_rev_assets_track() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_slug text; u uuid;
begin
  select slug into v_slug from public.site_pages where id = new.page_id;
  if new.state = 'published' and old.state is distinct from 'published' then
    foreach u in array private.site_rev_asset_ids(new.blocks) loop
      insert into public.site_asset_references (tenant_id, asset_id, ref_kind, ref_id, usage, page_slug) values (new.tenant_id, u, 'page_revision', new.id, 'public', v_slug) on conflict do nothing;
    end loop;
  elsif old.state = 'published' and new.state in ('superseded', 'unpublished') then
    -- the live use ends; history is kept, so the reference is released but the revision still names the asset (a rollback re-checks it)
    update public.site_asset_references set released_at = now() where ref_kind = 'page_revision' and ref_id = new.id and released_at is null;
  end if;
  return new;
end $$;
create trigger site_rev_assets_track after update of state on public.site_page_revisions for each row execute function private.site_rev_assets_track();

-- Privileges: server only.
revoke all on function private.site_asset_hist(public.site_assets, text, text, uuid, text) from public, anon, authenticated;
grant execute on function private.site_asset_hist(public.site_assets, text, text, uuid, text) to service_role;
revoke all on function private.site_asset_live_slugs(uuid) from public, anon, authenticated;
grant execute on function private.site_asset_live_slugs(uuid) to service_role;
revoke all on function private.site_asset_withdraw_core(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.site_asset_withdraw_core(uuid, uuid, text) to service_role;
revoke all on function private.site_rev_asset_ids(jsonb) from public, anon, authenticated;
grant execute on function private.site_rev_asset_ids(jsonb) to service_role;
revoke all on function private.site_rev_assets_guard() from public, anon, authenticated;
revoke all on function private.site_rev_assets_track() from public, anon, authenticated;
revoke all on function public.site_asset_register(uuid, uuid, text, text, text, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.site_asset_register(uuid, uuid, text, text, text, bigint, text, boolean, text) to service_role;
revoke all on function public.site_asset_complete(uuid, uuid, uuid, boolean, bigint, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.site_asset_complete(uuid, uuid, uuid, boolean, bigint, text, integer, integer, text) to service_role;
revoke all on function public.site_asset_set_scan(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_asset_set_scan(uuid, uuid, text) to service_role;
revoke all on function public.site_asset_update_meta(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_asset_update_meta(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.site_asset_set_consent(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_asset_set_consent(uuid, uuid, text, text) to service_role;
revoke all on function public.site_asset_consent_withdrawn(uuid, text, text) from public, anon, authenticated;
grant execute on function public.site_asset_consent_withdrawn(uuid, text, text) to service_role;
revoke all on function public.site_asset_submit(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_submit(uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_approve(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_asset_approve(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_asset_mark_public_ready(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_mark_public_ready(uuid, uuid) to service_role;
revoke all on function public.site_asset_reject(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_asset_reject(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_asset_withdraw(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_asset_withdraw(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_asset_usage(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_usage(uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_replace(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_replace(uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_archive(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.site_asset_archive(uuid, uuid, uuid, text) to service_role;
revoke all on function public.site_asset_delete_preview(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_delete_preview(uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_delete(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_delete(uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_orphans(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.site_asset_orphans(uuid, uuid, integer, integer) to service_role;
revoke all on function public.site_asset_integrity(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_integrity(uuid, uuid) to service_role;
revoke all on function public.site_public_asset(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_public_asset(uuid, uuid) to service_role;

-- Read contracts for the staff API. Narrow columns, bounded, tenant and role checked inside the function.
create function public.site_asset_get(p_actor uuid, p_tenant uuid, p_asset uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.site_assets;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_assets where id = p_asset and tenant_id = p_tenant and deleted_at is null;
  if r.id is null then raise exception 'asset not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('id', r.id, 'category', r.category, 'storage_key', r.storage_key, 'mime_type', r.mime_type, 'declared_size', r.declared_size, 'byte_size', r.byte_size,
    'width', r.width, 'height', r.height, 'alt_text', r.alt_text, 'caption', r.caption, 'visibility', r.visibility, 'processing_status', r.processing_status, 'processing_error', r.processing_error,
    'scan_status', r.scan_status, 'contains_students', r.contains_students, 'consent_state', r.consent_state, 'public_ready', r.public_ready_at is not null, 'duplicate_of', r.duplicate_of,
    'replaced_by', r.replaced_by, 'created_at', r.created_at, 'version', r.version);
end $$;

create function public.site_asset_list(p_actor uuid, p_tenant uuid, p_visibility text default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'category', a.category, 'safe_filename', a.safe_filename, 'mime_type', a.mime_type, 'byte_size', a.byte_size, 'width', a.width, 'height', a.height,
                     'alt_text', a.alt_text, 'visibility', a.visibility, 'processing_status', a.processing_status, 'scan_status', a.scan_status, 'contains_students', a.contains_students,
                     'consent_state', a.consent_state, 'public_ready', a.public_ready_at is not null, 'created_at', a.created_at) order by a.created_at desc)
                     from (select * from public.site_assets x where x.tenant_id = p_tenant and x.deleted_at is null and (p_visibility is null or x.visibility = p_visibility)
                           order by x.created_at desc limit greatest(1, least(p_limit, 100)) offset greatest(0, p_offset)) a), '[]'::jsonb);
end $$;

revoke all on function public.site_asset_get(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_asset_get(uuid, uuid, uuid) to service_role;
revoke all on function public.site_asset_list(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.site_asset_list(uuid, uuid, text, integer, integer) to service_role;
