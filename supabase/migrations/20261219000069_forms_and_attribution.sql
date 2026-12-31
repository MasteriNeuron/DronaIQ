-- Module 1 final batch 2 (slice 2C): versioned enquiry/application forms, validation, consent records, source attribution and campaigns,
-- spam and abuse protection, and a recoverable, idempotent hand-off to the Admissions CRM.
-- Additive. Every public enquiry now goes through ONE function (site_form_receive); the older site_enquiry_receive keeps its signature and delegates.

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Forms and immutable versions
-- ---------------------------------------------------------------------------------------------------------------------
create table public.site_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_key text not null,
  name text not null,
  purpose text not null,
  status text not null default 'active',
  published_version_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint site_forms_key check (form_key ~ '^[a-z][a-z0-9_]{2,40}$'),
  constraint site_forms_name check (length(btrim(name)) between 1 and 80),
  constraint site_forms_purpose check (purpose in ('admission_enquiry', 'application')),
  constraint site_forms_status check (status in ('active', 'retired')),
  constraint site_forms_unique unique (tenant_id, form_key),
  constraint site_forms_tenant_id_unique unique (tenant_id, id)
);
create table public.site_form_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_id uuid not null,
  version smallint not null,
  state text not null default 'draft',
  schema jsonb not null,
  consents jsonb not null,
  schema_hash text,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  published_by uuid, published_at timestamptz,
  constraint site_form_versions_state check (state in ('draft', 'published', 'superseded')),
  constraint site_form_versions_form_fk foreign key (tenant_id, form_id) references public.site_forms (tenant_id, id) on delete cascade,
  constraint site_form_versions_unique unique (form_id, version),
  constraint site_form_versions_tenant_id_unique unique (tenant_id, id),
  constraint site_form_versions_published check (state = 'draft' or (schema_hash is not null and published_by is not null and published_at is not null))
);
create unique index site_form_versions_one_draft on public.site_form_versions (form_id) where state = 'draft';
create unique index site_form_versions_one_published on public.site_form_versions (form_id) where state = 'published';
alter table public.site_forms add constraint site_forms_published_fk foreign key (tenant_id, published_version_id) references public.site_form_versions (tenant_id, id) deferrable initially deferred;

create table public.site_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  campaign_key text not null,
  name text not null,
  channel text not null default 'other',
  active boolean not null default true,
  starts_on date, ends_on date,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint site_campaigns_key check (campaign_key ~ '^[a-z0-9][a-z0-9_-]{1,59}$'),
  constraint site_campaigns_name check (length(btrim(name)) between 1 and 80),
  constraint site_campaigns_channel check (channel in ('search', 'social', 'email', 'offline', 'referral', 'other')),
  constraint site_campaigns_dates check (starts_on is null or ends_on is null or ends_on >= starts_on),
  constraint site_campaigns_unique unique (tenant_id, campaign_key)
);

-- Receipts gain the form, its version, attribution and the reason for a rejection. Existing receipts stay valid (all new columns are optional).
alter table public.site_form_submissions
  add column form_id uuid, add column form_version_id uuid,
  add column attribution jsonb not null default '{}'::jsonb,
  add column campaign_id uuid references public.site_campaigns(id),
  add column reject_reason text;
alter table public.site_form_submissions
  add constraint site_sub_attr_object check (jsonb_typeof(attribution) = 'object' and pg_column_size(attribution) <= 1500),
  add constraint site_sub_reject_reason check (reject_reason is null or status = 'rejected'),
  add constraint site_sub_version_fk foreign key (tenant_id, form_version_id) references public.site_form_versions (tenant_id, id);
create index site_sub_ip_idx on public.site_form_submissions (tenant_id, ip_hash, created_at desc) where ip_hash is not null;
create index site_sub_hash_idx on public.site_form_submissions (tenant_id, payload_hash, created_at desc);
create index site_sub_campaign_idx on public.site_form_submissions (tenant_id, campaign_id) where campaign_id is not null;

-- The validated answers, kept apart from the receipt so access, retention and purging can be decided separately (Module 37 owns the policy).
create table public.site_form_submission_data (
  submission_id uuid primary key references public.site_form_submissions(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  fields jsonb not null,
  purge_after timestamptz,
  purged_at timestamptz,
  constraint site_form_data_object check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) <= 16000)
);
-- One immutable row per consent decision on a submission.
create table public.site_form_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  submission_id uuid not null references public.site_form_submissions(id) on delete cascade,
  kind text not null,
  granted boolean not null,
  text_version text,
  text_hash text,
  recorded_at timestamptz not null default now(),
  constraint site_form_consents_kind check (kind in ('data_processing', 'marketing', 'communication')),
  constraint site_form_consents_unique unique (submission_id, kind)
);
create function private.site_consent_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'consent records cannot be changed' using errcode = '55000'; end $$;
create trigger site_consent_immutable before update on public.site_form_consents for each row execute function private.site_consent_immutable();

create index site_form_data_tenant_idx on public.site_form_submission_data (tenant_id, purge_after) where purged_at is null;
create index site_form_consents_tenant_idx on public.site_form_consents (tenant_id, submission_id);

-- Published and superseded versions never change and are never deleted.
create function private.site_form_version_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.state <> 'draft' then raise exception 'published form versions cannot be deleted' using errcode = '55000'; end if;
    return old;
  end if;
  if old.state <> 'draft' then
    if new.schema is distinct from old.schema or new.consents is distinct from old.consents or new.version <> old.version or new.form_id <> old.form_id or new.tenant_id <> old.tenant_id
       or new.schema_hash is distinct from old.schema_hash or new.published_at is distinct from old.published_at
       or not (new.state = old.state or (old.state = 'published' and new.state = 'superseded')) then
      raise exception 'a published form version cannot be changed' using errcode = '55000';
    end if;
  end if;
  return new;
end $$;
create trigger site_form_version_guard before update or delete on public.site_form_versions for each row execute function private.site_form_version_guard();

-- RLS: forced everywhere; every read and write goes through the functions below.
alter table public.site_forms enable row level security;               alter table public.site_forms force row level security;
alter table public.site_form_versions enable row level security;       alter table public.site_form_versions force row level security;
alter table public.site_campaigns enable row level security;           alter table public.site_campaigns force row level security;
alter table public.site_form_submission_data enable row level security; alter table public.site_form_submission_data force row level security;
alter table public.site_form_consents enable row level security;       alter table public.site_form_consents force row level security;
revoke all on public.site_forms, public.site_form_versions, public.site_campaigns, public.site_form_submission_data, public.site_form_consents from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Schema rules and validation. The database is the authority; the application only produces friendlier messages.
-- ---------------------------------------------------------------------------------------------------------------------
create function private.site_form_builtin_schema() returns jsonb language sql immutable set search_path = '' as $$
  select '{"fields":[
    {"key":"parent_name","label":"Parent or guardian name","type":"text","required":true,"max":80},
    {"key":"phone","label":"Mobile number","type":"phone","required":true},
    {"key":"child_name","label":"Student name","type":"text","required":true,"max":80},
    {"key":"class_applying","label":"Class applying for","type":"text","required":true,"max":20},
    {"key":"email","label":"Email","type":"email","required":false},
    {"key":"message","label":"Message","type":"textarea","required":false,"max":1000}]}'::jsonb
$$;

create function private.site_form_schema_check(p_schema jsonb, p_purpose text) returns void
language plpgsql set search_path = '' as $$
declare f jsonb; k text; t text; o jsonb; p text; seen text[] := array[]::text[]; need text; i integer;
begin
  if jsonb_typeof(p_schema) <> 'object' or jsonb_typeof(p_schema -> 'fields') <> 'array' or pg_column_size(p_schema) > 20000 then
    raise exception 'the form needs a list of fields' using errcode = '22023'; end if;
  if jsonb_array_length(p_schema -> 'fields') not between 1 and 30 then raise exception 'a form has between 1 and 30 fields' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p_schema -> 'fields') loop
    if jsonb_typeof(f) <> 'object' then raise exception 'each field must be an object' using errcode = '22023'; end if;
    k := f ->> 'key'; t := f ->> 'type';
    if k is null or k !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'bad field key' using errcode = '22023'; end if;
    if k = any (seen) then raise exception 'duplicate field key %', k using errcode = '22023'; end if;
    seen := seen || k;
    if t is null or t not in ('text', 'phone', 'email', 'select', 'textarea', 'checkbox', 'date') then raise exception 'bad field type for %', k using errcode = '22023'; end if;
    if jsonb_typeof(f -> 'label') is distinct from 'string' or length(btrim(f ->> 'label')) not between 1 and 120 then raise exception 'field % needs a label', k using errcode = '22023'; end if;
    if f ? 'required' and jsonb_typeof(f -> 'required') <> 'boolean' then raise exception 'required must be true or false' using errcode = '22023'; end if;
    if f ? 'max' and (jsonb_typeof(f -> 'max') <> 'number' or (f ->> 'max')::numeric not between 1 and 2000 or (f ->> 'max')::numeric <> trunc((f ->> 'max')::numeric)) then
      raise exception 'bad max length for %', k using errcode = '22023'; end if;
    if t = 'select' then
      o := f -> 'options';
      if jsonb_typeof(o) is distinct from 'array' or jsonb_array_length(o) not between 2 and 30
         or exists (select 1 from jsonb_array_elements(o) e where jsonb_typeof(e) <> 'string' or length(e #>> '{}') not between 1 and 80) then
        raise exception 'a choice field needs 2 to 30 options' using errcode = '22023'; end if;
    end if;
    if f ? 'pattern' then
      p := f ->> 'pattern';
      if jsonb_typeof(f -> 'pattern') <> 'string' or length(p) > 120 then raise exception 'bad pattern for %', k using errcode = '22023'; end if;
      begin perform '' ~ p; exception when others then raise exception 'pattern for % is not valid', k using errcode = '22023'; end;
    end if;
  end loop;
  -- Forms that feed the Admissions CRM must carry the four things a lead cannot exist without.
  foreach need in array array['parent_name:text', 'phone:phone', 'child_name:text', 'class_applying:text,select'] loop
    if not exists (select 1 from jsonb_array_elements(p_schema -> 'fields') x
                    where x ->> 'key' = split_part(need, ':', 1) and (x ->> 'type') = any (string_to_array(split_part(need, ':', 2), ',')) and (x -> 'required') = 'true'::jsonb) then
      raise exception 'a % form must have a required % field', p_purpose, split_part(need, ':', 1) using errcode = '22023'; end if;
  end loop;
  i := 0;
end $$;

create function private.site_form_consents_check(p_consents jsonb) returns void
language plpgsql set search_path = '' as $$
declare c jsonb; kinds text[] := array[]::text[];
begin
  if jsonb_typeof(p_consents) <> 'array' or jsonb_array_length(p_consents) not between 1 and 3 then raise exception 'a form needs 1 to 3 consent statements' using errcode = '22023'; end if;
  for c in select * from jsonb_array_elements(p_consents) loop
    if jsonb_typeof(c) <> 'object' or (c ->> 'kind') is null or (c ->> 'kind') not in ('data_processing', 'marketing', 'communication') or (c ->> 'kind') = any (kinds) then
      raise exception 'bad or repeated consent kind' using errcode = '22023'; end if;
    kinds := kinds || (c ->> 'kind');
    if jsonb_typeof(c -> 'required') is distinct from 'boolean' or jsonb_typeof(c -> 'text') is distinct from 'string' or length(btrim(c ->> 'text')) not between 20 and 1000 then
      raise exception 'each consent needs wording of 20 to 1000 characters and a required flag' using errcode = '22023'; end if;
  end loop;
  if not exists (select 1 from jsonb_array_elements(p_consents) x where x ->> 'kind' = 'data_processing' and (x -> 'required') = 'true'::jsonb) then
    raise exception 'a form needs a required data-processing consent' using errcode = '22023'; end if;
end $$;

-- Returns the cleaned answers (only known fields, trimmed). Messages name the field and the rule, never the value.
create function private.site_form_validate(p_schema jsonb, p_fields jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare f jsonb; k text; t text; v jsonb; s text; mx integer; res jsonb := '{}'::jsonb; bad text; d date;
begin
  if jsonb_typeof(p_fields) <> 'object' or pg_column_size(p_fields) > 16000 then raise exception 'the answers must be a small object' using errcode = '22023'; end if;
  select x into bad from jsonb_object_keys(p_fields) x where not exists (select 1 from jsonb_array_elements(p_schema -> 'fields') y where y ->> 'key' = x) limit 1;
  if bad is not null then raise exception 'unknown field %', left(bad, 40) using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p_schema -> 'fields') loop
    k := f ->> 'key'; t := f ->> 'type'; v := p_fields -> k;
    if t = 'checkbox' then
      if v is not null and jsonb_typeof(v) <> 'boolean' then raise exception 'field % must be true or false', k using errcode = '22023'; end if;
      if (f -> 'required') = 'true'::jsonb and v is distinct from 'true'::jsonb then raise exception 'field % is required', k using errcode = '22023'; end if;
      if v is not null then res := res || jsonb_build_object(k, v); end if;
      continue;
    end if;
    if v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') then
      if (f -> 'required') = 'true'::jsonb then raise exception 'field % is required', k using errcode = '22023'; end if;
      continue;
    end if;
    if jsonb_typeof(v) <> 'string' then raise exception 'field % must be text', k using errcode = '22023'; end if;
    s := btrim(v #>> '{}');
    mx := coalesce((f ->> 'max')::integer, case t when 'textarea' then 2000 when 'email' then 254 when 'phone' then 20 when 'date' then 10 when 'select' then 80 else 120 end);
    if length(s) > mx then raise exception 'field % is longer than % characters', k, mx using errcode = '22023'; end if;
    if t = 'textarea' then if s ~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]' then raise exception 'field % has control characters', k using errcode = '22023'; end if;
    elsif s ~ '[\x00-\x1F\x7F]' then raise exception 'field % has control characters', k using errcode = '22023'; end if;
    if t = 'phone' and s !~ '^\+?[0-9]{10,13}$' then raise exception 'field % is not a valid phone number', k using errcode = '22023'; end if;
    if t = 'email' and s !~ '^[^@[:space:]]{1,64}@[^@[:space:]]+\.[^@[:space:]]{2,}$' then raise exception 'field % is not a valid email', k using errcode = '22023'; end if;
    if t = 'select' and not exists (select 1 from jsonb_array_elements_text(f -> 'options') o where o = s) then raise exception 'field % is not one of the choices', k using errcode = '22023'; end if;
    if t = 'date' then
      if s !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'field % must be a date (YYYY-MM-DD)', k using errcode = '22023'; end if;
      begin d := s::date; exception when others then raise exception 'field % is not a real date', k using errcode = '22023'; end;
    end if;
    if f ? 'pattern' and s !~ (f ->> 'pattern') then raise exception 'field % is not in the expected format', k using errcode = '22023'; end if;
    res := res || jsonb_build_object(k, s);
  end loop;
  return res;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Authoring: editors write drafts, the principal publishes. A published version never changes; a new draft becomes the next version.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_form_save_draft(p_actor uuid, p_tenant uuid, p_form_key text, p_name text, p_purpose text, p_schema jsonb, p_consents jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare f public.site_forms; v public.site_form_versions;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_form_key is null or p_form_key !~ '^[a-z][a-z0-9_]{2,40}$' then raise exception 'bad form key' using errcode = '22023'; end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then raise exception 'a form needs a name' using errcode = '22023'; end if;
  if p_purpose not in ('admission_enquiry', 'application') then raise exception 'bad purpose' using errcode = '22023'; end if;
  perform private.site_form_schema_check(p_schema, p_purpose);
  perform private.site_form_consents_check(p_consents);
  insert into public.site_forms (tenant_id, form_key, name, purpose, created_by) values (p_tenant, p_form_key, btrim(p_name), p_purpose, p_actor) on conflict (tenant_id, form_key) do nothing;
  select * into f from public.site_forms where tenant_id = p_tenant and form_key = p_form_key for update;
  if f.status = 'retired' then raise exception 'this form is retired' using errcode = '55000'; end if;
  if f.purpose <> p_purpose then raise exception 'the purpose of a form cannot change' using errcode = '55000'; end if;
  update public.site_forms set name = btrim(p_name), updated_at = now() where id = f.id;
  select * into v from public.site_form_versions where form_id = f.id and state = 'draft' for update;
  if v.id is null then
    insert into public.site_form_versions (tenant_id, form_id, version, schema, consents, created_by)
      values (p_tenant, f.id, coalesce((select max(version) from public.site_form_versions where form_id = f.id), 0) + 1, p_schema, p_consents, p_actor) returning * into v;
  else
    update public.site_form_versions set schema = p_schema, consents = p_consents, updated_at = now() where id = v.id;
  end if;
  perform private.audit(p_tenant, 'site.form_draft_saved', 'site_form', f.id::text, jsonb_build_object('version', v.version), p_actor, private.site_role(p_tenant, p_actor));
  return v.id;
end $$;

create function public.site_form_publish(p_actor uuid, p_tenant uuid, p_version uuid) returns smallint
language plpgsql security definer set search_path = '' as $$
declare v public.site_form_versions; f public.site_forms; v_consents jsonb;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into f from public.site_forms where tenant_id = p_tenant and id = (select form_id from public.site_form_versions where id = p_version and tenant_id = p_tenant) for update;
  if f.id is null then raise exception 'form version not found' using errcode = 'P0404'; end if;
  select * into v from public.site_form_versions where id = p_version for update;
  if v.state <> 'draft' then raise exception 'only a draft can be published' using errcode = '55000'; end if;
  if f.status = 'retired' then raise exception 'this form is retired' using errcode = '55000'; end if;
  perform private.site_form_schema_check(v.schema, f.purpose);
  perform private.site_form_consents_check(v.consents);
  select jsonb_agg(c || jsonb_build_object('version', 'v' || v.version) order by ord) into v_consents from jsonb_array_elements(v.consents) with ordinality as t(c, ord);
  update public.site_form_versions set state = 'superseded' where form_id = f.id and state = 'published';
  update public.site_form_versions set state = 'published', consents = v_consents, schema_hash = encode(sha256(convert_to(v.schema::text || v_consents::text, 'UTF8')), 'hex'), published_by = p_actor, published_at = now(), updated_at = now() where id = v.id;
  update public.site_forms set published_version_id = v.id, updated_at = now() where id = f.id;
  perform private.audit(p_tenant, 'site.form_published', 'site_form', f.id::text, jsonb_build_object('version', v.version), p_actor, private.site_role(p_tenant, p_actor));
  return v.version;
end $$;

create function public.site_form_retire(p_actor uuid, p_tenant uuid, p_form uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.site_forms set status = 'retired', updated_at = now() where id = p_form and tenant_id = p_tenant and status = 'active';
  if not found then raise exception 'active form not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant, 'site.form_retired', 'site_form', p_form::text, '{}'::jsonb, p_actor, private.site_role(p_tenant, p_actor));
end $$;

create function public.site_form_list(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'form_key', f.form_key, 'name', f.name, 'purpose', f.purpose, 'status', f.status,
      'published_version', (select version from public.site_form_versions where id = f.published_version_id),
      'draft', (select jsonb_build_object('id', d.id, 'version', d.version, 'schema', d.schema, 'consents', d.consents) from public.site_form_versions d where d.form_id = f.id and d.state = 'draft'),
      'published', (select jsonb_build_object('id', p.id, 'version', p.version, 'schema', p.schema, 'consents', p.consents) from public.site_form_versions p where p.id = f.published_version_id)) order by f.form_key)
    from public.site_forms f where f.tenant_id = p_tenant), '[]'::jsonb);
end $$;

-- What the public page needs to draw the form. A school with no published form of its own gets the original enquiry form (version 1).
create function public.site_public_form(p_tenant uuid, p_form_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f public.site_forms; v public.site_form_versions;
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant and t.status <> 'suspended') then return null; end if;
  select * into f from public.site_forms where tenant_id = p_tenant and form_key = p_form_key;
  if f.id is not null then
    if f.status <> 'active' then return null; end if;
    select * into v from public.site_form_versions where id = f.published_version_id and state = 'published';
    if v.id is null then return null; end if;
    return jsonb_build_object('form_key', f.form_key, 'name', f.name, 'purpose', f.purpose, 'version', v.version, 'schema', v.schema, 'consents', v.consents, 'builtin', false);
  end if;
  if p_form_key = 'admission_enquiry' then
    return jsonb_build_object('form_key', 'admission_enquiry', 'name', 'Admission enquiry', 'purpose', 'admission_enquiry', 'version', 1, 'schema', private.site_form_builtin_schema(),
      'consents', jsonb_build_array(jsonb_build_object('kind', 'data_processing', 'required', false, 'text', 'The school may contact you about this enquiry.', 'version', 'builtin-1')), 'builtin', true);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Intake: validation, consent records, attribution, abuse control and the CRM event, in ONE transaction.
-- ---------------------------------------------------------------------------------------------------------------------
create function private.site_form_reject(p_tenant uuid, p_idem text, p_form uuid, p_version uuid, p_ver smallint, p_key text, p_reason text, p_ip_hash text, p_page text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.site_form_submissions (tenant_id, idempotency_key, status, reject_reason, form_key, form_version, form_id, form_version_id, page_slug, payload_hash, ip_hash)
    values (p_tenant, p_idem, 'rejected', p_reason, p_key, p_ver, p_form, p_version, left(p_page, 120), encode(sha256(convert_to('rejected:' || p_idem, 'UTF8')), 'hex'), p_ip_hash)
    on conflict (tenant_id, idempotency_key) do nothing returning id into v_id;
  return jsonb_build_object('submission_id', v_id, 'status', 'rejected', 'reason', p_reason, 'replayed', false);
end $$;

create function public.site_form_receive(p_tenant uuid, p_form_key text, p_idem text, p_fields jsonb, p_consents jsonb, p_utm jsonb, p_attribution jsonb,
  p_page_slug text, p_referrer_host text, p_ip_hash text, p_trap boolean, p_dwell_ms integer, p_builtin_consent_version text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.site_forms; v public.site_form_versions; v_schema jsonb; v_consents jsonb; v_purpose text; v_vid uuid; v_fid uuid; v_ver smallint;
  ex record; v_fields jsonb; v_hash text; v_utm jsonb := '{}'::jsonb; v_attr jsonb := '{}'::jsonb; k text; cn jsonb; v_granted boolean;
  v_id uuid; v_corr uuid; v_ev uuid; v_camp uuid; v_text text; v_links integer; v_payload jsonb; v_dp boolean := false;
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant and t.status <> 'suspended') then raise exception 'school not found' using errcode = 'P0404'; end if;
  if p_idem is null or length(p_idem) < 8 or length(p_idem) > 120 then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select id, status into ex from public.site_form_submissions where tenant_id = p_tenant and idempotency_key = p_idem;
  if found then return jsonb_build_object('submission_id', ex.id, 'status', ex.status, 'replayed', true); end if;

  select * into f from public.site_forms where tenant_id = p_tenant and form_key = p_form_key;
  if f.id is not null then
    if f.status <> 'active' then raise exception 'this form is closed' using errcode = 'P0404'; end if;
    select * into v from public.site_form_versions where id = f.published_version_id and state = 'published';
    if v.id is null then raise exception 'this form is not published' using errcode = 'P0404'; end if;
    v_schema := v.schema; v_consents := v.consents; v_purpose := f.purpose; v_vid := v.id; v_fid := f.id; v_ver := v.version;
  elsif p_form_key = 'admission_enquiry' then
    v_schema := private.site_form_builtin_schema(); v_purpose := 'admission_enquiry'; v_ver := 1;
    v_consents := jsonb_build_array(jsonb_build_object('kind', 'data_processing', 'required', false, 'version', left(coalesce(p_builtin_consent_version, 'builtin-1'), 40)));
  else
    raise exception 'form not found' using errcode = 'P0404';
  end if;

  -- Abuse control. A filled trap or an implausibly fast post is recorded and refused; floods are refused without writing more rows.
  if p_trap is true then return private.site_form_reject(p_tenant, p_idem, v_fid, v_vid, v_ver, p_form_key, 'trap', p_ip_hash, p_page_slug); end if;
  if p_dwell_ms is not null and p_dwell_ms < 1500 then return private.site_form_reject(p_tenant, p_idem, v_fid, v_vid, v_ver, p_form_key, 'too_fast', p_ip_hash, p_page_slug); end if;
  if p_ip_hash is not null and (select count(*) from public.site_form_submissions where tenant_id = p_tenant and ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 5 then
    return jsonb_build_object('submission_id', null, 'status', 'rejected', 'reason', 'rate_limited', 'replayed', false); end if;
  if (select count(*) from public.site_form_submissions where tenant_id = p_tenant and created_at > now() - interval '10 minutes') >= 300 then
    return jsonb_build_object('submission_id', null, 'status', 'rejected', 'reason', 'flood', 'replayed', false); end if;

  v_fields := private.site_form_validate(v_schema, p_fields);

  select string_agg(value, ' ') into v_text from jsonb_each_text(v_fields);
  v_links := (length(lower(coalesce(v_text, ''))) - length(replace(lower(coalesce(v_text, '')), 'http', ''))) / 4 + (length(lower(coalesce(v_text, ''))) - length(replace(lower(coalesce(v_text, '')), 'www.', ''))) / 4;
  if v_links > 2 then return private.site_form_reject(p_tenant, p_idem, v_fid, v_vid, v_ver, p_form_key, 'links', p_ip_hash, p_page_slug); end if;

  -- The same answers sent again within a day (another tab, a retry with a new key) are the same enquiry.
  v_hash := encode(sha256(convert_to(p_form_key || ':' || v_fields::text, 'UTF8')), 'hex');
  select id, status into ex from public.site_form_submissions where tenant_id = p_tenant and payload_hash = v_hash and status in ('queued', 'delivered') and created_at > now() - interval '24 hours' order by created_at limit 1;
  if found then return jsonb_build_object('submission_id', ex.id, 'status', ex.status, 'replayed', true); end if;

  -- Consent: every required statement must be granted, and what was granted is recorded against the exact wording.
  for cn in select * from jsonb_array_elements(v_consents) loop
    v_granted := exists (select 1 from jsonb_array_elements(coalesce(p_consents, '[]'::jsonb)) x where x ->> 'kind' = cn ->> 'kind' and (x -> 'granted') = 'true'::jsonb);
    if (cn -> 'required') = 'true'::jsonb and not v_granted then raise exception 'consent_required: %', cn ->> 'kind' using errcode = '22023'; end if;
    if cn ->> 'kind' = 'data_processing' then v_dp := v_granted; end if;
  end loop;

  foreach k in array array['source', 'medium', 'campaign', 'term', 'content'] loop
    if p_utm ? k and jsonb_typeof(p_utm -> k) = 'string' and length(btrim(p_utm ->> k)) > 0 then v_utm := v_utm || jsonb_build_object(k, left(btrim(p_utm ->> k), 100)); end if;
  end loop;
  if jsonb_typeof(p_attribution) = 'object' then
    if jsonb_typeof(p_attribution -> 'landing_page') = 'string' and (p_attribution ->> 'landing_page') ~ '^[a-z0-9/_-]{0,120}$' then v_attr := v_attr || jsonb_build_object('landing_page', p_attribution ->> 'landing_page'); end if;
    if (p_attribution ->> 'click_id_kind') in ('gclid', 'fbclid', 'msclkid', 'ttclid') then v_attr := v_attr || jsonb_build_object('click_id_kind', p_attribution ->> 'click_id_kind'); end if;
    if jsonb_typeof(p_attribution -> 'entry_referrer_host') = 'string' and (p_attribution ->> 'entry_referrer_host') ~ '^[a-z0-9.-]{1,120}$' then v_attr := v_attr || jsonb_build_object('entry_referrer_host', p_attribution ->> 'entry_referrer_host'); end if;
  end if;
  if v_utm ? 'campaign' then
    select id into v_camp from public.site_campaigns where tenant_id = p_tenant and campaign_key = lower(v_utm ->> 'campaign') and active
       and (starts_on is null or starts_on <= current_date) and (ends_on is null or ends_on >= current_date) limit 1;
  end if;

  insert into public.site_form_submissions (tenant_id, idempotency_key, form_key, form_version, form_id, form_version_id, page_slug, utm, attribution, campaign_id, referrer_host,
                                            consent, consent_text_version, payload_hash, ip_hash)
    values (p_tenant, p_idem, p_form_key, v_ver, v_fid, v_vid, left(p_page_slug, 120), v_utm, v_attr, v_camp, left(p_referrer_host, 120), v_dp,
            (select c ->> 'version' from jsonb_array_elements(v_consents) c where c ->> 'kind' = 'data_processing' limit 1), v_hash, p_ip_hash)
    returning id, correlation_id into v_id, v_corr;
  insert into public.site_form_submission_data (submission_id, tenant_id, fields) values (v_id, p_tenant, v_fields);
  insert into public.site_form_consents (tenant_id, submission_id, kind, granted, text_version, text_hash)
    select p_tenant, v_id, c ->> 'kind', exists (select 1 from jsonb_array_elements(coalesce(p_consents, '[]'::jsonb)) x where x ->> 'kind' = c ->> 'kind' and (x -> 'granted') = 'true'::jsonb),
           c ->> 'version', case when c ? 'text' then encode(sha256(convert_to(c ->> 'text', 'UTF8')), 'hex') end
      from jsonb_array_elements(v_consents) c;

  v_payload := jsonb_build_object('parent_name', v_fields -> 'parent_name', 'phone', v_fields -> 'phone', 'child_name', v_fields -> 'child_name', 'class_applying', v_fields -> 'class_applying',
      'source', 'website', 'submission_id', v_id, 'utm', v_utm, 'correlation_id', v_corr, 'form_key', p_form_key, 'form_version', v_ver, 'purpose', v_purpose);
  if v_fields ? 'email' then v_payload := v_payload || jsonb_build_object('email', v_fields -> 'email'); end if;
  if v_fields ? 'message' then v_payload := v_payload || jsonb_build_object('message', v_fields -> 'message'); end if;
  if (v_fields - 'parent_name' - 'phone' - 'child_name' - 'class_applying' - 'email' - 'message') <> '{}'::jsonb then
    v_payload := v_payload || jsonb_build_object('extra', v_fields - 'parent_name' - 'phone' - 'child_name' - 'class_applying' - 'email' - 'message'); end if;
  v_ev := public.emit_domain_event(p_tenant, 'admission.lead.created', v_payload, 'admission.lead:' || p_idem);
  update public.site_form_submissions set event_id = v_ev where id = v_id;
  return jsonb_build_object('submission_id', v_id, 'status', 'queued', 'replayed', false, 'form_version', v_ver);
end $$;

-- The original entry point keeps its signature and now goes through the same rules (and the same abuse control and consent record).
create or replace function public.site_enquiry_receive(p_tenant uuid, p_idem text, p_fields jsonb, p_utm jsonb, p_page_slug text, p_referrer_host text, p_consent boolean, p_consent_version text, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.site_form_receive(p_tenant, 'admission_enquiry', p_idem, p_fields, jsonb_build_array(jsonb_build_object('kind', 'data_processing', 'granted', coalesce(p_consent, false))),
                                  p_utm, '{}'::jsonb, p_page_slug, p_referrer_host, p_ip_hash, false, null, p_consent_version);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Staff: read one submission, campaigns, attribution report, hand-off health, recovery, retention
-- ---------------------------------------------------------------------------------------------------------------------
create function public.site_submission_get(p_actor uuid, p_tenant uuid, p_submission uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.site_form_submissions; d public.site_form_submission_data;
begin
  if not private.site_can_approve(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.site_form_submissions where id = p_submission and tenant_id = p_tenant;
  if s.id is null then raise exception 'submission not found' using errcode = 'P0404'; end if;
  select * into d from public.site_form_submission_data where submission_id = s.id;
  perform private.audit(p_tenant, 'site.submission_read', 'site_form_submission', s.id::text, '{}'::jsonb, p_actor, private.site_role(p_tenant, p_actor));
  return jsonb_build_object('id', s.id, 'form_key', s.form_key, 'form_version', s.form_version, 'status', s.status, 'attempts', s.attempts, 'last_error', s.last_error, 'created_at', s.created_at,
    'utm', s.utm, 'attribution', s.attribution, 'campaign_id', s.campaign_id, 'lead_id', s.lead_id,
    'fields', case when d.purged_at is null then d.fields end, 'purged', d.purged_at is not null,
    'consents', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'granted', c.granted, 'text_version', c.text_version, 'text_hash', c.text_hash, 'recorded_at', c.recorded_at) order by c.kind) from public.site_form_consents c where c.submission_id = s.id), '[]'::jsonb));
end $$;

create function public.site_campaign_upsert(p_actor uuid, p_tenant uuid, p_key text, p_name text, p_channel text, p_active boolean, p_starts date, p_ends date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.site_campaigns (tenant_id, campaign_key, name, channel, active, starts_on, ends_on, created_by)
    values (p_tenant, lower(p_key), btrim(p_name), coalesce(p_channel, 'other'), coalesce(p_active, true), p_starts, p_ends, p_actor)
    on conflict (tenant_id, campaign_key) do update set name = excluded.name, channel = excluded.channel, active = excluded.active, starts_on = excluded.starts_on, ends_on = excluded.ends_on, updated_at = now()
    returning id into v_id;
  perform private.audit(p_tenant, 'site.campaign_saved', 'site_campaign', v_id::text, jsonb_build_object('key', lower(p_key)), p_actor, private.site_role(p_tenant, p_actor));
  return v_id;
end $$;

create function public.site_campaign_list(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'key', campaign_key, 'name', name, 'channel', channel, 'active', active, 'starts_on', starts_on, 'ends_on', ends_on) order by campaign_key)
                     from (select * from public.site_campaigns where tenant_id = p_tenant order by campaign_key limit 200) x), '[]'::jsonb);
end $$;

-- Counts only (no personal data). Dates are UTC days; at most one year at a time.
create function public.site_attribution_report(p_actor uuid, p_tenant uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := p_from::timestamptz; v_to timestamptz := (p_to + 1)::timestamptz;
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'choose a range of at most 366 days' using errcode = '22023'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.site_form_submissions where tenant_id = p_tenant and status <> 'rejected' and created_at >= v_from and created_at < v_to),
    'by_source', coalesce((select jsonb_agg(jsonb_build_object('source', q.src, 'medium', q.med, 'total', q.total, 'delivered', q.delivered, 'queued', q.queued, 'failed', q.failed) order by q.total desc) from (
        select coalesce(utm ->> 'source', '(direct)') src, coalesce(utm ->> 'medium', '(none)') med, count(*) total,
               count(*) filter (where status = 'delivered') delivered, count(*) filter (where status = 'queued') queued, count(*) filter (where status = 'failed') failed
          from public.site_form_submissions where tenant_id = p_tenant and status <> 'rejected' and created_at >= v_from and created_at < v_to group by 1, 2 order by 3 desc limit 50) q), '[]'::jsonb),
    'by_campaign', coalesce((select jsonb_agg(jsonb_build_object('campaign', q.campaign_key, 'name', q.name, 'channel', q.channel, 'total', q.total, 'delivered', q.delivered) order by q.total desc) from (
        select c.campaign_key, c.name, c.channel, count(*) total, count(*) filter (where s.status = 'delivered') delivered
          from public.site_form_submissions s join public.site_campaigns c on c.id = s.campaign_id and c.tenant_id = s.tenant_id
         where s.tenant_id = p_tenant and s.status <> 'rejected' and s.created_at >= v_from and s.created_at < v_to group by c.campaign_key, c.name, c.channel order by 4 desc limit 50) q), '[]'::jsonb),
    'unregistered_campaigns', (select count(*) from public.site_form_submissions where tenant_id = p_tenant and status <> 'rejected' and utm ? 'campaign' and campaign_id is null and created_at >= v_from and created_at < v_to),
    'rejected', coalesce((select jsonb_object_agg(reject_reason, n) from (select reject_reason, count(*) n from public.site_form_submissions where tenant_id = p_tenant and status = 'rejected' and created_at >= v_from and created_at < v_to group by 1) q), '{}'::jsonb));
end $$;

create function public.site_enquiry_health(p_actor uuid, p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_edit_school_site(p_tenant, p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'last_30_days', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.site_form_submissions where tenant_id = p_tenant and created_at > now() - interval '30 days' group by 1) q),
    'oldest_queued_seconds', (select extract(epoch from now() - min(created_at))::bigint from public.site_form_submissions where tenant_id = p_tenant and status = 'queued'),
    'dead_lettered_events', (select count(*) from public.site_form_submissions s join public.domain_events e on e.id = s.event_id where s.tenant_id = p_tenant and e.status = 'dead_letter'),
    'rejected_7_days', (select coalesce(jsonb_object_agg(reject_reason, n), '{}'::jsonb) from (select reject_reason, count(*) n from public.site_form_submissions where tenant_id = p_tenant and status = 'rejected' and created_at > now() - interval '7 days' group by 1) q));
end $$;

-- Cron: make the receipt agree with the outbox. A dead-lettered event is a failed hand-off (operators can requeue it); an event the CRM already
-- processed but whose receipt was never updated (a crash between the two) is delivered. Both are safe to repeat.
create function public.site_enquiry_reconcile(p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_failed integer; n_delivered integer;
begin
  with t as (select s.id, e.last_error from public.site_form_submissions s join public.domain_events e on e.id = s.event_id
              where s.status = 'queued' and e.status = 'dead_letter' order by s.created_at limit greatest(1, least(p_limit, 500)) for update of s skip locked)
  update public.site_form_submissions s set status = 'failed', last_error = left(coalesce(t.last_error, 'dead-lettered'), 300) from t where s.id = t.id;
  get diagnostics n_failed = row_count;
  with t as (select s.id from public.site_form_submissions s join public.domain_events e on e.id = s.event_id
              where s.status = 'queued' and e.status = 'processed' order by s.created_at limit greatest(1, least(p_limit, 500)) for update of s skip locked)
  update public.site_form_submissions s set status = 'delivered', delivered_at = now(), last_error = null from t where s.id = t.id;
  get diagnostics n_delivered = row_count;
  return jsonb_build_object('failed', n_failed, 'delivered', n_delivered);
end $$;

-- Retention: answers are erased once a school-set date has passed. No date is invented here; Module 37 supplies the policy that sets purge_after.
create function public.site_form_data_purge(p_limit integer default 500) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with t as (select submission_id from public.site_form_submission_data where purge_after is not null and purge_after <= now() and purged_at is null order by purge_after limit greatest(1, least(p_limit, 1000)) for update skip locked)
  update public.site_form_submission_data d set fields = '{}'::jsonb, purged_at = now() from t where d.submission_id = t.submission_id;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function private.site_consent_immutable() from public, anon, authenticated;
revoke all on function private.site_form_version_guard() from public, anon, authenticated;
revoke all on function private.site_form_builtin_schema() from public, anon, authenticated;
grant execute on function private.site_form_builtin_schema() to service_role;
revoke all on function private.site_form_schema_check(jsonb, text) from public, anon, authenticated;
grant execute on function private.site_form_schema_check(jsonb, text) to service_role;
revoke all on function private.site_form_consents_check(jsonb) from public, anon, authenticated;
grant execute on function private.site_form_consents_check(jsonb) to service_role;
revoke all on function private.site_form_validate(jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.site_form_validate(jsonb, jsonb) to service_role;
revoke all on function private.site_form_reject(uuid, text, uuid, uuid, smallint, text, text, text, text) from public, anon, authenticated;
grant execute on function private.site_form_reject(uuid, text, uuid, uuid, smallint, text, text, text, text) to service_role;
revoke all on function public.site_form_save_draft(uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.site_form_save_draft(uuid, uuid, text, text, text, jsonb, jsonb) to service_role;
revoke all on function public.site_form_publish(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_form_publish(uuid, uuid, uuid) to service_role;
revoke all on function public.site_form_retire(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_form_retire(uuid, uuid, uuid) to service_role;
revoke all on function public.site_form_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_form_list(uuid, uuid) to service_role;
revoke all on function public.site_public_form(uuid, text) from public, anon, authenticated;
grant execute on function public.site_public_form(uuid, text) to service_role;
revoke all on function public.site_form_receive(uuid, text, text, jsonb, jsonb, jsonb, jsonb, text, text, text, boolean, integer, text) from public, anon, authenticated;
grant execute on function public.site_form_receive(uuid, text, text, jsonb, jsonb, jsonb, jsonb, text, text, text, boolean, integer, text) to service_role;
revoke all on function public.site_enquiry_receive(uuid, text, jsonb, jsonb, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.site_enquiry_receive(uuid, text, jsonb, jsonb, text, text, boolean, text, text) to service_role;
revoke all on function public.site_submission_get(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_submission_get(uuid, uuid, uuid) to service_role;
revoke all on function public.site_campaign_upsert(uuid, uuid, text, text, text, boolean, date, date) from public, anon, authenticated;
grant execute on function public.site_campaign_upsert(uuid, uuid, text, text, text, boolean, date, date) to service_role;
revoke all on function public.site_campaign_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_campaign_list(uuid, uuid) to service_role;
revoke all on function public.site_attribution_report(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.site_attribution_report(uuid, uuid, date, date) to service_role;
revoke all on function public.site_enquiry_health(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_enquiry_health(uuid, uuid) to service_role;
revoke all on function public.site_enquiry_reconcile(integer) from public, anon, authenticated;
grant execute on function public.site_enquiry_reconcile(integer) to service_role;
revoke all on function public.site_form_data_purge(integer) from public, anon, authenticated;
grant execute on function public.site_form_data_purge(integer) to service_role;
