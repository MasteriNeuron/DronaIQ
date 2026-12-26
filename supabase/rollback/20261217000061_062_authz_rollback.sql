-- Rollback for migrations 061 and 062 (supabase/pending/20261217000061_authz_governance.sql, ...062_authz_hardening.sql). NOT applied anywhere.
-- Kept outside supabase/pending and supabase/migrations on purpose, so nothing runs it by accident.
-- Written during the pre-merge audit and tested against a PGlite copy of the production schema (catalog-diff test in
-- tests/db/authz-attacks.test.ts: "rollback returns the catalog to its pre-061 shape").
-- DATA LOSS by design: every row in the 11 new tables, membership_scopes rows that point at extra roles or students,
-- and the HQ role column. Rows already written to the immutable dpdp_audit_logs stay (the log cannot be edited).
-- Take a backup first. Run in one transaction. After this the code on main still works: lib/authz/load.ts treats the
-- missing tables as "no extra roles, no grants" (fewer rights, never more).
begin;

-- 1. Put the two RLS helpers back exactly as migration 004 / 060 defined them (captured from the pre-061 catalog).
CREATE OR REPLACE FUNCTION private.is_tenant_member(p_tenant_id uuid, p_roles membership_role[] DEFAULT NULL::membership_role[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.tenant_memberships m
    where m.tenant_id = p_tenant_id
      and m.user_id   = (select auth.uid())
      and m.status    = 'active'
      and (p_roles is null or m.role = any (p_roles))
  );
$function$;
CREATE OR REPLACE FUNCTION private.member_role_in(p_tenant_id uuid, p_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id
      and m.user_id   = (select auth.uid())
      and m.status    = 'active'
      and m.role::text = any (p_roles)
  );
$function$;

-- 1b. Where identity and access (migration 20261224000150) is installed, its versions of the helpers are the previous ones.
do $bridge$
begin
  if to_regclass('public.iam_extra_roles') is not null then
    execute $fn$
      create or replace function private.is_tenant_member(p_tenant_id uuid, p_roles public.membership_role[] default null) returns boolean
      language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
      and (p_roles is null or m.role = any (p_roles)
           or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles::text[])))
  );
$$
    $fn$;
    execute $fn$
      create or replace function private.member_role_in(p_tenant_id uuid, p_roles text[]) returns boolean
      language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.status = 'active'
      and (m.role::text = any (p_roles)
           or exists (select 1 from public.iam_extra_roles e where e.tenant_id = m.tenant_id and e.membership_id = m.id and e.revoked_at is null and (e.ends_at is null or e.ends_at > now()) and e.role = any (p_roles)))
  );
$$
    $fn$;
  end if;
end $bridge$;

-- 2. Triggers 061 put on existing tables.
drop trigger if exists sod_leave_review on public.staff_leave_requests;
drop trigger if exists sod_payroll_approval on public.payroll_runs;
drop trigger if exists sod_substitution on public.teacher_substitutions;

-- 3. membership_scopes back to five kinds (rows that use the new kind or an extra role are deleted first).
delete from public.membership_scopes where kind = 'student' or membership_role_id is not null;
alter table public.membership_scopes drop column membership_role_id;
alter table public.membership_scopes drop constraint membership_scopes_kind_check;
alter table public.membership_scopes add constraint membership_scopes_kind_check check (kind in ('section', 'class', 'subject', 'department', 'campus'));

-- 4. HQ roles.
alter table public.platform_admins drop column role;

-- 5. New tables, children first.
drop table public.group_audit_logs;
drop table public.platform_support_sessions;
drop table public.guardian_verifications;
drop table public.student_transfers;
drop table public.access_grants;
drop table public.approval_requests;
drop table public.membership_roles;
drop table public.group_memberships;
drop table public.group_schools;
drop table public.school_groups;
drop table public.departments;
-- campuses: dropped only if 061 created it (is_main); the multi-campus table stays, without 062's audit trigger
drop trigger if exists audit_campuses on public.campuses;
do $bridge$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'campuses' and column_name = 'is_main') then
    drop table public.campuses;
  end if;
end $bridge$;

-- 6. New functions.
drop function public.approval_decide(uuid, uuid, uuid, text, text);
drop function public.authz_expire_sweep();
drop function private.has_access_grant(uuid, text);
drop function private.authz_audit();
drop function private.membership_roles_guard();
drop function private.approval_requests_guard();
drop function private.access_grants_guard();
drop function private.guardian_verification_guard();
drop function private.sod_leave_review();
drop function private.sod_payroll_approval();
drop function private.sod_substitution();
drop function private.authz_audit_group();
drop function private.group_audit_guard();
drop function private.holds_role(uuid, uuid, text[]);
drop function private.non_delegable(text);

commit;
