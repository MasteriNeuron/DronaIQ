-- Module 16 workflows: fine waiver and disputes, Module 11 fee collection hand-off, digital licences, Module 17 acquisition receipts, Module 25 no-dues.
-- Lock order is the one documented in 20261219000048: book -> borrower -> reservation -> copy -> loan -> dispute/collection/acquisition rows.

-- ---------------------------------------------------------------------------
-- Fine waiver (writes the fine history; replaces the service's direct table update)
-- ---------------------------------------------------------------------------
create function public.library_fine_waive_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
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
  update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'queued';
  update public.library_fine_disputes set status = 'accepted', resolved_by = p_actor_id, resolved_at = now(), resolution_note = 'waived by principal'
   where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'pending' and disputed_by <> p_actor_id;
  update public.library_loans set fine_status = 'waived', fine_waived_by = p_actor_id, fine_waiver_reason = left(btrim(p_reason), 400), updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_loan_id;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, p_loan_id, 'fine.waived', v_loan.fine_paise, p_actor_id, left(btrim(p_reason), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.waived', 'library_loans', p_loan_id::text, jsonb_build_object('amount_paise', v_loan.fine_paise));
  return jsonb_build_object('loan_id', p_loan_id, 'fine_status', 'waived', 'replayed', false);
end $$;
revoke all on function public.library_fine_waive_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_fine_waive_v1(uuid, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Disputes: the borrower (or a verified guardian) opens one; a different authorised user resolves it.
-- ---------------------------------------------------------------------------
create function public.library_fine_dispute_open_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_reason text) returns jsonb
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
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, p_loan_id, 'fine.disputed', v_loan.fine_paise, p_actor_id, left(btrim(p_reason), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.disputed', 'library_fine_disputes', v_d.id::text, jsonb_build_object('loan_id', p_loan_id));
  perform private.library_emit_v1(p_tenant_id, 'library.fine.disputed', jsonb_build_object('dispute_id', v_d.id, 'loan_id', p_loan_id), 'library-fine-disputed:' || v_d.id::text);
  return to_jsonb(v_d) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_dispute_open_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_fine_dispute_open_v1(uuid, uuid, uuid, text) to service_role;

create function public.library_fine_dispute_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_dispute_id uuid, p_accept boolean, p_note text) returns jsonb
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
    update public.library_fine_collections set status = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and loan_id = v_d.loan_id and status = 'queued';
    update public.library_loans set fine_status = 'waived', fine_waived_by = p_actor_id, fine_waiver_reason = 'dispute accepted: ' || left(btrim(p_note), 300), updated_by = p_actor_id, updated_at = now()
     where tenant_id = p_tenant_id and id = v_d.loan_id;
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason) values (p_tenant_id, v_d.loan_id, 'fine.waived', v_loan.fine_paise, p_actor_id, 'dispute accepted');
  end if;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, reason)
  values (p_tenant_id, v_d.loan_id, case when p_accept then 'dispute.accepted' else 'dispute.rejected' end, v_loan.fine_paise, p_actor_id, left(btrim(p_note), 400));
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.dispute_resolved', 'library_fine_disputes', p_dispute_id::text, jsonb_build_object('accepted', p_accept));
  return to_jsonb(v_d) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_dispute_resolve_v1(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.library_fine_dispute_resolve_v1(uuid, uuid, uuid, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- Module 11 collection hand-off. The library never creates a fee request itself.
--   request  : queue the fine for collection (student borrowers only)
--   claim    : the fee module's worker takes the next queued item; returns nothing while the fee_collection adapter is unavailable
--   complete : the worker reports the fee request it raised; the library verifies it matches before trusting it
--   settle   : when the fee request is paid, the fine is marked paid
-- ---------------------------------------------------------------------------
create function public.library_fine_collection_request_v1(p_tenant_id uuid, p_actor_id uuid, p_loan_id uuid, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_loan public.library_loans%rowtype; v_book_id uuid; v_c public.library_fine_collections%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  if nullif(btrim(p_idempotency_key), '') is null then raise exception 'idempotency key is required' using errcode = '22023'; end if;
  select book_id into v_book_id from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = p_loan_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_c.loan_id <> p_loan_id then raise exception 'idempotency key was already used for a different loan' using errcode = 'P0409'; end if;
    return to_jsonb(v_c) || jsonb_build_object('replayed', true);
  end if;
  if v_loan.borrower_type <> 'student' or v_loan.student_id is null then raise exception 'only student fines can be collected through fees' using errcode = 'P0409'; end if;
  if v_loan.fine_status <> 'pending' or v_loan.fine_paise <= 0 then raise exception 'there is no pending fine to collect' using errcode = 'P0409'; end if;
  if exists (select 1 from public.library_fine_disputes where tenant_id = p_tenant_id and loan_id = p_loan_id and status = 'pending') then raise exception 'the fine is under dispute' using errcode = 'P0409'; end if;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and loan_id = p_loan_id and status in ('queued','requested');
  if found then return to_jsonb(v_c) || jsonb_build_object('replayed', true); end if;
  insert into public.library_fine_collections (tenant_id, loan_id, student_id, amount_paise, idempotency_key, created_by) values (p_tenant_id, p_loan_id, v_loan.student_id, v_loan.fine_paise, p_idempotency_key, p_actor_id) returning * into v_c;
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, p_loan_id, 'collection.queued', v_loan.fine_paise, p_actor_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_queued', 'library_fine_collections', v_c.id::text, jsonb_build_object('loan_id', p_loan_id, 'amount_paise', v_loan.fine_paise));
  return to_jsonb(v_c) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_collection_request_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.library_fine_collection_request_v1(uuid, uuid, uuid, text) to service_role;

create function public.library_fine_collection_claim_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.library_fine_collections%rowtype;
begin
  perform private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  if not private.library_adapter_up(p_tenant_id, 'fee_collection') then return jsonb_build_object('adapter', 'unavailable', 'item', null); end if;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and status = 'queued' order by created_at, id for update skip locked limit 1;
  if not found then return jsonb_build_object('adapter', 'available', 'item', null); end if;
  return jsonb_build_object('adapter', 'available', 'item', jsonb_build_object('collection_id', v_c.id, 'loan_id', v_c.loan_id, 'student_id', v_c.student_id, 'amount_paise', v_c.amount_paise));
end $$;
revoke all on function public.library_fine_collection_claim_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_fine_collection_claim_v1(uuid, uuid) to service_role;

create function public.library_fine_collection_complete_v1(p_tenant_id uuid, p_actor_id uuid, p_collection_id uuid, p_fee_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_c public.library_fine_collections%rowtype; v_loan public.library_loans%rowtype; v_f record; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  if not private.library_adapter_up(p_tenant_id, 'fee_collection') then raise exception 'fee collection adapter is unavailable' using errcode = 'P0503'; end if;
  select l.book_id into v_book_id from public.library_fine_collections c join public.library_loans l on l.tenant_id = c.tenant_id and l.id = c.loan_id where c.tenant_id = p_tenant_id and c.id = p_collection_id;
  if not found then raise exception 'collection not found' using errcode = 'P0404'; end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = p_collection_id;
  select * into v_loan from public.library_loans where tenant_id = p_tenant_id and id = v_c.loan_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = p_collection_id for update;
  if v_c.fee_request_id is not null then
    if v_c.fee_request_id = p_fee_request_id then return to_jsonb(v_c) || jsonb_build_object('replayed', true); end if;
    raise exception 'collection is already linked to a different fee request' using errcode = 'P0409';
  end if;
  if v_c.status <> 'queued' then raise exception 'collection is not awaiting a fee request' using errcode = 'P0409'; end if;
  select id, student_id, amount_paise, status::text as status into v_f from public.fee_collect_requests where tenant_id = p_tenant_id and id = p_fee_request_id;
  if not found then raise exception 'fee request not found' using errcode = 'P0404'; end if;
  if v_f.student_id <> v_c.student_id or v_f.amount_paise <> v_c.amount_paise then raise exception 'fee request does not match the fine' using errcode = 'P0409'; end if;
  if v_f.status <> 'open' and v_f.status <> 'paid' then raise exception 'fee request is not collectable' using errcode = 'P0409'; end if;
  if v_loan.fine_status <> 'pending' then raise exception 'the fine is no longer pending' using errcode = 'P0409'; end if;
  update public.library_fine_collections set fee_request_id = p_fee_request_id, status = case when v_f.status = 'paid' then 'paid' else 'requested' end, updated_at = now()
   where tenant_id = p_tenant_id and id = p_collection_id returning * into v_c;
  if v_f.status = 'paid' then
    update public.library_loans set fine_status = 'paid', updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = v_c.loan_id;
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, v_c.loan_id, 'fine.paid', v_c.amount_paise, p_actor_id);
  else
    insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id, metadata) values (p_tenant_id, v_c.loan_id, 'collection.requested', v_c.amount_paise, p_actor_id, jsonb_build_object('fee_request_id', p_fee_request_id));
  end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.collection_linked', 'library_fine_collections', p_collection_id::text, jsonb_build_object('fee_request_id', p_fee_request_id, 'status', v_c.status));
  return to_jsonb(v_c) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_collection_complete_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_fine_collection_complete_v1(uuid, uuid, uuid, uuid) to service_role;

-- Called by the fee worker after Module 11 records payment of a linked request.
create function public.library_fine_collection_settle_v1(p_tenant_id uuid, p_actor_id uuid, p_fee_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_c public.library_fine_collections%rowtype; v_f_status text; v_book_id uuid;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','accountant']);
  select l.book_id into v_book_id from public.library_fine_collections c join public.library_loans l on l.tenant_id = c.tenant_id and l.id = c.loan_id where c.tenant_id = p_tenant_id and c.fee_request_id = p_fee_request_id;
  if not found then raise exception 'collection not found' using errcode = 'P0404'; end if;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and fee_request_id = p_fee_request_id;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = v_book_id for update;
  perform 1 from public.library_loans where tenant_id = p_tenant_id and id = v_c.loan_id for update;
  select * into v_c from public.library_fine_collections where tenant_id = p_tenant_id and id = v_c.id for update;
  if v_c.status = 'paid' then return to_jsonb(v_c) || jsonb_build_object('replayed', true); end if;
  select status::text into v_f_status from public.fee_collect_requests where tenant_id = p_tenant_id and id = p_fee_request_id;
  if v_f_status is distinct from 'paid' then raise exception 'fee request is not paid' using errcode = 'P0409'; end if;
  update public.library_fine_collections set status = 'paid', updated_at = now() where tenant_id = p_tenant_id and id = v_c.id returning * into v_c;
  update public.library_loans set fine_status = 'paid', updated_by = p_actor_id, updated_at = now() where tenant_id = p_tenant_id and id = v_c.loan_id and fine_status = 'pending';
  insert into public.library_fine_history (tenant_id, loan_id, action, amount_paise, actor_id) values (p_tenant_id, v_c.loan_id, 'fine.paid', v_c.amount_paise, p_actor_id);
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.fine.paid', 'library_fine_collections', v_c.id::text, jsonb_build_object('fee_request_id', p_fee_request_id));
  return to_jsonb(v_c) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_fine_collection_settle_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_fine_collection_settle_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Digital licences. Access is checked, counted and logged under a lock; the file itself is served by the storage adapter (UNVERIFIED here).
-- ---------------------------------------------------------------------------
create function public.library_digital_license_save_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid, p_license_reference text, p_starts_on date, p_ends_on date, p_max_accesses integer, p_borrower_types text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_l public.library_digital_licenses%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if nullif(btrim(p_license_reference), '') is null or p_starts_on is null or (p_ends_on is not null and p_ends_on < p_starts_on) or p_max_accesses is null or p_max_accesses not between 1 and 500
     or coalesce(cardinality(p_borrower_types), 0) = 0 or not (p_borrower_types <@ array['student','staff']::text[]) then
    raise exception 'invalid licence' using errcode = '22023';
  end if;
  perform 1 from public.library_books where tenant_id = p_tenant_id and id = p_book_id and category = 'digital' for update;
  if not found then raise exception 'digital book not found' using errcode = 'P0404'; end if;
  insert into public.library_digital_licenses (tenant_id, book_id, license_reference, starts_on, ends_on, max_accesses_per_user_day, allowed_borrower_types, created_by)
  values (p_tenant_id, p_book_id, btrim(p_license_reference), p_starts_on, p_ends_on, p_max_accesses, p_borrower_types, p_actor_id)
  on conflict (tenant_id, book_id, license_reference) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on, max_accesses_per_user_day = excluded.max_accesses_per_user_day,
    allowed_borrower_types = excluded.allowed_borrower_types, updated_at = now()
  returning * into v_l;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.license.saved', 'library_digital_licenses', v_l.id::text, jsonb_build_object('book_id', p_book_id));
  return to_jsonb(v_l);
end $$;
revoke all on function public.library_digital_license_save_v1(uuid, uuid, uuid, text, date, date, integer, text[]) from public, anon, authenticated;
grant execute on function public.library_digital_license_save_v1(uuid, uuid, uuid, text, date, date, integer, text[]) to service_role;

create function public.library_digital_license_set_active_v1(p_tenant_id uuid, p_actor_id uuid, p_license_id uuid, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_l public.library_digital_licenses%rowtype;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  update public.library_digital_licenses set active = coalesce(p_active, active), updated_at = now() where tenant_id = p_tenant_id and id = p_license_id returning * into v_l;
  if not found then raise exception 'licence not found' using errcode = 'P0404'; end if;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.license.active_changed', 'library_digital_licenses', p_license_id::text, jsonb_build_object('active', v_l.active));
  return to_jsonb(v_l);
end $$;
revoke all on function public.library_digital_license_set_active_v1(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.library_digital_license_set_active_v1(uuid, uuid, uuid, boolean) to service_role;

create function public.library_digital_access_v1(p_tenant_id uuid, p_actor_id uuid, p_book_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_book public.library_books%rowtype; v_type text; v_borrower uuid; v_l public.library_digital_licenses%rowtype; v_used integer; v_today timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc'; v_seen boolean := false;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, null);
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
revoke all on function public.library_digital_access_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_digital_access_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Acquisition (Module 17): a library request is bound to an approved indent; stock is added only against a real goods-receipt line.
-- ---------------------------------------------------------------------------
create function public.library_acquisition_request_v1(p_tenant_id uuid, p_actor_id uuid, p_indent_id uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; v_ind record; v_req public.library_acquisition_requests%rowtype; v_it jsonb; v_line record; v_book uuid; v_n integer; v_seen uuid[] := '{}'; v_books uuid[] := '{}';
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then raise exception 'items are required' using errcode = '22023'; end if;
  select id, status into v_ind from public.purchase_indents where tenant_id = p_tenant_id and id = p_indent_id for share;
  if not found then raise exception 'indent not found' using errcode = 'P0404'; end if;
  if v_ind.status not in ('approved','converted_to_po') then raise exception 'indent must be approved' using errcode = 'P0409'; end if;
  select * into v_req from public.library_acquisition_requests where tenant_id = p_tenant_id and procurement_indent_id = p_indent_id;
  if found then return to_jsonb(v_req) || jsonb_build_object('replayed', true); end if;
  for v_it in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_it) <> 'object' or (v_it ->> 'book_id') !~ '^[0-9a-fA-F-]{36}$' or (v_it ->> 'indent_line_id') !~ '^[0-9a-fA-F-]{36}$' or (v_it ->> 'copies') !~ '^[0-9]{1,5}$' or (v_it ->> 'copies')::integer < 1 then
      raise exception 'invalid item' using errcode = '22023';
    end if;
    if (v_it ->> 'indent_line_id')::uuid = any(v_seen) or (v_it ->> 'book_id')::uuid = any(v_books) then raise exception 'duplicate item' using errcode = '22023'; end if;
    v_seen := v_seen || (v_it ->> 'indent_line_id')::uuid; v_books := v_books || (v_it ->> 'book_id')::uuid;
    select * into v_line from public.purchase_indent_lines where tenant_id = p_tenant_id and id = (v_it ->> 'indent_line_id')::uuid and indent_id = p_indent_id;
    if not found or v_line.item_code is null then raise exception 'indent line not found or has no item code' using errcode = 'P0404'; end if;
    if (v_it ->> 'copies')::integer > v_line.quantity then raise exception 'requested copies exceed the indent quantity' using errcode = 'P0409'; end if;
    perform 1 from public.library_books where tenant_id = p_tenant_id and id = (v_it ->> 'book_id')::uuid;
    if not found then raise exception 'book not found' using errcode = 'P0404'; end if;
  end loop;
  insert into public.library_acquisition_requests (tenant_id, procurement_indent_id, requested_by) values (p_tenant_id, p_indent_id, p_actor_id) returning * into v_req;
  for v_it in select * from jsonb_array_elements(p_items) loop
    select item_code into v_line from public.purchase_indent_lines where tenant_id = p_tenant_id and id = (v_it ->> 'indent_line_id')::uuid;
    insert into public.library_acquisition_items (tenant_id, request_id, book_id, purchase_indent_line_id, item_code, requested_copies)
    values (p_tenant_id, v_req.id, (v_it ->> 'book_id')::uuid, (v_it ->> 'indent_line_id')::uuid, v_line.item_code, (v_it ->> 'copies')::integer);
  end loop;
  perform private.library_audit(p_tenant_id, p_actor_id, v_role, 'library.acquisition.requested', 'library_acquisition_requests', v_req.id::text, jsonb_build_object('indent_id', p_indent_id));
  return to_jsonb(v_req) || jsonb_build_object('replayed', false);
end $$;
revoke all on function public.library_acquisition_request_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.library_acquisition_request_v1(uuid, uuid, uuid, jsonb) to service_role;

create function public.library_acquisition_receive_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_grn_line_id uuid, p_copies integer, p_accessions text[] default null) returns jsonb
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
  select gl.accepted_qty, pol.item_code, po.indent_id into v_grn from public.goods_receipt_lines gl
    join public.purchase_order_lines pol on pol.tenant_id = gl.tenant_id and pol.id = gl.po_line_id
    join public.purchase_orders po on po.tenant_id = pol.tenant_id and po.id = pol.po_id
   where gl.tenant_id = p_tenant_id and gl.id = p_grn_line_id;
  if not found then raise exception 'goods receipt line not found' using errcode = 'P0404'; end if;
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
revoke all on function public.library_acquisition_receive_v1(uuid, uuid, uuid, uuid, integer, text[]) from public, anon, authenticated;
grant execute on function public.library_acquisition_receive_v1(uuid, uuid, uuid, uuid, integer, text[]) to service_role;

-- ---------------------------------------------------------------------------
-- Module 25 no-dues contract: library-no-dues.v1
-- ---------------------------------------------------------------------------
create function public.library_no_dues_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_loans integer; v_fines integer; v_fine_amount bigint; v_coll integer; v_disp integer;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  if not exists (select 1 from public.students where tenant_id = p_tenant_id and id = p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  select count(*) into v_loans from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and status = 'issued';
  select count(*), coalesce(sum(fine_paise), 0) into v_fines, v_fine_amount from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and fine_status = 'pending';
  select count(*) into v_coll from public.library_fine_collections where tenant_id = p_tenant_id and student_id = p_student_id and status in ('queued','requested');
  select count(*) into v_disp from public.library_fine_disputes d join public.library_loans l on l.tenant_id = d.tenant_id and l.id = d.loan_id where d.tenant_id = p_tenant_id and l.student_id = p_student_id and d.status = 'pending';
  return jsonb_build_object('contract', 'library-no-dues.v1', 'student_id', p_student_id, 'library_cleared', (v_loans = 0 and v_fines = 0 and v_coll = 0 and v_disp = 0),
    'open_loans', v_loans, 'pending_fines', v_fines, 'pending_fine_paise', v_fine_amount, 'active_collections', v_coll, 'open_disputes', v_disp, 'evaluated_at', now());
end $$;
revoke all on function public.library_no_dues_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.library_no_dues_v1(uuid, uuid, uuid) to service_role;
