-- DronaIQ Phase 2 / 008 — CBSE Appendix IX mandatory public disclosure + certificate-expiry events.

create type public.cbse_section as enum (
  'general_information', 'documents_and_information', 'results_and_academics',
  'staff_teaching', 'school_infrastructure');

create table public.cbse_disclosures (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  section       public.cbse_section not null,
  item_key      text not null,
  label         text not null,
  value         text,
  -- Self-attested copy of the document (storage key under tenants/<id>/ or an https URL).
  document_url  text,
  self_attested boolean not null default false,
  issued_on     date,
  expiry_date   timestamptz,
  display_order integer not null default 0,
  is_public     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint cbse_disclosures_item_unique unique (tenant_id, item_key),
  constraint cbse_disclosures_item_key_format check (item_key ~ '^[a-z0-9_]{2,64}$'),
  constraint cbse_disclosures_doc_scheme check (document_url is null or document_url ~ '^(https://|tenants/)')
);
create index cbse_disclosures_tenant_section_idx on public.cbse_disclosures (tenant_id, section, display_order);
create index cbse_disclosures_tenant_expiry_idx  on public.cbse_disclosures (tenant_id, expiry_date) where expiry_date is not null;

alter table public.cbse_disclosures enable row level security;
alter table public.cbse_disclosures force  row level security;
revoke all on public.cbse_disclosures from public, anon, authenticated;
grant select on public.cbse_disclosures to authenticated;
grant select, insert, update, delete on public.cbse_disclosures to service_role;

create policy cbse_disclosures_select_editors on public.cbse_disclosures
  for select to authenticated using (private.is_site_editor(tenant_id));

-- Emits certificate.expiring once per (certificate, expiry date, threshold): 60, 30, 7 days, then 0 = expired.
-- Idempotent, so a daily cron can call it freely. Only tenants with the cbse_disclosure plugin active are scanned.
create function public.emit_certificate_expiry_events(p_now timestamptz default now())
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  with due as (
    select d.*, case
        when d.expiry_date <  p_now                        then 0
        when d.expiry_date <= p_now + interval '7 days'    then 7
        when d.expiry_date <= p_now + interval '30 days'   then 30
        when d.expiry_date <= p_now + interval '60 days'   then 60
      end as threshold
    from public.cbse_disclosures d
    join public.tenants t on t.id = d.tenant_id and t.status <> 'suspended'
    join public.tenant_entitlements e
      on e.tenant_id = d.tenant_id and e.plugin_key = 'cbse_disclosure' and e.enabled
     and (e.valid_until is null or e.valid_until > p_now)
    where d.expiry_date is not null
  ), ins as (
    insert into public.domain_events (tenant_id, event_type, payload, idempotency_key)
    select due.tenant_id, 'certificate.expiring',
           jsonb_build_object(
             'disclosure_id', due.id, 'item_key', due.item_key, 'label', due.label,
             'expiry_date', due.expiry_date,
             'days_remaining', floor(extract(epoch from (due.expiry_date - p_now)) / 86400),
             'threshold_days', due.threshold),
           format('certificate.expiring:%s:%s:%s', due.id, to_char(due.expiry_date at time zone 'UTC', 'YYYY-MM-DD'), due.threshold)
    from due where due.threshold is not null
    on conflict (tenant_id, idempotency_key) do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;
revoke all on function public.emit_certificate_expiry_events(timestamptz) from public, anon, authenticated;
grant execute on function public.emit_certificate_expiry_events(timestamptz) to service_role;
