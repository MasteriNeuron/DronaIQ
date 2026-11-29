-- DronaIQ Phase 1 / 004 — Transactional outbox / event bus.

create type public.domain_event_status as enum ('pending', 'processed', 'dead_letter');

create table public.domain_events (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  event_type      text not null,
  payload         jsonb not null default '{}'::jsonb,
  status          public.domain_event_status not null default 'pending',
  idempotency_key text not null,
  attempts        integer not null default 0,
  last_error      text,
  processed_at    timestamptz,
  created_at      timestamptz not null default now(),
  constraint domain_events_type_format check (event_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  constraint domain_events_payload_object check (jsonb_typeof(payload) = 'object'),
  -- Unique per tenant: a global unique key would let one tenant probe another's keys.
  constraint domain_events_idempotency_unique unique (tenant_id, idempotency_key)
);
create index domain_events_pending_idx on public.domain_events (tenant_id, created_at) where status = 'pending';
create index domain_events_type_idx    on public.domain_events (tenant_id, event_type, created_at desc);

alter table public.domain_events enable row level security;
alter table public.domain_events force  row level security;

revoke all on public.domain_events from public, anon, authenticated;
grant select on public.domain_events to authenticated;
grant select, insert, update, delete on public.domain_events to service_role;

create policy domain_events_select_staff on public.domain_events
  for select to authenticated
  using (private.is_tenant_member(tenant_id,
         array['super_admin','principal','admin_staff']::public.membership_role[]));

-- Idempotent enqueue: returns the event id, or null if the key was already used.
create function public.emit_domain_event(
  p_tenant_id       uuid,
  p_event_type      text,
  p_payload         jsonb,
  p_idempotency_key text
) returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.domain_events (tenant_id, event_type, payload, idempotency_key)
  values (p_tenant_id, p_event_type, coalesce(p_payload, '{}'::jsonb), p_idempotency_key)
  on conflict (tenant_id, idempotency_key) do nothing
  returning id;
$$;
revoke all on function public.emit_domain_event(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.emit_domain_event(uuid, text, jsonb, text) to service_role;
