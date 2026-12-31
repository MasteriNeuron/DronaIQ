-- DronaIQ Module 2 / 075 — Seats and capacity, allocation, offers, waitlist, application fees (Module 11), the approved
-- admission hand-off to the student record (Module 3), parent communication (Module 18), the workflow state machine,
-- dashboards, and privacy / retention.
--
-- Module 2 never creates a student, a payment or a message itself. It writes durable, idempotent hand-off rows; the ports in
-- lib/modules/admissions-pipeline/ports.ts carry them to Modules 3, 11 and 18 and fail closed until those modules exist.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table public.admission_settings (
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  offer_valid_hours       integer not null default 72,
  applicant_link_hours    integer not null default 168,
  application_fee_paise   integer not null default 0,
  lead_retention_days     integer not null default 730,
  application_retention_days integer not null default 1095,
  updated_by              uuid,
  updated_at              timestamptz not null default now(),
  primary key (tenant_id),
  constraint admission_settings_offer check (offer_valid_hours between 1 and 720),
  constraint admission_settings_link check (applicant_link_hours between 1 and 720),
  constraint admission_settings_fee check (application_fee_paise between 0 and 10000000),
  constraint admission_settings_lead_ret check (lead_retention_days between 90 and 3650),
  constraint admission_settings_app_ret check (application_retention_days between 180 and 3650)
);

-- ---------------------------------------------------------------------------
-- Seats, offers, waitlist
-- ---------------------------------------------------------------------------
create table public.admission_seat_matrix (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  academic_session_id uuid not null,
  class_id            uuid not null,
  category            text not null default 'general',
  seats               integer not null,
  updated_by          uuid,
  updated_at          timestamptz not null default now(),
  constraint admission_seat_matrix_unique unique (tenant_id, academic_session_id, class_id, category),
  constraint admission_seat_matrix_category check (category ~ '^[a-z][a-z0-9_]{1,29}$'),
  constraint admission_seat_matrix_seats check (seats between 0 and 2000),
  foreign key (tenant_id, academic_session_id) references public.academic_sessions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, class_id) references public.classes (tenant_id, id) on delete cascade
);

create table public.admission_approval_consumption (
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  approval_id uuid not null,
  consumed_at timestamptz not null default now(),
  consumed_by uuid,
  primary key (tenant_id, approval_id),
  foreign key (tenant_id, approval_id) references public.admission_approvals (tenant_id, id) on delete cascade
);

create table public.admission_offers (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  category       text not null default 'general',
  status         text not null default 'offered',
  offered_by     uuid,
  offered_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  responded_at   timestamptz,
  response_via   text,
  response_note  text,
  via_waitlist   boolean not null default false,
  constraint admission_offers_status check (status in ('offered', 'accepted', 'declined', 'expired', 'withdrawn', 'enrolled')),
  constraint admission_offers_via check (response_via is null or response_via in ('staff', 'applicant', 'system')),
  constraint admission_offers_note check (response_note is null or length(response_note) <= 300),
  constraint admission_offers_responded check ((status in ('offered')) = (responded_at is null) or status in ('withdrawn', 'enrolled')),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
-- one live offer per application; offers that hold a seat are offered, accepted or enrolled
create unique index admission_offers_one_live on public.admission_offers (tenant_id, application_id) where status in ('offered', 'accepted', 'enrolled');
create index admission_offers_expiry_idx on public.admission_offers (tenant_id, expires_at) where status = 'offered';
create index admission_offers_seat_idx on public.admission_offers (tenant_id, category, status);

create table public.admission_waitlist (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  list_id        uuid,
  category       text not null default 'general',
  position       integer not null,
  status         text not null default 'waiting',
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz,
  constraint admission_waitlist_status check (status in ('waiting', 'promoted', 'removed')),
  constraint admission_waitlist_position check (position >= 1),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create unique index admission_waitlist_one_waiting on public.admission_waitlist (tenant_id, application_id) where status = 'waiting';
create index admission_waitlist_order_idx on public.admission_waitlist (tenant_id, category, position) where status = 'waiting';

-- ---------------------------------------------------------------------------
-- Fees (Module 11 owns money; this records the charge and the verified outcome only)
-- ---------------------------------------------------------------------------
create table public.admission_fee_charges (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  application_id  uuid not null,
  amount_paise    integer not null,
  status          text not null default 'pending',
  order_ref       text,
  payment_ref     text,
  idempotency_key text not null,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  constraint admission_fee_charges_status check (status in ('pending', 'paid', 'waived', 'cancelled')),
  constraint admission_fee_charges_amount check (amount_paise between 1 and 10000000),
  constraint admission_fee_charges_idem unique (tenant_id, idempotency_key),
  constraint admission_fee_charges_payment unique (tenant_id, payment_ref),
  constraint admission_fee_charges_paid check ((status = 'paid') = (payment_ref is not null and paid_at is not null)),
  constraint admission_fee_charges_ref_len check (coalesce(length(order_ref), 0) <= 80 and coalesce(length(payment_ref), 0) <= 80),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade
);
create unique index admission_fee_charges_one_open on public.admission_fee_charges (tenant_id, application_id) where status in ('pending', 'paid');

-- ---------------------------------------------------------------------------
-- Hand-off to the student record (Module 3) and parent communication (Module 18)
-- ---------------------------------------------------------------------------
create table public.admission_handoffs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  application_id   uuid not null,
  contract_version text not null default 'sis.admission_handoff.v1',
  status           text not null default 'pending',
  payload          jsonb not null,
  attempts         integer not null default 0,
  next_attempt_at  timestamptz not null default now(),
  lease_until      timestamptz,
  student_id       uuid,
  last_error       text,
  idempotency_key  text not null,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  confirmed_at     timestamptz,
  constraint admission_handoffs_application unique (tenant_id, application_id),
  constraint admission_handoffs_idem unique (tenant_id, idempotency_key),
  constraint admission_handoffs_status check (status in ('pending', 'confirmed', 'dead')),
  constraint admission_handoffs_confirmed check ((status = 'confirmed') = (student_id is not null and confirmed_at is not null)),
  constraint admission_handoffs_error_len check (last_error is null or length(last_error) <= 300),
  foreign key (tenant_id, application_id) references public.admission_applications (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete set null (student_id)
);
create index admission_handoffs_due_idx on public.admission_handoffs (next_attempt_at) where status = 'pending';

create table public.admission_comms_outbox (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  application_id  uuid,
  lead_id         uuid,
  template_key    text not null,
  params          jsonb not null default '{}'::jsonb,
  status          text not null default 'pending',
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_until     timestamptz,
  last_error      text,
  idempotency_key text not null,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  constraint admission_comms_outbox_idem unique (tenant_id, idempotency_key),
  constraint admission_comms_outbox_status check (status in ('pending', 'sent', 'skipped', 'dead')),
  constraint admission_comms_outbox_template check (template_key ~ '^[a-z][a-z0-9_]{2,59}$'),
  constraint admission_comms_outbox_target check (application_id is not null or lead_id is not null),
  constraint admission_comms_outbox_error_len check (last_error is null or length(last_error) <= 300)
);
create index admission_comms_outbox_due_idx on public.admission_comms_outbox (next_attempt_at) where status = 'pending';
create index admission_comms_outbox_tenant_idx on public.admission_comms_outbox (tenant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.adm_settings(p_tenant uuid) returns public.admission_settings language sql security definer set search_path = '' as $$
  with ins as (insert into public.admission_settings (tenant_id) values (p_tenant) on conflict (tenant_id) do nothing returning *)
  select * from ins union all select s.* from public.admission_settings s where s.tenant_id = p_tenant limit 1
$$;

create function private.adm_comms(p_tenant uuid, p_app uuid, p_lead uuid, p_key text, p_params jsonb, p_idem text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admission_comms_outbox (tenant_id, application_id, lead_id, template_key, params, idempotency_key) values (p_tenant, p_app, p_lead, p_key, coalesce(p_params, '{}'::jsonb), p_idem)
    on conflict (tenant_id, idempotency_key) do nothing;
end $$;

-- An approved approval can be used exactly once.
create function private.adm_consume_approval(p_tenant uuid, p_app uuid, p_action text, p_approval uuid, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.admission_approvals x where x.tenant_id = p_tenant and x.id = p_approval and x.application_id = p_app and x.action = p_action and x.status = 'approved') then
    raise exception 'an approved % request is required', p_action using errcode = 'P0403';
  end if;
  begin
    insert into public.admission_approval_consumption (tenant_id, approval_id, consumed_by) values (p_tenant, p_approval, p_actor);
  exception when unique_violation then raise exception 'this approval was already used' using errcode = 'P0409';
  end;
end $$;

create function private.adm_set_status(p_tenant uuid, p_app uuid, p_from text, p_to text, p_reason text, p_actor uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.admission_applications a set status = p_to, updated_at = now(), decided_reason = case when p_to in ('rejected', 'withdrawn', 'waitlisted') then left(p_reason, 500) else a.decided_reason end where a.tenant_id = p_tenant and a.id = p_app;
  perform private.adm_app_hist(p_tenant, p_app, p_from, p_to, p_reason, p_actor);
end $$;

-- Seats held in a category: live offers (offered, accepted, enrolled).
create function private.adm_held(p_tenant uuid, p_session uuid, p_class uuid, p_category text) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.admission_offers o join public.admission_applications a on a.tenant_id = o.tenant_id and a.id = o.application_id
   where o.tenant_id = p_tenant and a.academic_session_id = p_session and a.target_class_id = p_class and o.category = p_category and o.status in ('offered', 'accepted', 'enrolled')
$$;

-- Give a seat to one application (caller holds the seat-matrix row lock). Returns the offer id.
create function private.adm_issue_offer(p_tenant uuid, p_app uuid, p_category text, p_actor uuid, p_via_waitlist boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; a public.admission_applications%rowtype; s public.admission_settings;
begin
  s := private.adm_settings(p_tenant);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app;
  insert into public.admission_offers (tenant_id, application_id, category, offered_by, expires_at, via_waitlist) values (p_tenant, p_app, p_category, p_actor, now() + make_interval(hours => s.offer_valid_hours), p_via_waitlist) returning id into v;
  perform private.adm_set_status(p_tenant, p_app, a.status, 'seat_offered', case when p_via_waitlist then 'seat offered from the waitlist' else 'seat offered' end, p_actor);
  perform private.adm_comms(p_tenant, p_app, a.enquiry_id, 'admission_offer_made', jsonb_build_object('offer_id', v, 'expires_at', now() + make_interval(hours => s.offer_valid_hours)), 'offer-made:' || v::text);
  perform public.emit_domain_event(p_tenant, 'admission.offer.made', jsonb_build_object('application_id', p_app, 'offer_id', v), 'admission.offer.made:' || v::text);
  return v;
end $$;

-- After a seat frees up, offer it to the first waiting application of the same class and category.
create function private.adm_promote_waitlist(p_tenant uuid, p_session uuid, p_class uuid, p_category text) returns uuid language plpgsql security definer set search_path = '' as $$
declare w record; seats integer; v uuid;
begin
  select m.seats into seats from public.admission_seat_matrix m where m.tenant_id = p_tenant and m.academic_session_id = p_session and m.class_id = p_class and m.category = p_category for update;
  if seats is null or private.adm_held(p_tenant, p_session, p_class, p_category) >= seats then return null; end if;
  select q.* into w from public.admission_waitlist q join public.admission_applications a on a.tenant_id = q.tenant_id and a.id = q.application_id
   where q.tenant_id = p_tenant and q.status = 'waiting' and q.category = p_category and a.academic_session_id = p_session and a.target_class_id = p_class and a.status = 'waitlisted'
   order by q.position limit 1 for update of q;
  if not found then return null; end if;
  update public.admission_waitlist q set status = 'promoted', resolved_at = now() where q.id = w.id;
  v := private.adm_issue_offer(p_tenant, w.application_id, p_category, null, true);
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Seat matrix and settings
-- ---------------------------------------------------------------------------
create function public.admission_seats_set(p_tenant uuid, p_actor uuid, p_session uuid, p_class uuid, p_category text, p_seats integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_total integer; v_cap integer; v_cap_known boolean; v_held integer;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  if p_seats is null or p_seats < 0 or p_seats > 5000 then raise exception 'seats must be between 0 and 5000' using errcode = '22023'; end if;
  v_held := private.adm_held(p_tenant, p_session, p_class, coalesce(p_category, 'general'));
  if p_seats < v_held then raise exception 'cannot reduce below the % seats already held', v_held using errcode = 'P0413'; end if;
  select coalesce(sum(s.capacity), 0), bool_and(s.capacity is not null) into v_cap, v_cap_known from public.sections s where s.tenant_id = p_tenant and s.class_id = p_class;
  select coalesce(sum(m.seats), 0) - coalesce(sum(m.seats) filter (where m.category = coalesce(p_category, 'general')), 0) + p_seats into v_total
    from public.admission_seat_matrix m where m.tenant_id = p_tenant and m.academic_session_id = p_session and m.class_id = p_class;
  if coalesce(v_cap_known, false) and v_total > v_cap then raise exception 'seat matrix (% seats) exceeds the class capacity (% seats)', v_total, v_cap using errcode = 'P0413'; end if;
  insert into public.admission_seat_matrix (tenant_id, academic_session_id, class_id, category, seats, updated_by) values (p_tenant, p_session, p_class, coalesce(p_category, 'general'), p_seats, p_actor)
    on conflict (tenant_id, academic_session_id, class_id, category) do update set seats = excluded.seats, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_tenant, 'admission.seats.set', 'admission_seat_matrix', p_class::text, jsonb_build_object('category', coalesce(p_category, 'general'), 'seats', p_seats), p_actor, 'staff');
  -- more seats may release the waitlist
  loop exit when private.adm_promote_waitlist(p_tenant, p_session, p_class, coalesce(p_category, 'general')) is null; end loop;
  return jsonb_build_object('seats', p_seats, 'held', v_held, 'class_total', v_total);
end $$;

create function public.admission_settings_save(p_tenant uuid, p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.admission_settings;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  s := private.adm_settings(p_tenant);
  update public.admission_settings x set offer_valid_hours = coalesce((p_data->>'offer_valid_hours')::integer, x.offer_valid_hours), applicant_link_hours = coalesce((p_data->>'applicant_link_hours')::integer, x.applicant_link_hours),
         application_fee_paise = coalesce((p_data->>'application_fee_paise')::integer, x.application_fee_paise), lead_retention_days = coalesce((p_data->>'lead_retention_days')::integer, x.lead_retention_days),
         application_retention_days = coalesce((p_data->>'application_retention_days')::integer, x.application_retention_days), updated_by = p_actor, updated_at = now()
   where x.tenant_id = p_tenant;
  perform private.audit(p_tenant, 'admission.settings.saved', 'admission_settings', p_tenant::text, p_data, p_actor, 'staff');
  return to_jsonb((select x from public.admission_settings x where x.tenant_id = p_tenant));
end $$;

-- ---------------------------------------------------------------------------
-- Workflow transitions (everything that is not an offer, a fee or the hand-off)
-- ---------------------------------------------------------------------------
create function public.admission_application_transition(p_tenant uuid, p_actor uuid, p_app uuid, p_to text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; ok boolean; v_cat text; v_offer public.admission_offers%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status = p_to then return jsonb_build_object('status', a.status, 'idempotent', true); end if;
  ok := case a.status
    when 'draft' then p_to in ('withdrawn')
    when 'submitted' then p_to in ('under_review', 'rejected', 'withdrawn')
    when 'under_review' then p_to in ('shortlisted', 'waitlisted', 'rejected', 'withdrawn')
    when 'shortlisted' then p_to in ('under_review', 'waitlisted', 'rejected', 'withdrawn')
    when 'waitlisted' then p_to in ('under_review', 'rejected', 'withdrawn')
    when 'seat_offered' then p_to in ('rejected', 'withdrawn')
    when 'offer_accepted' then p_to in ('rejected', 'withdrawn')
    else false end;
  if not ok then raise exception 'cannot move an application from % to %', a.status, p_to using errcode = 'P0409'; end if;
  if p_to in ('rejected', 'withdrawn') and nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_to = 'shortlisted' and not private.adm_docs_complete(p_tenant, a.id) then raise exception 'mandatory documents are not yet verified' using errcode = 'P0409'; end if;
  -- leaving a seat: the offer closes and the next waiting application is offered the seat
  select * into v_offer from public.admission_offers o where o.tenant_id = p_tenant and o.application_id = a.id and o.status in ('offered', 'accepted') for update;
  if found and p_to in ('rejected', 'withdrawn') then
    update public.admission_offers o set status = 'withdrawn', responded_at = now(), response_via = 'staff', response_note = left(p_reason, 300) where o.id = v_offer.id;
  end if;
  update public.admission_waitlist q set status = 'removed', resolved_at = now() where q.tenant_id = p_tenant and q.application_id = a.id and q.status = 'waiting' and p_to in ('rejected', 'withdrawn', 'under_review');
  perform private.adm_set_status(p_tenant, a.id, a.status, p_to, p_reason, p_actor);
  if p_to = 'rejected' then perform private.adm_comms(p_tenant, a.id, a.enquiry_id, 'admission_application_rejected', '{}'::jsonb, 'rejected:' || a.id::text); end if;
  if v_offer.id is not null and p_to in ('rejected', 'withdrawn') then
    loop exit when private.adm_promote_waitlist(p_tenant, a.academic_session_id, a.target_class_id, v_offer.category) is null; end loop;
  end if;
  perform private.audit(p_tenant, 'admission.application.' || p_to, 'admission_application', a.id::text, jsonb_build_object('from', a.status), p_actor, 'staff');
  return jsonb_build_object('status', p_to);
end $$;

-- ---------------------------------------------------------------------------
-- Offers: bulk allocation by published merit list, single offer, response, expiry
-- ---------------------------------------------------------------------------
create function public.admission_allocate(p_tenant uuid, p_actor uuid, p_list uuid, p_category text default 'general')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.admission_merit_lists%rowtype; p public.admission_merit_policies%rowtype; seats integer; e record; v_offered integer := 0; v_wait integer := 0; v_pos integer; v_cat text := coalesce(p_category, 'general');
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into l from public.admission_merit_lists x where x.tenant_id = p_tenant and x.id = p_list;
  if not found then raise exception 'merit list not found' using errcode = 'P0404'; end if;
  if l.status <> 'published' then raise exception 'seats are allocated from a published merit list' using errcode = 'P0409'; end if;
  select * into p from public.admission_merit_policies x where x.tenant_id = p_tenant and x.id = l.policy_id;
  select m.seats into seats from public.admission_seat_matrix m where m.tenant_id = p_tenant and m.academic_session_id = p.academic_session_id and m.class_id = p.class_id and m.category = v_cat for update;
  if seats is null then raise exception 'no seats are configured for % in this class', v_cat using errcode = 'P0413'; end if;
  select coalesce(max(q.position), 0) into v_pos from public.admission_waitlist q where q.tenant_id = p_tenant and q.category = v_cat;
  for e in select en.application_id, a.status, a.enquiry_id from public.admission_merit_entries en join public.admission_applications a on a.tenant_id = en.tenant_id and a.id = en.application_id
            where en.tenant_id = p_tenant and en.list_id = l.id and en.eligible and a.status in ('submitted', 'under_review', 'shortlisted')
              and coalesce(nullif(a.applicant_json->>'seat_category', ''), 'general') = v_cat
            order by en.rank loop
    if private.adm_held(p_tenant, p.academic_session_id, p.class_id, v_cat) < seats then
      perform private.adm_issue_offer(p_tenant, e.application_id, v_cat, p_actor, false);
      v_offered := v_offered + 1;
    else
      v_pos := v_pos + 1;
      insert into public.admission_waitlist (tenant_id, application_id, list_id, category, position) values (p_tenant, e.application_id, l.id, v_cat, v_pos);
      perform private.adm_set_status(p_tenant, e.application_id, e.status, 'waitlisted', 'no seat available at this rank', p_actor);
      perform private.adm_comms(p_tenant, e.application_id, e.enquiry_id, 'admission_waitlisted', jsonb_build_object('position', v_pos), 'waitlisted:' || e.application_id::text);
      v_wait := v_wait + 1;
    end if;
  end loop;
  perform private.audit(p_tenant, 'admission.allocated', 'admission_merit_list', l.id::text, jsonb_build_object('category', v_cat, 'offered', v_offered, 'waitlisted', v_wait), p_actor, 'staff');
  return jsonb_build_object('offered', v_offered, 'waitlisted', v_wait, 'seats', seats, 'held', private.adm_held(p_tenant, p.academic_session_id, p.class_id, v_cat));
end $$;

-- A single offer outside the merit run. With no free seat it needs an approved capacity override (used once).
create function public.admission_offer_make(p_tenant uuid, p_actor uuid, p_app uuid, p_category text default 'general', p_override_approval uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; seats integer; v uuid; v_cat text := coalesce(p_category, 'general');
begin
  perform private.adm_gate(p_tenant, p_actor);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.status not in ('shortlisted', 'under_review', 'waitlisted') then raise exception 'a seat cannot be offered at status %', a.status using errcode = 'P0409'; end if;
  if not private.adm_docs_complete(p_tenant, a.id) then raise exception 'mandatory documents are not yet verified' using errcode = 'P0409'; end if;
  select m.seats into seats from public.admission_seat_matrix m where m.tenant_id = p_tenant and m.academic_session_id = a.academic_session_id and m.class_id = a.target_class_id and m.category = v_cat for update;
  if seats is null then raise exception 'no seats are configured for % in this class', v_cat using errcode = 'P0413'; end if;
  if private.adm_held(p_tenant, a.academic_session_id, a.target_class_id, v_cat) >= seats then
    if p_override_approval is null then raise exception 'no seat is free; a capacity override approval is required' using errcode = 'P0413'; end if;
    perform private.adm_consume_approval(p_tenant, a.id, 'override_capacity', p_override_approval, p_actor);
  end if;
  update public.admission_waitlist q set status = 'removed', resolved_at = now() where q.tenant_id = p_tenant and q.application_id = a.id and q.status = 'waiting';
  v := private.adm_issue_offer(p_tenant, a.id, v_cat, p_actor, false);
  return jsonb_build_object('offer_id', v);
end $$;

-- Respond to an offer. Staff on behalf of the family, or the family through their secure link (p_actor null, via applicant).
create function private.adm_offer_respond(p_tenant uuid, p_app uuid, p_accept boolean, p_note text, p_via text, p_actor uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.admission_offers%rowtype; a public.admission_applications%rowtype;
begin
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into o from public.admission_offers x where x.tenant_id = p_tenant and x.application_id = p_app and x.status in ('offered', 'accepted') for update;
  if not found then raise exception 'there is no open offer' using errcode = 'P0404'; end if;
  if o.status = 'accepted' and p_accept then return jsonb_build_object('status', 'accepted', 'idempotent', true); end if;
  if o.status <> 'offered' then raise exception 'the offer is already %', o.status using errcode = 'P0409'; end if;
  if o.expires_at <= now() then raise exception 'the offer has expired' using errcode = 'P0409'; end if;
  if p_accept then
    if a.application_fee_status not in ('paid', 'waived') then raise exception 'the application fee must be paid or waived first' using errcode = 'P0409'; end if;
    update public.admission_offers x set status = 'accepted', responded_at = now(), response_via = p_via, response_note = left(p_note, 300) where x.id = o.id;
    perform private.adm_set_status(p_tenant, a.id, a.status, 'offer_accepted', 'offer accepted', p_actor);
    perform private.adm_comms(p_tenant, a.id, a.enquiry_id, 'admission_offer_accepted', '{}'::jsonb, 'offer-accepted:' || o.id::text);
    return jsonb_build_object('status', 'accepted');
  end if;
  update public.admission_offers x set status = 'declined', responded_at = now(), response_via = p_via, response_note = left(p_note, 300) where x.id = o.id;
  perform private.adm_set_status(p_tenant, a.id, a.status, 'withdrawn', 'offer declined', p_actor);
  loop exit when private.adm_promote_waitlist(p_tenant, a.academic_session_id, a.target_class_id, o.category) is null; end loop;
  return jsonb_build_object('status', 'declined');
end $$;

create function public.admission_offer_respond(p_tenant uuid, p_actor uuid, p_app uuid, p_accept boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  return private.adm_offer_respond(p_tenant, p_app, p_accept, p_note, 'staff', p_actor);
end $$;

create function public.admission_applicant_respond(p_tenant uuid, p_token_hash text, p_accept boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  v := private.adm_applicant_app(p_tenant, p_token_hash);
  if v is null then raise exception 'link is not valid' using errcode = 'P0404'; end if;
  return private.adm_offer_respond(p_tenant, v, p_accept, p_note, 'applicant', null);
end $$;

-- Cron: close offers that ran out of time and release their seats to the waitlist. Safe to run concurrently (skip locked).
create function public.admission_offers_expire(p_limit integer default 100)
returns integer language plpgsql security definer set search_path = '' as $$
declare o record; n integer := 0; a public.admission_applications%rowtype;
begin
  for o in select x.id, x.tenant_id, x.application_id, x.category from public.admission_offers x where x.status = 'offered' and x.expires_at <= now() order by x.expires_at limit greatest(1, least(coalesce(p_limit, 100), 500)) for update skip locked loop
    update public.admission_offers x set status = 'expired', responded_at = now(), response_via = 'system' where x.id = o.id;
    select * into a from public.admission_applications y where y.tenant_id = o.tenant_id and y.id = o.application_id for update;
    perform private.adm_set_status(o.tenant_id, a.id, a.status, 'withdrawn', 'offer expired', null);
    perform private.adm_comms(o.tenant_id, a.id, a.enquiry_id, 'admission_offer_expired', '{}'::jsonb, 'offer-expired:' || o.id::text);
    loop exit when private.adm_promote_waitlist(o.tenant_id, a.academic_session_id, a.target_class_id, o.category) is null; end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Application fee (Module 11)
-- ---------------------------------------------------------------------------
create function public.admission_fee_charge_create(p_tenant uuid, p_actor uuid, p_app uuid, p_idem text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.admission_settings; v uuid; c public.admission_fee_charges%rowtype; a public.admission_applications%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor);
  s := private.adm_settings(p_tenant);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into c from public.admission_fee_charges x where x.tenant_id = p_tenant and x.application_id = p_app and x.status in ('pending', 'paid');
  if found then return jsonb_build_object('charge_id', c.id, 'status', c.status, 'amount_paise', c.amount_paise, 'created', false); end if;
  if s.application_fee_paise = 0 then
    update public.admission_applications x set application_fee_status = 'waived', application_fee_amount_paise = 0, updated_at = now() where x.id = a.id;
    return jsonb_build_object('status', 'waived', 'amount_paise', 0, 'created', false);
  end if;
  insert into public.admission_fee_charges (tenant_id, application_id, amount_paise, idempotency_key, created_by) values (p_tenant, p_app, s.application_fee_paise, left(p_idem, 80), p_actor) returning id into v;
  update public.admission_applications x set application_fee_status = 'unpaid', application_fee_amount_paise = s.application_fee_paise, updated_at = now() where x.id = a.id;
  return jsonb_build_object('charge_id', v, 'status', 'pending', 'amount_paise', s.application_fee_paise, 'created', true);
end $$;

create function public.admission_fee_order_set(p_tenant uuid, p_actor uuid, p_charge uuid, p_order_ref text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor);
  update public.admission_fee_charges x set order_ref = left(p_order_ref, 80) where x.tenant_id = p_tenant and x.id = p_charge and x.status = 'pending';
  if not found then raise exception 'no pending charge' using errcode = 'P0404'; end if;
end $$;

-- Called by the Module 11 adapter once the payment is VERIFIED there. Idempotent on the payment reference; the amount must match.
create function public.admission_fee_payment_verified(p_tenant uuid, p_charge uuid, p_payment_ref text, p_amount_paise integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.admission_fee_charges%rowtype;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select * into c from public.admission_fee_charges x where x.tenant_id = p_tenant and x.id = p_charge for update;
  if not found then raise exception 'charge not found' using errcode = 'P0404'; end if;
  if c.status = 'paid' then
    if c.payment_ref = p_payment_ref then return jsonb_build_object('status', 'paid', 'idempotent', true); end if;
    raise exception 'charge already settled by another payment' using errcode = 'P0409';
  end if;
  if c.status <> 'pending' then raise exception 'charge is %', c.status using errcode = 'P0409'; end if;
  if p_amount_paise <> c.amount_paise then raise exception 'paid amount does not match the charge' using errcode = '22023'; end if;
  update public.admission_fee_charges x set status = 'paid', payment_ref = left(p_payment_ref, 80), paid_at = now() where x.id = c.id;
  update public.admission_applications a set application_fee_status = 'paid', fee_payment_ref = left(p_payment_ref, 80), updated_at = now() where a.tenant_id = p_tenant and a.id = c.application_id;
  perform private.audit(p_tenant, 'admission.fee.paid', 'admission_fee_charge', c.id::text, jsonb_build_object('amount_paise', c.amount_paise), null, 'system');
  return jsonb_build_object('status', 'paid');
end $$;

create function public.admission_fee_waive(p_tenant uuid, p_actor uuid, p_app uuid, p_approval uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  perform private.adm_consume_approval(p_tenant, p_app, 'waive_application_fee', p_approval, p_actor);
  update public.admission_fee_charges x set status = 'waived' where x.tenant_id = p_tenant and x.application_id = p_app and x.status = 'pending';
  update public.admission_applications a set application_fee_status = 'waived', updated_at = now() where a.tenant_id = p_tenant and a.id = p_app;
  perform private.audit(p_tenant, 'admission.fee.waived', 'admission_application', p_app::text, '{}'::jsonb, p_actor, 'staff');
  return jsonb_build_object('status', 'waived');
end $$;

-- ---------------------------------------------------------------------------
-- Approved admission -> hand-off to Module 3
-- ---------------------------------------------------------------------------
create function public.admission_enrolment_approve(p_tenant uuid, p_actor uuid, p_app uuid, p_approval uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; v uuid; v_payload jsonb; o public.admission_offers%rowtype;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select h.id into v from public.admission_handoffs h where h.tenant_id = p_tenant and h.application_id = p_app;
  if v is not null then return jsonb_build_object('handoff_id', v, 'idempotent', true); end if;
  if a.status <> 'offer_accepted' then raise exception 'the offer must be accepted first (status is %)', a.status using errcode = 'P0409'; end if;
  if not private.adm_docs_complete(p_tenant, a.id) then raise exception 'mandatory documents are not yet verified' using errcode = 'P0409'; end if;
  if a.application_fee_status not in ('paid', 'waived') then raise exception 'the application fee must be paid or waived' using errcode = 'P0409'; end if;
  select * into o from public.admission_offers x where x.tenant_id = p_tenant and x.application_id = a.id and x.status = 'accepted';
  if not found then raise exception 'no accepted offer' using errcode = 'P0409'; end if;
  perform private.adm_consume_approval(p_tenant, a.id, 'approve_admission', p_approval, p_actor);
  v_payload := jsonb_build_object('contract', 'sis.admission_handoff.v1', 'application_id', a.id, 'application_no', a.application_no, 'academic_session_id', a.academic_session_id, 'class_id', a.target_class_id,
      'seat_category', o.category, 'applicant', a.applicant_json - 'answers', 'guardians', (select coalesce(jsonb_agg(jsonb_build_object('relationship', g.relationship, 'full_name', g.full_name, 'phone', g.phone, 'email', g.email,
      'occupation', g.occupation, 'is_primary', g.is_primary) order by g.is_primary desc, g.created_at), '[]'::jsonb) from public.admission_application_guardians g where g.tenant_id = p_tenant and g.application_id = a.id));
  insert into public.admission_handoffs (tenant_id, application_id, payload, idempotency_key, created_by) values (p_tenant, a.id, v_payload, 'handoff:' || a.id::text, p_actor) returning id into v;
  perform private.adm_set_status(p_tenant, a.id, a.status, 'handoff_pending', 'admission approved', p_actor);
  perform public.emit_domain_event(p_tenant, 'admission.handoff.requested', jsonb_build_object('application_id', a.id, 'handoff_id', v), 'admission.handoff.requested:' || a.id::text);
  perform private.audit(p_tenant, 'admission.enrolment.approved', 'admission_application', a.id::text, jsonb_build_object('handoff', v), p_actor, 'staff');
  return jsonb_build_object('handoff_id', v, 'status', 'handoff_pending');
end $$;

create function public.admission_handoff_claim(p_limit integer default 20, p_lease_seconds integer default 120)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with c as (select h.id from public.admission_handoffs h where h.status = 'pending' and h.next_attempt_at <= now() and (h.lease_until is null or h.lease_until < now())
              order by h.next_attempt_at limit greatest(1, least(coalesce(p_limit, 20), 100)) for update skip locked),
       u as (update public.admission_handoffs h set lease_until = now() + make_interval(secs => greatest(10, least(coalesce(p_lease_seconds, 120), 900))), attempts = h.attempts + 1
              from c where h.id = c.id returning h.id, h.tenant_id, h.application_id, h.contract_version, h.payload, h.attempts, h.idempotency_key)
  select coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb) into r from u;
  return r;
end $$;

-- Module 3 confirms the student it created (or already had). The application becomes enrolled and the CRM lead closes.
create function public.admission_handoff_complete(p_tenant uuid, p_handoff uuid, p_student uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h public.admission_handoffs%rowtype; a public.admission_applications%rowtype;
begin
  select * into h from public.admission_handoffs x where x.tenant_id = p_tenant and x.id = p_handoff for update;
  if not found then raise exception 'hand-off not found' using errcode = 'P0404'; end if;
  if h.status = 'confirmed' then
    if h.student_id is not distinct from p_student then return jsonb_build_object('status', 'confirmed', 'idempotent', true); end if;
    raise exception 'hand-off already confirmed with a different student' using errcode = 'P0409';
  end if;
  if h.status <> 'pending' then raise exception 'hand-off is %', h.status using errcode = 'P0409'; end if;
  if not exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student) then raise exception 'student not found' using errcode = 'P0404'; end if;
  -- never two applications for one student
  if exists (select 1 from public.admission_applications x where x.tenant_id = p_tenant and x.enrolled_student_id = p_student and x.id <> h.application_id) then raise exception 'that student is already linked to another application' using errcode = 'P0409'; end if;
  select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = h.application_id for update;
  update public.admission_handoffs x set status = 'confirmed', student_id = p_student, confirmed_at = now(), lease_until = null, last_error = null where x.id = h.id;
  update public.admission_applications x set status = 'enrolled', enrolled_student_id = p_student, enrolled_at = now(), updated_at = now() where x.id = a.id;
  update public.admission_offers o set status = 'enrolled' where o.tenant_id = p_tenant and o.application_id = a.id and o.status = 'accepted';
  perform private.adm_app_hist(p_tenant, a.id, a.status, 'enrolled', 'student record confirmed', null);
  if a.enquiry_id is not null then
    begin perform public.crm_move_stage(p_tenant, a.enquiry_id, 'enrolled'::public.lead_stage, null);
    exception when others then null;
    end;
  end if;
  perform private.adm_comms(p_tenant, a.id, a.enquiry_id, 'admission_enrolled', '{}'::jsonb, 'enrolled:' || a.id::text);
  perform private.audit(p_tenant, 'admission.handoff.confirmed', 'admission_application', a.id::text, jsonb_build_object('student', p_student), null, 'system');
  return jsonb_build_object('status', 'confirmed');
end $$;

create function public.admission_handoff_fail(p_tenant uuid, p_handoff uuid, p_error text, p_permanent boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare h public.admission_handoffs%rowtype; v_status text;
begin
  select * into h from public.admission_handoffs x where x.tenant_id = p_tenant and x.id = p_handoff for update;
  if not found then raise exception 'hand-off not found' using errcode = 'P0404'; end if;
  if h.status <> 'pending' then return h.status; end if;
  v_status := case when coalesce(p_permanent, false) or h.attempts >= 6 then 'dead' else 'pending' end;
  update public.admission_handoffs x set status = v_status, last_error = left(p_error, 300), lease_until = null,
         next_attempt_at = now() + make_interval(mins => least(60, (power(2, least(h.attempts, 6)))::integer)) where x.id = h.id;
  return v_status;
end $$;

-- Communication outbox claim / result (Module 18 adapter)
create function public.admission_comms_claim(p_limit integer default 50, p_lease_seconds integer default 120)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with c as (select m.id from public.admission_comms_outbox m where m.status = 'pending' and m.next_attempt_at <= now() and (m.lease_until is null or m.lease_until < now())
              order by m.next_attempt_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked),
       u as (update public.admission_comms_outbox m set lease_until = now() + make_interval(secs => greatest(10, least(coalesce(p_lease_seconds, 120), 900))), attempts = m.attempts + 1
              from c where m.id = c.id returning m.id, m.tenant_id, m.application_id, m.lead_id, m.template_key, m.params, m.attempts, m.idempotency_key)
  select coalesce(jsonb_agg(to_jsonb(u)), '[]'::jsonb) into r from u;
  return r;
end $$;

create function public.admission_comms_result(p_tenant uuid, p_id uuid, p_outcome text, p_error text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare m public.admission_comms_outbox%rowtype; v_status text;
begin
  if p_outcome not in ('sent', 'skipped', 'retry', 'failed') then raise exception 'outcome must be sent, skipped, retry or failed' using errcode = '22023'; end if;
  select * into m from public.admission_comms_outbox x where x.tenant_id = p_tenant and x.id = p_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if m.status <> 'pending' then return m.status; end if;
  v_status := case p_outcome when 'sent' then 'sent' when 'skipped' then 'skipped' when 'failed' then 'dead' else case when m.attempts >= 6 then 'dead' else 'pending' end end;
  update public.admission_comms_outbox x set status = v_status, last_error = left(p_error, 300), lease_until = null, sent_at = case when v_status = 'sent' then now() end,
         next_attempt_at = now() + make_interval(mins => least(60, (power(2, least(m.attempts, 6)))::integer)) where x.id = m.id;
  return v_status;
end $$;

-- ---------------------------------------------------------------------------
-- Dashboards and funnel
-- ---------------------------------------------------------------------------
create function public.admission_dashboard(p_tenant uuid, p_session uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform private.require_plugin(p_tenant, 'admission_crm');
  select jsonb_build_object(
    'leads_by_stage', (select coalesce(jsonb_object_agg(s.stage, s.n), '{}'::jsonb) from (select l.stage::text as stage, count(*) as n from public.admission_leads l where l.tenant_id = p_tenant and l.merged_into is null and l.privacy_erased_at is null group by 1) s),
    'leads_by_source', (select coalesce(jsonb_agg(jsonb_build_object('source', s.name, 'leads', s.leads, 'applications', s.apps, 'enrolled', s.enrolled) order by s.leads desc), '[]'::jsonb)
        from (select coalesce(src.name, 'Unknown') as name, count(distinct l.id) as leads, count(distinct a.id) as apps, count(distinct a.id) filter (where a.status = 'enrolled') as enrolled
                from public.admission_leads l left join public.admission_lead_sources src on src.tenant_id = l.tenant_id and src.id = l.source_id
                left join public.admission_applications a on a.tenant_id = l.tenant_id and a.enquiry_id = l.id and (p_session is null or a.academic_session_id = p_session)
               where l.tenant_id = p_tenant and l.merged_into is null and l.privacy_erased_at is null group by 1) s),
    'applications_by_status', (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) from (select a.status, count(*) as n from public.admission_applications a where a.tenant_id = p_tenant and a.privacy_erased_at is null and (p_session is null or a.academic_session_id = p_session) group by 1) s),
    'counsellor_load', (select coalesce(jsonb_agg(jsonb_build_object('user_id', s.counsellor_id, 'open_leads', s.n) order by s.n desc), '[]'::jsonb) from (select l.counsellor_id, count(*) as n from public.admission_leads l where l.tenant_id = p_tenant and l.merged_into is null and l.counsellor_id is not null and l.stage not in ('enrolled', 'lost') group by 1) s),
    'overdue_followups', (select count(*) from public.admission_followups f where f.tenant_id = p_tenant and f.status = 'open' and f.due_at < now()),
    'pending_duplicates', (select count(*) from public.admission_lead_duplicates d where d.tenant_id = p_tenant and d.status = 'pending'),
    'pending_approvals', (select count(*) from public.admission_approvals p where p.tenant_id = p_tenant and p.status = 'pending'),
    'seats', (select coalesce(jsonb_agg(jsonb_build_object('class_id', m.class_id, 'category', m.category, 'seats', m.seats, 'held', private.adm_held(p_tenant, m.academic_session_id, m.class_id, m.category),
                'waiting', (select count(*) from public.admission_waitlist q join public.admission_applications a on a.tenant_id = q.tenant_id and a.id = q.application_id where q.tenant_id = p_tenant and q.status = 'waiting' and q.category = m.category and a.target_class_id = m.class_id and a.academic_session_id = m.academic_session_id))), '[]'::jsonb)
        from public.admission_seat_matrix m where m.tenant_id = p_tenant and (p_session is null or m.academic_session_id = p_session)),
    'fees', (select jsonb_build_object('collected_paise', coalesce(sum(c.amount_paise) filter (where c.status = 'paid'), 0), 'pending_paise', coalesce(sum(c.amount_paise) filter (where c.status = 'pending'), 0)) from public.admission_fee_charges c where c.tenant_id = p_tenant),
    'handoffs', (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) from (select h.status, count(*) as n from public.admission_handoffs h where h.tenant_id = p_tenant group by 1) s),
    'conversion', (select jsonb_build_object('leads', count(*), 'applied', count(*) filter (where exists (select 1 from public.admission_applications a where a.tenant_id = l.tenant_id and a.enquiry_id = l.id and a.status <> 'draft')),
                   'enrolled', count(*) filter (where l.stage = 'enrolled')) from public.admission_leads l where l.tenant_id = p_tenant and l.merged_into is null and l.privacy_erased_at is null)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Privacy: erase a subject on request, and the retention sweep
-- ---------------------------------------------------------------------------
create function private.adm_erase_lead(p_tenant uuid, p_lead uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('drona.adm_erasure', 'on', true);
  update public.admission_call_logs c set notes = null where c.tenant_id = p_tenant and c.lead_id = p_lead and c.notes is not null;
  update public.admission_leads l set parent_name = 'Erased', child_name = 'Erased', phone = '+916000000000', email = null, notes = null, attribution = '{}'::jsonb, lost_reason = null, privacy_erased_at = now()
   where l.tenant_id = p_tenant and l.id = p_lead and l.privacy_erased_at is null;
  update public.admission_followups f set title = 'Erased', outcome = null, status = case when f.status = 'open' then 'cancelled' else f.status end where f.tenant_id = p_tenant and f.lead_id = p_lead;
  update public.admission_comms_outbox m set status = 'skipped', params = '{}'::jsonb where m.tenant_id = p_tenant and m.lead_id = p_lead and m.status = 'pending';
  perform set_config('drona.adm_erasure', 'off', true);
end $$;

create function private.adm_erase_application(p_tenant uuid, p_app uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('drona.adm_erasure', 'on', true);
  update public.admission_application_submissions s set answers = '{}'::jsonb where s.tenant_id = p_tenant and s.application_id = p_app;
  delete from public.admission_application_guardians g where g.tenant_id = p_tenant and g.application_id = p_app;
  update public.admission_applicant_access x set revoked_at = coalesce(x.revoked_at, now()) where x.tenant_id = p_tenant and x.application_id = p_app;
  update public.admission_application_documents d set document_ref = null, reject_reason = null, waive_reason = null where d.tenant_id = p_tenant and d.application_id = p_app;
  update public.admission_applications a set applicant_json = jsonb_build_object('full_name', 'Erased'), guardian_json = jsonb_build_object('full_name', 'Erased', 'phone', '+916000000000'), documents_checklist_json = '[]'::jsonb,
         decided_reason = null, privacy_erased_at = now(), updated_at = now() where a.tenant_id = p_tenant and a.id = p_app and a.privacy_erased_at is null;
  update public.admission_comms_outbox m set status = 'skipped', params = '{}'::jsonb where m.tenant_id = p_tenant and m.application_id = p_app and m.status = 'pending';
  perform set_config('drona.adm_erasure', 'off', true);
end $$;

-- A data-erasure request from a family (DPDP). Principal only; an enrolled student's data belongs to the student record, not here.
create function public.admission_erase_subject(p_tenant uuid, p_actor uuid, p_lead uuid, p_app uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.admission_applications%rowtype; v_lead uuid := p_lead;
begin
  perform private.adm_gate(p_tenant, p_actor, true);
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'a reason is required' using errcode = '22023'; end if;
  if p_app is not null then
    select * into a from public.admission_applications x where x.tenant_id = p_tenant and x.id = p_app for update;
    if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
    if a.status in ('enrolled', 'handoff_pending') then raise exception 'an enrolled or hand-off application cannot be erased here' using errcode = 'P0409'; end if;
    update public.admission_offers o set status = 'withdrawn', responded_at = now(), response_via = 'system' where o.tenant_id = p_tenant and o.application_id = a.id and o.status in ('offered', 'accepted');
    update public.admission_waitlist q set status = 'removed', resolved_at = now() where q.tenant_id = p_tenant and q.application_id = a.id and q.status = 'waiting';
    perform private.adm_erase_application(p_tenant, a.id);
    v_lead := coalesce(v_lead, a.enquiry_id);
  end if;
  if v_lead is not null then perform private.adm_erase_lead(p_tenant, v_lead); end if;
  perform private.audit(p_tenant, 'admission.subject.erased', 'admission_subject', coalesce(p_app, p_lead)::text, jsonb_build_object('reason', left(p_reason, 200)), p_actor, 'staff');
  return jsonb_build_object('erased', true);
end $$;

-- Cron: erase what has outlived its retention period. Leads with an active application are kept until the application is erased.
create function public.admission_privacy_sweep(p_limit integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t record; s public.admission_settings; n_leads integer := 0; n_apps integer := 0; x record;
begin
  for t in select distinct a.tenant_id from (select l.tenant_id from public.admission_leads l where l.privacy_erased_at is null union select a2.tenant_id from public.admission_applications a2 where a2.privacy_erased_at is null) a loop
    s := private.adm_settings(t.tenant_id);
    for x in select a.id from public.admission_applications a where a.tenant_id = t.tenant_id and a.privacy_erased_at is null and a.status in ('rejected', 'withdrawn')
               and a.updated_at < now() - make_interval(days => s.application_retention_days) order by a.updated_at limit greatest(1, least(coalesce(p_limit, 200), 1000)) for update skip locked loop
      perform private.adm_erase_application(t.tenant_id, x.id); n_apps := n_apps + 1;
    end loop;
    for x in select l.id from public.admission_leads l where l.tenant_id = t.tenant_id and l.privacy_erased_at is null and l.stage in ('lost', 'new_enquiry', 'whatsapp_qualified', 'campus_visit', 'documents')
               and l.stage_changed_at < now() - make_interval(days => s.lead_retention_days)
               and not exists (select 1 from public.admission_applications a where a.tenant_id = l.tenant_id and a.enquiry_id = l.id and a.privacy_erased_at is null and a.status not in ('rejected', 'withdrawn'))
             order by l.stage_changed_at limit greatest(1, least(coalesce(p_limit, 200), 1000)) for update skip locked loop
      perform private.adm_erase_lead(t.tenant_id, x.id); n_leads := n_leads + 1;
    end loop;
  end loop;
  return jsonb_build_object('leads', n_leads, 'applications', n_apps);
end $$;

-- ---------------------------------------------------------------------------
-- Row level security and privileges (generated block: tables, then function privileges)
-- ---------------------------------------------------------------------------
alter table public.admission_settings enable row level security;
alter table public.admission_settings force row level security;
revoke all on public.admission_settings from public, anon, authenticated;
grant select on public.admission_settings to authenticated;
grant select, insert, update, delete on public.admission_settings to service_role;
create policy admission_settings_staff_select on public.admission_settings for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_seat_matrix enable row level security;
alter table public.admission_seat_matrix force row level security;
revoke all on public.admission_seat_matrix from public, anon, authenticated;
grant select on public.admission_seat_matrix to authenticated;
grant select, insert, update, delete on public.admission_seat_matrix to service_role;
create policy admission_seat_matrix_staff_select on public.admission_seat_matrix for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_approval_consumption enable row level security;
alter table public.admission_approval_consumption force row level security;
revoke all on public.admission_approval_consumption from public, anon, authenticated;
grant select on public.admission_approval_consumption to authenticated;
grant select, insert, update, delete on public.admission_approval_consumption to service_role;
create policy admission_approval_consumption_staff_select on public.admission_approval_consumption for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_offers enable row level security;
alter table public.admission_offers force row level security;
revoke all on public.admission_offers from public, anon, authenticated;
grant select on public.admission_offers to authenticated;
grant select, insert, update, delete on public.admission_offers to service_role;
create policy admission_offers_staff_select on public.admission_offers for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_waitlist enable row level security;
alter table public.admission_waitlist force row level security;
revoke all on public.admission_waitlist from public, anon, authenticated;
grant select on public.admission_waitlist to authenticated;
grant select, insert, update, delete on public.admission_waitlist to service_role;
create policy admission_waitlist_staff_select on public.admission_waitlist for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_fee_charges enable row level security;
alter table public.admission_fee_charges force row level security;
revoke all on public.admission_fee_charges from public, anon, authenticated;
grant select on public.admission_fee_charges to authenticated;
grant select, insert, update, delete on public.admission_fee_charges to service_role;
create policy admission_fee_charges_staff_select on public.admission_fee_charges for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_handoffs enable row level security;
alter table public.admission_handoffs force row level security;
revoke all on public.admission_handoffs from public, anon, authenticated;
grant select on public.admission_handoffs to authenticated;
grant select, insert, update, delete on public.admission_handoffs to service_role;
create policy admission_handoffs_staff_select on public.admission_handoffs for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
alter table public.admission_comms_outbox enable row level security;
alter table public.admission_comms_outbox force row level security;
revoke all on public.admission_comms_outbox from public, anon, authenticated;
grant select on public.admission_comms_outbox to authenticated;
grant select, insert, update, delete on public.admission_comms_outbox to service_role;
create policy admission_comms_outbox_staff_select on public.admission_comms_outbox for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
revoke all on function private.adm_settings(uuid) from public, anon, authenticated;
grant execute on function private.adm_settings(uuid) to service_role;
revoke all on function private.adm_comms(uuid, uuid, uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function private.adm_comms(uuid, uuid, uuid, text, jsonb, text) to service_role;
revoke all on function private.adm_consume_approval(uuid, uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_consume_approval(uuid, uuid, text, uuid, uuid) to service_role;
revoke all on function private.adm_set_status(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function private.adm_set_status(uuid, uuid, text, text, text, uuid) to service_role;
revoke all on function private.adm_held(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.adm_held(uuid, uuid, uuid, text) to service_role;
revoke all on function private.adm_issue_offer(uuid, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function private.adm_issue_offer(uuid, uuid, text, uuid, boolean) to service_role;
revoke all on function private.adm_promote_waitlist(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.adm_promote_waitlist(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_seats_set(uuid, uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.admission_seats_set(uuid, uuid, uuid, uuid, text, integer) to service_role;
revoke all on function public.admission_settings_save(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admission_settings_save(uuid, uuid, jsonb) to service_role;
revoke all on function public.admission_application_transition(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admission_application_transition(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.admission_allocate(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_allocate(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_offer_make(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.admission_offer_make(uuid, uuid, uuid, text, uuid) to service_role;
revoke all on function private.adm_offer_respond(uuid, uuid, boolean, text, text, uuid) from public, anon, authenticated;
grant execute on function private.adm_offer_respond(uuid, uuid, boolean, text, text, uuid) to service_role;
revoke all on function public.admission_offer_respond(uuid, uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admission_offer_respond(uuid, uuid, uuid, boolean, text) to service_role;
revoke all on function public.admission_applicant_respond(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.admission_applicant_respond(uuid, text, boolean, text) to service_role;
revoke all on function public.admission_offers_expire(integer) from public, anon, authenticated;
grant execute on function public.admission_offers_expire(integer) to service_role;
revoke all on function public.admission_fee_charge_create(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_fee_charge_create(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_fee_order_set(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_fee_order_set(uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_fee_payment_verified(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.admission_fee_payment_verified(uuid, uuid, text, integer) to service_role;
revoke all on function public.admission_fee_waive(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_fee_waive(uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.admission_enrolment_approve(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_enrolment_approve(uuid, uuid, uuid, uuid) to service_role;
revoke all on function public.admission_handoff_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.admission_handoff_claim(integer, integer) to service_role;
revoke all on function public.admission_handoff_complete(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_handoff_complete(uuid, uuid, uuid) to service_role;
revoke all on function public.admission_handoff_fail(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admission_handoff_fail(uuid, uuid, text, boolean) to service_role;
revoke all on function public.admission_comms_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.admission_comms_claim(integer, integer) to service_role;
revoke all on function public.admission_comms_result(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admission_comms_result(uuid, uuid, text, text) to service_role;
revoke all on function public.admission_dashboard(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admission_dashboard(uuid, uuid) to service_role;
revoke all on function private.adm_erase_lead(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_erase_lead(uuid, uuid) to service_role;
revoke all on function private.adm_erase_application(uuid, uuid) from public, anon, authenticated;
grant execute on function private.adm_erase_application(uuid, uuid) to service_role;
revoke all on function public.admission_erase_subject(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admission_erase_subject(uuid, uuid, uuid, uuid, text) to service_role;
revoke all on function public.admission_privacy_sweep(integer) from public, anon, authenticated;
grant execute on function public.admission_privacy_sweep(integer) to service_role;
