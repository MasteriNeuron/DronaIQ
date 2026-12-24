-- Platform hardening, second pass: a document opened through an M18 attachment link gets the same short signed link as one opened directly.
-- docs_attachment_open_v1 now reports 'restricted' (the same test docs_file_authorize_v1 uses: the owning record asks for the stricter rule), and the service signs a 60-second URL for it.
-- Access is still re-checked at every open (doc_decide 'download', which includes the parent gate), so revoking the person's duty or the grant stops the next open.
-- Recovery: re-apply the function body from 20261219025003_documents_vault.sql.
create or replace function public.docs_attachment_open_v1(p_actor_id uuid, p_token_digest text, p_ip_hash text default null, p_ua text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.document_attachment_grants%rowtype; d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_reason text;
begin
  select * into g from public.document_attachment_grants x where x.token_digest = p_token_digest for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  if g.recipient_user_id <> p_actor_id then
    perform private.doc_log(g.tenant_id, g.document_id, g.version_id, p_actor_id, 'attachment_open', 'denied', 'attachment', 'wrong_recipient', p_ip_hash, p_ua);
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_reason := case when g.revoked_at is not null then 'revoked' when g.expires_at <= p_now then 'expired' when g.uses >= g.max_uses then 'used_up' else null end;
  if v_reason is null then
    dec := private.doc_decide(g.tenant_id, p_actor_id, g.document_id, 'download', p_now);
    if (dec->>'allowed')::boolean is not true then v_reason := 'access_withdrawn'; end if;
  end if;
  if v_reason is not null then
    perform private.doc_log(g.tenant_id, g.document_id, g.version_id, p_actor_id, 'attachment_open', 'denied', 'attachment', v_reason, p_ip_hash, p_ua);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  update public.document_attachment_grants set uses = uses + 1, last_used_at = p_now where id = g.id;
  select * into d from public.documents x where x.tenant_id = g.tenant_id and x.id = g.document_id;
  select * into v from public.document_versions x where x.tenant_id = g.tenant_id and x.id = g.version_id;
  perform private.doc_log(g.tenant_id, d.id, v.id, p_actor_id, 'attachment_open', 'allowed', 'attachment', null, p_ip_hash, p_ua, jsonb_build_object('uses', g.uses + 1));
  return jsonb_build_object('ok', true, 'tenant_id', g.tenant_id, 'storage_provider', v.storage_provider, 'storage_key', v.storage_key, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes,
    'filename', coalesce(v.original_filename, d.title), 'title', d.title, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false), 'uses_left', g.max_uses - g.uses - 1,
    'restricted', private.doc_parent_gate(g.tenant_id, p_actor_id, g.document_id, 'view') is not null);
end $$;
