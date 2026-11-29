-- DronaIQ Phase 4 / 016 — Principal Command Centre & DronaIQ Pulse: pre-aggregated, exception-only views + daily digest store.
-- Views are security_invoker, so the caller's own RLS applies; the snapshot RPC is service-role only and checks the entitlement.

create type public.transport_doc_type as enum ('fitness', 'permit', 'insurance', 'puc', 'driver_license');

create table public.transport_documents (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  vehicle_ref  text not null,
  doc_type     public.transport_doc_type not null,
  expires_on   date not null,
  created_at   timestamptz not null default now(),
  constraint transport_documents_unique unique (tenant_id, vehicle_ref, doc_type)
);

create table public.pulse_digests (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  day        date not null,
  lines      jsonb not null,
  created_at timestamptz not null default now(),
  constraint pulse_digests_unique unique (tenant_id, day),
  constraint pulse_digests_five_lines check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) = 5)
);

alter table public.transport_documents enable row level security;
alter table public.transport_documents force  row level security;
alter table public.pulse_digests       enable row level security;
alter table public.pulse_digests       force  row level security;
revoke all on public.transport_documents from public, anon, authenticated;
revoke all on public.pulse_digests from public, anon, authenticated;
grant select on public.transport_documents, public.pulse_digests to authenticated;
grant select, insert, update, delete on public.transport_documents to service_role;
grant select, insert on public.pulse_digests to service_role;
create policy transport_documents_select on public.transport_documents for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy pulse_digests_select on public.pulse_digests for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal']::public.membership_role[]));

create view public.pulse_fee_collection_daily with (security_invoker = true) as
  select p.tenant_id, (p.received_at at time zone 'Asia/Kolkata')::date as day,
         sum(p.amount_paise)::bigint as collected_paise, count(*)::integer as payments
  from public.fee_payments p where p.status = 'succeeded' group by 1, 2;

create view public.pulse_fee_aging with (security_invoker = true) as
  select i.tenant_id,
         case when current_date - i.due_date <= 0 then 'not_due' when current_date - i.due_date <= 7 then 'd1_7'
              when current_date - i.due_date <= 30 then 'd8_30' when current_date - i.due_date <= 60 then 'd31_60' else 'd60_plus' end as bucket,
         count(*)::integer as invoices, sum(i.balance_paise)::bigint as balance_paise
  from public.student_invoices i where i.status in ('open', 'partial') and i.balance_paise > 0 group by 1, 2;

-- Exception only: a student appears here when absent on 3+ of the last 7 days.
create view public.pulse_attendance_anomalies with (security_invoker = true) as
  select a.tenant_id, a.student_id, count(*) filter (where a.status = 'absent')::integer as absent_days
  from public.attendance_daily a where a.day > current_date - 7
  group by 1, 2 having count(*) filter (where a.status = 'absent') >= 3;

create view public.pulse_expiring_documents with (security_invoker = true) as
  select d.tenant_id, 'cbse'::text as source, d.label, (d.expiry_date at time zone 'Asia/Kolkata')::date as expires_on,
         ((d.expiry_date at time zone 'Asia/Kolkata')::date - current_date) as days_left
  from public.cbse_disclosures d where d.expiry_date is not null and (d.expiry_date at time zone 'Asia/Kolkata')::date <= current_date + 60
  union all
  select t.tenant_id, 'transport', t.doc_type::text || ' · ' || t.vehicle_ref, t.expires_on, (t.expires_on - current_date)
  from public.transport_documents t where t.expires_on <= current_date + 60;

create view public.pulse_admission_funnel with (security_invoker = true) as
  select l.tenant_id, l.stage, count(*)::integer as leads from public.admission_leads l group by 1, 2;

revoke all on public.pulse_fee_collection_daily from public, anon, authenticated;
revoke all on public.pulse_fee_aging from public, anon, authenticated;
revoke all on public.pulse_attendance_anomalies from public, anon, authenticated;
revoke all on public.pulse_expiring_documents from public, anon, authenticated;
revoke all on public.pulse_admission_funnel from public, anon, authenticated;
grant select on public.pulse_fee_collection_daily, public.pulse_fee_aging, public.pulse_attendance_anomalies,
                public.pulse_expiring_documents, public.pulse_admission_funnel to authenticated, service_role;

-- One call returns everything the 5-line digest needs. The optional daily fee target lives in the entitlement config.
create function public.principal_pulse_snapshot(p_tenant_id uuid, p_as_of date default current_date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_target bigint;
  v jsonb;
begin
  perform private.require_plugin(p_tenant_id, 'principal_pulse');
  select nullif(e.config->>'daily_fee_target_paise', '')::bigint into v_target
    from public.tenant_entitlements e where e.tenant_id = p_tenant_id and e.plugin_key = 'principal_pulse';

  select jsonb_build_object(
    'as_of', p_as_of,
    'fees', jsonb_build_object(
      'collected_paise', coalesce((select sum(f.collected_paise) from public.pulse_fee_collection_daily f where f.tenant_id = p_tenant_id and f.day = p_as_of), 0),
      'target_paise', v_target,
      'aging', coalesce((select jsonb_object_agg(a.bucket, jsonb_build_object('invoices', a.invoices, 'balance_paise', a.balance_paise))
                           from public.pulse_fee_aging a where a.tenant_id = p_tenant_id), '{}'::jsonb)),
    'attendance', jsonb_build_object('anomalies', (select count(*) from public.pulse_attendance_anomalies x where x.tenant_id = p_tenant_id)),
    'documents', jsonb_build_object(
      'expired', (select count(*) from public.pulse_expiring_documents d where d.tenant_id = p_tenant_id and d.days_left < 0),
      'expiring', (select count(*) from public.pulse_expiring_documents d where d.tenant_id = p_tenant_id and d.days_left >= 0),
      'next', (select jsonb_agg(jsonb_build_object('label', n.label, 'days_left', n.days_left))
                 from (select d.label, d.days_left from public.pulse_expiring_documents d where d.tenant_id = p_tenant_id order by d.days_left limit 2) n),
      'open_breaches', (select count(*) from public.breach_incidents b where b.tenant_id = p_tenant_id and b.status = 'open')),
    'admissions', jsonb_build_object(
      'funnel', coalesce((select jsonb_object_agg(f.stage, f.leads) from public.pulse_admission_funnel f where f.tenant_id = p_tenant_id), '{}'::jsonb),
      'new_today', (select count(*) from public.admission_leads l where l.tenant_id = p_tenant_id and (l.created_at at time zone 'Asia/Kolkata')::date = p_as_of))
  ) into v;
  return v;
end $$;

-- Idempotent: the same day's digest is stored (and therefore sent) once.
create function public.pulse_store_digest(p_tenant_id uuid, p_day date, p_lines jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'principal_pulse');
  insert into public.pulse_digests (tenant_id, day, lines) values (p_tenant_id, p_day, p_lines)
  on conflict (tenant_id, day) do nothing returning id into v_id;
  if v_id is not null then
    perform private.audit(p_tenant_id, 'pulse.digest.generated', 'pulse_digest', v_id::text, '{}'::jsonb);
  end if;
  return v_id is not null;
end $$;

create function public.pulse_active_tenants()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select t.id from public.tenants t where private.plugin_active(t.id, 'principal_pulse');
$$;

-- Privileges: service_role only.
revoke all on function public.principal_pulse_snapshot(uuid, date) from public, anon, authenticated;
grant execute on function public.principal_pulse_snapshot(uuid, date) to service_role;
revoke all on function public.pulse_store_digest(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.pulse_store_digest(uuid, date, jsonb) to service_role;
revoke all on function public.pulse_active_tenants() from public, anon, authenticated;
grant execute on function public.pulse_active_tenants() to service_role;

create function public.tenants_with_plugin(p_plugin text)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select t.id from public.tenants t where private.plugin_active(t.id, p_plugin);
$$;
revoke all on function public.tenants_with_plugin(text) from public, anon, authenticated;
grant execute on function public.tenants_with_plugin(text) to service_role;
