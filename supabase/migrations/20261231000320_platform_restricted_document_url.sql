-- Platform hardening: a link to a restricted document lives for seconds, not minutes.
--
-- M25 turns an authorisation into a signed storage URL valid for 5 to 15 minutes. For a document that an M34, M37 or M38 parent record restricts, that window outlives a revocation, a
-- closed break-glass or a removed team member: the URL keeps working after the person's right ended. docs_file_authorize_v1 now says when the document is restricted, and the service
-- signs such a URL for at most 60 seconds (see lib/modules/documents). Every download re-asks the database, so a revoked person cannot obtain a new URL.
-- Recovery: re-create docs_file_authorize_v1 from 20261219025003_documents_vault.sql.

create or replace function public.docs_file_authorize_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_version_no integer, p_purpose text, p_ip_hash text default null, p_ua text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_mg boolean;
begin
  if p_purpose not in ('preview','download') then raise exception 'invalid purpose' using errcode = '22023'; end if;
  dec := private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'download', p_now);
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id;
  if (dec->>'allowed')::boolean is not true then
    if d.id is not null then perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, p_purpose, 'denied', null, dec->>'reason', p_ip_hash, p_ua); end if;
    return jsonb_build_object('found', false);
  end if;
  v_mg := (private.doc_decide(p_tenant_id, p_actor_id, d.id, 'manage', p_now)->>'allowed')::boolean;
  if p_version_no is not null and not v_mg then
    perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, p_purpose, 'denied', null, 'history_not_permitted', p_ip_hash, p_ua);
    return jsonb_build_object('found', false);
  end if;   -- history is for those who manage the document
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.document_id = d.id
     and ((p_version_no is null and x.id = d.current_version_id) or x.version_no = p_version_no) and x.status in ('active','superseded');
  if not found then return jsonb_build_object('found', false); end if;
  perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, p_purpose, 'allowed', dec->>'via', null, p_ip_hash, p_ua, jsonb_build_object('version_no', v.version_no));
  return jsonb_build_object('found', true, 'storage_provider', v.storage_provider, 'storage_key', v.storage_key, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes, 'filename', coalesce(v.original_filename, d.title),
    'version_no', v.version_no, 'document_id', d.id, 'title', d.title, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false),
    'restricted', private.doc_parent_gate(p_tenant_id, p_actor_id, d.id, 'view') is not null);
end $$;
