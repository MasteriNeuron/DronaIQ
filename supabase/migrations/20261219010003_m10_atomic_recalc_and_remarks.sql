-- DronaIQ Module 10 / 010003 — Final Backend Completion:
-- Atomic recalculation RPC, optimistic-locked remarks/moderation/amendment RPCs,
-- and controlled report-card version revocation RPC.
--
-- Strictly additive migration on top of 20261219010001 and 20261219010002.
-- Zero new tables (keeps Module 10 tenant-scoped table count at 9).
-- Never modifies 026 or any other module's tables or migrations.
-- Every SECURITY DEFINER function pins SET search_path = '' and grants EXECUTE only to service_role.

-- ---------------------------------------------------------------------------
-- 1. Single-transaction recalculation + moderation apply + handoff mark +
--    batch transition + history + approval + outbox event.
-- ---------------------------------------------------------------------------
create function public.recalculate_result_batch(
  p_tenant_id        uuid,
  p_batch_id         uuid,
  p_actor_user_id    uuid,
  p_actor_role       text,
  p_expected_version integer,
  p_records          jsonb,
  p_handoff_ids      uuid[] default array[]::uuid[],
  p_applied_mod_ids  uuid[] default array[]::uuid[]
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch   public.result_batches%rowtype;
  v_item    jsonb;
  v_count   integer := 0;
  v_mod_cnt integer := 0;
  v_new_ver integer;
  v_now     timestamptz := now();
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
  if v_batch.status not in ('draft', 'processing', 'in_review', 'rejected') then
    raise exception 'cannot recalculate batch in status %', v_batch.status using errcode = 'P0409';
  end if;
  if jsonb_typeof(coalesce(p_records, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_records, '[]'::jsonb)) = 0 then
    raise exception 'recalculation requires at least one student record' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(p_records) loop
    insert into public.result_student_records (
      tenant_id, batch_id, academic_session_id, exam_term_id, class_id, section_id,
      student_id, subject_results_json, input_snapshot_json, policy_snapshot_json,
      attendance_summary_json, total_obtained, total_max, overall_pct, overall_grade,
      gpa, result_status, eligibility_status, missing_subjects, compartment_subjects,
      principal_remarks, calculation_sha256, updated_at
    ) values (
      p_tenant_id,
      v_batch.id,
      v_batch.academic_session_id,
      v_batch.exam_term_id,
      v_batch.class_id,
      v_batch.section_id,
      (v_item->>'student_id')::uuid,
      v_item->'subject_results_json',
      v_item->'input_snapshot_json',
      v_item->'policy_snapshot_json',
      nullif(v_item->'attendance_summary_json', 'null'::jsonb),
      nullif(v_item->>'total_obtained', '')::numeric,
      (v_item->>'total_max')::numeric,
      nullif(v_item->>'overall_pct', '')::numeric,
      v_item->>'overall_grade',
      nullif(v_item->>'gpa', '')::numeric,
      v_item->>'result_status',
      coalesce(v_item->>'eligibility_status', 'not_evaluated'),
      coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_item->'missing_subjects', '[]'::jsonb)) as x), array[]::text[]),
      coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_item->'compartment_subjects', '[]'::jsonb)) as x), array[]::text[]),
      v_item->>'principal_remarks',
      v_item->>'calculation_sha256',
      v_now
    )
    on conflict (tenant_id, batch_id, student_id) do update set
      subject_results_json    = excluded.subject_results_json,
      input_snapshot_json     = excluded.input_snapshot_json,
      policy_snapshot_json    = excluded.policy_snapshot_json,
      attendance_summary_json = excluded.attendance_summary_json,
      total_obtained          = excluded.total_obtained,
      total_max               = excluded.total_max,
      overall_pct             = excluded.overall_pct,
      overall_grade           = excluded.overall_grade,
      gpa                     = excluded.gpa,
      result_status           = excluded.result_status,
      eligibility_status      = excluded.eligibility_status,
      missing_subjects        = excluded.missing_subjects,
      compartment_subjects    = excluded.compartment_subjects,
      principal_remarks       = coalesce(excluded.principal_remarks, public.result_student_records.principal_remarks),
      calculation_sha256      = excluded.calculation_sha256,
      updated_at              = v_now;
    v_count := v_count + 1;
  end loop;

  if p_handoff_ids is not null and cardinality(p_handoff_ids) > 0 then
    update public.result_handoff_ingestions
       set status = 'processed', updated_at = v_now
     where tenant_id = p_tenant_id
       and id = any(p_handoff_ids)
       and status = 'validated';
  end if;

  v_new_ver := v_batch.optimistic_version + 1;

  if p_applied_mod_ids is not null and cardinality(p_applied_mod_ids) > 0 then
    update public.result_moderation_proposals
       set status = 'applied',
           applied_at = v_now,
           applied_by = p_actor_user_id,
           applied_optimistic_version = v_new_ver
     where tenant_id = p_tenant_id
       and batch_id = p_batch_id
       and id = any(p_applied_mod_ids)
       and status = 'approved';
    get diagnostics v_mod_cnt = row_count;
  end if;

  update public.result_batches
     set status = 'in_review',
         optimistic_version = v_new_ver,
         updated_at = v_now
   where tenant_id = p_tenant_id and id = p_batch_id;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason, metadata)
  values (
    p_tenant_id, p_batch_id, v_batch.status, 'in_review', p_actor_user_id, p_actor_role,
    format('Calculated %s student result(s)%s', v_count, case when v_mod_cnt > 0 then format(' with %s moderation(s)', v_mod_cnt) else '' end),
    jsonb_build_object('optimistic_version', v_new_ver, 'student_count', v_count, 'applied_moderation_count', v_mod_cnt)
  );

  insert into public.result_approvals (tenant_id, batch_id, stage, decision, approver_user_id, approver_role, reason)
  values (p_tenant_id, p_batch_id, 'review', 'submitted', p_actor_user_id, p_actor_role, format('Calculated %s student result(s)', v_count));

  perform public.emit_domain_event(
    p_tenant_id,
    'result.calculated',
    jsonb_build_object(
      'schema_version', 1,
      'batch_id', p_batch_id,
      'optimistic_version', v_new_ver,
      'student_count', v_count,
      'applied_moderation_count', v_mod_cnt
    ) || case when v_batch.correlation_id is not null then jsonb_build_object('correlation_id', v_batch.correlation_id) else '{}'::jsonb end,
    'result.calculated:' || p_batch_id::text || ':v' || v_new_ver::text
  );

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'in_review',
    'student_count', v_count,
    'applied_moderation_count', v_mod_cnt,
    'optimistic_version', v_new_ver
  );
end;
$$;
revoke all on function public.recalculate_result_batch(uuid, uuid, uuid, text, integer, jsonb, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.recalculate_result_batch(uuid, uuid, uuid, text, integer, jsonb, uuid[], uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Optimistic-locked report-card remarks update (bumps batch optimistic_version)
-- ---------------------------------------------------------------------------
create function public.update_result_remarks(
  p_tenant_id         uuid,
  p_batch_id          uuid,
  p_student_id        uuid,
  p_actor_user_id     uuid,
  p_actor_role        text,
  p_expected_version  integer,
  p_set_teacher       boolean,
  p_teacher_remarks   text,
  p_set_principal     boolean,
  p_principal_remarks text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch   public.result_batches%rowtype;
  v_rec     public.result_student_records%rowtype;
  v_new_ver integer;
  v_now     timestamptz := now();
begin
  select * into v_batch
    from public.result_batches
   where tenant_id = p_tenant_id and id = p_batch_id
   for update;
  if not found then
    raise exception 'result batch not found' using errcode = 'P0404';
  end if;
  if v_batch.status in ('published', 'superseded', 'cancelled') then
    raise exception 'cannot edit remarks on batch in status %', v_batch.status using errcode = 'P0409';
  end if;
  if p_expected_version is not null and v_batch.optimistic_version <> p_expected_version then
    raise exception 'stale batch version (expected %, actual %)', p_expected_version, v_batch.optimistic_version using errcode = 'P0409';
  end if;
  if p_set_principal and p_actor_role not in ('super_admin', 'principal') then
    raise exception 'only principal or super_admin may set principal remarks' using errcode = 'P0403';
  end if;

  update public.result_student_records
     set teacher_remarks = case when p_set_teacher then p_teacher_remarks else teacher_remarks end,
         principal_remarks = case when p_set_principal then p_principal_remarks else principal_remarks end,
         updated_at = v_now
   where tenant_id = p_tenant_id
     and batch_id = p_batch_id
     and student_id = p_student_id
   returning * into v_rec;
  if not found then
    raise exception 'student result record not found in batch' using errcode = 'P0404';
  end if;

  v_new_ver := v_batch.optimistic_version + 1;
  update public.result_batches
     set optimistic_version = v_new_ver, updated_at = v_now
   where tenant_id = p_tenant_id and id = p_batch_id;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason, metadata)
  values (
    p_tenant_id, p_batch_id, v_batch.status, v_batch.status, p_actor_user_id, p_actor_role,
    'Updated student remarks',
    jsonb_build_object('student_id', p_student_id, 'optimistic_version', v_new_ver, 'set_teacher', p_set_teacher, 'set_principal', p_set_principal)
  );

  return jsonb_build_object(
    'record', to_jsonb(v_rec),
    'optimistic_version', v_new_ver
  );
end;
$$;
revoke all on function public.update_result_remarks(uuid, uuid, uuid, uuid, text, integer, boolean, text, boolean, text) from public, anon, authenticated;
grant execute on function public.update_result_remarks(uuid, uuid, uuid, uuid, text, integer, boolean, text, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Atomic, optimistic-locked moderation proposal creation with source binding
-- ---------------------------------------------------------------------------
create function public.create_result_moderation_proposal(
  p_tenant_id        uuid,
  p_batch_id         uuid,
  p_actor_user_id    uuid,
  p_expected_version integer,
  p_student_id       uuid,
  p_subject_id       uuid,
  p_scope            text,
  p_proposal_type    text,
  p_proposed_delta   numeric,
  p_proposed_value   text,
  p_reason           text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.result_batches%rowtype;
  v_rec   public.result_student_records%rowtype;
  v_prop  public.result_moderation_proposals%rowtype;
  v_sha   text := null;
  v_orig  jsonb := null;
begin
  select * into v_batch
    from public.result_batches
   where tenant_id = p_tenant_id and id = p_batch_id
   for update;
  if not found then
    raise exception 'result batch not found' using errcode = 'P0404';
  end if;
  if v_batch.status in ('published', 'superseded', 'cancelled') then
    raise exception 'cannot propose moderation on batch in status %', v_batch.status using errcode = 'P0409';
  end if;
  if p_expected_version is not null and v_batch.optimistic_version <> p_expected_version then
    raise exception 'stale batch version (expected %, actual %)', p_expected_version, v_batch.optimistic_version using errcode = 'P0409';
  end if;

  if p_student_id is not null then
    select * into v_rec
      from public.result_student_records
     where tenant_id = p_tenant_id and batch_id = p_batch_id and student_id = p_student_id;
    if found then
      v_sha := v_rec.calculation_sha256;
      v_orig := jsonb_build_object(
        'total_obtained', v_rec.total_obtained,
        'total_max', v_rec.total_max,
        'overall_pct', v_rec.overall_pct,
        'overall_grade', v_rec.overall_grade,
        'result_status', v_rec.result_status
      );
    end if;
  end if;

  insert into public.result_moderation_proposals (
    tenant_id, batch_id, student_id, subject_id, scope, proposal_type,
    proposed_delta, proposed_value, reason, proposed_by,
    base_optimistic_version, base_calculation_sha256, original_value_json
  ) values (
    p_tenant_id, p_batch_id, p_student_id, p_subject_id, p_scope, p_proposal_type,
    p_proposed_delta, p_proposed_value, btrim(p_reason), p_actor_user_id,
    v_batch.optimistic_version, v_sha, v_orig
  ) returning * into v_prop;

  return to_jsonb(v_prop);
end;
$$;
revoke all on function public.create_result_moderation_proposal(uuid, uuid, uuid, integer, uuid, uuid, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.create_result_moderation_proposal(uuid, uuid, uuid, integer, uuid, uuid, text, text, numeric, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Atomic idempotent amendment batch creation
-- ---------------------------------------------------------------------------
create function public.create_result_amendment_batch(
  p_tenant_id          uuid,
  p_published_batch_id uuid,
  p_actor_user_id      uuid,
  p_actor_role         text,
  p_idempotency_key    text,
  p_amendment_reason   text,
  p_policy_version_id  uuid default null,
  p_source_handoff_ids uuid[] default null,
  p_correlation_id     text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orig     public.result_batches%rowtype;
  v_existing public.result_batches%rowtype;
  v_created  public.result_batches%rowtype;
  v_next_ver integer;
begin
  if length(btrim(coalesce(p_amendment_reason, ''))) < 5 then
    raise exception 'amendment reason must be at least 5 characters' using errcode = '22023';
  end if;

  select * into v_orig
    from public.result_batches
   where tenant_id = p_tenant_id and id = p_published_batch_id
   for update;
  if not found then
    raise exception 'published result batch not found' using errcode = 'P0404';
  end if;

  select * into v_existing
    from public.result_batches
   where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('batch', to_jsonb(v_existing), 'replayed', true);
  end if;

  if v_orig.status <> 'published' then
    raise exception 'only a published result batch can be amended (current: %)', v_orig.status using errcode = 'P0409';
  end if;

  select coalesce(max(batch_version), 0) + 1 into v_next_ver
    from public.result_batches
   where tenant_id = p_tenant_id
     and exam_term_id = v_orig.exam_term_id
     and section_id = v_orig.section_id;

  insert into public.result_batches (
    tenant_id, idempotency_key, academic_session_id, exam_term_id, class_id, section_id,
    campus_code, policy_version_id, source_handoff_ids, status, batch_version,
    amendment_of_batch_id, amendment_reason, prepared_by, correlation_id
  ) values (
    p_tenant_id, p_idempotency_key, v_orig.academic_session_id, v_orig.exam_term_id, v_orig.class_id, v_orig.section_id,
    v_orig.campus_code, coalesce(p_policy_version_id, v_orig.policy_version_id),
    coalesce(p_source_handoff_ids, v_orig.source_handoff_ids), 'draft', v_next_ver,
    p_published_batch_id, btrim(p_amendment_reason), p_actor_user_id, p_correlation_id
  ) returning * into v_created;

  insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason)
  values (p_tenant_id, v_created.id, null, 'draft', p_actor_user_id, p_actor_role, 'Amendment of batch ' || p_published_batch_id::text || ': ' || btrim(p_amendment_reason));

  return jsonb_build_object('batch', to_jsonb(v_created), 'replayed', false);
end;
$$;
revoke all on function public.create_result_amendment_batch(uuid, uuid, uuid, text, text, text, uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.create_result_amendment_batch(uuid, uuid, uuid, text, text, text, uuid, uuid[], text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Controlled revocation of a published report-card version (irreversible)
-- ---------------------------------------------------------------------------
create function public.revoke_report_card_version(
  p_tenant_id     uuid,
  p_version_id    uuid,
  p_actor_user_id uuid,
  p_actor_role    text,
  p_reason        text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rc   public.report_card_versions%rowtype;
  v_snap public.result_published_snapshots%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'revocation reason must be at least 5 characters' using errcode = '22023';
  end if;
  select * into v_rc
    from public.report_card_versions
   where tenant_id = p_tenant_id and id = p_version_id
   for update;
  if not found then
    raise exception 'report card version not found' using errcode = 'P0404';
  end if;
  if v_rc.status = 'revoked' then
    return jsonb_build_object('report_card_version_id', v_rc.id, 'status', 'revoked', 'replayed', true);
  end if;
  if v_rc.status <> 'published' then
    raise exception 'only published report card version can be revoked (current: %)', v_rc.status using errcode = 'P0409';
  end if;

  update public.report_card_versions
     set status = 'revoked'
   where tenant_id = p_tenant_id and id = p_version_id;

  select * into v_snap
    from public.result_published_snapshots
   where tenant_id = p_tenant_id and id = v_rc.published_snapshot_id;

  if found then
    insert into public.result_batch_history (tenant_id, batch_id, from_status, to_status, actor_user_id, actor_role, reason, metadata)
    values (
      p_tenant_id, v_snap.batch_id, 'published', 'published', p_actor_user_id, p_actor_role,
      'Revoked report card version ' || v_rc.version_number::text || ': ' || btrim(p_reason),
      jsonb_build_object('report_card_version_id', v_rc.id, 'student_id', v_rc.student_id, 'action', 'report_card_revoked')
    );
    perform public.emit_domain_event(
      p_tenant_id,
      'result.amended',
      jsonb_build_object('schema_version', 1, 'batch_id', v_snap.batch_id, 'report_card_version_id', v_rc.id, 'action', 'revoked'),
      'report_card.revoked:' || v_rc.id::text
    );
  end if;

  return jsonb_build_object('report_card_version_id', v_rc.id, 'status', 'revoked', 'replayed', false);
end;
$$;
revoke all on function public.revoke_report_card_version(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.revoke_report_card_version(uuid, uuid, uuid, text, text) to service_role;
