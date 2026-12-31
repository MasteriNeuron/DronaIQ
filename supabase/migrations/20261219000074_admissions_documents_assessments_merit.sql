-- DronaIQ Module 2 / 074 — Document checklists (files live in Module 25), entrance tests / interviews / assessments,
-- configurable eligibility and merit lists.
--
-- Module 2 stores only an OPAQUE document reference (a Module 25 document id) and the verification outcome. It never stores a
-- file, a path or a link: the document port (lib/modules/admissions-pipeline/ports.ts) fails closed until Module 25 is installed.

-- ---------------------------------------------------------------------------
-- Document checklist
-- ---------------------------------------------------------------------------
create table public.admission_document_requirements (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  doc_key    text not null,
  label      text not null,
  mandatory  boolean not null default true,
  class_id   uuid,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  constraint admission_document_requirements_unique unique (tenant_id, doc_key),
  constraint admission_document_requirements_tenant_id_id unique (tenant_id, id),
  constraint admission_document_requirements_key check (doc_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  constraint admission_document_requirements_label check (length(btrim(label)) between 1 and 100),
  -- a government identifier is never a requirement
  constraint admission_document_requirements_no_gov_id check (doc_key !~ '(aadhaar|aadhar|uidai|^uid$)'),
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete cascade
);

create table public.admission_application_documents (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  requirement_id uuid not null,
  status         text not null default 'pending',
  document_ref   uuid,
  uploaded_by    uuid,
  uploaded_at    timestamptz,
  verified_by    uuid,
  verified_at    timestamptz,
  reject_reason  text,
  waived_by      uuid,
  waive_reason   text,
  updated_at     timestamptz not null default now(),
  constraint admission_application_documents_unique unique (tenant_id, application_id, requirement_id),
  constraint admission_application_documents_status check (status in ('pending', 'uploaded', 'verified', 'rejected', 'waived')),
  constraint admission_application_documents_ref check (status not in ('uploaded', 'verified') or document_ref is not null),
  constraint admission_application_documents_verified check ((status = 'verified') = (verified_at is not null)),
  constraint admission_application_documents_reasons check (coalesce(length(reject_reason), 0) <= 300 and coalesce(length(waive_reason), 0) <= 300),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade,
  foreign key (tenant_id, requirement_id) references public.admission_document_requirements (tenant_id, id) on delete restrict
);
create index admission_application_documents_status_idx on public.admission_application_documents (tenant_id, status, updated_at desc);

-- ---------------------------------------------------------------------------
-- Entrance tests, interviews, assessments
-- ---------------------------------------------------------------------------
create table public.admission_assessments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  class_id            uuid,
  kind                text not null,
  name                text not null,
  max_marks           numeric(6, 2) not null,
  pass_marks          numeric(6, 2),
  is_active           boolean not null default true,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  constraint admission_assessments_tenant_id_id unique (tenant_id, id),
  constraint admission_assessments_name_unique unique (tenant_id, academic_session_id, name),
  constraint admission_assessments_kind check (kind in ('entrance_test', 'interview', 'assessment')),
  constraint admission_assessments_name check (length(btrim(name)) between 1 and 100),
  constraint admission_assessments_marks check (max_marks > 0 and (pass_marks is null or pass_marks between 0 and max_marks)),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete cascade
);

create table public.admission_assessment_bookings (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  assessment_id  uuid not null,
  application_id uuid not null,
  scheduled_at   timestamptz not null,
  venue          text,
  panel_user_id  uuid,
  status         text not null default 'scheduled',
  marks          numeric(6, 2),
  remarks        text,
  scored_by      uuid,
  scored_at      timestamptz,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint admission_assessment_bookings_tenant_id_id unique (tenant_id, id),
  constraint admission_assessment_bookings_status check (status in ('scheduled', 'completed', 'absent', 'cancelled')),
  constraint admission_assessment_bookings_scored check ((status = 'completed') = (marks is not null and scored_by is not null and scored_at is not null)),
  constraint admission_assessment_bookings_text check (coalesce(length(venue), 0) <= 120 and coalesce(length(remarks), 0) <= 500),
  foreign key (tenant_id, assessment_id) references public.admission_assessments (tenant_id, id) on delete cascade,
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
-- one live booking per (assessment, application)
create unique index admission_assessment_bookings_live on public.admission_assessment_bookings (tenant_id, assessment_id, application_id) where status in ('scheduled', 'completed');
create index admission_assessment_bookings_when_idx on public.admission_assessment_bookings (tenant_id, scheduled_at) where status = 'scheduled';

create table public.admission_score_log (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  booking_id uuid not null,
  old_marks  numeric(6, 2),
  new_marks  numeric(6, 2),
  reason     text,
  actor_id   uuid,
  created_at timestamptz not null default now(),
  constraint admission_score_log_reason check (reason is null or length(reason) <= 300),
  foreign key (tenant_id, booking_id) references public.admission_assessment_bookings (tenant_id, id) on delete cascade
);
create index admission_score_log_booking_idx on public.admission_score_log (tenant_id, booking_id, created_at);
create trigger admission_score_log_append_only before update or delete on public.admission_score_log for each row execute function private.append_only();

-- ---------------------------------------------------------------------------
-- Merit policies and lists
-- ---------------------------------------------------------------------------
create table public.admission_merit_policies (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  class_id            uuid not null,
  version             integer not null,
  status              text not null default 'draft',
  criteria            jsonb not null,
  created_by          uuid,
  published_by        uuid,
  published_at        timestamptz,
  created_at          timestamptz not null default now(),
  constraint admission_merit_policies_unique unique (tenant_id, academic_session_id, class_id, version),
  constraint admission_merit_policies_tenant_id_id unique (tenant_id, id),
  constraint admission_merit_policies_status check (status in ('draft', 'published', 'retired')),
  constraint admission_merit_policies_published check (status = 'draft' or (published_by is not null and published_at is not null)),
  constraint admission_merit_policies_maker_checker check (published_by is null or created_by is null or published_by <> created_by),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete cascade
);
create unique index admission_merit_policies_one_published on public.admission_merit_policies (tenant_id, academic_session_id, class_id) where status = 'published';

create table public.admission_merit_lists (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  policy_id    uuid not null,
  list_version integer not null,
  status       text not null default 'draft',
  generated_by uuid,
  generated_at timestamptz not null default now(),
  published_by uuid,
  published_at timestamptz,
  constraint admission_merit_lists_unique unique (tenant_id, policy_id, list_version),
  constraint admission_merit_lists_tenant_id_id unique (tenant_id, id),
  constraint admission_merit_lists_status check (status in ('draft', 'published', 'superseded')),
  constraint admission_merit_lists_published check (status = 'draft' or (published_by is not null and published_at is not null) or status = 'superseded'),
  constraint admission_merit_lists_maker_checker check (published_by is null or generated_by is null or published_by <> generated_by),
  foreign key (tenant_id, policy_id) references public.admission_merit_policies (tenant_id, id) on delete cascade
);
create unique index admission_merit_lists_one_published on public.admission_merit_lists (tenant_id, policy_id) where status = 'published';

create table public.admission_merit_entries (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  list_id        uuid not null,
  application_id uuid not null,
  rank           integer,
  score          numeric(7, 3) not null default 0,
  eligible       boolean not null,
  reasons        jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now(),
  constraint admission_merit_entries_unique unique (tenant_id, list_id, application_id),
  constraint admission_merit_entries_rank check ((eligible and rank is not null and rank >= 1) or (not eligible and rank is null)),
  foreign key (tenant_id, list_id) references public.admission_merit_lists (tenant_id, id) on delete cascade,
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create index admission_merit_entries_rank_idx on public.admission_merit_entries (tenant_id, list_id, rank);
-- entries are frozen once their list leaves draft
create function private.adm_merit_entry_frozen() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.admission_merit_lists l where l.tenant_id = old.tenant_id and l.id = old.list_id and l.status <> 'draft') then
    raise exception 'a published merit list is frozen' using errcode = 'P0409';
  end if;
  return coalesce(new, old);
end $$;
create trigger admission_merit_entries_frozen before update or delete on public.admission_merit_entries for each row execute function private.adm_merit_entry_frozen();

-- ---------------------------------------------------------------------------
-- Documents RPCs
-- ---------------------------------------------------------------------------
create function public.admission_doc_requirement_save(p_tenant uuid, p_actor uuid, p_key text, p_label text, p_mandatory boolean, p_class uuid default null, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  insert into public.admission_document_requirements (tenant_id, doc_key, label, mandatory, class_id, is_active) values (p_tenant, p_key, btrim(p_label), coalesce(p_mandatory, true), p_class, coalesce(p_active, true))
    on conflict (tenant_id, doc_key) do update set label = excluded.label, mandatory = excluded.mandatory, class_id = excluded.class_id, is_active = excluded.is_active returning id into v;
  return v;
end $$;

-- Build (or top up) one application's checklist from the active requirements for its class. Idempotent.
create function public.admission_docs_generate(p_tenant uuid, p_actor uuid, p_app uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; n integer;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  insert into public.admission_application_documents (tenant_id, application_id, requirement_id)
    select p_tenant, a.id, r.id from public.admission_document_requirements r where r.tenant_id = p_tenant and r.is_active and (r.class_id is null or r.class_id = a.target_class_id)
    on conflict (tenant_id, application_id, requirement_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Attach a Module 25 document reference. The reference is opaque here; Module 25 owns the file and its access rules.
create function public.admission_doc_attach(p_tenant uuid, p_actor uuid, p_app uuid, p_requirement uuid, p_document_ref uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.admission_application_documents%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into d from public.admission_application_documents x where x.tenant_id = p_tenant and x.application_id = p_app and x.requirement_id = p_requirement for update;
  if not found then raise exception 'document slot not found' using errcode = 'P0404'; end if;
  if d.status in ('verified', 'waived') then raise exception 'this document is already % ', d.status using errcode = 'P0409'; end if;
  update public.admission_application_documents x set status = 'uploaded', document_ref = p_document_ref, uploaded_by = p_actor, uploaded_at = now(), reject_reason = null, updated_at = now() where x.id = d.id;
  return 'uploaded';
end $$;

-- Verification needs a different person from the uploader.
create function public.admission_doc_verify(p_tenant uuid, p_actor uuid, p_app uuid, p_requirement uuid, p_accept boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.admission_application_documents%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into d from public.admission_application_documents x where x.tenant_id = p_tenant and x.application_id = p_app and x.requirement_id = p_requirement for update;
  if not found then raise exception 'document slot not found' using errcode = 'P0404'; end if;
  if d.status = 'verified' and coalesce(p_accept, false) then return 'verified'; end if;
  if d.status <> 'uploaded' then raise exception 'only an uploaded document can be reviewed (status is %)', d.status using errcode = 'P0409'; end if;
  if d.uploaded_by is not null and d.uploaded_by = p_actor then raise exception 'a document must be verified by someone other than the person who uploaded it' using errcode = 'P0403'; end if;
  if coalesce(p_accept, false) then
    update public.admission_application_documents x set status = 'verified', verified_by = p_actor, verified_at = now(), reject_reason = null, updated_at = now() where x.id = d.id;
    return 'verified';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to reject a document' using errcode = '22023'; end if;
  update public.admission_application_documents x set status = 'rejected', reject_reason = left(btrim(p_reason), 300), updated_at = now() where x.id = d.id;
  return 'rejected';
end $$;

create function public.admission_doc_waive(p_tenant uuid, p_actor uuid, p_app uuid, p_requirement uuid, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to waive a document' using errcode = '22023'; end if;
  update public.admission_application_documents x set status = 'waived', waived_by = p_actor, waive_reason = left(btrim(p_reason), 300), updated_at = now()
   where x.tenant_id = p_tenant and x.application_id = p_app and x.requirement_id = p_requirement and x.status in ('pending', 'rejected', 'uploaded');
  if not found then raise exception 'document slot not found or already closed' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant, 'admission.document.waived', 'admission_application', p_app::text, jsonb_build_object('requirement', p_requirement), p_actor, 'staff');
  return 'waived';
end $$;

-- True when every mandatory document of the application is verified or waived.
create function private.adm_docs_complete(p_tenant uuid, p_app uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.admission_application_documents d join public.admission_document_requirements r on r.tenant_id = d.tenant_id and r.id = d.requirement_id
     where d.tenant_id = p_tenant and d.application_id = p_app and r.mandatory and d.status not in ('verified', 'waived'))
$$;

create function public.admission_docs_list(p_tenant uuid, p_app uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  return jsonb_build_object('complete', private.adm_docs_complete(p_tenant, p_app), 'items', (
    select coalesce(jsonb_agg(jsonb_build_object('requirement_id', r.id, 'doc_key', r.doc_key, 'label', r.label, 'mandatory', r.mandatory, 'status', d.status, 'document_ref', d.document_ref,
                                                  'reject_reason', d.reject_reason) order by r.doc_key), '[]'::jsonb)
      from public.admission_application_documents d join public.admission_document_requirements r on r.tenant_id = d.tenant_id and r.id = d.requirement_id
     where d.tenant_id = p_tenant and d.application_id = p_app));
end $$;

-- ---------------------------------------------------------------------------
-- Assessments RPCs
-- ---------------------------------------------------------------------------
create function public.admission_assessment_save(p_tenant uuid, p_actor uuid, p_session uuid, p_class uuid, p_kind text, p_name text, p_max numeric, p_pass numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  insert into public.admission_assessments (tenant_id, academic_session_id, class_id, kind, name, max_marks, pass_marks, created_by) values (p_tenant, p_session, p_class, p_kind, btrim(p_name), p_max, p_pass, p_actor)
    on conflict (tenant_id, academic_session_id, name) do update set kind = excluded.kind, class_id = excluded.class_id, max_marks = excluded.max_marks, pass_marks = excluded.pass_marks returning id into v;
  return v;
end $$;

create function public.admission_assessment_book(p_tenant uuid, p_actor uuid, p_assessment uuid, p_app uuid, p_when timestamptz, p_venue text default null, p_panel uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid; a public.admission_applications%rowtype; s public.admission_assessments%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into s from public.admission_assessments x where x.tenant_id = p_tenant and x.id = p_assessment and x.is_active;
  if not found then raise exception 'assessment not found' using errcode = 'P0404'; end if;
  if s.academic_session_id <> a.academic_session_id or (s.class_id is not null and s.class_id <> a.target_class_id) then raise exception 'this assessment does not apply to the application' using errcode = '22023'; end if;
  if a.status not in ('submitted', 'under_review', 'shortlisted', 'waitlisted') then raise exception 'application is not at a stage that allows scheduling (status is %)', a.status using errcode = 'P0409'; end if;
  if p_panel is not null and not private.adm_is_staff(p_tenant, p_panel) then raise exception 'panel member must be active school staff' using errcode = '22023'; end if;
  select b.id into v from public.admission_assessment_bookings b where b.tenant_id = p_tenant and b.assessment_id = p_assessment and b.application_id = p_app and b.status in ('scheduled', 'completed') for update;
  if v is not null then
    update public.admission_assessment_bookings b set scheduled_at = p_when, venue = left(p_venue, 120), panel_user_id = p_panel, updated_at = now() where b.id = v and b.status = 'scheduled';
    if not found then raise exception 'this assessment is already completed' using errcode = 'P0409'; end if;
    return jsonb_build_object('booking_id', v, 'rescheduled', true);
  end if;
  insert into public.admission_assessment_bookings (tenant_id, assessment_id, application_id, scheduled_at, venue, panel_user_id, created_by) values (p_tenant, p_assessment, p_app, p_when, left(p_venue, 120), p_panel, p_actor) returning id into v;
  return jsonb_build_object('booking_id', v, 'rescheduled', false);
end $$;

-- Enter (or correct) a score. A correction is logged with the old value and a reason; only an approver may correct.
create function public.admission_assessment_score(p_tenant uuid, p_actor uuid, p_booking uuid, p_status text, p_marks numeric default null, p_remarks text default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.admission_assessment_bookings%rowtype; s public.admission_assessments%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into b from public.admission_assessment_bookings x where x.tenant_id = p_tenant and x.id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'P0404'; end if;
  select * into s from public.admission_assessments x where x.tenant_id = p_tenant and x.id = b.assessment_id;
  if p_status not in ('completed', 'absent', 'cancelled') then raise exception 'status must be completed, absent or cancelled' using errcode = '22023'; end if;
  if b.status = 'completed' then
    if p_status <> 'completed' then raise exception 'a scored booking cannot be changed to %', p_status using errcode = 'P0409'; end if;
    if not private.adm_is_approver(p_tenant, p_actor) then raise exception 'only the principal can correct a recorded score' using errcode = 'P0403'; end if;
    if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to correct a score' using errcode = '22023'; end if;
  elsif b.status <> 'scheduled' then raise exception 'booking is %', b.status using errcode = 'P0409';
  end if;
  if p_status = 'completed' and (p_marks is null or p_marks < 0 or p_marks > s.max_marks) then raise exception 'marks must be between 0 and %', s.max_marks using errcode = '22023'; end if;
  if p_status = 'completed' then
    insert into public.admission_score_log (tenant_id, booking_id, old_marks, new_marks, reason, actor_id) values (p_tenant, b.id, b.marks, p_marks, left(p_reason, 300), p_actor);
    update public.admission_assessment_bookings x set status = 'completed', marks = p_marks, remarks = left(p_remarks, 500), scored_by = p_actor, scored_at = now(), updated_at = now() where x.id = b.id;
  else
    update public.admission_assessment_bookings x set status = p_status, remarks = left(p_remarks, 500), updated_at = now() where x.id = b.id;
  end if;
  return jsonb_build_object('status', p_status, 'marks', p_marks);
end $$;

-- ---------------------------------------------------------------------------
-- Merit: policy, eligibility, list generation, publication
-- ---------------------------------------------------------------------------
create function private.adm_criteria_error(p_tenant uuid, p_session uuid, p_class uuid, p_c jsonb) returns text language plpgsql stable security definer set search_path = '' as $$
declare comp jsonb; w numeric := 0; k text;
begin
  if jsonb_typeof(p_c) <> 'object' then return 'criteria must be an object'; end if;
  for k in select jsonb_object_keys(p_c) loop
    if k not in ('components', 'min_total', 'age_cutoff', 'min_age_months', 'max_age_months', 'require_documents', 'require_fee', 'tie_breakers') then return 'unknown criteria key: ' || k; end if;
  end loop;
  if jsonb_typeof(p_c->'components') <> 'array' or jsonb_array_length(p_c->'components') not between 1 and 10 then return 'components: 1 to 10 assessments are required'; end if;
  for comp in select * from jsonb_array_elements(p_c->'components') loop
    if (comp->>'weight') is null or (comp->>'weight')::numeric <= 0 then return 'every component needs a positive weight'; end if;
    w := w + (comp->>'weight')::numeric;
    if not exists (select 1 from public.admission_assessments a where a.tenant_id = p_tenant and a.id = (comp->>'assessment_id')::uuid and a.academic_session_id = p_session and a.is_active and (a.class_id is null or a.class_id = p_class)) then
      return 'unknown assessment in components';
    end if;
  end loop;
  if w <> 100 then return 'component weights must add up to 100'; end if;
  if p_c ? 'age_cutoff' and (p_c->>'age_cutoff') !~ '^\d{4}-\d{2}-\d{2}$' then return 'age_cutoff must be a date'; end if;
  if p_c ? 'tie_breakers' and (jsonb_typeof(p_c->'tie_breakers') <> 'array' or exists (select 1 from jsonb_array_elements_text(p_c->'tie_breakers') t where t not in ('dob_older', 'submitted_earlier', 'application_no'))) then return 'invalid tie_breakers'; end if;
  return null;
end $$;

create function public.admission_merit_policy_save(p_tenant uuid, p_actor uuid, p_session uuid, p_class uuid, p_criteria jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_err text; v_id uuid; v_ver integer;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  v_err := private.adm_criteria_error(p_tenant, p_session, p_class, p_criteria);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  select x.id into v_id from public.admission_merit_policies x where x.tenant_id = p_tenant and x.academic_session_id = p_session and x.class_id = p_class and x.status = 'draft' for update;
  if v_id is null then
    select coalesce(max(x.version), 0) + 1 into v_ver from public.admission_merit_policies x where x.tenant_id = p_tenant and x.academic_session_id = p_session and x.class_id = p_class;
    insert into public.admission_merit_policies (tenant_id, academic_session_id, class_id, version, criteria, created_by) values (p_tenant, p_session, p_class, v_ver, p_criteria, p_actor) returning id into v_id;
  else
    update public.admission_merit_policies x set criteria = p_criteria, created_by = p_actor where x.id = v_id returning x.version into v_ver;
  end if;
  return jsonb_build_object('policy_id', v_id, 'version', v_ver, 'status', 'draft');
end $$;

create function public.admission_merit_policy_publish(p_tenant uuid, p_actor uuid, p_policy uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.admission_merit_policies%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into d from public.admission_merit_policies x where x.tenant_id = p_tenant and x.id = p_policy for update;
  if not found then raise exception 'policy not found' using errcode = 'P0404'; end if;
  if d.status = 'published' then return jsonb_build_object('status', 'published', 'idempotent', true); end if;
  if d.status <> 'draft' then raise exception 'only a draft policy can be published' using errcode = 'P0409'; end if;
  if d.created_by = p_actor then raise exception 'a policy must be published by someone other than the person who drafted it' using errcode = 'P0403'; end if;
  update public.admission_merit_policies x set status = 'retired' where x.tenant_id = p_tenant and x.academic_session_id = d.academic_session_id and x.class_id = d.class_id and x.status = 'published';
  update public.admission_merit_policies x set status = 'published', published_by = p_actor, published_at = now() where x.id = d.id;
  perform private.audit(p_tenant, 'admission.merit_policy.published', 'admission_merit_policy', d.id::text, jsonb_build_object('version', d.version), p_actor, 'staff');
  return jsonb_build_object('status', 'published', 'version', d.version);
end $$;

-- Generate a draft list from the published policy. Eligibility reasons are recorded per application.
create function public.admission_merit_generate(p_tenant uuid, p_actor uuid, p_policy uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.admission_merit_policies%rowtype; v_list uuid; v_ver integer; a record; v_reasons jsonb; v_score numeric; v_dob date; v_cut date; v_age integer; v_missing integer; v_ok boolean; c jsonb; v_m numeric; v_max numeric; v_pass numeric; v_n integer := 0;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into p from public.admission_merit_policies x where x.tenant_id = p_tenant and x.id = p_policy for update;
  if not found then raise exception 'policy not found' using errcode = 'P0404'; end if;
  if p.status <> 'published' then raise exception 'merit lists are generated from a published policy' using errcode = 'P0409'; end if;
  select coalesce(max(l.list_version), 0) + 1 into v_ver from public.admission_merit_lists l where l.tenant_id = p_tenant and l.policy_id = p.id;
  delete from public.admission_merit_lists l where l.tenant_id = p_tenant and l.policy_id = p.id and l.status = 'draft';
  insert into public.admission_merit_lists (tenant_id, policy_id, list_version, generated_by) values (p_tenant, p.id, v_ver, p_actor) returning id into v_list;
  v_cut := nullif(p.criteria->>'age_cutoff', '')::date;
  for a in select x.* from public.admission_applications x where x.tenant_id = p_tenant and x.academic_session_id = p.academic_session_id and x.target_class_id = p.class_id
              and x.status in ('submitted', 'under_review', 'shortlisted', 'waitlisted', 'seat_offered', 'offer_accepted') and x.privacy_erased_at is null loop
    v_reasons := '[]'::jsonb; v_score := 0; v_ok := true;
    if (a.applicant_json->>'dob') ~ '^\d{4}-\d{2}-\d{2}$' then v_dob := (a.applicant_json->>'dob')::date; else v_dob := null; end if;
    if p.criteria ? 'min_age_months' or p.criteria ? 'max_age_months' then
      if v_dob is null or v_cut is null then v_ok := false; v_reasons := v_reasons || '"date of birth or age cut-off missing"'::jsonb;
      else
        v_age := (extract(year from age(v_cut, v_dob)) * 12 + extract(month from age(v_cut, v_dob)))::integer;
        if p.criteria ? 'min_age_months' and v_age < (p.criteria->>'min_age_months')::integer then v_ok := false; v_reasons := v_reasons || '"below minimum age"'::jsonb; end if;
        if p.criteria ? 'max_age_months' and v_age > (p.criteria->>'max_age_months')::integer then v_ok := false; v_reasons := v_reasons || '"above maximum age"'::jsonb; end if;
      end if;
    end if;
    if coalesce((p.criteria->>'require_documents')::boolean, false) and not private.adm_docs_complete(p_tenant, a.id) then v_ok := false; v_reasons := v_reasons || '"mandatory documents not verified"'::jsonb; end if;
    if coalesce((p.criteria->>'require_fee')::boolean, false) and a.application_fee_status not in ('paid', 'waived') then v_ok := false; v_reasons := v_reasons || '"application fee not paid"'::jsonb; end if;
    v_missing := 0;
    for c in select * from jsonb_array_elements(p.criteria->'components') loop
      select b.marks, s.max_marks, s.pass_marks into v_m, v_max, v_pass from public.admission_assessment_bookings b join public.admission_assessments s on s.tenant_id = b.tenant_id and s.id = b.assessment_id
       where b.tenant_id = p_tenant and b.application_id = a.id and b.assessment_id = (c->>'assessment_id')::uuid and b.status = 'completed';
      if v_m is null then v_missing := v_missing + 1;
      else
        v_score := v_score + (v_m / v_max) * (c->>'weight')::numeric;
        if v_pass is not null and v_m < v_pass then v_ok := false; v_reasons := v_reasons || '"below pass marks"'::jsonb; end if;
      end if;
    end loop;
    if v_missing > 0 then v_ok := false; v_reasons := v_reasons || to_jsonb(v_missing::text || ' assessment(s) not scored'); end if;
    if p.criteria ? 'min_total' and v_score < (p.criteria->>'min_total')::numeric then v_ok := false; v_reasons := v_reasons || '"below minimum total"'::jsonb; end if;
    insert into public.admission_merit_entries (tenant_id, list_id, application_id, rank, score, eligible, reasons) values (p_tenant, v_list, a.id, case when v_ok then 1 else null end, round(v_score, 3), v_ok, v_reasons);
    v_n := v_n + 1;
  end loop;
  -- rank the eligible entries: score, then the configured tie-breakers, then application number (deterministic)
  update public.admission_merit_entries e set rank = r.rk
    from (select e2.id, row_number() over (order by e2.score desc,
                 case when 'dob_older' = any(array(select jsonb_array_elements_text(coalesce(p.criteria->'tie_breakers', '[]'::jsonb)))) then (a2.applicant_json->>'dob') end asc nulls last,
                 case when 'submitted_earlier' = any(array(select jsonb_array_elements_text(coalesce(p.criteria->'tie_breakers', '[]'::jsonb)))) then a2.submitted_at end asc nulls last,
                 a2.application_no) as rk
            from public.admission_merit_entries e2 join public.admission_applications a2 on a2.tenant_id = e2.tenant_id and a2.id = e2.application_id
           where e2.tenant_id = p_tenant and e2.list_id = v_list and e2.eligible) r
   where e.id = r.id;
  return jsonb_build_object('list_id', v_list, 'list_version', v_ver, 'applications', v_n);
end $$;

create function public.admission_merit_publish(p_tenant uuid, p_actor uuid, p_list uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.admission_merit_lists%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into l from public.admission_merit_lists x where x.tenant_id = p_tenant and x.id = p_list for update;
  if not found then raise exception 'merit list not found' using errcode = 'P0404'; end if;
  if l.status = 'published' then return jsonb_build_object('status', 'published', 'idempotent', true); end if;
  if l.status <> 'draft' then raise exception 'only a draft list can be published' using errcode = 'P0409'; end if;
  if l.generated_by = p_actor then raise exception 'a merit list must be published by someone other than the person who generated it' using errcode = 'P0403'; end if;
  update public.admission_merit_lists x set status = 'superseded' where x.tenant_id = p_tenant and x.policy_id = l.policy_id and x.status = 'published';
  update public.admission_merit_lists x set status = 'published', published_by = p_actor, published_at = now() where x.id = l.id;
  perform private.audit(p_tenant, 'admission.merit_list.published', 'admission_merit_list', l.id::text, jsonb_build_object('version', l.list_version), p_actor, 'staff');
  return jsonb_build_object('status', 'published', 'list_version', l.list_version);
end $$;

create function public.admission_merit_get(p_tenant uuid, p_list uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  return (select to_jsonb(l) || jsonb_build_object('entries', (select coalesce(jsonb_agg(jsonb_build_object('application_id', e.application_id, 'application_no', a.application_no, 'rank', e.rank, 'score', e.score,
                    'eligible', e.eligible, 'reasons', e.reasons) order by e.rank nulls last, a.application_no), '[]'::jsonb)
                  from public.admission_merit_entries e join public.admission_applications a on a.tenant_id = e.tenant_id and a.id = e.application_id where e.tenant_id = l.tenant_id and e.list_id = l.id))
            from public.admission_merit_lists l where l.tenant_id = p_tenant and l.id = p_list);
end $$;

-- ---------------------------------------------------------------------------
-- Row level security and privileges (generated block: tables, then function privileges)
-- ---------------------------------------------------------------------------
alter table public.admission_document_requirements enable row level security;
alter table public.admission_document_requirements force row level security;
revoke all on public.admission_document_requirements from public, anon, authenticated;
grant select on public.admission_document_requirements to authenticated;
grant select, insert, update, delete on public.admission_document_requirements to service_role;
create policy admission_document_requirements_staff_select on public.admission_document_requirements for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_application_documents enable row level security;
alter table public.admission_application_documents force row level security;
revoke all on public.admission_application_documents from public, anon, authenticated;
grant select on public.admission_application_documents to authenticated;
grant select, insert, update, delete on public.admission_application_documents to service_role;
create policy admission_application_documents_staff_select on public.admission_application_documents for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_assessments enable row level security;
alter table public.admission_assessments force row level security;
revoke all on public.admission_assessments from public, anon, authenticated;
grant select on public.admission_assessments to authenticated;
grant select, insert, update, delete on public.admission_assessments to service_role;
create policy admission_assessments_staff_select on public.admission_assessments for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_assessment_bookings enable row level security;
alter table public.admission_assessment_bookings force row level security;
revoke all on public.admission_assessment_bookings from public, anon, authenticated;
grant select on public.admission_assessment_bookings to authenticated;
grant select, insert, update, delete on public.admission_assessment_bookings to service_role;
create policy admission_assessment_bookings_staff_select on public.admission_assessment_bookings for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_score_log enable row level security;
alter table public.admission_score_log force row level security;
revoke all on public.admission_score_log from public, anon, authenticated;
grant select on public.admission_score_log to authenticated;
grant select, insert on public.admission_score_log to service_role;
create policy admission_score_log_staff_select on public.admission_score_log for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_merit_policies enable row level security;
alter table public.admission_merit_policies force row level security;
revoke all on public.admission_merit_policies from public, anon, authenticated;
grant select on public.admission_merit_policies to authenticated;
grant select, insert, update, delete on public.admission_merit_policies to service_role;
create policy admission_merit_policies_staff_select on public.admission_merit_policies for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_merit_lists enable row level security;
alter table public.admission_merit_lists force row level security;
revoke all on public.admission_merit_lists from public, anon, authenticated;
grant select on public.admission_merit_lists to authenticated;
grant select, insert, update, delete on public.admission_merit_lists to service_role;
create policy admission_merit_lists_staff_select on public.admission_merit_lists for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_merit_entries enable row level security;
alter table public.admission_merit_entries force row level security;
revoke all on public.admission_merit_entries from public, anon, authenticated;
grant select on public.admission_merit_entries to authenticated;
grant select, insert on public.admission_merit_entries to service_role;
create policy admission_merit_entries_staff_select on public.admission_merit_entries for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
revoke all on function private.adm_merit_entry_frozen() from public, anon, authenticated;
grant execute on function private.adm_merit_entry_frozen() to service_role;
revoke all on function public.admission_doc_requirement_save(uuid, uuid, text, text, boolean, uuid, boolean) from public, anon, authenticated;
grant execute on function public.admission_doc_requirement_save(uuid, uuid, text, text, boolean, uuid, boolean) to service_role;
revoke all on function public.admission_docs_generate(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_docs_generate(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_doc_attach(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_doc_attach(uuid, uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.admission_doc_verify(uuid, uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admission_doc_verify(uuid, uuid, uuid, uuid, boolean, text) to service_role;
revoke all on function public.admission_doc_waive(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_doc_waive(uuid, uuid, uuid, uuid, text) to service_role;
revoke all on function private.adm_docs_complete(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_docs_complete(uuid, uuid) to service_role;
revoke all on function public.admission_docs_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_docs_list(uuid, uuid) to service_role;
revoke all on function public.admission_assessment_save(uuid, uuid, uuid, uuid, text, text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.admission_assessment_save(uuid, uuid, uuid, uuid, text, text, numeric, numeric) to service_role;
revoke all on function public.admission_assessment_book(uuid, uuid, uuid, uuid, timestamptz, text, uuid) from public, anon, authenticated;
grant execute on function public.admission_assessment_book(uuid, uuid, uuid, uuid, timestamptz, text, uuid) to service_role;
revoke all on function public.admission_assessment_score(uuid, uuid, uuid, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.admission_assessment_score(uuid, uuid, uuid, text, numeric, text, text) to service_role;
revoke all on function private.adm_criteria_error(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.adm_criteria_error(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_merit_policy_save(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admission_merit_policy_save(uuid, uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_merit_policy_publish(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_merit_policy_publish(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_merit_generate(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_merit_generate(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_merit_publish(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_merit_publish(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_merit_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_merit_get(uuid, uuid) to service_role;
