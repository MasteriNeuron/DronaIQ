-- DronaIQ Module 27: Identity and Access Management.
-- Sign-in, passwords, codes and sessions stay with Supabase Auth. Identity in a school stays in tenant_memberships and membership_scopes; campus scope stays with M28
-- (private.campus_scope_state, campus_scope_set_v1, campus_scope_clear_v1); guardian links stay with M4; students and staff stay with M3 and M8.
-- What this adds, because nothing on main or in the merged modules did it in the database:
--   * one immutable event log for every sensitive identity change (also written by a trigger, so a direct write is recorded too);
--   * a membership lifecycle (suspend, reactivate, terminate, reinstate) with reasons, rank rules and last-administrator protection;
--   * guarded role change, extra roles (teacher who is also a parent), temporary permission grants and access requests with separation of duties;
--   * invitations that carry campus scope and cannot revive a suspended or terminated person;
--   * a per-school security policy (MFA for chosen roles), access reviews and inactive-account detection, and the effective-access views.
-- Everything is checked here, in the database, from the signed-in person's id; the application only passes that id.

-- ===========================================================================
-- 1. Tables (forced row level security, service role only)
-- ===========================================================================
create table public.iam_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  category text not null check (category in ('membership', 'role', 'scope', 'grant', 'request', 'invite', 'policy', 'review', 'security')),
  action text not null check (char_length(action) between 3 and 60),
  actor_user_id uuid,
  actor_role text,
  target_user_id uuid,
  target_membership_id uuid,
  campus_id uuid,
  before jsonb,
  after jsonb,
  meta jsonb not null default '{}'::jsonb
);
create index iam_events_time_idx on public.iam_events (tenant_id, occurred_at desc);
create index iam_events_target_idx on public.iam_events (tenant_id, target_user_id, occurred_at desc);
create index iam_events_category_idx on public.iam_events (tenant_id, category, occurred_at desc);

create table public.iam_member_state (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  status_reason text,
  status_changed_at timestamptz,
  status_changed_by uuid,
  terminated_at timestamptz,
  terminated_by uuid,
  last_active_at timestamptz,
  primary key (tenant_id, membership_id),
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade
);

-- A second role in the same school (a teacher who is also a parent). Only the low-privilege family roles can be added this way.
create table public.iam_extra_roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  role text not null check (role in ('teacher', 'parent', 'student')),
  ends_at timestamptz,
  reason text,
  granted_by uuid not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade
);
create unique index iam_extra_roles_active_uq on public.iam_extra_roles (tenant_id, membership_id, role) where revoked_at is null;
create index iam_extra_roles_member_idx on public.iam_extra_roles (tenant_id, membership_id);

-- One permission, for a limited time, revocable. School-wide in effect; campus scope still comes from the person's own campus scope.
create table public.iam_access_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  permission text not null check (permission ~ '^[a-z_]+:[a-z_.]+$'),
  reason text not null check (char_length(btrim(reason)) >= 3),
  expires_at timestamptz not null,
  granted_by uuid not null,
  request_id uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  expiry_noted_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '90 days'),
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade
);
create index iam_access_grants_member_idx on public.iam_access_grants (tenant_id, membership_id, expires_at desc);
create index iam_access_grants_active_idx on public.iam_access_grants (tenant_id, expires_at) where revoked_at is null;

create table public.iam_access_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  subject_membership_id uuid not null,
  requester_user_id uuid not null,
  kind text not null check (kind in ('extra_role', 'campus_scope', 'permission')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  reason text not null check (char_length(btrim(reason)) >= 3),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now(),
  check (status in ('pending', 'cancelled', 'expired') or decided_at is not null),
  foreign key (subject_membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade
);
create unique index iam_access_requests_pending_uq on public.iam_access_requests (tenant_id, subject_membership_id, kind, md5(payload::text)) where status = 'pending';
create index iam_access_requests_status_idx on public.iam_access_requests (tenant_id, status, created_at desc);

create table public.iam_policy (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  mfa_required_roles text[] not null default '{}',
  inactive_days integer not null default 90 check (inactive_days between 14 and 730),
  max_grant_days integer not null default 30 check (max_grant_days between 1 and 90),
  review_interval_days integer not null default 180 check (review_interval_days between 30 and 730),
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id)
);

create table public.iam_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 120),
  status text not null default 'open' check (status in ('open', 'closed')),
  inactive_days integer not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  closed_by uuid,
  closed_at timestamptz
);
create index iam_reviews_idx on public.iam_reviews (tenant_id, created_at desc);

create table public.iam_review_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  review_id uuid not null references public.iam_reviews(id) on delete cascade,
  membership_id uuid not null,
  snapshot jsonb not null,
  decision text check (decision in ('keep', 'suspend')),
  note text,
  decided_by uuid,
  decided_at timestamptz,
  unique (review_id, membership_id),
  foreign key (membership_id, tenant_id) references public.tenant_memberships (id, tenant_id) on delete cascade
);
create index iam_review_items_idx on public.iam_review_items (tenant_id, review_id);

-- Campus scope an invitation carries; applied (by M28's rules) when the invitation is accepted.
create table public.iam_invite_campuses (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invitation_id uuid not null references public.tenant_invitations(id) on delete cascade,
  campus_id uuid not null,
  primary key (tenant_id, invitation_id, campus_id)
);

alter table public.iam_events enable row level security; alter table public.iam_events force row level security;
alter table public.iam_member_state enable row level security; alter table public.iam_member_state force row level security;
alter table public.iam_extra_roles enable row level security; alter table public.iam_extra_roles force row level security;
alter table public.iam_access_grants enable row level security; alter table public.iam_access_grants force row level security;
alter table public.iam_access_requests enable row level security; alter table public.iam_access_requests force row level security;
alter table public.iam_policy enable row level security; alter table public.iam_policy force row level security;
alter table public.iam_reviews enable row level security; alter table public.iam_reviews force row level security;
alter table public.iam_review_items enable row level security; alter table public.iam_review_items force row level security;
alter table public.iam_invite_campuses enable row level security; alter table public.iam_invite_campuses force row level security;
revoke all on public.iam_events, public.iam_member_state, public.iam_extra_roles, public.iam_access_grants, public.iam_access_requests, public.iam_policy, public.iam_reviews, public.iam_review_items, public.iam_invite_campuses from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.iam_member_state, public.iam_extra_roles, public.iam_access_grants, public.iam_access_requests, public.iam_policy, public.iam_reviews, public.iam_review_items, public.iam_invite_campuses to service_role;
grant select, insert on public.iam_events to service_role;

-- ===========================================================================
-- 2. Immutable log, and an audit of every membership change however it is made
-- ===========================================================================
create function private.iam_events_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- the only delete allowed is the cascade when a whole school is removed
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then return old; end if;
  raise exception 'the identity event log cannot be changed' using errcode = '42501';
end $$;
create trigger iam_events_no_update before update or delete on public.iam_events for each row execute function private.iam_events_immutable();
create function private.iam_events_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$
begin raise exception 'the identity event log cannot be changed' using errcode = '42501'; end $$;
create trigger iam_events_no_truncate before truncate on public.iam_events for each statement execute function private.iam_events_no_truncate();

create function private.iam_event(p_tenant uuid, p_actor uuid, p_category text, p_action text, p_target_user uuid, p_target_membership uuid, p_campus uuid, p_before jsonb, p_after jsonb, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.iam_events (tenant_id, category, action, actor_user_id, actor_role, target_user_id, target_membership_id, campus_id, before, after, meta)
  values (p_tenant, p_category, p_action, p_actor, (select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor), p_target_user, p_target_membership, p_campus, p_before, p_after, coalesce(p_meta, '{}'::jsonb))
$$;

-- Attributed to the person on whose behalf an iam function ran (set by those functions); null for a change made some other way.
create function private.iam_membership_audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := nullif(current_setting('iam.actor', true), '')::uuid; v_reason text := nullif(current_setting('iam.reason', true), ''); v_action text;
begin
  if tg_op = 'INSERT' then
    perform private.iam_event(new.tenant_id, v_actor, 'membership', 'membership.created', new.user_id, new.id, null, null, jsonb_build_object('role', new.role::text, 'status', new.status::text, 'designation', new.designation), jsonb_build_object('path', case when v_actor is null then 'direct' else 'iam' end));
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then v_action := 'membership.role_changed';
    elsif new.status is distinct from old.status then v_action := 'membership.status_changed';
    elsif new.designation is distinct from old.designation then v_action := 'membership.designation_changed';
    else return new; end if;
    perform private.iam_event(new.tenant_id, v_actor, case when v_action = 'membership.status_changed' then 'membership' else 'role' end, v_action, new.user_id, new.id, null,
      jsonb_build_object('role', old.role::text, 'status', old.status::text, 'designation', old.designation), jsonb_build_object('role', new.role::text, 'status', new.status::text, 'designation', new.designation),
      jsonb_build_object('reason', v_reason, 'path', case when v_actor is null then 'direct' else 'iam' end));
  elsif tg_op = 'DELETE' then
    if exists (select 1 from public.tenants t where t.id = old.tenant_id) then
      perform private.iam_event(old.tenant_id, v_actor, 'membership', 'membership.deleted', old.user_id, old.id, null, jsonb_build_object('role', old.role::text, 'status', old.status::text), null, jsonb_build_object('path', case when v_actor is null then 'direct' else 'iam' end));
    end if;
    return old;
  end if;
  return new;
end $$;
create trigger tenant_memberships_iam_audit after insert or update or delete on public.tenant_memberships for each row execute function private.iam_membership_audit();

-- ===========================================================================
-- 3. Helpers
-- ===========================================================================
create function private.iam_rank(p_role text) returns integer language sql immutable set search_path = '' as $$
  select case p_role when 'super_admin' then 100 when 'principal' then 80 when 'trustee' then 60 when 'admin_staff' then 50 when 'accountant' then 50 when 'teacher' then 30 when 'parent' then 10 when 'student' then 10 else 0 end
$$;

-- The acting person must be an ACTIVE member with one of the roles, and must hold the role in full (a designation narrows a role, and the database does not know what it narrows, so a designated person is refused).
create function private.iam_actor(p_tenant uuid, p_actor uuid, p_roles text[]) returns public.tenant_memberships
language plpgsql volatile security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant and x.user_id = p_actor and x.status = 'active';
  if not found or not (m.role::text = any (p_roles)) or m.designation is not null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform set_config('iam.actor', p_actor::text, true);
  return m;
end $$;

-- Can this person administer a member with these campus scopes? School-wide administrators can; a campus-scoped one only members who are wholly inside their own campuses.
create function private.iam_covers(p_tenant uuid, p_actor uuid, p_target_membership uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor);
begin
  if v->>'mode' = 'school_wide' then return true; end if;
  if v->>'mode' <> 'scoped' then return false; end if;
  return exists (select 1 from public.membership_scopes s where s.membership_id = p_target_membership and s.kind = 'campus' and s.ref_id is not null)
     and not exists (select 1 from public.membership_scopes s where s.membership_id = p_target_membership and s.kind = 'campus'
                       and (s.ref_id is null or not (s.ref_id::text in (select jsonb_array_elements_text(v->'campus_ids')))));
end $$;

-- Loads a member for change: must exist in this school and be inside the actor's campuses (else 404), not be the actor, and rank below the actor.
create function private.iam_target(p_tenant uuid, p_actor uuid, p_membership uuid) returns public.tenant_memberships
language plpgsql volatile security definer set search_path = '' as $$
declare t public.tenant_memberships; a public.tenant_memberships;
begin
  select * into a from public.tenant_memberships x where x.tenant_id = p_tenant and x.user_id = p_actor and x.status = 'active';
  select * into t from public.tenant_memberships x where x.tenant_id = p_tenant and x.id = p_membership for update;
  if not found or not private.iam_covers(p_tenant, p_actor, t.id) then raise exception 'member not found' using errcode = 'P0404'; end if;
  if t.user_id = p_actor then raise exception 'you cannot change your own access' using errcode = '42501'; end if;
  if private.iam_rank(a.role::text) <= private.iam_rank(t.role::text) then raise exception 'you cannot change someone of your own rank or above' using errcode = '42501'; end if;
  return t;
end $$;

create function private.iam_reason(p_reason text) returns text language plpgsql volatile set search_path = '' as $$
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  perform set_config('iam.reason', left(btrim(p_reason), 300), true);
  return left(btrim(p_reason), 300);
end $$;

create function private.iam_grantable(p_perm text) returns boolean language sql immutable set search_path = '' as $$
  select p_perm ~ '^[a-z_]+:[a-z_.]+$' and not (p_perm = any (array['console:roles.manage', 'invites:manage', 'staff:manage', 'finance:journal_reverse', 'finance:period_close', 'finance:budget_approve', 'procurement:payment_release',
    'procurement:po_approve', 'payments:refund_approve', 'promotion:execute', 'exams:publish', 'certificates:approve', 'ai:governance', 'billing:read', 'billing:manage', 'comms:emergency_approve', 'documents:audit',
    'campus_ops:approve', 'hr:approve', 'campus_life:approve', 'console:dpdp.breach', 'payroll:manage'])) and p_perm not like 'iam:%'
$$;

create function private.iam_policy_row(p_tenant uuid) returns public.iam_policy language sql stable security definer set search_path = '' as $$
  select coalesce((select p from public.iam_policy p where p.tenant_id = p_tenant), row(p_tenant, '{}'::text[], 90, 30, 180, 0, null, now())::public.iam_policy)
$$;

-- Everything one membership shows in a directory or a detail view.
create function private.iam_member_item(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('membership_id', m.id, 'user_id', m.user_id, 'role', m.role::text, 'designation', m.designation, 'status', m.status::text, 'created_at', m.created_at,
    'terminated', st.terminated_at is not null, 'status_reason', st.status_reason, 'status_changed_at', st.status_changed_at, 'last_active_at', st.last_active_at,
    'school_wide', exists (select 1 from public.membership_scopes s where s.membership_id = m.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*'),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('campus_id', c.id, 'code', c.code, 'name', c.name, 'designation', s.designation) order by c.code)
                            from public.membership_scopes s join public.campuses c on c.id = s.ref_id and c.tenant_id = s.tenant_id where s.membership_id = m.id and s.kind = 'campus' and s.ref_id is not null), '[]'::jsonb),
    'extra_roles', coalesce((select jsonb_agg(jsonb_build_object('role', e.role, 'ends_at', e.ends_at) order by e.role) from public.iam_extra_roles e
                              where e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now())), '[]'::jsonb),
    'person', coalesce((select jsonb_build_object('type', 'staff', 'id', sp.id, 'name', sp.full_name) from public.staff_profiles sp where sp.tenant_id = m.tenant_id and sp.user_id = m.user_id limit 1),
                       (select jsonb_build_object('type', 'guardian', 'id', g.id, 'name', g.full_name) from public.guardians g where g.tenant_id = m.tenant_id and g.user_id = m.user_id limit 1),
                       (select jsonb_build_object('type', 'student', 'id', s2.id, 'name', s2.full_name) from public.students s2 where s2.tenant_id = m.tenant_id and s2.user_id = m.user_id limit 1)))
    from public.tenant_memberships m left join public.iam_member_state st on st.tenant_id = m.tenant_id and st.membership_id = m.id where m.id = p_id
$$;

-- Extra roles and temporary grants count as RLS membership too, for the helpers every policy uses. Only the low-privilege family roles can be extra roles.
create or replace function private.is_tenant_member(p_tenant_id uuid, p_roles public.membership_role[] default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
      and (p_roles is null or m.role = any (p_roles)
           or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles::text[])))
  );
$$;
create or replace function private.member_role_in(p_tenant_id uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
      and (m.role::text = any (p_roles)
           or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles)))
  );
$$;

-- ===========================================================================
-- 4. Invitations: campus scope, rank rules, and no way back in for a suspended or terminated person
-- ===========================================================================
create function public.iam_invite_create_v1(p_tenant_id uuid, p_actor_id uuid, p_email text, p_phone text, p_role text, p_target_type text, p_target_id uuid, p_token_hash text, p_expires_at timestamptz, p_campus_ids uuid[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v jsonb; r jsonb; c uuid; v_mode text;
begin
  if p_role not in ('principal', 'admin_staff', 'accountant', 'teacher', 'parent', 'student') then raise exception 'role % cannot be invited', p_role using errcode = '22023'; end if;
  if private.iam_rank(p_role) >= private.iam_rank(a.role::text) then raise exception 'you cannot invite someone to a role at or above your own' using errcode = '42501'; end if;
  if p_expires_at > now() + interval '30 days' then raise exception 'an invitation can last at most 30 days' using errcode = '22023'; end if;
  v := private.campus_scope_state(p_tenant_id, p_actor_id); v_mode := v->>'mode';
  if v_mode not in ('school_wide', 'scoped') then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(cardinality(p_campus_ids), 0) > 0 and p_role in ('parent', 'student') then raise exception 'campus scope is for staff' using errcode = '22023'; end if;
  if v_mode = 'scoped' and p_role not in ('parent', 'student') and coalesce(cardinality(p_campus_ids), 0) = 0 then raise exception 'choose the campus this person will work at' using errcode = '22023'; end if;
  if coalesce(cardinality(p_campus_ids), 0) > 0 then
    foreach c in array p_campus_ids loop
      if not exists (select 1 from public.campuses x where x.tenant_id = p_tenant_id and x.id = c and x.status <> 'closed') then raise exception 'campus not found' using errcode = 'P0404'; end if;
      if v_mode = 'scoped' and not private.campus_allows_user(p_tenant_id, p_actor_id, c) then raise exception 'campus not found' using errcode = 'P0404'; end if;
    end loop;
  end if;
  r := public.create_tenant_invitation(p_tenant_id, p_actor_id, p_email, p_phone, p_role, p_target_type, p_target_id, p_token_hash, p_expires_at);
  if coalesce(cardinality(p_campus_ids), 0) > 0 then
    insert into public.iam_invite_campuses (tenant_id, invitation_id, campus_id) select p_tenant_id, (r->>'id')::uuid, x from unnest(p_campus_ids) x on conflict do nothing;
  end if;
  perform private.iam_event(p_tenant_id, p_actor_id, 'invite', 'invite.created', null, null, null, null, jsonb_build_object('role', p_role, 'campus_ids', to_jsonb(coalesce(p_campus_ids, '{}'::uuid[]))), jsonb_build_object('invitation_id', r->>'id'));
  return r || jsonb_build_object('campus_ids', to_jsonb(coalesce(p_campus_ids, '{}'::uuid[])));
end $$;

create or replace function public.accept_tenant_invitation(p_token_hash text, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare inv public.tenant_invitations%rowtype; v_existing text; v_status text; v_n integer; v_mid uuid;
begin
  select * into inv from public.tenant_invitations where token_hash = p_token_hash for update;
  if not found then raise exception 'invitation not found' using errcode = 'P0404'; end if;
  if inv.status = 'accepted' then raise exception 'invitation already used' using errcode = 'P0409'; end if;
  if inv.status = 'revoked'  then raise exception 'invitation revoked' using errcode = 'P0410'; end if;
  if inv.status = 'expired' or inv.expires_at <= now() then raise exception 'invitation expired' using errcode = 'P0411'; end if;

  select m.role::text, m.status::text into v_existing, v_status from public.tenant_memberships m where m.tenant_id = inv.tenant_id and m.user_id = p_user_id for update;
  if v_existing is not null and v_existing <> inv.role::text then raise exception 'user already has a different role in this school' using errcode = 'P0409'; end if;
  -- an invitation never lifts a suspension or a termination: an administrator has to do that, and it is recorded
  if v_status = 'suspended' then raise exception 'this account is suspended in this school; ask an administrator' using errcode = 'P0409'; end if;

  if inv.target_entity_type = 'staff' then
    update public.staff_profiles set user_id = p_user_id, updated_at = now() where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  elsif inv.target_entity_type = 'guardian' then
    update public.guardians set user_id = p_user_id, updated_at = now() where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  elsif inv.target_entity_type = 'student' then
    update public.students set user_id = p_user_id, updated_at = now() where id = inv.target_entity_id and tenant_id = inv.tenant_id and (user_id is null or user_id = p_user_id);
    get diagnostics v_n = row_count;
  else v_n := 1; end if;
  if v_n = 0 then raise exception 'invitation target is missing or already linked to another login' using errcode = 'P0404'; end if;

  perform set_config('iam.actor', coalesce(inv.invited_by::text, ''), true);
  insert into public.tenant_memberships (tenant_id, user_id, role, status) values (inv.tenant_id, p_user_id, inv.role, 'active')
  on conflict (tenant_id, user_id) do update set status = case when public.tenant_memberships.status = 'invited' then 'active'::public.membership_status else public.tenant_memberships.status end
  returning id into v_mid;
  insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, created_by)
  select inv.tenant_id, v_mid, 'campus', ic.campus_id, inv.invited_by from public.iam_invite_campuses ic
    join public.campuses c on c.id = ic.campus_id and c.tenant_id = inv.tenant_id and c.status <> 'closed' where ic.invitation_id = inv.id and ic.tenant_id = inv.tenant_id
  on conflict do nothing;
  update public.tenant_invitations set status = 'accepted', accepted_at = now() where id = inv.id;

  perform private.audit(inv.tenant_id, 'invite.accepted', 'tenant_invitation', inv.id::text,
    jsonb_build_object('role', inv.role::text, 'target_entity_type', inv.target_entity_type, 'target_entity_id', inv.target_entity_id), p_user_id, inv.role::text);
  perform private.iam_event(inv.tenant_id, p_user_id, 'invite', 'invite.accepted', p_user_id, v_mid, null, null, jsonb_build_object('role', inv.role::text), jsonb_build_object('invitation_id', inv.id));
  perform public.emit_domain_event(inv.tenant_id, 'invite.accepted', jsonb_build_object('invitation_id', inv.id, 'user_id', p_user_id, 'role', inv.role::text), 'invite.accepted:' || inv.id::text);
  return jsonb_build_object('tenant_id', inv.tenant_id, 'role', inv.role::text, 'target_entity_type', inv.target_entity_type, 'target_entity_id', inv.target_entity_id);
end $$;

-- ===========================================================================
-- 5. Directory
-- ===========================================================================
create function public.iam_member_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce((p->>'limit')::integer, 50), 1), 200); v_off integer := greatest(coalesce((p->>'offset')::integer, 0), 0); v_total bigint; v_items jsonb; v_days integer := nullif(p->>'inactive_days', '')::integer;
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(max(f.total), 0), coalesce(jsonb_agg(private.iam_member_item(f.id) order by f.created_at desc, f.id), '[]'::jsonb) into v_total, v_items from (
    select m.id, m.created_at, count(*) over () as total
      from public.tenant_memberships m left join public.iam_member_state st on st.tenant_id = m.tenant_id and st.membership_id = m.id
     where m.tenant_id = p_tenant_id and private.iam_covers(p_tenant_id, p_actor_id, m.id)
       and (nullif(p->>'role', '') is null or m.role::text = p->>'role') and (nullif(p->>'status', '') is null or m.status::text = p->>'status')
       and (nullif(p->>'campus_id', '') is null or exists (select 1 from public.membership_scopes s where s.membership_id = m.id and s.kind = 'campus' and s.ref_id = (p->>'campus_id')::uuid))
       and (v_days is null or (m.status = 'active' and coalesce(st.last_active_at, m.created_at) < now() - make_interval(days => v_days)))
       and (nullif(p->>'q', '') is null or exists (select 1 from public.staff_profiles sp where sp.tenant_id = m.tenant_id and sp.user_id = m.user_id and sp.full_name ilike '%' || (p->>'q') || '%')
            or exists (select 1 from public.guardians g where g.tenant_id = m.tenant_id and g.user_id = m.user_id and g.full_name ilike '%' || (p->>'q') || '%')
            or exists (select 1 from public.students s2 where s2.tenant_id = m.tenant_id and s2.user_id = m.user_id and s2.full_name ilike '%' || (p->>'q') || '%'))
     order by m.created_at desc, m.id limit v_lim offset v_off) f;
  return jsonb_build_object('total', v_total, 'items', v_items);
end $$;

create function public.iam_member_get_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.id = p_membership_id;
  if not found or not private.iam_covers(p_tenant_id, p_actor_id, m.id) then raise exception 'member not found' using errcode = 'P0404'; end if;
  return private.iam_member_item(m.id) || jsonb_build_object(
    'grants', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'permission', g.permission, 'expires_at', g.expires_at, 'reason', g.reason, 'revoked_at', g.revoked_at) order by g.created_at desc)
                          from public.iam_access_grants g where g.tenant_id = p_tenant_id and g.membership_id = m.id and (g.revoked_at is null and g.expires_at > now())), '[]'::jsonb),
    'pending_requests', (select count(*) from public.iam_access_requests r where r.tenant_id = p_tenant_id and r.subject_membership_id = m.id and r.status = 'pending' and r.expires_at > now()),
    'history', coalesce((select jsonb_agg(jsonb_build_object('at', e.occurred_at, 'category', e.category, 'action', e.action, 'actor_user_id', e.actor_user_id, 'actor_role', e.actor_role, 'before', e.before, 'after', e.after, 'meta', e.meta) order by e.occurred_at desc)
                           from (select * from public.iam_events x where x.tenant_id = p_tenant_id and x.target_membership_id = m.id order by x.occurred_at desc limit 50) e), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 6. Lifecycle: suspend, reactivate, terminate, reinstate
-- ===========================================================================
create function public.iam_member_status_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_action text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id);
        v_reason text := private.iam_reason(p_reason); st public.iam_member_state; v_new text;
begin
  if p_action not in ('suspend', 'reactivate', 'terminate', 'reinstate') then raise exception 'action must be suspend, reactivate, terminate or reinstate' using errcode = '22023'; end if;
  insert into public.iam_member_state (tenant_id, membership_id) values (p_tenant_id, t.id) on conflict do nothing;
  select * into st from public.iam_member_state where tenant_id = p_tenant_id and membership_id = t.id for update;
  if p_action in ('suspend', 'terminate') and private.iam_rank(t.role::text) >= 80 and t.status = 'active'
     and (select count(*) from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.status = 'active' and private.iam_rank(x.role::text) >= 80 and x.id <> t.id) = 0 then
    raise exception 'a school must keep at least one active administrator' using errcode = 'P0409';
  end if;
  if p_action = 'suspend' then
    if t.status <> 'active' then raise exception 'only an active member can be suspended' using errcode = 'P0409'; end if;
    v_new := 'suspended';
  elsif p_action = 'reactivate' then
    if t.status <> 'suspended' or st.terminated_at is not null then raise exception 'only a suspended member can be reactivated; a terminated one must be reinstated' using errcode = 'P0409'; end if;
    v_new := 'active';
  elsif p_action = 'terminate' then
    if st.terminated_at is not null then raise exception 'already terminated' using errcode = 'P0409'; end if;
    v_new := 'suspended';
  else
    if st.terminated_at is null then raise exception 'only a terminated member can be reinstated' using errcode = 'P0409'; end if;
    v_new := 'active';
  end if;
  update public.tenant_memberships set status = v_new::public.membership_status where id = t.id;
  update public.iam_member_state set status_reason = v_reason, status_changed_at = now(), status_changed_by = p_actor_id,
         terminated_at = case p_action when 'terminate' then now() when 'reinstate' then null else terminated_at end, terminated_by = case p_action when 'terminate' then p_actor_id when 'reinstate' then null else terminated_by end
   where tenant_id = p_tenant_id and membership_id = t.id;
  if p_action = 'terminate' then
    update public.iam_extra_roles set revoked_at = now(), revoked_by = p_actor_id where tenant_id = p_tenant_id and membership_id = t.id and revoked_at is null;
    update public.iam_access_grants set revoked_at = now(), revoked_by = p_actor_id where tenant_id = p_tenant_id and membership_id = t.id and revoked_at is null;
    update public.iam_access_requests set status = 'cancelled' where tenant_id = p_tenant_id and subject_membership_id = t.id and status = 'pending';
  end if;
  perform private.iam_event(p_tenant_id, p_actor_id, 'membership', 'membership.' || p_action, t.user_id, t.id, null, null, null, jsonb_build_object('reason', v_reason));
  perform public.emit_domain_event(p_tenant_id, 'iam.membership_' || p_action, jsonb_build_object('membership_id', t.id, 'user_id', t.user_id, 'role', t.role::text), 'iam:' || p_action || ':' || t.id::text || ':' || gen_random_uuid()::text);
  return private.iam_member_item(t.id);
end $$;

-- ===========================================================================
-- 7. Role change and extra roles
-- ===========================================================================
create function public.iam_role_set_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_role text, p_designation text, p_reason text, p_expected_role text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id);
        v_reason text := private.iam_reason(p_reason); v_staff text[] := array['principal', 'admin_staff', 'accountant', 'teacher']; v_fam text[] := array['parent', 'student'];
begin
  if p_role not in ('principal', 'admin_staff', 'accountant', 'teacher', 'parent', 'student') then raise exception 'that role cannot be assigned here' using errcode = '22023'; end if;
  if p_designation is not null and p_designation !~ '^[a-z][a-z_]{1,39}$' then raise exception 'invalid designation' using errcode = '22023'; end if;
  if t.status <> 'active' then raise exception 'only an active member can change role' using errcode = 'P0409'; end if;
  if p_expected_role is not null and p_expected_role <> t.role::text then raise exception 'the role changed meanwhile; reload' using errcode = 'P0409'; end if;
  -- a person is either school staff or a parent or student in a school; moving between the two is a different relationship, not a promotion
  if (t.role::text = any (v_staff)) <> (p_role = any (v_staff)) then raise exception 'staff and family roles cannot be swapped; use an additional role or invite the person again' using errcode = '22023'; end if;
  if private.iam_rank(p_role) >= private.iam_rank(a.role::text) then raise exception 'you cannot assign a role at or above your own' using errcode = '42501'; end if;
  if p_role = t.role::text and p_designation is not distinct from t.designation then return private.iam_member_item(t.id); end if;
  if private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' = 'scoped' and private.iam_rank(p_role) >= 80 then raise exception 'a campus-scoped administrator cannot assign administrator roles' using errcode = '42501'; end if;
  if private.iam_rank(t.role::text) >= 80 and p_role <> t.role::text
     and (select count(*) from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.status = 'active' and private.iam_rank(x.role::text) >= 80 and x.id <> t.id) = 0 then
    raise exception 'a school must keep at least one active administrator' using errcode = 'P0409';
  end if;
  update public.tenant_memberships set role = p_role::public.membership_role, designation = p_designation where id = t.id;
  -- an extra role that now equals the main role is redundant
  update public.iam_extra_roles set revoked_at = now(), revoked_by = p_actor_id where tenant_id = p_tenant_id and membership_id = t.id and role = p_role and revoked_at is null;
  return private.iam_member_item(t.id);
end $$;

create function public.iam_extra_role_add_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_role text, p_ends_at timestamptz, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id); v_reason text := private.iam_reason(p_reason);
begin
  if p_role not in ('teacher', 'parent', 'student') then raise exception 'only teacher, parent and student can be added as an extra role' using errcode = '22023'; end if;
  if t.status <> 'active' then raise exception 'only an active member can get an extra role' using errcode = 'P0409'; end if;
  if t.role::text = p_role then raise exception 'the person already has this as their main role' using errcode = 'P0409'; end if;
  if p_ends_at is not null and (p_ends_at <= now() or p_ends_at > now() + interval '365 days') then raise exception 'the end date must be within a year' using errcode = '22023'; end if;
  begin
    insert into public.iam_extra_roles (tenant_id, membership_id, role, ends_at, reason, granted_by) values (p_tenant_id, t.id, p_role, p_ends_at, v_reason, p_actor_id);
  exception when unique_violation then raise exception 'the person already has this extra role' using errcode = 'P0409'; end;
  perform private.iam_event(p_tenant_id, p_actor_id, 'role', 'role.extra_added', t.user_id, t.id, null, null, jsonb_build_object('role', p_role, 'ends_at', p_ends_at), jsonb_build_object('reason', v_reason));
  return private.iam_member_item(t.id);
end $$;

create function public.iam_extra_role_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_role text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id); v_reason text := private.iam_reason(p_reason); v_n integer;
begin
  update public.iam_extra_roles set revoked_at = now(), revoked_by = p_actor_id where tenant_id = p_tenant_id and membership_id = t.id and role = p_role and revoked_at is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'extra role not found' using errcode = 'P0404'; end if;
  perform private.iam_event(p_tenant_id, p_actor_id, 'role', 'role.extra_removed', t.user_id, t.id, null, jsonb_build_object('role', p_role), null, jsonb_build_object('reason', v_reason));
  return private.iam_member_item(t.id);
end $$;

-- ===========================================================================
-- 8. Campus scope: M28 owns the rules (who may, and that the last campus cannot widen access); this adds the actor rules and the event
-- ===========================================================================
create function public.iam_scope_set_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_campus_id uuid, p_designation text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id); v_reason text := private.iam_reason(p_reason);
begin
  perform public.campus_scope_set_v1(p_tenant_id, p_actor_id, t.id, p_campus_id, p_designation);
  perform private.iam_event(p_tenant_id, p_actor_id, 'scope', 'scope.set', t.user_id, t.id, p_campus_id, null, jsonb_build_object('campus_id', p_campus_id, 'school_wide', p_campus_id is null, 'designation', p_designation), jsonb_build_object('reason', v_reason));
  return private.iam_member_item(t.id);
end $$;

create function public.iam_scope_clear_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_campus_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id); v_reason text := private.iam_reason(p_reason);
begin
  perform public.campus_scope_clear_v1(p_tenant_id, p_actor_id, t.id, p_campus_id);
  perform private.iam_event(p_tenant_id, p_actor_id, 'scope', 'scope.cleared', t.user_id, t.id, p_campus_id, jsonb_build_object('campus_id', p_campus_id), null, jsonb_build_object('reason', v_reason));
  return private.iam_member_item(t.id);
end $$;

-- ===========================================================================
-- 9. Temporary grants
-- ===========================================================================
create function private.iam_grant_make(p_tenant uuid, p_actor uuid, p_membership uuid, p_permission text, p_days integer, p_reason text, p_request uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_max integer := (private.iam_policy_row(p_tenant)).max_grant_days; v_id uuid;
begin
  if not private.iam_grantable(p_permission) then raise exception 'this permission cannot be lent out' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > v_max then raise exception 'a grant can last 1 to % days at this school', v_max using errcode = '22023'; end if;
  insert into public.iam_access_grants (tenant_id, membership_id, permission, reason, expires_at, granted_by, request_id) values (p_tenant, p_membership, p_permission, btrim(p_reason), now() + make_interval(days => p_days), p_actor, p_request) returning id into v_id;
  return v_id;
end $$;

create function public.iam_grant_create_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid, p_permission text, p_days integer, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); t public.tenant_memberships := private.iam_target(p_tenant_id, p_actor_id, p_membership_id); v_reason text := private.iam_reason(p_reason); v_id uuid;
begin
  if t.status <> 'active' then raise exception 'only an active member can get a grant' using errcode = 'P0409'; end if;
  v_id := private.iam_grant_make(p_tenant_id, p_actor_id, t.id, p_permission, p_days, v_reason, null);
  perform private.iam_event(p_tenant_id, p_actor_id, 'grant', 'grant.created', t.user_id, t.id, null, null, jsonb_build_object('permission', p_permission, 'days', p_days), jsonb_build_object('reason', v_reason, 'grant_id', v_id));
  return (select to_jsonb(g) from public.iam_access_grants g where g.id = v_id);
end $$;

create function public.iam_grant_revoke_v1(p_tenant_id uuid, p_actor_id uuid, p_grant_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); g public.iam_access_grants; v_reason text := private.iam_reason(p_reason); t public.tenant_memberships;
begin
  select * into g from public.iam_access_grants x where x.tenant_id = p_tenant_id and x.id = p_grant_id for update;
  if not found then raise exception 'grant not found' using errcode = 'P0404'; end if;
  select * into t from public.tenant_memberships where id = g.membership_id;
  if not private.iam_covers(p_tenant_id, p_actor_id, t.id) then raise exception 'grant not found' using errcode = 'P0404'; end if;
  if g.revoked_at is not null then raise exception 'already revoked' using errcode = 'P0409'; end if;
  update public.iam_access_grants set revoked_at = now(), revoked_by = p_actor_id where id = g.id;
  perform private.iam_event(p_tenant_id, p_actor_id, 'grant', 'grant.revoked', t.user_id, t.id, null, jsonb_build_object('permission', g.permission), null, jsonb_build_object('reason', v_reason, 'grant_id', g.id));
  return (select to_jsonb(x) from public.iam_access_grants x where x.id = g.id);
end $$;

create function public.iam_grant_list_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'membership_id', g.membership_id, 'user_id', m.user_id, 'permission', g.permission, 'reason', g.reason, 'expires_at', g.expires_at, 'created_at', g.created_at, 'granted_by', g.granted_by,
        'revoked_at', g.revoked_at, 'active', g.revoked_at is null and g.expires_at > now()) order by g.created_at desc)
     from public.iam_access_grants g join public.tenant_memberships m on m.id = g.membership_id
    where g.tenant_id = p_tenant_id and (p_membership_id is null or g.membership_id = p_membership_id) and private.iam_covers(p_tenant_id, p_actor_id, m.id)), '[]'::jsonb);
end $$;

-- ===========================================================================
-- 10. Access requests with separation of duties
-- ===========================================================================
create function public.iam_request_create_v1(p_tenant_id uuid, p_actor_id uuid, p_kind text, p_payload jsonb, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare m public.tenant_memberships; v_id uuid; v_mode text; v_role text; v_days integer;
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if (select count(*) from public.iam_access_requests r where r.tenant_id = p_tenant_id and r.requester_user_id = p_actor_id and r.status = 'pending' and r.expires_at > now()) >= 5 then raise exception 'too many open requests' using errcode = 'P0414'; end if;
  if p_kind = 'extra_role' then
    v_role := p_payload->>'role';
    if v_role not in ('teacher', 'parent', 'student') or v_role = m.role::text then raise exception 'choose teacher, parent or student, other than your main role' using errcode = '22023'; end if;
    p_payload := jsonb_build_object('role', v_role);
  elsif p_kind = 'campus_scope' then
    if m.role::text in ('parent', 'student') then raise exception 'campus scope is for staff' using errcode = '22023'; end if;
    v_mode := private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode';
    if v_mode not in ('scoped', 'none') then raise exception 'you already have access to every campus' using errcode = '22023'; end if;
    if not exists (select 1 from public.campuses c where c.tenant_id = p_tenant_id and c.id = nullif(p_payload->>'campus_id', '')::uuid and c.status <> 'closed') then raise exception 'campus not found' using errcode = 'P0404'; end if;
    p_payload := jsonb_build_object('campus_id', p_payload->>'campus_id');
  elsif p_kind = 'permission' then
    if not private.iam_grantable(coalesce(p_payload->>'permission', '')) then raise exception 'this permission cannot be requested' using errcode = '22023'; end if;
    v_days := coalesce((p_payload->>'days')::integer, 7);
    if v_days < 1 or v_days > (private.iam_policy_row(p_tenant_id)).max_grant_days then raise exception 'choose a period within the school limit' using errcode = '22023'; end if;
    p_payload := jsonb_build_object('permission', p_payload->>'permission', 'days', v_days);
  else raise exception 'kind must be extra_role, campus_scope or permission' using errcode = '22023'; end if;
  begin
    insert into public.iam_access_requests (tenant_id, subject_membership_id, requester_user_id, kind, payload, reason) values (p_tenant_id, m.id, p_actor_id, p_kind, p_payload, btrim(p_reason)) returning id into v_id;
  exception when unique_violation then raise exception 'you already have this request open' using errcode = 'P0409'; end;
  perform private.iam_event(p_tenant_id, p_actor_id, 'request', 'request.created', p_actor_id, m.id, nullif(p_payload->>'campus_id', '')::uuid, null, jsonb_build_object('kind', p_kind, 'payload', p_payload), jsonb_build_object('request_id', v_id));
  return (select to_jsonb(r) from public.iam_access_requests r where r.id = v_id);
end $$;

create function public.iam_request_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships; v_admin boolean; v_mine boolean := coalesce((p->>'mine')::boolean, false);
begin
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active';
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  v_admin := m.role::text in ('super_admin', 'principal') and m.designation is null and not v_mine;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'payload', r.payload, 'reason', r.reason, 'requester_user_id', r.requester_user_id, 'subject_membership_id', r.subject_membership_id,
        'status', case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end, 'created_at', r.created_at, 'expires_at', r.expires_at, 'decided_by', r.decided_by, 'decided_at', r.decided_at, 'decision_note', r.decision_note,
        'person', private.iam_member_item(r.subject_membership_id)->'person', 'role', private.iam_member_item(r.subject_membership_id)->'role') order by r.created_at desc)
      from (select * from public.iam_access_requests x where x.tenant_id = p_tenant_id and (nullif(p->>'status', '') is null or x.status = p->>'status')
              and ((v_admin and private.iam_covers(p_tenant_id, p_actor_id, x.subject_membership_id)) or x.requester_user_id = p_actor_id) order by x.created_at desc limit 200) r), '[]'::jsonb);
end $$;

create function public.iam_request_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.iam_access_requests;
begin
  select * into r from public.iam_access_requests x where x.tenant_id = p_tenant_id and x.id = p_request_id and x.requester_user_id = p_actor_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'the request is no longer open' using errcode = 'P0409'; end if;
  update public.iam_access_requests set status = 'cancelled' where id = r.id;
  perform private.iam_event(p_tenant_id, p_actor_id, 'request', 'request.cancelled', p_actor_id, r.subject_membership_id, null, null, null, jsonb_build_object('request_id', r.id));
  return (select to_jsonb(x) from public.iam_access_requests x where x.id = r.id);
end $$;

-- The decider is an administrator who is neither the requester nor the person the request is for, outranks the subject, and covers their campuses. Approval applies the change in the same transaction.
create function public.iam_request_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_request_id uuid, p_approve boolean, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); r public.iam_access_requests; t public.tenant_memberships; v_id uuid;
begin
  select * into r from public.iam_access_requests x where x.tenant_id = p_tenant_id and x.id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'the request is no longer open' using errcode = 'P0409'; end if;
  t := private.iam_target(p_tenant_id, p_actor_id, r.subject_membership_id);
  if r.requester_user_id = p_actor_id or t.user_id = p_actor_id then raise exception 'you cannot decide your own request' using errcode = '42501'; end if;
  if r.expires_at <= now() then
    update public.iam_access_requests set status = 'expired' where id = r.id;
    return (select to_jsonb(x) from public.iam_access_requests x where x.id = r.id);
  end if;
  if p_approve then
    if t.status <> 'active' then raise exception 'the person is no longer active' using errcode = 'P0409'; end if;
    if r.kind = 'extra_role' then
      if t.role::text = r.payload->>'role' then raise exception 'the person already has this as their main role' using errcode = 'P0409'; end if;
      insert into public.iam_extra_roles (tenant_id, membership_id, role, reason, granted_by) values (p_tenant_id, t.id, r.payload->>'role', 'approved request', p_actor_id) on conflict do nothing;
    elsif r.kind = 'campus_scope' then
      perform public.campus_scope_set_v1(p_tenant_id, p_actor_id, t.id, (r.payload->>'campus_id')::uuid, null);
    else
      v_id := private.iam_grant_make(p_tenant_id, p_actor_id, t.id, r.payload->>'permission', (r.payload->>'days')::integer, r.reason, r.id);
    end if;
  end if;
  update public.iam_access_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor_id, decided_at = now(), decision_note = left(btrim(coalesce(p_note, '')), 300) where id = r.id;
  perform private.iam_event(p_tenant_id, p_actor_id, 'request', case when p_approve then 'request.approved' else 'request.rejected' end, t.user_id, t.id, nullif(r.payload->>'campus_id', '')::uuid, null, jsonb_build_object('kind', r.kind, 'payload', r.payload), jsonb_build_object('request_id', r.id, 'note', left(btrim(coalesce(p_note, '')), 300)));
  perform private.notify(p_tenant_id, r.requester_user_id, 'system', 'Your access request was ' || case when p_approve then 'approved' else 'declined' end, 'Open your account to see what changed.', '/account/access');
  return (select to_jsonb(x) from public.iam_access_requests x where x.id = r.id);
end $$;

-- ===========================================================================
-- 11. Policy, reviews, inactive accounts, activity
-- ===========================================================================
create function public.iam_policy_get_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'trustee') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return to_jsonb(private.iam_policy_row(p_tenant_id));
end $$;

create function public.iam_policy_set_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb, p_expected_version integer default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); cur public.iam_policy; v_roles text[]; v_new public.iam_policy;
begin
  insert into public.iam_policy (tenant_id) values (p_tenant_id) on conflict do nothing;
  select * into cur from public.iam_policy where tenant_id = p_tenant_id for update;
  if p_expected_version is not null and p_expected_version <> cur.version then raise exception 'the policy changed meanwhile; reload' using errcode = 'P0409'; end if;
  v_roles := case when p ? 'mfa_required_roles' then array(select jsonb_array_elements_text(p->'mfa_required_roles')) else cur.mfa_required_roles end;
  if exists (select 1 from unnest(v_roles) x where x not in ('super_admin', 'principal', 'trustee', 'admin_staff', 'accountant', 'teacher', 'parent', 'student')) then raise exception 'unknown role in mfa_required_roles' using errcode = '22023'; end if;
  begin
    update public.iam_policy set mfa_required_roles = v_roles, inactive_days = coalesce((p->>'inactive_days')::integer, inactive_days), max_grant_days = coalesce((p->>'max_grant_days')::integer, max_grant_days),
           review_interval_days = coalesce((p->>'review_interval_days')::integer, review_interval_days), version = version + 1, updated_by = p_actor_id, updated_at = now()
     where tenant_id = p_tenant_id returning * into v_new;
  exception when check_violation then raise exception 'a policy value is out of range' using errcode = '22023'; end;
  perform private.iam_event(p_tenant_id, p_actor_id, 'policy', 'policy.changed', null, null, null, to_jsonb(cur), to_jsonb(v_new));
  return to_jsonb(v_new);
end $$;

create function public.iam_review_start_v1(p_tenant_id uuid, p_actor_id uuid, p_title text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); v_days integer := (private.iam_policy_row(p_tenant_id)).inactive_days; v_id uuid;
begin
  if exists (select 1 from public.iam_reviews r where r.tenant_id = p_tenant_id and r.status = 'open') then raise exception 'finish the open review first' using errcode = 'P0409'; end if;
  insert into public.iam_reviews (tenant_id, title, inactive_days, created_by) values (p_tenant_id, p_title, v_days, p_actor_id) returning id into v_id;
  insert into public.iam_review_items (tenant_id, review_id, membership_id, snapshot)
  select p_tenant_id, v_id, m.id, private.iam_member_item(m.id) || jsonb_build_object('inactive', coalesce(st.last_active_at, m.created_at) < now() - make_interval(days => v_days))
    from public.tenant_memberships m left join public.iam_member_state st on st.tenant_id = m.tenant_id and st.membership_id = m.id
   where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee', 'teacher') and m.user_id <> p_actor_id and private.iam_covers(p_tenant_id, p_actor_id, m.id);
  perform private.iam_event(p_tenant_id, p_actor_id, 'review', 'review.started', null, null, null, null, null, jsonb_build_object('review_id', v_id));
  return public.iam_review_get_v1(p_tenant_id, p_actor_id, v_id);
end $$;

create function public.iam_review_get_v1(p_tenant_id uuid, p_actor_id uuid, p_review_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.iam_reviews r where r.tenant_id = p_tenant_id and r.id = p_review_id) then raise exception 'review not found' using errcode = 'P0404'; end if;
  return (select to_jsonb(r) || jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'membership_id', i.membership_id, 'snapshot', i.snapshot, 'decision', i.decision, 'note', i.note, 'decided_at', i.decided_at)
            order by (i.snapshot->>'inactive') desc, i.snapshot->>'role') from public.iam_review_items i where i.review_id = r.id and private.iam_covers(p_tenant_id, p_actor_id, i.membership_id)), '[]'::jsonb))
    from public.iam_reviews r where r.id = p_review_id);
end $$;

create function public.iam_review_list_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('items', (select count(*) from public.iam_review_items i where i.review_id = r.id), 'decided', (select count(*) from public.iam_review_items i where i.review_id = r.id and i.decision is not null)) order by r.created_at desc)
    from public.iam_reviews r where r.tenant_id = p_tenant_id), '[]'::jsonb);
end $$;

create function public.iam_review_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_item_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); i public.iam_review_items; rv public.iam_reviews; t public.tenant_memberships;
begin
  if p_decision not in ('keep', 'suspend') then raise exception 'decision must be keep or suspend' using errcode = '22023'; end if;
  select * into i from public.iam_review_items x where x.tenant_id = p_tenant_id and x.id = p_item_id for update;
  if not found then raise exception 'item not found' using errcode = 'P0404'; end if;
  select * into rv from public.iam_reviews where id = i.review_id;
  if rv.status <> 'open' then raise exception 'the review is closed' using errcode = 'P0409'; end if;
  if i.decision is not null then raise exception 'already decided' using errcode = 'P0409'; end if;
  select * into t from public.tenant_memberships where id = i.membership_id;
  if t.user_id = p_actor_id then raise exception 'you cannot review your own access' using errcode = '42501'; end if;
  if p_decision = 'suspend' then
    perform public.iam_member_status_v1(p_tenant_id, p_actor_id, i.membership_id, 'suspend', coalesce(nullif(btrim(p_note), ''), 'access review: ' || rv.title));
  else
    perform private.iam_target(p_tenant_id, p_actor_id, i.membership_id);
  end if;
  update public.iam_review_items set decision = p_decision, note = left(btrim(coalesce(p_note, '')), 300), decided_by = p_actor_id, decided_at = now() where id = i.id;
  perform private.iam_event(p_tenant_id, p_actor_id, 'review', 'review.item_decided', t.user_id, t.id, null, null, jsonb_build_object('decision', p_decision), jsonb_build_object('review_id', rv.id));
  return (select to_jsonb(x) from public.iam_review_items x where x.id = i.id);
end $$;

create function public.iam_review_close_v1(p_tenant_id uuid, p_actor_id uuid, p_review_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare a public.tenant_memberships := private.iam_actor(p_tenant_id, p_actor_id, array['super_admin', 'principal']); rv public.iam_reviews;
begin
  select * into rv from public.iam_reviews where tenant_id = p_tenant_id and id = p_review_id for update;
  if not found then raise exception 'review not found' using errcode = 'P0404'; end if;
  if rv.status <> 'open' then raise exception 'already closed' using errcode = 'P0409'; end if;
  if exists (select 1 from public.iam_review_items i where i.review_id = rv.id and i.decision is null) then raise exception 'every person must be decided before the review is closed' using errcode = 'P0409'; end if;
  update public.iam_reviews set status = 'closed', closed_by = p_actor_id, closed_at = now() where id = rv.id;
  perform private.iam_event(p_tenant_id, p_actor_id, 'review', 'review.closed', null, null, null, null, null, jsonb_build_object('review_id', rv.id));
  return (select to_jsonb(x) from public.iam_reviews x where x.id = rv.id);
end $$;

-- Remembers that a person used the school; at most one write an hour per person.
create function public.iam_touch_v1(p_tenant_id uuid, p_user_id uuid) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.iam_member_state (tenant_id, membership_id, last_active_at)
  select m.tenant_id, m.id, now() from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active'
  on conflict (tenant_id, membership_id) do update set last_active_at = now() where public.iam_member_state.last_active_at is null or public.iam_member_state.last_active_at < now() - interval '1 hour'
$$;

create function public.iam_inactive_v1(p_tenant_id uuid, p_actor_id uuid, p_days integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_days integer := coalesce(p_days, (private.iam_policy_row(p_tenant_id)).inactive_days);
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('days', v_days, 'items', coalesce((select jsonb_agg(private.iam_member_item(m.id) order by coalesce(st.last_active_at, m.created_at))
    from public.tenant_memberships m left join public.iam_member_state st on st.tenant_id = m.tenant_id and st.membership_id = m.id
   where m.tenant_id = p_tenant_id and m.status = 'active' and m.role::text not in ('parent', 'student') and coalesce(st.last_active_at, m.created_at) < now() - make_interval(days => v_days) and private.iam_covers(p_tenant_id, p_actor_id, m.id)), '[]'::jsonb));
end $$;

-- ===========================================================================
-- 12. Events, security events, effective access, the person's own view, sweep
-- ===========================================================================
create function public.iam_events_list_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce((p->>'limit')::integer, 100), 1), 500);
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  if private.campus_scope_state(p_tenant_id, p_actor_id)->>'mode' <> 'school_wide' then raise exception 'the full identity log is for school-wide administrators' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.occurred_at, 'category', e.category, 'action', e.action, 'actor_user_id', e.actor_user_id, 'actor_role', e.actor_role, 'target_user_id', e.target_user_id,
        'target_membership_id', e.target_membership_id, 'campus_id', e.campus_id, 'before', e.before, 'after', e.after, 'meta', e.meta) order by e.occurred_at desc, e.id)
    from (select * from public.iam_events x where x.tenant_id = p_tenant_id and (nullif(p->>'category', '') is null or x.category = p->>'category') and (nullif(p->>'action', '') is null or x.action = p->>'action')
             and (nullif(p->>'target_user_id', '') is null or x.target_user_id = (p->>'target_user_id')::uuid) and (nullif(p->>'from', '') is null or x.occurred_at >= (p->>'from')::timestamptz)
             and (nullif(p->>'to', '') is null or x.occurred_at < (p->>'to')::timestamptz) order by x.occurred_at desc, x.id limit v_lim) e), '[]'::jsonb);
end $$;

-- The app records sign-in and access problems it saw (never a credential, token or code). Only these actions, 60 an hour a person.
create function public.iam_security_event_v1(p_tenant_id uuid, p_user_id uuid, p_action text, p_meta jsonb default '{}'::jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_action not in ('security.mfa_required', 'security.access_denied', 'security.suspended_access_attempt', 'security.sign_in_anomaly') then raise exception 'unknown security event' using errcode = '22023'; end if;
  if (select count(*) from public.iam_events e where e.tenant_id = p_tenant_id and e.actor_user_id = p_user_id and e.category = 'security' and e.occurred_at > now() - interval '1 hour') >= 60 then return; end if;
  perform private.iam_event(p_tenant_id, p_user_id, 'security', p_action, p_user_id, null, null, null, null,
    (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(coalesce(p_meta, '{}'::jsonb)) x(k, v) where k in ('permission', 'route', 'reason', 'ip_hash') and jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 120));
end $$;

-- What the middleware needs on a request the main role did not already allow: extra roles, live grants, and whether this person must have MFA.
create function public.iam_access_context_v1(p_tenant_id uuid, p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('role', m.role::text, 'status', m.status::text,
    'extra_roles', coalesce((select jsonb_agg(e.role) from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now())), '[]'::jsonb),
    'grants', coalesce((select jsonb_agg(distinct g.permission) from public.iam_access_grants g where g.tenant_id = m.tenant_id and g.membership_id = m.id and g.revoked_at is null and g.expires_at > now()), '[]'::jsonb),
    'mfa_required', (private.iam_policy_row(m.tenant_id)).mfa_required_roles && (array[m.role::text] || coalesce((select array_agg(e.role) from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now())), '{}'::text[])))
    from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active'
$$;

create function public.iam_me_v1(p_tenant_id uuid, p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_ctx jsonb := public.iam_access_context_v1(p_tenant_id, p_user_id);
begin
  return jsonb_build_object('user_id', p_user_id,
    'schools', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', t.id, 'name', t.name, 'role', m.role::text, 'status', m.status::text, 'designation', m.designation) order by t.name)
                          from public.tenant_memberships m join public.tenants t on t.id = m.tenant_id where m.user_id = p_user_id), '[]'::jsonb),
    'current', case when v_ctx is null then null else v_ctx || jsonb_build_object('designation', (select m.designation from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id),
        'campus_scope', private.campus_scope_state(p_tenant_id, p_user_id),
        'pending_requests', (select count(*) from public.iam_access_requests r where r.tenant_id = p_tenant_id and r.requester_user_id = p_user_id and r.status = 'pending' and r.expires_at > now())) end,
    'trusts', coalesce((select jsonb_agg(jsonb_build_object('trust_id', tm.trust_id, 'role', tm.role, 'status', tm.status)) from public.trust_memberships tm where tm.user_id = p_user_id), '[]'::jsonb));
end $$;

create function public.iam_effective_v1(p_tenant_id uuid, p_actor_id uuid, p_membership_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.tenant_memberships;
begin
  if not exists (select 1 from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.user_id = p_actor_id and x.status = 'active' and x.role::text in ('super_admin', 'principal', 'admin_staff') and x.designation is null) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into m from public.tenant_memberships x where x.tenant_id = p_tenant_id and x.id = p_membership_id;
  if not found or not private.iam_covers(p_tenant_id, p_actor_id, m.id) then raise exception 'member not found' using errcode = 'P0404'; end if;
  return public.iam_me_v1(p_tenant_id, m.user_id) || jsonb_build_object('explain', jsonb_build_array(
    'The main role and its designation decide the base permissions.', 'Extra roles add that role''s permissions while they last.', 'Temporary grants add one permission each until they expire or are revoked.',
    'Campus scope (M28) narrows which campuses the data comes from, whatever the permissions.', 'A suspended or terminated membership has no access at all.'));
end $$;

create function public.iam_sweep_v1(p_tenant_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_req integer; v_gr integer; v_er integer;
begin
  update public.iam_access_requests set status = 'expired' where tenant_id = p_tenant_id and status = 'pending' and expires_at <= now();
  get diagnostics v_req = row_count;
  with g as (update public.iam_access_grants set expiry_noted_at = now() where tenant_id = p_tenant_id and revoked_at is null and expires_at <= now() and expiry_noted_at is null returning membership_id, permission)
    insert into public.iam_events (tenant_id, category, action, target_membership_id, target_user_id, meta)
    select p_tenant_id, 'grant', 'grant.expired', g.membership_id, (select m.user_id from public.tenant_memberships m where m.id = g.membership_id), jsonb_build_object('permission', g.permission) from g;
  get diagnostics v_gr = row_count;
  with e as (update public.iam_extra_roles set revoked_at = now() where tenant_id = p_tenant_id and revoked_at is null and ends_at is not null and ends_at <= now() returning membership_id, role)
    insert into public.iam_events (tenant_id, category, action, target_membership_id, target_user_id, meta)
    select p_tenant_id, 'role', 'role.extra_expired', e.membership_id, (select m.user_id from public.tenant_memberships m where m.id = e.membership_id), jsonb_build_object('role', e.role) from e;
  get diagnostics v_er = row_count;
  return jsonb_build_object('requests_expired', v_req, 'grants_expired', v_gr, 'extra_roles_ended', v_er);
end $$;

-- ===========================================================================
-- 13. Grants: the service role only (the two RLS helpers and accept_tenant_invitation keep the grants they already had)
-- ===========================================================================
revoke all on function private.iam_events_immutable() from public, anon, authenticated;
grant execute on function private.iam_events_immutable() to service_role;
revoke all on function private.iam_events_no_truncate() from public, anon, authenticated;
grant execute on function private.iam_events_no_truncate() to service_role;
revoke all on function private.iam_event(uuid,uuid,text,text,uuid,uuid,uuid,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function private.iam_event(uuid,uuid,text,text,uuid,uuid,uuid,jsonb,jsonb,jsonb) to service_role;
revoke all on function private.iam_membership_audit() from public, anon, authenticated;
grant execute on function private.iam_membership_audit() to service_role;
revoke all on function private.iam_rank(text) from public, anon, authenticated;
grant execute on function private.iam_rank(text) to service_role;
revoke all on function private.iam_actor(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function private.iam_actor(uuid,uuid,text[]) to service_role;
revoke all on function private.iam_covers(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.iam_covers(uuid,uuid,uuid) to service_role;
revoke all on function private.iam_target(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.iam_target(uuid,uuid,uuid) to service_role;
revoke all on function private.iam_reason(text) from public, anon, authenticated;
grant execute on function private.iam_reason(text) to service_role;
revoke all on function private.iam_grantable(text) from public, anon, authenticated;
grant execute on function private.iam_grantable(text) to service_role;
revoke all on function private.iam_policy_row(uuid) from public, anon, authenticated;
grant execute on function private.iam_policy_row(uuid) to service_role;
revoke all on function private.iam_member_item(uuid) from public, anon, authenticated;
grant execute on function private.iam_member_item(uuid) to service_role;
revoke all on function public.iam_invite_create_v1(uuid,uuid,text,text,text,text,uuid,text,timestamptz,uuid[]) from public, anon, authenticated;
grant execute on function public.iam_invite_create_v1(uuid,uuid,text,text,text,text,uuid,text,timestamptz,uuid[]) to service_role;
revoke all on function public.iam_member_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.iam_member_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.iam_member_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_member_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_member_status_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.iam_member_status_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.iam_role_set_v1(uuid,uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.iam_role_set_v1(uuid,uuid,uuid,text,text,text,text) to service_role;
revoke all on function public.iam_extra_role_add_v1(uuid,uuid,uuid,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.iam_extra_role_add_v1(uuid,uuid,uuid,text,timestamptz,text) to service_role;
revoke all on function public.iam_extra_role_remove_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.iam_extra_role_remove_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.iam_scope_set_v1(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.iam_scope_set_v1(uuid,uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.iam_scope_clear_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.iam_scope_clear_v1(uuid,uuid,uuid,uuid,text) to service_role;
revoke all on function private.iam_grant_make(uuid,uuid,uuid,text,integer,text,uuid) from public, anon, authenticated;
grant execute on function private.iam_grant_make(uuid,uuid,uuid,text,integer,text,uuid) to service_role;
revoke all on function public.iam_grant_create_v1(uuid,uuid,uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.iam_grant_create_v1(uuid,uuid,uuid,text,integer,text) to service_role;
revoke all on function public.iam_grant_revoke_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.iam_grant_revoke_v1(uuid,uuid,uuid,text) to service_role;
revoke all on function public.iam_grant_list_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_grant_list_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_request_create_v1(uuid,uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.iam_request_create_v1(uuid,uuid,text,jsonb,text) to service_role;
revoke all on function public.iam_request_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.iam_request_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.iam_request_cancel_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_request_cancel_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_request_decide_v1(uuid,uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.iam_request_decide_v1(uuid,uuid,uuid,boolean,text) to service_role;
revoke all on function public.iam_policy_get_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_policy_get_v1(uuid,uuid) to service_role;
revoke all on function public.iam_policy_set_v1(uuid,uuid,jsonb,integer) from public, anon, authenticated;
grant execute on function public.iam_policy_set_v1(uuid,uuid,jsonb,integer) to service_role;
revoke all on function public.iam_review_start_v1(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.iam_review_start_v1(uuid,uuid,text) to service_role;
revoke all on function public.iam_review_get_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_review_get_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_review_list_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_review_list_v1(uuid,uuid) to service_role;
revoke all on function public.iam_review_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.iam_review_decide_v1(uuid,uuid,uuid,text,text) to service_role;
revoke all on function public.iam_review_close_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_review_close_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_touch_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_touch_v1(uuid,uuid) to service_role;
revoke all on function public.iam_inactive_v1(uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.iam_inactive_v1(uuid,uuid,integer) to service_role;
revoke all on function public.iam_events_list_v1(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.iam_events_list_v1(uuid,uuid,jsonb) to service_role;
revoke all on function public.iam_security_event_v1(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.iam_security_event_v1(uuid,uuid,text,jsonb) to service_role;
revoke all on function public.iam_access_context_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_access_context_v1(uuid,uuid) to service_role;
revoke all on function public.iam_me_v1(uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_me_v1(uuid,uuid) to service_role;
revoke all on function public.iam_effective_v1(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.iam_effective_v1(uuid,uuid,uuid) to service_role;
revoke all on function public.iam_sweep_v1(uuid) from public, anon, authenticated;
grant execute on function public.iam_sweep_v1(uuid) to service_role;
