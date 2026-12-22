-- DronaIQ 060: brings migrations 055 and 059 in line with the migration source guard (tests/security/migrations-guard.test.ts).
-- * school_support_messages: tenant_id now references tenants, with a tenant-leading index (every school table has both).
-- * the designation audit trigger reads the user as (select auth.uid()), the house form; same behaviour.
--   Migration 055 stays as applied; tests/security/migrations-guard.test.ts lists it as redefined here.

alter table public.school_support_messages
  add constraint school_support_messages_tenant_fk foreign key (tenant_id) references public.tenants (id) on delete cascade;
create index school_support_messages_tenant_idx on public.school_support_messages (tenant_id, ticket_id, created_at);

create or replace function private.audit_membership_designation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.designation is distinct from old.designation then
    insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
    values (new.tenant_id, (select auth.uid()), null, 'membership.designation_changed', 'tenant_membership', new.id::text,
            jsonb_build_object('from', old.designation, 'to', new.designation, 'base_role', new.role::text));
  end if;
  return new;
end $$;
revoke all on function private.audit_membership_designation() from public, anon, authenticated;
