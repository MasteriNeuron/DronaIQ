-- Campus scope for M9 (examinations), M10 (results), M11 (fees) and M15 (transport): may this staff member act on this student-linked record?
-- Built on private.sis_student_in_scope (20261231000370), so the boundary is the caller's own membership and the student's current campus placement.
-- A record of another school, outside the caller's campuses, or unknown answers false. A transport incident that names no student is open to any staff member
-- who has some campus scope at the school. Parent and student self-service does not use these functions.
-- Forward only, adds two functions. Recovery: drop function public.platform_record_in_scope_v1(uuid, uuid, text, uuid), public.platform_students_in_scope_v1(uuid, uuid, uuid[]).

create function public.platform_record_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p_id uuid) returns boolean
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
    else raise exception 'unknown record kind' using errcode = '22023';
  end case;
  return private.sis_student_in_scope(p_tenant_id, p_actor_id, v_student);
end $$;

create function public.platform_students_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_student_ids uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(cardinality(p_student_ids), 0) > 0
     and not exists (select 1 from unnest(p_student_ids) s(id) where not private.sis_student_in_scope(p_tenant_id, p_actor_id, s.id))
$$;

revoke all on function public.platform_record_in_scope_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.platform_record_in_scope_v1(uuid, uuid, text, uuid) to service_role;
revoke all on function public.platform_students_in_scope_v1(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.platform_students_in_scope_v1(uuid, uuid, uuid[]) to service_role;
