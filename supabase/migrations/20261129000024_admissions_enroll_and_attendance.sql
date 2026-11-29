-- DronaIQ MVP Sprint 2 / 024 — Admission applications with 1-click enrolment into the SIS, daily and period-wise student
-- attendance, staff attendance and the biometric (ADMS) mapping bridge.
--
-- Conventions (same as 021/022): tenant_id NOT NULL on every table with composite tenant-leading foreign keys and indexes,
-- ENABLE + FORCE RLS, (select auth.uid()), clients are SELECT-only, every write is a SECURITY DEFINER RPC with
-- search_path = '' that only service_role may execute and that audits sensitive mutations / emits domain events.
-- SQLSTATEs used by the RPCs: P0404 not found, P0409 wrong state, P0413 section full, P0414 session locked,
-- P0415 student not enrolled in the section, 22023 invalid input, 42501 caller not allowed.
--
-- Time: all timestamps are stored UTC; an attendance_date is the school's calendar day in IST, and "late" is judged
-- against a cutoff in IST.
--
-- Attendance percentage = (present + late + 0.5 * half_day) / (present + late + half_day + absent). Excused days are
-- approved leave and are left out of the denominator.

-- ---------------------------------------------------------------------------
-- A. Admission applications
-- ---------------------------------------------------------------------------
create table public.admission_applications (
  id                          uuid primary key default gen_random_uuid(),
  tenant_id                   uuid not null references public.tenants(id) on delete cascade,
  enquiry_id                  uuid references public.admission_leads(id) on delete set null,
  academic_session_id         uuid not null,
  target_class_id             uuid not null,
  allotted_section_id         uuid,
  application_no              text not null,
  applicant_json              jsonb not null,
  guardian_json               jsonb not null,
  documents_checklist_json    jsonb not null default '[]'::jsonb,
  application_fee_status      text not null default 'waived',
  application_fee_amount_paise integer not null default 0,
  status                      text not null default 'submitted',
  enrolled_student_id         uuid,
  reviewed_by                 uuid,
  enrolled_by                 uuid,
  enrolled_at                 timestamptz,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  constraint admission_applications_no_unique unique (tenant_id, application_no),
  constraint admission_applications_tenant_id_id unique (tenant_id, id),
  constraint admission_applications_no_format check (application_no ~ '^[A-Za-z0-9][A-Za-z0-9/_-]{0,39}$'),
  constraint admission_applications_fee_status check (application_fee_status in ('unpaid', 'paid', 'waived')),
  constraint admission_applications_fee_amount check (application_fee_amount_paise >= 0),
  constraint admission_applications_status check (status in ('draft', 'submitted', 'under_review', 'shortlisted', 'seat_offered', 'enrolled', 'rejected', 'withdrawn')),
  constraint admission_applications_json_shapes check (
    jsonb_typeof(applicant_json) = 'object' and jsonb_typeof(guardian_json) = 'object' and jsonb_typeof(documents_checklist_json) = 'array'),
  constraint admission_applications_applicant_name check (length(btrim(coalesce(applicant_json->>'full_name', ''))) > 0),
  constraint admission_applications_guardian_name check (length(btrim(coalesce(guardian_json->>'full_name', ''))) > 0),
  constraint admission_applications_guardian_phone check ((guardian_json->>'phone') ~ '^\+91[6-9][0-9]{9}$'),
  -- DPDP: an Aadhaar number must never be stored, not even inside a JSON document.
  constraint admission_applications_no_aadhaar check (
    not (applicant_json ?| array['aadhaar', 'aadhaar_no', 'aadhaar_number', 'aadhar', 'aadhar_number', 'uid', 'uidai']
         or guardian_json ?| array['aadhaar', 'aadhaar_no', 'aadhaar_number', 'aadhar', 'aadhar_number', 'uid', 'uidai'])),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, target_class_id)     references public.classes (tenant_id, id) on delete restrict,
  foreign key (tenant_id, allotted_section_id) references public.sections (tenant_id, id) on delete set null (allotted_section_id),
  foreign key (tenant_id, enrolled_student_id) references public.students (tenant_id, id) on delete set null (enrolled_student_id)
);
create index admission_applications_tenant_status_idx on public.admission_applications (tenant_id, academic_session_id, status, created_at desc);
create index admission_applications_tenant_class_idx on public.admission_applications (tenant_id, target_class_id, status);

-- ---------------------------------------------------------------------------
-- B. Student attendance
-- ---------------------------------------------------------------------------
create table public.attendance_sessions (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  section_id          uuid not null,
  attendance_date     date not null,
  mode                text not null default 'daily',
  period_no           smallint not null default 0,
  subject_id          uuid,
  marked_by_staff_id  uuid,
  status              text not null default 'submitted',
  submitted_at        timestamptz,
  locked_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint attendance_sessions_unique unique (tenant_id, section_id, attendance_date, mode, period_no),
  constraint attendance_sessions_tenant_id_id unique (tenant_id, id),
  constraint attendance_sessions_mode check (mode in ('daily', 'period')),
  constraint attendance_sessions_period check (period_no >= 0 and period_no <= 12 and ((mode = 'daily' and period_no = 0) or (mode = 'period' and period_no >= 1))),
  constraint attendance_sessions_status check (status in ('draft', 'submitted', 'locked')),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subject_id)          references public.subjects (tenant_id, id) on delete set null (subject_id),
  foreign key (tenant_id, marked_by_staff_id)  references public.staff_profiles (tenant_id, id) on delete set null (marked_by_staff_id)
);
create index attendance_sessions_tenant_date_idx on public.attendance_sessions (tenant_id, attendance_date desc, section_id);
create index attendance_sessions_tenant_year_idx on public.attendance_sessions (tenant_id, academic_session_id, attendance_date);

create table public.student_attendance_records (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  attendance_session_id uuid not null,
  student_id            uuid not null,
  status                text not null,
  arrival_time          time,
  remarks               text,
  source                text not null default 'manual',
  updated_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint student_attendance_records_unique unique (tenant_id, attendance_session_id, student_id),
  constraint student_attendance_records_status check (status in ('present', 'absent', 'late', 'half_day', 'excused')),
  constraint student_attendance_records_source check (source in ('manual', 'biometric_adms', 'import')),
  constraint student_attendance_records_remarks_len check (remarks is null or length(remarks) <= 500),
  foreign key (tenant_id, attendance_session_id) references public.attendance_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)            references public.students (tenant_id, id) on delete cascade
);
create index student_attendance_records_student_idx on public.student_attendance_records (tenant_id, student_id, attendance_session_id);

-- ---------------------------------------------------------------------------
-- C. Staff attendance and biometric mappings
-- ---------------------------------------------------------------------------
create table public.staff_attendance_records (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  staff_id        uuid not null,
  attendance_date date not null,
  status          text not null,
  check_in_at     timestamptz,
  check_out_at    timestamptz,
  source          text not null default 'manual',
  remarks         text,
  updated_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint staff_attendance_records_unique unique (tenant_id, staff_id, attendance_date),
  constraint staff_attendance_records_status check (status in ('present', 'absent', 'late', 'half_day', 'on_leave')),
  constraint staff_attendance_records_source check (source in ('manual', 'biometric_adms')),
  constraint staff_attendance_records_times check (check_out_at is null or check_in_at is null or check_out_at >= check_in_at),
  constraint staff_attendance_records_remarks_len check (remarks is null or length(remarks) <= 500),
  foreign key (tenant_id, staff_id) references public.staff_profiles (tenant_id, id) on delete cascade
);
create index staff_attendance_records_date_idx on public.staff_attendance_records (tenant_id, attendance_date desc, status);

create table public.biometric_device_mappings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  device_sn      text not null,
  device_user_id text not null,
  entity_type    text not null,
  entity_id      uuid not null,
  created_at     timestamptz not null default now(),
  constraint biometric_device_mappings_unique unique (tenant_id, device_sn, device_user_id),
  constraint biometric_device_mappings_entity_type check (entity_type in ('student', 'staff')),
  constraint biometric_device_mappings_sn check (device_sn ~ '^[A-Za-z0-9_-]{4,40}$'),
  constraint biometric_device_mappings_user check (device_user_id ~ '^[A-Za-z0-9]{1,24}$')
);
create index biometric_device_mappings_entity_idx on public.biometric_device_mappings (tenant_id, entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- RLS helpers (definer so policies never recurse)
-- ---------------------------------------------------------------------------
create function private.teaches_section(p_tenant_id uuid, p_section_id uuid, p_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.teacher_assignments ta
      join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
     where ta.tenant_id = p_tenant_id and ta.section_id = p_section_id and ta.academic_session_id = p_session_id
       and sp.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['teacher']));
$$;

create function private.teaches_attendance_session(p_tenant_id uuid, p_attendance_session_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.attendance_sessions s
     where s.tenant_id = p_tenant_id and s.id = p_attendance_session_id
       and private.teaches_section(s.tenant_id, s.section_id, s.academic_session_id));
$$;

create function private.is_own_staff(p_tenant_id uuid, p_staff_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = p_staff_id and sp.user_id = (select auth.uid()));
$$;

revoke all on function private.teaches_section(uuid, uuid, uuid) from public, anon;
revoke all on function private.teaches_attendance_session(uuid, uuid) from public, anon;
revoke all on function private.is_own_staff(uuid, uuid) from public, anon;
grant execute on function private.teaches_section(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function private.teaches_attendance_session(uuid, uuid) to authenticated, service_role;
grant execute on function private.is_own_staff(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS + privileges
-- ---------------------------------------------------------------------------
alter table public.admission_applications     enable row level security;
alter table public.admission_applications     force  row level security;
alter table public.attendance_sessions        enable row level security;
alter table public.attendance_sessions        force  row level security;
alter table public.student_attendance_records enable row level security;
alter table public.student_attendance_records force  row level security;
alter table public.staff_attendance_records   enable row level security;
alter table public.staff_attendance_records   force  row level security;
alter table public.biometric_device_mappings  enable row level security;
alter table public.biometric_device_mappings  force  row level security;

revoke all on public.admission_applications, public.attendance_sessions, public.student_attendance_records,
              public.staff_attendance_records, public.biometric_device_mappings from public, anon, authenticated;
grant select on public.admission_applications, public.attendance_sessions, public.student_attendance_records,
                public.staff_attendance_records, public.biometric_device_mappings to authenticated;
grant select, insert, update, delete on public.admission_applications, public.attendance_sessions, public.student_attendance_records,
                                         public.staff_attendance_records, public.biometric_device_mappings to service_role;

create policy admission_applications_select_office on public.admission_applications for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

create policy attendance_sessions_select_office on public.attendance_sessions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff']));
create policy attendance_sessions_select_teacher on public.attendance_sessions for select to authenticated
  using (private.teaches_section(tenant_id, section_id, academic_session_id));

create policy student_attendance_select_office on public.student_attendance_records for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff']));
create policy student_attendance_select_teacher on public.student_attendance_records for select to authenticated
  using (private.teaches_attendance_session(tenant_id, attendance_session_id));
create policy student_attendance_select_parent on public.student_attendance_records for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));
create policy student_attendance_select_self on public.student_attendance_records for select to authenticated
  using (private.member_role_in(tenant_id, array['student'])
         and exists (select 1 from public.students s where s.tenant_id = student_attendance_records.tenant_id and s.id = student_attendance_records.student_id and s.user_id = (select auth.uid())));

create policy staff_attendance_select_office on public.staff_attendance_records for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff']));
create policy staff_attendance_select_self on public.staff_attendance_records for select to authenticated
  using (private.is_own_staff(tenant_id, staff_id));

create policy biometric_mappings_select_managers on public.biometric_device_mappings for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

-- ---------------------------------------------------------------------------
-- Admissions RPCs
-- ---------------------------------------------------------------------------
create function public.admissions_create_application(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_no text := nullif(btrim(p_data->>'application_no'), '');
  v_session_name text;
  v_n integer;
  v_row jsonb;
begin
  if nullif(p_data->>'enquiry_id', '') is not null then
    perform 1 from public.admission_leads where id = (p_data->>'enquiry_id')::uuid and tenant_id = p_tenant_id;
    if not found then raise exception 'enquiry not found' using errcode = 'P0404'; end if;
  end if;
  select name into v_session_name from public.academic_sessions where id = (p_data->>'academic_session_id')::uuid and tenant_id = p_tenant_id;
  if v_session_name is null then raise exception 'academic session not found' using errcode = 'P0404'; end if;
  perform 1 from public.classes where id = (p_data->>'target_class_id')::uuid and tenant_id = p_tenant_id;
  if not found then raise exception 'class not found' using errcode = 'P0404'; end if;

  if v_no is null then
    perform pg_advisory_xact_lock(hashtextextended('admission_no:' || p_tenant_id::text, 0));
    select count(*) + 1 into v_n from public.admission_applications where tenant_id = p_tenant_id and academic_session_id = (p_data->>'academic_session_id')::uuid;
    v_no := 'APP-' || v_session_name || '-' || lpad(v_n::text, 4, '0');
  end if;

  insert into public.admission_applications (tenant_id, enquiry_id, academic_session_id, target_class_id, application_no, applicant_json, guardian_json,
      documents_checklist_json, application_fee_status, application_fee_amount_paise, status, reviewed_by)
  values (p_tenant_id, nullif(p_data->>'enquiry_id', '')::uuid, (p_data->>'academic_session_id')::uuid, (p_data->>'target_class_id')::uuid, v_no,
      p_data->'applicant_json', p_data->'guardian_json', coalesce(p_data->'documents_checklist_json', '[]'::jsonb),
      coalesce(p_data->>'application_fee_status', 'waived'), coalesce((p_data->>'application_fee_amount_paise')::int, 0),
      coalesce(p_data->>'status', 'submitted'), null)
  returning to_jsonb(admission_applications.*) into v_row;
  perform private.audit(p_tenant_id, 'admission_application.created', 'admission_application', v_row->>'id', jsonb_build_object('application_no', v_no), p_actor, 'staff');
  return v_row;
end $$;

create function public.admissions_update_application(p_tenant_id uuid, p_actor uuid, p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a public.admission_applications%rowtype;
  v_new text := p_patch->>'status';
  v_ok boolean;
  v_row jsonb;
begin
  select * into a from public.admission_applications where id = p_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status = 'enrolled' then raise exception 'an enrolled application cannot be changed' using errcode = 'P0409'; end if;

  if v_new is not null and v_new <> a.status then
    v_ok := case a.status
      when 'draft'        then v_new in ('submitted', 'withdrawn')
      when 'submitted'    then v_new in ('under_review', 'shortlisted', 'rejected', 'withdrawn')
      when 'under_review' then v_new in ('shortlisted', 'rejected', 'withdrawn')
      when 'shortlisted'  then v_new in ('seat_offered', 'under_review', 'rejected', 'withdrawn')
      when 'seat_offered' then v_new in ('shortlisted', 'rejected', 'withdrawn')
      else false end;
    if not v_ok then raise exception 'cannot move an application from % to % (enrolment is only done through the enrol action)', a.status, v_new using errcode = 'P0409'; end if;
  end if;
  if nullif(p_patch->>'allotted_section_id', '') is not null then
    perform 1 from public.sections where id = (p_patch->>'allotted_section_id')::uuid and tenant_id = p_tenant_id and class_id = a.target_class_id;
    if not found then raise exception 'section not found for this class' using errcode = 'P0404'; end if;
  end if;

  update public.admission_applications x set
    status = coalesce(v_new, x.status),
    applicant_json = coalesce(p_patch->'applicant_json', x.applicant_json),
    guardian_json = coalesce(p_patch->'guardian_json', x.guardian_json),
    documents_checklist_json = coalesce(p_patch->'documents_checklist_json', x.documents_checklist_json),
    application_fee_status = coalesce(p_patch->>'application_fee_status', x.application_fee_status),
    application_fee_amount_paise = coalesce((p_patch->>'application_fee_amount_paise')::int, x.application_fee_amount_paise),
    allotted_section_id = case when p_patch ? 'allotted_section_id' then nullif(p_patch->>'allotted_section_id', '')::uuid else x.allotted_section_id end,
    reviewed_by = case when v_new is not null and v_new <> a.status then p_actor else x.reviewed_by end,
    updated_at = now()
   where x.id = p_id and x.tenant_id = p_tenant_id returning to_jsonb(x.*) into v_row;
  if v_new is not null and v_new <> a.status then
    perform private.audit(p_tenant_id, 'admission_application.status_changed', 'admission_application', p_id::text,
      jsonb_build_object('from', a.status, 'to', v_new), p_actor, 'staff');
  end if;
  return v_row;
end $$;

create function public.admissions_get_application(p_tenant_id uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(a) from public.admission_applications a where a.id = p_id and a.tenant_id = p_tenant_id;
$$;

create function public.admissions_list_applications(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_q text := nullif(btrim(f->>'q'), '');
  v_lim integer := greatest(least(coalesce(p_limit, 50), 200), 1);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint; v_items jsonb;
begin
  select count(*) into v_total from public.admission_applications a
   where a.tenant_id = p_tenant_id
     and (not f ? 'academic_session_id' or a.academic_session_id = (f->>'academic_session_id')::uuid)
     and (not f ? 'target_class_id' or a.target_class_id = (f->>'target_class_id')::uuid)
     and (not f ? 'status' or a.status = f->>'status')
     and (v_q is null or a.application_no ilike '%' || v_q || '%' or a.applicant_json->>'full_name' ilike '%' || v_q || '%'
          or a.guardian_json->>'full_name' ilike '%' || v_q || '%' or a.guardian_json->>'phone' = v_q);
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (
    select a.* from public.admission_applications a
     where a.tenant_id = p_tenant_id
       and (not f ? 'academic_session_id' or a.academic_session_id = (f->>'academic_session_id')::uuid)
       and (not f ? 'target_class_id' or a.target_class_id = (f->>'target_class_id')::uuid)
       and (not f ? 'status' or a.status = f->>'status')
       and (v_q is null or a.application_no ilike '%' || v_q || '%' or a.applicant_json->>'full_name' ilike '%' || v_q || '%'
            or a.guardian_json->>'full_name' ilike '%' || v_q || '%' or a.guardian_json->>'phone' = v_q)
     order by a.created_at desc, a.id limit v_lim offset v_off) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

-- One transaction: student + guardian (reused when the phone already exists, so siblings share a family) + enrolment,
-- seat capacity enforced under a row lock, idempotent on retry.
create function public.convert_application_to_student(
  p_tenant_id uuid, p_application_id uuid, p_section_id uuid, p_admission_no text, p_roll_no integer, p_actor_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  app public.admission_applications%rowtype;
  sec public.sections%rowtype;
  v_class_name text;
  v_student uuid; v_guardian uuid; v_reused boolean := false; v_taken integer;
  a jsonb; g jsonb;
begin
  select * into app from public.admission_applications where id = p_application_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;

  if app.status = 'enrolled' and app.enrolled_student_id is not null then
    return jsonb_build_object('application_id', app.id, 'student_id', app.enrolled_student_id, 'idempotent', true,
      'guardian_id', (select sg.guardian_id from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = app.enrolled_student_id and sg.is_primary));
  end if;
  if app.status not in ('shortlisted', 'seat_offered') then
    raise exception 'only shortlisted or seat-offered applications can be enrolled (status is %)', app.status using errcode = 'P0409';
  end if;
  if nullif(btrim(p_admission_no), '') is null then raise exception 'admission number is required' using errcode = '22023'; end if;

  select * into sec from public.sections where id = p_section_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'section not found' using errcode = 'P0404'; end if;
  if sec.class_id <> app.target_class_id then raise exception 'section does not belong to the applied class' using errcode = '22023'; end if;
  if sec.capacity is not null then
    select count(*) into v_taken from public.student_enrollments e
     where e.tenant_id = p_tenant_id and e.academic_session_id = app.academic_session_id and e.section_id = p_section_id
       and e.enrollment_status not in ('transferred', 'withdrawn');
    if v_taken >= sec.capacity then raise exception 'section is full (% of % seats taken)', v_taken, sec.capacity using errcode = 'P0413'; end if;
  end if;
  select name into v_class_name from public.classes where id = app.target_class_id and tenant_id = p_tenant_id;

  a := app.applicant_json; g := app.guardian_json;
  insert into public.students (tenant_id, admission_no, full_name, class_label, section, dob, gender, blood_group, category, rte_beneficiary,
                               pen_number, admission_date, address_json, guardian_name, guardian_phone)
  values (p_tenant_id, btrim(p_admission_no), a->>'full_name', v_class_name, sec.name, nullif(a->>'dob', '')::date, a->>'gender', a->>'blood_group', a->>'category',
          coalesce((a->>'rte_beneficiary')::boolean, false), nullif(a->>'pen_number', ''), (now() at time zone 'Asia/Kolkata')::date,
          coalesce(g->'address_json', '{}'::jsonb), g->>'full_name', g->>'phone')
  returning id into v_student;

  select id into v_guardian from public.guardians where tenant_id = p_tenant_id and phone = g->>'phone';
  v_reused := v_guardian is not null;
  if v_guardian is null then
    insert into public.guardians (tenant_id, full_name, phone, email, occupation, address_json)
    values (p_tenant_id, g->>'full_name', g->>'phone', lower(nullif(g->>'email', '')), g->>'occupation', coalesce(g->'address_json', '{}'::jsonb))
    returning id into v_guardian;
  end if;
  insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary)
  values (p_tenant_id, v_student, v_guardian, coalesce(g->>'relationship', 'other'), true);

  insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no)
  values (p_tenant_id, v_student, app.academic_session_id, app.target_class_id, p_section_id, p_roll_no);

  update public.admission_applications set status = 'enrolled', enrolled_student_id = v_student, allotted_section_id = p_section_id,
         enrolled_by = p_actor_user_id, enrolled_at = now(), updated_at = now()
   where id = app.id;

  -- Close the CRM lead too. A lead that is already closed or cannot move must not block the admission.
  if app.enquiry_id is not null then
    begin
      perform public.crm_move_stage(p_tenant_id, app.enquiry_id, 'enrolled'::public.lead_stage, p_actor_user_id);
    exception when others then null;
    end;
  end if;

  perform private.audit(p_tenant_id, 'student.enrolled', 'student', v_student::text,
    jsonb_build_object('source', 'admission_application', 'application_id', app.id, 'guardian_reused', v_reused), p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'student.enrolled',
    jsonb_build_object('student_id', v_student, 'admission_no', btrim(p_admission_no), 'guardian_id', v_guardian, 'application_id', app.id,
                       'academic_session_id', app.academic_session_id, 'section_id', p_section_id),
    'student.enrolled:' || v_student::text);
  return jsonb_build_object('application_id', app.id, 'student_id', v_student, 'guardian_id', v_guardian, 'guardian_reused', v_reused, 'idempotent', false);
end $$;

-- ---------------------------------------------------------------------------
-- Student attendance RPCs
-- ---------------------------------------------------------------------------
-- Atomic batch roll-call. Teachers must be assigned to the section and cannot touch a locked session; principals / office
-- staff can, with a mandatory reason that is audited.
create function public.attendance_mark_batch(p_tenant_id uuid, p_actor uuid, p_actor_role text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sess uuid := (p_data->>'academic_session_id')::uuid;
  v_sec uuid := (p_data->>'section_id')::uuid;
  v_date date := (p_data->>'attendance_date')::date;
  v_mode text := coalesce(p_data->>'mode', 'daily');
  v_period smallint := case when coalesce(p_data->>'mode', 'daily') = 'daily' then 0 else coalesce((p_data->>'period_no')::smallint, 0) end;
  v_reason text := nullif(btrim(p_data->>'override_reason'), '');
  v_staff uuid; v_id uuid; v_status text; v_n integer; v_bad integer; v_dupes integer; v_events integer := 0;
  rec record;
begin
  if jsonb_typeof(p_data->'records') <> 'array' or jsonb_array_length(p_data->'records') = 0 or jsonb_array_length(p_data->'records') > 500 then
    raise exception 'records must be a list of 1 to 500 students' using errcode = '22023';
  end if;
  if p_actor_role = 'teacher' then
    select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor;
    if v_staff is null or not exists (select 1 from public.teacher_assignments ta where ta.tenant_id = p_tenant_id and ta.staff_id = v_staff
                                        and ta.section_id = v_sec and ta.academic_session_id = v_sess) then
      raise exception 'not assigned to this section' using errcode = '42501';
    end if;
  elsif p_actor_role not in ('super_admin', 'principal', 'admin_staff') then
    raise exception 'role cannot mark attendance' using errcode = '42501';
  end if;

  select count(distinct (x.student_id)), count(*) into v_n, v_bad from jsonb_to_recordset(p_data->'records') as x(student_id uuid);
  if v_n <> v_bad then raise exception 'a student appears twice in the batch' using errcode = '22023'; end if;
  select count(*) into v_bad from jsonb_to_recordset(p_data->'records') as x(student_id uuid)
   where not exists (select 1 from public.student_enrollments e where e.tenant_id = p_tenant_id and e.student_id = x.student_id
                       and e.academic_session_id = v_sess and e.section_id = v_sec and e.enrollment_status not in ('transferred', 'withdrawn'));
  if v_bad > 0 then raise exception '% student(s) are not enrolled in this section for this session', v_bad using errcode = 'P0415'; end if;

  select s.id, s.status into v_id, v_status from public.attendance_sessions s
   where s.tenant_id = p_tenant_id and s.section_id = v_sec and s.attendance_date = v_date and s.mode = v_mode and s.period_no = v_period for update;
  if v_status = 'locked' then
    if p_actor_role = 'teacher' then raise exception 'attendance is locked' using errcode = 'P0414'; end if;
    if v_reason is null then raise exception 'override_reason is required to edit a locked session' using errcode = '22023'; end if;
  end if;

  insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, mode, period_no, subject_id, marked_by_staff_id, status, submitted_at)
  values (p_tenant_id, v_sess, v_sec, v_date, v_mode, v_period, nullif(p_data->>'subject_id', '')::uuid, v_staff, 'submitted', now())
  on conflict (tenant_id, section_id, attendance_date, mode, period_no) do update
    set status = case when public.attendance_sessions.status = 'locked' then 'locked' else 'submitted' end,
        subject_id = coalesce(excluded.subject_id, public.attendance_sessions.subject_id),
        marked_by_staff_id = coalesce(excluded.marked_by_staff_id, public.attendance_sessions.marked_by_staff_id),
        submitted_at = coalesce(public.attendance_sessions.submitted_at, excluded.submitted_at), updated_at = now()
  returning id, status into v_id, v_status;

  insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status, arrival_time, remarks, source, updated_by)
  select p_tenant_id, v_id, x.student_id, x.status, x.arrival_time, x.remarks, 'manual', p_actor
    from jsonb_to_recordset(p_data->'records') as x(student_id uuid, status text, arrival_time time, remarks text)
  on conflict (tenant_id, attendance_session_id, student_id) do update
    set status = excluded.status, arrival_time = excluded.arrival_time, remarks = excluded.remarks, source = 'manual',
        updated_by = excluded.updated_by, updated_at = now();
  get diagnostics v_n = row_count;

  for rec in select x.student_id, x.status from jsonb_to_recordset(p_data->'records') as x(student_id uuid, status text) where x.status in ('absent', 'late') loop
    if public.emit_domain_event(p_tenant_id, 'attendance.absent_marked',
         jsonb_build_object('student_id', rec.student_id, 'attendance_session_id', v_id, 'section_id', v_sec, 'attendance_date', v_date, 'status', rec.status, 'mode', v_mode, 'period_no', v_period),
         'attendance.absent_marked:' || v_id::text || ':' || rec.student_id::text) is not null then
      v_events := v_events + 1;
    end if;
  end loop;

  if v_reason is not null and v_status = 'locked' then
    perform private.audit(p_tenant_id, 'attendance.override', 'attendance_session', v_id::text,
      jsonb_build_object('reason', v_reason, 'records', v_n, 'attendance_date', v_date), p_actor, p_actor_role);
  end if;
  return jsonb_build_object('attendance_session_id', v_id, 'status', v_status, 'records_upserted', v_n, 'events_emitted', v_events);
end $$;

create function public.attendance_lock_session(p_tenant_id uuid, p_actor uuid, p_actor_role text, p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.attendance_sessions%rowtype; v_row jsonb;
begin
  select * into s from public.attendance_sessions where id = p_session_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'attendance session not found' using errcode = 'P0404'; end if;
  if p_actor_role = 'teacher' then
    if not exists (select 1 from public.teacher_assignments ta join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
                    where ta.tenant_id = p_tenant_id and ta.section_id = s.section_id and ta.academic_session_id = s.academic_session_id and sp.user_id = p_actor) then
      raise exception 'not assigned to this section' using errcode = '42501';
    end if;
  elsif p_actor_role not in ('super_admin', 'principal', 'admin_staff') then
    raise exception 'role cannot lock attendance' using errcode = '42501';
  end if;
  if s.status = 'locked' then return to_jsonb(s); end if;
  if s.status <> 'submitted' then raise exception 'only a submitted session can be locked' using errcode = 'P0409'; end if;
  update public.attendance_sessions set status = 'locked', locked_at = now(), updated_at = now() where id = s.id returning to_jsonb(attendance_sessions.*) into v_row;
  perform private.audit(p_tenant_id, 'attendance.locked', 'attendance_session', s.id::text, jsonb_build_object('attendance_date', s.attendance_date), p_actor, p_actor_role);
  return v_row;
end $$;

-- Office roles see every section; a teacher only the sections assigned to them.
create function public.attendance_can_access_section(p_tenant_id uuid, p_user_id uuid, p_role text, p_section_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_role in ('super_admin', 'trustee', 'principal', 'admin_staff') then exists (select 1 from public.sections where id = p_section_id and tenant_id = p_tenant_id)
    when p_role = 'teacher' then exists (
      select 1 from public.teacher_assignments ta
        join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
        join public.academic_sessions a on a.tenant_id = ta.tenant_id and a.id = ta.academic_session_id and a.is_active
       where ta.tenant_id = p_tenant_id and ta.section_id = p_section_id and sp.user_id = p_user_id)
    else false end;
$$;

create function public.attendance_session_section(p_tenant_id uuid, p_session_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select s.section_id from public.attendance_sessions s where s.tenant_id = p_tenant_id and s.id = p_session_id;
$$;

-- Roster for a section and day with the current mark of every student (null before the roll-call is submitted).
create function public.attendance_section_daily(p_tenant_id uuid, p_section_id uuid, p_date date, p_academic_session_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_sess uuid := coalesce(p_academic_session_id, (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active));
  v_att jsonb; v_items jsonb;
begin
  if v_sess is null then raise exception 'no active academic session' using errcode = 'P0404'; end if;
  perform 1 from public.sections where id = p_section_id and tenant_id = p_tenant_id;
  if not found then raise exception 'section not found' using errcode = 'P0404'; end if;
  select jsonb_build_object('id', s.id, 'status', s.status, 'submitted_at', s.submitted_at, 'locked_at', s.locked_at) into v_att
    from public.attendance_sessions s
   where s.tenant_id = p_tenant_id and s.section_id = p_section_id and s.attendance_date = p_date and s.mode = 'daily' and s.period_no = 0;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.roll_no nulls last, x.full_name), '[]') into v_items from (
    select st.id as student_id, st.admission_no, st.full_name, e.roll_no, r.status, r.arrival_time, r.remarks, r.source
      from public.student_enrollments e
      join public.students st on st.tenant_id = e.tenant_id and st.id = e.student_id and st.erased_at is null
      left join public.attendance_sessions s on s.tenant_id = e.tenant_id and s.section_id = e.section_id and s.attendance_date = p_date and s.mode = 'daily' and s.period_no = 0
      left join public.student_attendance_records r on r.tenant_id = e.tenant_id and r.attendance_session_id = s.id and r.student_id = e.student_id
     where e.tenant_id = p_tenant_id and e.section_id = p_section_id and e.academic_session_id = v_sess and e.enrollment_status not in ('transferred', 'withdrawn')) x;
  return jsonb_build_object('academic_session_id', v_sess, 'section_id', p_section_id, 'date', p_date, 'session', v_att, 'items', v_items);
end $$;

-- Principal's 9 AM pulse: which sections have not submitted a roll-call and which are below 85%.
create function public.attendance_pulse(p_tenant_id uuid, p_date date, p_low_pct numeric)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_sess uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
  v_res jsonb;
begin
  if v_sess is null then
    return jsonb_build_object('date', p_date, 'overall_attendance_pct', null, 'total_sections', 0, 'marked_sections', 0,
      'unmarked_sections', '[]'::jsonb, 'low_attendance_sections', '[]'::jsonb, 'total_absent', 0, 'total_late', 0);
  end if;
  with base as (
    select sec.id as section_id, c.name || ' ' || sec.name as label, count(distinct e.student_id)::int as enrolled,
           coalesce(bool_or(s.id is not null), false) as marked,
           count(*) filter (where r.status = 'present')::int as present, count(*) filter (where r.status = 'late')::int as late,
           count(*) filter (where r.status = 'absent')::int as absent, count(*) filter (where r.status = 'half_day')::int as half_day
      from public.sections sec
      join public.classes c on c.tenant_id = sec.tenant_id and c.id = sec.class_id
      join public.student_enrollments e on e.tenant_id = sec.tenant_id and e.section_id = sec.id and e.academic_session_id = v_sess
           and e.enrollment_status not in ('transferred', 'withdrawn')
      left join public.attendance_sessions s on s.tenant_id = sec.tenant_id and s.section_id = sec.id and s.attendance_date = p_date
           and s.mode = 'daily' and s.period_no = 0 and s.status in ('submitted', 'locked')
      left join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id and r.student_id = e.student_id
     where sec.tenant_id = p_tenant_id
     group by sec.id, c.name, sec.name),
  calc as (
    select *, case when marked and (present + late + half_day + absent) > 0
                then round(100.0 * (present + late + 0.5 * half_day) / (present + late + half_day + absent), 1) end as pct from base)
  select jsonb_build_object(
    'date', p_date,
    'overall_attendance_pct', (select case when sum(present + late + half_day + absent) > 0
        then round(100.0 * sum(present + late + 0.5 * half_day) / sum(present + late + half_day + absent), 1) end from calc where marked),
    'total_sections', (select count(*) from calc), 'marked_sections', (select count(*) from calc where marked),
    'unmarked_sections', coalesce((select jsonb_agg(jsonb_build_object('section_id', section_id, 'label', label, 'enrolled', enrolled) order by label) from calc where not marked), '[]'::jsonb),
    'low_attendance_sections', coalesce((select jsonb_agg(jsonb_build_object('section_id', section_id, 'label', label, 'attendance_pct', pct, 'enrolled', enrolled) order by pct, label)
                                           from calc where marked and pct is not null and pct < p_low_pct), '[]'::jsonb),
    'total_absent', coalesce((select sum(absent) from calc where marked), 0), 'total_late', coalesce((select sum(late) from calc where marked), 0))
  into v_res;
  return v_res;
end $$;

-- Students below the attendance threshold (CBSE: 75%) or with a run of consecutive absent school days.
create function public.attendance_chronic_absentees(p_tenant_id uuid, p_session_id uuid, p_threshold numeric, p_as_of date, p_run integer, p_min_days integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with daily as (
    select r.student_id, s.attendance_date as d, r.status
      from public.attendance_sessions s
      join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id
     where s.tenant_id = p_tenant_id and s.academic_session_id = p_session_id and s.mode = 'daily' and s.attendance_date <= p_as_of and s.status in ('submitted', 'locked')),
  tot as (
    select student_id, count(*) filter (where status <> 'excused') as days,
           sum(case status when 'present' then 1 when 'late' then 1 when 'half_day' then 0.5 else 0 end) as attended,
           count(*) filter (where status = 'absent') as absent_days
      from daily group by student_id),
  ord as (
    select student_id, d, status, row_number() over (partition by student_id order by d) as rn,
           row_number() over (partition by student_id, (status = 'absent') order by d) as rn2 from daily),
  runs as (
    select student_id, max(cnt) as max_run from (
      select student_id, count(*) as cnt from ord where status = 'absent' group by student_id, (rn - rn2)) x group by student_id),
  flagged as (
    select t.student_id, t.days, t.absent_days,
           case when t.days > 0 then round(100.0 * t.attended / t.days, 1) end as pct, coalesce(r.max_run, 0) as max_run
      from tot t left join runs r on r.student_id = t.student_id
     where (t.days >= p_min_days and t.days > 0 and 100.0 * t.attended / t.days < p_threshold) or coalesce(r.max_run, 0) >= p_run)
  select coalesce(jsonb_agg(jsonb_build_object(
      'student_id', f.student_id, 'admission_no', st.admission_no, 'full_name', st.full_name, 'class', st.class_label, 'section', st.section,
      'days_marked', f.days, 'absent_days', f.absent_days, 'attendance_pct', f.pct, 'max_consecutive_absent', f.max_run,
      'reasons', (case when f.days >= p_min_days and f.pct < p_threshold then '["below_threshold"]'::jsonb else '[]'::jsonb end)
                 || (case when f.max_run >= p_run then '["consecutive_absence"]'::jsonb else '[]'::jsonb end)) order by f.pct nulls last, st.full_name), '[]'::jsonb)
    from flagged f join public.students st on st.tenant_id = p_tenant_id and st.id = f.student_id;
$$;

-- Monthly summary and daily log for a parent's children (p_kind = 'parent') or a student's own record (p_kind = 'student').
create function public.attendance_my_summary(p_tenant_id uuid, p_user_id uuid, p_kind text, p_month text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_from date := (p_month || '-01')::date; v_to date; v_ids uuid[];
begin
  v_to := (v_from + interval '1 month')::date;
  if p_kind = 'parent' then
    select array_agg(distinct sg.student_id) into v_ids from public.guardians g
      join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id where g.tenant_id = p_tenant_id and g.user_id = p_user_id;
  elsif p_kind = 'student' then
    select array_agg(s.id) into v_ids from public.students s where s.tenant_id = p_tenant_id and s.user_id = p_user_id;
  else
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'student_id', st.id, 'full_name', st.full_name, 'month', p_month,
      'summary', (select jsonb_build_object('present', count(*) filter (where r.status = 'present'), 'late', count(*) filter (where r.status = 'late'),
                    'half_day', count(*) filter (where r.status = 'half_day'), 'absent', count(*) filter (where r.status = 'absent'), 'excused', count(*) filter (where r.status = 'excused'),
                    'attendance_pct', case when count(*) filter (where r.status <> 'excused') > 0
                       then round(100.0 * (count(*) filter (where r.status in ('present', 'late')) + 0.5 * count(*) filter (where r.status = 'half_day')) / count(*) filter (where r.status <> 'excused'), 1) end)
                   from public.attendance_sessions s join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id and r.student_id = st.id
                  where s.tenant_id = p_tenant_id and s.mode = 'daily' and s.attendance_date >= v_from and s.attendance_date < v_to and s.status in ('submitted', 'locked')),
      'days', coalesce((select jsonb_agg(jsonb_build_object('date', s.attendance_date, 'status', r.status, 'arrival_time', r.arrival_time, 'remarks', r.remarks) order by s.attendance_date)
                   from public.attendance_sessions s join public.student_attendance_records r on r.tenant_id = s.tenant_id and r.attendance_session_id = s.id and r.student_id = st.id
                  where s.tenant_id = p_tenant_id and s.mode = 'daily' and s.attendance_date >= v_from and s.attendance_date < v_to and s.status in ('submitted', 'locked')), '[]'::jsonb)
    ) order by st.full_name) from public.students st where st.tenant_id = p_tenant_id and st.id = any (coalesce(v_ids, '{}'::uuid[]))), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Staff attendance
-- ---------------------------------------------------------------------------
create function public.staff_attendance_mark(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_date date := (p_data->>'attendance_date')::date; v_n integer; v_bad integer;
begin
  if jsonb_typeof(p_data->'records') <> 'array' or jsonb_array_length(p_data->'records') = 0 or jsonb_array_length(p_data->'records') > 500 then
    raise exception 'records must be a list of 1 to 500 staff members' using errcode = '22023';
  end if;
  select count(*) into v_bad from jsonb_to_recordset(p_data->'records') as x(staff_id uuid)
   where not exists (select 1 from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = x.staff_id);
  if v_bad > 0 then raise exception 'staff member not found' using errcode = 'P0404'; end if;
  insert into public.staff_attendance_records (tenant_id, staff_id, attendance_date, status, check_in_at, check_out_at, source, remarks, updated_by)
  select p_tenant_id, x.staff_id, v_date, x.status, x.check_in_at, x.check_out_at, 'manual', x.remarks, p_actor
    from jsonb_to_recordset(p_data->'records') as x(staff_id uuid, status text, check_in_at timestamptz, check_out_at timestamptz, remarks text)
  on conflict (tenant_id, staff_id, attendance_date) do update
    set status = excluded.status, check_in_at = excluded.check_in_at, check_out_at = excluded.check_out_at, remarks = excluded.remarks,
        source = 'manual', updated_by = excluded.updated_by, updated_at = now();
  get diagnostics v_n = row_count;
  perform private.audit(p_tenant_id, 'staff_attendance.marked', 'staff_attendance', v_date::text, jsonb_build_object('records', v_n), p_actor, 'staff');
  return jsonb_build_object('attendance_date', v_date, 'records_upserted', v_n);
end $$;

-- p_date: that day's roster (every active staff member with their mark, or null). p_month: per-staff monthly totals.
create function public.staff_attendance_list(p_tenant_id uuid, p_date date, p_month text, p_staff_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_from date; v_to date;
begin
  if p_date is not null then
    return jsonb_build_object('date', p_date, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.full_name) from (
      select sp.id as staff_id, sp.employee_code, sp.full_name, sp.staff_category, r.status, r.check_in_at, r.check_out_at, r.source, r.remarks
        from public.staff_profiles sp
        left join public.staff_attendance_records r on r.tenant_id = sp.tenant_id and r.staff_id = sp.id and r.attendance_date = p_date
       where sp.tenant_id = p_tenant_id and sp.status = 'active' and (p_staff_id is null or sp.id = p_staff_id)) x), '[]'::jsonb));
  end if;
  v_from := (p_month || '-01')::date; v_to := (v_from + interval '1 month')::date;
  return jsonb_build_object('month', p_month, 'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.full_name) from (
    select sp.id as staff_id, sp.employee_code, sp.full_name,
           count(*) filter (where r.status = 'present') as present, count(*) filter (where r.status = 'late') as late,
           count(*) filter (where r.status = 'half_day') as half_day, count(*) filter (where r.status = 'absent') as absent,
           count(*) filter (where r.status = 'on_leave') as on_leave
      from public.staff_profiles sp
      left join public.staff_attendance_records r on r.tenant_id = sp.tenant_id and r.staff_id = sp.id and r.attendance_date >= v_from and r.attendance_date < v_to
     where sp.tenant_id = p_tenant_id and sp.status = 'active' and (p_staff_id is null or sp.id = p_staff_id)
     group by sp.id, sp.employee_code, sp.full_name) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Biometric mappings and punch reconciliation
-- ---------------------------------------------------------------------------
create function public.biometric_map_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_type text := p_data->>'entity_type'; v_id uuid := (p_data->>'entity_id')::uuid; v_row jsonb;
begin
  if v_type = 'student' then perform 1 from public.students where id = v_id and tenant_id = p_tenant_id;
  elsif v_type = 'staff' then perform 1 from public.staff_profiles where id = v_id and tenant_id = p_tenant_id;
  else raise exception 'entity_type must be student or staff' using errcode = '22023'; end if;
  if not found then raise exception '% not found', v_type using errcode = 'P0404'; end if;
  insert into public.biometric_device_mappings (tenant_id, device_sn, device_user_id, entity_type, entity_id)
  values (p_tenant_id, p_data->>'device_sn', p_data->>'device_user_id', v_type, v_id)
  on conflict (tenant_id, device_sn, device_user_id) do update set entity_type = excluded.entity_type, entity_id = excluded.entity_id
  returning to_jsonb(biometric_device_mappings.*) into v_row;
  perform private.audit(p_tenant_id, 'biometric.mapping_saved', 'biometric_mapping', v_row->>'id', jsonb_build_object('entity_type', v_type), p_actor, 'staff');
  return v_row;
end $$;

create function public.biometric_map_delete(p_tenant_id uuid, p_actor uuid, p_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  delete from public.biometric_device_mappings where id = p_id and tenant_id = p_tenant_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'mapping not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'biometric.mapping_deleted', 'biometric_mapping', p_id::text, '{}'::jsonb, p_actor, 'staff');
  return true;
end $$;

create function public.biometric_map_list(p_tenant_id uuid, p_entity_type text, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.biometric_device_mappings m where m.tenant_id = p_tenant_id and (p_entity_type is null or m.entity_type = p_entity_type)),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select m.* from public.biometric_device_mappings m where m.tenant_id = p_tenant_id and (p_entity_type is null or m.entity_type = p_entity_type)
       order by m.device_sn, m.device_user_id limit greatest(least(p_limit, 200), 1) offset greatest(p_offset, 0)) x), '[]'::jsonb));
$$;

-- Turns one IST day of raw ADMS punches into attendance: first punch = check-in / arrival, last punch = check-out, "late" when the
-- first punch is after the cutoff. Manual marks always win, locked sessions are never touched, and a session created here stays a
-- draft (so it does not count as a submitted roll-call in the pulse).
create function public.attendance_reconcile_biometric(p_tenant_id uuid, p_actor uuid, p_date date, p_cutoff time)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_active uuid := (select id from public.academic_sessions where tenant_id = p_tenant_id and is_active);
  r record; v_late boolean; v_n integer; v_sess uuid; v_att_status text; v_section uuid;
  c_staff integer := 0; c_students integer := 0; c_skipped_manual integer := 0; c_skipped_locked integer := 0; c_unenrolled integer := 0; c_punches integer := 0;
begin
  for r in
    with pun as (
      select p.punched_at, p.pin, d.serial_number
        from public.attendance_punches p
        join public.adms_devices d on d.tenant_id = p.tenant_id and d.id = p.device_id
       where p.tenant_id = p_tenant_id and (p.punched_at at time zone 'Asia/Kolkata')::date = p_date),
    res as (
      select m.entity_type, m.entity_id, pun.punched_at
        from pun join public.biometric_device_mappings m on m.tenant_id = p_tenant_id and m.device_sn = pun.serial_number and m.device_user_id = pun.pin
      union all
      select 'student', pm.student_id, pun.punched_at
        from pun join public.adms_pin_map pm on pm.tenant_id = p_tenant_id and pm.pin = pun.pin
       where not exists (select 1 from public.biometric_device_mappings m2 where m2.tenant_id = p_tenant_id and m2.device_sn = pun.serial_number and m2.device_user_id = pun.pin))
    select entity_type, entity_id, min(punched_at) as first_in, max(punched_at) as last_out, count(*) as n from res group by entity_type, entity_id
  loop
    c_punches := c_punches + r.n;
    v_late := (r.first_in at time zone 'Asia/Kolkata')::time > p_cutoff;
    v_att_status := case when v_late then 'late' else 'present' end;
    if r.entity_type = 'staff' then
      insert into public.staff_attendance_records (tenant_id, staff_id, attendance_date, status, check_in_at, check_out_at, source, updated_by)
      values (p_tenant_id, r.entity_id, p_date, v_att_status, r.first_in, case when r.n > 1 then r.last_out end, 'biometric_adms', p_actor)
      on conflict (tenant_id, staff_id, attendance_date) do update
        set status = excluded.status, check_in_at = excluded.check_in_at, check_out_at = excluded.check_out_at, updated_at = now()
        where public.staff_attendance_records.source = 'biometric_adms';
      get diagnostics v_n = row_count;
      if v_n = 1 then c_staff := c_staff + 1; else c_skipped_manual := c_skipped_manual + 1; end if;
    else
      select e.section_id into v_section from public.student_enrollments e
       where e.tenant_id = p_tenant_id and e.student_id = r.entity_id and e.academic_session_id = v_active and e.enrollment_status not in ('transferred', 'withdrawn');
      if v_section is null then c_unenrolled := c_unenrolled + 1; continue; end if;
      insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, mode, period_no, status)
      values (p_tenant_id, v_active, v_section, p_date, 'daily', 0, 'draft')
      on conflict (tenant_id, section_id, attendance_date, mode, period_no) do nothing;
      select s.id, s.status into v_sess, v_att_status from public.attendance_sessions s
       where s.tenant_id = p_tenant_id and s.section_id = v_section and s.attendance_date = p_date and s.mode = 'daily' and s.period_no = 0;
      if v_att_status = 'locked' then c_skipped_locked := c_skipped_locked + 1; continue; end if;
      insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status, arrival_time, source, updated_by)
      values (p_tenant_id, v_sess, r.entity_id, case when v_late then 'late' else 'present' end, (r.first_in at time zone 'Asia/Kolkata')::time, 'biometric_adms', p_actor)
      on conflict (tenant_id, attendance_session_id, student_id) do update
        set status = excluded.status, arrival_time = excluded.arrival_time, updated_at = now()
        where public.student_attendance_records.source = 'biometric_adms';
      get diagnostics v_n = row_count;
      if v_n = 1 then c_students := c_students + 1; else c_skipped_manual := c_skipped_manual + 1; end if;
    end if;
  end loop;
  perform private.audit(p_tenant_id, 'attendance.biometric_reconciled', 'attendance', p_date::text,
    jsonb_build_object('staff', c_staff, 'students', c_students, 'skipped_manual', c_skipped_manual, 'skipped_locked', c_skipped_locked, 'unenrolled', c_unenrolled), p_actor, 'staff');
  return jsonb_build_object('date', p_date, 'punches', c_punches, 'staff_updated', c_staff, 'students_updated', c_students,
    'skipped_manual', c_skipped_manual, 'skipped_locked', c_skipped_locked, 'unenrolled', c_unenrolled);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.admissions_create_application(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admissions_update_application(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admissions_get_application(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admissions_list_applications(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.convert_application_to_student(uuid, uuid, uuid, text, integer, uuid) from public, anon, authenticated;
revoke all on function public.attendance_mark_batch(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.attendance_lock_session(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.attendance_can_access_section(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.attendance_session_section(uuid, uuid) from public, anon, authenticated;
revoke all on function public.attendance_section_daily(uuid, uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.attendance_pulse(uuid, date, numeric) from public, anon, authenticated;
revoke all on function public.attendance_chronic_absentees(uuid, uuid, numeric, date, integer, integer) from public, anon, authenticated;
revoke all on function public.attendance_my_summary(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.staff_attendance_mark(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.staff_attendance_list(uuid, date, text, uuid) from public, anon, authenticated;
revoke all on function public.biometric_map_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.biometric_map_delete(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.biometric_map_list(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.attendance_reconcile_biometric(uuid, uuid, date, time) from public, anon, authenticated;
grant execute on function public.admissions_create_application(uuid, uuid, jsonb) to service_role;
grant execute on function public.admissions_update_application(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.admissions_get_application(uuid, uuid) to service_role;
grant execute on function public.admissions_list_applications(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.convert_application_to_student(uuid, uuid, uuid, text, integer, uuid) to service_role;
grant execute on function public.attendance_mark_batch(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.attendance_lock_session(uuid, uuid, text, uuid) to service_role;
grant execute on function public.attendance_can_access_section(uuid, uuid, text, uuid) to service_role;
grant execute on function public.attendance_session_section(uuid, uuid) to service_role;
grant execute on function public.attendance_section_daily(uuid, uuid, date, uuid) to service_role;
grant execute on function public.attendance_pulse(uuid, date, numeric) to service_role;
grant execute on function public.attendance_chronic_absentees(uuid, uuid, numeric, date, integer, integer) to service_role;
grant execute on function public.attendance_my_summary(uuid, uuid, text, text) to service_role;
grant execute on function public.staff_attendance_mark(uuid, uuid, jsonb) to service_role;
grant execute on function public.staff_attendance_list(uuid, date, text, uuid) to service_role;
grant execute on function public.biometric_map_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.biometric_map_delete(uuid, uuid, uuid) to service_role;
grant execute on function public.biometric_map_list(uuid, text, integer, integer) to service_role;
grant execute on function public.attendance_reconcile_biometric(uuid, uuid, date, time) to service_role;
