-- M18: in-app notices for priority events that had no consumer (admission submitted, exam schedule published/changed, results ready, transport seat allocated).
-- In-app only: nothing here sends email, SMS, WhatsApp or push, and a queued notice is not a delivered one. Guardians are chosen by the M4 access rules
-- (verified active link, no restriction, category granted). One row per event and recipient (dedupe key), so redelivery is harmless. Events older than
-- seven days are skipped: they waited unclaimed before this consumer existed and announcing them now would mislead.
-- Forward only, additive. Recovery: drop function public.platform_m18_event_notice_v1(uuid, uuid, timestamptz); system templates are append-only (leave them).
insert into public.comms_system_templates (template_key, channel, locale, category, subject, body, variable_keys) values
  ('admission.application_received', 'in_app', 'en', 'service', 'New admission application', 'An admission application was submitted and is waiting for review.', array[]::text[]),
  ('examination.schedule_published', 'in_app', 'en', 'service', 'Exam schedule published', 'An exam schedule was published. Open the exams page for dates and times.', array[]::text[]),
  ('examination.schedule_changed',   'in_app', 'en', 'service', 'Exam schedule changed', 'An exam date or time changed. Open the exams page to check the new timing.', array[]::text[]),
  ('examination.results_ready',      'in_app', 'en', 'service', 'Exam marks ready for review', 'Marks were handed over to results processing and are waiting for review.', array[]::text[]),
  ('transport.seat_allocated',       'in_app', 'en', 'service', 'Transport seat allocated', 'A school transport seat was allocated. Open the transport page for the route.', array[]::text[]);

create function public.platform_m18_event_notice_v1(p_tenant_id uuid, p_event_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.domain_events%rowtype; v_tpl text; v_roles text[]; v_students uuid[] := '{}'; v_category text; v_term uuid; v_queued integer := 0; r record;
begin
  select * into e from public.domain_events where id = p_event_id and tenant_id = p_tenant_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if e.created_at < p_now - interval '7 days' then return jsonb_build_object('queued', 0, 'skipped', 'stale'); end if;

  case e.event_type
    when 'admission.application.submitted' then v_tpl := 'admission.application_received'; v_roles := array['super_admin', 'principal', 'admin_staff'];
    when 'examination.results.handoff_completed' then v_tpl := 'examination.results_ready'; v_roles := array['super_admin', 'principal'];
    when 'transport.seat.allocated' then
      v_tpl := 'transport.seat_allocated'; v_category := 'transport'; v_students := array[(e.payload->>'student_id')::uuid];
    when 'examination.schedule.published' then
      v_tpl := 'examination.schedule_published'; v_category := 'timetable'; v_term := (e.payload->>'exam_term_id')::uuid;
    when 'examination.schedule.changed' then
      v_tpl := 'examination.schedule_changed'; v_category := 'timetable';
      select s.exam_term_id into v_term from public.exam_schedules s where s.tenant_id = p_tenant_id and s.id = (e.payload->>'exam_schedule_id')::uuid;
    else raise exception 'no notice is defined for %', e.event_type using errcode = '22023';
  end case;

  if v_term is not null then
    -- students of the classes that sit this term's papers (for a change, only the class of the changed paper)
    select coalesce(array_agg(distinct en.student_id), '{}') into v_students
      from public.exam_schedules s
      join public.exam_terms t on t.tenant_id = s.tenant_id and t.id = s.exam_term_id
      join public.student_enrollments en on en.tenant_id = s.tenant_id and en.class_id = s.class_id and en.academic_session_id = t.academic_session_id and en.enrollment_status::text = 'active'
     where s.tenant_id = p_tenant_id and s.exam_term_id = v_term
       and (e.event_type <> 'examination.schedule.changed' or s.id = (e.payload->>'exam_schedule_id')::uuid);
  end if;

  for r in
    select 'user'::text as kind, m.user_id as id from public.tenant_memberships m
     where v_roles is not null and m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text = any (v_roles)
    union
    select 'guardian', sg.guardian_id from public.student_guardians sg
     where v_category is not null and sg.tenant_id = p_tenant_id and sg.student_id = any (v_students) and sg.receives_alerts
       and private.fam_access_reason(sg.tenant_id, sg.student_id, sg.guardian_id, v_category, 'contact') = 'allowed'
  loop
    perform public.comms_outbox_enqueue_v1(p_tenant_id, 'in_app', 'service', r.kind, r.id, null, v_tpl, 'en', '{}'::jsonb,
      'event:' || e.id::text || ':' || r.kind || ':' || r.id::text, 'event', e.id, null, p_now);
    v_queued := v_queued + 1;
  end loop;
  return jsonb_build_object('queued', v_queued);
end $$;
revoke all on function public.platform_m18_event_notice_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.platform_m18_event_notice_v1(uuid, uuid, timestamptz) to service_role;
