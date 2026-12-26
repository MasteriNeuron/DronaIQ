-- M35 school offboarding: archive first (owner decision, 2026-12-25).
-- A school is closed by revoking access, never by deleting. Append-only guards and protected records are untouched.
-- No erasure exists here: every retention class is "keep" until the owner approves periods after legal review
-- (docs/DRONAIQ_TENANT_OFFBOARDING_SPEC.md).

create table public.retention_policies (
  record_class  text primary key,
  period_months integer check (period_months is null or period_months > 0),
  action        text not null default 'keep' check (action = 'keep'),
  legal_basis   text,
  updated_at    timestamptz not null default now()
);
insert into public.retention_policies (record_class) values
  ('accounting_and_fees'), ('payroll_and_hr'), ('student_academic_record'), ('safeguarding_and_custody'),
  ('health'), ('consent_and_privacy_proof'), ('audit_logs'), ('communications'), ('website_and_media');

create table public.school_offboarding (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants(id),
  state                  text not null default 'suspended' check (state in ('suspended', 'export_ready', 'retention', 'reinstated')),
  previous_tenant_status public.tenant_status not null,
  reason                 text not null check (length(btrim(reason)) > 0),
  evidence               text not null check (length(btrim(evidence)) > 0),
  started_by             uuid not null,
  started_at             timestamptz not null default now(),
  closed_at              timestamptz,
  export_manifest_sha256 text check (export_manifest_sha256 ~ '^[0-9a-f]{64}$'),
  retention_policy       jsonb
);
create unique index school_offboarding_open_key on public.school_offboarding (tenant_id) where closed_at is null;

create table public.school_offboarding_memberships (
  offboarding_id  uuid not null references public.school_offboarding(id),
  tenant_id       uuid not null references public.tenants(id),
  membership_id   uuid not null,
  previous_status public.membership_status not null,
  primary key (offboarding_id, membership_id)
);

create table public.school_offboarding_events (
  id             bigint generated always as identity primary key,
  offboarding_id uuid not null references public.school_offboarding(id),
  tenant_id      uuid not null references public.tenants(id),
  event          text not null,
  actor_user_id  uuid not null,
  detail         jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);

create function private.school_offboarding_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'offboarding history is append-only' using errcode = '55000';
end $$;
create trigger school_offboarding_events_immutable before update or delete on public.school_offboarding_events
  for each row execute function private.school_offboarding_append_only();
create trigger school_offboarding_events_no_truncate before truncate on public.school_offboarding_events
  for each statement execute function private.school_offboarding_append_only();

create index school_offboarding_memberships_tenant_idx on public.school_offboarding_memberships (tenant_id);
create index school_offboarding_events_tenant_idx on public.school_offboarding_events (tenant_id, id);

alter table public.retention_policies enable row level security;
alter table public.retention_policies force row level security;
revoke all on public.retention_policies from public, anon, authenticated, service_role;
grant select on public.retention_policies to service_role;
alter table public.school_offboarding enable row level security;
alter table public.school_offboarding force row level security;
revoke all on public.school_offboarding from public, anon, authenticated, service_role;
grant select on public.school_offboarding to service_role;
alter table public.school_offboarding_memberships enable row level security;
alter table public.school_offboarding_memberships force row level security;
revoke all on public.school_offboarding_memberships from public, anon, authenticated, service_role;
grant select on public.school_offboarding_memberships to service_role;
alter table public.school_offboarding_events enable row level security;
alter table public.school_offboarding_events force row level security;
revoke all on public.school_offboarding_events from public, anon, authenticated, service_role;
grant select on public.school_offboarding_events to service_role;

-- ---------------------------------------------------------------------------
-- Access revocation
-- ---------------------------------------------------------------------------
create function private.offboarded_tenant_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(tenant_id), '{}') from public.school_offboarding where closed_at is null
$$;
revoke all on function private.offboarded_tenant_ids() from public, anon, authenticated;
grant execute on function private.offboarded_tenant_ids() to authenticated, service_role;

-- Narrows every existing policy on every tenant table with "and the school is not offboarded", so that no policy that
-- skips the membership status (for example "own payslip" or "my child") keeps an offboarded school readable. No policy
-- is added, removed or renamed. A later migration that adds a tenant policy must call this again;
-- tests/db/school-offboarding.test.ts fails until it does.
create function private.apply_offboarding_block() returns void
language plpgsql set search_path = '' as $$
declare r record; v_open text := '(tenant_id is null or not (tenant_id = any ((select private.offboarded_tenant_ids())::uuid[])))';
begin
  for r in
    select p.schemaname, p.tablename, p.policyname, p.qual, p.with_check from pg_catalog.pg_policies p
    where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
      and coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%offboarded_tenant_ids%'
      and exists (select 1 from pg_catalog.pg_attribute a
        where a.attrelid = pg_catalog.to_regclass(format('%I.%I', p.schemaname, p.tablename)) and a.attname = 'tenant_id' and not a.attisdropped)
  loop
    execute format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
      || case when r.qual is null then '' else ' using ((' || r.qual || ') and ' || v_open || ')' end
      || case when r.with_check is null then '' else ' with check ((' || r.with_check || ') and ' || v_open || ')' end;
  end loop;
end $$;
revoke all on function private.apply_offboarding_block() from public, anon, authenticated;
select private.apply_offboarding_block();

create function private.block_offboarded_reactivation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'tenants' then
    if new.status is distinct from old.status and new.status <> 'suspended'
       and exists (select 1 from public.school_offboarding o where o.tenant_id = new.id and o.closed_at is null) then
      raise exception 'school is offboarded: reinstate it first' using errcode = 'P0409';
    end if;
  elsif new.status in ('active', 'invited')
       and exists (select 1 from public.school_offboarding o where o.tenant_id = new.tenant_id and o.closed_at is null) then
    raise exception 'school is offboarded: memberships cannot be opened' using errcode = 'P0409';
  end if;
  return new;
end $$;
create trigger tenants_offboarded_guard before update of status on public.tenants
  for each row execute function private.block_offboarded_reactivation();
create trigger tenant_memberships_offboarded_guard before insert or update of status on public.tenant_memberships
  for each row execute function private.block_offboarded_reactivation();

-- ---------------------------------------------------------------------------
-- HQ operations (service_role only; the actor's HQ role must hold hq:schools.suspend)
-- ---------------------------------------------------------------------------
-- The same rule the app applies (lib/authz/org.ts), checked again here. platform_admins.role arrives with migration 061,
-- so it is read through to_jsonb: without it a super admin counts as owner and every other admin may not offboard.
create function private.may_offboard_schools(p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin(p_actor) and exists (
    select 1 from public.platform_admins a where a.user_id = p_actor
      and coalesce(to_jsonb(a) ->> 'role', case when to_jsonb(a) ->> 'is_super' = 'true' then 'owner' else 'platform_admin' end)
          in ('owner', 'super_admin', 'security'))
$$;
revoke all on function private.may_offboard_schools(uuid) from public, anon, authenticated;
grant execute on function private.may_offboard_schools(uuid) to service_role;

create function private.open_offboarding(p_actor uuid, p_tenant_id uuid) returns public.school_offboarding
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding;
begin
  if not private.may_offboard_schools(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v from public.school_offboarding where tenant_id = p_tenant_id and closed_at is null for update;
  if not found then raise exception 'school is not offboarded' using errcode = 'P0409'; end if;
  return v;
end $$;

create function private.offboarding_log(p public.school_offboarding, p_event text, p_actor uuid, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.school_offboarding_events (offboarding_id, tenant_id, event, actor_user_id, detail)
  values (p.id, p.tenant_id, p_event, p_actor, p_detail);
  perform private.audit(p.tenant_id, 'hq.school_' || p_event, 'tenant', p.tenant_id::text, p_detail, p_actor, 'platform_admin');
end $$;

create function public.hq_offboard_school(p_actor uuid, p_tenant_id uuid, p_confirm_slug text, p_reason text, p_evidence text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.tenants; v public.school_offboarding; n integer;
begin
  if not private.may_offboard_schools(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into t from public.tenants where id = p_tenant_id for update;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  if p_confirm_slug is distinct from t.slug then raise exception 'confirmation does not match the school' using errcode = '22023'; end if;
  if exists (select 1 from public.school_offboarding where tenant_id = t.id and closed_at is null) then
    raise exception 'school is already offboarded' using errcode = 'P0409';
  end if;
  update public.tenants set status = 'suspended' where id = t.id;
  insert into public.school_offboarding (tenant_id, previous_tenant_status, reason, evidence, started_by)
  values (t.id, t.status, p_reason, p_evidence, p_actor) returning * into v;
  insert into public.school_offboarding_memberships (offboarding_id, tenant_id, membership_id, previous_status)
  select v.id, t.id, m.id, m.status from public.tenant_memberships m where m.tenant_id = t.id and m.status in ('active', 'invited');
  update public.tenant_memberships set status = 'suspended' where tenant_id = t.id and status in ('active', 'invited');
  get diagnostics n = row_count;
  perform private.offboarding_log(v, 'offboarded', p_actor, jsonb_build_object('reason', p_reason, 'evidence', p_evidence, 'memberships_suspended', n));
  return v.id;
end $$;

create function public.hq_school_export_tables(p_actor uuid, p_tenant_id uuid) returns table (table_name text, row_count bigint)
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.open_offboarding(p_actor, p_tenant_id);
  table_name := 'tenants'; row_count := 1; return next;
  for r in
    select c.relname::text as name from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition and c.relname not like 'school\_offboarding%'
    order by 1
  loop
    execute format('select count(*) from public.%I where tenant_id = $1', r.name) into row_count using p_tenant_id;
    if row_count > 0 then table_name := r.name; return next; end if;
  end loop;
end $$;

-- One page of one table. Secret columns are removed. Every first page is recorded.
create function public.hq_school_export_rows(p_actor uuid, p_tenant_id uuid, p_table text, p_limit integer, p_offset bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding; v_key text; v_hidden text[]; v_rows jsonb;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  if p_table = 'tenants' then
    v_key := 'id';
  elsif p_table not like 'school\_offboarding%' and exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname = p_table) then
    v_key := 'tenant_id';
  else
    raise exception 'table is not part of a school export' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 or p_offset is null or p_offset < 0 then
    raise exception 'invalid page' using errcode = '22023';
  end if;
  select coalesce(array_agg(a.attname::text), '{}') into v_hidden
  from pg_catalog.pg_attribute a
  where a.attrelid = pg_catalog.to_regclass(format('public.%I', p_table)) and a.attnum > 0 and not a.attisdropped
    and a.attname ~ '(password|passwd|secret|api_?key|private_key|ciphertext|encrypted|token_hash|token_digest|token_sha256|token_prefix|verification_token|claim_token|code_hash|otp_hash|^token$)';
  execute format('select coalesce(jsonb_agg(to_jsonb(x) - $2), ''[]''::jsonb) from
    (select * from public.%I where %I = $1 order by tableoid, ctid limit $3 offset $4) x', p_table, v_key)
    into v_rows using p_tenant_id, v_hidden, p_limit, p_offset;
  if p_offset = 0 then
    -- Recorded in the offboarding history only: writing to dpdp_audit_logs, which is itself exported, would change the
    -- export while it is being read.
    insert into public.school_offboarding_events (offboarding_id, tenant_id, event, actor_user_id, detail)
    values (v.id, v.tenant_id, 'export_read', p_actor, jsonb_build_object('table', p_table));
  end if;
  return v_rows;
end $$;

create function public.hq_record_school_export(p_actor uuid, p_tenant_id uuid, p_manifest_sha256 text, p_tables integer, p_rows bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  update public.school_offboarding set export_manifest_sha256 = p_manifest_sha256,
    state = case when state = 'suspended' then 'export_ready' else state end where id = v.id;
  perform private.offboarding_log(v, 'exported', p_actor, jsonb_build_object('manifest_sha256', p_manifest_sha256, 'tables', p_tables, 'rows', p_rows));
end $$;

create function public.hq_begin_school_retention(p_actor uuid, p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding; v_policy jsonb;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  if v.state <> 'export_ready' then raise exception 'export the school before retention' using errcode = 'P0409'; end if;
  select jsonb_agg(to_jsonb(r) - 'updated_at' order by r.record_class) into v_policy from public.retention_policies r;
  update public.school_offboarding set state = 'retention', retention_policy = v_policy where id = v.id;
  perform private.offboarding_log(v, 'retention_started', p_actor, jsonb_build_object('policy', v_policy));
end $$;

create function public.hq_reinstate_school(p_actor uuid, p_tenant_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.school_offboarding set state = 'reinstated', closed_at = now() where id = v.id;
  update public.tenants set status = v.previous_tenant_status where id = p_tenant_id;
  update public.tenant_memberships m set status = o.previous_status
  from public.school_offboarding_memberships o
  where o.offboarding_id = v.id and o.membership_id = m.id and m.status = 'suspended';
  perform private.offboarding_log(v, 'reinstated', p_actor, jsonb_build_object('reason', p_reason));
end $$;

revoke all on function private.open_offboarding(uuid, uuid) from public, anon, authenticated;
grant execute on function private.open_offboarding(uuid, uuid) to service_role;
revoke all on function private.offboarding_log(public.school_offboarding, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.offboarding_log(public.school_offboarding, text, uuid, jsonb) to service_role;
revoke all on function private.block_offboarded_reactivation() from public, anon, authenticated;
grant execute on function private.block_offboarded_reactivation() to service_role;
revoke all on function private.school_offboarding_append_only() from public, anon, authenticated;
grant execute on function private.school_offboarding_append_only() to service_role;
revoke all on function public.hq_offboard_school(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.hq_offboard_school(uuid, uuid, text, text, text) to service_role;
revoke all on function public.hq_school_export_tables(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_school_export_tables(uuid, uuid) to service_role;
revoke all on function public.hq_school_export_rows(uuid, uuid, text, integer, bigint) from public, anon, authenticated;
grant execute on function public.hq_school_export_rows(uuid, uuid, text, integer, bigint) to service_role;
revoke all on function public.hq_record_school_export(uuid, uuid, text, integer, bigint) from public, anon, authenticated;
grant execute on function public.hq_record_school_export(uuid, uuid, text, integer, bigint) to service_role;
revoke all on function public.hq_begin_school_retention(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_begin_school_retention(uuid, uuid) to service_role;
revoke all on function public.hq_reinstate_school(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.hq_reinstate_school(uuid, uuid, text) to service_role;
