-- Module 4 (Parent & Guardian Management), part 1: guardian relationships, evidence and verification, custody orders and restrictions,
-- per-category guardian access, households, emergency contacts, authorised pickup, safeguarding / dispute cases and the access contract.
-- Additive. Module 3 keeps the canonical student identity (public.students); Module 4 owns the guardian as a related party, the link between
-- guardian and student, custody, permissions and consent. Module 27 owns authentication; Module 18 delivers messages; Module 34 owns specialist
-- safeguarding. The existing guardians / student_guardians tables are extended, never replaced.
-- Access model: forced RLS on every table; authenticated users get SELECT where a policy allows; ALL writes go through service_role-only SECURITY DEFINER RPCs.
-- A guardian never gains access to a child merely by being linked: access needs a VERIFIED link, no blocking custody restriction, no protective hold and an explicit category grant.

-- ===========================================================================
-- A. Helpers
-- ===========================================================================
create function private.fam_immutable_row() returns trigger language plpgsql security definer set search_path = ''
as $$ begin raise exception 'family records of this kind are append-only' using errcode = 'P0414'; end $$;
revoke all on function private.fam_immutable_row() from public, anon, authenticated;

create function private.fam_text_unsafe(p text) returns boolean language sql immutable set search_path = ''
as $$ select p ~* '(<\s*/?\s*(script|iframe|object|embed|img|svg|style|link|meta)|javascript:|data:text/html|on[a-z]+\s*=)' or p ~ '[\x00-\x08\x0B\x0C\x0E-\x1F]' $$;
revoke all on function private.fam_text_unsafe(text) from public, anon, authenticated;

create function private.fam_safe_text(p text, p_min integer, p_max integer) returns boolean language sql immutable set search_path = ''
as $$ select p is not null and length(btrim(p)) between p_min and p_max and not private.fam_text_unsafe(p) $$;
revoke all on function private.fam_safe_text(text, integer, integer) from public, anon, authenticated;

create function private.fam_private_key_ok(p text) returns boolean language sql immutable set search_path = ''
as $$ select p is not null and length(p) between 3 and 300 and p !~* '^(https?://|data:|/|[a-z]:\\)' and p !~ '\.\.' and p ~ '^[A-Za-z0-9][A-Za-z0-9_./=-]*$' $$;
revoke all on function private.fam_private_key_ok(text) from public, anon, authenticated;

create function private.fam_categories() returns text[] language sql immutable set search_path = ''
as $$ select array['attendance','results','report_cards','fees','health','timetable','homework','communications','transport','emergency','pickup'] $$;
revoke all on function private.fam_categories() from public, anon, authenticated;
grant execute on function private.fam_categories() to authenticated, service_role;

create function private.fam_has_role(p_tenant uuid, p_user uuid, p_roles text[]) returns boolean language sql stable security definer set search_path = ''
as $$ select p_user is not null and exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' and m.role::text = any (p_roles)) $$;
revoke all on function private.fam_has_role(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function private.fam_has_role(uuid, uuid, text[]) to service_role;

create function private.fam_defaults() returns jsonb language sql immutable set search_path = ''
as $$ select jsonb_build_object(
  'default_categories', jsonb_build_array('attendance','results','report_cards','fees','health','timetable','homework','communications','transport','emergency','pickup'),
  'evidence_required_relationships', jsonb_build_array('legal_guardian','foster','step_parent','relative','other'),
  'consent_relationships', jsonb_build_array('father','mother','legal_guardian'),
  'dispute_access_mode', 'suspend',
  'pickup_on_verify', true,
  'max_guardians_per_student', 6,
  'max_emergency_contacts', 5,
  'max_pickup_persons', 6,
  'pickup_max_validity_days', 365,
  'ack_deadline_hours', 72,
  'consent_default_validity_days', 365,
  'consent_renewal_notice_days', 30,
  'duplicate_min_score', 55,
  'access_log_allows', true
) $$;
revoke all on function private.fam_defaults() from public, anon, authenticated;

create table public.fam_settings (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  config     jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  version    integer not null default 1,
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

create function private.fam_cfg(p_tenant uuid) returns jsonb language sql stable security definer set search_path = ''
as $$ select private.fam_defaults() || coalesce((select s.config from public.fam_settings s where s.tenant_id = p_tenant), '{}'::jsonb) $$;
revoke all on function private.fam_cfg(uuid) from public, anon, authenticated;
grant execute on function private.fam_cfg(uuid) to authenticated, service_role;

create function private.fam_next_code(p_tenant uuid, p_prefix text, p_table text) returns text language plpgsql security definer set search_path = ''
as $$
declare v_n bigint;
begin
  if p_table not in ('fam_households','fam_custody_orders','fam_cases') then raise exception 'bad table' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fam_code:' || p_table || ':' || p_tenant::text, 0));
  execute format('select coalesce(max((substring(code from ''[0-9]+$''))::bigint), 0) + 1 from public.%I where tenant_id = $1', p_table) into v_n using p_tenant;
  return p_prefix || '-' || lpad(v_n::text, 6, '0');
end $$;
revoke all on function private.fam_next_code(uuid, text, text) from public, anon, authenticated;

-- ===========================================================================
-- B. Adapters (external modules are not part of this repository; every adapter defaults to unavailable and fails closed)
-- ===========================================================================
create table public.fam_adapters (
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  adapter_key      text not null check (adapter_key in ('student_master','identity','communication','documents','safeguarding','compliance')),
  status           text not null default 'unavailable' check (status in ('unavailable','available')),
  contract_version text not null default 'v1',
  note             text,
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  primary key (tenant_id, adapter_key)
);

create function private.fam_adapter_up(p_tenant uuid, p_key text) returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select a.status = 'available' from public.fam_adapters a where a.tenant_id = p_tenant and a.adapter_key = p_key), false) $$;
revoke all on function private.fam_adapter_up(uuid, text) from public, anon, authenticated;

-- ===========================================================================
-- C. Extend the existing guardian identity and the guardian-student link
-- ===========================================================================
alter table public.guardians
  add column status      text not null default 'active',
  add column merged_into uuid;
alter table public.guardians
  add constraint guardians_status_check check (status in ('active','inactive','merged')),
  add constraint guardians_merge_consistent check ((status = 'merged') = (merged_into is not null)),
  add constraint guardians_merged_into_fk foreign key (tenant_id, merged_into) references public.guardians (tenant_id, id);

alter table public.student_guardians drop constraint student_guardians_relationship_check;
alter table public.student_guardians
  add column verification_status text not null default 'verified',
  add column verified_via        text not null default 'school_record',
  add column verified_by         uuid,
  add column verified_at         timestamptz,
  add column requested_by        uuid,
  add column is_secondary        boolean not null default false,
  add column access_state        text not null default 'active',
  add column can_consent         boolean not null default true,
  add column status_before_dispute text,
  add column version             integer not null default 1,
  add column updated_at          timestamptz not null default now();
alter table public.student_guardians
  add constraint student_guardians_relationship_check check (relationship in ('father','mother','legal_guardian','grandparent','sibling','relative','foster','step_parent','other')),
  add constraint student_guardians_verification_check check (verification_status in ('pending','verified','disputed','rejected','revoked')),
  add constraint student_guardians_verified_via_check check (verified_via in ('school_record','evidence','staff_review','legacy')),
  add constraint student_guardians_access_state_check check (access_state in ('active','restricted','suspended')),
  add constraint student_guardians_designation_check check (not (is_primary and is_secondary)),
  add constraint student_guardians_before_dispute_check check (status_before_dispute is null or status_before_dispute in ('pending','verified')),
  add constraint student_guardians_tenant_id_id unique (tenant_id, id);
create unique index student_guardians_one_secondary on public.student_guardians (tenant_id, student_id) where is_secondary;
create index student_guardians_status_idx on public.student_guardians (tenant_id, verification_status);

-- ===========================================================================
-- D. Link history (append-only), evidence, per-category grants
-- ===========================================================================
create table public.fam_link_events (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  link_id     uuid not null,
  student_id  uuid not null,
  guardian_id uuid not null,
  kind        text not null check (kind in ('requested','evidence_added','evidence_reviewed','verified','rejected','revoked','disputed','dispute_resolved','designation_changed','access_changed','flags_changed','restricted','restriction_lifted','suspended','restored','merged','bound_user')),
  actor_user_id uuid,
  detail      jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, link_id) references public.student_guardians (tenant_id, id) on delete cascade
);
create index fam_link_events_link_idx on public.fam_link_events (tenant_id, link_id, created_at desc);
create index fam_link_events_student_idx on public.fam_link_events (tenant_id, student_id, created_at desc);
create trigger fam_link_events_immutable before update on public.fam_link_events for each row execute function private.fam_immutable_row();

create function private.fam_event(p_tenant uuid, p_link uuid, p_kind text, p_actor uuid, p_detail jsonb) returns void language plpgsql security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; v_ev uuid;
begin
  select * into sg from public.student_guardians where tenant_id = p_tenant and id = p_link;
  insert into public.fam_link_events (tenant_id, link_id, student_id, guardian_id, kind, actor_user_id, detail)
  values (p_tenant, p_link, sg.student_id, sg.guardian_id, p_kind, p_actor, coalesce(p_detail, '{}'::jsonb)) returning id into v_ev;
  -- versioned event for the shared intelligence platform: identifiers only, never contact details or free text
  perform public.emit_domain_event(p_tenant, 'family.link.' || p_kind, jsonb_build_object('contract', 'family-event.v1', 'link_id', p_link, 'student_id', sg.student_id, 'guardian_id', sg.guardian_id), 'fam-link:' || v_ev::text);
end $$;
revoke all on function private.fam_event(uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;

create table public.fam_relationship_evidence (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  link_id      uuid not null,
  kind         text not null check (kind in ('birth_certificate','adoption_deed','court_order','guardianship_certificate','affidavit','government_id','school_record','other')),
  document_ref text not null check (private.fam_private_key_ok(document_ref)),
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes   integer check (size_bytes is null or size_bytes between 1 and 26214400),
  mime_type    text check (mime_type is null or mime_type in ('application/pdf','image/jpeg','image/png')),
  status       text not null default 'pending' check (status in ('pending','accepted','rejected')),
  submitted_by uuid not null,
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  review_note  text check (review_note is null or private.fam_safe_text(review_note, 3, 500)),
  created_at   timestamptz not null default now(),
  unique (tenant_id, link_id, sha256),
  check (status = 'pending' or (reviewed_by is not null and reviewed_at is not null)),
  check (reviewed_by is null or reviewed_by <> submitted_by),
  foreign key (tenant_id, link_id) references public.student_guardians (tenant_id, id) on delete cascade
);

create table public.fam_access_grants (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  link_id     uuid not null,
  category    text not null check (category = any (private.fam_categories())),
  allowed     boolean not null default true,
  valid_until timestamptz,
  granted_by  uuid,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  unique (tenant_id, link_id, category),
  foreign key (tenant_id, link_id) references public.student_guardians (tenant_id, id) on delete cascade
);

create function private.fam_seed_grants(p_tenant uuid, p_link uuid, p_actor uuid) returns void language plpgsql security definer set search_path = ''
as $$
declare c text;
begin
  for c in select jsonb_array_elements_text(private.fam_cfg(p_tenant) -> 'default_categories') loop
    if c = any (private.fam_categories()) then
      insert into public.fam_access_grants (tenant_id, link_id, category, allowed, granted_by) values (p_tenant, p_link, c, true, p_actor)
      on conflict (tenant_id, link_id, category) do nothing;
    end if;
  end loop;
end $$;
revoke all on function private.fam_seed_grants(uuid, uuid, uuid) from public, anon, authenticated;

create function private.fam_seed_grants_trigger() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if new.verification_status = 'verified' then perform private.fam_seed_grants(new.tenant_id, new.id, new.verified_by); end if;
  return new;
end $$;
revoke all on function private.fam_seed_grants_trigger() from public, anon, authenticated;
create trigger student_guardians_seed_grants after insert on public.student_guardians for each row execute function private.fam_seed_grants_trigger();

-- Existing (legacy) verified links keep today's access: seed the default grants once.
insert into public.fam_access_grants (tenant_id, link_id, category)
select sg.tenant_id, sg.id, c from public.student_guardians sg cross join unnest(private.fam_categories()) c
on conflict (tenant_id, link_id, category) do nothing;
update public.student_guardians set verified_via = 'legacy', verified_at = created_at where verification_status = 'verified';

-- ===========================================================================
-- E. Custody orders and court restrictions
-- ===========================================================================
create table public.fam_custody_orders (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null,
  student_id     uuid not null,
  order_kind     text not null check (order_kind in ('court_order','mediation_agreement','school_policy','police_directive','other')),
  order_ref      text not null check (private.fam_safe_text(order_ref, 3, 120)),
  issued_by      text not null check (private.fam_safe_text(issued_by, 2, 160)),
  effective_from date not null,
  effective_to   date,
  document_ref   text check (document_ref is null or private.fam_private_key_ok(document_ref)),
  summary        text not null check (private.fam_safe_text(summary, 5, 1000)),
  status         text not null default 'draft' check (status in ('draft','active','ending_requested','ended','superseded','expired','cancelled')),
  supersedes_id  uuid,
  created_by     uuid not null,
  approved_by    uuid,
  approved_at    timestamptz,
  end_requested_by uuid,
  end_reason     text check (end_reason is null or private.fam_safe_text(end_reason, 5, 500)),
  ended_by       uuid,
  ended_at       timestamptz,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  check (effective_to is null or effective_to >= effective_from),
  check (approved_by is null or approved_by <> created_by),
  check (ended_by is null or end_requested_by is null or ended_by <> end_requested_by),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, supersedes_id) references public.fam_custody_orders (tenant_id, id)
);
create index fam_custody_orders_student_idx on public.fam_custody_orders (tenant_id, student_id, status);

create table public.fam_custody_restrictions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  order_id    uuid not null,
  student_id  uuid not null,
  guardian_id uuid not null,
  kind        text not null check (kind in ('no_contact','no_pickup','supervised_pickup','no_info_access','no_portal','category_block')),
  categories  text[] not null default '{}',
  blocks_emergency boolean not null default false,
  note        text check (note is null or private.fam_safe_text(note, 3, 500)),
  status      text not null default 'active' check (status in ('active','lifted')),
  created_at  timestamptz not null default now(),
  check ((kind = 'category_block') = (cardinality(categories) > 0)),
  check (categories <@ private.fam_categories()),
  unique (tenant_id, order_id, guardian_id, kind),
  foreign key (tenant_id, order_id) references public.fam_custody_orders (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index fam_custody_restrictions_lookup_idx on public.fam_custody_restrictions (tenant_id, student_id, guardian_id, status);

-- ===========================================================================
-- F. Households, student relations, emergency contacts, authorised pickup
-- ===========================================================================
create table public.fam_households (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null,
  name        text not null check (private.fam_safe_text(name, 2, 120)),
  status      text not null default 'active' check (status in ('active','merged','closed')),
  merged_into uuid,
  created_by  uuid not null,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  unique (tenant_id, code),
  unique (tenant_id, id),
  check ((status = 'merged') = (merged_into is not null)),
  foreign key (tenant_id, merged_into) references public.fam_households (tenant_id, id)
);

create table public.fam_household_members (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  household_id uuid not null,
  student_id   uuid,
  guardian_id  uuid,
  added_by     uuid,
  created_at   timestamptz not null default now(),
  check ((student_id is null) <> (guardian_id is null)),
  foreign key (tenant_id, household_id) references public.fam_households (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade
);
create unique index fam_household_members_student_uq on public.fam_household_members (tenant_id, household_id, student_id) where student_id is not null;
create unique index fam_household_members_guardian_uq on public.fam_household_members (tenant_id, household_id, guardian_id) where guardian_id is not null;
create index fam_household_members_student_idx on public.fam_household_members (tenant_id, student_id) where student_id is not null;
create index fam_household_members_guardian_idx on public.fam_household_members (tenant_id, guardian_id) where guardian_id is not null;

create table public.fam_student_relations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  student_a   uuid not null,
  student_b   uuid not null,
  kind        text not null check (kind in ('sibling','half_sibling','step_sibling','twin','cousin')),
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  check (student_a < student_b),
  unique (tenant_id, student_a, student_b),
  foreign key (tenant_id, student_a) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_b) references public.students (tenant_id, id) on delete cascade
);
create index fam_student_relations_b_idx on public.fam_student_relations (tenant_id, student_b);

create table public.fam_emergency_contacts (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  student_id   uuid not null,
  guardian_id  uuid,
  full_name    text not null check (private.fam_safe_text(full_name, 2, 120)),
  phone        text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  relationship text not null check (private.fam_safe_text(relationship, 2, 60)),
  priority     integer not null check (priority between 1 and 9),
  notes        text check (notes is null or private.fam_safe_text(notes, 2, 300)),
  status       text not null default 'active' check (status in ('active','removed')),
  created_by   uuid not null,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create unique index fam_emergency_priority_uq on public.fam_emergency_contacts (tenant_id, student_id, priority) where status = 'active';

create table public.fam_pickup_authorizations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  student_id    uuid not null,
  guardian_id   uuid,
  person_name   text not null check (private.fam_safe_text(person_name, 2, 120)),
  phone         text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  relationship  text not null check (private.fam_safe_text(relationship, 2, 60)),
  id_proof_kind text not null check (id_proof_kind in ('aadhaar_last4','driving_licence','voter_id','passport','school_issued','other')),
  id_proof_hint text check (id_proof_hint is null or id_proof_hint ~ '^[A-Za-z0-9]{2,8}$'),
  photo_ref     text check (photo_ref is null or private.fam_private_key_ok(photo_ref)),
  valid_from    date not null default current_date,
  valid_to      date not null,
  status        text not null default 'pending' check (status in ('pending','active','rejected','revoked')),
  requested_by  uuid not null,
  decided_by    uuid,
  decided_at    timestamptz,
  revoked_reason text check (revoked_reason is null or private.fam_safe_text(revoked_reason, 3, 300)),
  created_at    timestamptz not null default now(),
  check (valid_to >= valid_from),
  check (decided_by is null or decided_by <> requested_by),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id)
);
create index fam_pickup_student_idx on public.fam_pickup_authorizations (tenant_id, student_id, status);

-- ===========================================================================
-- G. Disputes and safeguarding cases (specialist handling stays in Module 34; this is the hand-off and the protective hold)
-- ===========================================================================
create table public.fam_cases (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  code          text not null,
  kind          text not null check (kind in ('relationship_dispute','custody_dispute','safeguarding_concern','identity_conflict')),
  student_id    uuid not null,
  guardian_id   uuid,
  link_id       uuid,
  severity      text not null default 'medium' check (severity in ('low','medium','high','critical')),
  summary       text not null check (private.fam_safe_text(summary, 10, 2000)),
  status        text not null default 'open' check (status in ('open','under_review','escalated','resolved')),
  protective_hold boolean not null default false,
  link_status_before text check (link_status_before is null or link_status_before in ('pending','verified')),
  opened_by     uuid not null,
  resolved_by   uuid,
  resolution    text check (resolution is null or private.fam_safe_text(resolution, 5, 1000)),
  outcome       text check (outcome is null or outcome in ('restore_link','revoke_link','no_change')),
  handoff_status text not null default 'none' check (handoff_status in ('none','pending','claimed','acknowledged')),
  handoff_ref   text check (handoff_ref is null or private.fam_private_key_ok(handoff_ref)),
  handoff_lease_until timestamptz,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  unique (tenant_id, code),
  unique (tenant_id, id),
  check (status <> 'resolved' or (resolved_by is not null and outcome is not null)),
  check (resolved_by is null or resolved_by <> opened_by),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id),
  foreign key (tenant_id, link_id) references public.student_guardians (tenant_id, id)
);
create index fam_cases_student_idx on public.fam_cases (tenant_id, student_id, status);
create index fam_cases_open_idx on public.fam_cases (tenant_id, status, created_at desc);

create table public.fam_case_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  case_id    uuid not null,
  kind       text not null check (kind in ('opened','note','escalated','handoff_claimed','handoff_acknowledged','resolved','hold_changed')),
  actor_user_id uuid,
  note       text check (note is null or private.fam_safe_text(note, 2, 1000)),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, case_id) references public.fam_cases (tenant_id, id) on delete cascade
);
create index fam_case_events_case_idx on public.fam_case_events (tenant_id, case_id, created_at);
create trigger fam_case_events_immutable before update on public.fam_case_events for each row execute function private.fam_immutable_row();

-- ===========================================================================
-- H. Access history (parent-portal authorisation decisions, append-only)
-- ===========================================================================
create table public.fam_access_log (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  student_id  uuid not null,
  guardian_id uuid,
  actor_user_id uuid,
  category    text not null,
  purpose     text not null check (private.fam_safe_text(purpose, 3, 200)),
  decision    text not null check (decision in ('allow','deny')),
  reason      text not null,
  created_at  timestamptz not null default now(),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade
);
create index fam_access_log_student_idx on public.fam_access_log (tenant_id, student_id, created_at desc);
create index fam_access_log_guardian_idx on public.fam_access_log (tenant_id, guardian_id, created_at desc) where guardian_id is not null;
create trigger fam_access_log_immutable before update on public.fam_access_log for each row execute function private.fam_immutable_row();

-- ===========================================================================
-- I. The access decision (single source of truth for RLS, the portal API and the integration contracts)
-- ===========================================================================
-- Is there an active, in-force custody restriction of one of these kinds against this guardian for this child (and category)?
create function private.fam_restricted(p_tenant uuid, p_student uuid, p_guardian uuid, p_kinds text[], p_category text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.fam_custody_restrictions r
      join public.fam_custody_orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
     where r.tenant_id = p_tenant and r.student_id = p_student and r.guardian_id = p_guardian and r.status = 'active'
       and o.status in ('active','ending_requested') and o.effective_from <= current_date and (o.effective_to is null or o.effective_to >= current_date)
       and r.kind = any (p_kinds)
       and (r.kind <> 'category_block' or p_category = any (r.categories))
       and not (p_category = 'emergency' and r.kind in ('no_info_access','no_portal') and not r.blocks_emergency));
$$;
revoke all on function private.fam_restricted(uuid, uuid, uuid, text[], text) from public, anon, authenticated;
grant execute on function private.fam_restricted(uuid, uuid, uuid, text[], text) to authenticated, service_role;

-- Returns 'allowed' or the reason for denial. Modes: access (data categories), contact (notifications), pickup, consent.
create function private.fam_access_reason(p_tenant uuid, p_student uuid, p_guardian uuid, p_category text, p_mode text default 'access')
returns text language plpgsql stable security definer set search_path = ''
as $$
declare sg public.student_guardians%rowtype; g_status text; v_cfg jsonb := private.fam_cfg(p_tenant); v_kinds text[]; v_cats text[] := private.fam_categories();
begin
  select sg2.* into sg from public.student_guardians sg2 where sg2.tenant_id = p_tenant and sg2.student_id = p_student and sg2.guardian_id = p_guardian;
  if not found then return 'no_link'; end if;
  select g.status into g_status from public.guardians g where g.tenant_id = p_tenant and g.id = p_guardian;
  if g_status is distinct from 'active' then return 'guardian_inactive'; end if;
  if sg.verification_status = 'disputed' then
    if coalesce(v_cfg ->> 'dispute_access_mode', 'suspend') <> 'keep' then return 'link_disputed'; end if;
  elsif sg.verification_status <> 'verified' then return 'link_not_verified'; end if;
  if sg.access_state = 'suspended' then return 'link_suspended'; end if;

  v_kinds := case p_mode when 'access' then array['no_info_access','no_portal','category_block']
                         when 'contact' then array['no_contact','no_info_access','category_block']
                         when 'pickup' then array['no_pickup','no_contact']
                         when 'consent' then array['no_info_access','no_contact']
                         else array[]::text[] end;
  if private.fam_restricted(p_tenant, p_student, p_guardian, v_kinds, p_category) then return 'restricted_by_order'; end if;

  if p_mode in ('pickup','consent') and exists (
    select 1 from public.fam_cases c where c.tenant_id = p_tenant and c.student_id = p_student and c.protective_hold and c.status <> 'resolved'
       and (c.guardian_id is null or c.guardian_id = p_guardian)
  ) then return 'protective_hold'; end if;
  if p_mode = 'pickup' and not sg.can_pickup then return 'pickup_not_allowed'; end if;
  if p_mode = 'consent' and (not sg.can_consent or not (sg.relationship = any (array(select jsonb_array_elements_text(v_cfg -> 'consent_relationships'))))) then return 'consent_not_permitted'; end if;

  if p_mode in ('access','contact') and p_category = any (v_cats) then
    if not exists (select 1 from public.fam_access_grants ag where ag.tenant_id = p_tenant and ag.link_id = sg.id and ag.category = p_category and ag.allowed and (ag.valid_until is null or ag.valid_until > now())) then
      return 'category_not_granted';
    end if;
  end if;
  return 'allowed';
end $$;
revoke all on function private.fam_access_reason(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function private.fam_access_reason(uuid, uuid, uuid, text, text) to authenticated, service_role;

-- RLS helper: does the signed-in guardian currently hold access to this child for this category?
create function private.guardian_has_access(p_tenant_id uuid, p_student_id uuid, p_category text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.guardians g
     where g.tenant_id = p_tenant_id and g.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['parent'])
       and private.fam_access_reason(p_tenant_id, p_student_id, g.id, p_category, 'access') = 'allowed');
$$;
revoke all on function private.guardian_has_access(uuid, uuid, text) from public, anon;
grant execute on function private.guardian_has_access(uuid, uuid, text) to authenticated, service_role;

-- The shared helper used by ~28 existing policies now means: a VERIFIED, undisputed, unsuspended link with no blanket restriction (category-neutral).
create or replace function private.is_guardian_of(p_tenant_id uuid, p_student_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.guardians g
     where g.tenant_id = p_tenant_id and g.user_id = (select auth.uid())
       and private.member_role_in(p_tenant_id, array['parent'])
       and private.fam_access_reason(p_tenant_id, p_student_id, g.id, 'basic', 'access') = 'allowed');
$$;
revoke all on function private.is_guardian_of(uuid, uuid) from public, anon;
grant execute on function private.is_guardian_of(uuid, uuid) to authenticated, service_role;

-- Category-specific enforcement on the data the parent portal actually shows.
drop policy student_attendance_select_parent on public.student_attendance_records;
create policy student_attendance_select_parent on public.student_attendance_records for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'attendance'));
drop policy exam_marks_select_parent on public.exam_marks;
create policy exam_marks_select_parent on public.exam_marks for select to authenticated
  using (
    private.guardian_has_access(tenant_id, student_id, 'results')
    and exists (select 1 from public.exam_schedules es join public.exam_terms et on et.id = es.exam_term_id and et.tenant_id = es.tenant_id
                 where es.id = exam_marks.exam_schedule_id and es.tenant_id = exam_marks.tenant_id and et.status in ('published', 'locked'))
  );
drop policy report_cards_select_parent on public.report_cards;
create policy report_cards_select_parent on public.report_cards for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'report_cards') and status = 'published');
drop policy payment_orders_select_parent on public.payment_gateway_orders;
create policy payment_orders_select_parent on public.payment_gateway_orders for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'fees'));
drop policy homework_submissions_select_parent on public.homework_submissions;
create policy homework_submissions_select_parent on public.homework_submissions for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'homework'));
drop policy student_health_profiles_select_parent on public.student_health_profiles;
create policy student_health_profiles_select_parent on public.student_health_profiles for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'health'));
drop policy infirmary_visits_select_parent on public.infirmary_visits;
create policy infirmary_visits_select_parent on public.infirmary_visits for select to authenticated
  using (private.guardian_has_access(tenant_id, student_id, 'health'));

-- A parent sees only their own link rows (never the other guardian's verification, restriction or dispute state).
drop policy student_guardians_select_parent on public.student_guardians;
create policy student_guardians_select_parent on public.student_guardians for select to authenticated
  using (private.member_role_in(tenant_id, array['parent'])
         and exists (select 1 from public.guardians g where g.tenant_id = student_guardians.tenant_id and g.id = student_guardians.guardian_id and g.user_id = (select auth.uid())));

-- ===========================================================================
-- J. RLS and privileges
-- ===========================================================================
alter table public.fam_settings              enable row level security; alter table public.fam_settings              force row level security;
alter table public.fam_adapters              enable row level security; alter table public.fam_adapters              force row level security;
alter table public.fam_link_events           enable row level security; alter table public.fam_link_events           force row level security;
alter table public.fam_relationship_evidence enable row level security; alter table public.fam_relationship_evidence force row level security;
alter table public.fam_access_grants         enable row level security; alter table public.fam_access_grants         force row level security;
alter table public.fam_custody_orders        enable row level security; alter table public.fam_custody_orders        force row level security;
alter table public.fam_custody_restrictions  enable row level security; alter table public.fam_custody_restrictions  force row level security;
alter table public.fam_households            enable row level security; alter table public.fam_households            force row level security;
alter table public.fam_household_members     enable row level security; alter table public.fam_household_members     force row level security;
alter table public.fam_student_relations     enable row level security; alter table public.fam_student_relations     force row level security;
alter table public.fam_emergency_contacts    enable row level security; alter table public.fam_emergency_contacts    force row level security;
alter table public.fam_pickup_authorizations enable row level security; alter table public.fam_pickup_authorizations force row level security;
alter table public.fam_cases                 enable row level security; alter table public.fam_cases                 force row level security;
alter table public.fam_case_events           enable row level security; alter table public.fam_case_events           force row level security;
alter table public.fam_access_log            enable row level security; alter table public.fam_access_log            force row level security;

revoke all on public.fam_settings, public.fam_adapters, public.fam_link_events, public.fam_relationship_evidence, public.fam_access_grants, public.fam_custody_orders,
  public.fam_custody_restrictions, public.fam_households, public.fam_household_members, public.fam_student_relations, public.fam_emergency_contacts,
  public.fam_pickup_authorizations, public.fam_cases, public.fam_case_events, public.fam_access_log from public, anon, authenticated;
grant select on public.fam_settings, public.fam_adapters, public.fam_link_events, public.fam_relationship_evidence, public.fam_access_grants, public.fam_custody_orders,
  public.fam_custody_restrictions, public.fam_households, public.fam_household_members, public.fam_student_relations, public.fam_emergency_contacts,
  public.fam_pickup_authorizations, public.fam_cases, public.fam_case_events, public.fam_access_log to authenticated, service_role;

-- Staff: leadership and the front office. Custody orders, restrictions and cases are the most sensitive and are limited to leadership.
create policy fam_settings_select on public.fam_settings for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_adapters_select on public.fam_adapters for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_link_events_select on public.fam_link_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_evidence_select_staff on public.fam_relationship_evidence for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_evidence_select_own on public.fam_relationship_evidence for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                                                                          where sg.tenant_id = fam_relationship_evidence.tenant_id and sg.id = fam_relationship_evidence.link_id and g.user_id = (select auth.uid())));
create policy fam_grants_select_staff on public.fam_access_grants for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_grants_select_own on public.fam_access_grants for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and exists (select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                                                                          where sg.tenant_id = fam_access_grants.tenant_id and sg.id = fam_access_grants.link_id and g.user_id = (select auth.uid())));
create policy fam_custody_orders_select on public.fam_custody_orders for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy fam_custody_restrictions_select on public.fam_custody_restrictions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy fam_cases_select on public.fam_cases for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy fam_case_events_select on public.fam_case_events for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy fam_households_select_staff on public.fam_households for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_household_members_select_staff on public.fam_household_members for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_student_relations_select_staff on public.fam_student_relations for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_emergency_select_staff on public.fam_emergency_contacts for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_emergency_select_teacher on public.fam_emergency_contacts for select to authenticated using (status = 'active' and private.teaches_student(tenant_id, student_id));
create policy fam_emergency_select_guardian on public.fam_emergency_contacts for select to authenticated using (private.guardian_has_access(tenant_id, student_id, 'emergency'));
create policy fam_pickup_select_staff on public.fam_pickup_authorizations for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_pickup_select_guardian on public.fam_pickup_authorizations for select to authenticated using (private.guardian_has_access(tenant_id, student_id, 'pickup'));
create policy fam_access_log_select_staff on public.fam_access_log for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy fam_access_log_select_own on public.fam_access_log for select to authenticated
  using (private.member_role_in(tenant_id, array['parent']) and guardian_id in (select g.id from public.guardians g where g.tenant_id = fam_access_log.tenant_id and g.user_id = (select auth.uid())));
