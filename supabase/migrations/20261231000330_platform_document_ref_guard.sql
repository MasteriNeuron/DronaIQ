-- Platform hardening, second pass: M23 and M31 document links ask M25 as well.
--
-- 20261231000310 covered the link tables that hold a document id column (M33, M36, M37). M23 keeps a text reference ('m25:doc:<id>') on fac_compliance, fac_costs,
-- fac_service_contracts and fac_documents, and M31 keeps a list of ids on hst_applications. This trigger applies the same rule to them: the person who made the record must
-- be able to view the document in M25 (private.doc_decide, action 'view'); a refusal reads "document not found", the same answer as for a missing id.
-- Limit: the check uses the column that names the person who made the record (created_by, recorded_by, requested_by). A later change of the reference by a different
-- user is checked against that original maker, because these tables do not record who edited them.
-- Recovery: drop the five triggers and private.doc_ref_guard.

create function private.doc_ref_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); v_actor uuid := nullif(j ->> tg_argv[0], '')::uuid; v_raw jsonb := j -> tg_argv[1]; v_ids uuid[] := '{}'; v_id uuid; r text;
begin
  if v_raw is null or v_raw = 'null'::jsonb then return new; end if;
  if tg_op = 'UPDATE' and v_raw is not distinct from (to_jsonb(old) -> tg_argv[1]) then return new; end if;
  if jsonb_typeof(v_raw) = 'array' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v_raw) x;
  else
    r := v_raw #>> '{}';
    if r ~ '^m25:doc:[0-9a-f-]{36}$' then v_ids := array[substr(r, 9)::uuid]; end if;
  end if;
  foreach v_id in array v_ids loop
    if v_actor is null or coalesce((private.doc_decide(new.tenant_id, v_actor, v_id, 'view') ->> 'allowed')::boolean, false) is not true then
      raise exception 'document not found' using errcode = 'P0404'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.doc_ref_guard() from public, anon, authenticated;

create trigger fac_compliance_doc_guard before insert or update of document_ref on public.fac_compliance for each row execute function private.doc_ref_guard('created_by', 'document_ref');
create trigger fac_costs_doc_guard before insert or update of document_ref on public.fac_costs for each row execute function private.doc_ref_guard('recorded_by', 'document_ref');
create trigger fac_service_contracts_doc_guard before insert or update of document_ref on public.fac_service_contracts for each row execute function private.doc_ref_guard('created_by', 'document_ref');
create trigger fac_documents_doc_guard before insert on public.fac_documents for each row execute function private.doc_ref_guard('created_by', 'document_ref');
create trigger hst_applications_doc_guard before insert or update of document_ids on public.hst_applications for each row execute function private.doc_ref_guard('requested_by', 'document_ids');
