-- DronaIQ Phase 4 / 014 — Admission CRM Pro. Pipeline: New Enquiry -> WhatsApp Qualified -> Campus Visit -> Documents -> Enrolled.
-- Leads are captured from `admission.lead.created` events emitted by the school website enquiry block (outbox pattern).

-- Generic append-only guard (history/ledger tables).
create function private.append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
revoke all on function private.append_only() from public, anon, authenticated;

create type public.lead_stage as enum ('new_enquiry', 'whatsapp_qualified', 'campus_visit', 'documents', 'enrolled', 'lost');

create table public.admission_leads (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  parent_name      text not null,
  phone            text not null,
  child_name       text not null,
  class_applying   text not null,
  source           text not null default 'website',
  stage            public.lead_stage not null default 'new_enquiry',
  stage_changed_at timestamptz not null default now(),
  assigned_to      uuid,
  visit_at         timestamptz,
  notes            text,
  source_event_id  uuid,
  created_at       timestamptz not null default now(),
  constraint admission_leads_source_event_unique unique (tenant_id, source_event_id),
  constraint admission_leads_phone_format check (phone ~ '^\+91[6-9][0-9]{9}$'),
  constraint admission_leads_names_not_blank check (length(btrim(parent_name)) > 0 and length(btrim(child_name)) > 0)
);
create index admission_leads_tenant_stage_idx on public.admission_leads (tenant_id, stage, created_at desc);
create index admission_leads_tenant_phone_idx on public.admission_leads (tenant_id, phone);

create table public.admission_stage_history (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  lead_id    uuid not null references public.admission_leads(id) on delete cascade,
  from_stage public.lead_stage,
  to_stage   public.lead_stage not null,
  actor_id   uuid,
  created_at timestamptz not null default now()
);
create index admission_stage_history_tenant_lead_idx on public.admission_stage_history (tenant_id, lead_id, created_at);
create trigger admission_stage_history_append_only before update or delete on public.admission_stage_history
  for each row execute function private.append_only();

alter table public.admission_leads         enable row level security;
alter table public.admission_leads         force  row level security;
alter table public.admission_stage_history enable row level security;
alter table public.admission_stage_history force  row level security;
revoke all on public.admission_leads from public, anon, authenticated;
revoke all on public.admission_stage_history from public, anon, authenticated;
grant select on public.admission_leads, public.admission_stage_history to authenticated;
grant select, insert, update, delete on public.admission_leads to service_role;
grant select, insert on public.admission_stage_history to service_role;

create policy admission_leads_select_staff on public.admission_leads for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy admission_stage_history_select_staff on public.admission_stage_history for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));

-- Capture one lead from one event. The tenant comes from the event row, never from its payload. Idempotent.
create function public.crm_capture_lead(p_event_id uuid)
returns table (lead_id uuid, created boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  e public.domain_events%rowtype;
  v_id uuid;
begin
  select * into e from public.domain_events x where x.id = p_event_id;
  if not found or e.event_type <> 'admission.lead.created' then
    raise exception 'not a lead event' using errcode = '22023';
  end if;
  perform private.require_plugin(e.tenant_id, 'admission_crm');

  insert into public.admission_leads (tenant_id, parent_name, phone, child_name, class_applying, source, source_event_id)
  values (e.tenant_id, left(e.payload->>'parent_name', 80), e.payload->>'phone', left(e.payload->>'child_name', 80),
          left(e.payload->>'class_applying', 20), coalesce(left(e.payload->>'source', 30), 'website'), e.id)
  on conflict (tenant_id, source_event_id) do nothing
  returning id into v_id;

  if v_id is null then
    select l.id into v_id from public.admission_leads l where l.tenant_id = e.tenant_id and l.source_event_id = e.id;
    return query select v_id, false;
    return;
  end if;
  insert into public.admission_stage_history (tenant_id, lead_id, from_stage, to_stage) values (e.tenant_id, v_id, null, 'new_enquiry');
  perform private.audit(e.tenant_id, 'admission.lead.captured', 'admission_lead', v_id::text, jsonb_build_object('source', 'website'));
  return query select v_id, true;
end $$;

-- Forward-only pipeline; any non-terminal lead can be marked lost; lost can be reopened to New Enquiry; Enrolled is terminal.
create function public.crm_move_stage(p_tenant_id uuid, p_lead_id uuid, p_to public.lead_stage, p_actor uuid default null)
returns public.lead_stage
language plpgsql security definer set search_path = ''
as $$
declare
  l public.admission_leads%rowtype;
  v_from int;
  v_to int;
  rank_of constant text[] := array['new_enquiry', 'whatsapp_qualified', 'campus_visit', 'documents', 'enrolled'];
begin
  perform private.require_plugin(p_tenant_id, 'admission_crm');
  select * into l from public.admission_leads x where x.id = p_lead_id and x.tenant_id = p_tenant_id for update;
  if not found then raise exception 'lead not found' using errcode = 'P0404'; end if;
  if l.stage = p_to then return l.stage; end if;
  if l.stage = 'enrolled' then raise exception 'enrolled is terminal' using errcode = '22023'; end if;
  if l.stage = 'lost' then
    if p_to <> 'new_enquiry' then raise exception 'a lost lead can only be reopened' using errcode = '22023'; end if;
  elsif p_to <> 'lost' then
    v_from := array_position(rank_of, l.stage::text);
    v_to := array_position(rank_of, p_to::text);
    if v_to is null or v_to < v_from then raise exception 'pipeline is forward-only' using errcode = '22023'; end if;
  end if;
  update public.admission_leads x set stage = p_to, stage_changed_at = now() where x.id = l.id;
  insert into public.admission_stage_history (tenant_id, lead_id, from_stage, to_stage, actor_id) values (p_tenant_id, l.id, l.stage, p_to, p_actor);
  if p_to = 'enrolled' then
    perform public.emit_domain_event(p_tenant_id, 'admission.lead.enrolled', jsonb_build_object('lead_id', l.id, 'class_applying', l.class_applying), 'admission.lead.enrolled:' || l.id::text);
  end if;
  perform private.audit(p_tenant_id, 'admission.lead.stage_changed', 'admission_lead', l.id::text, jsonb_build_object('from', l.stage, 'to', p_to), p_actor, 'staff');
  return p_to;
end $$;

-- A parent replying on WhatsApp qualifies their newest open enquiry. Returns the lead id, or null if there was none.
create function public.crm_whatsapp_qualify(p_tenant_id uuid, p_phone text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'admission_crm');
  select l.id into v_id from public.admission_leads l
   where l.tenant_id = p_tenant_id and l.phone = p_phone and l.stage = 'new_enquiry'
   order by l.created_at desc limit 1 for update;
  if v_id is null then return null; end if;
  perform public.crm_move_stage(p_tenant_id, v_id, 'whatsapp_qualified', null);
  return v_id;
end $$;

-- Privileges: service_role only.
revoke all on function public.crm_capture_lead(uuid) from public, anon, authenticated;
grant execute on function public.crm_capture_lead(uuid) to service_role;
revoke all on function public.crm_move_stage(uuid, uuid, public.lead_stage, uuid) from public, anon, authenticated;
grant execute on function public.crm_move_stage(uuid, uuid, public.lead_stage, uuid) to service_role;
revoke all on function public.crm_whatsapp_qualify(uuid, text) from public, anon, authenticated;
grant execute on function public.crm_whatsapp_qualify(uuid, text) to service_role;
