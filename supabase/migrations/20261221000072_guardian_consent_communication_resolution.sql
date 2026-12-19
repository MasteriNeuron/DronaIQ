-- Module 4, part 3: consent lifecycle (versioned notices, digital requests, tamper-evident immutable ledger, expiry, renewal, immediate revocation),
-- communication and language preferences, guardian notifications with acknowledgement tracking (Module 18 hand-off, fail-closed), duplicate guardian / household
-- resolution (maker-checker merges), reports and the versioned integration contracts for Modules 1, 2, 9, 14 and 19.
-- Same access model as parts 1 and 2: forced RLS, SELECT-only policies for authenticated users, every write through a service_role-only SECURITY DEFINER RPC.

-- ===========================================================================
-- A. Consent notices (versioned wording, published by a second leader) and the immutable consent ledger
-- ===========================================================================
create table public.fam_consent_notices (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  purpose      text not null check (purpose ~ '^[a-z][a-z0-9_]{1,40}$'),
  version      integer not null check (version >= 1),
  title        text not null check (private.fam_safe_text(title, 3, 160)),
  summary      text not null check (private.fam_safe_text(summary, 10, 2000)),
  text_sha256  text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  scope_kind   text not null default 'standing' check (scope_kind in ('standing','event')),
  validity_days integer check (validity_days is null or validity_days between 1 and 1830),
  status       text not null default 'draft' check (status in ('draft','active','retired')),
  created_by   uuid not null,
  approved_by  uuid,
  approved_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (tenant_id, purpose, version),
  unique (tenant_id, id),
  check (approved_by is null or approved_by <> created_by),
  check (status <> 'active' or approved_by is not null)
);
create unique index fam_consent_notices_one_active on public.fam_consent_notices (tenant_id, purpose) where status = 'active';

create table public.fam_consent_requests (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  student_id   uuid not null,
  guardian_id  uuid not null,
  notice_id    uuid not null,
  purpose      text not null,
  scope_ref    text not null default '' check (scope_ref = '' or scope_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
  status       text not null default 'pending' check (status in ('pending','granted','declined','expired','cancelled')),
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  requested_by uuid not null,
  expires_at   timestamptz not null,
  responded_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (tenant_id, idempotency_key, guardian_id),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id),
  foreign key (tenant_id, notice_id) references public.fam_consent_notices (tenant_id, id)
);
create unique index fam_consent_requests_one_pending on public.fam_consent_requests (tenant_id, student_id, guardian_id, purpose, scope_ref) where status = 'pending';
create index fam_consent_requests_guardian_idx on public.fam_consent_requests (tenant_id, guardian_id, status);

create table public.fam_consents (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  student_id     uuid not null,
  guardian_id    uuid not null,
  purpose        text not null,
  scope_ref      text not null default '',
  notice_id      uuid,
  notice_version integer,
  decision       text not null check (decision in ('granted','denied','revoked')),
  method         text not null check (method in ('portal','staff_recorded','paper_scan')),
  valid_from     timestamptz not null,
  valid_until    timestamptz,
  request_id     uuid,
  evidence_ref   text check (evidence_ref is null or private.fam_private_key_ok(evidence_ref)),
  client_hash    text check (client_hash is null or client_hash ~ '^[0-9a-f]{64}$'),
  reason         text check (reason is null or private.fam_safe_text(reason, 3, 500)),
  recorded_by    uuid not null,
  prev_hash      text not null,
  receipt_hash   text not null check (receipt_hash ~ '^[0-9a-f]{64}$'),
  created_at     timestamptz not null,
  unique (tenant_id, receipt_hash),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index fam_consents_student_idx on public.fam_consents (tenant_id, student_id, created_at desc);
create trigger fam_consents_immutable before update on public.fam_consents for each row execute function private.fam_immutable_row();

create table public.fam_consent_state (
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  student_id  uuid not null,
  purpose     text not null,
  scope_ref   text not null default '',
  status      text not null check (status in ('granted','denied','revoked')),
  guardian_id uuid not null,
  consent_id  uuid not null,
  notice_version integer,
  valid_until timestamptz,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, student_id, purpose, scope_ref),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);

-- ===========================================================================
-- B. Communication and language preferences, notifications with acknowledgement tracking
-- ===========================================================================
create table public.fam_comm_prefs (
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  guardian_id  uuid not null,
  channels     text[] not null default array['sms','email','in_app'] check (channels <@ array['sms','whatsapp','email','push','in_app'] and cardinality(channels) between 1 and 5),
  language     text not null default 'en' check (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
  quiet_start  time,
  quiet_end    time,
  category_optouts text[] not null default '{}' check (category_optouts <@ private.fam_categories() and not ('emergency' = any (category_optouts))),
  version      integer not null default 1,
  updated_by   uuid not null,
  updated_at   timestamptz not null default now(),
  primary key (tenant_id, guardian_id),
  check ((quiet_start is null) = (quiet_end is null)),
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade
);

create table public.fam_dispatches (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  student_id    uuid,
  guardian_id   uuid not null,
  kind          text not null check (kind in ('consent_request','consent_renewal','relationship_decision','notice')),
  category      text not null default 'communications' check (category = any (private.fam_categories())),
  subject_ref   text check (subject_ref is null or subject_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$'),
  template_key  text not null check (template_key ~ '^[a-z][a-z0-9_.]{2,60}$'),
  payload       jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and length(payload::text) <= 2000),
  status        text not null default 'pending' check (status in ('pending','claimed','sent','failed','suppressed')),
  ack_state     text not null default 'not_required' check (ack_state in ('not_required','awaiting','acknowledged','overdue')),
  ack_deadline  timestamptz,
  acked_at      timestamptz,
  idempotency_key text not null check (length(idempotency_key) between 8 and 160),
  attempts      integer not null default 0,
  lease_until   timestamptz,
  provider_ref  text check (provider_ref is null or provider_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:/=-]{0,150}$'),
  last_error    text check (last_error is null or length(last_error) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  unique (tenant_id, id),
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index fam_dispatches_queue_idx on public.fam_dispatches (tenant_id, status, created_at) where status in ('pending','claimed');
create index fam_dispatches_guardian_idx on public.fam_dispatches (tenant_id, guardian_id, created_at desc);

-- ===========================================================================
-- C. Duplicate resolution
-- ===========================================================================
create table public.fam_duplicate_candidates (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  kind       text not null check (kind in ('guardian','household')),
  a_id       uuid not null,
  b_id       uuid not null,
  score      integer not null check (score between 1 and 100),
  reasons    jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  status     text not null default 'open' check (status in ('open','dismissed','merged')),
  decided_by uuid,
  created_at timestamptz not null default now(),
  check (a_id < b_id),
  unique (tenant_id, kind, a_id, b_id)
);

create table public.fam_merge_requests (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  kind        text not null check (kind in ('guardian','household')),
  survivor_id uuid not null,
  merged_id   uuid not null,
  reason      text not null check (private.fam_safe_text(reason, 5, 500)),
  status      text not null default 'pending' check (status in ('pending','applied','rejected')),
  requested_by uuid not null,
  decided_by  uuid,
  decided_at  timestamptz,
  summary     jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object'),
  created_at  timestamptz not null default now(),
  check (survivor_id <> merged_id),
  check (decided_by is null or decided_by <> requested_by)
);
create unique index fam_merge_one_pending on public.fam_merge_requests (tenant_id, kind, merged_id) where status = 'pending';

-- ===========================================================================
-- D. RLS and privileges
-- ===========================================================================
alter table public.fam_consent_notices      enable row level security; alter table public.fam_consent_notices      force row level security;
alter table public.fam_consent_requests     enable row level security; alter table public.fam_consent_requests     force row level security;
alter table public.fam_consents             enable row level security; alter table public.fam_consents             force row level security;
alter table public.fam_consent_state        enable row level security; alter table public.fam_consent_state        force row level security;
alter table public.fam_comm_prefs           enable row level security; alter table public.fam_comm_prefs           force row level security;
alter table public.fam_dispatches           enable row level security; alter table public.fam_dispatches           force row level security;
alter table public.fam_duplicate_candidates enable row level security; alter table public.fam_duplicate_candidates force row level security;
alter table public.fam_merge_requests       enable row level security; alter table public.fam_merge_requests       force row level security;

revoke all on public.fam_consent_notices, public.fam_consent_requests, public.fam_consents, public.fam_consent_state, public.fam_comm_prefs, public.fam_dispatches,
  public.fam_duplicate_candidates, public.fam_merge_requests from public, anon, authenticated;
grant select on public.fam_consent_notices, public.fam_consent_requests, public.fam_consents, public.fam_consent_state, public.fam_comm_prefs, public.fam_dispatches,
  public.fam_duplicate_candidates, public.fam_merge_requests to authenticated, service_role;

create policy fam_notices_select_staff on public.fam_consent_notices for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_notices_select_parent on public.fam_consent_notices for select to authenticated using (status in ('active','retired') and private.member_role_in(tenant_id, array['parent']));
create policy fam_consent_requests_select_staff on public.fam_consent_requests for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_consent_requests_select_own on public.fam_consent_requests for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and guardian_id in (select g.id from public.guardians g where g.tenant_id = fam_consent_requests.tenant_id and g.user_id = (select auth.uid())));
create policy fam_consents_select_staff on public.fam_consents for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_consents_select_guardian on public.fam_consents for select to authenticated using (private.is_guardian_of(tenant_id, student_id));
create policy fam_consent_state_select_staff on public.fam_consent_state for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_consent_state_select_guardian on public.fam_consent_state for select to authenticated using (private.is_guardian_of(tenant_id, student_id));
create policy fam_comm_prefs_select_staff on public.fam_comm_prefs for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_comm_prefs_select_own on public.fam_comm_prefs for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and guardian_id in (select g.id from public.guardians g where g.tenant_id = fam_comm_prefs.tenant_id and g.user_id = (select auth.uid())));
create policy fam_dispatches_select_staff on public.fam_dispatches for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_dispatches_select_own on public.fam_dispatches for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and guardian_id in (select g.id from public.guardians g where g.tenant_id = fam_dispatches.tenant_id and g.user_id = (select auth.uid())));
create policy fam_duplicates_select on public.fam_duplicate_candidates for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_merge_select on public.fam_merge_requests for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

-- ===========================================================================
-- E. Notifications (Module 18 hand-off) and acknowledgement tracking
-- ===========================================================================
create function private.fam_enqueue(p_tenant uuid, p_student uuid, p_guardian uuid, p_kind text, p_subject text, p_template text, p_payload jsonb, p_requires_ack boolean, p_ack_hours integer, p_idem text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_status text := 'pending'; v_err text; v_reason text; v_hours integer := coalesce(p_ack_hours, (private.fam_cfg(p_tenant) ->> 'ack_deadline_hours')::integer);
begin
  select id into v_id from public.fam_dispatches where tenant_id = p_tenant and idempotency_key = p_idem;
  if found then return v_id; end if;
  if p_student is not null and private.fam_restricted(p_tenant, p_student, p_guardian, array['no_contact','no_info_access'], 'communications') then
    v_status := 'suppressed'; v_err := 'restricted_by_order';
  elsif p_student is not null and p_kind in ('consent_request','consent_renewal','notice') then
    v_reason := private.fam_access_reason(p_tenant, p_student, p_guardian, 'communications', 'contact');
    if v_reason <> 'allowed' then v_status := 'suppressed'; v_err := v_reason; end if;
  end if;
  insert into public.fam_dispatches (tenant_id, student_id, guardian_id, kind, subject_ref, template_key, payload, status, ack_state, ack_deadline, idempotency_key, last_error)
  values (p_tenant, p_student, p_guardian, p_kind, p_subject, p_template, coalesce(p_payload, '{}'::jsonb), v_status,
          case when p_requires_ack and v_status = 'pending' then 'awaiting' else 'not_required' end,
          case when p_requires_ack and v_status = 'pending' then now() + make_interval(hours => v_hours) end, p_idem, v_err)
  on conflict (tenant_id, idempotency_key) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.fam_dispatches where tenant_id = p_tenant and idempotency_key = p_idem; end if;
  return v_id;
end $$;
revoke all on function private.fam_enqueue(uuid, uuid, uuid, text, text, text, jsonb, boolean, integer, text) from public, anon, authenticated;

create function public.send_fam_notice(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_guardian_id uuid, p_template_key text, p_payload jsonb, p_requires_ack boolean, p_ack_hours integer, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; r record; v_ids uuid[] := '{}'; k text; v jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then raise exception 'an idempotency key of 8-100 characters is required' using errcode = '22023'; end if;
  if p_template_key is null or p_template_key !~ '^[a-z][a-z0-9_.]{2,60}$' then raise exception 'invalid template key' using errcode = '22023'; end if;
  if p_ack_hours is not null and p_ack_hours not between 1 and 720 then raise exception 'ack hours out of range' using errcode = '22003'; end if;
  if private.fam_jt(coalesce(p_payload, '{}'::jsonb)) <> 'object' then raise exception 'payload must be an object' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each(coalesce(p_payload, '{}'::jsonb)) loop
    if k !~ '^[a-z][a-z0-9_]{0,40}$' or jsonb_typeof(v) not in ('string','number','boolean') or (jsonb_typeof(v) = 'string' and (private.fam_text_unsafe(v #>> '{}') or length(v #>> '{}') > 300)) then raise exception 'invalid payload value for %', k using errcode = '22023'; end if;
  end loop;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  for r in select sg.guardian_id from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status = 'verified' and (p_guardian_id is null or sg.guardian_id = p_guardian_id) loop
    v_id := private.fam_enqueue(p_tenant_id, p_student_id, r.guardian_id, 'notice', null, p_template_key, p_payload, coalesce(p_requires_ack, false), p_ack_hours, p_idempotency_key || ':' || r.guardian_id::text);
    v_ids := v_ids || v_id;
  end loop;
  perform private.audit(p_tenant_id, 'family.notice.queued', 'student', p_student_id::text, jsonb_build_object('template', p_template_key, 'recipients', cardinality(v_ids)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'queued', 'dispatch_ids', to_jsonb(v_ids));
end $$;
revoke all on function public.send_fam_notice(uuid, uuid, uuid, uuid, text, jsonb, boolean, integer, text) from public, anon, authenticated;
grant execute on function public.send_fam_notice(uuid, uuid, uuid, uuid, text, jsonb, boolean, integer, text) to service_role;

-- Module 18 claims work. Fail closed: while the communication adapter is unavailable nothing is handed out. Eligibility is re-checked at claim time.
create function public.claim_fam_dispatches(p_tenant_id uuid, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_items jsonb := '[]'::jsonb; r record; v_reason text; v_prefs record; g public.guardians%rowtype;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  if not private.fam_adapter_up(p_tenant_id, 'communication') then return jsonb_build_object('adapter', 'unavailable', 'items', '[]'::jsonb); end if;
  for r in select * from public.fam_dispatches where tenant_id = p_tenant_id and ((status = 'pending') or (status = 'claimed' and lease_until < now())) order by created_at limit p_limit for update skip locked loop
    if r.student_id is not null then
      v_reason := case when private.fam_restricted(p_tenant_id, r.student_id, r.guardian_id, array['no_contact','no_info_access'], 'communications') then 'restricted_by_order' else 'allowed' end;
      if v_reason = 'allowed' and r.kind in ('consent_request','consent_renewal','notice') then v_reason := private.fam_access_reason(p_tenant_id, r.student_id, r.guardian_id, 'communications', 'contact'); end if;
      if v_reason <> 'allowed' then
        update public.fam_dispatches set status = 'suppressed', ack_state = 'not_required', ack_deadline = null, last_error = v_reason, updated_at = now() where id = r.id;
        continue;
      end if;
    end if;
    select * into g from public.guardians where tenant_id = p_tenant_id and id = r.guardian_id;
    select * into v_prefs from public.fam_comm_prefs where tenant_id = p_tenant_id and guardian_id = r.guardian_id;
    update public.fam_dispatches set status = 'claimed', attempts = attempts + 1, lease_until = now() + interval '10 minutes', updated_at = now() where id = r.id;
    v_items := v_items || jsonb_build_object('dispatch_id', r.id, 'kind', r.kind, 'template_key', r.template_key, 'payload', r.payload, 'student_id', r.student_id, 'guardian_id', r.guardian_id, 'category', r.category,
      'recipient', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
      'channels', coalesce(to_jsonb(v_prefs.channels), '["sms","email","in_app"]'::jsonb), 'language', coalesce(v_prefs.language, 'en'),
      'idempotency_key', r.idempotency_key, 'requires_ack', r.ack_state = 'awaiting', 'ack_deadline', r.ack_deadline);
  end loop;
  return jsonb_build_object('adapter', 'available', 'contract', 'family-dispatch.v1', 'items', v_items);
end $$;
revoke all on function public.claim_fam_dispatches(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_fam_dispatches(uuid, integer) to service_role;

create function public.complete_fam_dispatch(p_tenant_id uuid, p_dispatch_id uuid, p_outcome text, p_provider_ref text, p_error text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.fam_dispatches%rowtype;
begin
  if p_outcome not in ('sent','failed') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into d from public.fam_dispatches where tenant_id = p_tenant_id and id = p_dispatch_id for update;
  if not found then raise exception 'dispatch not found' using errcode = 'P0404'; end if;
  if d.status = p_outcome then return jsonb_build_object('status', d.status, 'replayed', true); end if;
  if d.status <> 'claimed' then raise exception 'the dispatch is %', d.status using errcode = 'P0409'; end if;
  update public.fam_dispatches set status = p_outcome, provider_ref = p_provider_ref, last_error = left(p_error, 300), lease_until = null,
    ack_state = case when p_outcome = 'failed' then 'not_required' else ack_state end, ack_deadline = case when p_outcome = 'failed' then null else ack_deadline end, updated_at = now() where id = d.id;
  return jsonb_build_object('status', p_outcome, 'replayed', false);
end $$;
revoke all on function public.complete_fam_dispatch(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_fam_dispatch(uuid, uuid, text, text, text) to service_role;

create function public.acknowledge_fam_dispatch(p_tenant_id uuid, p_actor_user_id uuid, p_dispatch_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare d public.fam_dispatches%rowtype; g_user uuid;
begin
  select * into d from public.fam_dispatches where tenant_id = p_tenant_id and id = p_dispatch_id for update;
  if not found then raise exception 'notice not found' using errcode = 'P0404'; end if;
  select user_id into g_user from public.guardians where tenant_id = p_tenant_id and id = d.guardian_id;
  if g_user is null or g_user <> p_actor_user_id or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then raise exception 'not permitted' using errcode = '42501'; end if;
  if d.ack_state = 'acknowledged' then return jsonb_build_object('status', 'acknowledged', 'replayed', true); end if;
  if d.ack_state = 'not_required' then raise exception 'this notice does not need an acknowledgement' using errcode = 'P0422'; end if;
  if d.status not in ('sent','claimed','pending') then raise exception 'the notice is %', d.status using errcode = 'P0409'; end if;
  update public.fam_dispatches set ack_state = 'acknowledged', acked_at = now(), updated_at = now() where id = d.id;
  return jsonb_build_object('status', 'acknowledged', 'replayed', false);
end $$;
revoke all on function public.acknowledge_fam_dispatch(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.acknowledge_fam_dispatch(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- F. Communication and language preferences
-- ===========================================================================
create function public.set_fam_comm_prefs(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_channels text[], p_language text, p_quiet_start time, p_quiet_end time, p_category_optouts text[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; v_kind text;
begin
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id and status = 'active';
  if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  v_kind := private.fam_actor_kind(p_tenant_id, p_actor_user_id, g.user_id);
  if v_kind is null then raise exception 'not permitted' using errcode = '42501'; end if;
  insert into public.fam_comm_prefs (tenant_id, guardian_id, channels, language, quiet_start, quiet_end, category_optouts, updated_by)
  values (p_tenant_id, p_guardian_id, coalesce(p_channels, array['sms','email','in_app']), coalesce(p_language, 'en'), p_quiet_start, p_quiet_end, coalesce(p_category_optouts, '{}'), p_actor_user_id)
  on conflict (tenant_id, guardian_id) do update set channels = excluded.channels, language = excluded.language, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end,
    category_optouts = excluded.category_optouts, updated_by = excluded.updated_by, version = public.fam_comm_prefs.version + 1, updated_at = now();
  perform private.audit(p_tenant_id, 'family.prefs.updated', 'guardian', p_guardian_id::text, '{}'::jsonb, p_actor_user_id, v_kind);
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.set_fam_comm_prefs(uuid, uuid, uuid, text[], text, time, time, text[]) from public, anon, authenticated;
grant execute on function public.set_fam_comm_prefs(uuid, uuid, uuid, text[], text, time, time, text[]) to service_role;

-- ===========================================================================
-- G. Consent lifecycle
-- ===========================================================================
create function public.create_fam_consent_notice(p_tenant_id uuid, p_actor_user_id uuid, p_purpose text, p_title text, p_summary text, p_text_sha256 text, p_scope_kind text, p_validity_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_ver integer; v_id uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  perform pg_advisory_xact_lock(hashtextextended('fam_notice:' || p_tenant_id::text || ':' || coalesce(p_purpose, ''), 0));
  select coalesce(max(version), 0) + 1 into v_ver from public.fam_consent_notices where tenant_id = p_tenant_id and purpose = p_purpose;
  insert into public.fam_consent_notices (tenant_id, purpose, version, title, summary, text_sha256, scope_kind, validity_days, created_by)
  values (p_tenant_id, p_purpose, v_ver, p_title, p_summary, lower(p_text_sha256), coalesce(p_scope_kind, 'standing'), p_validity_days, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'family.consent_notice.created', 'fam_consent_notice', v_id::text, jsonb_build_object('purpose', p_purpose, 'version', v_ver), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'draft', 'notice_id', v_id, 'version', v_ver);
end $$;
revoke all on function public.create_fam_consent_notice(uuid, uuid, text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.create_fam_consent_notice(uuid, uuid, text, text, text, text, text, integer) to service_role;

create function public.publish_fam_consent_notice(p_tenant_id uuid, p_actor_user_id uuid, p_notice_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare n public.fam_consent_notices%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  select * into n from public.fam_consent_notices where tenant_id = p_tenant_id and id = p_notice_id for update;
  if not found then raise exception 'notice not found' using errcode = 'P0404'; end if;
  if n.status = 'active' then return jsonb_build_object('status', 'active', 'replayed', true); end if;
  if n.status <> 'draft' then raise exception 'the notice is %', n.status using errcode = 'P0409'; end if;
  if n.created_by = p_actor_user_id then raise exception 'maker-checker: a different leader must publish the notice' using errcode = 'P0422'; end if;
  update public.fam_consent_notices set status = 'retired' where tenant_id = p_tenant_id and purpose = n.purpose and status = 'active';
  update public.fam_consent_notices set status = 'active', approved_by = p_actor_user_id, approved_at = now() where id = n.id;
  perform private.audit(p_tenant_id, 'family.consent_notice.published', 'fam_consent_notice', n.id::text, jsonb_build_object('purpose', n.purpose, 'version', n.version), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'active', 'replayed', false);
end $$;
revoke all on function public.publish_fam_consent_notice(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_fam_consent_notice(uuid, uuid, uuid) to service_role;

-- Append a ledger entry (hash-chained per child) and refresh the current state in one step. Caller holds the child's consent lock.
create function private.fam_ledger(p_tenant uuid, p_student uuid, p_guardian uuid, p_purpose text, p_scope text, p_notice uuid, p_notice_ver integer, p_decision text, p_method text,
  p_valid_until timestamptz, p_request uuid, p_evidence text, p_client_hash text, p_reason text, p_actor uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_prev text; v_now timestamptz := clock_timestamp(); v_hash text; v_id uuid := gen_random_uuid();
begin
  select receipt_hash into v_prev from public.fam_consents where tenant_id = p_tenant and student_id = p_student order by created_at desc, id desc limit 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := encode(sha256(convert_to(v_prev || '|' || p_tenant::text || '|' || p_student::text || '|' || p_guardian::text || '|' || p_purpose || '|' || p_scope || '|' || coalesce(p_notice_ver::text, '') || '|' || p_decision || '|'
            || coalesce(to_char(p_valid_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '') || '|' || to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(p_client_hash, ''), 'UTF8')), 'hex');
  insert into public.fam_consents (id, tenant_id, student_id, guardian_id, purpose, scope_ref, notice_id, notice_version, decision, method, valid_from, valid_until, request_id, evidence_ref, client_hash, reason, recorded_by, prev_hash, receipt_hash, created_at)
  values (v_id, p_tenant, p_student, p_guardian, p_purpose, p_scope, p_notice, p_notice_ver, p_decision, p_method, v_now, p_valid_until, p_request, p_evidence, p_client_hash, p_reason, p_actor, v_prev, v_hash, v_now);
  insert into public.fam_consent_state (tenant_id, student_id, purpose, scope_ref, status, guardian_id, consent_id, notice_version, valid_until)
  values (p_tenant, p_student, p_purpose, p_scope, p_decision, p_guardian, v_id, p_notice_ver, p_valid_until)
  on conflict (tenant_id, student_id, purpose, scope_ref) do update set status = excluded.status, guardian_id = excluded.guardian_id, consent_id = excluded.consent_id, notice_version = excluded.notice_version,
    valid_until = excluded.valid_until, version = public.fam_consent_state.version + 1, updated_at = now();
  perform public.emit_domain_event(p_tenant, 'family.consent.' || p_decision, jsonb_build_object('contract', 'family-event.v1', 'student_id', p_student, 'purpose', p_purpose, 'scope_ref', p_scope, 'consent_id', v_id), 'fam-consent:' || v_id::text);
  return v_id;
end $$;
revoke all on function private.fam_ledger(uuid, uuid, uuid, text, text, uuid, integer, text, text, timestamptz, uuid, text, text, text, uuid) from public, anon, authenticated;

create function public.request_fam_consent(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_guardian_id uuid, p_purpose text, p_scope_ref text, p_expires_in_days integer, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare n public.fam_consent_notices%rowtype; r record; v_scope text := coalesce(p_scope_ref, ''); v_id uuid; v_ids uuid[] := '{}'; v_skipped integer := 0; v_dispatch uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff','teacher']);
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then raise exception 'an idempotency key of 8-100 characters is required' using errcode = '22023'; end if;
  if p_expires_in_days is null or p_expires_in_days not between 1 and 180 then raise exception 'expiry must be 1-180 days' using errcode = '22003'; end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  select * into n from public.fam_consent_notices where tenant_id = p_tenant_id and purpose = p_purpose and status = 'active';
  if not found then raise exception 'there is no published notice for %', p_purpose using errcode = 'P0422'; end if;
  if (n.scope_kind = 'event') <> (v_scope <> '') then raise exception 'a % consent % a scope reference', n.scope_kind, case when n.scope_kind = 'event' then 'needs' else 'does not take' end using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_consent:' || p_student_id::text, 0));
  for r in select sg.guardian_id from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status = 'verified' and (p_guardian_id is null or sg.guardian_id = p_guardian_id) loop
    if private.fam_access_reason(p_tenant_id, p_student_id, r.guardian_id, 'communications', 'consent') <> 'allowed' then v_skipped := v_skipped + 1; continue; end if;
    insert into public.fam_consent_requests (tenant_id, student_id, guardian_id, notice_id, purpose, scope_ref, idempotency_key, requested_by, expires_at)
    values (p_tenant_id, p_student_id, r.guardian_id, n.id, p_purpose, v_scope, p_idempotency_key, p_actor_user_id, now() + make_interval(days => p_expires_in_days))
    on conflict do nothing returning id into v_id;
    if v_id is null then
      select id into v_id from public.fam_consent_requests where tenant_id = p_tenant_id and student_id = p_student_id and guardian_id = r.guardian_id and purpose = p_purpose and scope_ref = v_scope and status = 'pending';
      if v_id is null then select id into v_id from public.fam_consent_requests where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key and guardian_id = r.guardian_id; end if;
    else
      v_dispatch := private.fam_enqueue(p_tenant_id, p_student_id, r.guardian_id, 'consent_request', v_id::text, 'consent_request_' || p_purpose, jsonb_build_object('purpose', p_purpose, 'notice_version', n.version), true, p_expires_in_days * 24, 'consent-request:' || v_id::text);
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if cardinality(v_ids) = 0 then raise exception 'no eligible guardian can give this consent' using errcode = 'P0422'; end if;
  perform private.audit(p_tenant_id, 'family.consent.requested', 'student', p_student_id::text, jsonb_build_object('purpose', p_purpose, 'recipients', cardinality(v_ids), 'skipped', v_skipped), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'pending', 'request_ids', to_jsonb(v_ids), 'skipped_ineligible', v_skipped);
end $$;
revoke all on function public.request_fam_consent(uuid, uuid, uuid, uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.request_fam_consent(uuid, uuid, uuid, uuid, text, text, integer, text) to service_role;

create function public.respond_fam_consent(p_tenant_id uuid, p_actor_user_id uuid, p_request_id uuid, p_decision text, p_client_hash text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare rq public.fam_consent_requests%rowtype; n public.fam_consent_notices%rowtype; g public.guardians%rowtype; v_valid timestamptz; v_cid uuid; v_reason text;
begin
  if p_decision not in ('granted','denied') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if p_client_hash is not null and p_client_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid client hash' using errcode = '22023'; end if;
  select * into rq from public.fam_consent_requests where tenant_id = p_tenant_id and id = p_request_id;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = rq.guardian_id;
  if g.user_id is null or g.user_id <> p_actor_user_id or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then raise exception 'not permitted' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_consent:' || rq.student_id::text, 0));
  select * into rq from public.fam_consent_requests where id = rq.id for update;
  if (p_decision = 'granted' and rq.status = 'granted') or (p_decision = 'denied' and rq.status = 'declined') then return jsonb_build_object('status', rq.status, 'replayed', true); end if;
  if rq.status <> 'pending' then raise exception 'the request is %', rq.status using errcode = 'P0409'; end if;
  if rq.expires_at < now() then update public.fam_consent_requests set status = 'expired' where id = rq.id; raise exception 'the request has expired' using errcode = 'P0414'; end if;
  v_reason := private.fam_access_reason(p_tenant_id, rq.student_id, rq.guardian_id, 'communications', case when p_decision = 'granted' then 'consent' else 'access' end);
  if v_reason <> 'allowed' and not (p_decision = 'denied' and v_reason = 'category_not_granted') then raise exception 'you cannot respond to this request (%)', v_reason using errcode = '42501'; end if;
  select * into n from public.fam_consent_notices where tenant_id = p_tenant_id and id = rq.notice_id;
  v_valid := case when p_decision = 'granted' and n.validity_days is not null then now() + make_interval(days => n.validity_days)
                  when p_decision = 'granted' then now() + make_interval(days => (private.fam_cfg(p_tenant_id) ->> 'consent_default_validity_days')::integer) end;
  v_cid := private.fam_ledger(p_tenant_id, rq.student_id, rq.guardian_id, rq.purpose, rq.scope_ref, n.id, n.version, p_decision, 'portal', v_valid, rq.id, null, p_client_hash, null, p_actor_user_id);
  update public.fam_consent_requests set status = case when p_decision = 'granted' then 'granted' else 'declined' end, responded_at = now() where id = rq.id;
  perform private.audit(p_tenant_id, 'family.consent.' || p_decision, 'student', rq.student_id::text, jsonb_build_object('purpose', rq.purpose, 'notice_version', n.version), p_actor_user_id, 'parent');
  return jsonb_build_object('status', p_decision, 'consent_id', v_cid, 'valid_until', v_valid, 'replayed', false,
    'receipt_hash', (select receipt_hash from public.fam_consents where id = v_cid));
end $$;
revoke all on function public.respond_fam_consent(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.respond_fam_consent(uuid, uuid, uuid, text, text) to service_role;

-- Paper or in-person consent recorded by the school: needs the scanned evidence and an eligible guardian, exactly like the digital path.
create function public.record_fam_consent_offline(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_guardian_id uuid, p_purpose text, p_scope_ref text, p_decision text, p_evidence_ref text, p_valid_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare n public.fam_consent_notices%rowtype; v_scope text := coalesce(p_scope_ref, ''); v_cid uuid; v_valid timestamptz; g_user uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_decision not in ('granted','denied') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if not private.fam_private_key_ok(p_evidence_ref) then raise exception 'the scanned evidence must be a private storage key' using errcode = '22023'; end if;
  select user_id into g_user from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id;
  if g_user is not null and g_user = p_actor_user_id then raise exception 'you cannot record consent for yourself' using errcode = '42501'; end if;
  select * into n from public.fam_consent_notices where tenant_id = p_tenant_id and purpose = p_purpose and status = 'active';
  if not found then raise exception 'there is no published notice for %', p_purpose using errcode = 'P0422'; end if;
  if (n.scope_kind = 'event') <> (v_scope <> '') then raise exception 'scope reference does not match the notice' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_consent:' || p_student_id::text, 0));
  if p_decision = 'granted' and private.fam_access_reason(p_tenant_id, p_student_id, p_guardian_id, 'communications', 'consent') <> 'allowed' then raise exception 'this guardian cannot give consent' using errcode = 'P0422'; end if;
  v_valid := case when p_decision = 'granted' then now() + make_interval(days => coalesce(p_valid_days, n.validity_days, (private.fam_cfg(p_tenant_id) ->> 'consent_default_validity_days')::integer)) end;
  v_cid := private.fam_ledger(p_tenant_id, p_student_id, p_guardian_id, p_purpose, v_scope, n.id, n.version, p_decision, 'paper_scan', v_valid, null, p_evidence_ref, null, null, p_actor_user_id);
  perform private.audit(p_tenant_id, 'family.consent.recorded_offline', 'student', p_student_id::text, jsonb_build_object('purpose', p_purpose, 'decision', p_decision), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_decision, 'consent_id', v_cid, 'valid_until', v_valid);
end $$;
revoke all on function public.record_fam_consent_offline(uuid, uuid, uuid, uuid, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.record_fam_consent_offline(uuid, uuid, uuid, uuid, text, text, text, text, integer) to service_role;

-- Immediate revocation: any verified, unsuspended guardian of the child (or the school at a guardian's request) can revoke; it takes effect in the same transaction.
create function public.revoke_fam_consent(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_purpose text, p_scope_ref text, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_scope text := coalesce(p_scope_ref, ''); v_gid uuid; v_method text; v_cid uuid; st public.fam_consent_state%rowtype; v_cancelled integer;
begin
  if not private.fam_safe_text(p_reason, 3, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_consent:' || p_student_id::text, 0));
  if private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']) then
    v_method := 'staff_recorded';
    select guardian_id into v_gid from public.fam_consent_state where tenant_id = p_tenant_id and student_id = p_student_id and purpose = p_purpose and scope_ref = v_scope;
  else
    select g.id into v_gid from public.guardians g where g.tenant_id = p_tenant_id and g.user_id = p_actor_user_id and g.status = 'active';
    if v_gid is null or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) or private.fam_access_reason(p_tenant_id, p_student_id, v_gid, 'basic', 'access') <> 'allowed' then raise exception 'not permitted' using errcode = '42501'; end if;
    v_method := 'portal';
  end if;
  select * into st from public.fam_consent_state where tenant_id = p_tenant_id and student_id = p_student_id and purpose = p_purpose and scope_ref = v_scope for update;
  if not found then raise exception 'there is no consent to revoke' using errcode = 'P0404'; end if;
  if st.status = 'revoked' then return jsonb_build_object('status', 'revoked', 'replayed', true); end if;
  v_cid := private.fam_ledger(p_tenant_id, p_student_id, coalesce(v_gid, st.guardian_id), p_purpose, v_scope, null, st.notice_version, 'revoked', v_method, null, null, null, null, p_reason, p_actor_user_id);
  update public.fam_consent_requests set status = 'cancelled' where tenant_id = p_tenant_id and student_id = p_student_id and purpose = p_purpose and scope_ref = v_scope and status = 'pending';
  get diagnostics v_cancelled = row_count;
  perform private.audit(p_tenant_id, 'family.consent.revoked', 'student', p_student_id::text, jsonb_build_object('purpose', p_purpose, 'cancelled_requests', v_cancelled), p_actor_user_id, v_method);
  return jsonb_build_object('status', 'revoked', 'consent_id', v_cid, 'replayed', false);
end $$;
revoke all on function public.revoke_fam_consent(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.revoke_fam_consent(uuid, uuid, uuid, text, text, text) to service_role;

-- The authoritative consent answer for other modules (trips, media, medical, communications).
create function public.check_fam_consent(p_tenant_id uuid, p_student_id uuid, p_purpose text, p_scope_ref text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare st public.fam_consent_state%rowtype; v_reason text;
begin
  select * into st from public.fam_consent_state where tenant_id = p_tenant_id and student_id = p_student_id and purpose = p_purpose and scope_ref = coalesce(p_scope_ref, '');
  if not found then v_reason := 'no_record';
  elsif st.status = 'denied' then v_reason := 'denied';
  elsif st.status = 'revoked' then v_reason := 'revoked';
  elsif st.valid_until is not null and st.valid_until <= now() then v_reason := 'expired';
  else v_reason := 'granted'; end if;
  return jsonb_build_object('contract', 'guardian-consent.v1', 'granted', v_reason = 'granted', 'reason', v_reason, 'valid_until', st.valid_until, 'notice_version', st.notice_version);
end $$;
revoke all on function public.check_fam_consent(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.check_fam_consent(uuid, uuid, text, text) to service_role;

-- Recomputes the hash chain: proves no ledger row was altered or removed.
create function public.verify_fam_consent_chain(p_tenant_id uuid, p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare r record; v_prev text := repeat('0', 64); v_n integer := 0; v_hash text;
begin
  for r in select * from public.fam_consents where tenant_id = p_tenant_id and student_id = p_student_id order by created_at, id loop
    v_hash := encode(sha256(convert_to(v_prev || '|' || r.tenant_id::text || '|' || r.student_id::text || '|' || r.guardian_id::text || '|' || r.purpose || '|' || r.scope_ref || '|' || coalesce(r.notice_version::text, '') || '|' || r.decision || '|'
              || coalesce(to_char(r.valid_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), '') || '|' || to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || coalesce(r.client_hash, ''), 'UTF8')), 'hex');
    if r.prev_hash <> v_prev or r.receipt_hash <> v_hash then return jsonb_build_object('valid', false, 'broken_at', r.id, 'checked', v_n); end if;
    v_prev := r.receipt_hash; v_n := v_n + 1;
  end loop;
  return jsonb_build_object('valid', true, 'checked', v_n);
end $$;
revoke all on function public.verify_fam_consent_chain(uuid, uuid) from public, anon, authenticated;
grant execute on function public.verify_fam_consent_chain(uuid, uuid) to service_role;

-- Housekeeping that needs no external scheduler to be correct (access decisions are time-aware); a scheduler only makes the side effects prompt.
create function public.run_fam_maintenance(p_tenant_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_exp integer; v_over integer; v_ren integer := 0; r record; v_days integer := (private.fam_cfg(p_tenant_id) ->> 'consent_renewal_notice_days')::integer;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  update public.fam_consent_requests set status = 'expired' where tenant_id = p_tenant_id and status = 'pending' and expires_at < now();
  get diagnostics v_exp = row_count;
  update public.fam_dispatches set ack_state = 'overdue', updated_at = now() where tenant_id = p_tenant_id and ack_state = 'awaiting' and ack_deadline < now();
  get diagnostics v_over = row_count;
  for r in select st.student_id, st.purpose, st.scope_ref, st.consent_id, st.valid_until from public.fam_consent_state st
            where st.tenant_id = p_tenant_id and st.status = 'granted' and st.valid_until is not null and st.valid_until > now() and st.valid_until <= now() + make_interval(days => v_days) loop
    declare v_sg uuid; begin
      select sg.guardian_id into v_sg from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = r.student_id and sg.verification_status = 'verified'
         and private.fam_access_reason(p_tenant_id, r.student_id, sg.guardian_id, 'communications', 'consent') = 'allowed' order by sg.is_primary desc, sg.created_at limit 1;
      if v_sg is not null then
        perform private.fam_enqueue(p_tenant_id, r.student_id, v_sg, 'consent_renewal', r.consent_id::text, 'consent_renewal_' || r.purpose, jsonb_build_object('purpose', r.purpose), true, null, 'consent-renewal:' || r.consent_id::text);
        v_ren := v_ren + 1;
      end if;
    end;
  end loop;
  return jsonb_build_object('status', 'applied', 'requests_expired', v_exp, 'acks_overdue', v_over, 'renewal_notices_considered', v_ren);
end $$;
revoke all on function public.run_fam_maintenance(uuid, uuid) from public, anon, authenticated;
grant execute on function public.run_fam_maintenance(uuid, uuid) to service_role;

-- ===========================================================================
-- H. Duplicate guardian / household resolution (detection is automatic, merging is maker-checker)
-- ===========================================================================
create function public.scan_fam_duplicates(p_tenant_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_min integer := (private.fam_cfg(p_tenant_id) ->> 'duplicate_min_score')::integer; v_g integer := 0; v_h integer := 0; r record;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  for r in
    with pairs as (
      select a.id as a_id, b.id as b_id,
        (case when a.email is not null and a.email = b.email then 60 else 0 end) as s_email,
        (case when regexp_replace(lower(a.full_name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(b.full_name), '[^a-z0-9]', '', 'g') then 30 else 0 end) as s_name,
        (select case when count(*) > 0 then 25 else 0 end from public.student_guardians x join public.student_guardians y on y.tenant_id = x.tenant_id and y.student_id = x.student_id and y.guardian_id = b.id
          where x.tenant_id = p_tenant_id and x.guardian_id = a.id) as s_child
      from public.guardians a join public.guardians b on b.tenant_id = a.tenant_id and b.id > a.id
      where a.tenant_id = p_tenant_id and a.status = 'active' and b.status = 'active'
        and ((a.email is not null and a.email = b.email) or regexp_replace(lower(a.full_name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(b.full_name), '[^a-z0-9]', '', 'g')))
    select a_id, b_id, least(100, s_email + s_name + s_child) as score,
           to_jsonb(array_remove(array[case when s_email > 0 then 'same_email' end, case when s_name > 0 then 'same_name' end, case when s_child > 0 then 'shares_a_child' end], null)) as reasons
      from pairs
  loop
    if r.score >= v_min then
      insert into public.fam_duplicate_candidates (tenant_id, kind, a_id, b_id, score, reasons) values (p_tenant_id, 'guardian', r.a_id, r.b_id, r.score, r.reasons)
      on conflict (tenant_id, kind, a_id, b_id) do update set score = excluded.score, reasons = excluded.reasons where public.fam_duplicate_candidates.status = 'open';
      v_g := v_g + 1;
    end if;
  end loop;
  for r in
    select least(x.household_id, y.household_id) as a_id, greatest(x.household_id, y.household_id) as b_id
      from public.fam_household_members x join public.fam_household_members y on y.tenant_id = x.tenant_id and y.household_id <> x.household_id
       and ((x.student_id is not null and x.student_id = y.student_id) or (x.guardian_id is not null and x.guardian_id = y.guardian_id))
      join public.fam_households hx on hx.tenant_id = x.tenant_id and hx.id = x.household_id and hx.status = 'active'
      join public.fam_households hy on hy.tenant_id = y.tenant_id and hy.id = y.household_id and hy.status = 'active'
     where x.tenant_id = p_tenant_id group by 1, 2
  loop
    insert into public.fam_duplicate_candidates (tenant_id, kind, a_id, b_id, score, reasons) values (p_tenant_id, 'household', r.a_id, r.b_id, 90, '["shares_a_member"]'::jsonb)
    on conflict (tenant_id, kind, a_id, b_id) do nothing;
    v_h := v_h + 1;
  end loop;
  return jsonb_build_object('status', 'applied', 'guardian_pairs', v_g, 'household_pairs', v_h);
end $$;
revoke all on function public.scan_fam_duplicates(uuid, uuid) from public, anon, authenticated;
grant execute on function public.scan_fam_duplicates(uuid, uuid) to service_role;

create function public.dismiss_fam_duplicate(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  update public.fam_duplicate_candidates set status = 'dismissed', decided_by = p_actor_user_id where tenant_id = p_tenant_id and id = p_candidate_id and status = 'open';
  if not found then raise exception 'open candidate not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('status', 'dismissed');
end $$;
revoke all on function public.dismiss_fam_duplicate(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.dismiss_fam_duplicate(uuid, uuid, uuid) to service_role;

create function public.request_fam_merge(p_tenant_id uuid, p_actor_user_id uuid, p_kind text, p_survivor_id uuid, p_merged_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_kind not in ('guardian','household') or p_survivor_id = p_merged_id then raise exception 'invalid merge' using errcode = '22023'; end if;
  if p_kind = 'guardian' then
    perform 1 from public.guardians where tenant_id = p_tenant_id and id = p_survivor_id and status = 'active'; if not found then raise exception 'survivor not found' using errcode = 'P0404'; end if;
    perform 1 from public.guardians where tenant_id = p_tenant_id and id = p_merged_id and status = 'active'; if not found then raise exception 'guardian to merge not found' using errcode = 'P0404'; end if;
  else
    perform 1 from public.fam_households where tenant_id = p_tenant_id and id = p_survivor_id and status = 'active'; if not found then raise exception 'survivor not found' using errcode = 'P0404'; end if;
    perform 1 from public.fam_households where tenant_id = p_tenant_id and id = p_merged_id and status = 'active'; if not found then raise exception 'household to merge not found' using errcode = 'P0404'; end if;
  end if;
  insert into public.fam_merge_requests (tenant_id, kind, survivor_id, merged_id, reason, requested_by) values (p_tenant_id, p_kind, p_survivor_id, p_merged_id, p_reason, p_actor_user_id)
  on conflict do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.fam_merge_requests where tenant_id = p_tenant_id and kind = p_kind and merged_id = p_merged_id and status = 'pending'; return jsonb_build_object('status', 'pending', 'merge_id', v_id, 'replayed', true); end if;
  return jsonb_build_object('status', 'pending', 'merge_id', v_id, 'replayed', false);
end $$;
revoke all on function public.request_fam_merge(uuid, uuid, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_fam_merge(uuid, uuid, text, uuid, uuid, text) to service_role;

create function private.fam_merge_guardians(p_tenant uuid, p_survivor uuid, p_merged uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.guardians%rowtype; m public.guardians%rowtype; l record; sl public.student_guardians%rowtype; v_moved integer := 0; v_folded integer := 0; v_stu uuid[] := '{}';
begin
  perform 1 from public.guardians where tenant_id = p_tenant and id in (p_survivor, p_merged) order by id for update;
  select * into s from public.guardians where tenant_id = p_tenant and id = p_survivor;
  select * into m from public.guardians where tenant_id = p_tenant and id = p_merged;
  if s.status <> 'active' or m.status <> 'active' then raise exception 'both guardians must be active' using errcode = 'P0409'; end if;
  if s.user_id is not null and m.user_id is not null then raise exception 'both guardians have sign-in accounts; resolve the identities first' using errcode = 'P0422'; end if;
  for l in select * from public.student_guardians where tenant_id = p_tenant and guardian_id = p_merged order by id loop
    perform pg_advisory_xact_lock(hashtextextended('fam_student:' || l.student_id::text, 0));
    v_stu := v_stu || l.student_id;
    select * into sl from public.student_guardians where tenant_id = p_tenant and student_id = l.student_id and guardian_id = p_survivor for update;
    if found then
      update public.student_guardians set
        verification_status = case when sl.verification_status = 'verified' or l.verification_status <> 'verified' then sl.verification_status else 'verified' end,
        verified_by = case when sl.verification_status <> 'verified' and l.verification_status = 'verified' then l.verified_by else sl.verified_by end,
        verified_at = case when sl.verification_status <> 'verified' and l.verification_status = 'verified' then l.verified_at else sl.verified_at end,
        can_pickup = sl.can_pickup and l.can_pickup, receives_alerts = sl.receives_alerts and l.receives_alerts, can_consent = sl.can_consent and l.can_consent,
        access_state = case when 'suspended' in (sl.access_state, l.access_state) then 'suspended' when 'restricted' in (sl.access_state, l.access_state) then 'restricted' else 'active' end,
        version = sl.version + 1, updated_at = now() where id = sl.id;
      update public.fam_relationship_evidence e set link_id = sl.id where e.tenant_id = p_tenant and e.link_id = l.id and not exists (select 1 from public.fam_relationship_evidence x where x.tenant_id = p_tenant and x.link_id = sl.id and x.sha256 = e.sha256);
      insert into public.fam_access_grants (tenant_id, link_id, category, allowed, valid_until, granted_by)
        select p_tenant, sl.id, ag.category, ag.allowed, ag.valid_until, p_actor from public.fam_access_grants ag where ag.tenant_id = p_tenant and ag.link_id = l.id
        on conflict (tenant_id, link_id, category) do update set allowed = public.fam_access_grants.allowed and excluded.allowed, version = public.fam_access_grants.version + 1, updated_at = now();
      update public.student_guardians set verification_status = 'revoked', is_primary = false, is_secondary = false, can_pickup = false, receives_alerts = false, can_consent = false, version = version + 1, updated_at = now() where id = l.id;
      perform private.fam_event(p_tenant, l.id, 'merged', p_actor, jsonb_build_object('into_guardian', p_survivor, 'folded_into_link', sl.id));
      v_folded := v_folded + 1;
    else
      update public.student_guardians set guardian_id = p_survivor, version = version + 1, updated_at = now() where id = l.id;
      perform private.fam_event(p_tenant, l.id, 'merged', p_actor, jsonb_build_object('from_guardian', p_merged, 'into_guardian', p_survivor));
      v_moved := v_moved + 1;
    end if;
  end loop;
  -- restrictions follow the person: duplicates (same order and kind) are kept once
  update public.fam_custody_restrictions r set guardian_id = p_survivor where r.tenant_id = p_tenant and r.guardian_id = p_merged
    and not exists (select 1 from public.fam_custody_restrictions x where x.tenant_id = p_tenant and x.order_id = r.order_id and x.guardian_id = p_survivor and x.kind = r.kind);
  update public.fam_custody_restrictions set status = 'lifted' where tenant_id = p_tenant and guardian_id = p_merged and status = 'active';
  update public.fam_pickup_authorizations set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged;
  update public.fam_emergency_contacts set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged;
  update public.fam_cases set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged;
  update public.fam_dispatches set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged and status in ('pending','claimed');
  update public.fam_consent_requests set status = 'cancelled' where tenant_id = p_tenant and guardian_id = p_merged and status = 'pending';
  update public.fam_consent_state set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged;
  delete from public.fam_household_members x where x.tenant_id = p_tenant and x.guardian_id = p_merged and exists (select 1 from public.fam_household_members y where y.tenant_id = p_tenant and y.household_id = x.household_id and y.guardian_id = p_survivor);
  update public.fam_household_members set guardian_id = p_survivor where tenant_id = p_tenant and guardian_id = p_merged;
  delete from public.fam_comm_prefs where tenant_id = p_tenant and guardian_id = p_merged;
  update public.guardians set status = 'merged', merged_into = p_survivor, user_id = null, updated_at = now() where tenant_id = p_tenant and id = p_merged;
  if s.user_id is null and m.user_id is not null then update public.guardians set user_id = m.user_id, updated_at = now() where tenant_id = p_tenant and id = p_survivor; end if;
  if s.email is null and m.email is not null then update public.guardians set email = m.email, updated_at = now() where tenant_id = p_tenant and id = p_survivor; end if;
  for l in select distinct student_id from unnest(v_stu) student_id loop perform private.fam_recompute_access_state(p_tenant, l.student_id); end loop;
  return jsonb_build_object('links_moved', v_moved, 'links_folded', v_folded);
end $$;
revoke all on function private.fam_merge_guardians(uuid, uuid, uuid, uuid) from public, anon, authenticated;

create function private.fam_merge_households(p_tenant uuid, p_survivor uuid, p_merged uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  perform 1 from public.fam_households where tenant_id = p_tenant and id in (p_survivor, p_merged) order by id for update;
  delete from public.fam_household_members x where x.tenant_id = p_tenant and x.household_id = p_merged
    and exists (select 1 from public.fam_household_members y where y.tenant_id = p_tenant and y.household_id = p_survivor and ((x.student_id is not null and y.student_id = x.student_id) or (x.guardian_id is not null and y.guardian_id = x.guardian_id)));
  update public.fam_household_members set household_id = p_survivor where tenant_id = p_tenant and household_id = p_merged;
  get diagnostics v_n = row_count;
  update public.fam_households set status = 'merged', merged_into = p_survivor, version = version + 1 where tenant_id = p_tenant and id = p_merged;
  return jsonb_build_object('members_moved', v_n);
end $$;
revoke all on function private.fam_merge_households(uuid, uuid, uuid) from public, anon, authenticated;

create function public.decide_fam_merge(p_tenant_id uuid, p_actor_user_id uuid, p_merge_id uuid, p_decision text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare mr public.fam_merge_requests%rowtype; v_sum jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_decision not in ('approve','reject') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into mr from public.fam_merge_requests where tenant_id = p_tenant_id and id = p_merge_id for update;
  if not found then raise exception 'merge request not found' using errcode = 'P0404'; end if;
  if (p_decision = 'approve' and mr.status = 'applied') or (p_decision = 'reject' and mr.status = 'rejected') then return jsonb_build_object('status', mr.status, 'replayed', true); end if;
  if mr.status <> 'pending' then raise exception 'the merge is %', mr.status using errcode = 'P0409'; end if;
  if mr.requested_by = p_actor_user_id then raise exception 'maker-checker: a different leader must decide the merge' using errcode = 'P0422'; end if;
  if p_decision = 'reject' then
    update public.fam_merge_requests set status = 'rejected', decided_by = p_actor_user_id, decided_at = now() where id = mr.id;
    return jsonb_build_object('status', 'rejected', 'replayed', false);
  end if;
  v_sum := case mr.kind when 'guardian' then private.fam_merge_guardians(p_tenant_id, mr.survivor_id, mr.merged_id, p_actor_user_id) else private.fam_merge_households(p_tenant_id, mr.survivor_id, mr.merged_id) end;
  update public.fam_merge_requests set status = 'applied', decided_by = p_actor_user_id, decided_at = now(), summary = v_sum where id = mr.id;
  update public.fam_duplicate_candidates set status = 'merged', decided_by = p_actor_user_id where tenant_id = p_tenant_id and kind = mr.kind and a_id = least(mr.survivor_id, mr.merged_id) and b_id = greatest(mr.survivor_id, mr.merged_id);
  perform private.audit(p_tenant_id, 'family.merge.applied', 'fam_merge_request', mr.id::text, jsonb_build_object('kind', mr.kind) || v_sum, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'replayed', false, 'summary', v_sum);
end $$;
revoke all on function public.decide_fam_merge(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.decide_fam_merge(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- I. Versioned integration contracts and reports
-- ===========================================================================
create function public.fam_contract_info() returns jsonb language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('relationship', 'guardian-relationship.v1', 'access', 'guardian-access.v1', 'consent', 'guardian-consent.v1', 'pickup', 'guardian-pickup.v1', 'contact_plan', 'guardian-contact-plan.v1',
  'dispatch', 'family-dispatch.v1', 'safeguarding_handoff', 'family-safeguarding-handoff.v1', 'categories', to_jsonb(private.fam_categories()),
  'consumers', jsonb_build_object('module_1', 'get_student_relationships', 'module_2', 'check_fam_consent, guardian_contact_plan', 'module_9', 'authorize_guardian_access (results, report_cards), guardian_contact_plan', 'module_14', 'get_student_relationships (conflict-of-interest checks)', 'module_19', 'list_guardian_children, authorize_guardian_access, respond_fam_consent')) $$;
revoke all on function public.fam_contract_info() from public, anon, authenticated;
grant execute on function public.fam_contract_info() to service_role;

-- Who is related to this child and on what terms. Contains no contact details and no restriction detail beyond a boolean.
create function public.get_student_relationships(p_tenant_id uuid, p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_g jsonb; v_sib jsonb; v_h jsonb;
begin
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('guardian_id', sg.guardian_id, 'link_id', sg.id, 'relationship', sg.relationship, 'designation', case when sg.is_primary then 'primary' when sg.is_secondary then 'secondary' else 'none' end,
      'verification_status', sg.verification_status, 'access_state', sg.access_state, 'can_pickup', sg.can_pickup, 'receives_alerts', sg.receives_alerts, 'can_consent', sg.can_consent,
      'restricted', private.fam_restricted(p_tenant_id, p_student_id, sg.guardian_id, array['no_contact','no_pickup','supervised_pickup','no_info_access','no_portal','category_block'], 'basic'),
      'categories', (select coalesce(jsonb_agg(c order by c), '[]'::jsonb) from unnest(private.fam_categories()) c where private.fam_access_reason(p_tenant_id, p_student_id, sg.guardian_id, c, 'access') = 'allowed')) order by sg.created_at), '[]'::jsonb)
    into v_g from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status <> 'revoked';
  select coalesce(jsonb_agg(jsonb_build_object('student_id', case when r.student_a = p_student_id then r.student_b else r.student_a end, 'kind', r.kind)), '[]'::jsonb)
    into v_sib from public.fam_student_relations r where r.tenant_id = p_tenant_id and p_student_id in (r.student_a, r.student_b);
  select coalesce(jsonb_agg(distinct hm.household_id), '[]'::jsonb) into v_h from public.fam_household_members hm join public.fam_households h on h.tenant_id = hm.tenant_id and h.id = hm.household_id and h.status = 'active'
   where hm.tenant_id = p_tenant_id and hm.student_id = p_student_id;
  return jsonb_build_object('contract', 'guardian-relationship.v1', 'student_id', p_student_id, 'guardians', v_g, 'related_students', v_sib, 'households', v_h);
end $$;
revoke all on function public.get_student_relationships(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_student_relationships(uuid, uuid) to service_role;

-- The notification plan for a child and category: who may be told, on which channel, in which language. Contact details are released only when Module 18 is available.
create function public.guardian_contact_plan(p_tenant_id uuid, p_student_id uuid, p_category text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_out jsonb := '[]'::jsonb; r record; v_up boolean := private.fam_adapter_up(p_tenant_id, 'communication'); v_item jsonb;
begin
  if p_category is null or not (p_category = any (private.fam_categories())) then raise exception 'unknown category' using errcode = '22023'; end if;
  perform 1 from public.students where tenant_id = p_tenant_id and id = p_student_id;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  for r in select sg.guardian_id, sg.is_primary, g.full_name, g.phone, g.email, cp.channels, cp.language, cp.quiet_start, cp.quiet_end, cp.category_optouts
             from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
             left join public.fam_comm_prefs cp on cp.tenant_id = sg.tenant_id and cp.guardian_id = sg.guardian_id
            where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and sg.verification_status = 'verified' and sg.receives_alerts
            order by sg.is_primary desc, sg.created_at loop
    if private.fam_access_reason(p_tenant_id, p_student_id, r.guardian_id, p_category, 'contact') <> 'allowed' then continue; end if;
    if p_category <> 'emergency' and r.category_optouts is not null and p_category = any (r.category_optouts) then continue; end if;
    v_item := jsonb_build_object('guardian_id', r.guardian_id, 'primary', r.is_primary, 'channels', coalesce(to_jsonb(r.channels), '["sms","email","in_app"]'::jsonb), 'language', coalesce(r.language, 'en'),
      'quiet_hours', case when p_category <> 'emergency' and r.quiet_start is not null then jsonb_build_object('start', r.quiet_start, 'end', r.quiet_end) end);
    if v_up then v_item := v_item || jsonb_build_object('recipient', jsonb_build_object('name', r.full_name, 'phone', r.phone, 'email', r.email)); end if;
    v_out := v_out || v_item;
  end loop;
  return jsonb_build_object('contract', 'guardian-contact-plan.v1', 'category', p_category, 'adapter', case when v_up then 'available' else 'unavailable' end, 'recipients', v_out);
end $$;
revoke all on function public.guardian_contact_plan(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.guardian_contact_plan(uuid, uuid, text) to service_role;

create function public.fam_family_report(p_tenant_id uuid, p_actor_user_id uuid, p_consent_window_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_days integer := coalesce(p_consent_window_days, 30);
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if v_days < 1 or v_days > 365 then raise exception 'window out of range' using errcode = '22003'; end if;
  perform private.audit(p_tenant_id, 'family.report.read', 'fam_report', 'family', '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object(
    'contract', 'guardian-report.v1',
    'links_by_status', (select coalesce(jsonb_object_agg(verification_status, n), '{}'::jsonb) from (select verification_status, count(*) n from public.student_guardians where tenant_id = p_tenant_id group by 1) x),
    'pending_verifications_over_7_days', (select count(*) from public.student_guardians where tenant_id = p_tenant_id and verification_status = 'pending' and created_at < now() - interval '7 days'),
    'active_students_without_verified_guardian', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active' and not exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.verification_status = 'verified')),
    'active_students_without_primary_guardian', (select count(*) from public.students s where s.tenant_id = p_tenant_id and s.status = 'active' and not exists (select 1 from public.student_guardians sg where sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.is_primary and sg.verification_status = 'verified')),
    'restricted_links', (select count(*) from public.student_guardians where tenant_id = p_tenant_id and access_state <> 'active'),
    'active_custody_orders', (select count(*) from public.fam_custody_orders where tenant_id = p_tenant_id and status in ('active','ending_requested')),
    'open_cases', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.fam_cases where tenant_id = p_tenant_id and status <> 'resolved' group by 1) x),
    'consent_by_purpose', (select coalesce(jsonb_object_agg(purpose, jsonb_build_object('granted', granted, 'revoked', revoked, 'denied', denied, 'expiring_soon', expiring)), '{}'::jsonb) from (
        select purpose, count(*) filter (where status = 'granted' and (valid_until is null or valid_until > now())) granted, count(*) filter (where status = 'revoked') revoked, count(*) filter (where status = 'denied') denied,
               count(*) filter (where status = 'granted' and valid_until > now() and valid_until <= now() + make_interval(days => v_days)) expiring
          from public.fam_consent_state where tenant_id = p_tenant_id group by purpose) x),
    'pending_consent_requests', (select count(*) from public.fam_consent_requests where tenant_id = p_tenant_id and status = 'pending'),
    'unacknowledged_notices', (select coalesce(jsonb_object_agg(ack_state, n), '{}'::jsonb) from (select ack_state, count(*) n from public.fam_dispatches where tenant_id = p_tenant_id and ack_state in ('awaiting','overdue') group by 1) x),
    'open_duplicate_candidates', (select count(*) from public.fam_duplicate_candidates where tenant_id = p_tenant_id and status = 'open'),
    'pickup_persons_active', (select count(*) from public.fam_pickup_authorizations where tenant_id = p_tenant_id and status = 'active' and valid_to >= current_date),
    'portal_denials_last_7_days', (select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) from (select reason, count(*) n from public.fam_access_log where tenant_id = p_tenant_id and decision = 'deny' and created_at > now() - interval '7 days' group by 1) x));
end $$;
revoke all on function public.fam_family_report(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.fam_family_report(uuid, uuid, integer) to service_role;
