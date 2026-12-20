-- DronaIQ Module 25 / 025003: the document vault.
-- Secure storage records, versions, categories, sharing, expiry, access audit, the reference contract for other modules (M17) and the
-- attachment contract for messages (M18). Additive: no existing table or function is changed.
--
-- Rules this file enforces in the database, not in the app:
--  * private by default; every read goes through docs_decide (role, visibility, share, guardian link, campus scope);
--  * a version is only "active" after the server has read the stored object back and its size and SHA-256 match what was declared;
--  * versions are never edited or deleted, a replacement supersedes the old one;
--  * every sensitive read, denial, share and administrative change is written to an append-only log;
--  * storage keys never leave the server: callers get a short-lived signed URL, messages get an expiring recipient-bound token.
--
-- Other modules, used only when present (checked with to_regprocedure, so this migration applies on the baseline alone):
--  * Module 4  private.fam_access_reason(tenant, student, guardian, category, mode)  verified custody and category grants
--  * Module 28 private.campus_allows_user(tenant, user, campus)                      campus scope, campuses.code = documents.campus_code

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.documents (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  campus_code        text not null default '' check (char_length(campus_code) <= 32),
  title              text not null check (char_length(btrim(title)) between 1 and 200),
  category           text not null check (category in ('identity','academic','medical','transfer','fee','certificate','hr','procurement','asset','library','legal','general')),
  subject_kind       text not null default 'school' check (subject_kind in ('school','student','staff','vendor','asset','procurement')),
  subject_id         uuid,
  entity_type        text check (entity_type is null or entity_type in ('indent','purchase_order','goods_receipt','invoice','vendor','asset','payment','other')),
  entity_id          uuid,
  visibility         text not null default 'private' check (visibility in ('private','office','subject','guardian')),
  status             text not null default 'active' check (status in ('active','archived','deleted')),
  tags               text[] not null default '{}' check (cardinality(tags) <= 10),
  metadata           jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object' and char_length(metadata::text) <= 4000),
  expires_on         date,
  certificate_id     uuid,
  source_artifact_id uuid,
  current_version_id uuid,
  version_count      integer not null default 0 check (version_count >= 0),
  idempotency_key    text check (idempotency_key is null or char_length(idempotency_key) between 4 and 128),
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  archived_at        timestamptz,
  deleted_at         timestamptz,
  constraint documents_tenant_id_id unique (tenant_id, id),
  constraint documents_subject_ck check (
    (subject_kind in ('student','staff') and subject_id is not null) or (subject_kind not in ('student','staff'))
  ),
  constraint documents_visibility_ck check (
    visibility not in ('guardian') or subject_kind = 'student'
  ),
  constraint documents_subject_vis_ck check (
    visibility <> 'subject' or subject_kind in ('student','staff')
  ),
  constraint documents_entity_ck check ((entity_type is null) = (entity_id is null)),
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id)
);
create unique index documents_idem_uq on public.documents (tenant_id, created_by, idempotency_key) where idempotency_key is not null;
create unique index documents_artifact_uq on public.documents (tenant_id, source_artifact_id) where source_artifact_id is not null;
create index documents_list_idx on public.documents (tenant_id, status, category, created_at desc);
create index documents_subject_idx on public.documents (tenant_id, subject_kind, subject_id) where subject_id is not null;
create index documents_entity_idx on public.documents (tenant_id, entity_type, entity_id) where entity_id is not null;
create index documents_expiry_idx on public.documents (tenant_id, expires_on) where expires_on is not null and status = 'active';

create table public.document_versions (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  document_id       uuid not null,
  version_no        integer not null check (version_no >= 1),
  storage_provider  text not null check (storage_provider in ('s3_private','supabase_private','local_mock')),
  storage_key       text not null check (
    storage_key like 'tenants/' || tenant_id::text || '/private/%' and storage_key not like '%..%' and storage_key not like '%//%' and position(chr(92) in storage_key) = 0
  ),
  mime_type         text not null check (mime_type in ('application/pdf','image/png','image/jpeg','image/webp')),
  size_bytes        bigint not null check (size_bytes > 0 and size_bytes <= 15728640),
  sha256_hash       text not null check (sha256_hash ~ '^[0-9a-f]{64}$'),
  original_filename text check (original_filename is null or char_length(original_filename) between 1 and 200),
  new_expires_on    date,
  status            text not null default 'pending' check (status in ('pending','active','superseded','abandoned')),
  abandon_reason    text,
  uploaded_by       uuid not null,
  created_at        timestamptz not null default now(),
  confirmed_at      timestamptz,
  superseded_at     timestamptz,
  constraint document_versions_tenant_id_id unique (tenant_id, id),
  constraint document_versions_no_uq unique (tenant_id, document_id, version_no),
  constraint document_versions_key_uq unique (tenant_id, storage_key),
  foreign key (tenant_id, document_id) references public.documents (tenant_id, id) on delete cascade
);
create index document_versions_pending_idx on public.document_versions (tenant_id, status, created_at) where status = 'pending';
create unique index document_versions_one_active on public.document_versions (tenant_id, document_id) where status = 'active';

create table public.document_shares (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  document_id      uuid not null,
  grantee_user_id  uuid not null,
  can_download     boolean not null default true,
  expires_at       timestamptz not null,
  note             text check (note is null or char_length(note) <= 300),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  revoked_by       uuid,
  constraint document_shares_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, document_id) references public.documents (tenant_id, id) on delete cascade
);
create unique index document_shares_live_uq on public.document_shares (tenant_id, document_id, grantee_user_id) where revoked_at is null;
create index document_shares_grantee_idx on public.document_shares (tenant_id, grantee_user_id, expires_at);

create table public.document_attachment_grants (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  document_id       uuid not null,
  version_id        uuid not null,
  token_digest      text not null unique check (token_digest ~ '^[0-9a-f]{64}$'),
  recipient_user_id uuid not null,
  purpose           text not null default 'message' check (purpose in ('message','share','reference')),
  source            text check (source is null or char_length(source) <= 120),
  expires_at        timestamptz not null,
  max_uses          integer not null default 3 check (max_uses between 1 and 20),
  uses              integer not null default 0 check (uses >= 0),
  last_used_at      timestamptz,
  revoked_at        timestamptz,
  issued_by         uuid not null,
  created_at        timestamptz not null default now(),
  constraint document_attachment_grants_tenant_id_id unique (tenant_id, id),
  constraint document_attachment_uses_ck check (uses <= max_uses),
  foreign key (tenant_id, document_id) references public.documents (tenant_id, id) on delete cascade,
  foreign key (tenant_id, version_id) references public.document_versions (tenant_id, id) on delete cascade
);
create index document_attachment_grants_doc_idx on public.document_attachment_grants (tenant_id, document_id, created_at desc);

create table public.document_reminders (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  document_id uuid not null,
  expires_on  date not null,
  lead_days   integer not null check (lead_days between -1 and 365),
  recipients  integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint document_reminders_uq unique (tenant_id, document_id, expires_on, lead_days),
  foreign key (tenant_id, document_id) references public.documents (tenant_id, id) on delete cascade
);

create table public.document_requirements (
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  subject_kind text not null check (subject_kind in ('student','staff')),
  category     text not null check (category in ('identity','academic','medical','transfer','fee','certificate','hr','library','legal','general')),
  label        text not null check (char_length(btrim(label)) between 1 and 120),
  is_required  boolean not null default true,
  updated_by   uuid not null,
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, subject_kind, category)
);

create table public.document_access_log (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  document_id   uuid,
  version_id    uuid,
  actor_user_id uuid,
  actor_role    text,
  action        text not null check (action in ('create','upload_begin','upload_confirm','upload_rejected','view','preview','download','update','archive','restore','delete','share','share_revoke',
                                                'attachment_issue','attachment_open','attachment_revoke','reference_resolve','certificate_register','expiry_reminder','requirements_set')),
  outcome       text not null default 'allowed' check (outcome in ('allowed','denied')),
  via           text,
  reason        text,
  ip_hash       text,
  user_agent    text check (user_agent is null or char_length(user_agent) <= 300),
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index document_access_log_tenant_idx on public.document_access_log (tenant_id, created_at desc);
create index document_access_log_doc_idx on public.document_access_log (tenant_id, document_id, created_at desc);

alter table public.documents enable row level security;
alter table public.documents force row level security;
revoke all on public.documents from public, anon, authenticated, service_role;
alter table public.document_versions enable row level security;
alter table public.document_versions force row level security;
revoke all on public.document_versions from public, anon, authenticated, service_role;
alter table public.document_shares enable row level security;
alter table public.document_shares force row level security;
revoke all on public.document_shares from public, anon, authenticated, service_role;
alter table public.document_attachment_grants enable row level security;
alter table public.document_attachment_grants force row level security;
revoke all on public.document_attachment_grants from public, anon, authenticated, service_role;
alter table public.document_reminders enable row level security;
alter table public.document_reminders force row level security;
revoke all on public.document_reminders from public, anon, authenticated, service_role;
alter table public.document_requirements enable row level security;
alter table public.document_requirements force row level security;
revoke all on public.document_requirements from public, anon, authenticated, service_role;
alter table public.document_access_log enable row level security;
alter table public.document_access_log force row level security;
revoke all on public.document_access_log from public, anon, authenticated, service_role;
-- Nothing is readable or writable by a signed-in browser session or by the service key directly. Every access goes through the functions below, which decide per person.

-- The log, and a version's stored object, are history: neither is edited or deleted.
create function private.doc_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;   -- only the cascade from deleting a whole school
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
revoke all on function private.doc_immutable() from public, anon, authenticated;
create trigger document_access_log_immutable before update or delete on public.document_access_log for each row execute function private.doc_immutable();
create trigger document_access_log_no_truncate before truncate on public.document_access_log for each statement execute function private.doc_immutable();

create function private.doc_version_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;   -- cascade from deleting the document's school
    if old.status <> 'abandoned' and old.status <> 'pending' then raise exception 'a stored version is history and cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if new.storage_key is distinct from old.storage_key or new.sha256_hash is distinct from old.sha256_hash or new.size_bytes is distinct from old.size_bytes
     or new.mime_type is distinct from old.mime_type or new.version_no is distinct from old.version_no or new.document_id is distinct from old.document_id then
    raise exception 'a stored version cannot be changed; upload a new version' using errcode = '42501';
  end if;
  if old.status in ('superseded','abandoned') and new.status is distinct from old.status then raise exception 'a closed version cannot be reopened' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function private.doc_version_guard() from public, anon, authenticated;
create trigger document_versions_guard before update or delete on public.document_versions for each row execute function private.doc_version_guard();

-- ---------------------------------------------------------------------------
-- Access decision (the only place that says who may do what)
-- ---------------------------------------------------------------------------
create function private.doc_role(p_tenant uuid, p_actor uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active' limit 1
$$;
revoke all on function private.doc_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.doc_role(uuid, uuid) to service_role;

-- Module 28: may this person act on this campus? Unknown campus code or Module 28 absent: the school-level rule (everyone with the role).
create function private.doc_campus_ok(p_tenant uuid, p_actor uuid, p_campus_code text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid; v_ok boolean;
begin
  if to_regprocedure('private.campus_allows_user(uuid,uuid,uuid)') is null or to_regclass('public.campuses') is null then return true; end if;
  if coalesce(p_campus_code, '') = '' then
    execute 'select private.campus_allows_user($1, $2, null)' into v_ok using p_tenant, p_actor;
    return coalesce(v_ok, false);
  end if;
  execute 'select c.id from public.campuses c where c.tenant_id = $1 and c.code = $2' into v_id using p_tenant, p_campus_code;
  if v_id is null then return false; end if;   -- a campus that does not exist in Module 28 is not a campus anyone may reach
  execute 'select private.campus_allows_user($1, $2, $3)' into v_ok using p_tenant, p_actor, v_id;
  return coalesce(v_ok, false);
end $$;
revoke all on function private.doc_campus_ok(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.doc_campus_ok(uuid, uuid, text) to service_role;

-- Module 4: a guardian reaches a child's documents only through a verified link, and only if that link's grants and any custody order allow it.
create function private.doc_guardian_ok(p_tenant uuid, p_actor uuid, p_student uuid, p_category text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g record; v text; v_cat text := case p_category when 'academic' then 'results' when 'fee' then 'fees' when 'medical' then 'health' else 'documents' end;
begin
  if private.doc_role(p_tenant, p_actor) is distinct from 'parent' then return false; end if;
  for g in select gd.id from public.guardians gd join public.student_guardians sg on sg.tenant_id = gd.tenant_id and sg.guardian_id = gd.id
            where gd.tenant_id = p_tenant and gd.user_id = p_actor and sg.student_id = p_student loop
    if to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is null then return true; end if;
    execute 'select private.fam_access_reason($1, $2, $3, $4, ''access'')' into v using p_tenant, p_student, g.id, v_cat;
    if v = 'allowed' then return true; end if;
  end loop;
  return false;
end $$;
revoke all on function private.doc_guardian_ok(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.doc_guardian_ok(uuid, uuid, uuid, text) to service_role;

create function private.doc_read_roles(p_category text) returns text[] language sql immutable as $$
  select case
    when p_category in ('medical','legal','hr') then array['super_admin','principal']
    when p_category = 'identity' then array['super_admin','principal','admin_staff']
    when p_category in ('fee','procurement','asset') then array['super_admin','principal','admin_staff','accountant']
    else array['super_admin','principal','admin_staff'] end
$$;

-- p_action: view (the record), download (the file, also used for preview), manage (edit, replace, archive), share.
-- Returns {allowed, via, reason, certificate_revoked}. A denial never says which part failed to anyone but the log.
create function private.doc_decide(p_tenant uuid, p_actor uuid, p_doc_id uuid, p_action text, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.documents%rowtype; v_role text; v_staff boolean; v_cert text; v_self boolean := false; v_share public.document_shares%rowtype; v_sensitive boolean;
begin
  select * into d from public.documents x where x.tenant_id = p_tenant and x.id = p_doc_id;
  if not found then return jsonb_build_object('allowed', false, 'reason', 'not_found'); end if;
  v_role := private.doc_role(p_tenant, p_actor);
  if v_role is null then return jsonb_build_object('allowed', false, 'reason', 'not_a_member'); end if;
  if d.status = 'deleted' then return jsonb_build_object('allowed', false, 'reason', 'deleted'); end if;
  if d.certificate_id is not null then select c.status into v_cert from public.issued_certificates c where c.tenant_id = p_tenant and c.id = d.certificate_id; end if;
  v_sensitive := d.category in ('medical','legal','hr','identity');
  v_staff := v_role = any (private.doc_read_roles(d.category)) and d.visibility <> 'private' and private.doc_campus_ok(p_tenant, p_actor, d.campus_code);
  if v_role in ('super_admin','principal') and private.doc_campus_ok(p_tenant, p_actor, d.campus_code) then v_staff := true; end if;

  if p_action = 'manage' then
    if v_staff or (d.created_by = p_actor and d.status in ('active','archived')) then return jsonb_build_object('allowed', true, 'via', case when v_staff then 'role' else 'owner' end); end if;
    return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
  end if;
  if p_action = 'share' then
    if v_role in ('super_admin','principal') and v_staff then return jsonb_build_object('allowed', true, 'via', 'role'); end if;
    if not v_sensitive and ((v_role = 'admin_staff' and v_staff) or d.created_by = p_actor) and d.status = 'active' then return jsonb_build_object('allowed', true, 'via', case when d.created_by = p_actor then 'owner' else 'role' end); end if;
    return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
  end if;

  -- view and download
  if v_cert = 'revoked' and not v_staff then return jsonb_build_object('allowed', false, 'reason', 'certificate_revoked'); end if;
  if v_staff then return jsonb_build_object('allowed', true, 'via', 'role', 'certificate_revoked', v_cert = 'revoked'); end if;
  if d.created_by = p_actor then return jsonb_build_object('allowed', true, 'via', 'owner'); end if;
  if d.status <> 'active' then return jsonb_build_object('allowed', false, 'reason', 'not_authorized'); end if;

  select * into v_share from public.document_shares s where s.tenant_id = p_tenant and s.document_id = d.id and s.grantee_user_id = p_actor and s.revoked_at is null and s.expires_at > p_now;
  if found and (p_action = 'view' or v_share.can_download) then return jsonb_build_object('allowed', true, 'via', 'share'); end if;

  if d.subject_kind = 'student' and d.subject_id is not null and d.visibility in ('subject','guardian') then
    if v_role = 'student' and exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = d.subject_id and s.user_id = p_actor) then v_self := true; end if;
    if v_self then return jsonb_build_object('allowed', true, 'via', 'subject'); end if;
  end if;
  if d.subject_kind = 'staff' and d.subject_id is not null and d.visibility = 'subject' and exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant and s.id = d.subject_id and s.user_id = p_actor) then
    return jsonb_build_object('allowed', true, 'via', 'subject');
  end if;
  if d.subject_kind = 'student' and d.visibility = 'guardian' and private.doc_guardian_ok(p_tenant, p_actor, d.subject_id, d.category) then
    return jsonb_build_object('allowed', true, 'via', 'guardian');
  end if;
  return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
end $$;
revoke all on function private.doc_decide(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function private.doc_decide(uuid, uuid, uuid, text, timestamptz) to service_role;

create function private.doc_log(p_tenant uuid, p_doc uuid, p_version uuid, p_actor uuid, p_action text, p_outcome text, p_via text, p_reason text, p_ip text, p_ua text, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.document_access_log (tenant_id, document_id, version_id, actor_user_id, actor_role, action, outcome, via, reason, ip_hash, user_agent, details)
  values (p_tenant, p_doc, p_version, p_actor, private.doc_role(p_tenant, p_actor), p_action, p_outcome, p_via, p_reason, p_ip, left(p_ua, 300), coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function private.doc_log(uuid, uuid, uuid, uuid, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function private.doc_log(uuid, uuid, uuid, uuid, text, text, text, text, text, text, jsonb) to service_role;

-- What a caller may be told about a document. Never the storage key.
create function private.doc_public(d public.documents, v public.document_versions) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category, 'subject_kind', d.subject_kind, 'subject_id', d.subject_id, 'entity_type', d.entity_type, 'entity_id', d.entity_id,
    'visibility', d.visibility, 'status', d.status, 'tags', d.tags, 'metadata', d.metadata, 'expires_on', d.expires_on, 'campus_code', d.campus_code, 'certificate_id', d.certificate_id,
    'version_count', d.version_count, 'created_by', d.created_by, 'created_at', d.created_at, 'updated_at', d.updated_at,
    'current', case when v.id is null then null else jsonb_build_object('version_no', v.version_no, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes, 'original_filename', v.original_filename, 'confirmed_at', v.confirmed_at) end,
    'ref', 'm25:doc:' || d.id::text);
$$;

-- ---------------------------------------------------------------------------
-- Create, upload, confirm, replace
-- ---------------------------------------------------------------------------
create function public.docs_create_v1(p_tenant_id uuid, p_actor_id uuid, p_title text, p_category text, p_subject_kind text, p_subject_id uuid, p_visibility text, p_campus_code text,
  p_tags text[], p_metadata jsonb, p_expires_on date, p_entity_type text, p_entity_id uuid, p_idempotency_key text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text; d public.documents%rowtype; v_vis text := coalesce(p_visibility, 'private'); v_kind text := coalesce(p_subject_kind, 'school'); v_self boolean := false;
begin
  v_role := private.doc_role(p_tenant_id, p_actor_id);
  if v_role is null then raise exception 'not a member of this school' using errcode = 'P0403'; end if;
  if p_idempotency_key is not null then
    select * into d from public.documents x where x.tenant_id = p_tenant_id and x.created_by = p_actor_id and x.idempotency_key = p_idempotency_key;
    if found then return jsonb_build_object('document', private.doc_public(d, null), 'replayed', true); end if;
  end if;
  if p_category = 'certificate' then raise exception 'certificate documents are created by issuing a certificate' using errcode = '22023'; end if;
  if v_kind = 'student' then
    if not exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_subject_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  elsif v_kind = 'staff' then
    if not exists (select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = p_subject_id) then raise exception 'staff member not found' using errcode = 'P0404'; end if;
  elsif p_subject_id is not null and v_kind <> 'school' then null;
  end if;
  if v_role = any (private.doc_read_roles(p_category)) and private.doc_campus_ok(p_tenant_id, p_actor_id, coalesce(p_campus_code, '')) then
    null; -- staff upload
  elsif v_role = 'parent' and v_kind = 'student' and p_category in ('identity','medical','transfer','general') and private.doc_guardian_ok(p_tenant_id, p_actor_id, p_subject_id, p_category) then
    v_vis := 'office'; v_self := true;   -- a family upload goes to the office; the family keeps access as its uploader
  elsif v_role = 'student' and v_kind = 'student' and p_category in ('identity','general') and exists (select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_subject_id and s.user_id = p_actor_id) then
    v_vis := 'office'; v_self := true;
  else
    raise exception 'you may not add this kind of document' using errcode = 'P0403';
  end if;
  begin
    insert into public.documents (tenant_id, campus_code, title, category, subject_kind, subject_id, entity_type, entity_id, visibility, tags, metadata, expires_on, idempotency_key, created_by, created_at, updated_at)
    values (p_tenant_id, coalesce(p_campus_code, ''), btrim(p_title), p_category, v_kind, p_subject_id, p_entity_type, p_entity_id, v_vis, coalesce(p_tags, '{}'), coalesce(p_metadata, '{}'::jsonb), p_expires_on, p_idempotency_key, p_actor_id, p_now, p_now)
    returning * into d;
  exception when unique_violation then
    -- two identical requests raced: the loser replays the winner's document instead of failing
    select * into d from public.documents x where x.tenant_id = p_tenant_id and x.created_by = p_actor_id and x.idempotency_key = p_idempotency_key;
    if not found then raise; end if;
    return jsonb_build_object('document', private.doc_public(d, null), 'replayed', true);
  end;
  perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'create', 'allowed', case when v_self then 'family' else 'role' end, null, null, null, jsonb_build_object('category', d.category, 'visibility', d.visibility));
  return jsonb_build_object('document', private.doc_public(d, null), 'replayed', false);
end $$;

create function public.docs_version_begin_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_mime text, p_size bigint, p_sha256 text, p_filename text,
  p_provider text, p_storage_key text, p_new_expires_on date, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; v public.document_versions%rowtype; v_no integer;
begin
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'manage', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.status <> 'active' then raise exception 'an archived or deleted document cannot receive a new version' using errcode = 'P0409'; end if;
  if d.certificate_id is not null then raise exception 'a certificate''s file cannot be replaced; revoke and reissue it' using errcode = 'P0409'; end if;
  -- an upload that never finished is closed after 30 minutes; a live one blocks a second, so two people cannot overwrite each other unseen
  update public.document_versions set status = 'abandoned', abandon_reason = 'upload_not_completed' where tenant_id = p_tenant_id and document_id = d.id and status = 'pending' and created_at < p_now - interval '30 minutes';
  if exists (select 1 from public.document_versions x where x.tenant_id = p_tenant_id and x.document_id = d.id and x.status = 'pending') then raise exception 'another upload for this document is in progress' using errcode = 'P0409'; end if;
  select coalesce(max(x.version_no), 0) + 1 into v_no from public.document_versions x where x.tenant_id = p_tenant_id and x.document_id = d.id;
  insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, original_filename, new_expires_on, status, uploaded_by, created_at)
  values (p_tenant_id, d.id, v_no, p_provider, p_storage_key, p_mime, p_size, lower(p_sha256), nullif(btrim(p_filename), ''), p_new_expires_on, 'pending', p_actor_id, p_now) returning * into v;
  perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'upload_begin', 'allowed', null, null, null, null, jsonb_build_object('version_no', v_no, 'size_bytes', p_size, 'mime', p_mime));
  return jsonb_build_object('version_id', v.id, 'version_no', v_no, 'storage_key', v.storage_key, 'document_id', d.id);
end $$;

-- The server has read the stored object back and reports what it found. Only a match makes the version live.
create function public.docs_version_confirm_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_found_size bigint, p_found_sha256 text, p_found_mime text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.document_versions%rowtype; d public.documents%rowtype;
begin
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id;
  if not found then raise exception 'upload not found' using errcode = 'P0404'; end if;
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = v.document_id for update;
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id for update;
  if v.uploaded_by <> p_actor_id and (private.doc_decide(p_tenant_id, p_actor_id, d.id, 'manage', p_now)->>'allowed')::boolean is not true then raise exception 'upload not found' using errcode = 'P0404'; end if;
  if v.status = 'active' then return jsonb_build_object('ok', true, 'replayed', true, 'document', private.doc_public(d, v)); end if;
  if v.status <> 'pending' then raise exception 'this upload was closed' using errcode = 'P0409'; end if;
  if d.status <> 'active' then   -- archived or deleted while the file was uploading: it never goes live
    update public.document_versions set status = 'abandoned', abandon_reason = 'document_not_active' where id = v.id;
    perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'upload_rejected', 'denied', null, 'document_not_active', null, null, '{}'::jsonb);
    return jsonb_build_object('ok', false, 'reason', 'document_not_active', 'storage_key', v.storage_key);
  end if;
  if p_found_size is distinct from v.size_bytes or lower(coalesce(p_found_sha256, '')) is distinct from v.sha256_hash or p_found_mime is distinct from v.mime_type then
    update public.document_versions set status = 'abandoned', abandon_reason = 'integrity_mismatch' where id = v.id;
    perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'upload_rejected', 'denied', null, 'integrity_mismatch', null, null,
      jsonb_build_object('declared_size', v.size_bytes, 'found_size', p_found_size, 'mime_match', p_found_mime is not distinct from v.mime_type));
    return jsonb_build_object('ok', false, 'reason', 'integrity_mismatch', 'storage_key', v.storage_key);
  end if;
  update public.document_versions set status = 'superseded', superseded_at = p_now where tenant_id = p_tenant_id and document_id = d.id and status = 'active';
  update public.document_versions set status = 'active', confirmed_at = p_now where id = v.id returning * into v;
  update public.documents set current_version_id = v.id, version_count = version_count + 1, updated_at = p_now,
         expires_on = coalesce(v.new_expires_on, expires_on) where id = d.id returning * into d;
  perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'upload_confirm', 'allowed', null, null, null, null, jsonb_build_object('version_no', v.version_no, 'sha256', v.sha256_hash));
  return jsonb_build_object('ok', true, 'replayed', false, 'document', private.doc_public(d, v));
end $$;

-- The server needs the expected key, type and size to read an upload back. Only the person who started it, or someone who manages the document, gets them.
create function public.docs_version_peek_v1(p_tenant_id uuid, p_actor_id uuid, p_version_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.document_versions%rowtype;
begin
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.id = p_version_id and x.status in ('pending','active');
  if not found then return null; end if;
  if v.uploaded_by <> p_actor_id and (private.doc_decide(p_tenant_id, p_actor_id, v.document_id, 'manage', p_now)->>'allowed')::boolean is not true then return null; end if;
  return jsonb_build_object('storage_key', v.storage_key, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes);
end $$;

-- Cron: uploads that never finished. Returns the stored objects to delete (never a version that was ever live).
create function public.docs_pending_sweep_v1(p_now timestamptz default now(), p_older_than_seconds integer default 7200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_out jsonb := '[]'::jsonb;
begin
  for r in update public.document_versions set status = 'abandoned', abandon_reason = 'upload_not_completed'
            where status = 'pending' and created_at < p_now - make_interval(secs => greatest(p_older_than_seconds, 600)) returning tenant_id, document_id, id, storage_key loop
    v_out := v_out || jsonb_build_object('tenant_id', r.tenant_id, 'storage_key', r.storage_key);
    perform private.doc_log(r.tenant_id, r.document_id, r.id, null, 'upload_rejected', 'denied', 'sweep', 'upload_not_completed', null, null, '{}'::jsonb);
  end loop;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- Read
-- ---------------------------------------------------------------------------
create function public.docs_get_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_ip_hash text default null, p_ua text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_mg jsonb; v_sh jsonb; v_dl jsonb;
begin
  dec := private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'view', p_now);
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id;
  if (dec->>'allowed')::boolean is not true then
    if d.id is not null then perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'view', 'denied', null, dec->>'reason', p_ip_hash, p_ua); end if;
    return jsonb_build_object('found', false);   -- returned, not raised: a raised error would roll the denial's log row back
  end if;
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.id = d.current_version_id;
  v_mg := private.doc_decide(p_tenant_id, p_actor_id, d.id, 'manage', p_now); v_sh := private.doc_decide(p_tenant_id, p_actor_id, d.id, 'share', p_now); v_dl := private.doc_decide(p_tenant_id, p_actor_id, d.id, 'download', p_now);
  if d.category in ('medical','legal','hr','identity') then perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'view', 'allowed', dec->>'via', null, p_ip_hash, p_ua); end if;
  return jsonb_build_object('found', true, 'document', private.doc_public(d, v),
    'access', jsonb_build_object('via', dec->>'via', 'can_download', (v_dl->>'allowed')::boolean, 'can_manage', (v_mg->>'allowed')::boolean, 'can_share', (v_sh->>'allowed')::boolean, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false)),
    'versions', case when (v_mg->>'allowed')::boolean then coalesce((select jsonb_agg(jsonb_build_object('version_no', x.version_no, 'status', x.status, 'mime_type', x.mime_type, 'size_bytes', x.size_bytes,
        'original_filename', x.original_filename, 'sha256', x.sha256_hash, 'uploaded_by', x.uploaded_by, 'created_at', x.created_at, 'confirmed_at', x.confirmed_at) order by x.version_no desc)
        from public.document_versions x where x.tenant_id = p_tenant_id and x.document_id = d.id and x.status in ('active','superseded')), '[]'::jsonb) else '[]'::jsonb end,
    'shares', case when (v_sh->>'allowed')::boolean then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'grantee_user_id', s.grantee_user_id, 'can_download', s.can_download, 'expires_at', s.expires_at, 'created_at', s.created_at, 'note', s.note) order by s.created_at desc)
        from public.document_shares s where s.tenant_id = p_tenant_id and s.document_id = d.id and s.revoked_at is null and s.expires_at > p_now), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Authorises one file read and returns where the file is; the app turns that into a short-lived signed URL. Denials are logged and look like "not found".
create function public.docs_file_authorize_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_version_no integer, p_purpose text, p_ip_hash text default null, p_ua text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_mg boolean;
begin
  if p_purpose not in ('preview','download') then raise exception 'invalid purpose' using errcode = '22023'; end if;
  dec := private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'download', p_now);
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id;
  if (dec->>'allowed')::boolean is not true then
    if d.id is not null then perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, p_purpose, 'denied', null, dec->>'reason', p_ip_hash, p_ua); end if;
    return jsonb_build_object('found', false);
  end if;
  v_mg := (private.doc_decide(p_tenant_id, p_actor_id, d.id, 'manage', p_now)->>'allowed')::boolean;
  if p_version_no is not null and not v_mg then
    perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, p_purpose, 'denied', null, 'history_not_permitted', p_ip_hash, p_ua);
    return jsonb_build_object('found', false);
  end if;   -- history is for those who manage the document
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.document_id = d.id
     and ((p_version_no is null and x.id = d.current_version_id) or x.version_no = p_version_no) and x.status in ('active','superseded');
  if not found then return jsonb_build_object('found', false); end if;
  perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, p_purpose, 'allowed', dec->>'via', null, p_ip_hash, p_ua, jsonb_build_object('version_no', v.version_no));
  return jsonb_build_object('found', true, 'storage_provider', v.storage_provider, 'storage_key', v.storage_key, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes, 'filename', coalesce(v.original_filename, d.title),
    'version_no', v.version_no, 'document_id', d.id, 'title', d.title, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false));
end $$;

create function public.docs_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_limit integer := least(greatest(coalesce((f->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((f->>'offset')::integer, 0), 0);
        v_q text := nullif(btrim(coalesce(f->>'q', '')), ''); v_items jsonb; v_total integer;
begin
  if private.doc_role(p_tenant_id, p_actor_id) is null then raise exception 'not a member of this school' using errcode = 'P0403'; end if;
  with base as (
    select d.id, d.created_at from public.documents d
     where d.tenant_id = p_tenant_id
       and d.status = coalesce(nullif(f->>'status', ''), 'active')
       and (nullif(f->>'category', '') is null or d.category = f->>'category')
       and (nullif(f->>'subject_kind', '') is null or d.subject_kind = f->>'subject_kind')
       and (nullif(f->>'subject_id', '') is null or d.subject_id = (f->>'subject_id')::uuid)
       and (nullif(f->>'entity_type', '') is null or d.entity_type = f->>'entity_type')
       and (nullif(f->>'entity_id', '') is null or d.entity_id = (f->>'entity_id')::uuid)
       and (nullif(f->>'campus_code', '') is null or d.campus_code = f->>'campus_code')
       and (nullif(f->>'expiring_within_days', '') is null or (d.expires_on is not null and d.expires_on <= (p_now at time zone 'Asia/Kolkata')::date + (f->>'expiring_within_days')::integer))
       and (coalesce((f->>'mine')::boolean, false) is false or d.created_by = p_actor_id)
       and (v_q is null or d.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or exists (select 1 from unnest(d.tags) t where t ilike replace(replace(v_q, '%', ''), '_', '') || '%'))
       and (private.doc_decide(p_tenant_id, p_actor_id, d.id, 'view', p_now)->>'allowed')::boolean
  ), page as (select b.id from base b order by b.created_at desc, b.id limit v_limit offset v_off)
  select coalesce(jsonb_agg(private.doc_public(d, v) order by d.created_at desc, d.id), '[]'::jsonb), (select count(*) from base)
    into v_items, v_total
    from page pg join public.documents d on d.tenant_id = p_tenant_id and d.id = pg.id
    left join public.document_versions v on v.tenant_id = d.tenant_id and v.id = d.current_version_id;
  return jsonb_build_object('items', v_items, 'total', v_total, 'limit', v_limit, 'offset', v_off);
end $$;

-- ---------------------------------------------------------------------------
-- Change
-- ---------------------------------------------------------------------------
create function public.docs_update_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_patch jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; o public.documents%rowtype; p jsonb := coalesce(p_patch, '{}'::jsonb); v_role text; v_vis text;
begin
  select * into o from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'manage', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  if o.status <> 'active' then raise exception 'restore the document before changing it' using errcode = 'P0409'; end if;
  v_role := private.doc_role(p_tenant_id, p_actor_id);
  v_vis := coalesce(p->>'visibility', o.visibility);
  -- only a principal widens who can see a sensitive document, or makes a family-visible one
  if v_vis is distinct from o.visibility and v_vis <> 'private' and o.category in ('medical','legal','hr','identity') and v_role not in ('super_admin','principal') then
    raise exception 'only a principal can widen access to a sensitive document' using errcode = 'P0403';
  end if;
  if o.certificate_id is not null and (p ? 'visibility' or p ? 'category' or p ? 'subject_id') then raise exception 'a certificate''s access follows the certificate' using errcode = 'P0409'; end if;
  update public.documents set title = coalesce(nullif(btrim(p->>'title'), ''), title), visibility = v_vis,
         tags = case when p ? 'tags' then array(select jsonb_array_elements_text(p->'tags')) else tags end,
         metadata = case when p ? 'metadata' then p->'metadata' else metadata end,
         expires_on = case when p ? 'expires_on' then nullif(p->>'expires_on', '')::date else expires_on end,
         updated_at = p_now where id = o.id returning * into d;
  perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'update', 'allowed', null, null, null, null,
    jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p) k), 'visibility_from', o.visibility, 'visibility_to', d.visibility, 'expires_from', o.expires_on, 'expires_to', d.expires_on));
  return jsonb_build_object('document', private.doc_public(d, (select v from public.document_versions v where v.tenant_id = d.tenant_id and v.id = d.current_version_id)));
end $$;

create function public.docs_set_status_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_to text, p_reason text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; v_role text; v_cert text;
begin
  if p_to not in ('active','archived','deleted') then raise exception 'invalid status' using errcode = '22023'; end if;
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'manage', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  v_role := private.doc_role(p_tenant_id, p_actor_id);
  if p_to = 'deleted' and v_role not in ('super_admin','principal') then raise exception 'only a principal can delete a document' using errcode = 'P0403'; end if;
  if p_to = 'deleted' and nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required to delete a document' using errcode = '22023'; end if;
  if d.status = p_to then return jsonb_build_object('document', private.doc_public(d, null), 'replayed', true); end if;
  if d.status = 'deleted' then raise exception 'a deleted document cannot be restored here' using errcode = 'P0409'; end if;
  if d.certificate_id is not null and p_to in ('archived','deleted') then
    select c.status into v_cert from public.issued_certificates c where c.tenant_id = p_tenant_id and c.id = d.certificate_id;
    if v_cert = 'issued' then raise exception 'an issued certificate''s document stays; revoke the certificate first' using errcode = 'P0409'; end if;
  end if;
  update public.documents set status = p_to, updated_at = p_now, archived_at = case when p_to = 'archived' then p_now else null end, deleted_at = case when p_to = 'deleted' then p_now else null end where id = d.id returning * into d;
  if p_to <> 'active' then
    update public.document_shares set revoked_at = p_now, revoked_by = p_actor_id where tenant_id = p_tenant_id and document_id = d.id and revoked_at is null;
    update public.document_attachment_grants set revoked_at = p_now where tenant_id = p_tenant_id and document_id = d.id and revoked_at is null;
  end if;
  perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, case p_to when 'active' then 'restore' when 'archived' then 'archive' else 'delete' end, 'allowed', null, left(p_reason, 300), null, null);
  return jsonb_build_object('document', private.doc_public(d, null), 'replayed', false);
end $$;

-- ---------------------------------------------------------------------------
-- Sharing
-- ---------------------------------------------------------------------------
create function public.docs_share_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_grantee_user_id uuid, p_can_download boolean, p_ttl_days integer, p_note text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; s public.document_shares%rowtype; v_days integer := least(greatest(coalesce(p_ttl_days, 14), 1), 365);
begin
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'share', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.status <> 'active' then raise exception 'only an active document can be shared' using errcode = 'P0409'; end if;
  if p_grantee_user_id = p_actor_id then raise exception 'you already have access' using errcode = '22023'; end if;
  if private.doc_role(p_tenant_id, p_grantee_user_id) is null then raise exception 'that person is not an active member of this school' using errcode = '22023'; end if;
  update public.document_shares set revoked_at = p_now, revoked_by = p_actor_id where tenant_id = p_tenant_id and document_id = d.id and grantee_user_id = p_grantee_user_id and revoked_at is null;
  insert into public.document_shares (tenant_id, document_id, grantee_user_id, can_download, expires_at, note, created_by, created_at)
  values (p_tenant_id, d.id, p_grantee_user_id, coalesce(p_can_download, true), p_now + make_interval(days => v_days), left(p_note, 300), p_actor_id, p_now) returning * into s;
  perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'share', 'allowed', null, null, null, null, jsonb_build_object('grantee', p_grantee_user_id, 'can_download', s.can_download, 'expires_at', s.expires_at));
  return jsonb_build_object('id', s.id, 'expires_at', s.expires_at, 'can_download', s.can_download);
end $$;

create function public.docs_share_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_share_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.document_shares%rowtype;
begin
  select * into s from public.document_shares x where x.tenant_id = p_tenant_id and x.id = p_share_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, s.document_id, 'share', p_now)->>'allowed')::boolean is not true then raise exception 'share not found' using errcode = 'P0404'; end if;
  if s.revoked_at is not null then return jsonb_build_object('id', s.id, 'replayed', true); end if;
  update public.document_shares set revoked_at = p_now, revoked_by = p_actor_id where id = s.id;
  perform private.doc_log(p_tenant_id, s.document_id, null, p_actor_id, 'share_revoke', 'allowed', null, null, null, null, jsonb_build_object('grantee', s.grantee_user_id));
  return jsonb_build_object('id', s.id, 'replayed', false);
end $$;

-- ---------------------------------------------------------------------------
-- The M18 attachment contract: a message carries an expiring, recipient-bound token, never a file URL or a storage key.
-- The sender must be allowed to share the document, and the recipient must already be allowed to read it (or the sender grants a share in the same call).
-- Opening re-checks the recipient's access at that moment, so revoking access, deleting or revoking the certificate stops the link.
-- ---------------------------------------------------------------------------
create function public.docs_attachment_issue_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_recipient_user_id uuid, p_token_digest text, p_ttl_hours integer,
  p_max_uses integer, p_grant_access boolean, p_source text, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents%rowtype; g public.document_attachment_grants%rowtype; v_hours integer := least(greatest(coalesce(p_ttl_hours, 168), 1), 336); v_rec jsonb;
begin
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = p_document_id for update;
  if not found or (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'share', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  if d.status <> 'active' or d.current_version_id is null then raise exception 'this document cannot be attached' using errcode = 'P0409'; end if;
  if private.doc_role(p_tenant_id, p_recipient_user_id) is null then raise exception 'recipient is not an active member of this school' using errcode = '22023'; end if;
  v_rec := private.doc_decide(p_tenant_id, p_recipient_user_id, d.id, 'download', p_now);
  if (v_rec->>'allowed')::boolean is not true then
    if coalesce(p_grant_access, false) then
      perform public.docs_share_v1(p_tenant_id, p_actor_id, d.id, p_recipient_user_id, true, ceil(v_hours / 24.0)::integer, 'attached to a message', p_now);
    else
      perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'attachment_issue', 'denied', null, 'recipient_not_authorized', null, null, jsonb_build_object('recipient', p_recipient_user_id));
      return jsonb_build_object('ok', false, 'reason', 'recipient_not_authorized');
    end if;
  end if;
  insert into public.document_attachment_grants (tenant_id, document_id, version_id, token_digest, recipient_user_id, purpose, source, expires_at, max_uses, issued_by, created_at)
  values (p_tenant_id, d.id, d.current_version_id, p_token_digest, p_recipient_user_id, 'message', left(p_source, 120), p_now + make_interval(hours => v_hours), least(greatest(coalesce(p_max_uses, 3), 1), 20), p_actor_id, p_now) returning * into g;
  perform private.doc_log(p_tenant_id, d.id, g.version_id, p_actor_id, 'attachment_issue', 'allowed', null, null, null, null, jsonb_build_object('recipient', p_recipient_user_id, 'expires_at', g.expires_at, 'source', g.source));
  return jsonb_build_object('ok', true, 'id', g.id, 'expires_at', g.expires_at, 'max_uses', g.max_uses, 'title', d.title);
end $$;

create function public.docs_attachment_open_v1(p_actor_id uuid, p_token_digest text, p_ip_hash text default null, p_ua text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.document_attachment_grants%rowtype; d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_reason text;
begin
  select * into g from public.document_attachment_grants x where x.token_digest = p_token_digest for update;
  if not found then raise exception 'link not found' using errcode = 'P0404'; end if;
  if g.recipient_user_id <> p_actor_id then
    perform private.doc_log(g.tenant_id, g.document_id, g.version_id, p_actor_id, 'attachment_open', 'denied', 'attachment', 'wrong_recipient', p_ip_hash, p_ua);
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_reason := case when g.revoked_at is not null then 'revoked' when g.expires_at <= p_now then 'expired' when g.uses >= g.max_uses then 'used_up' else null end;
  if v_reason is null then
    dec := private.doc_decide(g.tenant_id, p_actor_id, g.document_id, 'download', p_now);
    if (dec->>'allowed')::boolean is not true then v_reason := 'access_withdrawn'; end if;
  end if;
  if v_reason is not null then
    perform private.doc_log(g.tenant_id, g.document_id, g.version_id, p_actor_id, 'attachment_open', 'denied', 'attachment', v_reason, p_ip_hash, p_ua);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  update public.document_attachment_grants set uses = uses + 1, last_used_at = p_now where id = g.id;
  select * into d from public.documents x where x.tenant_id = g.tenant_id and x.id = g.document_id;
  select * into v from public.document_versions x where x.tenant_id = g.tenant_id and x.id = g.version_id;
  perform private.doc_log(g.tenant_id, d.id, v.id, p_actor_id, 'attachment_open', 'allowed', 'attachment', null, p_ip_hash, p_ua, jsonb_build_object('uses', g.uses + 1));
  return jsonb_build_object('ok', true, 'tenant_id', g.tenant_id, 'storage_provider', v.storage_provider, 'storage_key', v.storage_key, 'mime_type', v.mime_type, 'size_bytes', v.size_bytes,
    'filename', coalesce(v.original_filename, d.title), 'title', d.title, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false), 'uses_left', g.max_uses - g.uses - 1);
end $$;

create function public.docs_attachment_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_document_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if (private.doc_decide(p_tenant_id, p_actor_id, p_document_id, 'share', p_now)->>'allowed')::boolean is not true then raise exception 'document not found' using errcode = 'P0404'; end if;
  update public.document_attachment_grants set revoked_at = p_now where tenant_id = p_tenant_id and document_id = p_document_id and revoked_at is null;
  get diagnostics v_n = row_count;
  perform private.doc_log(p_tenant_id, p_document_id, null, p_actor_id, 'attachment_revoke', 'allowed', null, null, null, null, jsonb_build_object('revoked', v_n));
  return jsonb_build_object('revoked', v_n);
end $$;

-- ---------------------------------------------------------------------------
-- The M17 reference contract. A reference is the string  m25:doc:<document id>  and nothing else is ever stored by another module.
-- Resolving returns metadata for someone allowed to see it; "does not exist" and "not yours" are the same answer.
-- ---------------------------------------------------------------------------
create function public.docs_ref_resolve_v1(p_tenant_id uuid, p_actor_id uuid, p_ref text, p_ip_hash text default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; d public.documents%rowtype; v public.document_versions%rowtype; dec jsonb; v_dl jsonb;
begin
  if p_ref is null or p_ref !~ '^m25:doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('resolved', false, 'reason', 'unsupported_reference'); end if;
  v_id := substr(p_ref, 9)::uuid;
  dec := private.doc_decide(p_tenant_id, p_actor_id, v_id, 'view', p_now);
  select * into d from public.documents x where x.tenant_id = p_tenant_id and x.id = v_id;
  if (dec->>'allowed')::boolean is not true then
    if d.id is not null then perform private.doc_log(p_tenant_id, d.id, null, p_actor_id, 'reference_resolve', 'denied', null, dec->>'reason', p_ip_hash, null); end if;
    return jsonb_build_object('resolved', false, 'reason', 'unavailable');
  end if;
  select * into v from public.document_versions x where x.tenant_id = p_tenant_id and x.id = d.current_version_id;
  v_dl := private.doc_decide(p_tenant_id, p_actor_id, d.id, 'download', p_now);
  perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'reference_resolve', 'allowed', dec->>'via', null, p_ip_hash, null);
  return jsonb_build_object('resolved', true, 'document', private.doc_public(d, v), 'can_download', (v_dl->>'allowed')::boolean, 'certificate_revoked', coalesce((dec->>'certificate_revoked')::boolean, false));
end $$;

-- ---------------------------------------------------------------------------
-- Certificates: a generated or signed certificate file also appears in the vault, pointing at the same stored object.
-- ---------------------------------------------------------------------------
create function public.docs_register_certificate_v1(p_tenant_id uuid, p_actor_id uuid, p_certificate_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.certificate_vault_artifacts%rowtype; c public.issued_certificates%rowtype; d public.documents%rowtype; v public.document_versions%rowtype; v_role text; v_new integer := 0; v_title text; v_kind text; v_sid uuid;
begin
  v_role := private.doc_role(p_tenant_id, p_actor_id);
  if v_role not in ('super_admin','principal','admin_staff') then raise exception 'not authorised' using errcode = 'P0403'; end if;
  select * into c from public.issued_certificates x where x.tenant_id = p_tenant_id and x.id = p_certificate_id;
  if not found then raise exception 'certificate not found' using errcode = 'P0404'; end if;
  for a in select * from public.certificate_vault_artifacts x where x.tenant_id = p_tenant_id and x.certificate_id = p_certificate_id and x.artifact_kind in ('generated_pdf','signed_pdf') and x.status = 'active' order by x.created_at loop
    if exists (select 1 from public.documents x where x.tenant_id = p_tenant_id and x.source_artifact_id = a.id) then continue; end if;
    v_kind := case when a.student_id is not null then 'student' when a.staff_id is not null then 'staff' else 'school' end;
    v_sid := coalesce(a.student_id, a.staff_id);
    v_title := initcap(replace(c.certificate_type, '_', ' ')) || ' certificate ' || coalesce(c.serial_no, '');
    insert into public.documents (tenant_id, campus_code, title, category, subject_kind, subject_id, visibility, status, certificate_id, source_artifact_id, tags, metadata, created_by, created_at, updated_at)
    values (p_tenant_id, a.campus_code, btrim(v_title), 'certificate', v_kind, v_sid, case v_kind when 'student' then 'guardian' when 'staff' then 'subject' else 'office' end, 'active', c.id, a.id,
            array[c.certificate_type], jsonb_build_object('serial_no', c.serial_no, 'artifact_kind', a.artifact_kind), p_actor_id, p_now, p_now) returning * into d;
    insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, original_filename, status, uploaded_by, created_at, confirmed_at)
    values (p_tenant_id, d.id, 1, a.storage_provider, a.storage_key, a.mime_type, a.size_bytes, a.sha256_hash, left(coalesce(c.serial_no, 'certificate') || '.pdf', 200), 'active', a.uploaded_by, a.created_at, p_now) returning * into v;
    update public.documents set current_version_id = v.id, version_count = 1 where id = d.id;
    perform private.doc_log(p_tenant_id, d.id, v.id, p_actor_id, 'certificate_register', 'allowed', null, null, null, null, jsonb_build_object('certificate_id', c.id, 'artifact', a.id));
    v_new := v_new + 1;
  end loop;
  return jsonb_build_object('registered', v_new);
end $$;

-- ---------------------------------------------------------------------------
-- Expiry and renewal reminders (cron). One row per document, expiry date and lead time, so a repeat run, or two runs at once, send nothing twice.
-- Renewing (a new expiry date) starts a new set of reminders. Emits document.expiring / document.expired; the app turns them into messages.
-- ---------------------------------------------------------------------------
create function public.docs_expiry_scan_v1(p_now timestamptz default now(), p_lead_days integer[] default array[30, 7, 1, 0], p_limit integer default 500) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_today date := (p_now at time zone 'Asia/Kolkata')::date; v_lead integer; v_days integer; v_n integer := 0; v_ins uuid; v_recipients uuid[];
begin
  for r in select d.* from public.documents d where d.status = 'active' and d.expires_on is not null and d.expires_on <= v_today + 365 and d.expires_on >= v_today - 30 order by d.expires_on limit greatest(p_limit, 1) loop
    v_days := r.expires_on - v_today;
    v_lead := case when v_days < 0 then -1 else (select min(l) from unnest(p_lead_days) l where l >= v_days) end;   -- the tightest window the document is inside
    if v_lead is null then continue; end if;
    insert into public.document_reminders (tenant_id, document_id, expires_on, lead_days) values (r.tenant_id, r.id, r.expires_on, v_lead)
      on conflict (tenant_id, document_id, expires_on, lead_days) do nothing returning id into v_ins;
    if v_ins is null then continue; end if;
    select coalesce(array_agg(distinct m.user_id), '{}') into v_recipients from public.tenant_memberships m
      where m.tenant_id = r.tenant_id and m.status = 'active' and (m.user_id = r.created_by or (m.role::text = any (private.doc_read_roles(r.category)) and m.role::text in ('super_admin','principal','admin_staff')));
    update public.document_reminders set recipients = cardinality(v_recipients) where id = v_ins;
    perform public.emit_domain_event(r.tenant_id, case when v_lead < 0 then 'document.expired' else 'document.expiring' end,
      jsonb_build_object('schema_version', 1, 'document_id', r.id, 'title', r.title, 'category', r.category, 'expires_on', r.expires_on, 'days_left', v_days, 'recipients', to_jsonb(v_recipients)),
      'doc-expiry:' || r.id::text || ':' || r.expires_on::text || ':' || v_lead::text);
    perform private.doc_log(r.tenant_id, r.id, null, null, 'expiry_reminder', 'allowed', 'cron', null, null, null, jsonb_build_object('days_left', v_days, 'lead_days', v_lead));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Requirements, reports, audit
-- ---------------------------------------------------------------------------
create function public.docs_requirements_set_v1(p_tenant_id uuid, p_actor_id uuid, p_subject_kind text, p_category text, p_label text, p_required boolean, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if private.doc_role(p_tenant_id, p_actor_id) not in ('super_admin','principal') then raise exception 'only a principal can set the required documents' using errcode = 'P0403'; end if;
  insert into public.document_requirements (tenant_id, subject_kind, category, label, is_required, updated_by, updated_at) values (p_tenant_id, p_subject_kind, p_category, btrim(p_label), coalesce(p_required, true), p_actor_id, p_now)
  on conflict (tenant_id, subject_kind, category) do update set label = excluded.label, is_required = excluded.is_required, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform private.doc_log(p_tenant_id, null, null, p_actor_id, 'requirements_set', 'allowed', null, null, null, null, jsonb_build_object('subject_kind', p_subject_kind, 'category', p_category, 'required', coalesce(p_required, true)));
  return jsonb_build_object('ok', true);
end $$;

create function public.docs_report_v1(p_tenant_id uuid, p_actor_id uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (p_now at time zone 'Asia/Kolkata')::date; v_role text := private.doc_role(p_tenant_id, p_actor_id);
begin
  if v_role not in ('super_admin','principal','admin_staff') then raise exception 'not authorised' using errcode = 'P0403'; end if;
  return jsonb_build_object(
    'by_category', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from public.documents where tenant_id = p_tenant_id and status = 'active' group by category) s), '{}'::jsonb),
    'totals', (select jsonb_build_object('active', count(*) filter (where status = 'active'), 'archived', count(*) filter (where status = 'archived'), 'deleted', count(*) filter (where status = 'deleted')) from public.documents where tenant_id = p_tenant_id),
    'storage_bytes', coalesce((select sum(size_bytes) from public.document_versions where tenant_id = p_tenant_id and status in ('active','superseded')), 0),
    'expiring_30', (select count(*) from public.documents where tenant_id = p_tenant_id and status = 'active' and expires_on between v_today and v_today + 30),
    'expired', (select count(*) from public.documents where tenant_id = p_tenant_id and status = 'active' and expires_on < v_today),
    'pending_uploads', (select count(*) from public.document_versions where tenant_id = p_tenant_id and status = 'pending'),
    'active_shares', (select count(*) from public.document_shares where tenant_id = p_tenant_id and revoked_at is null and expires_at > p_now),
    'denied_7d', (select count(*) from public.document_access_log where tenant_id = p_tenant_id and outcome = 'denied' and created_at > p_now - interval '7 days'),
    'downloads_7d', (select count(*) from public.document_access_log where tenant_id = p_tenant_id and outcome = 'allowed' and action in ('download','attachment_open') and created_at > p_now - interval '7 days'),
    'expiring', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'category', category, 'expires_on', expires_on, 'days_left', expires_on - v_today) order by expires_on) from (
        select id, title, category, expires_on from public.documents where tenant_id = p_tenant_id and status = 'active' and expires_on <= v_today + 60 order by expires_on limit 20) e), '[]'::jsonb),
    'requirements', coalesce((select jsonb_agg(jsonb_build_object('subject_kind', subject_kind, 'category', category, 'label', label, 'is_required', is_required) order by subject_kind, category) from public.document_requirements where tenant_id = p_tenant_id), '[]'::jsonb));
end $$;

-- Students (or staff) who lack a required document: the checklist behind "student and employee document records".
create function public.docs_missing_v1(p_tenant_id uuid, p_actor_id uuid, p_subject_kind text, p_category text, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.doc_role(p_tenant_id, p_actor_id) not in ('super_admin','principal','admin_staff') then raise exception 'not authorised' using errcode = 'P0403'; end if;
  if p_subject_kind = 'student' then
    return jsonb_build_object('total', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active' and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.subject_kind = 'student' and d.subject_id = s.id and d.category = p_category and d.status = 'active' and d.current_version_id is not null)),
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'admission_no', x.admission_no, 'class_label', x.class_label)) from (
        select s.id, s.full_name, s.admission_no, s.class_label from public.students s where s.tenant_id = p_tenant_id and s.status = 'active'
          and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.subject_kind = 'student' and d.subject_id = s.id and d.category = p_category and d.status = 'active' and d.current_version_id is not null)
        order by s.class_label, s.full_name limit least(greatest(p_limit, 1), 500)) x), '[]'::jsonb));
  end if;
  return jsonb_build_object('total', (select count(*) from public.staff_profiles s where s.tenant_id = p_tenant_id and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.subject_kind = 'staff' and d.subject_id = s.id and d.category = p_category and d.status = 'active' and d.current_version_id is not null)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'admission_no', x.employee_code, 'class_label', x.designation)) from (
      select s.id, s.full_name, s.employee_code, s.designation from public.staff_profiles s where s.tenant_id = p_tenant_id
        and not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.subject_kind = 'staff' and d.subject_id = s.id and d.category = p_category and d.status = 'active' and d.current_version_id is not null)
      order by s.full_name limit least(greatest(p_limit, 1), 500)) x), '[]'::jsonb));
end $$;

create function public.docs_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f jsonb := coalesce(p_filters, '{}'::jsonb); v_limit integer := least(greatest(coalesce((f->>'limit')::integer, 100), 1), 500);
begin
  if private.doc_role(p_tenant_id, p_actor_id) not in ('super_admin','principal') then raise exception 'only a principal can read the access log' using errcode = 'P0403'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select a.id, a.document_id, a.version_id, a.actor_user_id, a.actor_role, a.action, a.outcome, a.via, a.reason, a.details, a.created_at, d.title
      from public.document_access_log a left join public.documents d on d.tenant_id = a.tenant_id and d.id = a.document_id
     where a.tenant_id = p_tenant_id
       and (nullif(f->>'document_id', '') is null or a.document_id = (f->>'document_id')::uuid)
       and (nullif(f->>'actor_user_id', '') is null or a.actor_user_id = (f->>'actor_user_id')::uuid)
       and (nullif(f->>'action', '') is null or a.action = f->>'action')
       and (nullif(f->>'outcome', '') is null or a.outcome = f->>'outcome')
     order by a.created_at desc limit v_limit) x), '[]'::jsonb);
end $$;

-- Every function above is for the server only.
revoke all on function public.docs_create_v1(uuid, uuid, text, text, text, uuid, text, text, text[], jsonb, date, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_create_v1(uuid, uuid, text, text, text, uuid, text, text, text[], jsonb, date, text, uuid, text, timestamptz) to service_role;
revoke all on function public.docs_version_begin_v1(uuid, uuid, uuid, text, bigint, text, text, text, text, date, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_version_begin_v1(uuid, uuid, uuid, text, bigint, text, text, text, text, date, timestamptz) to service_role;
revoke all on function public.docs_version_confirm_v1(uuid, uuid, uuid, bigint, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_version_confirm_v1(uuid, uuid, uuid, bigint, text, text, timestamptz) to service_role;
revoke all on function public.docs_version_peek_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_version_peek_v1(uuid, uuid, uuid, timestamptz) to service_role;
revoke all on function public.docs_pending_sweep_v1(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.docs_pending_sweep_v1(timestamptz, integer) to service_role;
revoke all on function public.docs_get_v1(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_get_v1(uuid, uuid, uuid, text, text, timestamptz) to service_role;
revoke all on function public.docs_file_authorize_v1(uuid, uuid, uuid, integer, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_file_authorize_v1(uuid, uuid, uuid, integer, text, text, text, timestamptz) to service_role;
revoke all on function public.docs_list_v1(uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_list_v1(uuid, uuid, jsonb, timestamptz) to service_role;
revoke all on function public.docs_update_v1(uuid, uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_update_v1(uuid, uuid, uuid, jsonb, timestamptz) to service_role;
revoke all on function public.docs_set_status_v1(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_set_status_v1(uuid, uuid, uuid, text, text, timestamptz) to service_role;
revoke all on function public.docs_share_v1(uuid, uuid, uuid, uuid, boolean, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_share_v1(uuid, uuid, uuid, uuid, boolean, integer, text, timestamptz) to service_role;
revoke all on function public.docs_share_revoke_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_share_revoke_v1(uuid, uuid, uuid, timestamptz) to service_role;
revoke all on function public.docs_attachment_issue_v1(uuid, uuid, uuid, uuid, text, integer, integer, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_attachment_issue_v1(uuid, uuid, uuid, uuid, text, integer, integer, boolean, text, timestamptz) to service_role;
revoke all on function public.docs_attachment_open_v1(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_attachment_open_v1(uuid, text, text, text, timestamptz) to service_role;
revoke all on function public.docs_attachment_revoke_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_attachment_revoke_v1(uuid, uuid, uuid, timestamptz) to service_role;
revoke all on function public.docs_ref_resolve_v1(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_ref_resolve_v1(uuid, uuid, text, text, timestamptz) to service_role;
revoke all on function public.docs_register_certificate_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_register_certificate_v1(uuid, uuid, uuid, timestamptz) to service_role;
revoke all on function public.docs_expiry_scan_v1(timestamptz, integer[], integer) from public, anon, authenticated;
grant execute on function public.docs_expiry_scan_v1(timestamptz, integer[], integer) to service_role;
revoke all on function public.docs_requirements_set_v1(uuid, uuid, text, text, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_requirements_set_v1(uuid, uuid, text, text, text, boolean, timestamptz) to service_role;
revoke all on function public.docs_report_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.docs_report_v1(uuid, uuid, timestamptz) to service_role;
revoke all on function public.docs_missing_v1(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.docs_missing_v1(uuid, uuid, text, text, integer) to service_role;
revoke all on function public.docs_audit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.docs_audit_list_v1(uuid, uuid, jsonb) to service_role;
