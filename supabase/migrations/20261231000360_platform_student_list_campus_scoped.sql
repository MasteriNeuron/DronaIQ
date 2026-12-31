-- S13: the student list and the student CSV export were school-wide, so a principal limited to one campus received every campus's students.
--
-- sis_list_students_scoped_v1 is the campus-aware list. The caller is named (p_actor_id) and the boundary is resolved here, in the database, from that person's own active
-- membership through private.campus_scope_state (M27 role and status, M28 campus scope):
--   school_wide -> every student of the school, including students with no campus placement yet;
--   scoped      -> only students whose CURRENT campus placement (valid_to is null) is one of the person's campuses; an unplaced student is school-wide only;
--   anything else (no active membership, parent or student account, unmapped legacy scope, strict scope with no campus) -> total 0, no items, the same answer an empty school gives.
-- A campus_id in the filter can only narrow the result further; it can never add a campus the person does not hold. Total, search, filters, sorting and paging all use the same predicate.
-- It returns the same columns as sis_list_students (no medical notes).
--
-- sis_list_students (unscoped) is kept for one system use only: the bulk-import duplicate check, which must see every admission number of the school. No route calls it any more.
-- Recovery: this migration only adds a function. To undo it, drop function public.sis_list_students_scoped_v1(uuid, uuid, jsonb, integer, integer) and
-- restore the TypeScript callers (lib/modules/sis/service.ts listStudentsFor, lib/modules/bulk-import/service.ts exportStudents, app/api/v1/students/route.ts). No data changes.

create function public.sis_list_students_scoped_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_q text := nullif(btrim(f->>'q'), '');
  v_lim integer := greatest(least(coalesce(p_limit, 50), 200), 1);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint; v_items jsonb;
  v_state jsonb; v_mode text; v_ids uuid[] := '{}'; v_want uuid := nullif(f->>'campus_id', '')::uuid;
begin
  -- The campus boundary comes from the caller's own membership (M27 role and status, M28 campus scope), never from the request.
  if p_actor_id is null then return jsonb_build_object('total', 0, 'items', '[]'::jsonb); end if;
  v_state := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v_state->>'mode';
  if v_mode = 'scoped' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v_state->'campus_ids') x;
  elsif v_mode <> 'school_wide' then
    -- no active membership, parent or student account, unmapped legacy scope, strict scope without a campus: nothing, and the same answer as an empty school
    return jsonb_build_object('total', 0, 'items', '[]'::jsonb);
  end if;
  select count(*) into v_total from public.students s
   where s.tenant_id = p_tenant_id and s.erased_at is null
     and (v_mode = 'school_wide' or exists (select 1 from public.student_campus_placements cp where cp.tenant_id = s.tenant_id and cp.student_id = s.id and cp.valid_to is null and cp.campus_id = any (v_ids)))
     and (v_want is null or exists (select 1 from public.student_campus_placements cw where cw.tenant_id = s.tenant_id and cw.student_id = s.id and cw.valid_to is null and cw.campus_id = v_want))
     and (not f ? 'student_id' or s.id = (f->>'student_id')::uuid)
     and (not f ? 'assigned_to_user' or exists (
          select 1 from public.student_enrollments ae
            join public.teacher_assignments ta on ta.tenant_id = ae.tenant_id and ta.section_id = ae.section_id and ta.academic_session_id = ae.academic_session_id
            join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
           where ae.tenant_id = s.tenant_id and ae.student_id = s.id and sp.user_id = (f->>'assigned_to_user')::uuid))
     and (not f ? 'status' or s.status::text = f->>'status') and (not f ? 'apaar_status' or s.apaar_status = f->>'apaar_status')
     and (v_q is null or s.full_name ilike '%' || v_q || '%' or s.admission_no ilike '%' || v_q || '%' or s.pen_number = v_q)
     and (not (f ? 'academic_session_id' or f ? 'class_id' or f ? 'section_id') or exists (
          select 1 from public.student_enrollments e where e.tenant_id = s.tenant_id and e.student_id = s.id
             and (not f ? 'academic_session_id' or e.academic_session_id = (f->>'academic_session_id')::uuid)
             and (not f ? 'class_id' or e.class_id = (f->>'class_id')::uuid) and (not f ? 'section_id' or e.section_id = (f->>'section_id')::uuid)));
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (
    select s.id, s.admission_no, s.full_name, s.class_label, s.section, s.dob, s.gender, s.category, s.rte_beneficiary, s.pen_number, s.apaar_status,
           s.status::text as status, s.admission_date,
           (select to_jsonb(e) - 'tenant_id' from public.student_enrollments e where e.tenant_id = s.tenant_id and e.student_id = s.id
             order by (select a.starts_on from public.academic_sessions a where a.id = e.academic_session_id and a.tenant_id = e.tenant_id) desc limit 1) as enrollment
      from public.students s
     where s.tenant_id = p_tenant_id and s.erased_at is null
     and (v_mode = 'school_wide' or exists (select 1 from public.student_campus_placements cp where cp.tenant_id = s.tenant_id and cp.student_id = s.id and cp.valid_to is null and cp.campus_id = any (v_ids)))
     and (v_want is null or exists (select 1 from public.student_campus_placements cw where cw.tenant_id = s.tenant_id and cw.student_id = s.id and cw.valid_to is null and cw.campus_id = v_want))
       and (not f ? 'student_id' or s.id = (f->>'student_id')::uuid)
       and (not f ? 'assigned_to_user' or exists (
            select 1 from public.student_enrollments ae
              join public.teacher_assignments ta on ta.tenant_id = ae.tenant_id and ta.section_id = ae.section_id and ta.academic_session_id = ae.academic_session_id
              join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
             where ae.tenant_id = s.tenant_id and ae.student_id = s.id and sp.user_id = (f->>'assigned_to_user')::uuid))
       and (not f ? 'status' or s.status::text = f->>'status') and (not f ? 'apaar_status' or s.apaar_status = f->>'apaar_status')
       and (v_q is null or s.full_name ilike '%' || v_q || '%' or s.admission_no ilike '%' || v_q || '%' or s.pen_number = v_q)
       and (not (f ? 'academic_session_id' or f ? 'class_id' or f ? 'section_id') or exists (
            select 1 from public.student_enrollments e where e.tenant_id = s.tenant_id and e.student_id = s.id
               and (not f ? 'academic_session_id' or e.academic_session_id = (f->>'academic_session_id')::uuid)
               and (not f ? 'class_id' or e.class_id = (f->>'class_id')::uuid) and (not f ? 'section_id' or e.section_id = (f->>'section_id')::uuid)))
     order by s.full_name, s.id limit v_lim offset v_off) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

revoke all on function public.sis_list_students_scoped_v1(uuid, uuid, jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.sis_list_students_scoped_v1(uuid, uuid, jsonb, integer, integer) to service_role;
