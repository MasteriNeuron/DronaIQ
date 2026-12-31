-- DronaIQ Module 2 / 073 — Application forms (versioned), application workflow state, guardians, secure applicant access,
-- maker-checker approvals and the application history.
--
-- The application row from 024 stays the single application record (the legacy enrol path keeps working). This migration adds
-- the states the full admission pipeline needs, a versioned form definition, versioned submissions, several guardians,
-- applicant access by a hashed one-time link, and the approvals table (the checker is never the maker).

-- ---------------------------------------------------------------------------
-- More application states (additive: every old value stays valid)
-- ---------------------------------------------------------------------------
alter table public.admission_applications drop constraint admission_applications_status;
alter table public.admission_applications add constraint admission_applications_status check (status in
  ('draft', 'submitted', 'under_review', 'shortlisted', 'seat_offered', 'enrolled', 'rejected', 'withdrawn',
   'waitlisted', 'offer_accepted', 'approved', 'handoff_pending'));
alter table public.admission_applications
  add column form_version_id uuid,
  add column submission_version integer not null default 0,
  add column submitted_at timestamptz,
  add column decided_reason text,
  add column fee_payment_ref text,
  add column privacy_erased_at timestamptz,
  add column retain_until date;
alter table public.admission_applications add constraint admission_applications_decided_reason_len check (decided_reason is null or length(decided_reason) <= 500);
create index admission_applications_tenant_lead_idx on public.admission_applications (tenant_id, enquiry_id);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.admission_form_versions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  form_key     text not null default 'application',
  version      integer not null,
  status       text not null default 'draft',
  fields       jsonb not null default '[]'::jsonb,
  created_by   uuid,
  published_by uuid,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  constraint admission_form_versions_unique unique (tenant_id, form_key, version),
  constraint admission_form_versions_tenant_id_id unique (tenant_id, id),
  constraint admission_form_versions_key check (form_key ~ '^[a-z][a-z0-9_]{1,39}$'),
  constraint admission_form_versions_status check (status in ('draft', 'published', 'retired')),
  constraint admission_form_versions_fields_array check (jsonb_typeof(fields) = 'array'),
  constraint admission_form_versions_published_has_time check ((status = 'draft') or (published_at is not null and published_by is not null))
);
create unique index admission_form_versions_one_published on public.admission_form_versions (tenant_id, form_key) where status = 'published';
alter table public.admission_applications add constraint admission_applications_form_fk
  foreign key (tenant_id, form_version_id) references public.admission_form_versions (tenant_id, id);

create table public.admission_application_counters (
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  next_no             integer not null default 1,
  primary key (tenant_id, academic_session_id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade
);

create table public.admission_application_guardians (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  relationship   text not null,
  full_name      text not null,
  phone          text not null,
  email          text,
  occupation     text,
  is_primary     boolean not null default false,
  created_at     timestamptz not null default now(),
  constraint admission_application_guardians_rel check (relationship in ('father', 'mother', 'guardian', 'grandparent', 'sibling', 'other')),
  constraint admission_application_guardians_name check (length(btrim(full_name)) between 1 and 80),
  constraint admission_application_guardians_phone check (phone ~ '^\+91[6-9][0-9]{9}$'),
  constraint admission_application_guardians_email check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create index admission_application_guardians_app_idx on public.admission_application_guardians (tenant_id, application_id);
create unique index admission_application_guardians_one_primary on public.admission_application_guardians (tenant_id, application_id) where is_primary;

-- Every submission is a new immutable version of the answers (the application keeps the latest version number).
create table public.admission_application_submissions (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  application_id  uuid not null,
  version         integer not null,
  form_version_id uuid,
  answers         jsonb not null,
  submitted_via   text not null,
  actor_id        uuid,
  created_at      timestamptz not null default now(),
  constraint admission_application_submissions_unique unique (tenant_id, application_id, version),
  constraint admission_application_submissions_via check (submitted_via in ('staff', 'applicant')),
  constraint admission_application_submissions_answers check (jsonb_typeof(answers) = 'object'),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create trigger admission_application_submissions_append_only before update or delete on public.admission_application_submissions
  for each row execute function private.adm_append_only_erasable();

create table public.admission_application_history (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  from_status    text,
  to_status      text not null,
  reason         text,
  actor_id       uuid,
  created_at     timestamptz not null default now(),
  constraint admission_application_history_reason check (reason is null or length(reason) <= 500),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create index admission_application_history_app_idx on public.admission_application_history (tenant_id, application_id, created_at);
create trigger admission_application_history_append_only before update or delete on public.admission_application_history
  for each row execute function private.append_only();

-- Applicant access: staff issue a link; only the SHA-256 of the token is stored, so a database read never reveals a usable link.
create table public.admission_applicant_access (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  token_hash     text not null,
  expires_at     timestamptz not null,
  revoked_at     timestamptz,
  last_used_at   timestamptz,
  use_count      integer not null default 0,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  constraint admission_applicant_access_hash unique (tenant_id, token_hash),
  constraint admission_applicant_access_hash_shape check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint admission_applicant_access_expiry check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create index admission_applicant_access_app_idx on public.admission_applicant_access (tenant_id, application_id, created_at desc);

-- Maker-checker: one request, one decision by a different principal-level person.
create table public.admission_approvals (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  action         text not null,
  payload        jsonb not null default '{}'::jsonb,
  reason         text,
  status         text not null default 'pending',
  requested_by   uuid not null,
  requested_at   timestamptz not null default now(),
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text,
  constraint admission_approvals_action check (action in ('approve_admission', 'waive_application_fee', 'override_capacity', 'reinstate_application')),
  constraint admission_approvals_status check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  constraint admission_approvals_checker_differs check (decided_by is null or decided_by <> requested_by),
  constraint admission_approvals_decided_consistent check ((status = 'pending') = (decided_by is null)),
  constraint admission_approvals_reason check (reason is null or length(reason) <= 500),
  constraint admission_approvals_note check (decision_note is null or length(decision_note) <= 500),
  constraint admission_approvals_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create index admission_approvals_app_idx on public.admission_approvals (tenant_id, application_id, requested_at desc);
create unique index admission_approvals_one_pending on public.admission_approvals (tenant_id, application_id, action) where status = 'pending';

-- Once published, a form version's fields never change.
create function private.adm_form_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and new.fields is distinct from old.fields then raise exception 'a published form version cannot change' using errcode = 'P0409'; end if;
  if old.status = 'retired' and new.status <> 'retired' then raise exception 'a retired form version cannot be reopened' using errcode = 'P0409'; end if;
  return new;
end $$;
create trigger admission_form_versions_immutable before update on public.admission_form_versions for each row execute function private.adm_form_immutable();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Field list: at most 60 fields; keys unique and well formed; no government identifier (Aadhaar and look-alikes).
create function private.adm_form_error(p_fields jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare f jsonb; k text; seen text[] := '{}';
begin
  if jsonb_typeof(p_fields) <> 'array' then return 'fields must be a list'; end if;
  if jsonb_array_length(p_fields) > 60 then return 'a form can have at most 60 fields'; end if;
  for f in select * from jsonb_array_elements(p_fields) loop
    if jsonb_typeof(f) <> 'object' then return 'every field must be an object'; end if;
    k := f->>'key';
    if k is null or k !~ '^[a-z][a-z0-9_]{1,39}$' then return 'invalid field key'; end if;
    if k = any(seen) then return 'duplicate field key: ' || k; end if;
    seen := seen || k;
    if k ~ '(aadhaar|aadhar|uidai|^uid$)' then return 'government identifiers are not collected: ' || k; end if;
    if coalesce(f->>'type', '') not in ('text', 'number', 'date', 'select', 'boolean', 'long_text') then return 'invalid field type for ' || k; end if;
    if length(coalesce(f->>'label', '')) not between 1 and 120 then return 'label required for ' || k; end if;
    if f->>'type' = 'select' and (coalesce(jsonb_typeof(f->'options'), '') <> 'array' or jsonb_array_length(f->'options') not between 1 and 40) then return 'select needs 1 to 40 options: ' || k; end if;
  end loop;
  return null;
end $$;

-- Answers must use known keys, and every required field must have a value.
create function private.adm_answers_error(p_fields jsonb, p_answers jsonb, p_require boolean) returns text language plpgsql immutable set search_path = '' as $$
declare f jsonb; k text; known text[] := '{}'; v jsonb;
begin
  if jsonb_typeof(p_answers) <> 'object' then return 'answers must be an object'; end if;
  if length(p_answers::text) > 20000 then return 'answers too large'; end if;
  for f in select * from jsonb_array_elements(p_fields) loop
    k := f->>'key'; known := known || k; v := p_answers->k;
    if p_require and coalesce((f->>'required')::boolean, false) and (v is null or v = 'null'::jsonb or btrim(v #>> '{}') = '') then return 'required: ' || k; end if;
    if v is not null and v <> 'null'::jsonb then
      if f->>'type' = 'number' and jsonb_typeof(v) <> 'number' then return 'must be a number: ' || k; end if;
      if f->>'type' = 'boolean' and jsonb_typeof(v) <> 'boolean' then return 'must be true or false: ' || k; end if;
      if f->>'type' in ('text', 'long_text', 'select', 'date') and jsonb_typeof(v) <> 'string' then return 'must be text: ' || k; end if;
      if f->>'type' = 'select' and not (f->'options') @> to_jsonb(v #>> '{}') then return 'not an allowed option: ' || k; end if;
      if f->>'type' = 'date' and (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then return 'must be a date: ' || k; end if;
      if f->>'type' in ('text', 'select') and length(v #>> '{}') > 300 then return 'too long: ' || k; end if;
      if f->>'type' = 'long_text' and length(v #>> '{}') > 3000 then return 'too long: ' || k; end if;
    end if;
  end loop;
  select k2 into k from jsonb_object_keys(p_answers) k2 where k2 <> all(known) limit 1;
  if k is not null then return 'unknown field: ' || k; end if;
  return null;
end $$;

create function private.adm_app_hist(p_tenant uuid, p_app uuid, p_from text, p_to text, p_reason text, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admission_application_history (tenant_id, application_id, from_status, to_status, reason, actor_id) values (p_tenant, p_app, p_from, p_to, left(p_reason, 500), p_actor);
end $$;

-- ---------------------------------------------------------------------------
-- Form versions
-- ---------------------------------------------------------------------------
create function public.admission_form_save(p_tenant uuid, p_actor uuid, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_err text; v_id uuid; v_ver integer;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  v_err := private.adm_form_error(p_fields);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  select x.id into v_id from public.admission_form_versions x where x.tenant_id = p_tenant and x.form_key = 'application' and x.status = 'draft' for update;
  if v_id is null then
    select coalesce(max(x.version), 0) + 1 into v_ver from public.admission_form_versions x where x.tenant_id = p_tenant and x.form_key = 'application';
    insert into public.admission_form_versions (tenant_id, version, fields, created_by) values (p_tenant, v_ver, p_fields, p_actor) returning id into v_id;
  else
    update public.admission_form_versions x set fields = p_fields where x.id = v_id returning x.version into v_ver;
  end if;
  return jsonb_build_object('id', v_id, 'version', v_ver, 'status', 'draft');
end $$;

create function public.admission_form_publish(p_tenant uuid, p_actor uuid, p_version_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.admission_form_versions%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into d from public.admission_form_versions x where x.tenant_id = p_tenant and x.id = p_version_id for update;
  if not found then raise exception 'form version not found' using errcode = 'P0404'; end if;
  if d.status = 'published' then return jsonb_build_object('id', d.id, 'version', d.version, 'status', 'published', 'idempotent', true); end if;
  if d.status <> 'draft' then raise exception 'only a draft can be published' using errcode = 'P0409'; end if;
  if jsonb_array_length(d.fields) = 0 then raise exception 'a form needs at least one field' using errcode = '22023'; end if;
  update public.admission_form_versions x set status = 'retired' where x.tenant_id = p_tenant and x.form_key = d.form_key and x.status = 'published';
  update public.admission_form_versions x set status = 'published', published_by = p_actor, published_at = now() where x.id = d.id;
  perform private.audit(p_tenant, 'admission.form.published', 'admission_form_version', d.id::text, jsonb_build_object('version', d.version), p_actor, 'staff');
  return jsonb_build_object('id', d.id, 'version', d.version, 'status', 'published');
end $$;

create function public.admission_form_current(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select jsonb_build_object('id', x.id, 'version', x.version, 'fields', x.fields) into r from public.admission_form_versions x where x.tenant_id = p_tenant and x.form_key = 'application' and x.status = 'published';
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------
-- Start an application from a lead. One application per (lead, session): a retry returns the same one.
create function public.admission_application_start(p_tenant uuid, p_actor uuid, p_lead uuid, p_session uuid, p_class uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.admission_leads%rowtype; v_existing uuid; v_no integer; v_id uuid; v_form uuid; v_yy text; v_fee integer;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into l from public.admission_leads x where x.tenant_id = p_tenant and x.id = p_lead and x.merged_into is null and x.privacy_erased_at is null for update;
  if not found then raise exception 'lead not found' using errcode = 'P0404'; end if;
  select a.id into v_existing from public.admission_applications a where a.tenant_id = p_tenant and a.enquiry_id = p_lead and a.academic_session_id = p_session and a.status not in ('withdrawn', 'rejected');
  if v_existing is not null then return jsonb_build_object('application_id', v_existing, 'created', false); end if;
  if not exists (select 1 from public.classes c where c.tenant_id = p_tenant and c.id = p_class) then raise exception 'class not found' using errcode = 'P0404'; end if;
  insert into public.admission_application_counters (tenant_id, academic_session_id) values (p_tenant, p_session) on conflict do nothing;
  update public.admission_application_counters c set next_no = c.next_no + 1 where c.tenant_id = p_tenant and c.academic_session_id = p_session returning c.next_no - 1 into v_no;
  select x.id into v_form from public.admission_form_versions x where x.tenant_id = p_tenant and x.form_key = 'application' and x.status = 'published';
  select to_char(s.starts_on, 'YY') into v_yy from public.academic_sessions s where s.tenant_id = p_tenant and s.id = p_session;
  v_fee := (private.adm_settings(p_tenant)).application_fee_paise;
  insert into public.admission_applications (tenant_id, enquiry_id, academic_session_id, target_class_id, application_no, applicant_json, guardian_json, status, form_version_id, application_fee_status, application_fee_amount_paise)
    values (p_tenant, l.id, p_session, p_class, 'APP/' || v_yy || '/' || lpad(v_no::text, 5, '0'),
            jsonb_build_object('full_name', l.child_name), jsonb_build_object('full_name', l.parent_name, 'phone', l.phone, 'email', l.email), 'draft', v_form,
            case when coalesce(v_fee, 0) > 0 then 'unpaid' else 'waived' end, coalesce(v_fee, 0))
    returning id into v_id;
  insert into public.admission_application_guardians (tenant_id, application_id, relationship, full_name, phone, email, is_primary) values (p_tenant, v_id, 'guardian', l.parent_name, l.phone, l.email, true);
  perform private.adm_app_hist(p_tenant, v_id, null, 'draft', 'started from lead', p_actor);
  perform private.audit(p_tenant, 'admission.application.started', 'admission_application', v_id::text, jsonb_build_object('lead', l.id), p_actor, 'staff');
  return jsonb_build_object('application_id', v_id, 'created', true);
end $$;

-- Save the working copy: applicant details, guardians and form answers. Only a draft can be edited.
create function private.adm_app_save(p_tenant uuid, p_app uuid, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; f jsonb; g jsonb; v_err text; v_primary integer := 0; v_applicant jsonb;
begin
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status <> 'draft' then raise exception 'only a draft application can be edited (status is %)', a.status using errcode = 'P0409'; end if;
  if p_data ? 'applicant' then
    v_applicant := p_data->'applicant';
    if jsonb_typeof(v_applicant) <> 'object' or length(btrim(coalesce(v_applicant->>'full_name', ''))) = 0 then raise exception 'applicant name is required' using errcode = '22023'; end if;
    update public.admission_applications x set applicant_json = a.applicant_json || v_applicant, updated_at = now() where x.id = a.id;
  end if;
  if p_data ? 'guardians' then
    if jsonb_typeof(p_data->'guardians') <> 'array' or jsonb_array_length(p_data->'guardians') not between 1 and 4 then raise exception '1 to 4 guardians are required' using errcode = '22023'; end if;
    for g in select * from jsonb_array_elements(p_data->'guardians') loop if coalesce((g->>'is_primary')::boolean, false) then v_primary := v_primary + 1; end if; end loop;
    if v_primary <> 1 then raise exception 'exactly one guardian must be primary' using errcode = '22023'; end if;
    delete from public.admission_application_guardians x where x.tenant_id = p_tenant and x.application_id = a.id;
    for g in select * from jsonb_array_elements(p_data->'guardians') loop
      insert into public.admission_application_guardians (tenant_id, application_id, relationship, full_name, phone, email, occupation, is_primary)
        values (p_tenant, a.id, g->>'relationship', btrim(g->>'full_name'), g->>'phone', lower(nullif(btrim(g->>'email'), '')), left(g->>'occupation', 80), coalesce((g->>'is_primary')::boolean, false));
    end loop;
    update public.admission_applications x set guardian_json = jsonb_build_object('full_name', pg.full_name, 'phone', pg.phone, 'email', pg.email, 'relationship', pg.relationship, 'occupation', pg.occupation), updated_at = now()
      from public.admission_application_guardians pg where x.id = a.id and pg.tenant_id = p_tenant and pg.application_id = a.id and pg.is_primary;
  end if;
  if p_data ? 'answers' then
    select x.fields into f from public.admission_form_versions x where x.tenant_id = p_tenant and x.id = a.form_version_id;
    if f is null then raise exception 'no published application form' using errcode = 'P0409'; end if;
    v_err := private.adm_answers_error(f, p_data->'answers', false);
    if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
    update public.admission_applications x set applicant_json = jsonb_set(x.applicant_json, '{answers}', p_data->'answers'), updated_at = now() where x.id = a.id;
  end if;
end $$;

create function public.admission_application_save(p_tenant uuid, p_actor uuid, p_app uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  perform private.adm_app_save(p_tenant, p_app, p_data);
end $$;

-- Submit: validates the required answers against the form version the application was started on, then freezes a new version.
create function private.adm_app_submit(p_tenant uuid, p_app uuid, p_via text, p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; f jsonb; v_err text; v_ver integer;
begin
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status <> 'draft' then return jsonb_build_object('status', a.status, 'submission_version', a.submission_version, 'idempotent', true); end if;
  if a.form_version_id is null then raise exception 'no published application form' using errcode = 'P0409'; end if;
  select x.fields into f from public.admission_form_versions x where x.tenant_id = p_tenant and x.id = a.form_version_id;
  v_err := private.adm_answers_error(f, coalesce(a.applicant_json->'answers', '{}'::jsonb), true);
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  if not exists (select 1 from public.admission_application_guardians g where g.tenant_id = p_tenant and g.application_id = a.id and g.is_primary) then raise exception 'a primary guardian is required' using errcode = '22023'; end if;
  v_ver := a.submission_version + 1;
  insert into public.admission_application_submissions (tenant_id, application_id, version, form_version_id, answers, submitted_via, actor_id)
    values (p_tenant, a.id, v_ver, a.form_version_id, coalesce(a.applicant_json->'answers', '{}'::jsonb), p_via, p_actor);
  update public.admission_applications x set status = 'submitted', submission_version = v_ver, submitted_at = now(), updated_at = now() where x.id = a.id;
  perform private.adm_app_hist(p_tenant, a.id, 'draft', 'submitted', null, p_actor);
  if a.enquiry_id is not null then
    begin perform public.crm_move_stage(p_tenant, a.enquiry_id, 'documents'::public.lead_stage, null); exception when others then null; end;
  end if;
  perform private.audit(p_tenant, 'admission.application.submitted', 'admission_application', a.id::text, jsonb_build_object('version', v_ver, 'via', p_via), p_actor, case when p_via = 'staff' then 'staff' else 'system' end);
  perform public.emit_domain_event(p_tenant, 'admission.application.submitted', jsonb_build_object('application_id', a.id, 'version', v_ver), 'admission.application.submitted:' || a.id::text || ':' || v_ver::text);
  return jsonb_build_object('status', 'submitted', 'submission_version', v_ver);
end $$;

create function public.admission_application_submit(p_tenant uuid, p_actor uuid, p_app uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  return private.adm_app_submit(p_tenant, p_app, 'staff', p_actor);
end $$;

-- ---------------------------------------------------------------------------
-- Secure applicant access (public routes call these with a token hash, never staff credentials)
-- ---------------------------------------------------------------------------
create function public.admission_applicant_access_issue(p_tenant uuid, p_actor uuid, p_app uuid, p_token_hash text, p_ttl_hours integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_exp timestamptz;
begin
  perform private.adm_gate(p_tenant, p_actor);
  if not exists (select 1 from public.admission_applications a where a.tenant_id = p_tenant and a.id = p_app and a.status in ('draft', 'seat_offered') and a.privacy_erased_at is null) then raise exception 'a link can be issued for a draft or offered application only' using errcode = 'P0409'; end if;
  if p_ttl_hours is null or p_ttl_hours not between 1 and 720 then raise exception 'link lifetime must be 1 to 720 hours' using errcode = '22023'; end if;
  update public.admission_applicant_access x set revoked_at = now() where x.tenant_id = p_tenant and x.application_id = p_app and x.revoked_at is null;
  v_exp := now() + make_interval(hours => p_ttl_hours);
  insert into public.admission_applicant_access (tenant_id, application_id, token_hash, expires_at, created_by) values (p_tenant, p_app, p_token_hash, v_exp, p_actor);
  perform private.audit(p_tenant, 'admission.applicant_access.issued', 'admission_application', p_app::text, jsonb_build_object('hours', p_ttl_hours), p_actor, 'staff');
  return jsonb_build_object('expires_at', v_exp);
end $$;

create function public.admission_applicant_access_revoke(p_tenant uuid, p_actor uuid, p_app uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.adm_gate(p_tenant, p_actor);
  update public.admission_applicant_access x set revoked_at = now() where x.tenant_id = p_tenant and x.application_id = p_app and x.revoked_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Resolve a token to its application; an unknown, revoked, expired or erased link all look the same to the caller.
create function private.adm_applicant_app(p_tenant uuid, p_hash text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  update public.admission_applicant_access x set last_used_at = now(), use_count = x.use_count + 1
   where x.tenant_id = p_tenant and x.token_hash = p_hash and x.revoked_at is null and x.expires_at > now()
     and exists (select 1 from public.admission_applications a where a.tenant_id = x.tenant_id and a.id = x.application_id and a.privacy_erased_at is null)
  returning x.application_id into v;
  return v;
end $$;

create function public.admission_applicant_get(p_tenant uuid, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid; r jsonb;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  v := private.adm_applicant_app(p_tenant, p_token_hash);
  if v is null then return null; end if;
  select jsonb_build_object('application_no', a.application_no, 'status', a.status, 'applicant', a.applicant_json, 'target_class_id', a.target_class_id, 'submission_version', a.submission_version,
      'form', (select jsonb_build_object('version', f.version, 'fields', f.fields) from public.admission_form_versions f where f.tenant_id = a.tenant_id and f.id = a.form_version_id),
      'guardians', (select coalesce(jsonb_agg(jsonb_build_object('relationship', g.relationship, 'full_name', g.full_name, 'phone', g.phone, 'email', g.email, 'occupation', g.occupation, 'is_primary', g.is_primary)), '[]'::jsonb)
                      from public.admission_application_guardians g where g.tenant_id = a.tenant_id and g.application_id = a.id))
    into r from public.admission_applications a where a.tenant_id = p_tenant and a.id = v;
  return r;
end $$;

create function public.admission_applicant_save(p_tenant uuid, p_token_hash text, p_data jsonb, p_submit boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  v := private.adm_applicant_app(p_tenant, p_token_hash);
  if v is null then raise exception 'link is not valid' using errcode = 'P0404'; end if;
  perform private.adm_app_save(p_tenant, v, p_data);
  if coalesce(p_submit, false) then return private.adm_app_submit(p_tenant, v, 'applicant', null); end if;
  return jsonb_build_object('status', 'draft');
end $$;

-- ---------------------------------------------------------------------------
-- Maker-checker
-- ---------------------------------------------------------------------------
create function public.admission_approval_request(p_tenant uuid, p_actor uuid, p_app uuid, p_action text, p_reason text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid; a public.admission_applications%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select x.id into v from public.admission_approvals x where x.tenant_id = p_tenant and x.application_id = p_app and x.action = p_action and x.status = 'pending';
  if v is not null then return jsonb_build_object('approval_id', v, 'created', false); end if;
  insert into public.admission_approvals (tenant_id, application_id, action, payload, reason, requested_by) values (p_tenant, p_app, p_action, coalesce(p_payload, '{}'::jsonb), left(p_reason, 500), p_actor) returning id into v;
  perform private.audit(p_tenant, 'admission.approval.requested', 'admission_approval', v::text, jsonb_build_object('action', p_action, 'application', p_app), p_actor, 'staff');
  return jsonb_build_object('approval_id', v, 'created', true);
end $$;

create function public.admission_approval_decide(p_tenant uuid, p_actor uuid, p_approval uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.admission_approvals%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into d from public.admission_approvals x where x.tenant_id = p_tenant and x.id = p_approval for update;
  if not found then raise exception 'approval not found' using errcode = 'P0404'; end if;
  if d.status <> 'pending' then return jsonb_build_object('status', d.status, 'idempotent', true); end if;
  if d.requested_by = p_actor then raise exception 'the person who requested this cannot approve it' using errcode = 'P0403'; end if;
  update public.admission_approvals x set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor, decided_at = now(), decision_note = left(p_note, 500) where x.id = d.id;
  perform private.audit(p_tenant, 'admission.approval.decided', 'admission_approval', d.id::text, jsonb_build_object('action', d.action, 'approved', p_approve), p_actor, 'staff');
  return jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'action', d.action, 'application_id', d.application_id);
end $$;

create function public.admission_application_get(p_tenant uuid, p_app uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select to_jsonb(a) || jsonb_build_object(
      'guardians', (select coalesce(jsonb_agg(to_jsonb(g) order by g.created_at), '[]'::jsonb) from public.admission_application_guardians g where g.tenant_id = a.tenant_id and g.application_id = a.id),
      'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at), '[]'::jsonb) from public.admission_application_history h where h.tenant_id = a.tenant_id and h.application_id = a.id),
      'approvals', (select coalesce(jsonb_agg(to_jsonb(p) order by p.requested_at), '[]'::jsonb) from public.admission_approvals p where p.tenant_id = a.tenant_id and p.application_id = a.id),
      'submissions', (select coalesce(jsonb_agg(jsonb_build_object('version', s.version, 'form_version_id', s.form_version_id, 'via', s.submitted_via, 'created_at', s.created_at) order by s.version), '[]'::jsonb) from public.admission_application_submissions s where s.tenant_id = a.tenant_id and s.application_id = a.id))
    into r from public.admission_applications a where a.tenant_id = p_tenant and a.id = p_app and a.privacy_erased_at is null;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Row level security and privileges (generated block: tables, then function privileges)
-- ---------------------------------------------------------------------------
alter table public.admission_form_versions enable row level security;
alter table public.admission_form_versions force row level security;
revoke all on public.admission_form_versions from public, anon, authenticated;
grant select on public.admission_form_versions to authenticated;
grant select, insert, update, delete on public.admission_form_versions to service_role;
create policy admission_form_versions_staff_select on public.admission_form_versions for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_application_counters enable row level security;
alter table public.admission_application_counters force row level security;
revoke all on public.admission_application_counters from public, anon, authenticated;
grant select on public.admission_application_counters to authenticated;
grant select, insert, update, delete on public.admission_application_counters to service_role;
create policy admission_application_counters_staff_select on public.admission_application_counters for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_application_guardians enable row level security;
alter table public.admission_application_guardians force row level security;
revoke all on public.admission_application_guardians from public, anon, authenticated;
grant select on public.admission_application_guardians to authenticated;
grant select, insert, update, delete on public.admission_application_guardians to service_role;
create policy admission_application_guardians_staff_select on public.admission_application_guardians for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_application_submissions enable row level security;
alter table public.admission_application_submissions force row level security;
revoke all on public.admission_application_submissions from public, anon, authenticated;
grant select on public.admission_application_submissions to authenticated;
grant select, insert on public.admission_application_submissions to service_role;
create policy admission_application_submissions_staff_select on public.admission_application_submissions for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_application_history enable row level security;
alter table public.admission_application_history force row level security;
revoke all on public.admission_application_history from public, anon, authenticated;
grant select on public.admission_application_history to authenticated;
grant select, insert on public.admission_application_history to service_role;
create policy admission_application_history_staff_select on public.admission_application_history for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_applicant_access enable row level security;
alter table public.admission_applicant_access force row level security;
revoke all on public.admission_applicant_access from public, anon, authenticated;
grant select on public.admission_applicant_access to authenticated;
grant select, insert, update, delete on public.admission_applicant_access to service_role;
create policy admission_applicant_access_staff_select on public.admission_applicant_access for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_approvals enable row level security;
alter table public.admission_approvals force row level security;
revoke all on public.admission_approvals from public, anon, authenticated;
grant select on public.admission_approvals to authenticated;
grant select, insert, update, delete on public.admission_approvals to service_role;
create policy admission_approvals_staff_select on public.admission_approvals for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
revoke all on function private.adm_form_immutable() from public, anon, authenticated;
grant execute on function private.adm_form_immutable() to service_role;
revoke all on function private.adm_form_error(jsonb) from public, anon, authenticated;
grant execute on function private.adm_form_error(jsonb) to service_role;
revoke all on function private.adm_answers_error(jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function private.adm_answers_error(jsonb, jsonb, boolean) to service_role;
revoke all on function private.adm_app_hist(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function private.adm_app_hist(uuid, uuid, text, text, text, uuid) to service_role;
revoke all on function public.admission_form_save(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admission_form_save(uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_form_publish(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_form_publish(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_form_current(uuid) from public, anon, authenticated;
grant execute on function public.admission_form_current(uuid) to service_role;
revoke all on function public.admission_application_start(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_application_start(uuid, uuid, uuid, uuid, uuid) to service_role;
revoke all on function private.adm_app_save(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.adm_app_save(uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_application_save(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admission_application_save(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function private.adm_app_submit(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.adm_app_submit(uuid, uuid, text, uuid) to service_role;
revoke all on function public.admission_application_submit(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_application_submit(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_applicant_access_issue(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.admission_applicant_access_issue(uuid, uuid, uuid, text, integer) to service_role;
revoke all on function public.admission_applicant_access_revoke(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_applicant_access_revoke(uuid, uuid, uuid) to service_role;
revoke all on function private.adm_applicant_app(uuid, text) from public, anon, authenticated;
grant execute on function private.adm_applicant_app(uuid, text) to service_role;
revoke all on function public.admission_applicant_get(uuid, text) from public, anon, authenticated;
grant execute on function public.admission_applicant_get(uuid, text) to service_role;
revoke all on function public.admission_applicant_save(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.admission_applicant_save(uuid, text, jsonb, boolean) to service_role;
revoke all on function public.admission_approval_request(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.admission_approval_request(uuid, uuid, uuid, text, text, jsonb) to service_role;
revoke all on function public.admission_approval_decide(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admission_approval_decide(uuid, uuid, uuid, boolean, text) to service_role;
revoke all on function public.admission_application_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_application_get(uuid, uuid) to service_role;
