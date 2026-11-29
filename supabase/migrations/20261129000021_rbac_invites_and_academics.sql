-- DronaIQ MVP Sprint 1 / 021 — Multi-role RBAC, tenant invitations, academic structure, staff profiles.
--
-- Rules every object here follows:
--  * tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE, and a tenant-leading index for every lookup path.
--  * ENABLE + FORCE row level security; (select auth.uid()) everywhere so Postgres caches it per statement.
--  * Clients (authenticated) are SELECT-only. Every write goes through a SECURITY DEFINER RPC that only service_role may
--    execute (search_path = '', REVOKE ALL FROM PUBLIC, anon, authenticated), writes its own dpdp_audit_logs row and
--    emits its domain event in the same transaction.
--  * New enum values cannot be used in the transaction that adds them, so this file never uses them as literals:
--    role checks go through private.member_role_in(), which compares role::text.

-- ---------------------------------------------------------------------------
-- Role expansion. Existing values (super_admin, trustee, principal, admin_staff, teacher, parent) are untouched.
-- student_status gains the SIS lifecycle values (used from migration 022 on).
-- ---------------------------------------------------------------------------
alter type public.membership_role add value if not exists 'accountant';
alter type public.membership_role add value if not exists 'student';
alter type public.student_status  add value if not exists 'transferred';
alter type public.student_status  add value if not exists 'graduated';
alter type public.student_status  add value if not exists 'withdrawn';

-- Text-based role check: safe to use in the same transaction that introduced the new enum values.
create function private.member_role_in(p_tenant_id uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id
      and m.user_id   = (select auth.uid())
      and m.status    = 'active'
      and m.role::text = any (p_roles)
  );
$$;
revoke all on function private.member_role_in(uuid, text[]) from public, anon;
grant execute on function private.member_role_in(uuid, text[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Academic structure
-- ---------------------------------------------------------------------------
create table public.academic_sessions (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  name       text not null,
  starts_on  date not null,
  ends_on    date not null,
  is_active  boolean not null default false,
  status     text not null default 'upcoming',
  created_at timestamptz not null default now(),
  constraint academic_sessions_name_unique unique (tenant_id, name),
  constraint academic_sessions_tenant_id_id unique (tenant_id, id),
  constraint academic_sessions_status_check check (status in ('upcoming', 'active', 'archived')),
  constraint academic_sessions_dates check (ends_on > starts_on),
  constraint academic_sessions_name_not_blank check (length(btrim(name)) > 0),
  constraint academic_sessions_active_matches_status check (is_active = (status = 'active'))
);
-- At most one active session per school.
create unique index academic_sessions_one_active on public.academic_sessions (tenant_id) where is_active;

create table public.academic_wings (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  name       text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint academic_wings_name_unique unique (tenant_id, name),
  constraint academic_wings_tenant_id_id unique (tenant_id, id),
  constraint academic_wings_name_not_blank check (length(btrim(name)) > 0)
);

create table public.classes (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  wing_id    uuid,
  name       text not null,
  code       text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint classes_code_unique unique (tenant_id, code),
  constraint classes_tenant_id_id unique (tenant_id, id),
  constraint classes_name_not_blank check (length(btrim(name)) > 0),
  constraint classes_code_format check (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'),
  foreign key (tenant_id, wing_id) references public.academic_wings (tenant_id, id)
);
create index classes_tenant_wing_idx on public.classes (tenant_id, wing_id, sort_order);

create table public.sections (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  class_id   uuid not null,
  name       text not null,
  capacity   integer,
  room_label text,
  created_at timestamptz not null default now(),
  constraint sections_name_unique unique (tenant_id, class_id, name),
  constraint sections_tenant_id_id unique (tenant_id, id),
  constraint sections_capacity_positive check (capacity is null or capacity > 0),
  constraint sections_name_not_blank check (length(btrim(name)) > 0),
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id)
);

create table public.subjects (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  name         text not null,
  code         text not null,
  subject_type text not null default 'core',
  created_at   timestamptz not null default now(),
  constraint subjects_code_unique unique (tenant_id, code),
  constraint subjects_tenant_id_id unique (tenant_id, id),
  constraint subjects_type_check check (subject_type in ('core', 'elective', 'language', 'co_scholastic')),
  constraint subjects_name_not_blank check (length(btrim(name)) > 0)
);

create table public.class_subjects (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  class_id            uuid not null,
  subject_id          uuid not null,
  is_mandatory        boolean not null default true,
  created_at          timestamptz not null default now(),
  constraint class_subjects_unique unique (tenant_id, academic_session_id, class_id, subject_id),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id)            references public.classes (tenant_id, id) on delete cascade,
  foreign key (tenant_id, subject_id)          references public.subjects (tenant_id, id) on delete cascade
);
create index class_subjects_class_idx on public.class_subjects (tenant_id, class_id, academic_session_id);

-- ---------------------------------------------------------------------------
-- Staff & teacher profiles
-- ---------------------------------------------------------------------------
create table public.staff_profiles (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  user_id        uuid references auth.users(id) on delete set null,
  employee_code  text not null,
  full_name      text not null,
  email          text,
  phone          text,
  designation    text,
  department     text,
  staff_category text not null default 'teaching',
  joining_date   date,
  status         text not null default 'active',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint staff_profiles_code_unique unique (tenant_id, employee_code),
  constraint staff_profiles_tenant_id_id unique (tenant_id, id),
  constraint staff_profiles_category_check check (staff_category in ('teaching', 'non_teaching', 'admin')),
  constraint staff_profiles_status_check check (status in ('active', 'on_leave', 'exited')),
  constraint staff_profiles_name_not_blank check (length(btrim(full_name)) > 0),
  constraint staff_profiles_email_lower check (email is null or email = lower(email)),
  constraint staff_profiles_phone_format check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$')
);
-- One profile per login within a school.
create unique index staff_profiles_user_unique on public.staff_profiles (tenant_id, user_id) where user_id is not null;
create index staff_profiles_tenant_status_idx on public.staff_profiles (tenant_id, status, staff_category);

create table public.teacher_assignments (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  staff_id            uuid not null,
  section_id          uuid not null,
  subject_id          uuid,
  is_class_teacher    boolean not null default false,
  created_at          timestamptz not null default now(),
  constraint teacher_assignments_class_teacher_needs_no_subject check (not is_class_teacher or subject_id is null),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, staff_id)            references public.staff_profiles (tenant_id, id) on delete cascade,
  foreign key (tenant_id, section_id)          references public.sections (tenant_id, id) on delete cascade,
  foreign key (tenant_id, subject_id)          references public.subjects (tenant_id, id) on delete cascade
);
create unique index teacher_assignments_one_class_teacher
  on public.teacher_assignments (tenant_id, academic_session_id, section_id) where is_class_teacher;
create unique index teacher_assignments_no_duplicates
  on public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index teacher_assignments_staff_idx on public.teacher_assignments (tenant_id, staff_id, academic_session_id);
create index teacher_assignments_section_idx on public.teacher_assignments (tenant_id, section_id, academic_session_id);

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------
create table public.tenant_invitations (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  email              text,
  phone              text,
  role               public.membership_role not null,
  target_entity_type text,
  target_entity_id   uuid,
  token_hash         text not null,
  status             text not null default 'pending',
  invited_by         uuid references auth.users(id) on delete set null,
  expires_at         timestamptz not null,
  accepted_at        timestamptz,
  created_at         timestamptz not null default now(),
  constraint tenant_invitations_token_unique unique (token_hash),
  constraint tenant_invitations_status_check check (status in ('pending', 'accepted', 'revoked', 'expired')),
  constraint tenant_invitations_target_type_check check (target_entity_type is null or target_entity_type in ('staff', 'guardian', 'student')),
  constraint tenant_invitations_target_pair check ((target_entity_type is null) = (target_entity_id is null)),
  constraint tenant_invitations_contact_present check (email is not null or phone is not null),
  constraint tenant_invitations_email_lower check (email is null or email = lower(email)),
  constraint tenant_invitations_token_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  -- A target type implies the role it may be accepted as.
  constraint tenant_invitations_role_matches_target check (
    target_entity_type is null
    or (target_entity_type = 'guardian' and role::text = 'parent')
    or (target_entity_type = 'student'  and role::text = 'student')
    or (target_entity_type = 'staff'    and role::text in ('principal', 'admin_staff', 'accountant', 'teacher'))),
  constraint tenant_invitations_accepted_has_time check ((status = 'accepted') = (accepted_at is not null))
);
create index tenant_invitations_tenant_status_idx on public.tenant_invitations (tenant_id, status, created_at desc);
create index tenant_invitations_tenant_target_idx on public.tenant_invitations (tenant_id, target_entity_type, target_entity_id);

-- ---------------------------------------------------------------------------
-- RLS + privileges (SELECT only for clients)
-- ---------------------------------------------------------------------------
alter table public.academic_sessions   enable row level security;
alter table public.academic_sessions   force  row level security;
alter table public.academic_wings      enable row level security;
alter table public.academic_wings      force  row level security;
alter table public.classes             enable row level security;
alter table public.classes             force  row level security;
alter table public.sections            enable row level security;
alter table public.sections            force  row level security;
alter table public.subjects            enable row level security;
alter table public.subjects            force  row level security;
alter table public.class_subjects      enable row level security;
alter table public.class_subjects      force  row level security;
alter table public.staff_profiles      enable row level security;
alter table public.staff_profiles      force  row level security;
alter table public.teacher_assignments enable row level security;
alter table public.teacher_assignments force  row level security;
alter table public.tenant_invitations  enable row level security;
alter table public.tenant_invitations  force  row level security;

revoke all on public.academic_sessions, public.academic_wings, public.classes, public.sections, public.subjects, public.class_subjects,
              public.staff_profiles, public.teacher_assignments, public.tenant_invitations from public, anon, authenticated;
grant select on public.academic_sessions, public.academic_wings, public.classes, public.sections, public.subjects, public.class_subjects,
                public.staff_profiles, public.teacher_assignments to authenticated;
-- The invitation token hash is never readable by clients.
grant select (id, tenant_id, email, phone, role, target_entity_type, target_entity_id, status, invited_by, expires_at, accepted_at, created_at)
  on public.tenant_invitations to authenticated;
grant select, insert, update, delete on public.academic_sessions, public.academic_wings, public.classes, public.sections, public.subjects, public.class_subjects,
                                         public.staff_profiles, public.teacher_assignments, public.tenant_invitations to service_role;

-- Academic structure: every staff role may read it; parents and students read it through the API after their own checks.
create policy academic_sessions_select_staff on public.academic_sessions for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy academic_wings_select_staff on public.academic_wings for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy classes_select_staff on public.classes for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy sections_select_staff on public.sections for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy subjects_select_staff on public.subjects for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy class_subjects_select_staff on public.class_subjects for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));
create policy teacher_assignments_select_staff on public.teacher_assignments for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff','accountant','teacher']));

-- Staff directory: leadership and the front office see everyone; everyone else sees only their own profile.
create policy staff_profiles_select_directory on public.staff_profiles for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','trustee','principal','admin_staff']));
create policy staff_profiles_select_self on public.staff_profiles for select to authenticated
  using (user_id = (select auth.uid()) and private.member_role_in(tenant_id, array['teacher','accountant','principal','admin_staff']));

create policy tenant_invitations_select_managers on public.tenant_invitations for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));

-- ---------------------------------------------------------------------------
-- Invitations: create / revoke / accept (all service_role only)
-- ---------------------------------------------------------------------------
create function public.create_tenant_invitation(
  p_tenant_id uuid, p_actor uuid, p_email text, p_phone text, p_role text,
  p_target_type text, p_target_id uuid, p_token_hash text, p_expires_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_found boolean;
begin
  if p_role not in ('principal', 'admin_staff', 'accountant', 'teacher', 'parent', 'student') then
    raise exception 'role % cannot be invited', p_role using errcode = '22023';
  end if;
  if p_expires_at <= now() then
    raise exception 'invitation expiry must be in the future' using errcode = '22023';
  end if;
  if p_target_type = 'staff' then
    select true into v_found from public.staff_profiles where id = p_target_id and tenant_id = p_tenant_id;
  elsif p_target_type = 'guardian' then
    select true into v_found from public.guardians where id = p_target_id and tenant_id = p_tenant_id;
  elsif p_target_type = 'student' then
    select true into v_found from public.students where id = p_target_id and tenant_id = p_tenant_id;
  else
    v_found := true;
  end if;
  if v_found is not true then
    raise exception 'invitation target not found' using errcode = 'P0404';
  end if;

  -- A new invitation replaces any earlier pending one for the same person and role.
  update public.tenant_invitations set status = 'revoked'
   where tenant_id = p_tenant_id and status = 'pending' and role::text = p_role
     and ((p_target_id is not null and target_entity_id = p_target_id)
          or (p_email is not null and email = lower(p_email)));

  insert into public.tenant_invitations (tenant_id, email, phone, role, target_entity_type, target_entity_id, token_hash, invited_by, expires_at)
  values (p_tenant_id, lower(p_email), p_phone, p_role::public.membership_role, p_target_type, p_target_id, p_token_hash, p_actor, p_expires_at)
  returning id into v_id;

  perform private.audit(p_tenant_id, 'invite.created', 'tenant_invitation', v_id::text,
    jsonb_build_object('role', p_role, 'target_entity_type', p_target_type, 'target_entity_id', p_target_id), p_actor, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'invite.created',
    jsonb_build_object('invitation_id', v_id, 'role', p_role, 'target_entity_type', p_target_type, 'target_entity_id', p_target_id), 'invite.created:' || v_id::text);
  return jsonb_build_object('id', v_id, 'tenant_id', p_tenant_id, 'role', p_role, 'expires_at', p_expires_at);
end $$;

create function public.revoke_tenant_invitation(p_tenant_id uuid, p_actor uuid, p_invitation_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  update public.tenant_invitations set status = 'revoked'
   where id = p_invitation_id and tenant_id = p_tenant_id and status = 'pending';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'pending invitation not found' using errcode = 'P0404';
  end if;
  perform private.audit(p_tenant_id, 'invite.revoked', 'tenant_invitation', p_invitation_id::text, '{}'::jsonb, p_actor, 'staff');
  return true;
end $$;

-- Atomic accept: validates the invitation, creates the membership, links the login onto the person's record,
-- marks the invitation used and audits. SQLSTATEs: P0404 unknown/consumed target, P0409 already used or role clash,
-- P0410 revoked, P0411 expired.
create function public.accept_tenant_invitation(p_token_hash text, p_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.tenant_invitations%rowtype;
  v_existing text;
  v_n integer;
begin
  select * into inv from public.tenant_invitations where token_hash = p_token_hash for update;
  if not found then
    raise exception 'invitation not found' using errcode = 'P0404';
  end if;
  if inv.status = 'accepted' then raise exception 'invitation already used' using errcode = 'P0409'; end if;
  if inv.status = 'revoked'  then raise exception 'invitation revoked' using errcode = 'P0410'; end if;
  if inv.status = 'expired' or inv.expires_at <= now() then raise exception 'invitation expired' using errcode = 'P0411'; end if;

  select m.role::text into v_existing from public.tenant_memberships m where m.tenant_id = inv.tenant_id and m.user_id = p_user_id;
  if v_existing is not null and v_existing <> inv.role::text then
    raise exception 'user already has a different role in this school' using errcode = 'P0409';
  end if;

  if inv.target_entity_type = 'staff' then
    update public.staff_profiles set user_id = p_user_id, updated_at = now()
     where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  elsif inv.target_entity_type = 'guardian' then
    update public.guardians set user_id = p_user_id, updated_at = now()
     where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  elsif inv.target_entity_type = 'student' then
    update public.students set user_id = p_user_id, updated_at = now()
     where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  else
    v_n := 1;
  end if;
  if v_n = 0 then
    raise exception 'invitation target is missing or already linked to another login' using errcode = 'P0404';
  end if;

  insert into public.tenant_memberships (tenant_id, user_id, role, status)
  values (inv.tenant_id, p_user_id, inv.role, 'active')
  on conflict (tenant_id, user_id) do update set status = 'active';

  update public.tenant_invitations set status = 'accepted', accepted_at = now() where id = inv.id;

  perform private.audit(inv.tenant_id, 'invite.accepted', 'tenant_invitation', inv.id::text,
    jsonb_build_object('role', inv.role::text, 'target_entity_type', inv.target_entity_type, 'target_entity_id', inv.target_entity_id), p_user_id, inv.role::text);
  perform public.emit_domain_event(inv.tenant_id, 'invite.accepted',
    jsonb_build_object('invitation_id', inv.id, 'user_id', p_user_id, 'role', inv.role::text), 'invite.accepted:' || inv.id::text);
  return jsonb_build_object('tenant_id', inv.tenant_id, 'role', inv.role::text, 'target_entity_type', inv.target_entity_type, 'target_entity_id', inv.target_entity_id);
end $$;

create function public.list_tenant_invitations(p_tenant_id uuid, p_status text, p_limit integer, p_offset integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.tenant_invitations i where i.tenant_id = p_tenant_id and (p_status is null or i.status = p_status)),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select i.id, i.email, i.phone, i.role::text as role, i.target_entity_type, i.target_entity_id,
             case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end as status,
             i.expires_at, i.accepted_at, i.created_at
        from public.tenant_invitations i
       where i.tenant_id = p_tenant_id and (p_status is null or i.status = p_status)
       order by i.created_at desc limit greatest(least(p_limit, 200), 1) offset greatest(p_offset, 0)) x), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Academics: atomic activation, generic upsert/delete/list, default Indian K-12 structure
-- ---------------------------------------------------------------------------
create function public.academics_activate_session(p_tenant_id uuid, p_actor uuid, p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row jsonb;
begin
  perform 1 from public.academic_sessions where id = p_session_id and tenant_id = p_tenant_id for update;
  if not found then
    raise exception 'academic session not found' using errcode = 'P0404';
  end if;
  -- Deactivate first so the partial unique index (one active session per school) is never violated.
  update public.academic_sessions set is_active = false, status = 'archived'
   where tenant_id = p_tenant_id and is_active and id <> p_session_id;
  update public.academic_sessions set is_active = true, status = 'active'
   where id = p_session_id and tenant_id = p_tenant_id
   returning to_jsonb(academic_sessions.*) into v_row;
  perform private.audit(p_tenant_id, 'academic_session.activated', 'academic_session', p_session_id::text, '{}'::jsonb, p_actor, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'academic_session.activated',
    jsonb_build_object('academic_session_id', p_session_id, 'name', v_row->>'name'),
    'academic_session.activated:' || p_session_id::text || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text);
  return v_row;
end $$;

create function public.academics_upsert(p_tenant_id uuid, p_actor uuid, p_kind text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb;
  v_id uuid := nullif(p_data->>'id', '')::uuid;
  v_cat text;
begin
  if p_kind = 'session' then
    if v_id is not null then
      update public.academic_sessions s set
        name = coalesce(p_data->>'name', s.name), starts_on = coalesce((p_data->>'starts_on')::date, s.starts_on), ends_on = coalesce((p_data->>'ends_on')::date, s.ends_on),
        status = case when p_data->>'status' = 'archived' and not s.is_active then 'archived' else s.status end
       where s.id = v_id and s.tenant_id = p_tenant_id returning to_jsonb(s.*) into v_row;
    else
      insert into public.academic_sessions (tenant_id, name, starts_on, ends_on)
      values (p_tenant_id, p_data->>'name', (p_data->>'starts_on')::date, (p_data->>'ends_on')::date) returning to_jsonb(academic_sessions.*) into v_row;
    end if;
  elsif p_kind = 'wing' then
    if v_id is not null then
      update public.academic_wings w set name = coalesce(p_data->>'name', w.name), sort_order = coalesce((p_data->>'sort_order')::int, w.sort_order)
       where w.id = v_id and w.tenant_id = p_tenant_id returning to_jsonb(w.*) into v_row;
    else
      insert into public.academic_wings (tenant_id, name, sort_order) values (p_tenant_id, p_data->>'name', coalesce((p_data->>'sort_order')::int, 0))
      returning to_jsonb(academic_wings.*) into v_row;
    end if;
  elsif p_kind = 'class' then
    if v_id is not null then
      update public.classes c set wing_id = case when p_data ? 'wing_id' then nullif(p_data->>'wing_id', '')::uuid else c.wing_id end,
        name = coalesce(p_data->>'name', c.name), code = coalesce(p_data->>'code', c.code), sort_order = coalesce((p_data->>'sort_order')::int, c.sort_order)
       where c.id = v_id and c.tenant_id = p_tenant_id returning to_jsonb(c.*) into v_row;
    else
      insert into public.classes (tenant_id, wing_id, name, code, sort_order)
      values (p_tenant_id, nullif(p_data->>'wing_id', '')::uuid, p_data->>'name', p_data->>'code', coalesce((p_data->>'sort_order')::int, 0))
      returning to_jsonb(classes.*) into v_row;
    end if;
  elsif p_kind = 'section' then
    if v_id is not null then
      update public.sections s set name = coalesce(p_data->>'name', s.name),
        capacity = case when p_data ? 'capacity' then nullif(p_data->>'capacity', '')::int else s.capacity end,
        room_label = case when p_data ? 'room_label' then p_data->>'room_label' else s.room_label end
       where s.id = v_id and s.tenant_id = p_tenant_id returning to_jsonb(s.*) into v_row;
    else
      insert into public.sections (tenant_id, class_id, name, capacity, room_label)
      values (p_tenant_id, (p_data->>'class_id')::uuid, p_data->>'name', nullif(p_data->>'capacity', '')::int, p_data->>'room_label')
      returning to_jsonb(sections.*) into v_row;
    end if;
  elsif p_kind = 'subject' then
    if v_id is not null then
      update public.subjects s set name = coalesce(p_data->>'name', s.name), code = coalesce(p_data->>'code', s.code), subject_type = coalesce(p_data->>'subject_type', s.subject_type)
       where s.id = v_id and s.tenant_id = p_tenant_id returning to_jsonb(s.*) into v_row;
    else
      insert into public.subjects (tenant_id, name, code, subject_type)
      values (p_tenant_id, p_data->>'name', p_data->>'code', coalesce(p_data->>'subject_type', 'core')) returning to_jsonb(subjects.*) into v_row;
    end if;
  elsif p_kind = 'class_subject' then
    if v_id is not null then
      update public.class_subjects cs set is_mandatory = coalesce((p_data->>'is_mandatory')::boolean, cs.is_mandatory)
       where cs.id = v_id and cs.tenant_id = p_tenant_id returning to_jsonb(cs.*) into v_row;
    else
      insert into public.class_subjects (tenant_id, academic_session_id, class_id, subject_id, is_mandatory)
      values (p_tenant_id, (p_data->>'academic_session_id')::uuid, (p_data->>'class_id')::uuid, (p_data->>'subject_id')::uuid, coalesce((p_data->>'is_mandatory')::boolean, true))
      returning to_jsonb(class_subjects.*) into v_row;
    end if;
  elsif p_kind = 'teacher_assignment' then
    if v_id is not null then
      raise exception 'teacher assignments are created or deleted, not edited' using errcode = '22023';
    end if;
    select staff_category into v_cat from public.staff_profiles where id = (p_data->>'staff_id')::uuid and tenant_id = p_tenant_id;
    if v_cat is null then raise exception 'staff member not found' using errcode = 'P0404'; end if;
    if v_cat <> 'teaching' then raise exception 'only teaching staff can be assigned to sections' using errcode = '22023'; end if;
    insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, subject_id, is_class_teacher)
    values (p_tenant_id, (p_data->>'academic_session_id')::uuid, (p_data->>'staff_id')::uuid, (p_data->>'section_id')::uuid,
            nullif(p_data->>'subject_id', '')::uuid, coalesce((p_data->>'is_class_teacher')::boolean, false))
    returning to_jsonb(teacher_assignments.*) into v_row;
  else
    raise exception 'unknown academic kind %', p_kind using errcode = '22023';
  end if;
  if v_row is null then
    raise exception '% not found', p_kind using errcode = 'P0404';
  end if;
  perform private.audit(p_tenant_id, 'academics.' || p_kind || case when v_id is null then '.created' else '.updated' end, p_kind, v_row->>'id', '{}'::jsonb, p_actor, 'staff');
  return v_row;
end $$;

create function public.academics_delete(p_tenant_id uuid, p_actor uuid, p_kind text, p_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  if p_kind = 'session' then
    delete from public.academic_sessions where id = p_id and tenant_id = p_tenant_id and not is_active;
  elsif p_kind = 'wing' then delete from public.academic_wings where id = p_id and tenant_id = p_tenant_id;
  elsif p_kind = 'class' then delete from public.classes where id = p_id and tenant_id = p_tenant_id;
  elsif p_kind = 'section' then delete from public.sections where id = p_id and tenant_id = p_tenant_id;
  elsif p_kind = 'subject' then delete from public.subjects where id = p_id and tenant_id = p_tenant_id;
  elsif p_kind = 'class_subject' then delete from public.class_subjects where id = p_id and tenant_id = p_tenant_id;
  elsif p_kind = 'teacher_assignment' then delete from public.teacher_assignments where id = p_id and tenant_id = p_tenant_id;
  else raise exception 'unknown academic kind %', p_kind using errcode = '22023';
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '% not found (or still in use)', p_kind using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'academics.' || p_kind || '.deleted', p_kind, p_id::text, '{}'::jsonb, p_actor, 'staff');
  return true;
end $$;

create function public.academics_list(p_tenant_id uuid, p_kind text, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_lim integer := greatest(least(coalesce(p_limit, 50), 200), 1);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_items jsonb;
  f jsonb := coalesce(p_filters, '{}'::jsonb);
begin
  if p_kind = 'session' then
    select count(*) into v_total from public.academic_sessions where tenant_id = p_tenant_id and (not f ? 'status' or status = f->>'status');
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.academic_sessions where tenant_id = p_tenant_id and (not f ? 'status' or status = f->>'status') order by starts_on desc limit v_lim offset v_off) x;
  elsif p_kind = 'wing' then
    select count(*) into v_total from public.academic_wings where tenant_id = p_tenant_id;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.academic_wings where tenant_id = p_tenant_id order by sort_order, name limit v_lim offset v_off) x;
  elsif p_kind = 'class' then
    select count(*) into v_total from public.classes where tenant_id = p_tenant_id and (not f ? 'wing_id' or wing_id = (f->>'wing_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.classes where tenant_id = p_tenant_id and (not f ? 'wing_id' or wing_id = (f->>'wing_id')::uuid) order by sort_order, name limit v_lim offset v_off) x;
  elsif p_kind = 'section' then
    select count(*) into v_total from public.sections where tenant_id = p_tenant_id and (not f ? 'class_id' or class_id = (f->>'class_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.sections where tenant_id = p_tenant_id and (not f ? 'class_id' or class_id = (f->>'class_id')::uuid) order by name limit v_lim offset v_off) x;
  elsif p_kind = 'subject' then
    select count(*) into v_total from public.subjects where tenant_id = p_tenant_id;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.subjects where tenant_id = p_tenant_id order by name limit v_lim offset v_off) x;
  elsif p_kind = 'class_subject' then
    select count(*) into v_total from public.class_subjects where tenant_id = p_tenant_id and (not f ? 'academic_session_id' or academic_session_id = (f->>'academic_session_id')::uuid) and (not f ? 'class_id' or class_id = (f->>'class_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.class_subjects where tenant_id = p_tenant_id and (not f ? 'academic_session_id' or academic_session_id = (f->>'academic_session_id')::uuid) and (not f ? 'class_id' or class_id = (f->>'class_id')::uuid) order by created_at limit v_lim offset v_off) x;
  elsif p_kind = 'teacher_assignment' then
    select count(*) into v_total from public.teacher_assignments where tenant_id = p_tenant_id and (not f ? 'academic_session_id' or academic_session_id = (f->>'academic_session_id')::uuid) and (not f ? 'staff_id' or staff_id = (f->>'staff_id')::uuid) and (not f ? 'section_id' or section_id = (f->>'section_id')::uuid);
    select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (select * from public.teacher_assignments where tenant_id = p_tenant_id and (not f ? 'academic_session_id' or academic_session_id = (f->>'academic_session_id')::uuid) and (not f ? 'staff_id' or staff_id = (f->>'staff_id')::uuid) and (not f ? 'section_id' or section_id = (f->>'section_id')::uuid) order by created_at limit v_lim offset v_off) x;
  else
    raise exception 'unknown academic kind %', p_kind using errcode = '22023';
  end if;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

-- Nursery to Class 12 with sections A and B, five wings and a standard CBSE-style subject list. Idempotent.
create function public.academics_seed_default_structure(p_tenant_id uuid, p_actor uuid, p_session_name text, p_starts_on date, p_ends_on date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session uuid; v_wing uuid; v_class uuid;
  r record; s text;
  v_classes integer := 0; v_sections integer := 0;
begin
  insert into public.academic_sessions (tenant_id, name, starts_on, ends_on) values (p_tenant_id, p_session_name, p_starts_on, p_ends_on)
  on conflict (tenant_id, name) do nothing;
  select id into v_session from public.academic_sessions where tenant_id = p_tenant_id and name = p_session_name;

  for r in select * from (values
      ('Foundational', 1, 'NUR', 'Nursery', 1), ('Foundational', 1, 'LKG', 'LKG', 2), ('Foundational', 1, 'UKG', 'UKG', 3),
      ('Foundational', 1, 'C1', 'Class 1', 4), ('Foundational', 1, 'C2', 'Class 2', 5),
      ('Preparatory', 2, 'C3', 'Class 3', 6), ('Preparatory', 2, 'C4', 'Class 4', 7), ('Preparatory', 2, 'C5', 'Class 5', 8),
      ('Middle', 3, 'C6', 'Class 6', 9), ('Middle', 3, 'C7', 'Class 7', 10), ('Middle', 3, 'C8', 'Class 8', 11),
      ('Secondary', 4, 'C9', 'Class 9', 12), ('Secondary', 4, 'C10', 'Class 10', 13),
      ('Senior Secondary', 5, 'C11', 'Class 11', 14), ('Senior Secondary', 5, 'C12', 'Class 12', 15)
    ) as t(wing, wing_order, code, name, ord)
  loop
    insert into public.academic_wings (tenant_id, name, sort_order) values (p_tenant_id, r.wing, r.wing_order) on conflict (tenant_id, name) do nothing;
    select id into v_wing from public.academic_wings where tenant_id = p_tenant_id and name = r.wing;
    insert into public.classes (tenant_id, wing_id, name, code, sort_order) values (p_tenant_id, v_wing, r.name, r.code, r.ord) on conflict (tenant_id, code) do nothing;
    if found then v_classes := v_classes + 1; end if;
    select id into v_class from public.classes where tenant_id = p_tenant_id and code = r.code;
    foreach s in array array['A', 'B'] loop
      insert into public.sections (tenant_id, class_id, name, capacity) values (p_tenant_id, v_class, s, 40) on conflict (tenant_id, class_id, name) do nothing;
      if found then v_sections := v_sections + 1; end if;
    end loop;
  end loop;

  insert into public.subjects (tenant_id, name, code, subject_type) select p_tenant_id, x.name, x.code, x.typ from (values
    ('English', 'ENG', 'language'), ('Hindi', 'HIN', 'language'), ('Sanskrit', 'SAN', 'language'), ('Mathematics', 'MAT', 'core'),
    ('Science', 'SCI', 'core'), ('Social Science', 'SST', 'core'), ('Environmental Studies', 'EVS', 'core'), ('General Knowledge', 'GK', 'core'),
    ('Computer Science', 'CS', 'core'), ('Physics', 'PHY', 'core'), ('Chemistry', 'CHE', 'core'), ('Biology', 'BIO', 'core'),
    ('Accountancy', 'ACC', 'elective'), ('Business Studies', 'BST', 'elective'), ('Economics', 'ECO', 'elective'), ('Physical Education', 'PE', 'co_scholastic'),
    ('Art and Craft', 'ART', 'co_scholastic'), ('Music', 'MUS', 'co_scholastic')) as x(name, code, typ)
  on conflict (tenant_id, code) do nothing;

  -- Map subjects to stages for the seeded session.
  insert into public.class_subjects (tenant_id, academic_session_id, class_id, subject_id, is_mandatory)
  select p_tenant_id, v_session, c.id, s2.id, true
    from public.classes c
    join public.subjects s2 on s2.tenant_id = c.tenant_id
   where c.tenant_id = p_tenant_id and (
        (c.code in ('NUR', 'LKG', 'UKG', 'C1', 'C2') and s2.code in ('ENG', 'HIN', 'MAT', 'EVS', 'GK', 'ART', 'MUS', 'PE'))
     or (c.code in ('C3', 'C4', 'C5') and s2.code in ('ENG', 'HIN', 'MAT', 'EVS', 'CS', 'GK', 'ART', 'PE'))
     or (c.code in ('C6', 'C7', 'C8') and s2.code in ('ENG', 'HIN', 'SAN', 'MAT', 'SCI', 'SST', 'CS', 'ART', 'PE'))
     or (c.code in ('C9', 'C10') and s2.code in ('ENG', 'HIN', 'MAT', 'SCI', 'SST', 'CS', 'PE'))
     or (c.code in ('C11', 'C12') and s2.code in ('ENG', 'PHY', 'CHE', 'BIO', 'MAT', 'ACC', 'BST', 'ECO', 'CS', 'PE')))
  on conflict do nothing;

  perform private.audit(p_tenant_id, 'academics.default_structure_seeded', 'academic_session', v_session::text,
    jsonb_build_object('classes_added', v_classes, 'sections_added', v_sections), p_actor, 'staff');
  return jsonb_build_object('academic_session_id', v_session, 'classes_added', v_classes, 'sections_added', v_sections);
end $$;

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
create function public.staff_upsert(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := nullif(p_data->>'id', '')::uuid;
  v_row jsonb;
begin
  if v_id is not null then
    update public.staff_profiles s set
      employee_code = coalesce(p_data->>'employee_code', s.employee_code), full_name = coalesce(p_data->>'full_name', s.full_name),
      email = case when p_data ? 'email' then lower(p_data->>'email') else s.email end,
      phone = case when p_data ? 'phone' then p_data->>'phone' else s.phone end,
      designation = case when p_data ? 'designation' then p_data->>'designation' else s.designation end,
      department = case when p_data ? 'department' then p_data->>'department' else s.department end,
      staff_category = coalesce(p_data->>'staff_category', s.staff_category),
      joining_date = case when p_data ? 'joining_date' then nullif(p_data->>'joining_date', '')::date else s.joining_date end,
      status = coalesce(p_data->>'status', s.status), updated_at = now()
     where s.id = v_id and s.tenant_id = p_tenant_id returning to_jsonb(s.*) into v_row;
    if v_row is null then raise exception 'staff member not found' using errcode = 'P0404'; end if;
    perform private.audit(p_tenant_id, 'staff.updated', 'staff_profile', v_id::text, '{}'::jsonb, p_actor, 'staff');
  else
    insert into public.staff_profiles (tenant_id, employee_code, full_name, email, phone, designation, department, staff_category, joining_date, status)
    values (p_tenant_id, p_data->>'employee_code', p_data->>'full_name', lower(p_data->>'email'), p_data->>'phone', p_data->>'designation', p_data->>'department',
            coalesce(p_data->>'staff_category', 'teaching'), nullif(p_data->>'joining_date', '')::date, coalesce(p_data->>'status', 'active'))
    returning to_jsonb(staff_profiles.*) into v_row;
    perform private.audit(p_tenant_id, 'staff.created', 'staff_profile', v_row->>'id', jsonb_build_object('staff_category', v_row->>'staff_category'), p_actor, 'staff');
    perform public.emit_domain_event(p_tenant_id, 'staff.created',
      jsonb_build_object('staff_id', v_row->>'id', 'employee_code', v_row->>'employee_code', 'staff_category', v_row->>'staff_category'), 'staff.created:' || (v_row->>'id'));
  end if;
  return v_row;
end $$;

create function public.staff_list(p_tenant_id uuid, p_filters jsonb, p_limit integer, p_offset integer)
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
  select count(*) into v_total from public.staff_profiles s
   where s.tenant_id = p_tenant_id and (not f ? 'status' or s.status = f->>'status') and (not f ? 'staff_category' or s.staff_category = f->>'staff_category')
     and (v_q is null or s.full_name ilike '%' || v_q || '%' or s.employee_code ilike '%' || v_q || '%' or s.email ilike '%' || v_q || '%');
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_items from (
    select s.* from public.staff_profiles s
     where s.tenant_id = p_tenant_id and (not f ? 'status' or s.status = f->>'status') and (not f ? 'staff_category' or s.staff_category = f->>'staff_category')
       and (v_q is null or s.full_name ilike '%' || v_q || '%' or s.employee_code ilike '%' || v_q || '%' or s.email ilike '%' || v_q || '%')
     order by s.full_name limit v_lim offset v_off) x;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

create function public.staff_get(p_tenant_id uuid, p_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(s) || jsonb_build_object('assignments', coalesce((select jsonb_agg(to_jsonb(a)) from public.teacher_assignments a where a.tenant_id = s.tenant_id and a.staff_id = s.id), '[]'::jsonb))
    from public.staff_profiles s where s.id = p_id and s.tenant_id = p_tenant_id;
$$;

-- ---------------------------------------------------------------------------
-- Every Sprint 1 RPC: service_role only.
-- ---------------------------------------------------------------------------
revoke all on function public.create_tenant_invitation(uuid, uuid, text, text, text, text, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_tenant_invitation(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.accept_tenant_invitation(text, uuid) from public, anon, authenticated;
revoke all on function public.list_tenant_invitations(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.academics_activate_session(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.academics_upsert(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.academics_delete(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.academics_list(uuid, text, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.academics_seed_default_structure(uuid, uuid, text, date, date) from public, anon, authenticated;
revoke all on function public.staff_upsert(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.staff_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke all on function public.staff_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_tenant_invitation(uuid, uuid, text, text, text, text, uuid, text, timestamptz) to service_role;
grant execute on function public.revoke_tenant_invitation(uuid, uuid, uuid) to service_role;
grant execute on function public.accept_tenant_invitation(text, uuid) to service_role;
grant execute on function public.list_tenant_invitations(uuid, text, integer, integer) to service_role;
grant execute on function public.academics_activate_session(uuid, uuid, uuid) to service_role;
grant execute on function public.academics_upsert(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.academics_delete(uuid, uuid, text, uuid) to service_role;
grant execute on function public.academics_list(uuid, text, jsonb, integer, integer) to service_role;
grant execute on function public.academics_seed_default_structure(uuid, uuid, text, date, date) to service_role;
grant execute on function public.staff_upsert(uuid, uuid, jsonb) to service_role;
grant execute on function public.staff_list(uuid, jsonb, integer, integer) to service_role;
grant execute on function public.staff_get(uuid, uuid) to service_role;
