-- S13 remaining student-data reads: batch scope helpers for the Credentials and Gate modules, a scoped Library no-dues check, and the chatbot's guardian access rule.
--
-- Same rule as migrations 20261231000360 and 20261231000370: the boundary is resolved here from the caller's own active membership through private.campus_scope_state
-- (school-wide, or the person's campuses; anything else gets nothing, and an out-of-scope record answers like a missing one).
--
--   public.sis_students_in_scope_v1(tenant, actor, student_ids[])  -> the subset of those students the caller may see (batch form of sis_student_in_scope_v1)
--   public.sis_campus_scope_v1(tenant, actor)                      -> {mode: school_wide|scoped|none, campus_ids: [...]} for modules that filter a table by its own campus column (Gate passes)
--   public.credentials_in_scope_v1(tenant, actor, credential_ids[]) -> the subset of those ID/admit cards the caller may see: a student or exam-seat card needs the student in scope,
--                                                                       a guardian card needs the guardian in scope, staff and visitor cards are not student data
--   public.library_no_dues_v1 (replaced, same signature and output)  -> 'student not found' for a student outside the caller's scope (was: any student of the school)
--   public.chatbot_family_wards_v1(tenant, user)                    -> the children a signed-in guardian may be told about: a verified, not suspended or disputed link with no
--                                                                       custody 'no information' restriction (private.fam_access_reason, M4); a student's own record is not part of this
--
-- Recovery: nothing here changes data. Drop the four new functions and restore public.library_no_dues_v1 from migration 20261219016003, then revert the TypeScript callers
-- listed in docs/DRONAIQ_REMAINING_STUDENT_DATA_ACCESS_SECURITY_REPORT.md.

create function public.sis_students_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_student_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_mode text; v_ids uuid[] := '{}';
begin
  if p_actor_id is null or p_student_ids is null or cardinality(p_student_ids) = 0 then return '{}'; end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v->>'mode';
  if v_mode = 'school_wide' then
    return coalesce((select array_agg(s.id) from public.students s where s.tenant_id = p_tenant_id and s.id = any (p_student_ids) and s.erased_at is null), '{}');
  elsif v_mode = 'scoped' then
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x;
    return coalesce((select array_agg(s.id) from public.students s join public.student_campus_placements cp on cp.tenant_id = s.tenant_id and cp.student_id = s.id and cp.valid_to is null and cp.campus_id = any (v_ids)
                      where s.tenant_id = p_tenant_id and s.id = any (p_student_ids) and s.erased_at is null), '{}');
  end if;
  return '{}';
end $$;

create function public.sis_campus_scope_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_mode text;
begin
  if p_actor_id is null then return jsonb_build_object('mode', 'none', 'campus_ids', '[]'::jsonb); end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v->>'mode';
  if v_mode = 'school_wide' then return jsonb_build_object('mode', 'school_wide', 'campus_ids', '[]'::jsonb); end if;
  if v_mode = 'scoped' then return jsonb_build_object('mode', 'scoped', 'campus_ids', v->'campus_ids'); end if;
  return jsonb_build_object('mode', 'none', 'campus_ids', '[]'::jsonb);
end $$;

create function public.credentials_in_scope_v1(p_tenant_id uuid, p_actor_id uuid, p_credential_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_students uuid[]; v_out uuid[] := '{}'; r record;
begin
  if p_actor_id is null or p_credential_ids is null or cardinality(p_credential_ids) = 0 then return '{}'; end if;
  v_students := public.sis_students_in_scope_v1(p_tenant_id, p_actor_id,
    coalesce((select array_agg(c.subject_id) from public.campus_credentials c where c.tenant_id = p_tenant_id and c.id = any (p_credential_ids) and c.subject_type in ('student', 'exam_seat')), '{}'));
  for r in select c.id, c.subject_type, c.subject_id from public.campus_credentials c where c.tenant_id = p_tenant_id and c.id = any (p_credential_ids) loop
    if r.subject_type in ('student', 'exam_seat') then
      if r.subject_id = any (v_students) then v_out := v_out || r.id; end if;
    elsif r.subject_type = 'guardian' then
      if private.sis_guardian_in_scope(p_tenant_id, p_actor_id, r.subject_id) then v_out := v_out || r.id; end if;
    else
      -- staff and visitor cards hold no student data; the caller still needs an active membership
      if (private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode') <> 'none' then v_out := v_out || r.id; end if;
    end if;
  end loop;
  return v_out;
end $$;

create function public.chatbot_family_wards_v1(p_tenant_id uuid, p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name, 'admission_no', s.admission_no) order by s.full_name, s.id), '[]'::jsonb)
    from public.guardians g
    join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
    join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.erased_at is null
   where g.tenant_id = p_tenant_id and g.user_id = p_user_id
     and private.fam_access_reason(p_tenant_id, s.id, g.id, 'basic', 'access') = 'allowed';
$$;

-- Library no-dues: scoped
create or replace function public.library_no_dues_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_loans integer; v_fines integer; v_fine_amount bigint; v_coll integer; v_disp integer;
begin
  v_role := private.library_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  -- S13 remaining reads: a student outside the caller's campus scope answers exactly like a student that does not exist
  if not private.sis_student_in_scope(p_tenant_id, p_actor_id, p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  select count(*) into v_loans from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and status = 'issued';
  select count(*), coalesce(sum(fine_paise), 0) into v_fines, v_fine_amount from public.library_loans where tenant_id = p_tenant_id and student_id = p_student_id and fine_status = 'pending';
  select count(*) into v_coll from public.library_fine_collections where tenant_id = p_tenant_id and student_id = p_student_id and status in ('queued','claimed','requested');
  select count(*) into v_disp from public.library_fine_disputes d join public.library_loans l on l.tenant_id = d.tenant_id and l.id = d.loan_id where d.tenant_id = p_tenant_id and l.student_id = p_student_id and d.status = 'pending';
  return jsonb_build_object('contract', 'library-no-dues.v1', 'student_id', p_student_id, 'library_cleared', (v_loans = 0 and v_fines = 0 and v_coll = 0 and v_disp = 0),
    'open_loans', v_loans, 'pending_fines', v_fines, 'pending_fine_paise', v_fine_amount, 'active_collections', v_coll, 'open_disputes', v_disp, 'evaluated_at', now());
end $$;

revoke all on function public.sis_students_in_scope_v1(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.sis_students_in_scope_v1(uuid, uuid, uuid[]) to service_role;
revoke all on function public.sis_campus_scope_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sis_campus_scope_v1(uuid, uuid) to service_role;
revoke all on function public.credentials_in_scope_v1(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.credentials_in_scope_v1(uuid, uuid, uuid[]) to service_role;
revoke all on function public.chatbot_family_wards_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chatbot_family_wards_v1(uuid, uuid) to service_role;
