-- DronaIQ Phase 1 / 005 — DPDP Rule 6 audit log: append-only, >= 365-day retention.

create table public.dpdp_audit_logs (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete restrict,
  actor_user_id uuid,
  actor_role    text,
  action        text not null,
  resource_type text not null,
  resource_id   text,
  ip_hash       text,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  constraint dpdp_audit_logs_metadata_object check (jsonb_typeof(metadata) = 'object'),
  constraint dpdp_audit_logs_action_not_blank check (length(btrim(action)) > 0)
);
create index dpdp_audit_logs_tenant_created_idx  on public.dpdp_audit_logs (tenant_id, created_at desc);
create index dpdp_audit_logs_tenant_resource_idx on public.dpdp_audit_logs (tenant_id, resource_type, resource_id);

-- Defence in depth beyond REVOKE: even the table owner cannot rewrite history,
-- and rows cannot be deleted before the 365-day retention window ends.
create function private.dpdp_audit_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.created_at > now() - interval '365 days' then
      raise exception 'dpdp_audit_logs rows are retained for 365 days' using errcode = '42501';
    end if;
    return old;
  end if;
  raise exception 'dpdp_audit_logs is append-only' using errcode = '42501';
end $$;
revoke all on function private.dpdp_audit_guard() from public, anon, authenticated;

create trigger dpdp_audit_logs_no_update
  before update on public.dpdp_audit_logs for each row execute function private.dpdp_audit_guard();
create trigger dpdp_audit_logs_retention_delete
  before delete on public.dpdp_audit_logs for each row execute function private.dpdp_audit_guard();
create trigger dpdp_audit_logs_no_truncate
  before truncate on public.dpdp_audit_logs for each statement execute function private.dpdp_audit_guard();

alter table public.dpdp_audit_logs enable row level security;
alter table public.dpdp_audit_logs force  row level security;

revoke all on public.dpdp_audit_logs from public, anon, authenticated, service_role;
grant select on public.dpdp_audit_logs to authenticated;
grant select, insert on public.dpdp_audit_logs to service_role;

create policy dpdp_audit_logs_select_governance on public.dpdp_audit_logs
  for select to authenticated
  using (private.is_tenant_member(tenant_id,
         array['super_admin','trustee','principal']::public.membership_role[]));
