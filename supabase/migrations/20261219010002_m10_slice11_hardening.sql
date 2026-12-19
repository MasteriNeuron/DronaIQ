-- DronaIQ Module 10 / 010002 — Slice 1.1 Integrity, Moderation, Concurrency & Transactional Outbox Hardening
--
-- Strictly additive migration on top of 20261219010001_m10_results_report_cards.sql.
-- Zero new tables (keeps Module 10 table count at 9). Never modifies 026 or any other module's tables.
--
-- What this migration hardens at the PostgreSQL layer:
--  1. Moderation proposal source binding (base_calculation_sha256, base_optimistic_version, original_value_json),
--     applied-state tracking (applied_at, applied_optimistic_version, applied_by),
--     DB-enforced maker-checker CHECK (decided_by <> proposed_by), and immutability trigger on decided rows.
--  2. Transactional outbox + optimistic concurrency RPCs:
--       - public.transition_result_batch_status(...)
--       - public.decide_result_moderation_proposal(...)
--       - public.mark_result_moderations_applied(...)
--       - public.publish_result_batch(...) hardened with optional p_expected_version + moderation gate.
--  3. Every SECURITY DEFINER function pins SET search_path = '' and grants EXECUTE only to service_role.

-- ---------------------------------------------------------------------------
-- 1. Moderation integrity columns, constraints & immutability guard
-- ---------------------------------------------------------------------------
alter table public.result_moderation_proposals
  add column base_calculation_sha256    text check (base_calculation_sha256 is null or base_calculation_sha256 ~ '^[0-9a-f]{64}$'),
  add column base_optimistic_version    integer check (base_optimistic_version is null or base_optimistic_version >= 1),
  add column original_value_json        jsonb check (original_value_json is null or jsonb_typeof(original_value_json) = 'object'),
  add column applied_at                 timestamptz,
  add column applied_optimistic_version integer check (applied_optimistic_version is null or applied_optimistic_version >= 1),
  add column applied_by                 uuid;

alter table public.result_moderation_proposals
  drop constraint if exists result_moderation_proposals_status_check,
  add constraint result_moderation_proposals_status_check
    check (status in ('pending', 'approved', 'rejected', 'withdrawn', 'stale', 'applied'));

alter table public.result_moderation_proposals
  add constraint result_moderation_no_self_decision
    check (decided_by is null or decided_by <> proposed_by);

alter table public.result_moderation_proposals
  add constraint result_moderation_applied_pair
    check ((status <> 'applied') or (applied_at is not null and applied_by is not null and decided_by is not null));

create function private.guard_result_moderation_proposal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'pending' then
      raise exception 'decided moderation proposals cannot be deleted' using errcode = '55000';
    end if;
    return old;
  end if;

  -- Immutable source/proposal fields once written
  if new.tenant_id is distinct from old.tenant_id
     or new.batch_id is distinct from old.batch_id
     or new.student_id is distinct from old.student_id
     or new.subject_id is distinct from old.subject_id
     or new.scope is distinct from old.scope
     or new.proposal_type is distinct from old.proposal_type
     or new.proposed_delta is distinct from old.proposed_delta
     or new.proposed_value is distinct from old.proposed_value
     or new.reason is distinct from old.reason
     or new.proposed_by is distinct from old.proposed_by
     or new.base_calculation_sha256 is distinct from old.base_calculation_sha256
     or new.base_optimistic_version is distinct from old.base_optimistic_version
     or new.original_value_json is distinct from old.original_value_json then
    raise exception 'moderation proposal content and source binding are immutable' using errcode = '55000';
  end if;

  if old.status = 'pending' then
    return new;
  end if;

  -- Only permitted post-decision transition is approved -> applied during recalculation.
  if old.status = 'approved' and new.status = 'applied'
     and new.decided_by is not distinct from old.decided_by
     and new.decision_reason is not distinct from old.decision_reason
     and new.decided_at is not distinct from old.decided_at then
    return new;
  end if;

  raise exception 'moderation proposal in status % is immutable', old.status using errcode = '55000';
end;
$$;
revoke all on function private.guard_result_moderation_proposal() from public, anon, authenticated;

create trigger result_moderation_proposals_guard
  before update or delete on public.result_moderation_proposals
  for each row execute function private.guard_result_moderation_proposal();

-- ---------------------------------------------------------------------------
-- 2. Atomic moderation decision RPC (maker-checker + stale check + audit)
-- ---------------------------------------------------------------------------
create function public.decide_result_moderation_proposal(
  p_tenant_id           uuid,
  p_proposal_id         uuid,
  p_actor_user_id       uuid,
  p_actor_role          text,
  p_decision            text,
  p_decision_reason     text,
  p_current_calc_sha256 text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop  public.result_moderation_proposals%rowtype;
  v_batch public.result_batches%rowtype;
  v_now   timestamptz := now();
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_decision_reason, ''))) < 3 then
    raise exception 'decision reason is required' using errcode = '22023';
  end if;

  select * into v_prop
    from public.result_moderation_proposals
   where tenant_id = p_tenant_id and id = p_proposal_id
   for update;
  if not found then
    raise exception 'moderation proposal not found' using errcode = 'P0404';
  end if;

  select * into v_batch
    from public.result_batches
   where tenant_id = p_tenant_id and id = v_prop.batch_id
   for update;
  if not found then
    raise exception 'parent result batch not found' using errcode = 'P0404';
  end if;

  if v_prop.status <> 'pending' then
    raise exception 'moderation proposal is already %', v_prop.status using errcode = 'P0409';
  end if;
  if v_batch.status in ('published', 'superseded', 'cancelled') then
    raise exception 'parent batch is %; moderation cannot be decided', v_batch.status using errcode = 'P0409';
  end if;
  if v_prop.proposed_by = p_actor_user_id then
    raise exception 'maker-checker prohibits deciding your own moderation proposal' using errcode = 'P0403';
  end if;

  -- Stale binding detection: if batch version or calculation SHA moved since proposal creation, mark stale.
  if (v_prop.base_optimistic_version is not null and v_batch.optimistic_version <> v_prop.base_optimistic_version)
     or (v_prop.base_calculation_sha256 is not null and p_current_calc_sha256 is not null
         and lower(p_current_calc_sha256) <> lower(v_prop.base_calculation_sha256)) then
    update public.result_moderation_proposals
       set status = 'stale',
           decided_by = p_actor_user_id,
           decision_reason = 'Stale proposal: source batch version or calculation hash changed before decision',
           decided_at = v_now
     where tenant_id = p_tenant_id and id = p_proposal_id;

    insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason, metadata)
    values (
      p_tenant_id, v_batch.id, 'moderation', 'rejected', p_actor_user_id, p_actor_role,
      'Stale proposal rejected automatically',
      jsonb_build_object(
        'proposal_id', p_proposal_id,
        'stale', true,
        'expected_version', v_prop.base_optimistic_version,
        'actual_version', v_batch.optimistic_version
      )
    );

    return jsonb_build_object(
      'proposal_id', p_proposal_id,
      'batch_id', v_batch.id,
      'status', 'stale',
      'stale', true
    );
  end if;

  update public.result_moderation_proposals
     set status = p_decision,
         decided_by = p_actor_user_id,
         decision_reason = btrim(p_decision_reason),
         decided_at = v_now
   where tenant_id = p_tenant_id and id = p_proposal_id;

  insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason, metadata)
  values (
    p_tenant_id, v_batch.id, 'moderation', p_decision, p_actor_user_id, p_actor_role,
    btrim(p_decision_reason),
    jsonb_build_object('proposal_id', p_proposal_id, 'stale', false)
  );

  return jsonb_build_object(
    'proposal_id', p_proposal_id,
    'batch_id', v_batch.id,
    'status', p_decision,
    'stale', false
  );
end;
$$;
revoke all on function public.decide_result_moderation_proposal(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.decide_result_moderation_proposal(uuid, uuid, uuid, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Mark approved moderations as applied atomically during recalculation
-- ---------------------------------------------------------------------------
create function public.mark_result_moderations_applied(
  p_tenant_id          uuid,
  p_batch_id           uuid,
  p_proposal_ids       uuid[],
  p_actor_user_id      uuid,
  p_optimistic_version integer
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  if p_proposal_ids is null or cardinality(p_proposal_ids) = 0 then
    return 0;
  end if;
  update public.result_moderation_proposals
     set status = 'applied',
         applied_at = now(),
         applied_by = p_actor_user_id,
         applied_optimistic_version = p_optimistic_version
   where tenant_id = p_tenant_id
     and batch_id = p_batch_id
     and id = any(p_proposal_ids)
     and status = 'approved';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.mark_result_moderations_applied(uuid, uuid, uuid[], uuid, integer) from public, anon, authenticated;
grant execute on function public.mark_result_moderations_applied(uuid, uuid, uuid[], uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Atomic batch transition RPC (optimistic lock + history + approval + outbox)
--    Eliminates post-update JS event emission divergence on calculate/submit/approve/reject.
-- ---------------------------------------------------------------------------
create function public.transition_result_batch_status(
  p_tenant_id        uuid,
  p_batch_id         uuid,
  p_to_status        text,
  p_actor_user_id    uuid,
  p_actor_role       text,
  p_expected_version integer default null,
  p_reason           text default null,
  p_event_payload    jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch       public.result_batches%rowtype;
  v_policy      public.result_policy_versions%rowtype;
  v_pending_mod integer;
  v_unapplied   integer;
  v_new_ver     integer;
  v_now         timestamptz := now();
  v_event_type  text := null;
  v_stage       text := null;
  v_decision    text := null;
begin
  select * into v_batch
    from public.result_batches
   where tenant_id = p_tenant_id and id = p_batch_id
   for update;
  if not found then
    raise exception 'result batch not found' using errcode = 'P0404';
  end if;

  if p_expected_version is not null and v_batch.optimistic_version <> p_expected_version then
    raise exception 'stale batch version (expected %, actual %)', p_expected_version, v_batch.optimistic_version using errcode = 'P0409';
  end if;

  -- Allowed state machine transitions
  if p_to_status = 'in_review' then
    if v_batch.status not in ('draft', 'processing', 'in_review', 'rejected') then
      raise exception 'cannot recalculate batch in status %', v_batch.status using errcode = 'P0409';
    end if;
    v_event_type := 'result.calculated';
    v_stage := 'review';
    v_decision := 'submitted';
  elsif p_to_status = 'moderation_requested' then
    if v_batch.status not in ('in_review', 'rejected') then
      raise exception 'cannot submit batch from status %', v_batch.status using errcode = 'P0409';
    end if;
    v_event_type := 'result.submitted_for_moderation';
    v_stage := 'submission';
    v_decision := 'submitted';
  elsif p_to_status = 'approved' then
    if v_batch.status not in ('in_review', 'moderation_requested') then
      raise exception 'cannot approve batch in status %', v_batch.status using errcode = 'P0409';
    end if;
    select * into v_policy
      from public.result_policy_versions
     where tenant_id = p_tenant_id and id = v_batch.policy_version_id;
    if coalesce(v_policy.requires_maker_checker, true)
       and v_batch.submitted_by is not null
       and v_batch.submitted_by = p_actor_user_id then
      raise exception 'maker-checker prohibits approving a batch you submitted' using errcode = 'P0403';
    end if;
    select count(*) into v_pending_mod
      from public.result_moderation_proposals
     where tenant_id = p_tenant_id and batch_id = p_batch_id and status = 'pending';
    if v_pending_mod > 0 then
      raise exception '% pending moderation proposal(s) must be resolved before approval', v_pending_mod using errcode = 'P0422';
    end if;
    select count(*) into v_unapplied
      from public.result_moderation_proposals
     where tenant_id = p_tenant_id and batch_id = p_batch_id and status = 'approved';
    if v_unapplied > 0 then
      raise exception '% approved moderation proposal(s) must be applied via recalculation before approval', v_unapplied using errcode = 'P0422';
    end if;
    v_event_type := 'result.approved';
    v_stage := 'approval';
    v_decision := 'approved';
  elsif p_to_status = 'rejected' then
    if v_batch.status not in ('in_review', 'moderation_requested', 'approved') then
      raise exception 'cannot reject batch in status %', v_batch.status using errcode = 'P0409';
    end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then
      raise exception 'rejection reason is required' using errcode = '22023';
    end if;
    v_stage := 'approval';
    v_decision := 'rejected';
  else
    raise exception 'unsupported batch transition target %', p_to_status using errcode = '22023';
  end if;

  v_new_ver := v_batch.optimistic_version + 1;

  update public.result_batches
     set status = p_to_status,
         submitted_by = case when p_to_status = 'moderation_requested' then p_actor_user_id else submitted_by end,
         submitted_at = case when p_to_status = 'moderation_requested' then v_now else submitted_at end,
         approved_by = case when p_to_status = 'approved' then p_actor_user_id else approved_by end,
         approved_at = case when p_to_status = 'approved' then v_now else approved_at end,
         rejection_reason = case when p_to_status = 'rejected' then btrim(p_reason) else rejection_reason end,
         optimistic_version = v_new_ver,
         updated_at = v_now
   where tenant_id = p_tenant_id and id = p_batch_id;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason, metadata)
  values (
    p_tenant_id, p_batch_id, v_batch.status, p_to_status, p_actor_user_id, p_actor_role,
    coalesce(nullif(btrim(p_reason), ''), 'Batch transitioned to ' || p_to_status),
    jsonb_build_object('optimistic_version', v_new_ver)
  );

  if v_stage is not null then
    insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason)
    values (p_tenant_id, p_batch_id, v_stage, v_decision, p_actor_user_id, p_actor_role, nullif(btrim(coalesce(p_reason, '')), ''));
  end if;

  if v_event_type is not null then
    perform public.emit_domain_event(
      p_tenant_id,
      v_event_type,
      jsonb_build_object('schema_version', 1, 'batch_id', p_batch_id, 'optimistic_version', v_new_ver)
        || coalesce(p_event_payload, '{}'::jsonb)
        || case when v_batch.correlation_id is not null then jsonb_build_object('correlation_id', v_batch.correlation_id) else '{}'::jsonb end,
      v_event_type || ':' || p_batch_id::text || ':v' || v_new_ver::text
    );
  end if;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'from_status', v_batch.status,
    'status', p_to_status,
    'optimistic_version', v_new_ver
  );
end;
$$;
revoke all on function public.transition_result_batch_status(uuid, uuid, text, uuid, text, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.transition_result_batch_status(uuid, uuid, text, uuid, text, integer, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Harden public.publish_result_batch with optimistic version check & moderation gates
-- ---------------------------------------------------------------------------
drop function if exists public.publish_result_batch(uuid, uuid, uuid, text, jsonb, jsonb, jsonb);

create function public.publish_result_batch(
  p_tenant_id        uuid,
  p_batch_id         uuid,
  p_actor_user_id    uuid,
  p_actor_role       text,
  p_school_snap      jsonb,
  p_academic_snap    jsonb,
  p_cards            jsonb,
  p_expected_version integer default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch       public.result_batches%rowtype;
  v_policy      public.result_policy_versions%rowtype;
  v_item        jsonb;
  v_prev        public.result_published_snapshots%rowtype;
  v_prev_rc     public.report_card_versions%rowtype;
  v_next_v      integer;
  v_snap_id     uuid;
  v_rc_id       uuid;
  v_count       integer := 0;
  v_event       text;
  v_is_amend    boolean;
  v_pending_mod integer;
  v_unapplied   integer;
begin
  select * into v_batch from public.result_batches
   where tenant_id = p_tenant_id and id = p_batch_id
   for update;
  if not found then
    raise exception 'result batch not found' using errcode = 'P0404';
  end if;
  if v_batch.status = 'published' then
    return jsonb_build_object('batch_id', v_batch.id, 'status', 'published', 'replayed', true);
  end if;
  if p_expected_version is not null and v_batch.optimistic_version <> p_expected_version then
    raise exception 'stale batch version (expected %, actual %)', p_expected_version, v_batch.optimistic_version using errcode = 'P0409';
  end if;
  if v_batch.status <> 'approved' then
    raise exception 'result batch must be approved before publication (current: %)', v_batch.status using errcode = 'P0409';
  end if;

  select count(*) into v_pending_mod
    from public.result_moderation_proposals
   where tenant_id = p_tenant_id and batch_id = p_batch_id and status = 'pending';
  if v_pending_mod > 0 then
    raise exception '% pending moderation proposal(s) block publication', v_pending_mod using errcode = 'P0422';
  end if;
  select count(*) into v_unapplied
    from public.result_moderation_proposals
   where tenant_id = p_tenant_id and batch_id = p_batch_id and status = 'approved';
  if v_unapplied > 0 then
    raise exception '% approved moderation proposal(s) must be applied before publication', v_unapplied using errcode = 'P0422';
  end if;

  select * into v_policy from public.result_policy_versions
   where tenant_id = p_tenant_id and id = v_batch.policy_version_id
   for update;
  if not found then
    raise exception 'policy version not found' using errcode = 'P0404';
  end if;

  update public.result_policy_versions set is_locked = true, updated_at = now()
   where tenant_id = p_tenant_id and id = v_policy.id and not is_locked;

  v_is_amend := v_batch.amendment_of_batch_id is not null;

  for v_item in select * from jsonb_array_elements(coalesce(p_cards, '[]'::jsonb)) loop
    select * into v_prev from public.result_published_snapshots
     where tenant_id = p_tenant_id and exam_term_id = v_batch.exam_term_id
       and student_id = (v_item->>'student_id')::uuid
     order by result_version_number desc limit 1;

    v_next_v := coalesce(v_prev.result_version_number, 0) + 1;

    insert into public.result_published_snapshots (
      tenant_id, batch_id, result_version_number, academic_session_id, exam_term_id,
      class_id, section_id, student_id, policy_version_id, policy_snapshot_json,
      result_snapshot_json, payload_sha256, supersedes_snapshot_id, amendment_reason,
      published_by
    ) values (
      p_tenant_id, v_batch.id, v_next_v, v_batch.academic_session_id, v_batch.exam_term_id,
      v_batch.class_id, v_batch.section_id, (v_item->>'student_id')::uuid, v_policy.id,
      v_item->'policy_snapshot_json', v_item->'result_snapshot_json', v_item->>'payload_sha256',
      v_prev.id, v_batch.amendment_reason, p_actor_user_id
    ) returning id into v_snap_id;

    select * into v_prev_rc from public.report_card_versions
     where tenant_id = p_tenant_id and exam_term_id = v_batch.exam_term_id
       and student_id = (v_item->>'student_id')::uuid and status = 'published'
     order by version_number desc limit 1;

    if found then
      update public.report_card_versions set status = 'superseded'
       where tenant_id = p_tenant_id and id = v_prev_rc.id;
    end if;

    insert into public.report_card_versions (
      tenant_id, published_snapshot_id, student_id, academic_session_id, exam_term_id,
      section_id, version_number, verification_code, school_snapshot_json,
      academic_snapshot_json, attendance_snapshot_json, report_card_json,
      teacher_remarks, principal_remarks, payload_sha256, is_reissue,
      reissue_of_version_id, reissue_reason, status, published_by
    ) values (
      p_tenant_id, v_snap_id, (v_item->>'student_id')::uuid, v_batch.academic_session_id, v_batch.exam_term_id,
      v_batch.section_id, v_next_v, v_item->>'verification_code', p_school_snap,
      p_academic_snap, nullif(v_item->'attendance_snapshot_json', 'null'::jsonb), v_item->'report_card_json',
      v_item->>'teacher_remarks', v_item->>'principal_remarks', v_item->>'payload_sha256',
      v_is_amend or v_prev_rc.id is not null, v_prev_rc.id, v_batch.amendment_reason, 'published', p_actor_user_id
    ) returning id into v_rc_id;

    perform public.emit_domain_event(
      p_tenant_id,
      case when v_is_amend or v_prev_rc.id is not null then 'report_card.reissued' else 'report_card.generated' end,
      jsonb_build_object('schema_version', 1, 'report_card_version_id', v_rc_id, 'batch_id', v_batch.id, 'version_number', v_next_v, 'exam_term_id', v_batch.exam_term_id),
      'report_card:' || v_rc_id::text
    );

    v_count := v_count + 1;
  end loop;

  update public.result_batches
     set status = 'published', published_by = p_actor_user_id, published_at = now(),
         optimistic_version = optimistic_version + 1, updated_at = now()
   where tenant_id = p_tenant_id and id = v_batch.id;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason)
  values (p_tenant_id, v_batch.id, 'approved', 'published', p_actor_user_id, p_actor_role, coalesce(v_batch.amendment_reason, 'Published official results'));

  insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason)
  values (p_tenant_id, v_batch.id, case when v_is_amend then 'amendment' else 'publication' end, 'published', p_actor_user_id, p_actor_role, v_batch.amendment_reason);

  v_event := case when v_is_amend then 'result.amended' else 'result.published' end;
  perform public.emit_domain_event(
    p_tenant_id,
    v_event,
    jsonb_build_object('schema_version', 1, 'batch_id', v_batch.id, 'exam_term_id', v_batch.exam_term_id, 'section_id', v_batch.section_id, 'count', v_count),
    v_event || ':' || v_batch.id::text
  );

  return jsonb_build_object('batch_id', v_batch.id, 'status', 'published', 'published_count', v_count, 'replayed', false);
end;
$$;
revoke all on function public.publish_result_batch(uuid, uuid, uuid, text, jsonb, jsonb, jsonb, integer) from public, anon, authenticated;
grant execute on function public.publish_result_batch(uuid, uuid, uuid, text, jsonb, jsonb, jsonb, integer) to service_role;
