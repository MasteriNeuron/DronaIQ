-- Module 16 final remediation (audit MODULE_16_FINAL_ACCEPTANCE_AUDIT.md, findings F1 to F15).
-- Applies after ...016001 (schema, circulation) and ...016002 (workflows). Nothing here is deployed; it is a new migration, not an edit of a released one.
--   F1  private storage keys are no longer readable by authenticated users; access is issued only by library_digital_access_v1 (service role)
--   F2  parent row-level security uses the library's own verified-guardian predicate (Module 4 contract), never a bare student_guardians row
--   F3  fine hand-off: atomic lease-based claim, disputed fines are never handed out, completion binds to the exact fee request (reference, student, amount, state)
--   F12 a dispute raised by the waiving user is superseded, not left pending
--   F14 acquisition receipts require a passed goods-receipt note and an approved purchase order


-- F1. The private columns (storage key, accession counter) are not granted to authenticated. A direct "select *" now fails with permission denied,
-- so clients must list columns. The service role still reads everything and the application strips the private columns before responding.
revoke select on public.library_books from authenticated;
grant select (id, tenant_id, isbn, accession_prefix, title, author, authors, publisher, edition, classification_code, description, subjects, publication_year,
  category, language, shelf_location, total_copies, available_copies, minimum_stock_level, replacement_cost_paise, is_reference_only, created_at, updated_at) on public.library_books to authenticated;


-- F2. Row-level security cannot call Module 4's logging contract (policies run in read-only statements, once per row), so it uses Module 4's
-- non-logging RLS helper private.guardian_has_access, which applies the same verification, dispute, suspension, custody-restriction and category-grant rules.
-- Fail closed: no adapter, no Module 4, or any error means no access. A bare student_guardians row never grants anything.
create function private.library_guardian_rls(p_tenant_id uuid, p_student_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_cfg jsonb; v_cat text; v_ok boolean;
begin
  if p_student_id is null then return false; end if;
  if not private.library_adapter_up(p_tenant_id, 'guardian_access') then return false; end if;
  if pg_catalog.to_regprocedure('private.guardian_has_access(uuid,uuid,text)') is null then return false; end if;
  select config into v_cfg from public.library_adapters where tenant_id = p_tenant_id and adapter_key = 'guardian_access';
  v_cat := coalesce(v_cfg ->> 'category', 'homework');
  begin
    execute 'select private.guardian_has_access($1,$2,$3)' into v_ok using p_tenant_id, p_student_id, v_cat;
  exception when others then return false;
  end;
  return coalesce(v_ok, false);
end $$;
revoke all on function private.library_guardian_rls(uuid, uuid) from public, anon;
grant execute on function private.library_guardian_rls(uuid, uuid) to authenticated, service_role;

drop policy library_loans_select_parent on public.library_loans;
create policy library_loans_select_parent on public.library_loans for select to authenticated
  using (student_id is not null and private.library_guardian_rls(tenant_id, student_id));
drop policy library_reservations_select_parent on public.library_reservations;
create policy library_reservations_select_parent on public.library_reservations for select to authenticated
  using (student_id is not null and private.library_guardian_rls(tenant_id, student_id));

drop policy library_renewal_requests_select_related on public.library_renewal_requests;
create policy library_renewal_requests_select_related on public.library_renewal_requests for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_renewal_requests.tenant_id and l.id = library_renewal_requests.loan_id
    and ((l.student_id is not null and private.library_guardian_rls(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
drop policy library_fine_history_select_related on public.library_fine_history;
create policy library_fine_history_select_related on public.library_fine_history for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_history.tenant_id and l.id = library_fine_history.loan_id
    and ((l.student_id is not null and private.library_guardian_rls(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
drop policy library_fine_disputes_select_related on public.library_fine_disputes;
create policy library_fine_disputes_select_related on public.library_fine_disputes for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_disputes.tenant_id and l.id = library_fine_disputes.loan_id
    and ((l.student_id is not null and private.library_guardian_rls(l.tenant_id, l.student_id)) or (l.staff_id is not null and private.is_own_staff(l.tenant_id, l.staff_id))
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));
drop policy library_fine_collections_select_related on public.library_fine_collections;
create policy library_fine_collections_select_related on public.library_fine_collections for select to authenticated using (
  private.member_role_in(tenant_id, array['super_admin','principal','admin_staff','accountant'])
  or exists (select 1 from public.library_loans l where l.tenant_id = library_fine_collections.tenant_id and l.id = library_fine_collections.loan_id
    and l.student_id is not null and (private.library_guardian_rls(l.tenant_id, l.student_id)
      or exists (select 1 from public.students s where s.tenant_id = l.tenant_id and s.id = l.student_id and s.user_id = (select auth.uid())))));


-- F3 schema. A collection is queued by the library, claimed under a lease by the fee worker, linked to the exact fee request the worker raised
-- (identified by the correlation reference the library issued), and finally paid or released.
alter table public.library_fine_collections
  add column correlation_ref text, add column claim_token uuid, add column claimed_by uuid references auth.users(id), add column claimed_at timestamptz, add column lease_expires_at timestamptz;
update public.library_fine_collections set correlation_ref = 'LB' || upper(substr(replace(id::text, '-', ''), 1, 14)) where correlation_ref is null;
alter table public.library_fine_collections alter column correlation_ref set not null;
alter table public.library_fine_collections add constraint library_fine_collections_correlation_unique unique (correlation_ref);
alter table public.library_fine_collections drop constraint library_fine_collections_status_check;
alter table public.library_fine_collections add constraint library_fine_collections_status_check check (status in ('queued', 'claimed', 'requested', 'paid', 'cancelled'));
alter table public.library_fine_collections add constraint library_fine_collections_claim_shape check (status <> 'claimed' or (claim_token is not null and claimed_at is not null and lease_expires_at is not null));
drop index public.library_fine_collections_one_active_idx;
create unique index library_fine_collections_one_active_idx on public.library_fine_collections (tenant_id, loan_id) where status in ('queued', 'claimed', 'requested');
-- a cancelled collection frees its idempotency key, so a fine can be requested again after a dispute is rejected
alter table public.library_fine_collections drop constraint library_fine_collections_key_unique;
create unique index library_fine_collections_key_idx on public.library_fine_collections (tenant_id, idempotency_key) where status <> 'cancelled';

-- F12 schema: the waiving user's own dispute is superseded, not left pending
alter table public.library_fine_disputes drop constraint library_fine_disputes_status_check;
alter table public.library_fine_disputes drop constraint library_fine_disputes_resolution;
alter table public.library_fine_disputes add constraint library_fine_disputes_status_check check (status in ('pending', 'accepted', 'rejected', 'superseded'));
alter table public.library_fine_disputes add constraint library_fine_disputes_resolution check (
  (status = 'pending' and resolved_by is null and resolved_at is null)
  or (status in ('accepted', 'rejected') and resolved_by is not null and resolved_at is not null and resolved_by <> disputed_by)
  or (status = 'superseded' and resolved_by is not null and resolved_at is not null));


-- Request: the correlation reference is issued here and must be echoed by Module 11 as the fee request's reference.
create or replace function public.library_fine_collection_request_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_book_id uuid; v_c public.library_fine_collections%rowtype; v_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  if nullif(btrim(p_idempotency_key), '') is null then raise exception 'idempotency key is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key and status <> 'cancelled';
  if found then
    if v_c.loan_id <> p_loan_id then raise exception 'idempotency key was already used for a different loan' using errcode = 'P0409'; end if;
    return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', true);
  end if;
  if v_loan.borrower_type <> 'student' or v_loan.student_id is null then raise exception 'only student fines can be collected through fees' using errcode = 'P0409'; end if;
  if v_loan.fine_status <> 'pending' or v_loan.fine_paise <= 0 then raise exception 'there is no pending fine to collect' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_fine_disputes where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'pending') then raise exception 'the fine is under dispute' using errcode = 'P0409'; end if;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued','claimed','requested');
  if found then return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', true); end if;
  v_id := gen_random_uuid();
  insert into public.library_fine_collections (id, tenant_id, loan_id, student_id, amount_paise, idempotency_key, created_by, correlation_ref)
  values (v_id, p_tenant_id, p_loan_id, v_loan.student_id, v_loan.fine_paise, p_idempotency_key, p_actor_id, 'LB' || upper(substr(replace(v_id::text, '-', ''), 1, 14))) returning * into v_c;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, p_loan_id, 'collection.queued', v_loan.fine_paise, p_actor_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_queued', 'library_fine_collections', v_c.id::text, jsonb_build_object('loan_id', p_loan_id, 'amount_paise', v_loan.fine_paise));
  return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', false);
end $$;

-- Claim: atomic. Claimers are serialised per school by an advisory lock taken before any row lock, so two workers can never receive the same item and
-- no caller ever holds more than one book lock (no deadlock with the book-first lock order). A claim is a lease; an expired lease can be taken over, which
-- invalidates the previous worker's token. Fines with a pending dispute or that are no longer pending are never handed out.
create or replace function public.library_fine_collection_claim_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_cand record; v_loan public.library_loans%rowtype; v_c public.library_fine_collections%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  if not private.library_adapter_up(p_tenant_id, 'fee_collection') then return jsonb_build_object('adapter', 'unavailable', 'item', null); end if;
  perform pg_advisory_xact_lock(hashtextextended('library-fee-claim:' || p_tenant_id::text, 0));
  select c.id as cid, l.book_id, c.loan_id into v_cand from public.library_fine_collections c
    join public.library_loans l on l.tenant_id = c.tenant_id and l.id = c.loan_id
   where c.tenant_id = p_tenant_id and (c.status = 'queued' or (c.status = 'claimed' and c.lease_expires_at < now()))
     and l.fine_status = 'pending'
     and not exists (select 1 from public.library_fine_disputes d where d.tenant_id = c.tenant_id and d.loan_id = c.loan_id and d.status = 'pending')
   order by c.created_at, c.id limit 1;
  if not found then return jsonb_build_object('adapter', 'available', 'item', null); end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_cand.book_id for update;                         -- lock 1: book
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = v_cand.loan_id for update;              -- lock 5: loan
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = v_cand.cid for update;          -- lock 6: collection
  if v_loan.fine_status <> 'pending' or not (v_c.status = 'queued' or (v_c.status = 'claimed' and v_c.lease_expires_at < now()))
     or exists (select 1 from public.library_fine_disputes d where d.tenant_id = p_tenant_id and d.loan_id = v_c.loan_id and d.status = 'pending') then
    return jsonb_build_object('adapter', 'available', 'item', null, 'retry', true);
  end if;
  update public.library_fine_collections set status = 'claimed', claim_token = gen_random_uuid(), claimed_by = p_actor_id, claimed_at = now(), lease_expires_at = now() + interval '10 minutes', updated_at = now()
   where tenant_id = p_tenant_id and id = v_c.id returning * into v_c;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata) values (p_tenant_id, v_c.loan_id, 'collection.claimed', v_c.amount_paise, p_actor_id, jsonb_build_object('correlation_ref', v_c.correlation_ref));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_claimed', 'library_fine_collections', v_c.id::text, jsonb_build_object('loan_id', v_c.loan_id));
  return jsonb_build_object('adapter', 'available', 'item', jsonb_build_object('collection_id', v_c.id, 'loan_id', v_c.loan_id, 'student_id', v_c.student_id, 'amount_paise', v_c.amount_paise,
    'correlation_ref', v_c.correlation_ref, 'claim_token', v_c.claim_token, 'lease_expires_at', v_c.lease_expires_at));
end $$;

drop function public.library_fine_collection_complete_v1(uuid, uuid, uuid, uuid);
create function public.library_fine_collection_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_collection_id uuid, p_claim_token uuid, p_fee_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_c public.library_fine_collections%rowtype; v_loan public.library_loans%rowtype; v_f record; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  if not private.library_adapter_up(p_tenant_id, 'fee_collection') then raise exception 'fee collection adapter is unavailable' using errcode = 'P0503'; end if;
  select l.book_id into v_book_id from public.library_fine_collections c join public.library_loans l on l.tenant_id = c.tenant_id and l.id = c.loan_id where c.tenant_id = p_tenant_id and c.id = p_collection_id;
  if not found then raise exception 'collection not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = (select loan_id from public.library_fine_collections where tenant_id = p_tenant_id and id = p_collection_id) for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = p_collection_id for update;
  if v_c.status in ('requested', 'paid') then
    if v_c.fee_request_id = p_fee_request_id then return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', true); end if;
    raise exception 'collection is already linked to a different fee request' using errcode = 'P0409';
  end if;
  if v_c.status <> 'claimed' then raise exception 'collection is not claimed (it was released, cancelled or never claimed)' using errcode = 'P0409'; end if;
  if v_c.claim_token is distinct from p_claim_token then raise exception 'claim token does not match the current claim' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_fine_disputes where tenant_id = p_tenant_id and loan_id = v_c.loan_id and status = 'pending') then raise exception 'the fine is under dispute' using errcode = 'P0409'; end if;
  if v_loan.fine_status <> 'pending' then raise exception 'the fine is no longer pending' using errcode = 'P0409'; end if;
  select id, student_id, amount_paise, reference, status::text as status, expires_at, created_at into v_f from public.fee_collect_requests where tenant_id = p_tenant_id and id = p_fee_request_id;
  if not found then raise exception 'fee request not found' using errcode = 'P0404'; end if;
  if v_f.reference is distinct from v_c.correlation_ref then raise exception 'fee request reference does not match the collection correlation reference' using errcode = 'P0409'; end if;
  if v_f.student_id <> v_c.student_id or v_f.amount_paise <> v_c.amount_paise then raise exception 'fee request does not match the fine' using errcode = 'P0409'; end if;
  if v_f.status <> 'open' then raise exception 'fee request must be open; paid, expired and cancelled requests are rejected' using errcode = 'P0409'; end if;
  if v_f.expires_at <= now() then raise exception 'fee request has expired' using errcode = 'P0409'; end if;
  if v_f.created_at < v_c.claimed_at then raise exception 'fee request was created before this claim' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_fine_collections where tenant_id = p_tenant_id and fee_request_id = p_fee_request_id) then raise exception 'fee request is already linked to another collection' using errcode = 'P0409'; end if;
  update public.library_fine_collections set fee_request_id = p_fee_request_id, status = 'requested', updated_at = now() where tenant_id = p_tenant_id and id = p_collection_id returning * into v_c;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata) values (p_tenant_id, v_c.loan_id, 'collection.requested', v_c.amount_paise, p_actor_id, jsonb_build_object('fee_request_id', p_fee_request_id, 'correlation_ref', v_c.correlation_ref));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_linked', 'library_fine_collections', p_collection_id::text, jsonb_build_object('fee_request_id', p_fee_request_id));
  return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_collection_complete_v1(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_fine_collection_complete_v1(uuid, uuid, uuid, uuid, uuid) to service_role;

-- Settle: reconciles a linked collection with the fee request's final state. Paid settles the fine; cancelled or expired releases it so it can be requested again.
create or replace function public.library_fine_collection_settle_v1(p_tenant_id uuid, p_actor_id uuid, p_fee_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_c public.library_fine_collections%rowtype; v_f record; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  select l.book_id into v_book_id from public.library_fine_collections c join public.library_loans l on l.tenant_id = c.tenant_id and l.id = c.loan_id where c.tenant_id = p_tenant_id and c.fee_request_id = p_fee_request_id;
  if not found then raise exception 'collection not found' using errcode = 'P0404'; end if;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and fee_request_id = p_fee_request_id;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  perform 1 from public.library_loans where tenant_id = p_tenant_id and id = v_c.loan_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = v_c.id for update;
  if v_c.status = 'paid' then return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', true); end if;
  if v_c.status = 'cancelled' then return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', true); end if;
  if v_c.status <> 'requested' then raise exception 'collection has no open fee request' using errcode = 'P0409'; end if;
  select reference, amount_paise, student_id, status::text as status into v_f from public.fee_collect_requests where tenant_id = p_tenant_id and id = p_fee_request_id;
  if not found or v_f.reference is distinct from v_c.correlation_ref or v_f.amount_paise <> v_c.amount_paise or v_f.student_id <> v_c.student_id then
    raise exception 'fee request no longer matches the collection' using errcode = 'P0409';
  end if;
  if v_f.status = 'paid' then
    update public.library_fine_collections set status = 'paid', updated_at = now() where tenant_id = p_tenant_id and id = v_c.id returning * into v_c;
    update public.library_loans set fine_status = 'paid', updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = v_c.loan_id and fine_status = 'pending';
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, v_c.loan_id, 'fine.paid', v_c.amount_paise, p_actor_id);
    perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.paid', 'library_fine_collections', v_c.id::text, jsonb_build_object('fee_request_id', p_fee_request_id));
  elsif v_f.status in ('cancelled', 'expired') then
    update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and id = v_c.id returning * into v_c;
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata) values (p_tenant_id, v_c.loan_id, 'collection.released', v_c.amount_paise, p_actor_id, jsonb_build_object('fee_request_status', v_f.status));
    perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_released', 'library_fine_collections', v_c.id::text, jsonb_build_object('fee_request_status', v_f.status));
  else
    raise exception 'fee request is not in a final state' using errcode = 'P0409';
  end if;
  return to_jsonb(v_c) - 'claim_token' || jsonb_build_object('replayed', false);
end $$;


-- F3/F12: waiver cancels queued and claimed collections and supersedes the waiving user's own dispute.
create or replace function public.library_fine_waive_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) < 3 then raise exception 'a waiver reason is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  if v_loan.fine_status = 'waived' then return jsonb_build_object('loan_id', p_loan_id, 'fine_status', 'waived', 'replayed', true); end if;
  if v_loan.fine_status <> 'pending' or v_loan.fine_paise <= 0 then raise exception 'only a pending fine can be waived' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'requested') then
    raise exception 'a fee request is already open for this fine' using errcode = 'P0409';
  end if;
  update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued', 'claimed');
  update public.library_fine_disputes set status = case when disputed_by <> p_actor_id then 'accepted' else 'superseded' end, resolved_by = p_actor_id, resolved_at = now(), resolution_note = 'waived by principal'
   where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'pending';
  update public.library_loans set fine_status = 'waived', fine_waived_by = p_actor_id, fine_waiver_reason = left(btrim(p_reason), 400), updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_loan_id;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, p_loan_id, 'fine.waived', v_loan.fine_paise, p_actor_id, left(btrim(p_reason), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.waived', 'library_loans', p_loan_id::text, jsonb_build_object('amount_paise', v_loan.fine_paise));
  return jsonb_build_object('loan_id', p_loan_id, 'fine_status', 'waived', 'replayed', false);
end $$;

-- F3: opening a dispute holds the fine: queued and claimed collections are cancelled so the fee module can never be handed a disputed fine.
create or replace function public.library_fine_dispute_open_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_book_id uuid; v_d public.library_fine_disputes%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) < 3 then raise exception 'a dispute reason is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  if v_role not in ('super_admin','principal','admin_staff') then perform private.library_assert_borrower(p_tenant_id, p_actor_id, v_loan.borrower_type, v_loan.student_id, v_loan.staff_id); end if;
  if v_loan.fine_status <> 'pending' then raise exception 'only a pending fine can be disputed' using errcode = 'P0409'; end if;
  select * into v_d from public.library_fine_disputes where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'pending';
  if found then return to_jsonb(v_d) || jsonb_build_object('replayed', true); end if;
  insert into public.library_fine_disputes (tenant_id, loan_id, disputed_by, reason) values (p_tenant_id, p_loan_id, p_actor_id, left(btrim(p_reason), 1000)) returning * into v_d;
  update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued', 'claimed');
  if found then insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, p_loan_id, 'collection.held_for_dispute', v_loan.fine_paise, p_actor_id); end if;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, p_loan_id, 'fine.disputed', v_loan.fine_paise, p_actor_id, left(btrim(p_reason), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.disputed', 'library_fine_disputes', v_d.id::text, jsonb_build_object('loan_id', p_loan_id));
  perform private.library_emit_v1(p_tenant_id, 'library.fine.disputed', jsonb_build_object('dispute_id', v_d.id, 'loan_id', p_loan_id), 'library-fine-disputed:' || v_d.id::text);
  return to_jsonb(v_d) || jsonb_build_object('replayed', false);
end $$;

create or replace function public.library_fine_dispute_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_dispute_id uuid, p_accept boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_d public.library_fine_disputes%rowtype; v_loan public.library_loans%rowtype; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_accept is null or nullif(btrim(p_note), '') is null then raise exception 'a decision and note are required' using errcode = '22023'; end if;
  select l.book_id into v_book_id from public.library_fine_disputes d join public.library_loans l on l.tenant_id = d.tenant_id and l.id = d.loan_id where d.tenant_id = p_tenant_id and d.id = p_dispute_id;
  if not found then raise exception 'dispute not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_d from public.library_fine_disputes where tenant_id = p_tenant_id and id = p_dispute_id;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = v_d.loan_id for update;
  select * into v_d from public.library_fine_disputes where tenant_id = p_tenant_id and id = p_dispute_id for update;
  if v_d.status <> 'pending' then
    if (p_accept and v_d.status = 'accepted') or (not p_accept and v_d.status = 'rejected') then return to_jsonb(v_d) || jsonb_build_object('replayed', true); end if;
    raise exception 'dispute is already resolved' using errcode = 'P0409';
  end if;
  if v_d.disputed_by = p_actor_id then raise exception 'a dispute cannot be resolved by the person who raised it' using errcode = '42501'; end if;
  if p_accept and exists (select 1 from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = v_d.loan_id and status = 'requested') then
    raise exception 'a fee request is already open for this fine' using errcode = 'P0409';
  end if;
  update public.library_fine_disputes set status = case when p_accept then 'accepted' else 'rejected' end, resolved_by = p_actor_id, resolved_at = now(), resolution_note = left(btrim(p_note), 500)
   where tenant_id = p_tenant_id and id = p_dispute_id returning * into v_d;
  if p_accept and v_loan.fine_status = 'pending' then
    update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and loan_id = v_d.loan_id and status in ('queued', 'claimed');
    update public.library_loans set fine_status = 'waived', fine_waived_by = p_actor_id, fine_waiver_reason = 'dispute accepted: ' || left(btrim(p_note), 300), updated_by = p_actor_id, updated_at = now()
     where tenant_id = p_tenant_id and id = v_d.loan_id;
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, v_d.loan_id, 'fine.waived', v_loan.fine_paise, p_actor_id, 'dispute accepted');
  end if;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason)
  values (p_tenant_id, v_d.loan_id, case when p_accept then 'dispute.accepted' else 'dispute.rejected' end, v_loan.fine_paise, p_actor_id, left(btrim(p_note), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.dispute_resolved', 'library_fine_disputes', p_dispute_id::text, jsonb_build_object('accepted', p_accept));
  return to_jsonb(v_d) || jsonb_build_object('replayed', false);
end $$;

create or replace function public.library_loan_purge_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_years integer; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  select history_retention_years into v_years from public.library_borrowing_policies where tenant_id = p_tenant_id;
  v_years := coalesce(v_years, 7);
  if v_loan.status = 'issued' or v_loan.fine_status = 'pending' or exists (select 1 from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued','claimed','requested'))
     or v_loan.returned_on is null or v_loan.returned_on > current_date - (v_years * 365) then
    raise exception 'only closed, settled loans past the retention period can be purged' using errcode = 'P0409';
  end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.loan.purged', 'library_loans', p_loan_id::text, jsonb_build_object('reason', left(btrim(p_reason), 300), 'returned_on', v_loan.returned_on));
  delete from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  return jsonb_build_object('loan_id', p_loan_id, 'purged', true);
end $$;

create or replace function public.library_no_dues_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_loans integer; v_fines integer; v_fine_amount bigint; v_coll integer; v_disp integer;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  select count(*) into v_loans from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and status = 'issued';
  select count(*), coalesce(sum(fine_paise), 0) into v_fines, v_fine_amount from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and fine_status = 'pending';
  select count(*) into v_coll from public.library_fine_collections where tenant_id = p_tenant_id and student_id = p_student_id and status in ('queued','claimed','requested');
  select count(*) into v_disp from public.library_fine_disputes d join public.library_loans l on l.tenant_id = d.tenant_id and l.id = d.loan_id where d.tenant_id = p_tenant_id and l.student_id = p_student_id and d.status = 'pending';
  return jsonb_build_object('contract', 'library-no-dues.v1', 'student_id', p_student_id, 'library_cleared', (v_loans = 0 and v_fines = 0 and v_coll = 0 and v_disp = 0),
    'open_loans', v_loans, 'pending_fines', v_fines, 'pending_fine_paise', v_fine_amount, 'active_collections', v_coll, 'open_disputes', v_disp, 'evaluated_at', now());
end $$;

-- F1: access needs the storage adapter to be available BEFORE anything is counted or logged. The key is returned to the server only; the route turns it into a short-lived signed URL.
create or replace function public.library_digital_access_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_type text; v_borrower uuid; v_l public.library_digital_licenses%rowtype; v_used integer; v_today timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc'; v_seen boolean := false;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
  if not private.library_adapter_up(p_tenant_id, 'storage') then raise exception 'private storage adapter is unavailable' using errcode = 'P0503'; end if;
  select * into v_book from public.library_books where tenant_id = p_tenant_id and id = p_book_id and category = 'digital';
  if not found or v_book.digital_storage_key is null then raise exception 'digital resource not found' using errcode = 'P0404'; end if;
  -- the caller reads as themselves: a student as the student, a teacher as staff. Parents and office roles have no digital borrower identity.
  if v_role = 'student' then
    select id into v_borrower from public.students where tenant_id = p_tenant_id and user_id = p_actor_id and status::text = 'active' limit 1; v_type := 'student';
  elsif v_role = 'teacher' then
    select id into v_borrower from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_actor_id limit 1; v_type := 'staff';
  end if;
  if v_borrower is null then raise exception 'caller is not an eligible digital borrower' using errcode = '42501'; end if;
  -- lock candidate licences in id order; per-user daily limit is evaluated while holding the licence lock so concurrent opens cannot both pass
  for v_l in select * from public.library_digital_licenses where tenant_id = p_tenant_id and book_id = p_book_id and active and starts_on <= current_date and (ends_on is null or ends_on >= current_date)
               and v_type = any(allowed_borrower_types) order by id for update loop
    v_seen := true;
    select count(*) into v_used from public.library_digital_access_logs where tenant_id = p_tenant_id and license_id = v_l.id and user_id = p_actor_id and accessed_at >= v_today;
    if v_used < v_l.max_accesses_per_user_day then
      insert into public.library_digital_access_logs (tenant_id, license_id, book_id, user_id, borrower_type, borrower_id) values (p_tenant_id, v_l.id, p_book_id, p_actor_id, v_type, v_borrower);
      return jsonb_build_object('book_id', p_book_id, 'license_id', v_l.id, 'storage_key', v_book.digital_storage_key, 'storage_adapter', case when private.library_adapter_up(p_tenant_id, 'storage') then 'available' else 'unavailable' end);
    end if;
  end loop;
  if v_seen then raise exception 'daily access limit reached' using errcode = 'P0409'; end if;
  raise exception 'no valid licence for this resource' using errcode = 'P0409';
end $$;

-- F14: stock is added only against a goods-receipt note that was not rejected and a purchase order that was approved.
create or replace function public.library_acquisition_receive_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_grn_line_id uuid, p_copies integer, p_accessions text[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_item public.library_acquisition_items%rowtype; v_req public.library_acquisition_requests%rowtype; v_rec public.library_acquisition_receipts%rowtype; v_grn record;
  v_book_id uuid; v_i integer; v_acc text; v_shelf text; v_total_received integer; v_done boolean;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_copies is null or p_copies < 1 or p_copies > 10000 or (p_accessions is not null and cardinality(p_accessions) <> p_copies) then raise exception 'invalid copy count' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_acquisition_items where tenant_id = p_tenant_id and id = p_item_id;
  if not found then raise exception 'acquisition item not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;                 -- lock 1: book
  select * into v_item from public.library_acquisition_items where tenant_id = p_tenant_id and id = p_item_id for update;   -- lock 6
  select * into v_rec from public.library_acquisition_receipts where tenant_id = p_tenant_id and goods_receipt_line_id = p_grn_line_id;
  if found then
    if v_rec.acquisition_item_id <> p_item_id or v_rec.accepted_copies <> p_copies then raise exception 'receipt line was already used differently' using errcode = 'P0409'; end if;
    return to_jsonb(v_rec) || jsonb_build_object('replayed', true);
  end if;
  select * into v_req from public.library_acquisition_requests where tenant_id = p_tenant_id and id = v_item.request_id for update;
  -- chain: GRN line -> PO line -> PO.indent_id must equal the request's indent, and item codes must match
  select gl.accepted_qty, pol.item_code, po.indent_id, gn.inspection_status, po.status as po_status into v_grn from public.goods_receipt_lines gl
    join public.goods_receipt_notes gn on gn.tenant_id = gl.tenant_id and gn.id = gl.grn_id
    join public.purchase_order_lines pol on pol.tenant_id = gl.tenant_id and pol.id = gl.po_line_id
    join public.purchase_orders po on po.tenant_id = pol.tenant_id and po.id = pol.po_id
   where gl.tenant_id = p_tenant_id and gl.id = p_grn_line_id;
  if not found then raise exception 'goods receipt line not found' using errcode = 'P0404'; end if;
  if v_grn.inspection_status = 'rejected' or v_grn.po_status not in ('approved','partially_received','fully_received','closed') then raise exception 'goods receipt was rejected or its purchase order is not approved' using errcode = 'P0409'; end if;
  if v_grn.indent_id is distinct from v_req.procurement_indent_id or v_grn.item_code is distinct from v_item.item_code then raise exception 'goods receipt line does not belong to this acquisition' using errcode = 'P0409'; end if;
  if p_copies > v_grn.accepted_qty then raise exception 'copies exceed the accepted quantity on the receipt line' using errcode = 'P0409'; end if;
  if v_item.received_copies + p_copies > v_item.requested_copies then raise exception 'copies exceed the requested quantity' using errcode = 'P0409'; end if;
  select shelf_location into v_shelf from public.library_books where tenant_id = p_tenant_id and id = v_book_id;
  insert into public.library_acquisition_receipts (tenant_id, acquisition_item_id, goods_receipt_line_id, accepted_copies, received_by) values (p_tenant_id, p_item_id, p_grn_line_id, p_copies, p_actor_id) returning * into v_rec;
  for v_i in 1..p_copies loop
    v_acc := coalesce(btrim(p_accessions[v_i]), private.library_next_accession(p_tenant_id, v_book_id));
    insert into public.library_copies (tenant_id, book_id, accession_no, shelf_location, acquisition_receipt_id) values (p_tenant_id, v_book_id, v_acc, v_shelf, v_rec.id);
  end loop;
  update public.library_acquisition_items set received_copies = received_copies + p_copies where tenant_id = p_tenant_id and id = p_item_id;
  select coalesce(bool_and(received_copies >= requested_copies), false) into v_done from public.library_acquisition_items where tenant_id = p_tenant_id and request_id = v_item.request_id;
  select coalesce(sum(received_copies), 0) into v_total_received from public.library_acquisition_items where tenant_id = p_tenant_id and request_id = v_item.request_id;
  update public.library_acquisition_requests set status = case when v_done then 'received' when v_total_received > 0 then 'partially_received' else status end, updated_at = now() where tenant_id = p_tenant_id and id = v_item.request_id;
  perform private.library_recount(p_tenant_id, v_book_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.acquisition.received', 'library_acquisition_receipts', v_rec.id::text, jsonb_build_object('book_id', v_book_id, 'copies', p_copies));
  perform private.library_promote_waitlist_v1(p_tenant_id, v_book_id);
  return to_jsonb(v_rec) || jsonb_build_object('replayed', false);
end $$;
