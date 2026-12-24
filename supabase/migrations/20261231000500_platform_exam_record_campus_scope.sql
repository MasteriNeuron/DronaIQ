-- Candidate 1.2: examination incidents and rubric evaluations join the student-record campus boundary of 20261231000410. An incident that names no student
-- stays open to any staff member with some campus scope. Forward only, replaces one function (grants are kept by create or replace).
-- Recovery: re-apply the function body from 20261231000410.

create or replace function public.platform_record_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid;
begin
  if p_actor_id is null or p_id is null then return false; end if;
  case p_kind
    when 'student' then v_student := p_id;
    when 'fee_payment' then select student_id into v_student from public.fee_payments where tenant_id = p_tenant_id and id = p_id;
    when 'fee_waiver' then select student_id into v_student from public.fee_waiver_requests where tenant_id = p_tenant_id and id = p_id;
    when 'fee_adjustment' then select student_id into v_student from public.fee_adjustments where tenant_id = p_tenant_id and id = p_id;
    when 'exam_registration' then select student_id into v_student from public.exam_candidate_registrations where tenant_id = p_tenant_id and id = p_id;
    when 'exam_reevaluation' then select student_id into v_student from public.exam_reevaluation_requests where tenant_id = p_tenant_id and id = p_id;
    when 'exam_malpractice_case' then select student_id into v_student from public.exam_malpractice_cases where tenant_id = p_tenant_id and id = p_id;
    when 'exam_supplementary_candidate' then select student_id into v_student from public.exam_supplementary_candidates where tenant_id = p_tenant_id and id = p_id;
    when 'exam_omr_sheet' then select student_id into v_student from public.exam_omr_sheets where tenant_id = p_tenant_id and id = p_id;
    when 'result_moderation' then select student_id into v_student from public.result_moderation_proposals where tenant_id = p_tenant_id and id = p_id;
    when 'report_card_version' then select student_id into v_student from public.report_card_versions where tenant_id = p_tenant_id and id = p_id;
    when 'transport_application' then select student_id into v_student from public.transport_applications where tenant_id = p_tenant_id and id = p_id;
    when 'transport_clearance_proposal' then select student_id into v_student from public.transport_fee_clearance_history where tenant_id = p_tenant_id and id = p_id and action = 'proposed';
    when 'transport_incident' then
      select student_id into v_student from public.transport_incidents where tenant_id = p_tenant_id and id = p_id;
      if found and v_student is null then return (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode') in ('school_wide', 'scoped'); end if;
    when 'exam_rubric_evaluation' then select student_id into v_student from public.exam_rubric_evaluations where tenant_id = p_tenant_id and id = p_id;
    when 'exam_incident' then
      select student_id into v_student from public.exam_incidents where tenant_id = p_tenant_id and id = p_id;
      if found and v_student is null then return (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode') in ('school_wide', 'scoped'); end if;
    else raise exception 'unknown record kind' using errcode = '22023';
  end case;
  return private.sis_student_in_scope(p_tenant_id, p_actor_id, v_student);
end $$;

revoke all on function public.platform_record_in_scope_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.platform_record_in_scope_v1(uuid, uuid, text, uuid) to service_role;
