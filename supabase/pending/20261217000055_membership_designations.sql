-- Step 1 of docs/architecture/rbac-audit-and-plan.md: role designations and scopes.
-- Only adds: no existing row, policy or right changes. Apply with the owner's yes.
--
-- * tenant_memberships.designation: the catalogue role (lib/auth/roleCatalog.ts) on top of the base `role`, such as
--   vice_principal on principal or librarian on admin_staff. It can only NARROW the base role (the application keeps
--   a designation's rights a subset of its base role's), so RLS, which checks the base role, stays as it is.
--   NULL (every row today) = the base role's full rights, exactly as now. An unknown value also falls back to the base.
-- * membership_scopes: what a membership is tied to inside its school (sections, a department, a campus).
--   Server-only for now (RLS on, no client policy); the "Roles and access" screen will write it.
-- * Every designation change is written to the immutable audit log.

alter table public.tenant_memberships
  add column if not exists designation text,
  add constraint tenant_memberships_designation_shape check (designation is null or designation ~ '^[a-z][a-z_]{1,39}$');

-- lets child tables prove that a membership belongs to the same school
alter table public.tenant_memberships add constraint tenant_memberships_id_tenant_key unique (id, tenant_id);

create table public.membership_scopes (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  membership_id uuid not null,
  kind          text not null check (kind in ('section', 'class', 'subject', 'department', 'campus')),
  ref_id        uuid,
  ref_label     text check (ref_label is null or length(ref_label) between 1 and 120),
  created_by    uuid,
  created_at    timestamptz not null default now(),
  constraint membership_scopes_same_school foreign key (membership_id, tenant_id)
    references public.tenant_memberships (id, tenant_id) on delete cascade,
  constraint membership_scopes_has_target check (ref_id is not null or ref_label is not null)
);
create unique index membership_scopes_unique on public.membership_scopes (membership_id, kind, coalesce(ref_id::text, ref_label));
create index membership_scopes_tenant_idx on public.membership_scopes (tenant_id, kind);
alter table public.membership_scopes enable row level security;
alter table public.membership_scopes force row level security;
revoke all on public.membership_scopes from anon, authenticated;
grant select, insert, update, delete on public.membership_scopes to service_role;

create or replace function private.audit_membership_designation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.designation is distinct from old.designation then
    insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
    values (new.tenant_id, auth.uid(), null, 'membership.designation_changed', 'tenant_membership', new.id::text,
            jsonb_build_object('from', old.designation, 'to', new.designation, 'base_role', new.role::text));
  end if;
  return new;
end $$;
revoke all on function private.audit_membership_designation() from public, anon, authenticated;

create trigger tenant_memberships_designation_audit
  after update of designation on public.tenant_memberships
  for each row execute function private.audit_membership_designation();
