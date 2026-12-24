-- Platform hardening: a module can only link a document the actor may already view in M25.
--
-- Found: M33 (alumni), M36 (IT assets) and M37 (compliance evidence) checked that a document id exists and is not deleted, nothing more. A staff member who knew or guessed the id of a
-- document they cannot open (an HR file, someone else's private upload) could attach it to a record they manage and then see its title and kind through that module.
--
-- Change: a BEFORE INSERT trigger on each link table asks M25 (private.doc_decide, action 'view') on behalf of the person doing the linking. A refusal reads as 'document not found',
-- the same answer as for an id that does not exist, so the link cannot be used to probe for documents. M25 stays the only place that decides who may see a file; the module link
-- is a pointer and grants nothing.
-- Covered: public.itm_documents (M36), public.alu_documents (M33), public.cmp_evidence_versions (M37, when a document is named).
-- Not covered here: M23 links documents by a text reference and M31 by a list; both are recorded as outstanding in the integration matrix.
-- Recovery: drop the three triggers and private.doc_link_guard.

create function private.doc_link_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_doc uuid := nullif(to_jsonb(new) ->> tg_argv[1], '')::uuid; v_actor uuid := nullif(to_jsonb(new) ->> tg_argv[0], '')::uuid;
begin
  if v_doc is null then return new; end if;
  if v_actor is null or coalesce((private.doc_decide(new.tenant_id, v_actor, v_doc, 'view') ->> 'allowed')::boolean, false) is not true then
    raise exception 'document not found' using errcode = 'P0404'; end if;
  return new;
end $$;
revoke all on function private.doc_link_guard() from public, anon, authenticated;

create trigger itm_documents_doc_guard before insert on public.itm_documents for each row execute function private.doc_link_guard('linked_by', 'document_id');
create trigger alu_documents_doc_guard before insert on public.alu_documents for each row execute function private.doc_link_guard('linked_by', 'document_id');
create trigger cmp_evidence_versions_doc_guard before insert on public.cmp_evidence_versions for each row execute function private.doc_link_guard('submitted_by', 'document_id');
