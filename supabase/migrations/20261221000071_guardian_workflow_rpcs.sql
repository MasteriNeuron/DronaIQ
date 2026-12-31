-- Module 4, part 2: workflow RPCs for guardian identity, relationship verification (maker-checker), designation, per-category access, custody
-- orders and restrictions, households, emergency contacts, authorised pickup, dispute / safeguarding cases and the guardian access contract.
-- Every function is service_role-only SECURITY DEFINER. Staff roles are re-checked against tenant_memberships inside the database; the application permission
-- check is an additional gate, never the only one. Error codes: P0404 not found, P0409 conflict, P0414 locked, P0422 not ready, 42501 forbidden, 22023 invalid.

create function private.fam_jt(p jsonb) returns text language sql immutable set search_path = '' as $$ select coalesce(jsonb_typeof(p), 'null') $$;
revoke all on function private.fam_jt(jsonb) from public, anon, authenticated;

create function private.fam_require(p_tenant uuid, p_actor uuid, p_roles text[]) returns void language plpgsql security definer set search_path = ''
as $$ begin
  if not private.fam_has_role(p_tenant, p_actor, p_roles) then raise exception 'not permitted' using errcode = '42501'; end if;
end $$;
revoke all on function private.fam_require(uuid, uuid, text[]) from public, anon, authenticated;

-- 'staff' when the actor is leadership / front office, 'guardian_self' when the actor is the (parent-role) user bound to this guardian, otherwise null.
create function private.fam_actor_kind(p_tenant uuid, p_actor uuid, p_guardian_user uuid) returns text language sql stable security definer set search_path = ''
as $$ select case
  when private.fam_has_role(p_tenant, p_actor, array['super_admin','principal','admin_staff']) and p_actor is distinct from p_guardian_user then 'staff'
  when p_guardian_user is not null and p_actor = p_guardian_user and private.fam_has_role(p_tenant, p_actor, array['parent']) then 'guardian_self'
  else null end $$;
revoke all on function private.fam_actor_kind(uuid, uuid, uuid) from public, anon, authenticated;

create function private.fam_recompute_access_state(p_tenant uuid, p_student uuid) returns void language plpgsql security definer set search_path = ''
as $$ begin
  update public.student_guardians sg set access_state = case
      when sg.access_state = 'suspended' then 'suspended'
      when exists (select 1 from public.fam_custody_restrictions r join public.fam_custody_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
                    where r.tenant_id = sg.tenant_id and r.student_id = sg.student_id and r.guardian_id = sg.guardian_id and r.status = 'active' and o.status in ('active','ending_requested')
                      and o.effective_from <= current_date and (o.effective_to is null or o.effective_to >= current_date)) then 'restricted'
      else 'active' end, updated_at = now()
   where sg.tenant_id = p_tenant and sg.student_id = p_student;
end $$;
revoke all on function private.fam_recompute_access_state(uuid, uuid) from public, anon, authenticated;

-- ===========================================================================
-- 1. Settings and adapters
-- ===========================================================================
create function public.set_fam_settings(p_tenant_id uuid, p_actor_user_id uuid, p_config jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d jsonb := private.fam_defaults(); k text; v jsonb; e text; v_old jsonb; v_ver integer;
  v_rels text[] := array['father','mother','legal_guardian','grandparent','sibling','relative','foster','step_parent','other'];
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if private.fam_jt(p_config) <> 'object' then raise exception 'config must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(p_config) loop
    if not d ? k then raise exception 'unknown setting %', k using errcode = '22023'; end if;
    if jsonb_typeof(v) <> jsonb_typeof(d -> k) then raise exception 'setting % has the wrong type', k using errcode = '22023'; end if;
    if k = 'dispute_access_mode' and (v #>> '{}') not in ('suspend','keep') then raise exception 'dispute_access_mode must be suspend or keep' using errcode = '22023'; end if;
    if k = 'default_categories' then for e in select jsonb_array_elements_text(v) loop if not (e = any (private.fam_categories())) then raise exception 'unknown category %', e using errcode = '22023'; end if; end loop; end if;
    if k in ('evidence_required_relationships','consent_relationships') then for e in select jsonb_array_elements_text(v) loop if not (e = any (v_rels)) then raise exception 'unknown relationship %', e using errcode = '22023'; end if; end loop; end if;
    if k in ('max_guardians_per_student','max_emergency_contacts','max_pickup_persons') and ((v #>> '{}')::numeric < 1 or (v #>> '{}')::numeric > 20) then raise exception '% out of range', k using errcode = '22003'; end if;
    if k in ('pickup_max_validity_days','consent_default_validity_days') and ((v #>> '{}')::numeric < 1 or (v #>> '{}')::numeric > 1830) then raise exception '% out of range', k using errcode = '22003'; end if;
    if k in ('ack_deadline_hours') and ((v #>> '{}')::numeric < 1 or (v #>> '{}')::numeric > 720) then raise exception '% out of range', k using errcode = '22003'; end if;
    if k in ('consent_renewal_notice_days') and ((v #>> '{}')::numeric < 0 or (v #>> '{}')::numeric > 180) then raise exception '% out of range', k using errcode = '22003'; end if;
    if k = 'duplicate_min_score' and ((v #>> '{}')::numeric < 30 or (v #>> '{}')::numeric > 100) then raise exception 'duplicate_min_score out of range' using errcode = '22003'; end if;
  end loop;
  select config, version into v_old, v_ver from public.fam_settings where tenant_id = p_tenant_id for update;
  if found then
    update public.fam_settings set config = v_old || p_config, version = v_ver + 1, updated_by = p_actor_user_id, updated_at = now() where tenant_id = p_tenant_id;
  else
    insert into public.fam_settings (tenant_id, config, updated_by) values (p_tenant_id, p_config, p_actor_user_id);
  end if;
  perform private.audit(p_tenant_id, 'family.settings.updated', 'fam_settings', p_tenant_id::text, jsonb_build_object('keys', (select jsonb_agg(x) from jsonb_object_keys(p_config) x)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'config', private.fam_cfg(p_tenant_id));
end $$;
revoke all on function public.set_fam_settings(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_fam_settings(uuid, uuid, jsonb) to service_role;

create function public.set_fam_adapter(p_tenant_id uuid, p_actor_user_id uuid, p_key text, p_status text, p_contract_version text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_status not in ('unavailable','available') or p_key not in ('student_master','identity','communication','documents','safeguarding','compliance') then raise exception 'invalid adapter' using errcode = '22023'; end if;
  if p_contract_version is null or p_contract_version !~ '^v[0-9]{1,2}$' then raise exception 'invalid contract version' using errcode = '22023'; end if;
  if p_note is not null and not private.fam_safe_text(p_note, 2, 300) then raise exception 'invalid note' using errcode = '22023'; end if;
  insert into public.fam_adapters (tenant_id, adapter_key, status, contract_version, note, updated_by) values (p_tenant_id, p_key, p_status, p_contract_version, p_note, p_actor_user_id)
  on conflict (tenant_id, adapter_key) do update set status = excluded.status, contract_version = excluded.contract_version, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_tenant_id, 'family.adapter.updated', 'fam_adapter', p_key, jsonb_build_object('status', p_status, 'contract', p_contract_version), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_fam_adapter(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.set_fam_adapter(uuid, uuid, text, text, text, text) to service_role;

-- ===========================================================================
-- 2. Guardian identity (related party) and the guardian-student link
-- ===========================================================================
create function public.create_fam_guardian(p_tenant_id uuid, p_actor_user_id uuid, p_full_name text, p_phone text, p_email text, p_occupation text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_existing uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if not private.fam_safe_text(p_full_name, 2, 120) or (p_occupation is not null and not private.fam_safe_text(p_occupation, 2, 80)) then raise exception 'invalid text' using errcode = '22023'; end if;
  if p_phone is null and p_email is null then raise exception 'a phone or an email is required' using errcode = '22023'; end if;
  if p_phone is not null then
    select id into v_existing from public.guardians where tenant_id = p_tenant_id and phone = p_phone;
    if found then return jsonb_build_object('status', 'exists', 'guardian_id', v_existing, 'replayed', true); end if;
  end if;
  insert into public.guardians (tenant_id, full_name, phone, email, occupation) values (p_tenant_id, btrim(p_full_name), p_phone, lower(p_email), p_occupation) returning id into v_id;
  perform private.audit(p_tenant_id, 'family.guardian.created', 'guardian', v_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'guardian_id', v_id, 'replayed', false);
end $$;
revoke all on function public.create_fam_guardian(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_fam_guardian(uuid, uuid, text, text, text, text) to service_role;

create function public.bind_guardian_user(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_user_id uuid, p_proof_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; v_link uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_actor_user_id = p_user_id then raise exception 'you cannot bind your own account' using errcode = '42501'; end if;
  if not private.fam_safe_text(p_proof_note, 5, 300) then raise exception 'a short note of the identity check performed is required' using errcode = '22023'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id for update;
  if not found or g.status <> 'active' then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if g.user_id = p_user_id then return jsonb_build_object('status', 'bound', 'replayed', true); end if;
  if g.user_id is not null then raise exception 'the guardian is already bound to another account' using errcode = 'P0409'; end if;
  if not private.fam_has_role(p_tenant_id, p_user_id, array['parent']) then raise exception 'the account must hold an active parent membership in this school' using errcode = 'P0422'; end if;
  if exists (select 1 from public.guardians where tenant_id = p_tenant_id and user_id = p_user_id) then raise exception 'the account is already bound to another guardian' using errcode = 'P0409'; end if;
  update public.guardians set user_id = p_user_id, updated_at = now() where id = g.id;
  for v_link in select id from public.student_guardians where tenant_id = p_tenant_id and guardian_id = g.id loop
    perform private.fam_event(p_tenant_id, v_link, 'bound_user', p_actor_user_id, '{}'::jsonb);
  end loop;
  perform private.audit(p_tenant_id, 'family.guardian.user_bound', 'guardian', g.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'bound', 'replayed', false);
end $$;
revoke all on function public.bind_guardian_user(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.bind_guardian_user(uuid, uuid, uuid, uuid, text) to service_role;

create function public.request_guardian_link(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_guardian_id uuid, p_relationship text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; sg public.student_guardians%rowtype; v_kind text; v_n integer; v_id uuid;
begin
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id for share;
  if not found or g.status <> 'active' then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_kind := private.fam_actor_kind(p_tenant_id, p_actor_user_id, g.user_id);
  if v_kind is null then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_relationship is null or p_relationship not in ('father','mother','legal_guardian','grandparent','sibling','relative','foster','step_parent','other') then raise exception 'invalid relationship' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_student:' || p_student_id::text, 0));
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and student_id = p_student_id and guardian_id = p_guardian_id for update;
  if found then
    if sg.verification_status in ('pending','verified','disputed') then return jsonb_build_object('status', sg.verification_status, 'link_id', sg.id, 'replayed', true); end if;
    update public.student_guardians set verification_status = 'pending', relationship = p_relationship, requested_by = p_actor_user_id, verified_by = null, verified_at = null, verified_via = 'staff_review',
      is_primary = false, is_secondary = false, can_pickup = false, receives_alerts = false, access_state = 'active', version = version + 1, updated_at = now() where id = sg.id;
    v_id := sg.id;
  else
    select count(*) into v_n from public.student_guardians where tenant_id = p_tenant_id and student_id = p_student_id and verification_status in ('pending','verified','disputed');
    if v_n >= (private.fam_cfg(p_tenant_id) ->> 'max_guardians_per_student')::integer then raise exception 'this child already has the maximum number of linked guardians' using errcode = 'P0422'; end if;
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, verification_status, verified_via, requested_by, is_primary, can_pickup, receives_alerts)
    values (p_tenant_id, p_student_id, p_guardian_id, p_relationship, 'pending', 'staff_review', p_actor_user_id, false, false, false) returning id into v_id;
  end if;
  perform private.fam_event(p_tenant_id, v_id, 'requested', p_actor_user_id, jsonb_build_object('relationship', p_relationship, 'by', v_kind));
  perform private.audit(p_tenant_id, 'family.link.requested', 'student_guardian', v_id::text, jsonb_build_object('relationship', p_relationship), p_actor_user_id, v_kind);
  return jsonb_build_object('status', 'pending', 'link_id', v_id, 'replayed', false);
end $$;
revoke all on function public.request_guardian_link(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_guardian_link(uuid, uuid, uuid, uuid, text) to service_role;

create function public.add_relationship_evidence(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_kind text, p_document_ref text, p_sha256 text, p_size_bytes integer, p_mime_type text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g public.guardians%rowtype; v_kind text; v_id uuid;
begin
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for share;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = sg.guardian_id;
  v_kind := private.fam_actor_kind(p_tenant_id, p_actor_user_id, g.user_id);
  if v_kind is null then raise exception 'not permitted' using errcode = '42501'; end if;
  if sg.verification_status not in ('pending','verified','disputed') then raise exception 'the link is %', sg.verification_status using errcode = 'P0409'; end if;
  if not private.fam_private_key_ok(p_document_ref) then raise exception 'the document reference must be a private storage key' using errcode = '22023'; end if;
  insert into public.fam_relationship_evidence (tenant_id, link_id, kind, document_ref, sha256, size_bytes, mime_type, submitted_by)
  values (p_tenant_id, p_link_id, p_kind, p_document_ref, lower(p_sha256), p_size_bytes, p_mime_type, p_actor_user_id)
  on conflict (tenant_id, link_id, sha256) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.fam_relationship_evidence where tenant_id = p_tenant_id and link_id = p_link_id and sha256 = lower(p_sha256);
    return jsonb_build_object('status', 'exists', 'evidence_id', v_id, 'replayed', true);
  end if;
  perform private.fam_event(p_tenant_id, p_link_id, 'evidence_added', p_actor_user_id, jsonb_build_object('kind', p_kind));
  perform private.audit(p_tenant_id, 'family.evidence.added', 'fam_relationship_evidence', v_id::text, jsonb_build_object('kind', p_kind), p_actor_user_id, v_kind);
  return jsonb_build_object('status', 'pending', 'evidence_id', v_id, 'replayed', false);
end $$;
revoke all on function public.add_relationship_evidence(uuid, uuid, uuid, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.add_relationship_evidence(uuid, uuid, uuid, text, text, text, integer, text) to service_role;

create function public.review_relationship_evidence(p_tenant_id uuid, p_actor_user_id uuid, p_evidence_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare ev public.fam_relationship_evidence%rowtype; g_user uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_decision not in ('accepted','rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_note, 3, 500) then raise exception 'a review note is required' using errcode = '22023'; end if;
  select * into ev from public.fam_relationship_evidence where tenant_id = p_tenant_id and id = p_evidence_id for update;
  if not found then raise exception 'evidence not found' using errcode = 'P0404'; end if;
  if ev.status = p_decision then return jsonb_build_object('status', ev.status, 'replayed', true); end if;
  if ev.status <> 'pending' then raise exception 'the evidence is already %', ev.status using errcode = 'P0409'; end if;
  if ev.submitted_by = p_actor_user_id then raise exception 'maker-checker: the reviewer must differ from the submitter' using errcode = 'P0422'; end if;
  select g.user_id into g_user from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.id = ev.link_id;
  if g_user = p_actor_user_id then raise exception 'a guardian cannot review their own evidence' using errcode = '42501'; end if;
  update public.fam_relationship_evidence set status = p_decision, reviewed_by = p_actor_user_id, reviewed_at = now(), review_note = p_note where id = ev.id;
  perform private.fam_event(p_tenant_id, ev.link_id, 'evidence_reviewed', p_actor_user_id, jsonb_build_object('decision', p_decision));
  perform private.audit(p_tenant_id, 'family.evidence.reviewed', 'fam_relationship_evidence', ev.id::text, jsonb_build_object('decision', p_decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_decision, 'replayed', false);
end $$;
revoke all on function public.review_relationship_evidence(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_relationship_evidence(uuid, uuid, uuid, text, text) to service_role;

create function public.decide_guardian_link(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g public.guardians%rowtype; v_cfg jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_decision not in ('approve','reject') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_note, 3, 500) then raise exception 'a decision note is required' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = sg.guardian_id;
  if (p_decision = 'approve' and sg.verification_status = 'verified') or (p_decision = 'reject' and sg.verification_status = 'rejected') then return jsonb_build_object('status', sg.verification_status, 'replayed', true); end if;
  if sg.verification_status <> 'pending' then raise exception 'the link is %', sg.verification_status using errcode = 'P0409'; end if;
  if sg.requested_by is not null and sg.requested_by = p_actor_user_id then raise exception 'maker-checker: the verifier must differ from the requester' using errcode = 'P0422'; end if;
  if g.user_id is not null and g.user_id = p_actor_user_id then raise exception 'a guardian cannot verify their own relationship' using errcode = '42501'; end if;
  v_cfg := private.fam_cfg(p_tenant_id);
  if p_decision = 'approve' then
    if sg.relationship = any (array(select jsonb_array_elements_text(v_cfg -> 'evidence_required_relationships')))
       and not exists (select 1 from public.fam_relationship_evidence e where e.tenant_id = p_tenant_id and e.link_id = sg.id and e.status = 'accepted') then
      raise exception 'a % relationship needs at least one accepted piece of supporting evidence', sg.relationship using errcode = 'P0422';
    end if;
    update public.student_guardians set verification_status = 'verified', verified_by = p_actor_user_id, verified_at = now(), receives_alerts = true,
      can_pickup = coalesce((v_cfg ->> 'pickup_on_verify')::boolean, true),
      verified_via = case when exists (select 1 from public.fam_relationship_evidence e where e.tenant_id = p_tenant_id and e.link_id = sg.id and e.status = 'accepted') then 'evidence' else 'staff_review' end,
      version = version + 1, updated_at = now() where id = sg.id;
    perform private.fam_seed_grants(p_tenant_id, sg.id, p_actor_user_id);
    perform private.fam_event(p_tenant_id, sg.id, 'verified', p_actor_user_id, '{}'::jsonb);
  else
    update public.student_guardians set verification_status = 'rejected', verified_by = p_actor_user_id, verified_at = now(), version = version + 1, updated_at = now() where id = sg.id;
    perform private.fam_event(p_tenant_id, sg.id, 'rejected', p_actor_user_id, '{}'::jsonb);
  end if;
  perform private.audit(p_tenant_id, 'family.link.' || (case when p_decision = 'approve' then 'verified' else 'rejected' end), 'student_guardian', sg.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  perform private.fam_recompute_access_state(p_tenant_id, sg.student_id);
  return jsonb_build_object('status', case when p_decision = 'approve' then 'verified' else 'rejected' end, 'replayed', false);
end $$;
revoke all on function public.decide_guardian_link(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_guardian_link(uuid, uuid, uuid, text, text) to service_role;

create function private.fam_do_revoke(p_tenant uuid, p_link uuid, p_actor uuid, p_reason text) returns void language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype;
begin
  select * into sg from public.student_guardians where tenant_id = p_tenant and id = p_link for update;
  update public.student_guardians set verification_status = 'revoked', is_primary = false, is_secondary = false, can_pickup = false, receives_alerts = false, can_consent = false,
    status_before_dispute = null, version = version + 1, updated_at = now() where id = sg.id;
  update public.fam_pickup_authorizations set status = 'revoked', revoked_reason = 'the nominating guardian was revoked', decided_at = now()
   where tenant_id = p_tenant and student_id = sg.student_id and requested_by = (select g.user_id from public.guardians g where g.tenant_id = p_tenant and g.id = sg.guardian_id) and status in ('pending','active');
  perform private.fam_event(p_tenant, sg.id, 'revoked', p_actor, jsonb_build_object('reason', p_reason));
  perform private.audit(p_tenant, 'family.link.revoked', 'student_guardian', sg.id::text, '{}'::jsonb, p_actor, 'staff');
end $$;
revoke all on function private.fam_do_revoke(uuid, uuid, uuid, text) from public, anon, authenticated;

create function public.revoke_guardian_link(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  if sg.verification_status = 'revoked' then return jsonb_build_object('status', 'revoked', 'replayed', true); end if;
  perform private.fam_do_revoke(p_tenant_id, sg.id, p_actor_user_id, p_reason);
  return jsonb_build_object('status', 'revoked', 'replayed', false);
end $$;
revoke all on function public.revoke_guardian_link(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.revoke_guardian_link(uuid, uuid, uuid, text) to service_role;

create function public.set_guardian_designation(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_designation text, p_replace boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g_user uuid; other public.student_guardians%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_designation not in ('primary','secondary','none') then raise exception 'invalid designation' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_student:' || sg.student_id::text, 0));
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  select user_id into g_user from public.guardians where tenant_id = p_tenant_id and id = sg.guardian_id;
  if g_user = p_actor_user_id then raise exception 'a guardian cannot change their own designation' using errcode = '42501'; end if;
  if sg.verification_status <> 'verified' then raise exception 'only a verified guardian can be designated' using errcode = 'P0422'; end if;
  if sg.access_state <> 'active' then raise exception 'a restricted or suspended guardian cannot be designated' using errcode = 'P0422'; end if;
  if (p_designation = 'primary' and sg.is_primary) or (p_designation = 'secondary' and sg.is_secondary) or (p_designation = 'none' and not sg.is_primary and not sg.is_secondary) then
    return jsonb_build_object('status', p_designation, 'replayed', true);
  end if;
  if p_designation = 'primary' then
    select * into other from public.student_guardians where tenant_id = p_tenant_id and student_id = sg.student_id and is_primary and id <> sg.id for update;
    if found then
      if not coalesce(p_replace, false) then raise exception 'another guardian is already primary; confirm the replacement' using errcode = 'P0409'; end if;
      update public.student_guardians set is_primary = false, version = version + 1, updated_at = now() where id = other.id;
      perform private.fam_event(p_tenant_id, other.id, 'designation_changed', p_actor_user_id, jsonb_build_object('to', 'none'));
    end if;
    update public.student_guardians set is_primary = true, is_secondary = false, version = version + 1, updated_at = now() where id = sg.id;
  elsif p_designation = 'secondary' then
    select * into other from public.student_guardians where tenant_id = p_tenant_id and student_id = sg.student_id and is_secondary and id <> sg.id for update;
    if found then
      if not coalesce(p_replace, false) then raise exception 'another guardian is already secondary; confirm the replacement' using errcode = 'P0409'; end if;
      update public.student_guardians set is_secondary = false, version = version + 1, updated_at = now() where id = other.id;
      perform private.fam_event(p_tenant_id, other.id, 'designation_changed', p_actor_user_id, jsonb_build_object('to', 'none'));
    end if;
    update public.student_guardians set is_secondary = true, is_primary = false, version = version + 1, updated_at = now() where id = sg.id;
  else
    update public.student_guardians set is_primary = false, is_secondary = false, version = version + 1, updated_at = now() where id = sg.id;
  end if;
  perform private.fam_event(p_tenant_id, sg.id, 'designation_changed', p_actor_user_id, jsonb_build_object('to', p_designation));
  perform private.audit(p_tenant_id, 'family.link.designation', 'student_guardian', sg.id::text, jsonb_build_object('to', p_designation), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_designation, 'replayed', false);
end $$;
revoke all on function public.set_guardian_designation(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_guardian_designation(uuid, uuid, uuid, text, boolean) to service_role;

create function public.set_guardian_access(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_grants jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g_user uuid; x jsonb; v_cat text; v_n integer := 0;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if private.fam_jt(p_grants) <> 'array' or jsonb_array_length(p_grants) not between 1 and 20 then raise exception 'grants must be a non-empty array' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  select user_id into g_user from public.guardians where tenant_id = p_tenant_id and id = sg.guardian_id;
  if g_user = p_actor_user_id then raise exception 'a guardian cannot change their own access' using errcode = '42501'; end if;
  if sg.verification_status <> 'verified' then raise exception 'access can be set only on a verified link' using errcode = 'P0422'; end if;
  for x in select * from jsonb_array_elements(p_grants) loop
    v_cat := x ->> 'category';
    if private.fam_jt(x) <> 'object' or v_cat is null or not (v_cat = any (private.fam_categories())) or private.fam_jt(x -> 'allowed') <> 'boolean' then raise exception 'each grant needs a known category and a boolean allowed' using errcode = '22023'; end if;
    insert into public.fam_access_grants (tenant_id, link_id, category, allowed, valid_until, granted_by)
    values (p_tenant_id, p_link_id, v_cat, (x ->> 'allowed')::boolean, nullif(x ->> 'valid_until', '')::timestamptz, p_actor_user_id)
    on conflict (tenant_id, link_id, category) do update set allowed = excluded.allowed, valid_until = excluded.valid_until, granted_by = excluded.granted_by, version = public.fam_access_grants.version + 1, updated_at = now();
    v_n := v_n + 1;
  end loop;
  update public.student_guardians set version = version + 1, updated_at = now() where id = sg.id;
  perform private.fam_event(p_tenant_id, sg.id, 'access_changed', p_actor_user_id, jsonb_build_object('grants', p_grants));
  perform private.audit(p_tenant_id, 'family.access.changed', 'student_guardian', sg.id::text, jsonb_build_object('count', v_n), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'updated', v_n);
end $$;
revoke all on function public.set_guardian_access(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.set_guardian_access(uuid, uuid, uuid, jsonb, text) to service_role;

create function public.set_guardian_link_flags(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_can_pickup boolean, p_receives_alerts boolean, p_can_consent boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g_user uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  select user_id into g_user from public.guardians where tenant_id = p_tenant_id and id = sg.guardian_id;
  if g_user = p_actor_user_id then raise exception 'a guardian cannot change their own permissions' using errcode = '42501'; end if;
  if sg.verification_status <> 'verified' then raise exception 'flags can be set only on a verified link' using errcode = 'P0422'; end if;
  if (coalesce(p_can_pickup, false) or coalesce(p_receives_alerts, false) or coalesce(p_can_consent, false)) and private.fam_restricted(p_tenant_id, sg.student_id, sg.guardian_id, array['no_pickup','no_contact','no_info_access'], 'pickup') then
    raise exception 'a custody restriction in force prevents enabling this permission' using errcode = 'P0422';
  end if;
  update public.student_guardians set can_pickup = coalesce(p_can_pickup, can_pickup), receives_alerts = coalesce(p_receives_alerts, receives_alerts), can_consent = coalesce(p_can_consent, can_consent),
    version = version + 1, updated_at = now() where id = sg.id;
  perform private.fam_event(p_tenant_id, sg.id, 'flags_changed', p_actor_user_id, jsonb_build_object('can_pickup', p_can_pickup, 'receives_alerts', p_receives_alerts, 'can_consent', p_can_consent));
  perform private.audit(p_tenant_id, 'family.link.flags', 'student_guardian', sg.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_guardian_link_flags(uuid, uuid, uuid, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.set_guardian_link_flags(uuid, uuid, uuid, boolean, boolean, boolean) to service_role;

create function public.suspend_guardian_link(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  if sg.access_state = 'suspended' then return jsonb_build_object('status', 'suspended', 'replayed', true); end if;
  update public.student_guardians set access_state = 'suspended', can_pickup = false, receives_alerts = false, version = version + 1, updated_at = now() where id = sg.id;
  perform private.fam_event(p_tenant_id, sg.id, 'suspended', p_actor_user_id, jsonb_build_object('reason', p_reason));
  perform private.audit(p_tenant_id, 'family.link.suspended', 'student_guardian', sg.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'suspended', 'replayed', false);
end $$;
revoke all on function public.suspend_guardian_link(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.suspend_guardian_link(uuid, uuid, uuid, text) to service_role;

create function public.restore_guardian_link(p_tenant_id uuid, p_actor_user_id uuid, p_link_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; v_by uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  if sg.access_state <> 'suspended' then return jsonb_build_object('status', sg.access_state, 'replayed', true); end if;
  select actor_user_id into v_by from public.fam_link_events where tenant_id = p_tenant_id and link_id = sg.id and kind = 'suspended' order by created_at desc, id desc limit 1;
  if v_by = p_actor_user_id then raise exception 'maker-checker: a different leader must lift the suspension' using errcode = 'P0422'; end if;
  update public.student_guardians set access_state = 'active', version = version + 1, updated_at = now() where id = sg.id;
  perform private.fam_recompute_access_state(p_tenant_id, sg.student_id);
  perform private.fam_event(p_tenant_id, sg.id, 'restored', p_actor_user_id, jsonb_build_object('reason', p_reason));
  perform private.audit(p_tenant_id, 'family.link.restored', 'student_guardian', sg.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'active', 'replayed', false, 'note', 'pickup and alert permissions stay off until set explicitly');
end $$;
revoke all on function public.restore_guardian_link(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.restore_guardian_link(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- 3. Custody orders and restrictions (maker-checker on activation and on lifting)
-- ===========================================================================
create function public.create_fam_custody_order(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_order_kind text, p_order_ref text, p_issued_by text, p_effective_from date, p_effective_to date,
  p_document_ref text, p_summary text, p_supersedes_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_code text;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_supersedes_id is not null then
    perform 1 from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_supersedes_id and student_id = p_student_id and status = 'active';
    if not found then raise exception 'only an active order for the same child can be superseded' using errcode = 'P0422'; end if;
  end if;
  v_code := private.fam_next_code(p_tenant_id, 'CO', 'fam_custody_orders');
  insert into public.fam_custody_orders (tenant_id, code, student_id, order_kind, order_ref, issued_by, effective_from, effective_to, document_ref, summary, supersedes_id, created_by)
  values (p_tenant_id, v_code, p_student_id, p_order_kind, p_order_ref, p_issued_by, p_effective_from, p_effective_to, p_document_ref, p_summary, p_supersedes_id, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'family.custody.created', 'fam_custody_order', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'draft', 'order_id', v_id, 'code', v_code);
end $$;
revoke all on function public.create_fam_custody_order(uuid, uuid, uuid, text, text, text, date, date, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_fam_custody_order(uuid, uuid, uuid, text, text, text, date, date, text, text, uuid) to service_role;

create function public.add_fam_restriction(p_tenant_id uuid, p_actor_user_id uuid, p_order_id uuid, p_guardian_id uuid, p_kind text, p_categories text[], p_blocks_emergency boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_custody_orders%rowtype; v_id uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  select * into o from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if o.status <> 'draft' then raise exception 'restrictions can be added only to a draft order; create an amendment order instead' using errcode = 'P0414'; end if;
  perform 1 from public.student_guardians where tenant_id = p_tenant_id and student_id = o.student_id and guardian_id = p_guardian_id;
  if not found then raise exception 'the guardian is not linked to this child' using errcode = 'P0422'; end if;
  insert into public.fam_custody_restrictions (tenant_id, order_id, student_id, guardian_id, kind, categories, blocks_emergency, note)
  values (p_tenant_id, o.id, o.student_id, p_guardian_id, p_kind, coalesce(p_categories, '{}'), coalesce(p_blocks_emergency, false), p_note)
  on conflict (tenant_id, order_id, guardian_id, kind) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status', 'exists', 'replayed', true); end if;
  perform private.audit(p_tenant_id, 'family.restriction.added', 'fam_custody_restriction', v_id::text, jsonb_build_object('kind', p_kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'restriction_id', v_id, 'replayed', false);
end $$;
revoke all on function public.add_fam_restriction(uuid, uuid, uuid, uuid, text, text[], boolean, text) from public, anon, authenticated;
grant execute on function public.add_fam_restriction(uuid, uuid, uuid, uuid, text, text[], boolean, text) to service_role;

create function private.fam_apply_restriction_flags(p_tenant uuid, p_student uuid, p_actor uuid) returns void language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  for r in select distinct rs.guardian_id, rs.kind from public.fam_custody_restrictions rs join public.fam_custody_orders o on o.tenant_id = rs.tenant_id and o.id = rs.order_id
            where rs.tenant_id = p_tenant and rs.student_id = p_student and rs.status = 'active' and o.status in ('active','ending_requested') loop
    update public.student_guardians set can_pickup = case when r.kind in ('no_pickup','no_contact','supervised_pickup') then false else can_pickup end,
      receives_alerts = case when r.kind in ('no_contact','no_info_access') then false else receives_alerts end,
      can_consent = case when r.kind in ('no_contact','no_info_access') then false else can_consent end, updated_at = now()
     where tenant_id = p_tenant and student_id = p_student and guardian_id = r.guardian_id;
  end loop;
  perform private.fam_recompute_access_state(p_tenant, p_student);
end $$;
revoke all on function private.fam_apply_restriction_flags(uuid, uuid, uuid) from public, anon, authenticated;

create function public.activate_fam_custody_order(p_tenant_id uuid, p_actor_user_id uuid, p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_custody_orders%rowtype; r record;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  select * into o from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if o.status = 'active' then return jsonb_build_object('status', 'active', 'replayed', true); end if;
  if o.status <> 'draft' then raise exception 'the order is %', o.status using errcode = 'P0409'; end if;
  if o.created_by = p_actor_user_id then raise exception 'maker-checker: a different leader must activate the order' using errcode = 'P0422'; end if;
  if o.supersedes_id is not null then
    update public.fam_custody_orders set status = 'superseded', version = version + 1 where tenant_id = p_tenant_id and id = o.supersedes_id and status = 'active';
    update public.fam_custody_restrictions set status = 'lifted' where tenant_id = p_tenant_id and order_id = o.supersedes_id;
  end if;
  update public.fam_custody_orders set status = 'active', approved_by = p_actor_user_id, approved_at = now(), version = version + 1 where id = o.id;
  perform private.fam_apply_restriction_flags(p_tenant_id, o.student_id, p_actor_user_id);
  for r in select distinct sg.id from public.fam_custody_restrictions rs join public.student_guardians sg on sg.tenant_id = rs.tenant_id and sg.student_id = rs.student_id and sg.guardian_id = rs.guardian_id
            where rs.tenant_id = p_tenant_id and rs.order_id = o.id loop
    perform private.fam_event(p_tenant_id, r.id, 'restricted', p_actor_user_id, jsonb_build_object('order', o.code));
  end loop;
  perform private.audit(p_tenant_id, 'family.custody.activated', 'fam_custody_order', o.id::text, jsonb_build_object('code', o.code), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'family.custody.activated', jsonb_build_object('contract', 'family-event.v1', 'student_id', o.student_id, 'order_id', o.id), 'fam-custody-act:' || o.id::text);
  return jsonb_build_object('status', 'active', 'replayed', false);
end $$;
revoke all on function public.activate_fam_custody_order(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.activate_fam_custody_order(uuid, uuid, uuid) to service_role;

create function public.cancel_fam_custody_order(p_tenant_id uuid, p_actor_user_id uuid, p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_custody_orders%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  select * into o from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if o.status = 'cancelled' then return jsonb_build_object('status', 'cancelled', 'replayed', true); end if;
  if o.status <> 'draft' then raise exception 'only a draft order can be cancelled; an active order must be ended' using errcode = 'P0409'; end if;
  update public.fam_custody_orders set status = 'cancelled', version = version + 1 where id = o.id;
  update public.fam_custody_restrictions set status = 'lifted' where tenant_id = p_tenant_id and order_id = o.id;
  return jsonb_build_object('status', 'cancelled', 'replayed', false);
end $$;
revoke all on function public.cancel_fam_custody_order(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.cancel_fam_custody_order(uuid, uuid, uuid) to service_role;

create function public.request_end_fam_custody_order(p_tenant_id uuid, p_actor_user_id uuid, p_order_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_custody_orders%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into o from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if o.status = 'ending_requested' then return jsonb_build_object('status', 'ending_requested', 'replayed', true); end if;
  if o.status <> 'active' then raise exception 'the order is %', o.status using errcode = 'P0409'; end if;
  update public.fam_custody_orders set status = 'ending_requested', end_requested_by = p_actor_user_id, end_reason = p_reason, version = version + 1 where id = o.id;
  perform private.audit(p_tenant_id, 'family.custody.end_requested', 'fam_custody_order', o.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'ending_requested', 'replayed', false);
end $$;
revoke all on function public.request_end_fam_custody_order(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_end_fam_custody_order(uuid, uuid, uuid, text) to service_role;

create function public.decide_end_fam_custody_order(p_tenant_id uuid, p_actor_user_id uuid, p_order_id uuid, p_decision text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_custody_orders%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_decision not in ('approve','reject') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into o from public.fam_custody_orders where tenant_id = p_tenant_id and id = p_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;
  if (p_decision = 'approve' and o.status = 'ended') or (p_decision = 'reject' and o.status = 'active') then return jsonb_build_object('status', o.status, 'replayed', true); end if;
  if o.status <> 'ending_requested' then raise exception 'the order is %', o.status using errcode = 'P0409'; end if;
  if o.end_requested_by = p_actor_user_id then raise exception 'maker-checker: a different leader must decide' using errcode = 'P0422'; end if;
  if p_decision = 'reject' then
    update public.fam_custody_orders set status = 'active', end_requested_by = null, end_reason = null, version = version + 1 where id = o.id;
    return jsonb_build_object('status', 'active', 'replayed', false);
  end if;
  update public.fam_custody_orders set status = 'ended', ended_by = p_actor_user_id, ended_at = now(), version = version + 1 where id = o.id;
  update public.fam_custody_restrictions set status = 'lifted' where tenant_id = p_tenant_id and order_id = o.id;
  perform private.fam_recompute_access_state(p_tenant_id, o.student_id);
  perform private.audit(p_tenant_id, 'family.custody.ended', 'fam_custody_order', o.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'family.custody.ended', jsonb_build_object('contract', 'family-event.v1', 'student_id', o.student_id, 'order_id', o.id), 'fam-custody-end:' || o.id::text);
  return jsonb_build_object('status', 'ended', 'replayed', false, 'note', 'pickup and alert permissions stay off until set explicitly');
end $$;
revoke all on function public.decide_end_fam_custody_order(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.decide_end_fam_custody_order(uuid, uuid, uuid, text) to service_role;

create function public.expire_fam_custody_orders(p_tenant_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r record; v_n integer := 0;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  for r in select id, student_id from public.fam_custody_orders where tenant_id = p_tenant_id and status in ('active','ending_requested') and effective_to is not null and effective_to < current_date for update skip locked loop
    update public.fam_custody_orders set status = 'expired', version = version + 1 where id = r.id;
    update public.fam_custody_restrictions set status = 'lifted' where tenant_id = p_tenant_id and order_id = r.id;
    perform private.fam_recompute_access_state(p_tenant_id, r.student_id);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('status', 'applied', 'expired', v_n);
end $$;
revoke all on function public.expire_fam_custody_orders(uuid, uuid) from public, anon, authenticated;
grant execute on function public.expire_fam_custody_orders(uuid, uuid) to service_role;

-- ===========================================================================
-- 4. Emergency contacts and authorised pickup persons
-- ===========================================================================
create function public.save_fam_emergency_contact(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_contact_id uuid, p_full_name text, p_phone text, p_relationship text, p_priority integer, p_guardian_id uuid, p_notes text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_kind text; v_gid uuid; v_n integer; v_id uuid;
begin
  if private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']) then v_kind := 'staff';
  else
    select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id;
    if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) or private.fam_access_reason(p_tenant_id, p_student_id, v_gid, 'emergency', 'access') <> 'allowed' then raise exception 'not permitted' using errcode = '42501'; end if;
    v_kind := 'guardian_self';
  end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_emerg:' || p_student_id::text, 0));
  if p_contact_id is null then
    select count(*) into v_n from public.fam_emergency_contacts where tenant_id = p_tenant_id and student_id = p_student_id and status = 'active';
    if v_n >= (private.fam_cfg(p_tenant_id) ->> 'max_emergency_contacts')::integer then raise exception 'the maximum number of emergency contacts is reached' using errcode = 'P0422'; end if;
    insert into public.fam_emergency_contacts (tenant_id, student_id, guardian_id, full_name, phone, relationship, priority, notes, created_by)
    values (p_tenant_id, p_student_id, p_guardian_id, btrim(p_full_name), p_phone, p_relationship, p_priority, p_notes, p_actor_user_id) returning id into v_id;
  else
    update public.fam_emergency_contacts set guardian_id = p_guardian_id, full_name = btrim(p_full_name), phone = p_phone, relationship = p_relationship, priority = p_priority, notes = p_notes, updated_at = now()
     where tenant_id = p_tenant_id and id = p_contact_id and student_id = p_student_id and status = 'active' returning id into v_id;
    if v_id is null then raise exception 'contact not found' using errcode = 'P0404'; end if;
  end if;
  perform private.audit(p_tenant_id, 'family.emergency.saved', 'fam_emergency_contact', v_id::text, '{}'::jsonb, p_actor_user_id, v_kind);
  return jsonb_build_object('status', 'applied', 'contact_id', v_id);
end $$;
revoke all on function public.save_fam_emergency_contact(uuid, uuid, uuid, uuid, text, text, text, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.save_fam_emergency_contact(uuid, uuid, uuid, uuid, text, text, text, integer, uuid, text) to service_role;

create function public.remove_fam_emergency_contact(p_tenant_id uuid, p_actor_user_id uuid, p_contact_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_emergency_contacts%rowtype; v_gid uuid;
begin
  select * into c from public.fam_emergency_contacts where tenant_id = p_tenant_id and id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0404'; end if;
  if not private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']) then
    select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id;
    if v_gid is null or private.fam_access_reason(p_tenant_id, c.student_id, v_gid, 'emergency', 'access') <> 'allowed' then raise exception 'not permitted' using errcode = '42501'; end if;
  end if;
  if c.status = 'removed' then return jsonb_build_object('status', 'removed', 'replayed', true); end if;
  update public.fam_emergency_contacts set status = 'removed', updated_at = now() where id = c.id;
  perform private.audit(p_tenant_id, 'family.emergency.removed', 'fam_emergency_contact', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'removed', 'replayed', false);
end $$;
revoke all on function public.remove_fam_emergency_contact(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_fam_emergency_contact(uuid, uuid, uuid) to service_role;

create function public.request_fam_pickup_person(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_person_name text, p_phone text, p_relationship text, p_id_proof_kind text, p_id_proof_hint text,
  p_photo_ref text, p_valid_from date, p_valid_to date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_gid uuid; v_n integer; v_id uuid; v_cfg jsonb := private.fam_cfg(p_tenant_id); v_from date := coalesce(p_valid_from, current_date);
begin
  if not private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']) then
    select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id;
    if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) or private.fam_access_reason(p_tenant_id, p_student_id, v_gid, 'pickup', 'access') <> 'allowed'
       or private.fam_access_reason(p_tenant_id, p_student_id, v_gid, 'pickup', 'pickup') <> 'allowed' then raise exception 'not permitted' using errcode = '42501'; end if;
  end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_valid_to is null or p_valid_to < v_from or p_valid_to > current_date + ((v_cfg ->> 'pickup_max_validity_days')::integer) then raise exception 'the validity period is outside the school limit' using errcode = '22003'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_pickup:' || p_student_id::text, 0));
  select count(*) into v_n from public.fam_pickup_authorizations where tenant_id = p_tenant_id and student_id = p_student_id and status in ('pending','active') and valid_to >= current_date;
  if v_n >= (v_cfg ->> 'max_pickup_persons')::integer then raise exception 'the maximum number of pickup persons is reached' using errcode = 'P0422'; end if;
  insert into public.fam_pickup_authorizations (tenant_id, student_id, guardian_id, person_name, phone, relationship, id_proof_kind, id_proof_hint, photo_ref, valid_from, valid_to, requested_by)
  values (p_tenant_id, p_student_id, v_gid, btrim(p_person_name), p_phone, p_relationship, p_id_proof_kind, p_id_proof_hint, p_photo_ref, v_from, p_valid_to, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'family.pickup.requested', 'fam_pickup_authorization', v_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'pending', 'pickup_id', v_id);
end $$;
revoke all on function public.request_fam_pickup_person(uuid, uuid, uuid, text, text, text, text, text, text, date, date) from public, anon, authenticated;
grant execute on function public.request_fam_pickup_person(uuid, uuid, uuid, text, text, text, text, text, text, date, date) to service_role;

create function public.decide_fam_pickup_person(p_tenant_id uuid, p_actor_user_id uuid, p_pickup_id uuid, p_decision text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.fam_pickup_authorizations%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_decision not in ('approve','reject') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into p from public.fam_pickup_authorizations where tenant_id = p_tenant_id and id = p_pickup_id for update;
  if not found then raise exception 'pickup person not found' using errcode = 'P0404'; end if;
  if (p_decision = 'approve' and p.status = 'active') or (p_decision = 'reject' and p.status = 'rejected') then return jsonb_build_object('status', p.status, 'replayed', true); end if;
  if p.status <> 'pending' then raise exception 'the request is %', p.status using errcode = 'P0409'; end if;
  if p.requested_by = p_actor_user_id then raise exception 'maker-checker: the approver must differ from the requester' using errcode = 'P0422'; end if;
  update public.fam_pickup_authorizations set status = case when p_decision = 'approve' then 'active' else 'rejected' end, decided_by = p_actor_user_id, decided_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'family.pickup.' || p_decision, 'fam_pickup_authorization', p.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', case when p_decision = 'approve' then 'active' else 'rejected' end, 'replayed', false);
end $$;
revoke all on function public.decide_fam_pickup_person(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.decide_fam_pickup_person(uuid, uuid, uuid, text) to service_role;

create function public.revoke_fam_pickup_person(p_tenant_id uuid, p_actor_user_id uuid, p_pickup_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.fam_pickup_authorizations%rowtype;
begin
  if not private.fam_safe_text(p_reason, 3, 300) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into p from public.fam_pickup_authorizations where tenant_id = p_tenant_id and id = p_pickup_id for update;
  if not found then raise exception 'pickup person not found' using errcode = 'P0404'; end if;
  if not private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']) and p.requested_by <> p_actor_user_id then raise exception 'not permitted' using errcode = '42501'; end if;
  if p.status = 'revoked' then return jsonb_build_object('status', 'revoked', 'replayed', true); end if;
  if p.status not in ('pending','active') then raise exception 'the request is %', p.status using errcode = 'P0409'; end if;
  update public.fam_pickup_authorizations set status = 'revoked', revoked_reason = p_reason, decided_at = now() where id = p.id;
  perform private.audit(p_tenant_id, 'family.pickup.revoked', 'fam_pickup_authorization', p.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'revoked', 'replayed', false);
end $$;
revoke all on function public.revoke_fam_pickup_person(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.revoke_fam_pickup_person(uuid, uuid, uuid, text) to service_role;

-- Pickup decision for the gate: a guardian (verified link, no restriction) OR a nominated person (active, in date, ID checked, nominator not restricted).
create function public.check_fam_pickup(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_pickup_id uuid, p_guardian_id uuid, p_id_verified boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_reason text := 'allowed'; v_supervised boolean := false; v_gid uuid; p public.fam_pickup_authorizations%rowtype; v_nom uuid; v_nr text;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if (p_pickup_id is null) = (p_guardian_id is null) then raise exception 'give either a pickup person or a guardian' using errcode = '22023'; end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_guardian_id is not null then
    v_gid := p_guardian_id;
    v_reason := private.fam_access_reason(p_tenant_id, p_student_id, p_guardian_id, 'pickup', 'pickup');
    if v_reason = 'allowed' and not coalesce(p_id_verified, false) then v_reason := 'id_check_required'; end if;
    v_supervised := private.fam_restricted(p_tenant_id, p_student_id, p_guardian_id, array['supervised_pickup'], 'pickup');
  else
    select * into p from public.fam_pickup_authorizations where tenant_id = p_tenant_id and id = p_pickup_id and student_id = p_student_id;
    if not found then v_reason := 'unknown_person';
    elsif p.status <> 'active' then v_reason := 'authorisation_' || p.status;
    elsif current_date < p.valid_from or current_date > p.valid_to then v_reason := 'authorisation_out_of_date';
    elsif not coalesce(p_id_verified, false) then v_reason := 'id_check_required';
    else
      if exists (select 1 from public.fam_cases c where c.tenant_id = p_tenant_id and c.student_id = p_student_id and c.protective_hold and c.status <> 'resolved' and c.guardian_id is null) then v_reason := 'protective_hold'; end if;
      select g.id into v_nom from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p.requested_by;
      if v_reason = 'allowed' and v_nom is not null then
        v_nr := private.fam_access_reason(p_tenant_id, p_student_id, v_nom, 'pickup', 'pickup');
        if v_nr not in ('allowed','pickup_not_allowed') then v_reason := 'nominator_restricted'; end if;
      end if;
    end if;
  end if;
  insert into public.fam_access_log (tenant_id, student_id, guardian_id, actor_user_id, category, purpose, decision, reason)
  values (p_tenant_id, p_student_id, v_gid, p_actor_user_id, 'pickup', 'pickup check at the gate', case when v_reason = 'allowed' then 'allow' else 'deny' end, v_reason);
  return jsonb_build_object('contract', 'guardian-pickup.v1', 'allowed', v_reason = 'allowed', 'reason', v_reason, 'supervised', v_supervised and v_reason = 'allowed');
end $$;
revoke all on function public.check_fam_pickup(uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.check_fam_pickup(uuid, uuid, uuid, uuid, uuid, boolean) to service_role;

-- ===========================================================================
-- 5. Households and student relations
-- ===========================================================================
create function public.create_fam_household(p_tenant_id uuid, p_actor_user_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_code text;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  v_code := private.fam_next_code(p_tenant_id, 'HH', 'fam_households');
  insert into public.fam_households (tenant_id, code, name, created_by) values (p_tenant_id, v_code, btrim(p_name), p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'family.household.created', 'fam_household', v_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'household_id', v_id, 'code', v_code);
end $$;
revoke all on function public.create_fam_household(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.create_fam_household(uuid, uuid, text) to service_role;

create function public.add_fam_household_member(p_tenant_id uuid, p_actor_user_id uuid, p_household_id uuid, p_student_id uuid, p_guardian_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.fam_households%rowtype; v_id uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if (p_student_id is null) = (p_guardian_id is null) then raise exception 'give either a student or a guardian' using errcode = '22023'; end if;
  select * into h from public.fam_households where tenant_id = p_tenant_id and id = p_household_id for share;
  if not found or h.status <> 'active' then raise exception 'household not found' using errcode = 'P0404'; end if;
  if p_guardian_id is not null then perform 1 from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id and status = 'active'; if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if; end if;
  insert into public.fam_household_members (tenant_id, household_id, student_id, guardian_id, added_by) values (p_tenant_id, p_household_id, p_student_id, p_guardian_id, p_actor_user_id)
  on conflict do nothing returning id into v_id;
  return jsonb_build_object('status', 'applied', 'replayed', v_id is null);
end $$;
revoke all on function public.add_fam_household_member(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.add_fam_household_member(uuid, uuid, uuid, uuid, uuid) to service_role;

create function public.remove_fam_household_member(p_tenant_id uuid, p_actor_user_id uuid, p_member_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  delete from public.fam_household_members where tenant_id = p_tenant_id and id = p_member_id;
  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'applied', 'removed', v_n);
end $$;
revoke all on function public.remove_fam_household_member(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_fam_household_member(uuid, uuid, uuid) to service_role;

-- Derive a household from the verified guardian links: siblings are the children who share a verified guardian.
create function public.build_fam_household(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_households uuid[]; v_h uuid; v_code text; v_name text; v_added integer := 0; r record;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_student:' || p_student_id::text, 0));
  select coalesce(array_agg(distinct hm.household_id), '{}') into v_households
    from public.fam_household_members hm join public.fam_households h on h.tenant_id = hm.tenant_id and h.id = hm.household_id and h.status = 'active'
   where hm.tenant_id = p_tenant_id and (hm.student_id = p_student_id or hm.guardian_id in (select sg.guardian_id from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status = 'verified'));
  if cardinality(v_households) > 1 then raise exception 'this family appears in more than one household; resolve with a household merge' using errcode = 'P0409'; end if;
  if cardinality(v_households) = 1 then v_h := v_households[1];
  else
    select 'Household of ' || s.full_name into v_name from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id;
    v_code := private.fam_next_code(p_tenant_id, 'HH', 'fam_households');
    insert into public.fam_households (tenant_id, code, name, created_by) values (p_tenant_id, v_code, left(v_name, 120), p_actor_user_id) returning id into v_h;
  end if;
  for r in
    select sg.guardian_id as gid, null::uuid as sid from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status = 'verified'
    union select null, p_student_id
    union select null, sg2.student_id from public.student_guardians sg1 join public.student_guardians sg2 on sg2.tenant_id = sg1.tenant_id and sg2.guardian_id = sg1.guardian_id and sg2.verification_status = 'verified'
           where sg1.tenant_id = p_tenant_id and sg1.student_id = p_student_id and sg1.verification_status = 'verified'
  loop
    insert into public.fam_household_members (tenant_id, household_id, student_id, guardian_id, added_by) values (p_tenant_id, v_h, r.sid, r.gid, p_actor_user_id) on conflict do nothing;
    if found then v_added := v_added + 1; end if;
  end loop;
  perform private.audit(p_tenant_id, 'family.household.built', 'fam_household', v_h::text, jsonb_build_object('added', v_added), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'household_id', v_h, 'added', v_added);
end $$;
revoke all on function public.build_fam_household(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.build_fam_household(uuid, uuid, uuid) to service_role;

create function public.set_fam_student_relation(p_tenant_id uuid, p_actor_user_id uuid, p_student_a uuid, p_student_b uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_a uuid := least(p_student_a, p_student_b); v_b uuid := greatest(p_student_a, p_student_b);
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_student_a = p_student_b then raise exception 'a student cannot be related to themselves' using errcode = '22023'; end if;
  insert into public.fam_student_relations (tenant_id, student_a, student_b, kind, created_by) values (p_tenant_id, v_a, v_b, p_kind, p_actor_user_id)
  on conflict (tenant_id, student_a, student_b) do update set kind = excluded.kind;
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_fam_student_relation(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_fam_student_relation(uuid, uuid, uuid, uuid, text) to service_role;

create function public.remove_fam_student_relation(p_tenant_id uuid, p_actor_user_id uuid, p_student_a uuid, p_student_b uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  delete from public.fam_student_relations where tenant_id = p_tenant_id and student_a = least(p_student_a, p_student_b) and student_b = greatest(p_student_a, p_student_b);
  get diagnostics v_n = row_count;
  return jsonb_build_object('status', 'applied', 'removed', v_n);
end $$;
revoke all on function public.remove_fam_student_relation(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_fam_student_relation(uuid, uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- 6. Disputed relationships and safeguarding cases
-- ===========================================================================
create function public.open_fam_case(p_tenant_id uuid, p_actor_user_id uuid, p_kind text, p_student_id uuid, p_guardian_id uuid, p_link_id uuid, p_severity text, p_summary text, p_protective_hold boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_code text; sg public.student_guardians%rowtype; v_before text;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if coalesce(p_protective_hold, false) then perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']); end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_link_id is not null then
    select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = p_link_id and student_id = p_student_id for update;
    if not found then raise exception 'link not found for this child' using errcode = 'P0404'; end if;
  end if;
  if p_kind = 'relationship_dispute' and p_link_id is null then raise exception 'a relationship dispute must name the link' using errcode = '22023'; end if;
  v_code := private.fam_next_code(p_tenant_id, 'CASE', 'fam_cases');
  if p_kind = 'relationship_dispute' and sg.verification_status in ('pending','verified') then
    v_before := sg.verification_status;
    update public.student_guardians set verification_status = 'disputed', status_before_dispute = v_before, version = version + 1, updated_at = now() where id = sg.id;
    perform private.fam_event(p_tenant_id, sg.id, 'disputed', p_actor_user_id, jsonb_build_object('case', v_code));
  end if;
  insert into public.fam_cases (tenant_id, code, kind, student_id, guardian_id, link_id, severity, summary, protective_hold, link_status_before, opened_by)
  values (p_tenant_id, v_code, p_kind, p_student_id, coalesce(p_guardian_id, sg.guardian_id), p_link_id, coalesce(p_severity, 'medium'), p_summary, coalesce(p_protective_hold, false), v_before, p_actor_user_id) returning id into v_id;
  insert into public.fam_case_events (tenant_id, case_id, kind, actor_user_id, note) values (p_tenant_id, v_id, 'opened', p_actor_user_id, null);
  perform private.audit(p_tenant_id, 'family.case.opened', 'fam_case', v_id::text, jsonb_build_object('kind', p_kind, 'code', v_code), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'family.case.opened', jsonb_build_object('contract', 'family-event.v1', 'student_id', p_student_id, 'case_id', v_id, 'kind', p_kind, 'severity', coalesce(p_severity, 'medium')), 'fam-case-open:' || v_id::text);
  return jsonb_build_object('status', 'open', 'case_id', v_id, 'code', v_code);
end $$;
revoke all on function public.open_fam_case(uuid, uuid, text, uuid, uuid, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.open_fam_case(uuid, uuid, text, uuid, uuid, uuid, text, text, boolean) to service_role;

create function public.add_fam_case_note(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_note, 2, 1000) then raise exception 'invalid note' using errcode = '22023'; end if;
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'resolved' then raise exception 'the case is resolved' using errcode = 'P0414'; end if;
  insert into public.fam_case_events (tenant_id, case_id, kind, actor_user_id, note) values (p_tenant_id, c.id, 'note', p_actor_user_id, p_note);
  if c.status = 'open' then update public.fam_cases set status = 'under_review', version = version + 1 where id = c.id; end if;
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.add_fam_case_note(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.add_fam_case_note(uuid, uuid, uuid, text) to service_role;

create function public.set_fam_case_hold(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_hold boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'resolved' then raise exception 'the case is resolved' using errcode = 'P0414'; end if;
  if c.protective_hold = coalesce(p_hold, false) then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  if not coalesce(p_hold, false) and c.opened_by = p_actor_user_id then raise exception 'maker-checker: a different leader must lift the hold' using errcode = 'P0422'; end if;
  update public.fam_cases set protective_hold = coalesce(p_hold, false), version = version + 1 where id = c.id;
  insert into public.fam_case_events (tenant_id, case_id, kind, actor_user_id, note) values (p_tenant_id, c.id, 'hold_changed', p_actor_user_id, p_reason);
  perform private.audit(p_tenant_id, 'family.case.hold', 'fam_case', c.id::text, jsonb_build_object('hold', coalesce(p_hold, false)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false);
end $$;
revoke all on function public.set_fam_case_hold(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.set_fam_case_hold(uuid, uuid, uuid, boolean, text) to service_role;

create function public.escalate_fam_case(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_note, 5, 1000) then raise exception 'a note is required' using errcode = '22023'; end if;
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'escalated' then return jsonb_build_object('status', 'escalated', 'replayed', true); end if;
  if c.status = 'resolved' then raise exception 'the case is resolved' using errcode = 'P0414'; end if;
  update public.fam_cases set status = 'escalated', handoff_status = 'pending', version = version + 1 where id = c.id;
  insert into public.fam_case_events (tenant_id, case_id, kind, actor_user_id, note) values (p_tenant_id, c.id, 'escalated', p_actor_user_id, p_note);
  perform private.audit(p_tenant_id, 'family.case.escalated', 'fam_case', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'escalated', 'replayed', false);
end $$;
revoke all on function public.escalate_fam_case(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.escalate_fam_case(uuid, uuid, uuid, text) to service_role;

create function public.resolve_fam_case(p_tenant_id uuid, p_actor_user_id uuid, p_case_id uuid, p_outcome text, p_resolution text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype; sg public.student_guardians%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_outcome not in ('restore_link','revoke_link','no_change') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_resolution, 5, 1000) then raise exception 'a resolution note is required' using errcode = '22023'; end if;
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.status = 'resolved' then return jsonb_build_object('status', 'resolved', 'replayed', true, 'outcome', c.outcome); end if;
  if c.opened_by = p_actor_user_id then raise exception 'maker-checker: the resolver must differ from the person who opened the case' using errcode = 'P0422'; end if;
  if p_outcome in ('restore_link','revoke_link') and c.link_id is null then raise exception 'this case has no link to act on' using errcode = 'P0422'; end if;
  if c.link_id is not null then
    select * into sg from public.student_guardians where tenant_id = p_tenant_id and id = c.link_id for update;
    if p_outcome = 'restore_link' then
      if sg.verification_status = 'disputed' then
        update public.student_guardians set verification_status = coalesce(c.link_status_before, 'verified'), status_before_dispute = null, version = version + 1, updated_at = now() where id = sg.id;
        perform private.fam_event(p_tenant_id, sg.id, 'dispute_resolved', p_actor_user_id, jsonb_build_object('outcome', 'restored'));
      end if;
    elsif p_outcome = 'revoke_link' then
      if sg.verification_status <> 'revoked' then perform private.fam_do_revoke(p_tenant_id, sg.id, p_actor_user_id, 'revoked on resolution of case ' || c.code); end if;
    elsif sg.verification_status = 'disputed' then
      raise exception 'a disputed link must be restored or revoked' using errcode = 'P0422';
    end if;
  end if;
  update public.fam_cases set status = 'resolved', outcome = p_outcome, resolution = p_resolution, resolved_by = p_actor_user_id, resolved_at = now(), protective_hold = false, version = version + 1 where id = c.id;
  insert into public.fam_case_events (tenant_id, case_id, kind, actor_user_id, note) values (p_tenant_id, c.id, 'resolved', p_actor_user_id, p_resolution);
  perform private.audit(p_tenant_id, 'family.case.resolved', 'fam_case', c.id::text, jsonb_build_object('outcome', p_outcome), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'family.case.resolved', jsonb_build_object('contract', 'family-event.v1', 'student_id', c.student_id, 'case_id', c.id, 'outcome', p_outcome), 'fam-case-res:' || c.id::text);
  return jsonb_build_object('status', 'resolved', 'replayed', false, 'outcome', p_outcome);
end $$;
revoke all on function public.resolve_fam_case(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.resolve_fam_case(uuid, uuid, uuid, text, text) to service_role;

create function public.list_fam_cases(p_tenant_id uuid, p_actor_user_id uuid, p_status text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_rows jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_rows from (
    select c.id, c.code, c.kind, c.student_id, c.guardian_id, c.link_id, c.severity, c.status, c.protective_hold, c.handoff_status, c.created_at, c.summary
      from public.fam_cases c where c.tenant_id = p_tenant_id and (p_status is null or c.status = p_status) order by c.created_at desc limit p_limit) x;
  perform private.audit(p_tenant_id, 'family.case.listed', 'fam_case', 'list', '{}'::jsonb, p_actor_user_id, 'staff');
  return v_rows;
end $$;
revoke all on function public.list_fam_cases(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.list_fam_cases(uuid, uuid, text, integer) to service_role;

-- Module 34 hand-off (fail-closed: nothing is handed out while the safeguarding adapter is unavailable).
create function public.claim_fam_safeguarding_handoffs(p_tenant_id uuid, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_items jsonb;
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then raise exception 'limit must be 1-50' using errcode = '22003'; end if;
  if not private.fam_adapter_up(p_tenant_id, 'safeguarding') then return jsonb_build_object('adapter', 'unavailable', 'items', '[]'::jsonb); end if;
  with picked as (
    select id from public.fam_cases where tenant_id = p_tenant_id and handoff_status in ('pending','claimed') and (handoff_status = 'pending' or handoff_lease_until < now())
     order by created_at limit p_limit for update skip locked),
  upd as (
    update public.fam_cases c set handoff_status = 'claimed', handoff_lease_until = now() + interval '10 minutes' from picked where c.id = picked.id
    returning c.id, c.code, c.kind, c.student_id, c.guardian_id, c.severity, c.summary, c.protective_hold)
  select coalesce(jsonb_agg(to_jsonb(upd)), '[]'::jsonb) into v_items from upd;
  return jsonb_build_object('adapter', 'available', 'contract', 'family-safeguarding-handoff.v1', 'items', v_items);
end $$;
revoke all on function public.claim_fam_safeguarding_handoffs(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_fam_safeguarding_handoffs(uuid, integer) to service_role;

create function public.ack_fam_safeguarding_handoff(p_tenant_id uuid, p_case_id uuid, p_external_ref text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_cases%rowtype;
begin
  select * into c from public.fam_cases where tenant_id = p_tenant_id and id = p_case_id for update;
  if not found then raise exception 'case not found' using errcode = 'P0404'; end if;
  if c.handoff_status = 'acknowledged' then return jsonb_build_object('status', 'acknowledged', 'replayed', true); end if;
  if c.handoff_status <> 'claimed' then raise exception 'the case is not claimed' using errcode = 'P0409'; end if;
  if not private.fam_private_key_ok(p_external_ref) then raise exception 'invalid reference' using errcode = '22023'; end if;
  update public.fam_cases set handoff_status = 'acknowledged', handoff_ref = p_external_ref, handoff_lease_until = null, version = version + 1 where id = c.id;
  insert into public.fam_case_events (tenant_id, case_id, kind, note) values (p_tenant_id, c.id, 'handoff_acknowledged', null);
  return jsonb_build_object('status', 'acknowledged', 'replayed', false);
end $$;
revoke all on function public.ack_fam_safeguarding_handoff(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ack_fam_safeguarding_handoff(uuid, uuid, text) to service_role;

-- ===========================================================================
-- 7. The guardian access contract (parent portal, gate, attendance, results, fees, report cards, communication)
-- ===========================================================================
create function public.authorize_guardian_access(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_category text, p_purpose text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_gid uuid; v_reason text; v_link uuid;
begin
  if p_category is null or not (p_category = any (private.fam_categories())) then raise exception 'unknown category' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_purpose, 3, 200) then raise exception 'a purpose is required' using errcode = '22023'; end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id and g.status = 'active';
  if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then v_reason := 'not_a_guardian';
  else v_reason := private.fam_access_reason(p_tenant_id, p_student_id, v_gid, p_category, 'access'); end if;
  if v_reason <> 'allowed' or coalesce((private.fam_cfg(p_tenant_id) ->> 'access_log_allows')::boolean, true) then
    insert into public.fam_access_log (tenant_id, student_id, guardian_id, actor_user_id, category, purpose, decision, reason)
    values (p_tenant_id, p_student_id, v_gid, p_actor_user_id, p_category, p_purpose, case when v_reason = 'allowed' then 'allow' else 'deny' end, v_reason);
  end if;
  if v_reason = 'allowed' then select id into v_link from public.student_guardians where tenant_id = p_tenant_id and student_id = p_student_id and guardian_id = v_gid; end if;
  return jsonb_build_object('contract', 'guardian-access.v1', 'allowed', v_reason = 'allowed', 'reason', v_reason, 'guardian_id', case when v_reason = 'allowed' then v_gid end, 'link_id', v_link, 'category', p_category);
end $$;
revoke all on function public.authorize_guardian_access(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.authorize_guardian_access(uuid, uuid, uuid, text, text) to service_role;

create function public.list_guardian_children(p_tenant_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_gid uuid; v_out jsonb := '[]'::jsonb; r record; v_cats jsonb; c text;
begin
  select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id and g.status = 'active';
  if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then return v_out; end if;
  for r in select sg.id, sg.student_id, sg.relationship, sg.is_primary, sg.is_secondary from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.guardian_id = v_gid and sg.verification_status = 'verified' order by sg.created_at loop
    if private.fam_access_reason(p_tenant_id, r.student_id, v_gid, 'basic', 'access') <> 'allowed' then continue; end if;
    v_cats := '[]'::jsonb;
    foreach c in array private.fam_categories() loop
      if private.fam_access_reason(p_tenant_id, r.student_id, v_gid, c, 'access') = 'allowed' then v_cats := v_cats || to_jsonb(c); end if;
    end loop;
    v_out := v_out || jsonb_build_object('student_id', r.student_id, 'link_id', r.id, 'relationship', r.relationship, 'designation', case when r.is_primary then 'primary' when r.is_secondary then 'secondary' else 'none' end, 'categories', v_cats);
  end loop;
  return v_out;
end $$;
revoke all on function public.list_guardian_children(uuid, uuid) from public, anon, authenticated;
grant execute on function public.list_guardian_children(uuid, uuid) to service_role;
