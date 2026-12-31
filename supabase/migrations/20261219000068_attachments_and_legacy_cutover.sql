-- Module 1 final batch 1: public announcement attachments resolve only through registered, approved, published assets, and the legacy public-file
-- migration becomes a recorded, principal-authorised, per-school workflow with verification and rollback.
-- Additive: nothing here changes an earlier migration.

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Attachments. The application passes the keys an announcement lists; only keys that are the reviewed public copy of an approved
--    asset of THE SAME SCHOOL come back. Anything else (typed keys, unregistered files in the public folder, withdrawn assets) is silently dropped.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_public_attachments(p_tenant uuid, p_keys text[])
returns table (public_key text, asset_id uuid, mime_type text, byte_size bigint)
language sql stable security definer set search_path = '' as $$
  select a.public_key, a.id, a.mime_type, a.byte_size
    from public.site_assets a
   where a.tenant_id = p_tenant
     and a.public_key = any ((coalesce(p_keys, array[]::text[]))[1:50])
     and a.visibility = 'approved_public' and a.public_ready_at is not null and a.deleted_at is null
     and a.processing_status = 'verified' and a.scan_status <> 'infected'
     and a.category not in ('private_document', 'other')
     and (not a.contains_students or a.consent_state = 'verified')
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Legacy public-file cutover runs (one school at a time).
--    planned -> executing -> verified            (normal path)
--    planned -> cancelled                         (before anything moved)
--    executing/verified -> rolled_back            (bytes restored to the old location; NOTHING becomes served or consent-verified)
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_legacy_cutovers (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  state          text not null default 'planned',
  inventory      jsonb not null,
  object_count   integer not null,
  planned_by     uuid not null,
  planned_at     timestamptz not null default now(),
  executed_by    uuid, executed_at timestamptz,
  verified_at    timestamptz,
  last_error     text,
  rolled_back_by uuid, rolled_back_at timestamptz, rollback_reason text,
  cancelled_at   timestamptz,
  version        integer not null default 1,
  constraint site_legacy_cutovers_state check (state in ('planned', 'executing', 'verified', 'cancelled', 'rolled_back')),
  constraint site_legacy_cutovers_count check (object_count between 1 and 1000),
  constraint site_legacy_cutovers_tenant_id_unique unique (tenant_id, id)
);
create unique index site_legacy_cutovers_open_idx on public.site_legacy_cutovers (tenant_id) where state in ('planned', 'executing');
create index site_legacy_cutovers_tenant_idx on public.site_legacy_cutovers (tenant_id, planned_at desc);
alter table public.site_legacy_cutovers enable row level security;
alter table public.site_legacy_cutovers force  row level security;
revoke all on public.site_legacy_cutovers from public, anon, authenticated;

-- What is publicly reachable but not governed. Read-only. Items are public-folder objects that no approved asset accounts for.
create function private.site_legacy_inventory(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_prefix text := 'tenants/' || p_tenant::text || '/public/'; v_media jsonb; v_att jsonb; v_logo text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('source', 'campus_media', 'id', m.id, 'key', m.storage_key) order by m.created_at), '[]'::jsonb) into v_media
    from (select * from public.campus_media where tenant_id = p_tenant and asset_id is null and legacy_state in ('legacy_unreviewed', 'classified_no_students')
             and starts_with(storage_key, v_prefix) and storage_key !~ '(^|/)\.\.(/|$)' and storage_key !~ '//' order by created_at limit 500) m;
  select coalesce(jsonb_agg(jsonb_build_object('source', 'announcement', 'id', x.id, 'key', x.k) order by x.created_at), '[]'::jsonb) into v_att
    from (select distinct on (e.k) n.id, n.created_at, e.k
            from public.school_announcements n
            cross join lateral (select el ->> 'storage_key' as k from jsonb_array_elements(case when jsonb_typeof(n.attachments_json) = 'array' then n.attachments_json else '[]'::jsonb end) el) e
           where n.tenant_id = p_tenant and e.k is not null and starts_with(e.k, v_prefix) and e.k !~ '(^|/)\.\.(/|$)' and e.k !~ '//' and length(e.k) <= 300
             and not exists (select 1 from public.site_assets a where a.tenant_id = p_tenant and a.public_key = e.k and a.visibility = 'approved_public' and a.public_ready_at is not null)
           order by e.k, n.created_at limit 500) x;
  select t.brand_config ->> 'logo' into v_logo from public.tenants t where t.id = p_tenant;
  if v_logo is not null and (not starts_with(v_logo, v_prefix) or exists (select 1 from public.site_assets a where a.tenant_id = p_tenant and a.public_key = v_logo and a.visibility = 'approved_public')) then v_logo := null; end if;
  return jsonb_build_object('media', v_media, 'announcements', v_att, 'logo_needs_reupload', v_logo);
end $$;

create function public.site_legacy_cutover_inventory(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return private.site_legacy_inventory(p_tenant);
end $$;

create function public.site_legacy_cutover_plan(p_actor uuid, p_tenant uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_inv jsonb; v_keys text[]; v_id uuid;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform 1 from public.tenants where id = p_tenant for update;
  v_inv := private.site_legacy_inventory(p_tenant);
  select coalesce(array_agg(distinct i ->> 'key'), array[]::text[]) into v_keys
    from jsonb_array_elements((v_inv -> 'media') || (v_inv -> 'announcements')) i;
  if cardinality(v_keys) = 0 then raise exception 'there are no legacy public files to migrate' using errcode = '22023'; end if;
  if exists (select 1 from public.site_legacy_cutovers where tenant_id = p_tenant and state in ('planned', 'executing')) then
    raise exception 'a cutover for this school is already open' using errcode = '55000'; end if;
  insert into public.site_legacy_cutovers (tenant_id, inventory, object_count, planned_by)
    values (p_tenant, v_inv || jsonb_build_object('keys', to_jsonb(v_keys)), least(cardinality(v_keys), 1000), p_actor) returning id into v_id;
  perform private.audit(p_tenant, 'site.legacy_cutover_planned', 'site_legacy_cutover', v_id::text, jsonb_build_object('objects', cardinality(v_keys)), p_actor, private.site_role(p_tenant, p_actor));
  return v_id;
end $$;

create function public.site_legacy_cutover_cancel(p_actor uuid, p_tenant uuid, p_run uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_legacy_cutovers;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_legacy_cutovers where id = p_run and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.state <> 'planned' then raise exception 'only a planned run can be cancelled' using errcode = '55000'; end if;
  update public.site_legacy_cutovers set state = 'cancelled', cancelled_at = now(), version = version + 1 where id = r.id;
  perform private.audit(p_tenant, 'site.legacy_cutover_cancelled', 'site_legacy_cutover', r.id::text, '{}'::jsonb, p_actor, private.site_role(p_tenant, p_actor));
end $$;

-- Authorise the move. Only keys that were planned AND are still ungoverned are moved; newer legacy files wait for their own run.
-- Gallery rows are flagged secured in the same transaction so they cannot be served from now on.
create function public.site_legacy_cutover_execute(p_actor uuid, p_tenant uuid, p_run uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.site_legacy_cutovers; v_now jsonb; v_keys text[]; v_n integer;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.site_legacy_cutovers where id = p_run and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.state <> 'planned' then raise exception 'only a planned run can be executed' using errcode = '55000'; end if;
  v_now := private.site_legacy_inventory(p_tenant);
  select coalesce(array_agg(distinct i ->> 'key'), array[]::text[]) into v_keys
    from jsonb_array_elements((v_now -> 'media') || (v_now -> 'announcements')) i
   where (i ->> 'key') in (select jsonb_array_elements_text(r.inventory -> 'keys'));
  if cardinality(v_keys) = 0 then
    update public.site_legacy_cutovers set state = 'cancelled', cancelled_at = now(), last_error = 'nothing left to migrate', version = version + 1 where id = r.id;
    return 0;
  end if;
  update public.campus_media set is_public = false, legacy_state = 'secured', secured_at = now()
   where tenant_id = p_tenant and asset_id is null and legacy_state in ('legacy_unreviewed', 'classified_no_students') and storage_key = any (v_keys);
  update public.site_legacy_cutovers set state = 'executing', executed_by = p_actor, executed_at = now(), version = version + 1 where id = r.id;
  perform public.emit_domain_event(p_tenant, 'website.legacy.cutover_requested', jsonb_build_object('run_id', r.id, 'public_keys', to_jsonb(v_keys)), 'website.legacy.cutover:' || r.id::text);
  perform private.audit(p_tenant, 'site.legacy_cutover_executed', 'site_legacy_cutover', r.id::text, jsonb_build_object('objects', cardinality(v_keys)), p_actor, private.site_role(p_tenant, p_actor));
  v_n := cardinality(v_keys);
  return v_n;
end $$;

-- Called by the storage worker after it moved and checked every object (empty list = all verified; otherwise the event is retried).
create function public.site_legacy_cutover_complete(p_tenant uuid, p_run uuid, p_failed text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.site_legacy_cutovers;
begin
  select * into r from public.site_legacy_cutovers where id = p_run and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.state <> 'executing' then return r.state; end if;                                    -- repeat-safe (also after a rollback)
  if coalesce(cardinality(p_failed), 0) = 0 then
    update public.site_legacy_cutovers set state = 'verified', verified_at = now(), last_error = null, version = version + 1 where id = r.id;
    perform private.audit(p_tenant, 'site.legacy_cutover_verified', 'site_legacy_cutover', r.id::text, jsonb_build_object('objects', r.object_count), null, 'system');
    return 'verified';
  end if;
  update public.site_legacy_cutovers set last_error = left('not moved: ' || array_to_string(p_failed[1:5], ', '), 500), version = version + 1 where id = r.id;
  return 'executing';
end $$;

-- Rollback restores the stored bytes to the old location only. It never re-publishes: gallery rows stay secured, unregistered attachments
-- stay unserved, and nothing is treated as consent-verified. The principal must acknowledge that the old public URLs work again.
create function public.site_legacy_cutover_rollback(p_actor uuid, p_tenant uuid, p_run uuid, p_reason text, p_acknowledge_exposure boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.site_legacy_cutovers;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_acknowledge_exposure is not true then raise exception 'acknowledge that the old public links will work again' using errcode = '22023'; end if;
  select * into r from public.site_legacy_cutovers where id = p_run and tenant_id = p_tenant for update;
  if r.id is null then raise exception 'run not found' using errcode = 'P0404'; end if;
  if r.state not in ('executing', 'verified') then raise exception 'only an executed run can be rolled back' using errcode = '55000'; end if;
  update public.site_legacy_cutovers set state = 'rolled_back', rolled_back_by = p_actor, rolled_back_at = now(), rollback_reason = left(p_reason, 300), version = version + 1 where id = r.id;
  perform public.emit_domain_event(p_tenant, 'website.legacy.rollback_requested', jsonb_build_object('run_id', r.id, 'public_keys', r.inventory -> 'keys'), 'website.legacy.rollback:' || r.id::text);
  perform private.audit(p_tenant, 'site.legacy_cutover_rolled_back', 'site_legacy_cutover', r.id::text, jsonb_build_object('reason', left(p_reason, 200)), p_actor, private.site_role(p_tenant, p_actor));
end $$;

create function public.site_legacy_cutover_status(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('exposed_now', (select count(*) from jsonb_array_elements((private.site_legacy_inventory(p_tenant) -> 'media') || (private.site_legacy_inventory(p_tenant) -> 'announcements'))),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'state', state, 'objects', object_count, 'planned_at', planned_at, 'executed_at', executed_at,
                      'verified_at', verified_at, 'rolled_back_at', rolled_back_at, 'last_error', last_error) order by planned_at desc)
                        from (select * from public.site_legacy_cutovers where tenant_id = p_tenant order by planned_at desc limit 20) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.site_public_attachments(uuid, text[]) from public, anon, authenticated;
grant execute on function public.site_public_attachments(uuid, text[]) to service_role;
revoke all on function private.site_legacy_inventory(uuid) from public, anon, authenticated;
grant execute on function private.site_legacy_inventory(uuid) to service_role;
revoke all on function public.site_legacy_cutover_inventory(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_inventory(uuid, uuid) to service_role;
revoke all on function public.site_legacy_cutover_plan(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_plan(uuid, uuid) to service_role;
revoke all on function public.site_legacy_cutover_cancel(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_cancel(uuid, uuid, uuid) to service_role;
revoke all on function public.site_legacy_cutover_execute(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_execute(uuid, uuid, uuid) to service_role;
revoke all on function public.site_legacy_cutover_complete(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_complete(uuid, uuid, text[]) to service_role;
revoke all on function public.site_legacy_cutover_rollback(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_rollback(uuid, uuid, uuid, text, boolean) to service_role;
revoke all on function public.site_legacy_cutover_status(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_legacy_cutover_status(uuid, uuid) to service_role;
