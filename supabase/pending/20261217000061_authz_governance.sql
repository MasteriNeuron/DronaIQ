-- DronaIQ 061: identity, authorization and governance (steps 2-6 of docs/architecture/authz-v2.md).
--
-- PENDING: apply only after the owner's yes, with a database backup first. Everything here ADDS:
--   * org structure: campuses, departments, school groups (trusts) with their schools and group roles;
--   * membership_roles: more than one role per person in a school (teacher AND parent), without a second account;
--   * access_grants: temporary permissions with a mandatory expiry (max 90 days) and revocation;
--   * approval_requests: one approval engine; whoever asked, and whoever it is about, can never decide it;
--   * workflow tables: student_transfers, guardian_verifications;
--   * DronaIQ HQ roles (platform_admins.role) and time-boxed, audited support sessions into a school;
--   * separation-of-duties triggers on the existing leave, payroll and substitution tables;
--   * the RLS helpers is_tenant_member / member_role_in also honour active extra roles.
-- Effect on today's users: none. Every new table starts empty, so the helpers answer exactly as before; the triggers only
-- refuse self-approval, which no legitimate flow does. All new tables: RLS forced, no client policies, server role only.

-- ─────────────────────────────────────────── 1. Org structure ───────────────────────────────────────────

-- campuses: the multi-campus module (migration 20261219028001) may already have created this table. There is one campus
-- table: when it exists it is used as it is (its own columns, checks, grants and scoped read policy); otherwise it is
-- created and locked here.
do $bridge$
begin
  if to_regclass('public.campuses') is null then
    create table public.campuses (
      id         uuid primary key default gen_random_uuid(),
      tenant_id  uuid not null references public.tenants(id) on delete cascade,
      code       text not null check (code ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
      name       text not null check (length(btrim(name)) between 1 and 120),
      is_main    boolean not null default false,
      status     text not null default 'active' check (status in ('active', 'archived')),
      created_at timestamptz not null default now(),
      constraint campuses_tenant_id_id unique (tenant_id, id),
      constraint campuses_tenant_code unique (tenant_id, code)
    );
    create unique index campuses_one_main on public.campuses (tenant_id) where is_main;
    alter table public.campuses enable row level security;
    alter table public.campuses force row level security;
    revoke all on public.campuses from anon, authenticated;
    grant select, insert, update, delete on public.campuses to service_role;
  end if;
end $bridge$;

create table public.departments (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  campus_id  uuid,
  kind       text not null check (kind in ('examinations', 'admissions', 'finance', 'hr', 'library', 'transport', 'reception', 'medical', 'academic', 'operations', 'it')),
  name       text not null check (length(btrim(name)) between 1 and 120),
  status     text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  constraint departments_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id) on delete restrict
);
create index departments_tenant_kind_idx on public.departments (tenant_id, kind);

-- A group (education trust) owns several schools. Not a school table: it sits above schools.
create table public.school_groups (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,47}$'),
  name       text not null check (length(btrim(name)) between 2 and 160),
  status     text not null default 'active' check (status in ('active', 'suspended')),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

-- A school belongs to at most one group.
create table public.group_schools (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  group_id  uuid not null references public.school_groups(id) on delete cascade,
  added_by  uuid not null,
  added_at  timestamptz not null default now(),
  primary key (tenant_id)
);
create index group_schools_group_idx on public.group_schools (group_id);

create table public.group_memberships (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.school_groups(id) on delete cascade,
  user_id    uuid not null,
  role_key   text not null check (role_key in ('group_owner', 'chairman', 'group_ceo', 'group_admin', 'academic_director', 'finance_controller', 'hr_director', 'group_it_admin', 'regional_director', 'cluster_admin')),
  status     text not null default 'active' check (status in ('active', 'suspended')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint group_memberships_unique unique (group_id, user_id, role_key),
  constraint group_memberships_not_self check (created_by <> user_id)
);
create index group_memberships_user_idx on public.group_memberships (user_id) where status = 'active';

-- ─────────────────────────────────────────── 2. More than one role per person ───────────────────────────────────────────

create table public.membership_roles (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  user_id       uuid not null,
  base_role     public.membership_role not null check (base_role not in ('super_admin', 'trustee')),
  designation   text check (designation is null or designation ~ '^[a-z][a-z_]{1,39}$'),
  status        text not null default 'active' check (status in ('active', 'ended')),
  starts_at     timestamptz not null default now(),
  ends_at       timestamptz check (ends_at is null or ends_at > starts_at),
  granted_by    uuid not null,
  reason        text check (reason is null or length(reason) <= 500),
  created_at    timestamptz not null default now(),
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade,
  constraint membership_roles_not_self check (granted_by <> user_id),
  constraint membership_roles_unique unique nulls not distinct (membership_id, base_role, designation)
);
create index membership_roles_lookup_idx on public.membership_roles (tenant_id, user_id) where status = 'active';
create index membership_roles_membership_idx on public.membership_roles (tenant_id, membership_id);

create function private.membership_roles_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  select tm.user_id, tm.role, tm.designation into m from public.tenant_memberships tm where tm.id = new.membership_id and tm.tenant_id = new.tenant_id;
  if not found then raise exception 'membership not found' using errcode = 'P0404'; end if;
  if new.user_id <> m.user_id then raise exception 'role must belong to the membership''s person' using errcode = '42501'; end if;
  if new.base_role = m.role and new.designation is not distinct from m.designation then
    raise exception 'this is already the person''s main role' using errcode = 'P0409';
  end if;
  return new;
end $$;
revoke all on function private.membership_roles_guard() from public, anon, authenticated;
create trigger membership_roles_guard before insert or update on public.membership_roles for each row execute function private.membership_roles_guard();

-- Scopes can now hang off an extra role, and reach a single student (counsellor, special educator).
alter table public.membership_scopes add column membership_role_id uuid references public.membership_roles(id) on delete cascade;
alter table public.membership_scopes drop constraint membership_scopes_kind_check;
alter table public.membership_scopes add constraint membership_scopes_kind_check check (kind in ('section', 'class', 'subject', 'department', 'campus', 'student'));

-- ─────────────────────────────────────────── 3. Approvals ───────────────────────────────────────────

create table public.approval_requests (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  kind            text not null check (kind in ('guardian_verification', 'student_transfer', 'promotion', 'substitution', 'leave', 'payroll', 'access_grant')),
  subject_type    text not null check (subject_type ~ '^[a-z_]{2,40}$'),
  subject_id      uuid,
  subject_user_id uuid,
  campus_id       uuid,
  department_kind text,
  title           text not null check (length(btrim(title)) between 3 and 200),
  payload         jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384),
  requested_by    uuid not null,
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  decided_by      uuid,
  decided_at      timestamptz,
  decision_note   text check (decision_note is null or length(decision_note) <= 1000),
  expires_at      timestamptz not null default (now() + interval '30 days'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint approval_requests_tenant_id_id unique (tenant_id, id),
  -- separation of duties, in the schema itself
  constraint approval_requests_not_requester check (decided_by is null or decided_by <> requested_by),
  constraint approval_requests_not_subject check (decided_by is null or subject_user_id is null or decided_by <> subject_user_id),
  constraint approval_requests_decision_shape check ((status in ('approved', 'rejected')) = (decided_by is not null and decided_at is not null)),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create index approval_requests_inbox_idx on public.approval_requests (tenant_id, status, created_at desc);
create index approval_requests_mine_idx on public.approval_requests (tenant_id, requested_by, created_at desc);
create unique index approval_requests_one_open on public.approval_requests (tenant_id, kind, subject_id) where status = 'pending' and subject_id is not null;

create function private.approval_requests_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'pending' then raise exception 'request already %', old.status using errcode = 'P0409'; end if;
  if new.kind <> old.kind or new.requested_by <> old.requested_by or new.subject_id is distinct from old.subject_id
     or new.subject_user_id is distinct from old.subject_user_id or new.payload <> old.payload or new.tenant_id <> old.tenant_id then
    raise exception 'a request cannot be rewritten' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.approval_requests_guard() from public, anon, authenticated;
create trigger approval_requests_guard before update on public.approval_requests for each row execute function private.approval_requests_guard();

-- ─────────────────────────────────────────── 4. Temporary access ───────────────────────────────────────────

create table public.access_grants (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  membership_id       uuid not null,
  user_id             uuid not null,
  permission          text not null check (permission ~ '^[a-z_]+:[a-z_.]+$'),
  scope_kind          text not null default 'school' check (scope_kind in ('school', 'campus', 'department', 'class', 'section', 'subject', 'student')),
  scope_ref           uuid,
  starts_at           timestamptz not null default now(),
  expires_at          timestamptz not null,
  reason              text not null check (length(btrim(reason)) between 5 and 500),
  granted_by          uuid not null,
  approval_request_id uuid,
  revoked_at          timestamptz,
  revoked_by          uuid,
  revoke_reason       text check (revoke_reason is null or length(revoke_reason) <= 500),
  expiry_logged_at    timestamptz,
  created_at          timestamptz not null default now(),
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade,
  foreign key (tenant_id, approval_request_id) references public.approval_requests (tenant_id, id),
  constraint access_grants_scope_shape check ((scope_kind = 'school') = (scope_ref is null)),
  constraint access_grants_window check (expires_at > starts_at and expires_at <= starts_at + interval '90 days'),
  constraint access_grants_not_self check (granted_by <> user_id),
  constraint access_grants_revoke_shape check ((revoked_at is null) = (revoked_by is null))
);
create index access_grants_active_idx on public.access_grants (tenant_id, user_id, expires_at) where revoked_at is null;

create function private.access_grants_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner uuid;
begin
  if tg_op = 'INSERT' then
    select tm.user_id into owner from public.tenant_memberships tm where tm.id = new.membership_id and tm.tenant_id = new.tenant_id and tm.status = 'active';
    if owner is null or owner <> new.user_id then raise exception 'grant must go to the membership''s active person' using errcode = '42501'; end if;
    return new;
  end if;
  -- after creation only revocation and the expiry note may change
  if (to_jsonb(new) - array['revoked_at', 'revoked_by', 'revoke_reason', 'expiry_logged_at']) <> (to_jsonb(old) - array['revoked_at', 'revoked_by', 'revoke_reason', 'expiry_logged_at']) then
    raise exception 'a grant cannot be rewritten; revoke it and grant again' using errcode = '42501';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then raise exception 'already revoked' using errcode = 'P0409'; end if;
  return new;
end $$;
revoke all on function private.access_grants_guard() from public, anon, authenticated;
create trigger access_grants_guard before insert or update on public.access_grants for each row execute function private.access_grants_guard();

-- ─────────────────────────────────────────── 5. Workflow tables ───────────────────────────────────────────

create table public.student_transfers (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  kind                text not null check (kind in ('section_change', 'campus_change', 'outgoing')),
  from_section_id     uuid,
  to_section_id       uuid,
  from_campus_id      uuid,
  to_campus_id        uuid,
  destination_school  text check (destination_school is null or length(destination_school) <= 200),
  reason              text not null check (length(btrim(reason)) between 3 and 1000),
  effective_on        date not null,
  status              text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'completed', 'cancelled')),
  requested_by        uuid not null,
  decided_by          uuid,
  decided_at          timestamptz,
  completed_at        timestamptz,
  approval_request_id uuid,
  created_at          timestamptz not null default now(),
  constraint student_transfers_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, to_section_id) references public.sections (tenant_id, id),
  foreign key (tenant_id, to_campus_id) references public.campuses (tenant_id, id),
  foreign key (tenant_id, approval_request_id) references public.approval_requests (tenant_id, id),
  constraint student_transfers_target check (
    (kind = 'section_change' and to_section_id is not null) or (kind = 'campus_change' and to_campus_id is not null) or (kind = 'outgoing' and destination_school is not null)),
  constraint student_transfers_not_requester check (decided_by is null or decided_by <> requested_by)
);
create index student_transfers_tenant_idx on public.student_transfers (tenant_id, status, created_at desc);
create unique index student_transfers_one_open on public.student_transfers (tenant_id, student_id) where status in ('requested', 'approved');

create table public.guardian_verifications (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_guardian_id uuid not null references public.student_guardians(id) on delete cascade,
  method              text not null check (method in ('document', 'in_person', 'phone_call', 'school_record')),
  evidence_note       text not null check (length(btrim(evidence_note)) between 3 and 1000),
  status              text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'revoked')),
  requested_by        uuid not null,
  decided_by          uuid,
  decided_at          timestamptz,
  approval_request_id uuid,
  created_at          timestamptz not null default now(),
  constraint guardian_verifications_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, approval_request_id) references public.approval_requests (tenant_id, id),
  constraint guardian_verifications_not_requester check (decided_by is null or decided_by <> requested_by)
);
create index guardian_verifications_tenant_idx on public.guardian_verifications (tenant_id, status, created_at desc);
create unique index guardian_verifications_one_open on public.guardian_verifications (tenant_id, student_guardian_id) where status = 'pending';

-- A guardian can never verify their own link to a student, whoever records it.
create function private.guardian_verification_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.student_guardians sg where sg.id = new.student_guardian_id and sg.tenant_id = new.tenant_id) then
    raise exception 'guardian link not in this school' using errcode = '42501';
  end if;
  if new.decided_by is not null and exists (
    select 1 from public.student_guardians sg join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
     where sg.id = new.student_guardian_id and g.user_id = new.decided_by) then
    raise exception 'a guardian cannot verify themselves' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guardian_verification_guard() from public, anon, authenticated;
create trigger guardian_verification_guard before insert or update on public.guardian_verifications for each row execute function private.guardian_verification_guard();

-- Decide a request: locks it, checks it is still open and not expired, refuses the requester, the subject and anyone
-- who is not an active member of the school, then applies the effect IN THE SAME TRANSACTION, so a request is never
-- approved without its effect (or the other way round). Which permission decides a kind, and whether the decider may
-- hand out a grant, is checked by the server engine before calling (lib/modules/workflows).
create function public.approval_decide(p_tenant_id uuid, p_request_id uuid, p_actor uuid, p_decision text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; pl jsonb; v_membership uuid; v_days int;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'bad decision' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active') then
    raise exception 'not a member of this school' using errcode = '42501';
  end if;
  select * into r from public.approval_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'request already %', r.status using errcode = 'P0409'; end if;
  if r.expires_at <= now() then raise exception 'request expired' using errcode = 'P0409'; end if; -- the sweep marks it expired
  if p_actor = r.requested_by then raise exception 'you cannot decide your own request' using errcode = '42501'; end if;
  if p_actor = r.subject_user_id then raise exception 'you cannot decide a request about yourself' using errcode = '42501'; end if;
  update public.approval_requests set status = p_decision, decided_by = p_actor, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = r.id;
  pl := r.payload;

  if r.kind = 'guardian_verification' then
    update public.guardian_verifications set status = case when p_decision = 'approved' then 'verified' else 'rejected' end, decided_by = p_actor, decided_at = now()
     where tenant_id = p_tenant_id and approval_request_id = r.id and status = 'pending';
    if not found then raise exception 'verification is no longer open' using errcode = 'P0409'; end if;
  elsif r.kind = 'student_transfer' then
    update public.student_transfers set status = p_decision, decided_by = p_actor, decided_at = now()
     where tenant_id = p_tenant_id and approval_request_id = r.id and status = 'requested';
    if not found then raise exception 'transfer is no longer open' using errcode = 'P0409'; end if;
  elsif r.kind = 'substitution' and p_decision = 'approved' then
    insert into public.teacher_substitutions (tenant_id, timetable_slot_id, substitution_date, absent_staff_id, substitute_staff_id, reason, assigned_by)
    values (p_tenant_id, (pl ->> 'timetable_slot_id')::uuid, (pl ->> 'substitution_date')::date, (pl ->> 'absent_staff_id')::uuid, (pl ->> 'substitute_staff_id')::uuid, pl ->> 'reason', p_actor);
  elsif r.kind = 'access_grant' and p_decision = 'approved' then
    v_membership := (pl ->> 'membership_id')::uuid;
    v_days := least(greatest(coalesce((pl ->> 'days')::int, 1), 1), 90);
    insert into public.access_grants (tenant_id, membership_id, user_id, permission, scope_kind, scope_ref, expires_at, reason, granted_by, approval_request_id)
    values (p_tenant_id, v_membership, (pl ->> 'user_id')::uuid, pl ->> 'permission', coalesce(pl ->> 'scope_kind', 'school'), nullif(pl ->> 'scope_ref', '')::uuid,
            now() + make_interval(days => v_days), coalesce(nullif(pl ->> 'reason', ''), r.title), p_actor, r.id);
  end if;
  return jsonb_build_object('id', r.id, 'kind', r.kind, 'status', p_decision, 'subject_id', r.subject_id);
end $$;
revoke all on function public.approval_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.approval_decide(uuid, uuid, uuid, text, text) to service_role;

-- ─────────────────────────────────────────── 6. DronaIQ HQ roles ───────────────────────────────────────────

alter table public.platform_admins add column role text not null default 'platform_admin'
  check (role in ('owner', 'super_admin', 'platform_admin', 'technical', 'security', 'support', 'billing', 'auditor'));
update public.platform_admins set role = 'owner' where is_super;

create table public.platform_support_sessions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  admin_user_id uuid not null references public.platform_admins(user_id) on delete cascade,
  mode          text not null default 'read' check (mode in ('read', 'write')),
  reason        text not null check (length(btrim(reason)) between 10 and 500),
  approved_by   uuid,
  starts_at     timestamptz not null default now(),
  expires_at    timestamptz not null,
  ended_at      timestamptz,
  created_at    timestamptz not null default now(),
  constraint platform_support_sessions_window check (expires_at > starts_at and expires_at <= starts_at + interval '8 hours'),
  -- writing inside a school needs a second HQ person's approval
  constraint platform_support_sessions_write_approved check (mode = 'read' or (approved_by is not null and approved_by <> admin_user_id))
);
create index platform_support_sessions_tenant_idx on public.platform_support_sessions (tenant_id, admin_user_id, expires_at) where ended_at is null;

-- ─────────────────────────────────────────── 7. Separation of duties on existing workflows ───────────────────────────────────────────

create function private.sod_leave_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('approved', 'rejected') and old.status = 'pending' then
    if new.reviewed_by is null then raise exception 'a decision needs a reviewer' using errcode = '42501'; end if;
    if exists (select 1 from public.staff_profiles sp where sp.tenant_id = new.tenant_id and sp.id = new.staff_id and sp.user_id = new.reviewed_by) then
      raise exception 'you cannot decide your own leave' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.sod_leave_review() from public, anon, authenticated;
create trigger sod_leave_review before update on public.staff_leave_requests for each row execute function private.sod_leave_review();

create function private.sod_payroll_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    if new.approved_by is null then raise exception 'approval needs an approver' using errcode = '42501'; end if;
    if new.approved_by = new.prepared_by then raise exception 'whoever prepared a payroll cannot approve it' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
revoke all on function private.sod_payroll_approval() from public, anon, authenticated;
create trigger sod_payroll_approval before update on public.payroll_runs for each row execute function private.sod_payroll_approval();

create function private.sod_substitution()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.staff_profiles sp where sp.tenant_id = new.tenant_id and sp.id = new.substitute_staff_id and sp.user_id = new.assigned_by) then
    raise exception 'a teacher cannot assign themselves as a substitute' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.sod_substitution() from public, anon, authenticated;
create trigger sod_substitution before insert or update of substitute_staff_id, assigned_by on public.teacher_substitutions for each row execute function private.sod_substitution();

-- ─────────────────────────────────────────── 8. RLS helpers honour extra roles ───────────────────────────────────────────
-- Same signatures, language and attributes as before; the second branch is new and empty until a school adds a role.

create or replace function private.is_tenant_member(p_tenant_id uuid, p_roles public.membership_role[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
       and (p_roles is null or m.role = any (p_roles))
  ) or exists (
    select 1 from public.membership_roles r
      join public.tenant_memberships m on m.id = r.membership_id and m.tenant_id = r.tenant_id
     where r.tenant_id = p_tenant_id and r.user_id = (select auth.uid()) and r.status = 'active'
       and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now()) and m.status = 'active'
       and (p_roles is null or r.base_role = any (p_roles))
  );
$$;

create or replace function private.member_role_in(p_tenant_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role::text = any (p_roles)
  ) or exists (
    select 1 from public.membership_roles r
      join public.tenant_memberships m on m.id = r.membership_id and m.tenant_id = r.tenant_id
     where r.tenant_id = p_tenant_id and r.user_id = (select auth.uid()) and r.status = 'active'
       and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now()) and m.status = 'active'
       and r.base_role::text = any (p_roles)
  );
$$;

-- Identity and access (migration 20261224000150) has its own extra roles. Where that table exists, both kinds count:
-- replacing the two helpers above must not take away access it already gives.
do $bridge$
begin
  if to_regclass('public.iam_extra_roles') is not null then
    execute $fn$
      create or replace function private.is_tenant_member(p_tenant_id uuid, p_roles public.membership_role[] default null)
      returns boolean language sql stable security definer set search_path = '' as $body$
        select exists (
          select 1 from public.tenant_memberships m
           where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
             and (p_roles is null or m.role = any (p_roles)
                  or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id
                              and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles::text[])))
        ) or exists (
          select 1 from public.membership_roles r
            join public.tenant_memberships m on m.id = r.membership_id and m.tenant_id = r.tenant_id
           where r.tenant_id = p_tenant_id and r.user_id = (select auth.uid()) and r.status = 'active'
             and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now()) and m.status = 'active'
             and (p_roles is null or r.base_role = any (p_roles))
        );
      $body$
    $fn$;
    execute $fn$
      create or replace function private.member_role_in(p_tenant_id uuid, p_roles text[])
      returns boolean language sql stable security definer set search_path = '' as $body$
        select exists (
          select 1 from public.tenant_memberships m
           where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
             and (m.role::text = any (p_roles)
                  or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id
                              and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles)))
        ) or exists (
          select 1 from public.membership_roles r
            join public.tenant_memberships m on m.id = r.membership_id and m.tenant_id = r.tenant_id
           where r.tenant_id = p_tenant_id and r.user_id = (select auth.uid()) and r.status = 'active'
             and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now()) and m.status = 'active'
             and (r.base_role::text = any (p_roles))
        );
      $body$
    $fn$;
  end if;
end $bridge$;

-- For future policies: does the caller hold an active temporary grant for this permission in this school?
create function private.has_access_grant(p_tenant_id uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.access_grants g
      join public.tenant_memberships m on m.id = g.membership_id and m.tenant_id = g.tenant_id
     where g.tenant_id = p_tenant_id and g.user_id = (select auth.uid()) and g.permission = p_permission
       and g.revoked_at is null and g.starts_at <= now() and g.expires_at > now() and m.status = 'active'
  );
$$;
revoke all on function private.has_access_grant(uuid, text) from public, anon;
grant execute on function private.has_access_grant(uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────── 9. Audit trail ───────────────────────────────────────────
-- Every change to roles, grants, approvals, transfers, verifications and support sessions is written to the immutable
-- dpdp_audit_logs. TG_ARGV[0] names the column holding the actor.

create function private.authz_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); actor uuid;
begin
  actor := coalesce(nullif(j ->> tg_argv[0], '')::uuid, (select auth.uid()));
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values ((j ->> 'tenant_id')::uuid, actor, null, tg_table_name || '.' || lower(tg_op), tg_table_name, j ->> 'id',
          jsonb_strip_nulls(jsonb_build_object('status', j ->> 'status', 'kind', j ->> 'kind', 'permission', j ->> 'permission',
            'base_role', j ->> 'base_role', 'designation', j ->> 'designation', 'expires_at', j ->> 'expires_at', 'revoked', (j ->> 'revoked_at') is not null,
            'mode', j ->> 'mode', 'previous_status', case when tg_op = 'UPDATE' then to_jsonb(old) ->> 'status' end)));
  return new;
end $$;
revoke all on function private.authz_audit() from public, anon, authenticated;
create trigger audit_membership_roles after insert or update on public.membership_roles for each row execute function private.authz_audit('granted_by');
create trigger audit_access_grants after insert or update on public.access_grants for each row execute function private.authz_audit('revoked_by');
create trigger audit_approval_requests after insert or update on public.approval_requests for each row execute function private.authz_audit('decided_by');
create trigger audit_student_transfers after insert or update on public.student_transfers for each row execute function private.authz_audit('decided_by');
create trigger audit_guardian_verifications after insert or update on public.guardian_verifications for each row execute function private.authz_audit('decided_by');
create trigger audit_platform_support_sessions after insert or update on public.platform_support_sessions for each row execute function private.authz_audit('admin_user_id');

-- Expiry sweep (run by the existing nightly cron): ends extra roles, marks expired grants for the audit trail, expires
-- open requests and closes support sessions. Decisions never depend on it: every check compares with now() itself.
create function public.authz_expire_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a int; b int; c int; d int;
begin
  update public.membership_roles set status = 'ended' where status = 'active' and ends_at is not null and ends_at <= now(); get diagnostics a = row_count;
  update public.access_grants set expiry_logged_at = now() where revoked_at is null and expiry_logged_at is null and expires_at <= now(); get diagnostics b = row_count;
  update public.approval_requests set status = 'expired' where status = 'pending' and expires_at <= now(); get diagnostics c = row_count;
  update public.platform_support_sessions set ended_at = now() where ended_at is null and expires_at <= now(); get diagnostics d = row_count;
  return jsonb_build_object('roles_ended', a, 'grants_expired', b, 'requests_expired', c, 'sessions_closed', d);
end $$;
revoke all on function public.authz_expire_sweep() from public, anon, authenticated;
grant execute on function public.authz_expire_sweep() to service_role;

-- ─────────────────────────────────────────── 10. Lock everything down ───────────────────────────────────────────

alter table public.departments enable row level security;               alter table public.departments force row level security;
alter table public.school_groups enable row level security;             alter table public.school_groups force row level security;
alter table public.group_schools enable row level security;             alter table public.group_schools force row level security;
alter table public.group_memberships enable row level security;         alter table public.group_memberships force row level security;
alter table public.membership_roles enable row level security;          alter table public.membership_roles force row level security;
alter table public.approval_requests enable row level security;         alter table public.approval_requests force row level security;
alter table public.access_grants enable row level security;             alter table public.access_grants force row level security;
alter table public.student_transfers enable row level security;         alter table public.student_transfers force row level security;
alter table public.guardian_verifications enable row level security;    alter table public.guardian_verifications force row level security;
alter table public.platform_support_sessions enable row level security; alter table public.platform_support_sessions force row level security;

revoke all on public.departments, public.school_groups, public.group_schools, public.group_memberships, public.membership_roles,
  public.approval_requests, public.access_grants, public.student_transfers, public.guardian_verifications, public.platform_support_sessions from anon, authenticated;
grant select, insert, update, delete on public.departments, public.school_groups, public.group_schools, public.group_memberships,
  public.membership_roles, public.approval_requests, public.access_grants, public.student_transfers, public.guardian_verifications, public.platform_support_sessions to service_role;
