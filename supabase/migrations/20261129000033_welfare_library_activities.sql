-- DronaIQ Phase 4 Backend / 20261129000033
-- Human-in-the-Loop Student Welfare, Library Management & Co-Curricular Activities:
--   A. Student Welfare, Infirmary, Discipline & Scholarships
--   B. Library Management (Catalogue, Circulation, Reservations & Fines)
--   C. Co-Curriculars (Houses, Clubs, Events & Participation)
--
-- Security & Multi-Tenancy Invariants:
--  * Every table has tenant_id uuid not null references public.tenants(id) on delete cascade
--    and composite indexes leading with (tenant_id, ...).
--  * Composite foreign keys scope cross-table links to the same tenant_id.
--  * Both ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every new table.
--  * Clients (authenticated) are strictly SELECT-only; all writes go through service_role.
--  * auth.uid() is always wrapped as (select auth.uid()) inside RLS policies.
--  * SECURITY DEFINER RPCs pin SET search_path = '' and grant execute strictly to service_role.

-- ===========================================================================
-- A. Student Welfare, Infirmary, Discipline & Scholarships
-- ===========================================================================

create table public.student_health_profiles (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  student_id              uuid not null,
  blood_group             text not null default 'unknown' check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  allergies_text          text,
  chronic_conditions_text text,
  emergency_contact_name  text,
  emergency_contact_phone text,
  doctor_name             text,
  doctor_phone            text,
  last_checkup_on         date,
  height_cm               numeric(5,1) check (height_cm is null or height_cm > 0),
  weight_kg               numeric(5,1) check (weight_kg is null or weight_kg > 0),
  updated_by              uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint student_health_profiles_unique unique (tenant_id, student_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);

create index student_health_profiles_tenant_idx
  on public.student_health_profiles (tenant_id, student_id);

alter table public.student_health_profiles enable row level security;
alter table public.student_health_profiles force  row level security;

revoke all on public.student_health_profiles from public, anon, authenticated, service_role;
grant select on public.student_health_profiles to authenticated;
grant select, insert, update, delete on public.student_health_profiles to service_role;

-- Sensitive minor medical data: ONLY principal, admin_staff, and linked parent may read.
create policy student_health_profiles_select_office on public.student_health_profiles
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy student_health_profiles_select_parent on public.student_health_profiles
  for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));

-- ---------------------------------------------------------------------------

create table public.infirmary_visits (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  academic_session_id     uuid not null,
  student_id              uuid not null,
  visited_at              timestamptz not null default now(),
  chief_complaint         text not null,
  temperature_c           numeric(4,1) check (temperature_c is null or (temperature_c >= 30.0 and temperature_c <= 45.0)),
  treatment_given         text,
  medication_administered text,
  outcome                 text not null check (outcome in ('returned_to_class', 'rested_in_infirmary', 'sent_home_with_guardian', 'referred_to_hospital')),
  parent_notified         boolean not null default false,
  parent_notified_at      timestamptz,
  recorded_by             uuid not null,
  created_at              timestamptz not null default now(),
  constraint infirmary_visits_complaint_not_blank check (length(btrim(chief_complaint)) > 0),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade
);

create index infirmary_visits_tenant_student_idx
  on public.infirmary_visits (tenant_id, student_id, visited_at desc);

alter table public.infirmary_visits enable row level security;
alter table public.infirmary_visits force  row level security;

revoke all on public.infirmary_visits from public, anon, authenticated, service_role;
grant select on public.infirmary_visits to authenticated;
grant select, insert, update, delete on public.infirmary_visits to service_role;

create policy infirmary_visits_select_office on public.infirmary_visits
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy infirmary_visits_select_parent on public.infirmary_visits
  for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));

-- ---------------------------------------------------------------------------

create table public.student_discipline_records (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id) on delete cascade,
  academic_session_id    uuid not null,
  student_id             uuid not null,
  incident_date          date not null,
  category               text not null check (category in ('merit_commendation', 'attendance_warning', 'uniform_conduct', 'bullying', 'property_damage', 'academic_integrity', 'other')),
  severity               text not null check (severity in ('positive', 'minor', 'moderate', 'serious')),
  description            text not null,
  action_taken           text,
  status                 text not null default 'logged' check (status in ('logged', 'under_principal_review', 'resolved', 'dismissed')),
  is_shared_with_parent  boolean not null default false,
  reported_by            uuid not null,
  reviewed_by            uuid,
  reviewed_at            timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint student_discipline_desc_not_blank check (length(btrim(description)) > 0),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade
);

create index student_discipline_tenant_student_idx
  on public.student_discipline_records (tenant_id, student_id, incident_date desc);

alter table public.student_discipline_records enable row level security;
alter table public.student_discipline_records force  row level security;

revoke all on public.student_discipline_records from public, anon, authenticated, service_role;
grant select on public.student_discipline_records to authenticated;
grant select, insert, update, delete on public.student_discipline_records to service_role;

create policy student_discipline_select_office on public.student_discipline_records
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy student_discipline_select_reporter on public.student_discipline_records
  for select to authenticated
  using (
    private.member_role_in(tenant_id, array['teacher'])
    and reported_by = (select auth.uid())
  );

create policy student_discipline_select_parent on public.student_discipline_records
  for select to authenticated
  using (
    is_shared_with_parent = true
    and private.is_guardian_of(tenant_id, student_id)
  );

-- ---------------------------------------------------------------------------

create table public.student_scholarships (
  id                         uuid primary key default gen_random_uuid(),
  tenant_id                  uuid not null references public.tenants(id) on delete cascade,
  academic_session_id        uuid not null,
  student_id                 uuid not null,
  scheme_name                text not null,
  scholarship_type           text not null check (scholarship_type in ('merit', 'need_based', 'sports', 'sibling', 'government', 'staff_ward')),
  amount_paise               bigint not null check (amount_paise > 0),
  supporting_doc_storage_key text check (supporting_doc_storage_key is null or (supporting_doc_storage_key !~* '^(https?://|data:|/)' and supporting_doc_storage_key !~ '\.\.')),
  status                     text not null default 'applied' check (status in ('applied', 'approved', 'rejected', 'revoked')),
  requested_by               uuid not null,
  approved_by                uuid,
  decision_note              text,
  decided_at                 timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint student_scholarships_scheme_not_blank check (length(btrim(scheme_name)) > 0),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade
);

create index student_scholarships_tenant_status_idx
  on public.student_scholarships (tenant_id, academic_session_id, status, student_id);

alter table public.student_scholarships enable row level security;
alter table public.student_scholarships force  row level security;

revoke all on public.student_scholarships from public, anon, authenticated, service_role;
grant select on public.student_scholarships to authenticated;
grant select, insert, update, delete on public.student_scholarships to service_role;

create policy student_scholarships_select_office on public.student_scholarships
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create policy student_scholarships_select_parent on public.student_scholarships
  for select to authenticated
  using (private.is_guardian_of(tenant_id, student_id));

-- ===========================================================================
-- B. Library Management (Catalogue, Circulation, Reservations & Fines)
-- ===========================================================================

create table public.library_books (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  isbn                text,
  accession_prefix    text,
  title               text not null,
  author              text not null,
  publisher           text,
  category            text not null check (category in ('textbook', 'fiction', 'non_fiction', 'reference', 'science', 'periodicals', 'digital')),
  language            text not null default 'en',
  shelf_location      text,
  total_copies        integer not null default 1 check (total_copies >= 0),
  available_copies    integer not null default 1 check (available_copies >= 0 and available_copies <= total_copies),
  is_reference_only   boolean not null default false,
  digital_storage_key text check (digital_storage_key is null or (digital_storage_key !~* '^(https?://|data:|/)' and digital_storage_key !~ '\.\.')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint library_books_title_not_blank check (length(btrim(title)) > 0),
  constraint library_books_author_not_blank check (length(btrim(author)) > 0),
  constraint library_books_tenant_id_id unique (tenant_id, id)
);

create index library_books_tenant_category_idx
  on public.library_books (tenant_id, category, title);

alter table public.library_books enable row level security;
alter table public.library_books force  row level security;

revoke all on public.library_books from public, anon, authenticated, service_role;
grant select on public.library_books to authenticated;
grant select, insert, update, delete on public.library_books to service_role;

-- OPAC searchable by all authenticated tenant members
create policy library_books_select_member on public.library_books
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.library_loans (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  book_id            uuid not null,
  borrower_type      text not null check (borrower_type in ('student', 'staff')),
  student_id         uuid,
  staff_id           uuid,
  accession_no       text not null,
  issued_on          date not null default current_date,
  due_on             date not null,
  returned_on        date,
  status             text not null default 'issued' check (status in ('issued', 'returned', 'lost', 'damaged')),
  fine_paise         bigint not null default 0 check (fine_paise >= 0),
  fine_status        text not null default 'none' check (fine_status in ('none', 'pending', 'paid', 'waived')),
  fine_waived_by     uuid,
  fine_waiver_reason text,
  issued_by          uuid not null,
  returned_to        uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint library_loans_accession_not_blank check (length(btrim(accession_no)) > 0),
  constraint library_loans_due_after_issue check (due_on >= issued_on),
  constraint library_loans_borrower_xor check (
    (borrower_type = 'student' and student_id is not null and staff_id is null)
    or (borrower_type = 'staff' and staff_id is not null and student_id is null)
  ),
  foreign key (tenant_id, book_id)    references public.library_books (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)   references public.staff_profiles (tenant_id, id) on delete cascade
);

create index library_loans_tenant_status_idx
  on public.library_loans (tenant_id, status, due_on);
create unique index library_loans_active_accession_unique
  on public.library_loans (tenant_id, accession_no) where status = 'issued';

alter table public.library_loans enable row level security;
alter table public.library_loans force  row level security;

revoke all on public.library_loans from public, anon, authenticated, service_role;
grant select on public.library_loans to authenticated;
grant select, insert, update, delete on public.library_loans to service_role;

create policy library_loans_select_office on public.library_loans
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff', 'accountant']));

create policy library_loans_select_staff on public.library_loans
  for select to authenticated
  using (staff_id is not null and private.is_own_staff(tenant_id, staff_id));

create policy library_loans_select_parent on public.library_loans
  for select to authenticated
  using (student_id is not null and private.is_guardian_of(tenant_id, student_id));

create policy library_loans_select_student on public.library_loans
  for select to authenticated
  using (
    student_id is not null
    and private.member_role_in(tenant_id, array['student'])
    and exists (
      select 1 from public.students s
       where s.tenant_id = library_loans.tenant_id
         and s.id = library_loans.student_id
         and s.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------

create table public.library_reservations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  book_id       uuid not null,
  borrower_type text not null check (borrower_type in ('student', 'staff')),
  student_id    uuid,
  staff_id      uuid,
  status        text not null default 'queued' check (status in ('queued', 'ready_for_pickup', 'fulfilled', 'cancelled', 'expired')),
  reserved_at   timestamptz not null default now(),
  expires_on    date,
  created_at    timestamptz not null default now(),
  constraint library_reservations_borrower_xor check (
    (borrower_type = 'student' and student_id is not null and staff_id is null)
    or (borrower_type = 'staff' and staff_id is not null and student_id is null)
  ),
  foreign key (tenant_id, book_id)    references public.library_books (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)   references public.staff_profiles (tenant_id, id) on delete cascade
);

create index library_reservations_tenant_book_idx
  on public.library_reservations (tenant_id, book_id, status, reserved_at);

alter table public.library_reservations enable row level security;
alter table public.library_reservations force  row level security;

revoke all on public.library_reservations from public, anon, authenticated, service_role;
grant select on public.library_reservations to authenticated;
grant select, insert, update, delete on public.library_reservations to service_role;

create policy library_reservations_select_office on public.library_reservations
  for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']));

create policy library_reservations_select_staff on public.library_reservations
  for select to authenticated
  using (staff_id is not null and private.is_own_staff(tenant_id, staff_id));

create policy library_reservations_select_parent on public.library_reservations
  for select to authenticated
  using (student_id is not null and private.is_guardian_of(tenant_id, student_id));

create policy library_reservations_select_student on public.library_reservations
  for select to authenticated
  using (
    student_id is not null
    and private.member_role_in(tenant_id, array['student'])
    and exists (
      select 1 from public.students s
       where s.tenant_id = library_reservations.tenant_id
         and s.id = library_reservations.student_id
         and s.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Atomic Library Issue & Return RPCs
-- ---------------------------------------------------------------------------

create function public.issue_library_book(
  p_tenant_id        uuid,
  p_book_id          uuid,
  p_borrower_type    text,
  p_student_id       uuid,
  p_staff_id         uuid,
  p_accession_no     text,
  p_due_on           date,
  p_max_active_loans integer,
  p_issued_by        uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book         record;
  v_active_count integer;
  v_limit        integer;
  v_loan_id      uuid;
begin
  if p_borrower_type not in ('student', 'staff') then
    raise exception 'Invalid borrower_type' using errcode = '22023';
  end if;

  if (p_borrower_type = 'student' and (p_student_id is null or p_staff_id is not null))
     or (p_borrower_type = 'staff' and (p_staff_id is null or p_student_id is not null)) then
    raise exception 'Borrower reference mismatch' using errcode = '22023';
  end if;

  select *
    into v_book
    from public.library_books
   where tenant_id = p_tenant_id
     and id = p_book_id
     for update;

  if not found then
    raise exception 'Book not found' using errcode = 'P0404';
  end if;

  if v_book.is_reference_only then
    raise exception 'Reference-only books cannot be issued' using errcode = 'P0409';
  end if;

  if v_book.available_copies <= 0 then
    raise exception 'No available copies of this book' using errcode = 'P0409';
  end if;

  v_limit := coalesce(p_max_active_loans, case when p_borrower_type = 'student' then 3 else 5 end);

  if p_borrower_type = 'student' then
    select count(*)
      into v_active_count
      from public.library_loans
     where tenant_id = p_tenant_id
       and student_id = p_student_id
       and status = 'issued';
  else
    select count(*)
      into v_active_count
      from public.library_loans
     where tenant_id = p_tenant_id
       and staff_id = p_staff_id
       and status = 'issued';
  end if;

  if v_active_count >= v_limit then
    raise exception 'Borrower has reached maximum active loan limit (%)', v_limit using errcode = 'P0409';
  end if;

  update public.library_books
     set available_copies = available_copies - 1,
         updated_at       = now()
   where tenant_id = p_tenant_id
     and id = p_book_id;

  insert into public.library_loans (
    tenant_id, book_id, borrower_type, student_id, staff_id,
    accession_no, issued_on, due_on, status, issued_by
  ) values (
    p_tenant_id, p_book_id, p_borrower_type, p_student_id, p_staff_id,
    p_accession_no, current_date, p_due_on, 'issued', p_issued_by
  ) returning id into v_loan_id;

  insert into public.dpdp_audit_logs (
    tenant_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_tenant_id, p_issued_by, 'library.book.issued', 'library_loans', v_loan_id::text,
    jsonb_build_object('book_id', p_book_id, 'borrower_type', p_borrower_type, 'accession_no', p_accession_no)
  );

  return jsonb_build_object(
    'loan_id', v_loan_id,
    'book_id', p_book_id,
    'accession_no', p_accession_no,
    'due_on', p_due_on,
    'status', 'issued'
  );
end;
$$;
revoke all on function public.issue_library_book(uuid, uuid, text, uuid, uuid, text, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.issue_library_book(uuid, uuid, text, uuid, uuid, text, date, integer, uuid) to service_role;

-- ---------------------------------------------------------------------------

create function public.return_library_book(
  p_tenant_id          uuid,
  p_loan_id            uuid,
  p_return_status      text,
  p_return_date        date,
  p_fine_per_day_paise bigint,
  p_grace_days         integer,
  p_max_fine_paise     bigint,
  p_returned_to        uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan         record;
  v_ret_date     date := coalesce(p_return_date, current_date);
  v_overdue_days integer;
  v_fine_paise   bigint := 0;
  v_fine_status  text := 'none';
begin
  if p_return_status not in ('returned', 'lost', 'damaged') then
    raise exception 'Invalid return status: %', p_return_status using errcode = '22023';
  end if;

  select *
    into v_loan
    from public.library_loans
   where tenant_id = p_tenant_id
     and id = p_loan_id
     for update;

  if not found then
    raise exception 'Library loan not found' using errcode = 'P0404';
  end if;

  if v_loan.status <> 'issued' then
    raise exception 'Loan is already closed with status %', v_loan.status using errcode = 'P0409';
  end if;

  perform 1
    from public.library_books
   where tenant_id = p_tenant_id
     and id = v_loan.book_id
     for update;

  v_overdue_days := greatest(0, (v_ret_date - v_loan.due_on) - greatest(0, coalesce(p_grace_days, 0)));
  v_fine_paise := v_overdue_days * greatest(0, coalesce(p_fine_per_day_paise, 0));
  if p_max_fine_paise is not null and p_max_fine_paise >= 0 then
    v_fine_paise := least(v_fine_paise, p_max_fine_paise);
  end if;

  if v_fine_paise > 0 then
    v_fine_status := 'pending';
  end if;

  update public.library_loans
     set status      = p_return_status,
         returned_on = v_ret_date,
         fine_paise  = v_fine_paise,
         fine_status = v_fine_status,
         returned_to = p_returned_to,
         updated_at  = now()
   where tenant_id = p_tenant_id
     and id = p_loan_id;

  if p_return_status = 'returned' then
    update public.library_books
       set available_copies = least(total_copies, available_copies + 1),
           updated_at       = now()
     where tenant_id = p_tenant_id
       and id = v_loan.book_id;
  end if;

  insert into public.dpdp_audit_logs (
    tenant_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_tenant_id, p_returned_to, 'library.book.returned', 'library_loans', p_loan_id::text,
    jsonb_build_object('return_status', p_return_status, 'fine_paise', v_fine_paise, 'fine_status', v_fine_status)
  );

  return jsonb_build_object(
    'loan_id', p_loan_id,
    'status', p_return_status,
    'returned_on', v_ret_date,
    'fine_paise', v_fine_paise,
    'fine_status', v_fine_status
  );
end;
$$;
revoke all on function public.return_library_book(uuid, uuid, text, date, bigint, integer, bigint, uuid) from public, anon, authenticated;
grant execute on function public.return_library_book(uuid, uuid, text, date, bigint, integer, bigint, uuid) to service_role;

-- ===========================================================================
-- C. Co-Curriculars: Houses, Clubs, Events & Participation
-- ===========================================================================

create table public.school_houses (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  name                  text not null,
  color_hex             text not null check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  motto                 text,
  house_master_staff_id uuid,
  created_at            timestamptz not null default now(),
  constraint school_houses_name_not_blank check (length(btrim(name)) > 0),
  constraint school_houses_tenant_id_id unique (tenant_id, id),
  constraint school_houses_name_unique unique (tenant_id, name),
  foreign key (tenant_id, house_master_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index school_houses_tenant_idx on public.school_houses (tenant_id, name);

alter table public.school_houses enable row level security;
alter table public.school_houses force  row level security;

revoke all on public.school_houses from public, anon, authenticated, service_role;
grant select on public.school_houses to authenticated;
grant select, insert, update, delete on public.school_houses to service_role;

create policy school_houses_select_member on public.school_houses
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.house_memberships (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  house_id            uuid not null,
  student_id          uuid not null,
  role                text not null default 'member' check (role in ('member', 'prefect', 'vice_captain', 'captain')),
  assigned_at         timestamptz not null default now(),
  constraint house_memberships_session_student_unique unique (tenant_id, academic_session_id, student_id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, house_id)            references public.school_houses (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete cascade
);

create index house_memberships_tenant_house_idx
  on public.house_memberships (tenant_id, academic_session_id, house_id);

alter table public.house_memberships enable row level security;
alter table public.house_memberships force  row level security;

revoke all on public.house_memberships from public, anon, authenticated, service_role;
grant select on public.house_memberships to authenticated;
grant select, insert, update, delete on public.house_memberships to service_role;

create policy house_memberships_select_member on public.house_memberships
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.school_clubs (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants(id) on delete cascade,
  name                     text not null,
  category                 text not null check (category in ('sports', 'arts', 'stem', 'debate', 'music', 'community', 'other')),
  faculty_advisor_staff_id uuid,
  max_members              integer check (max_members is null or max_members > 0),
  is_active                boolean not null default true,
  created_at               timestamptz not null default now(),
  constraint school_clubs_name_not_blank check (length(btrim(name)) > 0),
  constraint school_clubs_tenant_id_id unique (tenant_id, id),
  constraint school_clubs_name_unique unique (tenant_id, name),
  foreign key (tenant_id, faculty_advisor_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index school_clubs_tenant_idx on public.school_clubs (tenant_id, is_active, category);

alter table public.school_clubs enable row level security;
alter table public.school_clubs force  row level security;

revoke all on public.school_clubs from public, anon, authenticated, service_role;
grant select on public.school_clubs to authenticated;
grant select, insert, update, delete on public.school_clubs to service_role;

create policy school_clubs_select_member on public.school_clubs
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.school_events (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  academic_session_id  uuid not null,
  title                text not null,
  event_type           text not null check (event_type in ('sports_day', 'annual_function', 'competition', 'exhibition', 'club_activity', 'inter_school')),
  starts_on            date not null,
  ends_on              date not null,
  venue                text,
  status               text not null default 'planned' check (status in ('planned', 'registration_open', 'completed', 'cancelled')),
  coordinator_staff_id uuid,
  created_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint school_events_title_not_blank check (length(btrim(title)) > 0),
  constraint school_events_dates_order check (ends_on >= starts_on),
  constraint school_events_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, academic_session_id)  references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, coordinator_staff_id) references public.staff_profiles (tenant_id, id) on delete set null
);

create index school_events_tenant_session_idx
  on public.school_events (tenant_id, academic_session_id, starts_on desc);

alter table public.school_events enable row level security;
alter table public.school_events force  row level security;

revoke all on public.school_events from public, anon, authenticated, service_role;
grant select on public.school_events to authenticated;
grant select, insert, update, delete on public.school_events to service_role;

create policy school_events_select_member on public.school_events
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.house_points_ledger (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  house_id            uuid not null,
  student_id          uuid,
  event_id            uuid,
  points              integer not null check (points <> 0),
  reason              text not null,
  awarded_by          uuid not null,
  awarded_at          timestamptz not null default now(),
  constraint house_points_reason_not_blank check (length(btrim(reason)) > 0),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, house_id)            references public.school_houses (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)          references public.students (tenant_id, id) on delete set null,
  foreign key (tenant_id, event_id)            references public.school_events (tenant_id, id) on delete set null
);

create index house_points_ledger_tenant_house_idx
  on public.house_points_ledger (tenant_id, academic_session_id, house_id, awarded_at desc);

alter table public.house_points_ledger enable row level security;
alter table public.house_points_ledger force  row level security;

revoke all on public.house_points_ledger from public, anon, authenticated, service_role;
grant select on public.house_points_ledger to authenticated;
grant select, insert, update, delete on public.house_points_ledger to service_role;

create policy house_points_ledger_select_member on public.house_points_ledger
  for select to authenticated
  using (private.is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------

create table public.event_participations (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  event_id         uuid not null,
  student_id       uuid not null,
  house_id         uuid,
  club_id          uuid,
  role_or_category text,
  position_awarded text check (position_awarded is null or position_awarded in ('participant', 'first', 'second', 'third', 'special_mention')),
  remarks          text,
  recorded_by      uuid,
  created_at       timestamptz not null default now(),
  constraint event_participations_unique unique (tenant_id, event_id, student_id),
  foreign key (tenant_id, event_id)   references public.school_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, house_id)   references public.school_houses (tenant_id, id) on delete set null,
  foreign key (tenant_id, club_id)    references public.school_clubs (tenant_id, id) on delete set null
);

create index event_participations_tenant_event_idx
  on public.event_participations (tenant_id, event_id, student_id);

alter table public.event_participations enable row level security;
alter table public.event_participations force  row level security;

revoke all on public.event_participations from public, anon, authenticated, service_role;
grant select on public.event_participations to authenticated;
grant select, insert, update, delete on public.event_participations to service_role;

create policy event_participations_select_member on public.event_participations
  for select to authenticated
  using (private.is_tenant_member(tenant_id));
