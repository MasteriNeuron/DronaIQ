-- DronaIQ Module 2 / 072 — Admissions & Enquiry CRM: leads, sources, duplicate detection, counsellor assignment,
-- follow-up tasks and call logs.
--
-- Builds on 014 (admission_leads, crm_move_stage) and Module 1's versioned forms (069): a website enquiry still arrives as the
-- `admission.lead.created` event and `crm_capture_lead` turns it into a lead, now with source, campaign, attribution,
-- duplicate detection and counsellor assignment. Every write is a SECURITY DEFINER RPC callable by service_role only.
-- SQLSTATEs: P0404 not found, P0409 wrong state, P0403 not allowed / plugin not entitled, 22023 invalid input.

-- ---------------------------------------------------------------------------
-- Role helpers (admissions-specific; the website helpers in 063 stay website-only)
-- ---------------------------------------------------------------------------
create function private.adm_role(p_tenant uuid, p_actor uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role::text from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_actor and m.status = 'active'
$$;
create function private.adm_is_staff(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.adm_role(p_tenant, p_actor) in ('super_admin', 'principal', 'admin_staff'), false)
$$;
create function private.adm_is_approver(p_tenant uuid, p_actor uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.adm_role(p_tenant, p_actor) in ('super_admin', 'principal'), false)
$$;
-- Every Module 2 RPC starts here: plugin entitled, actor is an active staff member of THIS tenant.
create function private.adm_gate(p_tenant uuid, p_actor uuid, p_approver boolean default false) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  if p_actor is null or not private.adm_is_staff(p_tenant, p_actor) then raise exception 'admissions staff only' using errcode = 'P0403'; end if;
  if p_approver and not private.adm_is_approver(p_tenant, p_actor) then raise exception 'principal approval required' using errcode = 'P0403'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.admission_lead_sources (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  source_key text not null,
  name       text not null,
  kind       text not null default 'other',
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  constraint admission_lead_sources_unique unique (tenant_id, source_key),
  constraint admission_lead_sources_tenant_id_id unique (tenant_id, id),
  constraint admission_lead_sources_key check (source_key ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  constraint admission_lead_sources_name check (length(btrim(name)) between 1 and 80),
  constraint admission_lead_sources_kind check (kind in ('website', 'walk_in', 'phone', 'referral', 'campaign', 'event', 'partner', 'other'))
);

create table public.admission_counsellors (
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  user_id          uuid not null,
  is_active        boolean not null default true,
  max_open_leads   integer not null default 60,
  last_assigned_at timestamptz,
  created_at       timestamptz not null default now(),
  primary key (tenant_id, user_id),
  constraint admission_counsellors_cap check (max_open_leads between 1 and 1000)
);

-- Leads gain source, campaign, contact, counsellor and duplicate-merge columns (all optional, so old leads stay valid).
alter table public.admission_leads
  add column email text,
  add column source_id uuid,
  add column campaign_id uuid references public.site_campaigns(id),
  add column attribution jsonb not null default '{}'::jsonb,
  add column counsellor_id uuid,
  add column merged_into uuid,
  add column merged_at timestamptz,
  add column lost_reason text,
  add column privacy_erased_at timestamptz;
alter table public.admission_leads
  add constraint admission_leads_tenant_id_id unique (tenant_id, id),
  add constraint admission_leads_source_fk foreign key (tenant_id, source_id) references public.admission_lead_sources (tenant_id, id),
  add constraint admission_leads_merged_fk foreign key (tenant_id, merged_into) references public.admission_leads (tenant_id, id),
  add constraint admission_leads_email_format check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint admission_leads_merge_not_self check (merged_into is null or merged_into <> id),
  add constraint admission_leads_lost_reason_len check (lost_reason is null or length(lost_reason) <= 300);
create index admission_leads_tenant_counsellor_idx on public.admission_leads (tenant_id, counsellor_id, stage) where merged_into is null;
create index admission_leads_tenant_email_idx on public.admission_leads (tenant_id, lower(email)) where email is not null;
create index admission_leads_tenant_source_idx on public.admission_leads (tenant_id, source_id, created_at desc);

create table public.admission_lead_duplicates (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  lead_id      uuid not null,
  candidate_id uuid not null,
  score        integer not null,
  reasons      jsonb not null default '[]'::jsonb,
  status       text not null default 'pending',
  decided_by   uuid,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  constraint admission_lead_duplicates_unique unique (tenant_id, lead_id, candidate_id),
  constraint admission_lead_duplicates_status check (status in ('pending', 'merged', 'dismissed')),
  constraint admission_lead_duplicates_distinct check (lead_id <> candidate_id),
  constraint admission_lead_duplicates_score check (score between 1 and 200),
  foreign key (tenant_id, lead_id) references public.admission_leads (tenant_id, id) on delete cascade,
  foreign key (tenant_id, candidate_id) references public.admission_leads (tenant_id, id) on delete cascade
);
create index admission_lead_duplicates_status_idx on public.admission_lead_duplicates (tenant_id, status, created_at desc);

create table public.admission_lead_assignments (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  lead_id      uuid not null,
  from_user_id uuid,
  to_user_id   uuid,
  method       text not null,
  actor_id     uuid,
  created_at   timestamptz not null default now(),
  constraint admission_lead_assignments_method check (method in ('auto', 'manual', 'unassigned')),
  foreign key (tenant_id, lead_id) references public.admission_leads (tenant_id, id) on delete cascade
);
create index admission_lead_assignments_lead_idx on public.admission_lead_assignments (tenant_id, lead_id, created_at);
create trigger admission_lead_assignments_append_only before update or delete on public.admission_lead_assignments
  for each row execute function private.append_only();

create table public.admission_followups (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  lead_id      uuid not null,
  kind         text not null default 'call',
  title        text not null,
  due_at       timestamptz not null,
  status       text not null default 'open',
  assigned_to  uuid,
  outcome      text,
  completed_at timestamptz,
  completed_by uuid,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  constraint admission_followups_kind check (kind in ('call', 'visit', 'whatsapp', 'email', 'task')),
  constraint admission_followups_status check (status in ('open', 'done', 'cancelled')),
  constraint admission_followups_title check (length(btrim(title)) between 1 and 160),
  constraint admission_followups_outcome check (outcome is null or length(outcome) <= 1000),
  constraint admission_followups_done_has_time check ((status = 'done') = (completed_at is not null)),
  foreign key (tenant_id, lead_id) references public.admission_leads (tenant_id, id) on delete cascade
);
create index admission_followups_open_idx on public.admission_followups (tenant_id, assigned_to, due_at) where status = 'open';
create index admission_followups_lead_idx on public.admission_followups (tenant_id, lead_id, due_at);

create table public.admission_call_logs (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  lead_id    uuid not null,
  direction  text not null,
  outcome    text not null,
  duration_s integer not null default 0,
  notes      text,
  called_by  uuid,
  called_at  timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint admission_call_logs_direction check (direction in ('inbound', 'outbound')),
  constraint admission_call_logs_outcome check (outcome in ('connected', 'no_answer', 'busy', 'wrong_number', 'callback_requested', 'not_interested', 'voicemail')),
  constraint admission_call_logs_duration check (duration_s between 0 and 14400),
  constraint admission_call_logs_notes check (notes is null or length(notes) <= 2000),
  foreign key (tenant_id, lead_id) references public.admission_leads (tenant_id, id) on delete cascade
);
create index admission_call_logs_lead_idx on public.admission_call_logs (tenant_id, lead_id, called_at desc);
create function private.adm_append_only_erasable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Append-only, except while the privacy-erasure routine has switched the transaction-local flag on.
  if coalesce(current_setting('drona.adm_erasure', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'this table is append-only' using errcode = '42501';
end $$;
revoke all on function private.adm_append_only_erasable() from public, anon, authenticated;
grant execute on function private.adm_append_only_erasable() to service_role;
create trigger admission_call_logs_append_only before update or delete on public.admission_call_logs
  for each row execute function private.adm_append_only_erasable();

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create function private.adm_source_id(p_tenant uuid, p_key text, p_kind text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.admission_lead_sources (tenant_id, source_key, name, kind) values (p_tenant, p_key, initcap(replace(p_key, '_', ' ')), p_kind)
    on conflict (tenant_id, source_key) do nothing returning id into v;
  if v is null then select s.id into v from public.admission_lead_sources s where s.tenant_id = p_tenant and s.source_key = p_key; end if;
  return v;
end $$;

-- Candidate duplicates for one lead: same phone, same e-mail, or same child and class. Never merges by itself.
create function private.adm_dedupe_scan(p_tenant uuid, p_lead uuid) returns integer language plpgsql security definer set search_path = '' as $$
declare l public.admission_leads%rowtype; n integer := 0; r record;
begin
  select * into l from public.admission_leads x where x.tenant_id = p_tenant and x.id = p_lead;
  if not found then return 0; end if;
  for r in
    select c.id,
           (case when c.phone = l.phone then 50 else 0 end) + (case when l.email is not null and lower(c.email) = lower(l.email) then 30 else 0 end)
             + (case when lower(btrim(c.child_name)) = lower(btrim(l.child_name)) and c.class_applying = l.class_applying then 40 else 0 end) as score,
           array_remove(array[case when c.phone = l.phone then 'phone' end,
                              case when l.email is not null and lower(c.email) = lower(l.email) then 'email' end,
                              case when lower(btrim(c.child_name)) = lower(btrim(l.child_name)) and c.class_applying = l.class_applying then 'child_and_class' end], null) as why
      from public.admission_leads c
     where c.tenant_id = p_tenant and c.id <> l.id and c.merged_into is null and c.privacy_erased_at is null
       and (c.phone = l.phone or (l.email is not null and lower(c.email) = lower(l.email))
            or (lower(btrim(c.child_name)) = lower(btrim(l.child_name)) and c.class_applying = l.class_applying))
     order by 2 desc limit 5
  loop
    insert into public.admission_lead_duplicates (tenant_id, lead_id, candidate_id, score, reasons)
      values (p_tenant, l.id, r.id, least(r.score, 200), to_jsonb(r.why)) on conflict (tenant_id, lead_id, candidate_id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Pick the active counsellor with the fewest open leads (under their cap), oldest assignment first. Locks the counsellor rows
-- so two simultaneous enquiries cannot both pick the same slot.
create function private.adm_pick_counsellor(p_tenant uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select c.user_id into v from public.admission_counsellors c
   where c.tenant_id = p_tenant and c.is_active and private.adm_is_staff(p_tenant, c.user_id)
     and (select count(*) from public.admission_leads l where l.tenant_id = p_tenant and l.counsellor_id = c.user_id and l.merged_into is null
            and l.stage not in ('enrolled', 'lost')) < c.max_open_leads
   order by (select count(*) from public.admission_leads l where l.tenant_id = p_tenant and l.counsellor_id = c.user_id and l.merged_into is null
               and l.stage not in ('enrolled', 'lost')), c.last_assigned_at nulls first, c.user_id
   limit 1 for update of c;
  return v;
end $$;

create function private.adm_assign(p_tenant uuid, p_lead uuid, p_to uuid, p_method text, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_from uuid;
begin
  select l.counsellor_id into v_from from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead for update;
  if v_from is not distinct from p_to then return; end if;
  update public.admission_leads l set counsellor_id = p_to where l.tenant_id = p_tenant and l.id = p_lead;
  insert into public.admission_lead_assignments (tenant_id, lead_id, from_user_id, to_user_id, method, actor_id)
    values (p_tenant, p_lead, v_from, p_to, case when p_to is null then 'unassigned' else p_method end, p_actor);
  if p_to is not null then update public.admission_counsellors c set last_assigned_at = now() where c.tenant_id = p_tenant and c.user_id = p_to; end if;
  perform private.audit(p_tenant, 'admission.lead.assigned', 'admission_lead', p_lead::text, jsonb_build_object('from', v_from, 'to', p_to, 'method', p_method), p_actor, 'staff');
end $$;

-- ---------------------------------------------------------------------------
-- Capture: the website enquiry event becomes a lead with source, campaign, attribution, duplicates and a counsellor.
-- Same signature and idempotency as 014 (one event, one lead).
-- ---------------------------------------------------------------------------
create or replace function public.crm_capture_lead(p_event_id uuid)
returns table (lead_id uuid, created boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  e public.domain_events%rowtype;
  v_id uuid; v_src uuid; v_camp uuid; v_attr jsonb := '{}'::jsonb; v_email text; v_cslr uuid;
begin
  select * into e from public.domain_events x where x.id = p_event_id;
  if not found or e.event_type <> 'admission.lead.created' then
    raise exception 'not a lead event' using errcode = '22023';
  end if;
  perform private.require_plugin(e.tenant_id, 'admission_crm');

  select s.campaign_id, s.attribution into v_camp, v_attr from public.site_form_submissions s where s.tenant_id = e.tenant_id and s.event_id = e.id limit 1;
  v_attr := coalesce(v_attr, '{}'::jsonb);
  v_src := private.adm_source_id(e.tenant_id, case when v_camp is not null then 'campaign' else coalesce(nullif(left(e.payload->>'source', 30), ''), 'website') end,
                                 case when v_camp is not null then 'campaign' else 'website' end);
  v_email := lower(nullif(btrim(e.payload->>'email'), ''));
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;

  insert into public.admission_leads (tenant_id, parent_name, phone, child_name, class_applying, source, source_event_id, email, source_id, campaign_id, attribution)
  values (e.tenant_id, left(e.payload->>'parent_name', 80), e.payload->>'phone', left(e.payload->>'child_name', 80),
          left(e.payload->>'class_applying', 20), coalesce(left(e.payload->>'source', 30), 'website'), e.id, v_email, v_src, v_camp, v_attr)
  on conflict (tenant_id, source_event_id) do nothing
  returning id into v_id;

  if v_id is null then
    select l.id into v_id from public.admission_leads l where l.tenant_id = e.tenant_id and l.source_event_id = e.id;
    return query select v_id, false;
    return;
  end if;
  insert into public.admission_stage_history (tenant_id, lead_id, from_stage, to_stage) values (e.tenant_id, v_id, null, 'new_enquiry');
  perform private.audit(e.tenant_id, 'admission.lead.captured', 'admission_lead', v_id::text, jsonb_build_object('source', 'website', 'campaign', v_camp is not null));
  perform private.adm_dedupe_scan(e.tenant_id, v_id);
  v_cslr := private.adm_pick_counsellor(e.tenant_id);
  if v_cslr is not null then perform private.adm_assign(e.tenant_id, v_id, v_cslr, 'auto', null); end if;
  insert into public.admission_followups (tenant_id, lead_id, kind, title, due_at, assigned_to)
    values (e.tenant_id, v_id, 'call', 'First call to the parent', now() + interval '4 hours', v_cslr);
  return query select v_id, true;
end $$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create function public.admission_source_upsert(p_tenant uuid, p_actor uuid, p_key text, p_name text, p_kind text, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  insert into public.admission_lead_sources (tenant_id, source_key, name, kind, is_active) values (p_tenant, p_key, p_name, p_kind, coalesce(p_active, true))
    on conflict (tenant_id, source_key) do update set name = excluded.name, kind = excluded.kind, is_active = excluded.is_active returning id into v;
  perform private.audit(p_tenant, 'admission.source.saved', 'admission_lead_source', v::text, jsonb_build_object('key', p_key), p_actor, 'staff');
  return v;
end $$;

create function public.admission_counsellor_set(p_tenant uuid, p_actor uuid, p_user uuid, p_active boolean, p_max_open integer default 60)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  if not private.adm_is_staff(p_tenant, p_user) then raise exception 'counsellor must be an active staff member of this school' using errcode = '22023'; end if;
  insert into public.admission_counsellors (tenant_id, user_id, is_active, max_open_leads) values (p_tenant, p_user, coalesce(p_active, true), coalesce(p_max_open, 60))
    on conflict (tenant_id, user_id) do update set is_active = excluded.is_active, max_open_leads = excluded.max_open_leads;
  perform private.audit(p_tenant, 'admission.counsellor.set', 'admission_counsellor', p_user::text, jsonb_build_object('active', p_active), p_actor, 'staff');
end $$;

-- A lead entered by staff (walk-in, phone, referral). Idempotent on p_idem so a double click or retry returns the same lead.
create function public.admission_lead_create(p_tenant uuid, p_actor uuid, p_idem text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_src uuid; v_email text; v_dups integer; v_cslr uuid; v_phone text := p_data->>'phone'; v_existing uuid;
begin
  perform private.adm_gate(p_tenant, p_actor);
  if nullif(btrim(coalesce(p_idem, '')), '') is null or length(p_idem) > 80 then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select l.id into v_existing from public.admission_leads l where l.tenant_id = p_tenant and l.source_event_id = private.adm_idem_uuid(p_tenant, p_idem);
  if v_existing is not null then return jsonb_build_object('lead_id', v_existing, 'created', false); end if;
  v_email := lower(nullif(btrim(p_data->>'email'), ''));
  v_src := private.adm_source_id(p_tenant, coalesce(nullif(p_data->>'source', ''), 'walk_in'), case coalesce(nullif(p_data->>'source', ''), 'walk_in') when 'walk_in' then 'walk_in' when 'phone' then 'phone' when 'referral' then 'referral' else 'other' end);
  insert into public.admission_leads (tenant_id, parent_name, phone, child_name, class_applying, source, source_event_id, email, source_id, assigned_to, notes)
  values (p_tenant, left(btrim(p_data->>'parent_name'), 80), v_phone, left(btrim(p_data->>'child_name'), 80), left(btrim(p_data->>'class_applying'), 20),
          coalesce(nullif(p_data->>'source', ''), 'walk_in'), private.adm_idem_uuid(p_tenant, p_idem), v_email, v_src, null, left(p_data->>'notes', 1000))
  returning id into v_id;
  insert into public.admission_stage_history (tenant_id, lead_id, from_stage, to_stage, actor_id) values (p_tenant, v_id, null, 'new_enquiry', p_actor);
  v_dups := private.adm_dedupe_scan(p_tenant, v_id);
  v_cslr := coalesce(nullif(p_data->>'counsellor_id', '')::uuid, private.adm_pick_counsellor(p_tenant));
  if v_cslr is not null then
    if not private.adm_is_staff(p_tenant, v_cslr) then raise exception 'counsellor must be an active staff member of this school' using errcode = '22023'; end if;
    perform private.adm_assign(p_tenant, v_id, v_cslr, case when p_data ? 'counsellor_id' then 'manual' else 'auto' end, p_actor);
    insert into public.admission_followups (tenant_id, lead_id, kind, title, due_at, assigned_to) values (p_tenant, v_id, 'call', 'First call to the parent', now() + interval '4 hours', v_cslr);
  end if;
  perform private.audit(p_tenant, 'admission.lead.created', 'admission_lead', v_id::text, jsonb_build_object('source', coalesce(p_data->>'source', 'walk_in')), p_actor, 'staff');
  return jsonb_build_object('lead_id', v_id, 'created', true, 'duplicates', v_dups);
end $$;

-- A stable uuid from (tenant, idempotency key): lets a staff-entered lead reuse the (tenant, source_event_id) unique constraint.
create function private.adm_idem_uuid(p_tenant uuid, p_idem text) returns uuid language sql immutable set search_path = '' as $$
  select (substr(md5('adm-lead:' || p_tenant::text || ':' || p_idem), 1, 8) || '-' || substr(md5('adm-lead:' || p_tenant::text || ':' || p_idem), 9, 4) || '-4' ||
          substr(md5('adm-lead:' || p_tenant::text || ':' || p_idem), 14, 3) || '-a' || substr(md5('adm-lead:' || p_tenant::text || ':' || p_idem), 18, 3) || '-' ||
          substr(md5('adm-lead:' || p_tenant::text || ':' || p_idem), 21, 12))::uuid
$$;

create function public.admission_lead_assign(p_tenant uuid, p_actor uuid, p_lead uuid, p_to uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  if not exists (select 1 from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead and l.merged_into is null) then raise exception 'lead not found' using errcode = 'P0404'; end if;
  if p_to is not null and not private.adm_is_staff(p_tenant, p_to) then raise exception 'counsellor must be an active staff member of this school' using errcode = '22023'; end if;
  perform private.adm_assign(p_tenant, p_lead, p_to, 'manual', p_actor);
end $$;

create function public.admission_lead_mark_lost(p_tenant uuid, p_actor uuid, p_lead uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  if nullif(btrim(coalesce(p_reason, '')), '') is null or length(p_reason) > 300 then raise exception 'a reason is required (300 characters at most)' using errcode = '22023'; end if;
  perform public.crm_move_stage(p_tenant, p_lead, 'lost'::public.lead_stage, p_actor);
  update public.admission_leads l set lost_reason = btrim(p_reason) where l.tenant_id = p_tenant and l.id = p_lead;
  update public.admission_followups f set status = 'cancelled' where f.tenant_id = p_tenant and f.lead_id = p_lead and f.status = 'open';
end $$;

-- Resolve a duplicate candidate. 'merged' folds the NEWER lead into the OLDER one (history, calls and follow-ups move across).
create function public.admission_duplicate_resolve(p_tenant uuid, p_actor uuid, p_dup uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.admission_lead_duplicates%rowtype; a public.admission_leads%rowtype; b public.admission_leads%rowtype; keep uuid; drop_ uuid;
begin
  perform private.adm_gate(p_tenant, p_actor);
  if p_decision not in ('merged', 'dismissed') then raise exception 'decision must be merged or dismissed' using errcode = '22023'; end if;
  select * into d from public.admission_lead_duplicates x where x.tenant_id = p_tenant and x.id = p_dup for update;
  if not found then raise exception 'duplicate record not found' using errcode = 'P0404'; end if;
  if d.status <> 'pending' then return jsonb_build_object('status', d.status, 'idempotent', true); end if;
  if p_decision = 'dismissed' then
    update public.admission_lead_duplicates x set status = 'dismissed', decided_by = p_actor, decided_at = now() where x.id = d.id;
    return jsonb_build_object('status', 'dismissed');
  end if;
  -- lock both leads in id order so two opposite merges cannot deadlock
  perform 1 from public.admission_leads x where x.tenant_id = p_tenant and x.id in (d.lead_id, d.candidate_id) order by x.id for update;
  select * into a from public.admission_leads x where x.tenant_id = p_tenant and x.id = d.lead_id;
  select * into b from public.admission_leads x where x.tenant_id = p_tenant and x.id = d.candidate_id;
  if a.merged_into is not null or b.merged_into is not null then raise exception 'one of the leads is already merged' using errcode = 'P0409'; end if;
  if a.stage = 'enrolled' and b.stage = 'enrolled' then raise exception 'two enrolled leads cannot be merged' using errcode = 'P0409'; end if;
  if a.created_at <= b.created_at then keep := a.id; drop_ := b.id; else keep := b.id; drop_ := a.id; end if;
  update public.admission_followups f set lead_id = keep where f.tenant_id = p_tenant and f.lead_id = drop_;
  -- history tables are append-only: they keep pointing at the merged lead, which stays readable
  update public.admission_leads l set merged_into = keep, merged_at = now(), counsellor_id = null where l.tenant_id = p_tenant and l.id = drop_;
  update public.admission_lead_duplicates x set status = 'merged', decided_by = p_actor, decided_at = now() where x.id = d.id;
  update public.admission_lead_duplicates x set status = 'dismissed', decided_by = p_actor, decided_at = now()
   where x.tenant_id = p_tenant and x.status = 'pending' and (x.lead_id = drop_ or x.candidate_id = drop_);
  perform private.audit(p_tenant, 'admission.lead.merged', 'admission_lead', drop_::text, jsonb_build_object('into', keep), p_actor, 'staff');
  return jsonb_build_object('status', 'merged', 'kept', keep, 'merged', drop_);
end $$;

create function public.admission_followup_create(p_tenant uuid, p_actor uuid, p_lead uuid, p_kind text, p_title text, p_due_at timestamptz, p_assigned_to uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; v_to uuid;
begin
  perform private.adm_gate(p_tenant, p_actor);
  if not exists (select 1 from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead and l.merged_into is null) then raise exception 'lead not found' using errcode = 'P0404'; end if;
  v_to := coalesce(p_assigned_to, (select l.counsellor_id from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead), p_actor);
  if not private.adm_is_staff(p_tenant, v_to) then raise exception 'assignee must be an active staff member of this school' using errcode = '22023'; end if;
  insert into public.admission_followups (tenant_id, lead_id, kind, title, due_at, assigned_to, created_by) values (p_tenant, p_lead, p_kind, btrim(p_title), p_due_at, v_to, p_actor) returning id into v;
  return v;
end $$;

create function public.admission_followup_complete(p_tenant uuid, p_actor uuid, p_id uuid, p_outcome text default null, p_cancel boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare f public.admission_followups%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into f from public.admission_followups x where x.tenant_id = p_tenant and x.id = p_id for update;
  if not found then raise exception 'follow-up not found' using errcode = 'P0404'; end if;
  if f.status <> 'open' then return f.status; end if;
  if coalesce(p_cancel, false) then
    update public.admission_followups x set status = 'cancelled' where x.id = f.id;
    return 'cancelled';
  end if;
  update public.admission_followups x set status = 'done', completed_at = now(), completed_by = p_actor, outcome = left(p_outcome, 1000) where x.id = f.id;
  return 'done';
end $$;

create function public.admission_call_log_add(p_tenant uuid, p_actor uuid, p_lead uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; v_outcome text := p_data->>'outcome'; v_next timestamptz := nullif(p_data->>'next_follow_up_at', '')::timestamptz;
begin
  perform private.adm_gate(p_tenant, p_actor);
  if not exists (select 1 from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead and l.merged_into is null) then raise exception 'lead not found' using errcode = 'P0404'; end if;
  insert into public.admission_call_logs (tenant_id, lead_id, direction, outcome, duration_s, notes, called_by, called_at)
    values (p_tenant, p_lead, coalesce(p_data->>'direction', 'outbound'), v_outcome, coalesce((p_data->>'duration_s')::integer, 0), left(p_data->>'notes', 2000), p_actor,
            coalesce(nullif(p_data->>'called_at', '')::timestamptz, now()))
    returning id into v;
  if v_next is not null or v_outcome in ('no_answer', 'busy', 'voicemail', 'callback_requested') then
    insert into public.admission_followups (tenant_id, lead_id, kind, title, due_at, assigned_to, created_by)
      values (p_tenant, p_lead, 'call', 'Call back', coalesce(v_next, now() + interval '1 day'),
              coalesce((select l.counsellor_id from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead), p_actor), p_actor);
  end if;
  return v;
end $$;

create function public.admission_lead_list(p_tenant uuid, p_filters jsonb, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select count(*) into v_total from public.admission_leads l
   where l.tenant_id = p_tenant and l.merged_into is null and l.privacy_erased_at is null
     and (p_filters->>'stage' is null or l.stage::text = p_filters->>'stage')
     and (p_filters->>'counsellor_id' is null or l.counsellor_id = (p_filters->>'counsellor_id')::uuid)
     and (p_filters->>'source_id' is null or l.source_id = (p_filters->>'source_id')::uuid)
     and (p_filters->>'q' is null or l.parent_name ilike '%' || (p_filters->>'q') || '%' or l.child_name ilike '%' || (p_filters->>'q') || '%' or l.phone like '%' || (p_filters->>'q') || '%');
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_rows from (
    select l.id, l.parent_name, l.phone, l.email, l.child_name, l.class_applying, l.stage, l.source_id, l.campaign_id, l.counsellor_id, l.created_at, l.stage_changed_at,
           (select count(*) from public.admission_lead_duplicates d where d.tenant_id = l.tenant_id and d.lead_id = l.id and d.status = 'pending') as pending_duplicates,
           (select min(f.due_at) from public.admission_followups f where f.tenant_id = l.tenant_id and f.lead_id = l.id and f.status = 'open') as next_follow_up_at
      from public.admission_leads l
     where l.tenant_id = p_tenant and l.merged_into is null and l.privacy_erased_at is null
       and (p_filters->>'stage' is null or l.stage::text = p_filters->>'stage')
       and (p_filters->>'counsellor_id' is null or l.counsellor_id = (p_filters->>'counsellor_id')::uuid)
       and (p_filters->>'source_id' is null or l.source_id = (p_filters->>'source_id')::uuid)
       and (p_filters->>'q' is null or l.parent_name ilike '%' || (p_filters->>'q') || '%' or l.child_name ilike '%' || (p_filters->>'q') || '%' or l.phone like '%' || (p_filters->>'q') || '%')
     order by l.created_at desc, l.id limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) t;
  return jsonb_build_object('items', v_rows, 'total', v_total);
end $$;

create function public.admission_lead_get(p_tenant uuid, p_lead uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select to_jsonb(l) || jsonb_build_object(
      'history', (select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at), '[]'::jsonb) from public.admission_stage_history h where h.tenant_id = l.tenant_id and h.lead_id = l.id),
      'assignments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb) from public.admission_lead_assignments a where a.tenant_id = l.tenant_id and a.lead_id = l.id),
      'followups', (select coalesce(jsonb_agg(to_jsonb(f) order by f.due_at), '[]'::jsonb) from public.admission_followups f where f.tenant_id = l.tenant_id and f.lead_id = l.id),
      'calls', (select coalesce(jsonb_agg(to_jsonb(c) order by c.called_at desc), '[]'::jsonb) from public.admission_call_logs c where c.tenant_id = l.tenant_id and c.lead_id = l.id),
      'duplicates', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.admission_lead_duplicates d where d.tenant_id = l.tenant_id and d.lead_id = l.id))
    into r from public.admission_leads l where l.tenant_id = p_tenant and l.id = p_lead and l.privacy_erased_at is null;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Row level security and privileges (generated block: tables, then function privileges)
-- ---------------------------------------------------------------------------
alter table public.admission_lead_sources enable row level security;
alter table public.admission_lead_sources force row level security;
revoke all on public.admission_lead_sources from public, anon, authenticated;
grant select on public.admission_lead_sources to authenticated;
grant select, insert, update, delete on public.admission_lead_sources to service_role;
create policy admission_lead_sources_staff_select on public.admission_lead_sources for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_counsellors enable row level security;
alter table public.admission_counsellors force row level security;
revoke all on public.admission_counsellors from public, anon, authenticated;
grant select on public.admission_counsellors to authenticated;
grant select, insert, update, delete on public.admission_counsellors to service_role;
create policy admission_counsellors_staff_select on public.admission_counsellors for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_lead_duplicates enable row level security;
alter table public.admission_lead_duplicates force row level security;
revoke all on public.admission_lead_duplicates from public, anon, authenticated;
grant select on public.admission_lead_duplicates to authenticated;
grant select, insert, update, delete on public.admission_lead_duplicates to service_role;
create policy admission_lead_duplicates_staff_select on public.admission_lead_duplicates for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_lead_assignments enable row level security;
alter table public.admission_lead_assignments force row level security;
revoke all on public.admission_lead_assignments from public, anon, authenticated;
grant select on public.admission_lead_assignments to authenticated;
grant select, insert on public.admission_lead_assignments to service_role;
create policy admission_lead_assignments_staff_select on public.admission_lead_assignments for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_followups enable row level security;
alter table public.admission_followups force row level security;
revoke all on public.admission_followups from public, anon, authenticated;
grant select on public.admission_followups to authenticated;
grant select, insert, update, delete on public.admission_followups to service_role;
create policy admission_followups_staff_select on public.admission_followups for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_call_logs enable row level security;
alter table public.admission_call_logs force row level security;
revoke all on public.admission_call_logs from public, anon, authenticated;
grant select on public.admission_call_logs to authenticated;
grant select, insert on public.admission_call_logs to service_role;
create policy admission_call_logs_staff_select on public.admission_call_logs for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
revoke all on function private.adm_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_role(uuid, uuid) to service_role;
revoke all on function private.adm_is_staff(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_is_staff(uuid, uuid) to service_role;
revoke all on function private.adm_is_approver(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_is_approver(uuid, uuid) to service_role;
revoke all on function private.adm_gate(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function private.adm_gate(uuid, uuid, boolean) to service_role;
revoke all on function private.adm_source_id(uuid, text, text) from public, anon, authenticated;
grant execute on function private.adm_source_id(uuid, text, text) to service_role;
revoke all on function private.adm_dedupe_scan(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_dedupe_scan(uuid, uuid) to service_role;
revoke all on function private.adm_pick_counsellor(uuid) from public, anon, authenticated;
grant execute on function private.adm_pick_counsellor(uuid) to service_role;
revoke all on function private.adm_assign(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.adm_assign(uuid, uuid, uuid, text, uuid) to service_role;
revoke all on function public.crm_capture_lead(uuid) from public, anon, authenticated;
grant execute on function public.crm_capture_lead(uuid) to service_role;
revoke all on function public.admission_source_upsert(uuid, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.admission_source_upsert(uuid, uuid, text, text, text, boolean) to service_role;
revoke all on function public.admission_counsellor_set(uuid, uuid, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.admission_counsellor_set(uuid, uuid, uuid, boolean, integer) to service_role;
revoke all on function public.admission_lead_create(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.admission_lead_create(uuid, uuid, text, jsonb) to service_role;
revoke all on function private.adm_idem_uuid(uuid, text) from public, anon, authenticated;
grant execute on function private.adm_idem_uuid(uuid, text) to service_role;
revoke all on function public.admission_lead_assign(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_lead_assign(uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.admission_lead_mark_lost(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_lead_mark_lost(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_duplicate_resolve(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_duplicate_resolve(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_followup_create(uuid, uuid, uuid, text, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.admission_followup_create(uuid, uuid, uuid, text, text, timestamptz, uuid) to service_role;
revoke all on function public.admission_followup_complete(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admission_followup_complete(uuid, uuid, uuid, text, boolean) to service_role;
revoke all on function public.admission_call_log_add(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admission_call_log_add(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_lead_list(uuid, jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.admission_lead_list(uuid, jsonb, integer, integer) to service_role;
revoke all on function public.admission_lead_get(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_lead_get(uuid, uuid) to service_role;
