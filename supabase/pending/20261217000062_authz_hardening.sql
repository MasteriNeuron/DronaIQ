-- DronaIQ 062: hardening of the authorization and governance layer (migration 061). Written after the independent
-- pre-merge audit of PR #47. NOT applied to production: apply it together with, and straight after, 061.
--
-- What it closes (finding ids are those of the audit report):
--   M1  separation of duties now holds on INSERT as well as UPDATE (leave and payroll), validates the approver,
--       and freezes the approver once a decision is made.
--   M3  approval_decide checks the deciding person's authority in the database, not only in the server, and refuses
--       permissions that must never be lent out as temporary access.
--   H2  temporary access can only be school-wide, and a pinned extra role cannot exist, until the school's pages
--       apply scopes. M4 follows from it (a school-wide grant has no scope_ref to validate).
--   M5  an identical pending request cannot be filed twice.
--   M6  the creating person is recorded in the audit trail, and groups, campuses and departments are audited.
--   L5  three missing foreign-key indexes.

-- ───────────────────────────── helper: the authority a person holds in a school ─────────────────────────────

-- True when the person is an active member of the school whose main role, or an active extra role, is one of p_roles.
create function private.holds_role(p_tenant_id uuid, p_user_id uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
     where m.tenant_id = p_tenant_id and m.user_id = p_user_id and m.status = 'active' and m.role::text = any (p_roles)
  ) or exists (
    select 1 from public.membership_roles r
      join public.tenant_memberships m on m.id = r.membership_id and m.tenant_id = r.tenant_id
     where r.tenant_id = p_tenant_id and r.user_id = p_user_id and r.status = 'active'
       and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now()) and m.status = 'active'
       and r.base_role::text = any (p_roles)
  );
$$;
revoke all on function private.holds_role(uuid, uuid, text[]) from public, anon, authenticated;

-- ───────────────────────────── M1: separation of duties on INSERT and UPDATE ─────────────────────────────

drop trigger sod_leave_review on public.staff_leave_requests;
drop function private.sod_leave_review();
create function private.sod_leave_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare decided boolean := new.status in ('approved', 'rejected');
begin
  if tg_op = 'UPDATE' and old.status in ('approved', 'rejected') and new.reviewed_by is distinct from old.reviewed_by then
    raise exception 'the reviewer of a decided leave cannot be changed' using errcode = '42501';
  end if;
  -- check whenever a decision is made or touched: on insert, on a status change, or when the reviewer changes
  if decided and (tg_op = 'INSERT' or new.status is distinct from old.status or new.reviewed_by is distinct from old.reviewed_by) then
    if new.reviewed_by is null then raise exception 'a decision needs a reviewer' using errcode = '42501'; end if;
    if exists (select 1 from public.staff_profiles sp where sp.tenant_id = new.tenant_id and sp.id = new.staff_id and sp.user_id = new.reviewed_by) then
      raise exception 'you cannot decide your own leave' using errcode = '42501';
    end if;
    if not exists (select 1 from public.tenant_memberships m where m.tenant_id = new.tenant_id and m.user_id = new.reviewed_by and m.status = 'active') then
      raise exception 'the reviewer must be an active member of this school' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.sod_leave_review() from public, anon, authenticated;
create trigger sod_leave_review before insert or update on public.staff_leave_requests for each row execute function private.sod_leave_review();

drop trigger sod_payroll_approval on public.payroll_runs;
drop function private.sod_payroll_approval();
create function private.sod_payroll_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- the order is draft -> pending_approval -> approved -> locked; nothing is skipped
    if new.status is distinct from old.status then
      if new.status = 'approved' and old.status <> 'pending_approval' then raise exception 'a payroll run is approved from pending_approval only' using errcode = '42501'; end if;
      if new.status = 'locked' and old.status <> 'approved' then raise exception 'a payroll run is locked from approved only' using errcode = '42501'; end if;
    end if;
    -- once past draft, the preparer and the approver are fixed
    if old.status <> 'draft' and new.prepared_by is distinct from old.prepared_by then raise exception 'the preparer of a payroll run cannot be changed' using errcode = '42501'; end if;
    if old.status in ('approved', 'locked') and new.approved_by is distinct from old.approved_by then raise exception 'the approver of a payroll run cannot be changed' using errcode = '42501'; end if;
  end if;
  if new.status in ('approved', 'locked') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    if new.approved_by is null then raise exception 'approval needs an approver' using errcode = '42501'; end if;
    if new.prepared_by is null or new.approved_by = new.prepared_by then raise exception 'whoever prepared a payroll cannot approve it' using errcode = '42501'; end if;
    if not exists (select 1 from public.tenant_memberships m where m.tenant_id = new.tenant_id and m.user_id = new.approved_by and m.status = 'active') then
      raise exception 'the approver must be an active member of this school' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.sod_payroll_approval() from public, anon, authenticated;
create trigger sod_payroll_approval before insert or update on public.payroll_runs for each row execute function private.sod_payroll_approval();

-- ───────────────────────────── H2 / M4: temporary access is school-wide only, for now ─────────────────────────────
-- A scoped grant or a pinned extra role would be read by the school's pages as school-wide (they do not apply scopes yet),
-- so neither may exist. Remove these two constraints when resource-level checks reach the pages.

alter table public.access_grants add constraint access_grants_school_only check (scope_kind = 'school' and scope_ref is null);
alter table public.membership_scopes add constraint membership_scopes_no_role_pin check (membership_role_id is null);

-- ───────────────────────────── M3: permissions that are never lent out ─────────────────────────────
-- Same list as NON_DELEGABLE_PERMISSIONS in lib/authz/engine.ts (a test keeps them equal).

create function private.non_delegable(p_permission text)
returns boolean language sql immutable set search_path = '' as $$
  select p_permission = any (array['access:grant', 'roles:assign_extra', 'org:manage', 'approvals:decide', 'console:roles.manage']);
$$;
revoke all on function private.non_delegable(text) from public, anon, authenticated;

alter table public.access_grants add constraint access_grants_delegable check (not private.non_delegable(permission));

-- ───────────────────────────── M3: approval_decide checks the decider's authority itself ─────────────────────────────
-- Who may decide: principals and super admins decide everything, and they alone decide promotions, student transfers and
-- temporary access. Administrative staff and accountants decide the routine kinds. Teachers, parents, students and
-- trustees decide nothing. The server still checks the finer permission and the campus first; this is the floor.

create or replace function public.approval_decide(p_tenant_id uuid, p_request_id uuid, p_actor uuid, p_decision text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; pl jsonb; v_membership uuid; v_days int; v_perm text;
begin
  if p_decision not in ('approved', 'rejected') then raise exception 'bad decision' using errcode = '22023'; end if;
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor and m.status = 'active') then
    raise exception 'not a member of this school' using errcode = '42501';
  end if;
  select * into r from public.approval_requests where tenant_id = p_tenant_id and id = p_request_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if r.status <> 'pending' then raise exception 'request already %', r.status using errcode = 'P0409'; end if;
  if r.expires_at <= now() then raise exception 'request expired' using errcode = 'P0409'; end if;
  if p_actor = r.requested_by then raise exception 'you cannot decide your own request' using errcode = '42501'; end if;
  if p_actor = r.subject_user_id then raise exception 'you cannot decide a request about yourself' using errcode = '42501'; end if;

  if r.kind in ('promotion', 'student_transfer', 'access_grant') then
    if not private.holds_role(p_tenant_id, p_actor, array['principal', 'super_admin']) then
      raise exception 'this decision needs the principal' using errcode = '42501';
    end if;
  elsif not private.holds_role(p_tenant_id, p_actor, array['principal', 'super_admin', 'admin_staff', 'accountant']) then
    raise exception 'you are not allowed to decide this request' using errcode = '42501';
  end if;

  pl := r.payload;
  if r.kind = 'access_grant' and p_decision = 'approved' then
    v_perm := pl ->> 'permission';
    if v_perm is null or private.non_delegable(v_perm) then raise exception 'that permission cannot be given as temporary access' using errcode = '42501'; end if;
    if coalesce(pl ->> 'scope_kind', 'school') <> 'school' or nullif(pl ->> 'scope_ref', '') is not null then
      raise exception 'temporary access is school-wide only for now' using errcode = '42501';
    end if;
  end if;

  update public.approval_requests set status = p_decision, decided_by = p_actor, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = r.id;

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
    values (p_tenant_id, v_membership, (pl ->> 'user_id')::uuid, v_perm, 'school', null,
            now() + make_interval(days => v_days), coalesce(nullif(pl ->> 'reason', ''), r.title), p_actor, r.id);
  end if;
  return jsonb_build_object('id', r.id, 'kind', r.kind, 'status', p_decision, 'subject_id', r.subject_id);
end $$;
revoke all on function public.approval_decide(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.approval_decide(uuid, uuid, uuid, text, text) to service_role;

-- ───────────────────────────── M5: no flooding with identical pending requests ─────────────────────────────

create unique index approval_requests_no_duplicate_pending
  on public.approval_requests (tenant_id, kind, requested_by, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid), md5(payload::text))
  where status = 'pending';

-- ───────────────────────────── M6: who created it, and the group-level tables ─────────────────────────────
-- On INSERT the creator column is the actor (a service-role call has no auth.uid()). On UPDATE the column named in the
-- trigger is the actor, as before.

create or replace function private.authz_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); actor uuid;
begin
  if tg_op = 'INSERT' then
    actor := coalesce(nullif(j ->> 'requested_by', '')::uuid, nullif(j ->> 'granted_by', '')::uuid, nullif(j ->> 'created_by', '')::uuid,
                      nullif(j ->> 'added_by', '')::uuid, nullif(j ->> 'admin_user_id', '')::uuid, nullif(j ->> tg_argv[0], '')::uuid, (select auth.uid()));
  else
    actor := coalesce(nullif(j ->> tg_argv[0], '')::uuid, (select auth.uid()));
  end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values ((j ->> 'tenant_id')::uuid, actor, null, tg_table_name || '.' || lower(tg_op), tg_table_name, coalesce(j ->> 'id', j ->> 'tenant_id'),
          jsonb_strip_nulls(jsonb_build_object('status', j ->> 'status', 'kind', j ->> 'kind', 'permission', j ->> 'permission',
            'base_role', j ->> 'base_role', 'designation', j ->> 'designation', 'expires_at', j ->> 'expires_at', 'revoked', (j ->> 'revoked_at') is not null,
            'mode', j ->> 'mode', 'name', j ->> 'name', 'previous_status', case when tg_op = 'UPDATE' then to_jsonb(old) ->> 'status' end)));
  return new;
end $$;

-- campuses and departments had no creator column: the server now records who made them
alter table public.campuses add column if not exists created_by uuid; -- the multi-campus table already has it
alter table public.departments add column created_by uuid;
create trigger audit_campuses after insert or update on public.campuses for each row execute function private.authz_audit('created_by');
create trigger audit_departments after insert or update on public.departments for each row execute function private.authz_audit('created_by');
create trigger audit_group_schools after insert or update on public.group_schools for each row execute function private.authz_audit('added_by');

-- Groups sit above schools and have no school id, so their trail is a table of its own: append-only, service role only.
create table public.group_audit_logs (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null,
  actor_user_id uuid,
  action        text not null check (length(btrim(action)) > 0),
  resource_type text not null,
  resource_id   text,
  metadata      jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at    timestamptz not null default now()
);
create index group_audit_logs_group_idx on public.group_audit_logs (group_id, created_at desc);
create function private.group_audit_guard() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'group_audit_logs is append-only' using errcode = '42501'; end $$;
revoke all on function private.group_audit_guard() from public, anon, authenticated;
create trigger group_audit_logs_no_update before update or delete on public.group_audit_logs for each row execute function private.group_audit_guard();
create trigger group_audit_logs_no_truncate before truncate on public.group_audit_logs for each statement execute function private.group_audit_guard();
alter table public.group_audit_logs enable row level security;
alter table public.group_audit_logs force row level security;
revoke all on public.group_audit_logs from anon, authenticated;
grant select, insert on public.group_audit_logs to service_role;

create function private.authz_audit_group()
returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new);
begin
  insert into public.group_audit_logs (group_id, actor_user_id, action, resource_type, resource_id, metadata)
  values (coalesce(nullif(j ->> 'group_id', '')::uuid, (j ->> 'id')::uuid),
          coalesce(nullif(j ->> 'created_by', '')::uuid, (select auth.uid())),
          tg_table_name || '.' || lower(tg_op), tg_table_name, j ->> 'id',
          jsonb_strip_nulls(jsonb_build_object('status', j ->> 'status', 'role_key', j ->> 'role_key', 'user_id', j ->> 'user_id', 'name', j ->> 'name',
            'previous_status', case when tg_op = 'UPDATE' then to_jsonb(old) ->> 'status' end)));
  return new;
end $$;
revoke all on function private.authz_audit_group() from public, anon, authenticated;
create trigger audit_school_groups after insert or update on public.school_groups for each row execute function private.authz_audit_group();
create trigger audit_group_memberships after insert or update on public.group_memberships for each row execute function private.authz_audit_group();

-- ───────────────────────────── L5: missing foreign-key indexes ─────────────────────────────

create index student_transfers_to_section_idx on public.student_transfers (tenant_id, to_section_id);
create index guardian_verifications_guardian_idx on public.guardian_verifications (student_guardian_id);
create index membership_scopes_role_idx on public.membership_scopes (membership_role_id) where membership_role_id is not null;
