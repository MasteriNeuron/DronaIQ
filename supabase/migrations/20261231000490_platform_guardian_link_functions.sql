-- About fifteen database functions matched a guardian by the student_guardians row alone, so a suspended, unverified or restricted guardian
-- could still act for the child (event consent and registration, result requests, messages, support records) or be sent messages about them.
-- Each now also asks Module 4: private.family_ok for what a signed-in guardian may see or do, fam_access_reason(..., 'contact') for who may be told.
-- The bodies are the previous definitions with only those conditions added. Forward only, no data change.
-- Recovery: recreate the previous definitions from the migrations that introduced them.

CREATE OR REPLACE FUNCTION private.exam_acts_for_student(p_tenant_id uuid, p_student_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_user_id is not null and (
    exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = p_user_id
              and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.role = 'student' and m.status = 'active'))
    or exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_user_id and private.family_ok(p_tenant_id, p_user_id, p_student_id, 'results')
                  and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.role = 'parent' and m.status = 'active')))
$function$;
revoke all on function private.exam_acts_for_student(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.exam_acts_for_student(uuid, uuid, uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.hdk_student_link_ok(p_tenant uuid, p_user uuid, p_kind text, p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'guardian' then exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant and sg.student_id = p_student and g.user_id = p_user and private.family_ok(p_tenant, p_user, p_student, 'basic'))
    when 'student' then exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.user_id = p_user)
    else exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student) end
$function$;
revoke all on function private.hdk_student_link_ok(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.hdk_student_link_ok(uuid, uuid, text, uuid) to service_role;

CREATE OR REPLACE FUNCTION private.sup_guardian_of(p_tenant uuid, p_user uuid, p_student uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant and g.user_id = p_user and sg.student_id = p_student and private.family_ok(p_tenant, p_user, p_student, 'basic') limit 1
$function$;
revoke all on function private.sup_guardian_of(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.sup_guardian_of(uuid, uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION private.m24_my_students(p_tenant uuid, p_user uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(distinct x.id), '{}') from (
    select s.id from public.students s where s.tenant_id = p_tenant and s.user_id = p_user
    union select sg.student_id from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant and g.user_id = p_user and private.family_ok(p_tenant, p_user, sg.student_id, 'basic')) x
$function$;
revoke all on function private.m24_my_students(uuid, uuid) from public, anon, authenticated;
grant execute on function private.m24_my_students(uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION private.library_self_campuses(p_tenant uuid, p_user uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(distinct c) filter (where c is not null), '{}') from (
    select private.mc_campus_on(p_tenant, s.id, current_date) as c from public.students s where s.tenant_id = p_tenant and s.user_id = p_user
    union all
    select private.mc_campus_on(p_tenant, sg.student_id, current_date) from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
     where sg.tenant_id = p_tenant and g.user_id = p_user and private.family_ok(p_tenant, p_user, sg.student_id, 'basic')
  ) x;
$function$;
revoke all on function private.library_self_campuses(uuid, uuid) from public, anon, authenticated;
grant execute on function private.library_self_campuses(uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.activities_event_consent_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_student_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_guardian uuid; v_event public.school_events%rowtype; v_id uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['parent']);
  if p_action is null or p_action not in ('granted','revoked') then raise exception 'invalid consent action' using errcode = '22023'; end if;
  select g.id into v_guardian from public.student_guardians sg
  join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
  where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor_id and private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic')
  limit 1;
  if v_guardian is null then raise exception 'guardian relationship required' using errcode = '42501'; end if;
  if p_action = 'granted' and not exists (
    select 1 from public.consent_current cc where cc.tenant_id = p_tenant_id
      and cc.student_id = p_student_id and cc.purpose = 'educational_safety' and cc.granted
  ) then raise exception 'Module 4 educational-safety consent required' using errcode = 'P0451'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  insert into public.event_guardian_consents (tenant_id, event_id, student_id, guardian_id, action, actor_id)
  values (p_tenant_id, p_event_id, p_student_id, v_guardian, p_action, p_actor_id)
  returning id into v_id;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.guardian_consent.' || p_action,
    'event_guardian_consents', v_id::text, jsonb_build_object('event_id', p_event_id, 'student_id', p_student_id));
  if p_action = 'revoked' then
    update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now(), updated_by = p_actor_id
     where tenant_id = p_tenant_id and event_id = p_event_id and student_id = p_student_id
       and status in ('pending_payment','registered','waitlisted');
    perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id);
  end if;
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.guardian_consent',
    jsonb_build_object('event_id', p_event_id, 'student_id', p_student_id, 'action', p_action),
    'm24-consent:' || v_id::text);
  return jsonb_build_object('id', v_id, 'event_id', p_event_id, 'student_id', p_student_id, 'action', p_action);
end $function$;
revoke all on function public.activities_event_consent_v1(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.activities_event_consent_v1(uuid, uuid, uuid, uuid, text) to service_role;

CREATE OR REPLACE FUNCTION public.activities_event_participation_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_participation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_participation public.event_participations%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, null);
  perform 1 from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  select * into v_participation from public.event_participations
   where tenant_id = p_tenant_id and event_id = p_event_id and id = p_participation_id for update;
  if not found then raise exception 'participant not found' using errcode = 'P0404'; end if;
  if v_role = 'student' and not exists (
    select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = v_participation.student_id and s.user_id = p_actor_id
  ) then raise exception 'participant may only cancel self' using errcode = '42501'; end if;
  if v_role = 'parent' and not exists (
    select 1 from public.student_guardians sg join public.guardians g
      on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = p_tenant_id and sg.student_id = v_participation.student_id and g.user_id = p_actor_id and private.family_ok(p_tenant_id, p_actor_id, v_participation.student_id, 'basic')
  ) then raise exception 'guardian may only cancel linked child' using errcode = '42501'; end if;
  if v_participation.status not in ('registered','pending_payment','waitlisted') then
    raise exception 'participation cannot be cancelled' using errcode = 'P0409';
  end if;
  update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now(), updated_by = p_actor_id
   where id = p_participation_id returning * into v_participation;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event_participation.cancelled', 'event_participations', p_participation_id::text);
  perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.participation_cancelled',
    jsonb_build_object('event_id', p_event_id, 'participation_id', p_participation_id),
    'm24-participation-cancelled:' || p_participation_id::text);
  return to_jsonb(v_participation);
end $function$;
revoke all on function public.activities_event_participation_cancel_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.activities_event_participation_cancel_v1(uuid, uuid, uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.activities_event_register_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_student_id uuid, p_staff_id uuid, p_idempotency_key text, p_house_id uuid DEFAULT NULL::uuid, p_club_id uuid DEFAULT NULL::uuid, p_role_or_category text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_event public.school_events%rowtype;
  v_participation public.event_participations%rowtype;
  v_status text;
  v_waitlist integer;
  v_active integer;
  v_fee jsonb;
  v_guardian_ok boolean;
  v_student_class uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, null);
  if nullif(btrim(p_idempotency_key),'') is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if (p_student_id is null) = (p_staff_id is null) then raise exception 'exactly one participant is required' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status <> 'registration_open' or v_event.approval_status <> 'approved' then
    raise exception 'event registration is not open' using errcode = 'P0409';
  end if;
  if v_event.registration_opens_at is not null and v_event.registration_opens_at > now() then
    raise exception 'registration has not opened' using errcode = 'P0409';
  end if;
  if v_event.registration_closes_at is not null and v_event.registration_closes_at < now() then
    raise exception 'registration has closed' using errcode = 'P0409';
  end if;

  if p_student_id is not null then
    if v_role = 'student' and not exists (
      select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = p_actor_id
    ) then raise exception 'student may only register self' using errcode = '42501'; end if;
    if v_role = 'parent' and not exists (
      select 1 from public.student_guardians sg join public.guardians g
        on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
       where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor_id and private.family_ok(p_tenant_id, p_actor_id, p_student_id, 'basic')
    ) then raise exception 'guardian may only register linked child' using errcode = '42501'; end if;
    if v_role in ('teacher','admin_staff','principal','super_admin','trustee','accountant') and not exists (
      select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id
    ) then raise exception 'student not found' using errcode = 'P0404'; end if;

    select * into v_participation from public.event_participations p
      where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.student_id = p_student_id
      for update;
    if found and v_participation.status <> 'cancelled' then
      if v_participation.fee_collect_request_id is not null then
        select jsonb_build_object('request_id', r.id, 'reference', r.reference, 'payable_paise', r.payable_paise)
          into v_fee from public.fee_collect_requests r
         where r.tenant_id = p_tenant_id and r.id = v_participation.fee_collect_request_id;
      end if;
      return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', true, 'fee', v_fee);
    end if;

    if v_event.requires_guardian_consent then
      select exists (
        select 1 from public.event_guardian_consents c
        join public.consent_current cc on cc.tenant_id = c.tenant_id and cc.student_id = c.student_id
          and cc.purpose = 'educational_safety' and cc.granted
        where c.tenant_id = p_tenant_id and c.event_id = p_event_id and c.student_id = p_student_id
          and c.action = 'granted'
          and c.created_at = (select max(c2.created_at) from public.event_guardian_consents c2
            where c2.tenant_id = c.tenant_id and c2.event_id = c.event_id
              and c2.student_id = c.student_id and c2.guardian_id = c.guardian_id)
      ) into v_guardian_ok;
      if not coalesce(v_guardian_ok,false) then raise exception 'current guardian consent required' using errcode = 'P0451'; end if;
    end if;
    if v_event.eligibility_json ? 'student_ids' and not exists (
      select 1 from jsonb_array_elements_text(v_event.eligibility_json->'student_ids') x where x = p_student_id::text
    ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
    if v_event.eligibility_json ? 'class_ids' then
      select e.class_id into v_student_class from public.student_enrollments e
       where e.tenant_id = p_tenant_id and e.student_id = p_student_id
         and e.academic_session_id = v_event.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')
       limit 1;
      if v_student_class is null or not exists (
        select 1 from jsonb_array_elements_text(v_event.eligibility_json->'class_ids') x where x = v_student_class::text
      ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
    end if;
    if v_event.eligibility_json ? 'section_ids' and not exists (
      select 1 from public.student_enrollments e
      join jsonb_array_elements_text(v_event.eligibility_json->'section_ids') allowed on allowed = e.section_id::text
      where e.tenant_id = p_tenant_id and e.student_id = p_student_id
        and e.academic_session_id = v_event.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')
    ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
  else
    if v_role = 'teacher' and not exists (
      select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = p_staff_id and s.user_id = p_actor_id
    ) then raise exception 'staff member may only register self' using errcode = '42501'; end if;
    if v_role in ('parent','student') then raise exception 'role cannot register staff' using errcode = '42501'; end if;
    if v_event.eligibility_json ? 'staff_ids' and not exists (
      select 1 from jsonb_array_elements_text(v_event.eligibility_json->'staff_ids') x where x = p_staff_id::text
    ) then raise exception 'staff member is not eligible' using errcode = 'P0415'; end if;
    select * into v_participation from public.event_participations p
      where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.staff_id = p_staff_id
      for update;
    if found and v_participation.status <> 'cancelled' then
      return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', true, 'fee', null);
    end if;
  end if;

  select count(*) into v_active from public.event_participations p
   where p.tenant_id = p_tenant_id and p.event_id = p_event_id
     and p.status in ('pending_payment','registered','checked_in');
  if v_event.max_participants is not null and v_active >= v_event.max_participants then
    if not v_event.waitlist_enabled then raise exception 'event capacity reached' using errcode = 'P0413'; end if;
    select coalesce(max(p.waitlist_position),0) + 1 into v_waitlist
      from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.status = 'waitlisted';
    v_status := 'waitlisted';
  else
    v_status := case when p_student_id is not null and v_event.fee_amount_paise > 0 then 'pending_payment' else 'registered' end;
    v_waitlist := null;
  end if;

  if v_participation.id is not null then
    update public.event_participations set
      status = v_status, waitlist_position = v_waitlist, idempotency_key = p_idempotency_key,
      house_id = p_house_id, club_id = p_club_id, role_or_category = p_role_or_category,
      remarks = p_remarks, recorded_by = p_actor_id, updated_by = p_actor_id, updated_at = now(),
      fee_collect_request_id = null
     where id = v_participation.id returning * into v_participation;
  else
    insert into public.event_participations (
      tenant_id, event_id, student_id, staff_id, participant_type, house_id, club_id,
      role_or_category, position_awarded, remarks, recorded_by, status, waitlist_position,
      idempotency_key, updated_by
    ) values (
      p_tenant_id, p_event_id, p_student_id, p_staff_id,
      case when p_student_id is null then 'staff' else 'student' end,
      p_house_id, p_club_id, p_role_or_category, 'participant', p_remarks, p_actor_id,
      v_status, v_waitlist, p_idempotency_key, p_actor_id
    ) returning * into v_participation;
  end if;

  if v_status = 'pending_payment' then
    v_fee := private.m24_fee_request_v1(p_tenant_id, p_student_id, v_event.fee_amount_paise);
    update public.event_participations set fee_collect_request_id = (v_fee->>'request_id')::uuid, updated_by = p_actor_id
     where id = v_participation.id returning * into v_participation;
  end if;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event_participation.registered', 'event_participations',
    v_participation.id::text, jsonb_build_object('event_id', p_event_id, 'status', v_status));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.participation_registered',
    jsonb_build_object('event_id', p_event_id, 'participation_id', v_participation.id, 'status', v_status),
    'm24-registration:' || v_participation.id::text || ':' || p_idempotency_key);
  return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', false, 'fee', v_fee);
end $function$;
revoke all on function public.activities_event_register_v1(uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.activities_event_register_v1(uuid, uuid, uuid, uuid, uuid, text, uuid, uuid, text, text) to service_role;

CREATE OR REPLACE FUNCTION public.acad_student_competencies(p_tenant_id uuid, p_actor uuid, p_role text, p_student_id uuid, p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_sess uuid := coalesce(p_session_id, (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active)); v_section uuid; v_family boolean; st public.students%rowtype;
begin
  select * into st from public.students where id = p_student_id and tenant_id = p_tenant_id and erased_at is null;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  if p_role = 'parent' then
    if not exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                    where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor and private.family_ok(p_tenant_id, p_actor, p_student_id, 'results')) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := true;
  elsif p_role = 'student' then
    if st.user_id is distinct from p_actor then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := true;
  else
    select e.section_id into v_section from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = p_student_id and e.academic_session_id = v_sess;
    if v_section is null or not private.acad_section_ok(p_tenant_id, p_actor, p_role, v_section) then raise exception 'not allowed' using errcode = '42501'; end if;
    v_family := false;
  end if;
  return jsonb_build_object(
    'student', jsonb_build_object('id', st.id, 'full_name', st.full_name, 'class', st.class_label, 'section', st.section), 'academic_session_id', v_sess, 'audience', case when v_family then 'family' else 'staff' end,
    'competencies', coalesce((select jsonb_agg(case when v_family then
          jsonb_build_object('competency_id', c.id, 'code', c.code, 'title', c.title, 'title_hi', c.title_hi, 'domain', c.domain, 'mastery_pct', s.estimated_mastery_pct,
            'label', case s.status when 'needs_support' then 'Building foundations' when 'developing' then 'Developing' when 'secure' then 'Secure' else 'Exemplary' end, 'updated_at', s.calculated_at)
        else jsonb_build_object('competency_id', c.id, 'code', c.code, 'title', c.title, 'domain', c.domain, 'mastery_pct', s.estimated_mastery_pct, 'status', s.status, 'confidence', s.confidence,
            'evidence_count', s.evidence_count, 'algorithm_version', s.algorithm_version, 'explanation', s.explanation_json, 'is_published_to_parent', s.is_published_to_parent, 'updated_at', s.calculated_at) end
        order by c.code)
        from public.competency_progress_snapshots s join public.competencies c on c.tenant_id = s.tenant_id and c.id = s.competency_id
       where s.tenant_id = p_tenant_id and s.student_id = p_student_id and s.academic_session_id = v_sess and (not v_family or s.is_published_to_parent)), '[]'::jsonb),
    'recent_evidence', case when v_family then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(e)) from (
        select ev.id, ev.competency_id, ev.evidence_type, ev.score_pct, ev.descriptor_level, ev.observed_at, ev.notes from public.student_competency_evidence ev
         where ev.tenant_id = p_tenant_id and ev.student_id = p_student_id and ev.academic_session_id = v_sess order by ev.observed_at desc limit 20) e), '[]'::jsonb) end,
    'observations', coalesce((select jsonb_agg(to_jsonb(o) order by o.observed_at desc) from (
        select ob.id, ob.domain, ob.voice, ob.descriptor_level, ob.observation_text, ob.observed_at, case when v_family then null else ob.is_published_to_parent end as is_published_to_parent
          from public.holistic_observations ob
         where ob.tenant_id = p_tenant_id and ob.student_id = p_student_id and ob.academic_session_id = v_sess and (not v_family or ob.is_published_to_parent)
         order by ob.observed_at desc limit 50) o), '[]'::jsonb));
end $function$;
revoke all on function public.acad_student_competencies(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.acad_student_competencies(uuid, uuid, text, uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.ai_context(p_tenant_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_sess uuid; v_staff uuid; v_students jsonb := '[]'::jsonb; v_sections jsonb := '[]'::jsonb;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' limit 1;
  if v_role is null then raise exception 'not a member of this school' using errcode = '42501'; end if;
  select id into v_sess from public.academic_sessions where tenant_id = p_tenant_id and is_active limit 1;
  select id into v_staff from public.staff_profiles where tenant_id = p_tenant_id and user_id = p_user_id limit 1;
  if v_role = 'parent' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class_id', e.class_id, 'section_id', e.section_id, 'academic_session_id', e.academic_session_id)), '[]'::jsonb) into v_students
      from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.erased_at is null
      left join public.student_enrollments e on e.tenant_id = s.tenant_id and e.student_id = s.id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')
     where g.tenant_id = p_tenant_id and g.user_id = p_user_id and private.family_ok(p_tenant_id, p_user_id, s.id, 'basic');
  elsif v_role = 'student' then
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'class_id', e.class_id, 'section_id', e.section_id, 'academic_session_id', e.academic_session_id)), '[]'::jsonb) into v_students
      from public.students s left join public.student_enrollments e on e.tenant_id = s.tenant_id and e.student_id = s.id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')
     where s.tenant_id = p_tenant_id and s.user_id = p_user_id and s.erased_at is null;
  elsif v_role = 'teacher' and v_staff is not null then
    select coalesce(jsonb_agg(distinct ta.section_id), '[]'::jsonb) into v_sections from public.teacher_assignments ta where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff and ta.academic_session_id = v_sess;
  end if;
  return jsonb_build_object('role', v_role, 'academic_session_id', v_sess, 'staff_id', v_staff, 'students', v_students, 'section_ids', v_sections,
    'school_name', (select name from public.tenants where id = p_tenant_id));
end $function$;
revoke all on function public.ai_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_context(uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.messaging_create_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_data jsonb, p_now timestamp with time zone, p_quiet_start integer, p_quiet_end integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := (p_data->>'student_id')::uuid; v_staff uuid; v_guardian uuid; v_conv public.pt_conversations%rowtype; v_now timestamptz := coalesce(p_now, now());
begin
  if p_role = 'parent' then
    select g.id into v_guardian from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor;
    if v_guardian is null or not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guardian) or not private.family_ok(p_tenant_id, p_actor, v_student, 'communications') then
      raise exception 'not a guardian of this student' using errcode = '42501';
    end if;
    v_staff := (p_data->>'staff_id')::uuid;
    if v_staff is null then raise exception 'staff_id is required' using errcode = '22023'; end if;
  elsif p_role = 'teacher' then
    select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor and sp.status = 'active';
    if v_staff is null then raise exception 'no staff profile' using errcode = '42501'; end if;
    v_guardian := (p_data->>'guardian_id')::uuid;
    if v_guardian is null then
      select sg.guardian_id into v_guardian from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.is_primary;
    end if;
    if v_guardian is null or not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guardian and private.fam_access_reason(p_tenant_id, v_student, v_guardian, 'communications', 'contact') = 'allowed') then
      raise exception 'guardian is not linked to this student' using errcode = '42501';
    end if;
  else
    raise exception 'role cannot start a conversation (principals and office staff moderate read-only)' using errcode = '42501';
  end if;

  -- The teacher must teach the student's section this year.
  if not exists (
    select 1 from public.student_enrollments e
      join public.academic_sessions a on a.tenant_id = e.tenant_id and a.id = e.academic_session_id and a.is_active
      join public.teacher_assignments ta on ta.tenant_id = e.tenant_id and ta.section_id = e.section_id and ta.academic_session_id = e.academic_session_id
      join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id and sp.status = 'active'
     where e.tenant_id = p_tenant_id and e.student_id = v_student and ta.staff_id = v_staff and e.enrollment_status not in ('transferred', 'withdrawn')) then
    raise exception 'that teacher does not teach this student' using errcode = '42501';
  end if;

  insert into public.pt_conversations (tenant_id, student_id, guardian_id, staff_id, subject, last_message_at)
  values (p_tenant_id, v_student, v_guardian, v_staff, btrim(p_data->>'subject'), v_now) returning * into v_conv;
  return jsonb_build_object('conversation', to_jsonb(v_conv)) || private.pt_insert_message(p_tenant_id, v_conv, p_actor, p_role, p_data->>'body', p_data->'attachments_json', v_now, p_quiet_start, p_quiet_end);
end $function$;
revoke all on function public.messaging_create_conversation(uuid, uuid, text, jsonb, timestamp with time zone, integer, integer) from public, anon, authenticated;
grant execute on function public.messaging_create_conversation(uuid, uuid, text, jsonb, timestamp with time zone, integer, integer) to service_role;

CREATE OR REPLACE FUNCTION public.comms_campaign_create_v1(p_tenant_id uuid, p_actor_id uuid, p_name text, p_template_key text, p_category text, p_channels text[], p_locale text, p_variables jsonb, p_audience_type text, p_audience_filter jsonb, p_send_at timestamp with time zone, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_id uuid := gen_random_uuid(); v_at timestamptz; v_n integer := 0; v_total integer := 0; r record; ch text; v_res jsonb; v_flt jsonb := coalesce(p_audience_filter, '{}'::jsonb);
begin
  v_role := private.fin_require_role(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  if p_category not in ('transactional','service','promotional') then raise exception 'a campaign cannot be critical; use an emergency broadcast' using errcode = '22023'; end if;
  if p_channels is null or cardinality(p_channels) not between 1 and 5 or not (p_channels <@ array['in_app','email','sms','whatsapp','push']) then raise exception 'invalid channels' using errcode = '22023'; end if;
  v_at := greatest(coalesce(p_send_at, p_now), p_now);
  if v_at > p_now + interval '90 days' then raise exception 'a campaign can be scheduled at most 90 days ahead' using errcode = '22023'; end if;
  if not exists (select 1 from public.comms_system_templates s where s.template_key = p_template_key and s.channel = any (p_channels))
     and not exists (select 1 from public.comms_template_versions t where t.tenant_id = p_tenant_id and t.template_key = p_template_key and t.status = 'approved' and t.channel = any (p_channels)) then
    raise exception 'no approved template for that key and channel' using errcode = '22023';
  end if;
  create temporary table if not exists pg_temp.comms_cmp_rcpt (kind text, id uuid) on commit drop;
  delete from pg_temp.comms_cmp_rcpt;
  if p_audience_type = 'all_guardians' then
    insert into pg_temp.comms_cmp_rcpt select distinct 'guardian', g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.status = 'active' where g.tenant_id = p_tenant_id and private.fam_access_reason(p_tenant_id, s.id, g.id, 'communications', 'contact') = 'allowed';
  elsif p_audience_type = 'class_guardians' then
    if coalesce(v_flt->>'class_label', '') = '' then raise exception 'class_label is required' using errcode = '22023'; end if;
    insert into pg_temp.comms_cmp_rcpt select distinct 'guardian', g.id from public.guardians g join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
      join public.students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id and s.status = 'active'
     where g.tenant_id = p_tenant_id and s.class_label = v_flt->>'class_label' and (coalesce(v_flt->>'section', '') = '' or s.section = v_flt->>'section') and private.fam_access_reason(p_tenant_id, s.id, g.id, 'communications', 'contact') = 'allowed';
  elsif p_audience_type = 'all_staff' then
    insert into pg_temp.comms_cmp_rcpt select distinct 'user', m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text not in ('parent','student');
  elsif p_audience_type = 'staff_role' then
    if coalesce(v_flt->>'role', '') in ('', 'parent', 'student') then raise exception 'a staff role is required' using errcode = '22023'; end if;
    insert into pg_temp.comms_cmp_rcpt select distinct 'user', m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text = v_flt->>'role';
  else raise exception 'invalid audience' using errcode = '22023'; end if;
  select count(*) into v_n from pg_temp.comms_cmp_rcpt;
  if v_n = 0 then raise exception 'the audience has no recipients' using errcode = '22023'; end if;
  if v_n * cardinality(p_channels) > 10000 then raise exception 'too many messages for one campaign (limit 10000); narrow the audience' using errcode = '22023'; end if;
  insert into public.comms_campaigns (id, tenant_id, name, template_key, category, channels, locale, variables, audience_type, audience_filter, send_at, recipients, created_by)
  values (v_id, p_tenant_id, p_name, p_template_key, p_category, p_channels, coalesce(p_locale, 'en'), coalesce(p_variables, '{}'::jsonb), p_audience_type, v_flt, v_at, v_n, p_actor_id);
  for r in select * from pg_temp.comms_cmp_rcpt loop
    foreach ch in array p_channels loop
      v_res := public.comms_outbox_enqueue_v1(p_tenant_id, ch, p_category, r.kind, r.id, null, p_template_key, coalesce(p_locale, 'en'), coalesce(p_variables, '{}'::jsonb),
        'campaign:' || v_id::text || ':' || ch || ':' || r.id::text, 'campaign', null, null, v_at);
      v_total := v_total + 1;
    end loop;
  end loop;
  perform private.comms_audit(p_tenant_id, p_actor_id, v_role, 'campaign.created', 'comms_campaigns', v_id::text, jsonb_build_object('audience', p_audience_type, 'recipients', v_n, 'channels', p_channels, 'send_at', v_at, 'template', p_template_key));
  return jsonb_build_object('id', v_id, 'recipients', v_n, 'messages', v_total, 'send_at', v_at);
end $function$;
revoke all on function public.comms_campaign_create_v1(uuid, uuid, text, text, text, text[], text, jsonb, text, jsonb, timestamp with time zone, timestamp with time zone) from public, anon, authenticated;
grant execute on function public.comms_campaign_create_v1(uuid, uuid, text, text, text, text[], text, jsonb, text, jsonb, timestamp with time zone, timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.comms_library_reservation_audience_v1(p_tenant_id uuid, p_reservation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.library_reservations%rowtype; v_title text; v_rcp jsonb := '[]'::jsonb;
begin
  select * into r from public.library_reservations where tenant_id = p_tenant_id and id = p_reservation_id;
  if not found then return jsonb_build_object('found', false, 'recipients', '[]'::jsonb); end if;
  select b.title into v_title from public.library_books b where b.tenant_id = p_tenant_id and b.id = r.book_id;
  if r.borrower_type = 'student' then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'guardian', 'id', g.id)), '[]'::jsonb) into v_rcp
      from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id where sg.tenant_id = p_tenant_id and sg.student_id = r.student_id and private.fam_access_reason(p_tenant_id, r.student_id, g.id, 'communications', 'contact') = 'allowed';
    if exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = r.student_id and s.user_id is not null) then
      v_rcp := v_rcp || (select jsonb_build_array(jsonb_build_object('kind', 'user', 'id', s.user_id)) from public.students s where s.tenant_id = p_tenant_id and s.id = r.student_id);
    end if;
  else
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', sp.user_id)), '[]'::jsonb) into v_rcp from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = r.staff_id and sp.user_id is not null;
  end if;
  return jsonb_build_object('found', true, 'status', r.status, 'book_title', coalesce(v_title, 'Your book'), 'recipients', v_rcp);
end $function$;
revoke all on function public.comms_library_reservation_audience_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.comms_library_reservation_audience_v1(uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION private.library_borrower_recipients(p_tenant uuid, p_student uuid, p_staff uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb := '[]'::jsonb;
begin
  if p_student is not null then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', s.user_id)), '[]'::jsonb) into v from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.user_id is not null;
    if private.library_adapter_up(p_tenant, 'guardian_access') then
      v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'guardian', 'id', g.id)) from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                           where sg.tenant_id = p_tenant and sg.student_id = p_student and private.fam_access_reason(p_tenant, p_student, g.id, 'communications', 'contact') = 'allowed'), '[]'::jsonb);
    end if;
  elsif p_staff is not null then
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'user', 'id', sp.user_id)), '[]'::jsonb) into v from public.staff_profiles sp where sp.tenant_id = p_tenant and sp.id = p_staff and sp.user_id is not null;
  end if;
  return v;
end $function$;
revoke all on function private.library_borrower_recipients(uuid, uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_gateway_capture(p_provider text, p_provider_order_id text, p_provider_payment_id text, p_amount_paise bigint, p_event_id text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o public.payment_gateway_orders%rowtype;
  v_credit record; v_credited boolean := false; v_payment uuid; v_method public.payment_method;
begin
  select * into o from public.payment_gateway_orders where provider = p_provider and provider_order_id = p_provider_order_id for update;
  if not found then raise exception 'order not found' using errcode = 'P0404'; end if;

  if o.status in ('captured', 'partially_refunded', 'refunded') then
    return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', o.status, 'replayed', true, 'credited', o.fee_payment_id is not null, 'payment_id', o.fee_payment_id);
  end if;
  if p_amount_paise is distinct from o.amount_paise::bigint then
    update public.payment_gateway_orders set status = 'failed', provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id),
           metadata_json = metadata_json || jsonb_build_object('failure', 'amount_mismatch', 'received_paise', p_amount_paise), updated_at = now() where id = o.id;
    perform private.audit(o.tenant_id, 'payment.capture_amount_mismatch', 'payment_gateway_order', o.id::text,
      jsonb_build_object('expected_paise', o.amount_paise, 'received_paise', p_amount_paise, 'event_id', p_event_id), null, 'system');
    return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'failed', 'replayed', false, 'credited', false, 'mismatch', true);
  end if;

  v_method := case when p_provider = 'upi_direct' then 'upi_qr'::public.payment_method else 'other'::public.payment_method end;
  begin
    select * into v_credit from public.fee_apply_payment(o.tenant_id, o.student_id, o.amount_paise, v_method, p_provider,
             coalesce(p_provider_payment_id, p_provider_order_id), 'gw:' || o.id::text);
    v_payment := v_credit.payment_id;
    v_credited := true;
  exception when sqlstate 'P0403' then
    -- The school has not licensed the fee ledger: the money is still recorded as captured, just not allocated to invoices.
    v_credited := false;
  end;

  update public.payment_gateway_orders set status = 'captured', captured_at = now(), provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
         fee_payment_id = v_payment, updated_at = now(),
         metadata_json = metadata_json || jsonb_build_object('ledger_credit', case when v_credited then 'applied' else 'skipped_no_fee_ledger' end)
   where id = o.id;
  perform private.audit(o.tenant_id, 'payment.captured', 'payment_gateway_order', o.id::text,
    jsonb_build_object('provider', p_provider, 'amount_paise', o.amount_paise, 'credited', v_credited, 'event_id', p_event_id), null, 'system');
  perform public.emit_domain_event(o.tenant_id, 'payment.captured',
    jsonb_build_object('order_id', o.id, 'student_id', o.student_id, 'amount_paise', o.amount_paise), 'payment.captured:' || o.id::text);
  perform private.notify(o.tenant_id, g.user_id, 'fee', 'Fee payment received', 'We received your payment of Rs ' || (o.amount_paise / 100.0)::numeric(12,2)::text || '. Thank you.', '/fees')
     from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = o.tenant_id and sg.student_id = o.student_id and g.user_id is not null and private.fam_access_reason(o.tenant_id, o.student_id, g.id, 'fees', 'contact') = 'allowed';
  return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'captured', 'replayed', false, 'credited', v_credited, 'payment_id', v_payment);
end $function$;
revoke all on function public.record_gateway_capture(text, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_gateway_capture(text, text, text, bigint, text, jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.messaging_get_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.pt_conversations%rowtype; v_party boolean; v_mod boolean := p_role in ('principal', 'admin_staff', 'super_admin');
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_party := (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor) and private.family_ok(p_tenant_id, p_actor, c.student_id, 'communications'))
          or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_party and not v_mod then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_party then
    update public.pt_messages set read_at = now() where tenant_id = p_tenant_id and conversation_id = c.id and sender_user_id <> p_actor and read_at is null
       and not (queued_for_morning and p_role = 'teacher' and notified_at is null and private.in_quiet_hours(now(), 20, 7));
  end if;
  if v_mod then perform private.audit(p_tenant_id, 'messaging.moderator_read', 'pt_conversation', c.id::text, '{}'::jsonb, p_actor, p_role); end if;
  return jsonb_build_object('conversation', to_jsonb(c), 'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from (
    select id, sender_user_id, sender_role, body, attachments_json, queued_for_morning, read_at, created_at from public.pt_messages
     where tenant_id = p_tenant_id and conversation_id = c.id order by created_at desc limit greatest(least(coalesce(p_limit, 100), 200), 1)) m), '[]'::jsonb));
end $function$;
revoke all on function public.messaging_get_conversation(uuid, uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.messaging_get_conversation(uuid, uuid, text, uuid, integer) to service_role;

CREATE OR REPLACE FUNCTION public.messaging_post_message(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid, p_body text, p_attachments jsonb, p_now timestamp with time zone, p_quiet_start integer, p_quiet_end integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.pt_conversations%rowtype; v_party boolean;
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_party := (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor) and private.family_ok(p_tenant_id, p_actor, c.student_id, 'communications'))
          or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_party then raise exception 'not part of this conversation' using errcode = '42501'; end if;
  if c.status = 'closed' then raise exception 'conversation is closed' using errcode = 'P0409'; end if;
  return private.pt_insert_message(p_tenant_id, c, p_actor, p_role, p_body, p_attachments, coalesce(p_now, now()), p_quiet_start, p_quiet_end);
end $function$;
revoke all on function public.messaging_post_message(uuid, uuid, text, uuid, text, jsonb, timestamp with time zone, integer, integer) from public, anon, authenticated;
grant execute on function public.messaging_post_message(uuid, uuid, text, uuid, text, jsonb, timestamp with time zone, integer, integer) to service_role;

CREATE OR REPLACE FUNCTION public.messaging_close_conversation(p_tenant_id uuid, p_actor uuid, p_role text, p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.pt_conversations%rowtype; v_ok boolean;
begin
  select * into c from public.pt_conversations where id = p_conversation_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'conversation not found' using errcode = 'P0404'; end if;
  v_ok := p_role in ('principal', 'admin_staff', 'super_admin')
       or (p_role = 'parent' and exists (select 1 from public.guardians g where g.tenant_id = p_tenant_id and g.id = c.guardian_id and g.user_id = p_actor) and private.family_ok(p_tenant_id, p_actor, c.student_id, 'communications'))
       or (p_role = 'teacher' and exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = c.staff_id and sp.user_id = p_actor));
  if not v_ok then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.pt_conversations set status = 'closed' where id = c.id returning * into c;
  perform private.audit(p_tenant_id, 'messaging.conversation_closed', 'pt_conversation', c.id::text, '{}'::jsonb, p_actor, p_role);
  return to_jsonb(c);
end $function$;
revoke all on function public.messaging_close_conversation(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.messaging_close_conversation(uuid, uuid, text, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.messaging_list_conversations(p_tenant_id uuid, p_actor uuid, p_role text, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_guardians uuid[]; v_staff uuid[]; v_all boolean := p_role in ('principal', 'admin_staff', 'super_admin');
begin
  if p_role = 'parent' then select array_agg(g.id) into v_guardians from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor;
  elsif p_role = 'teacher' then select array_agg(sp.id) into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor;
  elsif not v_all then raise exception 'role has no conversations' using errcode = '42501'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_message_at desc) from (
    select c.id, c.student_id, st.full_name as student_name, c.guardian_id, c.staff_id, c.subject, c.status, c.last_message_at,
           (select count(*) from public.pt_messages m where m.tenant_id = c.tenant_id and m.conversation_id = c.id and m.read_at is null and m.sender_user_id <> p_actor and not v_all
               and not (m.queued_for_morning and p_role = 'teacher' and private.in_quiet_hours(now(), 20, 7))) as unread
      from public.pt_conversations c join public.students st on st.tenant_id = c.tenant_id and st.id = c.student_id
     where c.tenant_id = p_tenant_id and (v_all or (c.guardian_id = any (coalesce(v_guardians, '{}')) and private.family_ok(p_tenant_id, p_actor, c.student_id, 'communications')) or c.staff_id = any (coalesce(v_staff, '{}')))
     order by c.last_message_at desc limit greatest(least(coalesce(p_limit, 30), 100), 1) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $function$;
revoke all on function public.messaging_list_conversations(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.messaging_list_conversations(uuid, uuid, text, integer, integer) to service_role;

CREATE OR REPLACE FUNCTION private.pt_insert_message(p_tenant_id uuid, p_conv pt_conversations, p_actor uuid, p_role text, p_body text, p_attachments jsonb, p_now timestamp with time zone, p_quiet_start integer, p_quiet_end integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_recent integer; v_queued boolean := false; v_msg public.pt_messages%rowtype; v_to uuid; v_name text;
begin
  select count(*) into v_recent from public.pt_messages m where m.tenant_id = p_tenant_id and m.sender_user_id = p_actor and m.created_at > p_now - interval '1 hour' and m.created_at <= p_now;
  if v_recent >= 20 then raise exception 'message rate limit reached (20 per hour)' using errcode = 'P0429'; end if;

  v_queued := p_role = 'parent' and private.in_quiet_hours(p_now, p_quiet_start, p_quiet_end);
  insert into public.pt_messages (tenant_id, conversation_id, sender_user_id, sender_role, body, attachments_json, queued_for_morning, created_at)
  values (p_tenant_id, p_conv.id, p_actor, p_role, p_body, coalesce(p_attachments, '[]'::jsonb), v_queued, p_now) returning * into v_msg;
  update public.pt_conversations set last_message_at = p_now where id = p_conv.id;

  if p_conv.status <> 'muted' and not v_queued then
    if p_role = 'parent' then select sp.user_id into v_to from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = p_conv.staff_id;
    else select g.user_id into v_to from public.guardians g where g.tenant_id = p_tenant_id and g.id = p_conv.guardian_id and private.fam_access_reason(p_tenant_id, p_conv.student_id, g.id, 'communications', 'contact') = 'allowed'; end if;
    perform private.notify(p_tenant_id, v_to, 'message', 'New message: ' || p_conv.subject, left(p_body, 140), '/messages/' || p_conv.id::text);
    update public.pt_messages set notified_at = p_now where id = v_msg.id;
  end if;
  return jsonb_build_object('message', to_jsonb(v_msg), 'queued_for_morning', v_queued);
end $function$;
revoke all on function private.pt_insert_message(uuid, pt_conversations, uuid, text, text, jsonb, timestamp with time zone, integer, integer) from public, anon, authenticated;
