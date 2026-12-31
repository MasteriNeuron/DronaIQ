-- Platform hardening: M25 document access must honour the parent record that restricts a document.
--
-- Before this migration M25's decision (private.doc_decide) looked only at the document's own visibility, role, owner, share and subject.
-- A document linked to a safeguarding case (M34 sg_documents) or a support record (M34 sup_documents) could therefore be opened by anyone M25 already
-- allowed (a role holder, the uploader, a share grantee) even though they are not a member of the case, and a revoked case member who had uploaded the
-- file kept access. The link-list permission in M34 was the only check, and M25 serves the file bytes.
--
-- Rules added (M25 stays the owner of storage and signed access; the parent module stays the owner of who may see its record):
--   * M34 safeguarding case document: access is decided ONLY by M34 case access (lead or investigator: view, download, manage; reviewer or break-glass: view, download).
--     Nothing else grants it: not a principal, an administrator, the uploader, a share, or the person the concern is about. Never shareable.
--     Revoking case access takes effect on the next request because the decision is made on every read.
--   * M34 support record document: access only for someone who holds manage-level access to a linked profile, plan, meeting or referral.
--   * M38 restricted attachment: in addition to M25's own decision, the person must hold the helpdesk document-reviewer or administrator duty.
--   * M37 confidential evidence: in addition to M25's own decision, the person must hold a compliance duty or own the evidence.
-- Denials return the same "not authorised" result as any other refusal and are logged by the caller (docs_file_authorize_v1 / docs_get_v1).
--
-- Recovery: create or replace private.doc_decide with the body from 20261219025003_documents_vault.sql and drop private.doc_parent_gate.

create function private.doc_parent_gate(p_tenant uuid, p_actor uuid, p_doc uuid, p_action text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.sg_cases; lvl text; r record; v_ok boolean;
begin
  if exists (select 1 from public.sg_documents x where x.tenant_id = p_tenant and x.document_id = p_doc) then
    if p_action = 'share' then return jsonb_build_object('allowed', false, 'reason', 'restricted_record'); end if;
    for c in select k.* from public.sg_documents x join public.sg_cases k on k.tenant_id = x.tenant_id and k.id = x.case_id where x.tenant_id = p_tenant and x.document_id = p_doc loop
      lvl := private.sg_level(p_tenant, p_actor, c);
      if lvl in ('lead', 'work') or (lvl in ('read', 'glass') and p_action in ('view', 'download')) then return jsonb_build_object('allowed', true, 'via', 'safeguarding_case'); end if;
    end loop;
    return jsonb_build_object('allowed', false, 'reason', 'restricted_record');
  end if;
  if exists (select 1 from public.sup_documents x where x.tenant_id = p_tenant and x.document_id = p_doc) then
    if p_action = 'share' then return jsonb_build_object('allowed', false, 'reason', 'restricted_record'); end if;
    for r in select x.ref_type, x.ref_id from public.sup_documents x where x.tenant_id = p_tenant and x.document_id = p_doc loop
      v_ok := false;
      begin perform private.sup_doc_scope(p_tenant, p_actor, r.ref_type, r.ref_id, false); v_ok := true; exception when others then v_ok := false; end;
      if v_ok then return jsonb_build_object('allowed', true, 'via', 'support_record'); end if;
    end loop;
    return jsonb_build_object('allowed', false, 'reason', 'restricted_record');
  end if;
  -- additional restrictions (M25's own decision still has to allow)
  for r in select t.campus_id from public.hdk_attachments a join public.hdk_tickets t on t.tenant_id = a.tenant_id and t.id = a.ticket_id
            where a.tenant_id = p_tenant and a.document_id = p_doc and a.classification = 'restricted' and a.removed_at is null loop
    if not coalesce(private.hdk_can(p_tenant, p_actor, r.campus_id, 'restricted_docs'), false) then return jsonb_build_object('allowed', false, 'reason', 'restricted_record'); end if;
  end loop;
  for r in select e.owner_user_id from public.cmp_evidence_versions v join public.cmp_evidence e on e.tenant_id = v.tenant_id and e.id = v.evidence_id
            where v.tenant_id = p_tenant and v.document_id = p_doc and e.confidential loop
    if r.owner_user_id <> p_actor and not coalesce(private.cmp_duty_any(p_tenant, p_actor, array['compliance_admin', 'accreditation_coordinator', 'campus_coordinator', 'reviewer', 'internal_auditor', 'signatory']), false) then
      return jsonb_build_object('allowed', false, 'reason', 'restricted_record'); end if;
  end loop;
  return null;
end $$;

create or replace function private.doc_decide(p_tenant uuid, p_actor uuid, p_doc_id uuid, p_action text, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.documents%rowtype; v_role text; v_staff boolean; v_cert text; v_self boolean := false; v_share public.document_shares%rowtype; v_sensitive boolean; v_gate jsonb;
begin
  select * into d from public.documents x where x.tenant_id = p_tenant and x.id = p_doc_id;
  if not found then return jsonb_build_object('allowed', false, 'reason', 'not_found'); end if;
  v_role := private.doc_role(p_tenant, p_actor);
  if v_role is null then return jsonb_build_object('allowed', false, 'reason', 'not_a_member'); end if;
  if d.status = 'deleted' then return jsonb_build_object('allowed', false, 'reason', 'deleted'); end if;
  -- the parent record that restricts this document decides first
  v_gate := private.doc_parent_gate(p_tenant, p_actor, d.id, p_action);
  if v_gate is not null and ((v_gate->>'allowed')::boolean is not true or v_gate->>'via' in ('safeguarding_case', 'support_record')) then return v_gate; end if;
  if d.certificate_id is not null then select c.status into v_cert from public.issued_certificates c where c.tenant_id = p_tenant and c.id = d.certificate_id; end if;
  v_sensitive := d.category in ('medical','legal','hr','identity');
  v_staff := v_role = any (private.doc_read_roles(d.category)) and d.visibility <> 'private' and private.doc_campus_ok(p_tenant, p_actor, d.campus_code);
  if v_role in ('super_admin','principal') and private.doc_campus_ok(p_tenant, p_actor, d.campus_code) then v_staff := true; end if;

  if p_action = 'manage' then
    if v_staff or (d.created_by = p_actor and d.status in ('active','archived')) then return jsonb_build_object('allowed', true, 'via', case when v_staff then 'role' else 'owner' end); end if;
    return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
  end if;
  if p_action = 'share' then
    if v_role in ('super_admin','principal') and v_staff then return jsonb_build_object('allowed', true, 'via', 'role'); end if;
    if not v_sensitive and ((v_role = 'admin_staff' and v_staff) or d.created_by = p_actor) and d.status = 'active' then return jsonb_build_object('allowed', true, 'via', case when d.created_by = p_actor then 'owner' else 'role' end); end if;
    return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
  end if;

  -- view and download
  if v_cert = 'revoked' and not v_staff then return jsonb_build_object('allowed', false, 'reason', 'certificate_revoked'); end if;
  if v_staff then return jsonb_build_object('allowed', true, 'via', 'role', 'certificate_revoked', v_cert = 'revoked'); end if;
  if d.created_by = p_actor then return jsonb_build_object('allowed', true, 'via', 'owner'); end if;
  if d.status <> 'active' then return jsonb_build_object('allowed', false, 'reason', 'not_authorized'); end if;

  select * into v_share from public.document_shares s where s.tenant_id = p_tenant and s.document_id = d.id and s.grantee_user_id = p_actor and s.revoked_at is null and s.expires_at > p_now;
  if found and (p_action = 'view' or v_share.can_download) then return jsonb_build_object('allowed', true, 'via', 'share'); end if;

  if d.subject_kind = 'student' and d.subject_id is not null and d.visibility in ('subject','guardian') then
    if v_role = 'student' and exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = d.subject_id and s.user_id = p_actor) then v_self := true; end if;
    if v_self then return jsonb_build_object('allowed', true, 'via', 'subject'); end if;
  end if;
  if d.subject_kind = 'staff' and d.subject_id is not null and d.visibility = 'subject' and exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant and s.id = d.subject_id and s.user_id = p_actor) then
    return jsonb_build_object('allowed', true, 'via', 'subject');
  end if;
  if d.subject_kind = 'student' and d.visibility = 'guardian' and private.doc_guardian_ok(p_tenant, p_actor, d.subject_id, d.category) then
    return jsonb_build_object('allowed', true, 'via', 'guardian');
  end if;
  return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
end $$;

revoke all on function private.doc_parent_gate(uuid, uuid, uuid, text) from public, anon, authenticated;
