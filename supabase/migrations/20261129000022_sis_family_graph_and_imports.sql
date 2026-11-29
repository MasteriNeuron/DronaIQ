-- DronaIQ MVP Sprint 1 / 022 — Core SIS, family graph and bulk import jobs.
--
-- Extends the EXISTING public.students table (fee, consent and APAAR tables keep their foreign keys) and adds guardians,
-- student_guardians, session-scoped student_enrollments and bulk_import_jobs.
--
-- DPDP / Indian-school rules enforced here:
--  * pen_number is the 11-digit UDISE+ PEN (nullable). apaar_id is the voluntary 12-digit APAAR ID; apaar_status tracks the
--    parent's choice. APAAR is never required for admission and is never a NOT NULL column.
--  * Raw Aadhaar numbers are never stored: there is no Aadhaar column and the 12-digit APAAR value is only accepted while
--    apaar_status is generated or verified.
--  * Parents read only their linked children; students read only their own row. Writes go through service_role RPCs that
--    audit sensitive mutations and emit domain events in the same transaction.

-- ---------------------------------------------------------------------------
-- students: SIS columns
-- ---------------------------------------------------------------------------
alter table public.students
  add column user_id        uuid references auth.users(id) on delete set null,
  add column gender         text,
  add column blood_group    text,
  add column category       text,
  add column rte_beneficiary boolean not null default false,
  add column pen_number     text,
  add column apaar_id       text,
  add column apaar_status   text not null default 'not_attempted',
  add column admission_date date,
  add column medical_notes  text,
  add column address_json   jsonb not null default '{}'::jsonb,
  add column updated_at     timestamptz not null default now();

alter table public.students
  add constraint students_gender_check check (gender is null or gender in ('male', 'female', 'other')),
  add constraint students_blood_group_check check (blood_group is null or blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  add constraint students_category_check check (category is null or category in ('general', 'obc', 'sc', 'st', 'ews', 'other')),
  add constraint students_pen_format check (pen_number is null or pen_number ~ '^[0-9]{11}$'),
  add constraint students_apaar_format check (apaar_id is null or apaar_id ~ '^[0-9]{12}$'),
  add constraint students_apaar_status_check check (apaar_status in ('not_attempted', 'consented', 'generated', 'verified', 'refused')),
  add constraint students_apaar_id_needs_status check (apaar_id is null or apaar_status in ('generated', 'verified')),
  add constraint students_address_is_object check (jsonb_typeof(address_json) = 'object');

create unique index students_user_unique on public.students (tenant_id, user_id) where user_id is not null;
create unique index students_pen_unique on public.students (tenant_id, pen_number) where pen_number is not null;
create index students_tenant_status_idx on public.students (tenant_id, status);
create index students_tenant_apaar_idx on public.students (tenant_id, apaar_status);
create index students_tenant_name_idx on public.students (tenant_id, lower(full_name));

-- ---------------------------------------------------------------------------
-- Family graph
-- ---------------------------------------------------------------------------
create table public.guardians (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete set null,
  full_name  text not null,
  phone      text,
  email      text,
  occupation text,
  address_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guardians_tenant_id_id unique (tenant_id, id),
  constraint guardians_name_not_blank check (length(btrim(full_name)) > 0),
  constraint guardians_phone_format check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  constraint guardians_email_lower check (email is null or email = lower(email)),
  constraint guardians_contact_present check (phone is not null or email is not null),
  constraint guardians_address_is_object check (jsonb_typeof(address_json) = 'object')
);
-- One guardian record per phone number in a school: siblings share it instead of duplicating it.
create unique index guardians_phone_unique on public.guardians (tenant_id, phone) where phone is not null;
create unique index guardians_user_unique on public.guardians (tenant_id, user_id) where user_id is not null;

create table public.student_guardians (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  student_id       uuid not null,
  guardian_id      uuid not null,
  relationship     text not null default 'other',
  is_primary       boolean not null default false,
  can_pickup       boolean not null default true,
  receives_alerts  boolean not null default true,
  created_at       timestamptz not null default now(),
  constraint student_guardians_unique unique (tenant_id, student_id, guardian_id),
  constraint student_guardians_relationship_check check (relationship in ('father', 'mother', 'legal_guardian', 'other')),
  foreign key (tenant_id, student_id)  references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade
);
create unique index student_guardians_one_primary on public.student_guardians (tenant_id, student_id) where is_primary;
create index student_guardians_guardian_idx on public.student_guardians (tenant_id, guardian_id);

create table public.student_enrollments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  academic_session_id uuid not null,
  class_id            uuid not null,
  section_id          uuid not null,
  roll_no             integer,
  enrollment_status   text not null default 'enrolled',
  created_at          timestamptz not null default now(),
  constraint student_enrollments_one_per_session unique (tenant_id, student_id, academic_session_id),
  constraint student_enrollments_status_check check (enrollment_status in ('enrolled', 'promoted', 'detained', 'transferred', 'withdrawn')),
  constraint student_enrollments_roll_positive check (roll_no is null or roll_no > 0),
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id)            references public.classes (tenant_id, id),
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id)
);
create unique index student_enrollments_roll_unique
  on public.student_enrollments (tenant_id, academic_session_id, section_id, roll_no) where roll_no is not null;
create index student_enrollments_section_idx on public.student_enrollments (tenant_id, academic_session_id, section_id);
create index student_enrollments_class_idx on public.student_enrollments (tenant_id, academic_session_id, class_id);

create table public.bulk_import_jobs (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  entity_type       text not null,
  status            text not null,
  total_rows        integer not null default 0,
  succeeded_rows    integer not null default 0,
  failed_rows       integer not null default 0,
  error_report_json jsonb not null default '[]'::jsonb,
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  completed_at      timestamptz,
  constraint bulk_import_jobs_entity_check check (entity_type in ('students', 'staff', 'classes_sections')),
  constraint bulk_import_jobs_status_check check (status in ('validated', 'processing', 'completed', 'failed')),
  constraint bulk_import_jobs_counts_check check (total_rows >= 0 and succeeded_rows >= 0 and failed_rows >= 0 and succeeded_rows + failed_rows <= total_rows),
  constraint bulk_import_jobs_errors_array check (jsonb_typeof(error_report_json) = 'array')
);
create index bulk_import_jobs_tenant_idx on public.bulk_import_jobs (tenant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS helpers (definer, so policies never recurse into each other)
-- ---------------------------------------------------------------------------
create function private.is_guardian_of(p_tenant_id uuid, p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.student_guardians sg
      join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
     where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id
       and g.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['parent']));
$$;

create function private.teaches_student(p_tenant_id uuid, p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.student_enrollments e
      join public.teacher_assignments ta on ta.tenant_id = e.tenant_id and ta.section_id = e.section_id and ta.academic_session_id = e.academic_session_id
      join public.staff_profiles sp on sp.tenant_id = ta.tenant_id and sp.id = ta.staff_id
     where e.tenant_id = p_tenant_id and e.student_id = p_student_id
       and sp.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['teacher']));
$$;
revoke all on function private.is_guardian_of(uuid, uuid) from public, anon;
revoke all on function private.teaches_student(uuid, uuid) from public, anon;
grant execute on function private.is_guardian_of(uuid, uuid) to authenticated, service_role;
grant execute on function private.teaches_student(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS + privileges
-- ---------------------------------------------------------------------------
alter table public.guardians           enable row level security;
alter table public.guardians           force  row level security;
alter table public.student_guardians   enable row level security;
alter table public.student_guardians   force  row level security;
alter table public.student_enrollments enable row level security;
alter table public.student_enrollments force  row level security;
alter table public.bulk_import_jobs    enable row level security;
alter table public.bulk_import_jobs    force  row level security;

revoke all on public.guardians, public.student_guardians, public.student_enrollments, public.bulk_import_jobs from public, anon, authenticated;
grant select on public.guardians, public.student_guardians, public.student_enrollments, public.bulk_import_jobs to authenticated;
grant select, insert, update, delete on public.guardians, public.student_guardians, public.student_enrollments, public.bulk_import_jobs to service_role;

-- The Phase 4 policy let every teacher read every student in the school; teachers are now limited to the sections they teach.
drop policy students_select_staff on public.students;

-- Leadership, front office and finance read everything in their school.
create policy students_select_office on public.students for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant']));
-- Teachers read the students of sections they are assigned to.
create policy students_select_teacher on public.students for select to authenticated
  using (private.teaches_student(tenant_id, id));
-- Parents read only the children linked to them.
create policy students_select_parent on public.students for select to authenticated
  using (private.is_guardian_of(tenant_id, id));
-- A student reads only their own row.
create policy students_select_self on public.students for select to authenticated
  using (user_id = (select auth.uid()) and private.member_role_in(tenant_id, array['student']));

create policy guardians_select_office on public.guardians for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant']));
create policy guardians_select_self on public.guardians for select to authenticated
  using (user_id = (select auth.uid()) and private.member_role_in(tenant_id, array['parent']));

create policy student_guardians_select_office on public.student_guardians for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant']));
create policy student_guardians_select_parent on public.student_guardians for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));

create policy student_enrollments_select_office on public.student_enrollments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant']));
create policy student_enrollments_select_teacher on public.student_enrollments for select to authenticated
  using (private.teaches_student(tenant_id, student_id));
create policy student_enrollments_select_parent on public.student_enrollments for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));
create policy student_enrollments_select_self on public.student_enrollments for select to authenticated
  using (private.member_role_in(tenant_id, array['student'])
         and exists (select 1 from public.students s where s.tenant_id = student_enrollments.tenant_id and s.id = student_enrollments.student_id and s.user_id = (select auth.uid())));

create policy bulk_import_jobs_select_managers on public.bulk_import_jobs for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

-- ---------------------------------------------------------------------------
-- SIS RPCs (service_role only)
-- ---------------------------------------------------------------------------
-- Atomic admission: student + primary guardian (new, or an existing one matched by id / phone) + initial enrollment.
create function public.sis_create_student(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  st jsonb := p_data->'student';
  gd jsonb := p_data->'guardian';
  en jsonb := p_data->'enrollment';
  v_student public.students%rowtype;
  v_guardian uuid;
  v_class uuid; v_class_name text; v_section_name text;
  v_reused boolean := false;
begin
  if st is null or gd is null then
    raise exception 'student and guardian are required' using errcode = '22023';
  end if;

  if en is not null then
    select c.id, c.name, s.name into v_class, v_class_name, v_section_name
      from public.sections s join public.classes c on c.tenant_id = s.tenant_id and c.id = s.class_id
     where s.id = (en->>'section_id')::uuid and s.tenant_id = p_tenant_id;
    if v_class is null then raise exception 'section not found' using errcode = 'P0404'; end if;
  end if;

  insert into public.students (tenant_id, admission_no, full_name, class_label, section, dob, gender, blood_group, category, rte_beneficiary,
                               pen_number, apaar_id, apaar_status, admission_date, medical_notes, address_json, guardian_name, guardian_phone)
  values (p_tenant_id, st->>'admission_no', st->>'full_name', coalesce(v_class_name, 'Unassigned'), v_section_name, nullif(st->>'dob', '')::date,
          st->>'gender', st->>'blood_group', st->>'category', coalesce((st->>'rte_beneficiary')::boolean, false),
          nullif(st->>'pen_number', ''), nullif(st->>'apaar_id', ''), coalesce(st->>'apaar_status', 'not_attempted'),
          nullif(st->>'admission_date', '')::date, st->>'medical_notes', coalesce(st->'address_json', '{}'::jsonb),
          gd->>'full_name', gd->>'phone')
  returning * into v_student;

  -- Reuse an existing guardian (sibling) instead of duplicating.
  if nullif(gd->>'id', '') is not null then
    select id into v_guardian from public.guardians where id = (gd->>'id')::uuid and tenant_id = p_tenant_id;
    if v_guardian is null then raise exception 'guardian not found' using errcode = 'P0404'; end if;
    v_reused := true;
  elsif nullif(gd->>'phone', '') is not null then
    select id into v_guardian from public.guardians where tenant_id = p_tenant_id and phone = gd->>'phone';
    v_reused := v_guardian is not null;
  end if;
  if v_guardian is null then
    insert into public.guardians (tenant_id, full_name, phone, email, occupation, address_json)
    values (p_tenant_id, gd->>'full_name', nullif(gd->>'phone', ''), lower(nullif(gd->>'email', '')), gd->>'occupation', coalesce(gd->'address_json', '{}'::jsonb))
    returning id into v_guardian;
  end if;

  insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup, receives_alerts)
  values (p_tenant_id, v_student.id, v_guardian, coalesce(gd->>'relationship', 'other'), true,
          coalesce((gd->>'can_pickup')::boolean, true), coalesce((gd->>'receives_alerts')::boolean, true));

  if en is not null then
    insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no)
    values (p_tenant_id, v_student.id, (en->>'academic_session_id')::uuid, v_class, (en->>'section_id')::uuid, nullif(en->>'roll_no', '')::int);
  end if;

  perform private.audit(p_tenant_id, 'student.enrolled', 'student', v_student.id::text,
    jsonb_build_object('guardian_reused', v_reused, 'apaar_status', v_student.apaar_status), p_actor, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'student.enrolled',
    jsonb_build_object('student_id', v_student.id, 'admission_no', v_student.admission_no, 'guardian_id', v_guardian,
                       'academic_session_id', en->>'academic_session_id', 'section_id', en->>'section_id'),
    'student.enrolled:' || v_student.id::text);
  return jsonb_build_object('student', to_jsonb(v_student) - 'medical_notes', 'guardian_id', v_guardian, 'guardian_reused', v_reused);
end $$;

-- Link an existing guardian to another student (siblings) without creating a second guardian row.
create function public.sis_link_guardian(p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_guardian uuid; v_link uuid; v_has_primary boolean;
begin
  perform 1 from public.students where id = p_student_id and tenant_id = p_tenant_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;

  if nullif(coalesce(p_data->>'guardian_id', p_data->>'id'), '') is not null then
    select id into v_guardian from public.guardians where id = coalesce(p_data->>'guardian_id', p_data->>'id')::uuid and tenant_id = p_tenant_id;
  elsif nullif(p_data->>'phone', '') is not null then
    select id into v_guardian from public.guardians where tenant_id = p_tenant_id and phone = p_data->>'phone';
  end if;
  if v_guardian is null then
    if nullif(p_data->>'full_name', '') is null then raise exception 'guardian not found' using errcode = 'P0404'; end if;
    insert into public.guardians (tenant_id, full_name, phone, email) values (p_tenant_id, p_data->>'full_name', nullif(p_data->>'phone', ''), lower(nullif(p_data->>'email', '')))
    returning id into v_guardian;
  end if;

  select exists (select 1 from public.student_guardians where tenant_id = p_tenant_id and student_id = p_student_id and is_primary) into v_has_primary;
  if coalesce((p_data->>'is_primary')::boolean, false) and v_has_primary then
    update public.student_guardians set is_primary = false where tenant_id = p_tenant_id and student_id = p_student_id and is_primary;
    v_has_primary := false;
  end if;
  insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup, receives_alerts)
  values (p_tenant_id, p_student_id, v_guardian, coalesce(p_data->>'relationship', 'other'),
          coalesce((p_data->>'is_primary')::boolean, not v_has_primary), coalesce((p_data->>'can_pickup')::boolean, true), coalesce((p_data->>'receives_alerts')::boolean, true))
  returning id into v_link;
  perform private.audit(p_tenant_id, 'student.guardian_linked', 'student', p_student_id::text, jsonb_build_object('guardian_id', v_guardian), p_actor, 'staff');
  return jsonb_build_object('id', v_link, 'student_id', p_student_id, 'guardian_id', v_guardian);
end $$;

create function public.sis_update_student(p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_patch jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row public.students%rowtype; v_old public.students%rowtype;
begin
  select * into v_old from public.students where id = p_student_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  update public.students s set
    full_name = coalesce(p_patch->>'full_name', s.full_name),
    dob = case when p_patch ? 'dob' then nullif(p_patch->>'dob', '')::date else s.dob end,
    gender = case when p_patch ? 'gender' then p_patch->>'gender' else s.gender end,
    blood_group = case when p_patch ? 'blood_group' then p_patch->>'blood_group' else s.blood_group end,
    category = case when p_patch ? 'category' then p_patch->>'category' else s.category end,
    rte_beneficiary = coalesce((p_patch->>'rte_beneficiary')::boolean, s.rte_beneficiary),
    pen_number = case when p_patch ? 'pen_number' then nullif(p_patch->>'pen_number', '') else s.pen_number end,
    apaar_status = coalesce(p_patch->>'apaar_status', s.apaar_status),
    apaar_id = case when p_patch ? 'apaar_id' then nullif(p_patch->>'apaar_id', '') else s.apaar_id end,
    admission_date = case when p_patch ? 'admission_date' then nullif(p_patch->>'admission_date', '')::date else s.admission_date end,
    medical_notes = case when p_patch ? 'medical_notes' then p_patch->>'medical_notes' else s.medical_notes end,
    address_json = coalesce(p_patch->'address_json', s.address_json),
    status = coalesce((p_patch->>'status')::public.student_status, s.status),
    updated_at = now()
   where s.id = p_student_id and s.tenant_id = p_tenant_id returning * into v_row;
  -- A status that is not generated/verified can never keep an APAAR number.
  if v_row.apaar_status not in ('generated', 'verified') and v_row.apaar_id is not null then
    raise exception 'apaar_id requires apaar_status generated or verified' using errcode = '23514';
  end if;
  if v_row.apaar_status is distinct from v_old.apaar_status or v_row.pen_number is distinct from v_old.pen_number
     or v_row.medical_notes is distinct from v_old.medical_notes or v_row.status is distinct from v_old.status then
    perform private.audit(p_tenant_id, 'student.sensitive_updated', 'student', p_student_id::text,
      jsonb_build_object('apaar_status_from', v_old.apaar_status, 'apaar_status_to', v_row.apaar_status, 'status_from', v_old.status::text, 'status_to', v_row.status::text,
                         'pen_changed', v_row.pen_number is distinct from v_old.pen_number, 'medical_changed', v_row.medical_notes is distinct from v_old.medical_notes), p_actor, 'staff');
  end if;
  return to_jsonb(v_row);
end $$;

-- Move a student into a (new) session/section: promotion, detention, transfer.
create function public.sis_enroll_student(p_tenant_id uuid, p_actor uuid, p_student_id uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_class uuid; v_row jsonb; v_cname text; v_sname text;
begin
  select c.id, c.name, s.name into v_class, v_cname, v_sname
    from public.sections s join public.classes c on c.tenant_id = s.tenant_id and c.id = s.class_id
   where s.id = (p_data->>'section_id')::uuid and s.tenant_id = p_tenant_id;
  if v_class is null then raise exception 'section not found' using errcode = 'P0404'; end if;
  perform 1 from public.students where id = p_student_id and tenant_id = p_tenant_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, roll_no, enrollment_status)
  values (p_tenant_id, p_student_id, (p_data->>'academic_session_id')::uuid, v_class, (p_data->>'section_id')::uuid, nullif(p_data->>'roll_no', '')::int,
          coalesce(p_data->>'enrollment_status', 'enrolled'))
  on conflict (tenant_id, student_id, academic_session_id) do update
    set class_id = excluded.class_id, section_id = excluded.section_id, roll_no = coalesce(excluded.roll_no, student_enrollments.roll_no), enrollment_status = excluded.enrollment_status
  returning to_jsonb(student_enrollments.*) into v_row;
  update public.students set class_label = v_cname, section = v_sname, updated_at = now()
   where id = p_student_id and tenant_id = p_tenant_id
     and exists (select 1 from public.academic_sessions a where a.id = (p_data->>'academic_session_id')::uuid and a.tenant_id = p_tenant_id and a.is_active);
  perform private.audit(p_tenant_id, 'student.enrollment_changed', 'student', p_student_id::text, v_row - 'id', p_actor, 'staff');
  return v_row;
end $$;

create function public.sis_list_students(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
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
  select count(*) into v_total from public.students s
   where s.tenant_id = p_tenant_id and s.erased_at is null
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

create function public.sis_get_student(p_tenant_id uuid, p_student_id uuid, p_include_medical boolean)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select (case when p_include_medical then to_jsonb(s) else to_jsonb(s) - 'medical_notes' end)
         || jsonb_build_object(
              'enrollments', coalesce((select jsonb_agg(to_jsonb(e) - 'tenant_id') from public.student_enrollments e where e.tenant_id = s.tenant_id and e.student_id = s.id), '[]'::jsonb),
              'guardians', coalesce((select jsonb_agg(jsonb_build_object('guardian_id', g.id, 'full_name', g.full_name, 'phone', g.phone, 'email', g.email,
                                'relationship', sg.relationship, 'is_primary', sg.is_primary, 'can_pickup', sg.can_pickup, 'receives_alerts', sg.receives_alerts))
                               from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                              where sg.tenant_id = s.tenant_id and sg.student_id = s.id), '[]'::jsonb))
    from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.erased_at is null;
$$;

create function public.sis_student_for_user(p_tenant_id uuid, p_user_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select public.sis_get_student(p_tenant_id, s.id, true) from public.students s
   where s.tenant_id = p_tenant_id and s.user_id = p_user_id and s.erased_at is null limit 1;
$$;

create function public.sis_children_for_user(p_tenant_id uuid, p_user_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(public.sis_get_student(p_tenant_id, x.student_id, false) order by x.student_id), '[]'::jsonb)
    from (select distinct sg.student_id
            from public.guardians g
            join public.student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
           where g.tenant_id = p_tenant_id and g.user_id = p_user_id) x;
$$;

create function public.sis_list_guardians(p_tenant_id uuid, p_q text, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.guardians g where g.tenant_id = p_tenant_id and (nullif(btrim(p_q), '') is null or g.full_name ilike '%' || btrim(p_q) || '%' or g.phone = btrim(p_q))),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select g.id, g.full_name, g.phone, g.email, (g.user_id is not null) as has_login,
               (select count(*) from public.student_guardians sg where sg.tenant_id = g.tenant_id and sg.guardian_id = g.id) as children
          from public.guardians g
         where g.tenant_id = p_tenant_id and (nullif(btrim(p_q), '') is null or g.full_name ilike '%' || btrim(p_q) || '%' or g.phone = btrim(p_q))
         order by g.full_name limit greatest(least(p_limit, 200), 1) offset greatest(p_offset, 0)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Bulk import job ledger
-- ---------------------------------------------------------------------------
create function public.bulk_import_record(p_tenant_id uuid, p_actor uuid, p_entity text, p_status text, p_total integer, p_ok integer, p_failed integer, p_errors jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  insert into public.bulk_import_jobs (tenant_id, entity_type, status, total_rows, succeeded_rows, failed_rows, error_report_json, created_by, completed_at)
  values (p_tenant_id, p_entity, p_status, p_total, p_ok, p_failed, coalesce(p_errors, '[]'::jsonb), p_actor,
          case when p_status in ('completed', 'failed') then now() end)
  returning to_jsonb(bulk_import_jobs.*) into v_row;
  perform private.audit(p_tenant_id, 'bulk_import.' || p_status, 'bulk_import_job', v_row->>'id',
    jsonb_build_object('entity_type', p_entity, 'total', p_total, 'succeeded', p_ok, 'failed', p_failed), p_actor, 'staff');
  return v_row;
end $$;

create function public.bulk_import_get(p_tenant_id uuid, p_job_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(j) from public.bulk_import_jobs j where j.tenant_id = p_tenant_id and j.id = p_job_id;
$$;

create function public.bulk_import_list(p_tenant_id uuid, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.bulk_import_jobs where tenant_id = p_tenant_id),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select id, entity_type, status, total_rows, succeeded_rows, failed_rows, created_by, created_at, completed_at
          from public.bulk_import_jobs where tenant_id = p_tenant_id order by created_at desc
         limit greatest(least(p_limit, 200), 1) offset greatest(p_offset, 0)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.sis_create_student(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sis_link_guardian(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sis_update_student(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sis_enroll_student(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.sis_list_students(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.sis_get_student(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.sis_student_for_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.sis_children_for_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.sis_list_guardians(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.bulk_import_record(uuid, uuid, text, text, integer, integer, integer, jsonb) from public, anon, authenticated;
revoke all on function public.bulk_import_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bulk_import_list(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.sis_create_student(uuid, uuid, jsonb) to service_role;
grant execute on function public.sis_link_guardian(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.sis_update_student(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.sis_enroll_student(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.sis_list_students(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.sis_get_student(uuid, uuid, boolean) to service_role;
grant execute on function public.sis_student_for_user(uuid, uuid) to service_role;
grant execute on function public.sis_children_for_user(uuid, uuid) to service_role;
grant execute on function public.sis_list_guardians(uuid, text, integer, integer) to service_role;
grant execute on function public.bulk_import_record(uuid, uuid, text, text, integer, integer, integer, jsonb) to service_role;
grant execute on function public.bulk_import_get(uuid, uuid) to service_role;
grant execute on function public.bulk_import_list(uuid, integer, integer) to service_role;
