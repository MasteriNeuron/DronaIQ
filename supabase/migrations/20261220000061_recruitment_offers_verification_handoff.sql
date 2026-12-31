-- Module 14 part 2: offers, verification, references, joining, the versioned Module 13 onboarding handoff, Module 18 outbox,
-- external adapter registry, talent pool, hiring cost, analytics, retention and erasure.
-- A candidate becomes an employee only through rec_onboarding_handoffs (contract recruitment-onboarding-handoff.v1) acknowledged by Module 13.

-- ===========================================================================
-- A. External adapters (honest status: nothing is assumed available)
-- ===========================================================================
create table public.rec_external_adapters (
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  adapter_key      text not null check (adapter_key in ('employees.m13','comms.m18','documents.m25','identity.m27','campus.m28','compliance.m37','background.verify')),
  status           text not null default 'unavailable' check (status in ('unavailable','available','disabled')),
  contract_version text not null default 'v1' check (length(contract_version) between 1 and 20),
  note             text check (note is null or length(note) <= 500),
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  primary key (tenant_id, adapter_key)
);

create function private.rec_adapter_available(p_tenant uuid, p_key text) returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select status = 'available' from public.rec_external_adapters where tenant_id = p_tenant and adapter_key = p_key), false) $$;
revoke all on function private.rec_adapter_available(uuid, text) from public, anon, authenticated;
grant execute on function private.rec_adapter_available(uuid, text) to service_role;

create function public.set_rec_adapter(p_tenant_id uuid, p_actor_user_id uuid, p_adapter_key text, p_status text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('unavailable','available','disabled') then raise exception 'invalid adapter status' using errcode = '22023'; end if;
  insert into public.rec_external_adapters (tenant_id, adapter_key, status, note, updated_by) values (p_tenant_id, p_adapter_key, p_status, p_note, p_actor_user_id)
  on conflict (tenant_id, adapter_key) do update set status = excluded.status, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  perform private.audit(p_tenant_id, 'recruitment.adapter.set', 'rec_adapter', p_adapter_key, jsonb_build_object('status', p_status), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_status);
end $$;
revoke all on function public.set_rec_adapter(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.set_rec_adapter(uuid, uuid, text, text, text) to service_role;

-- ===========================================================================
-- B. Module 18 outbox: consent-checked, idempotent, retried, dead-lettered. Real delivery is Module 18's job; without its adapter messages simply wait.
-- ===========================================================================
create table public.rec_outbox (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  candidate_id    uuid not null,
  application_id  uuid,
  template_key    text not null check (template_key in ('application_received','interview_invited','interview_rescheduled','application_rejected','offer_released','verification_requested','joining_instructions','custom')),
  idempotency_key text not null,
  status          text not null default 'pending' check (status in ('pending','sending','sent','failed','dead','suppressed')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  last_error      text check (last_error is null or length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  constraint rec_outbox_idem unique (tenant_id, idempotency_key),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict
);
create index rec_outbox_due_idx on public.rec_outbox (tenant_id, status, next_attempt_at);

create function private.rec_enqueue(p_tenant uuid, p_candidate uuid, p_app uuid, p_template text, p_idem text) returns void language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.rec_outbox (tenant_id, candidate_id, application_id, template_key, idempotency_key, status, last_error)
  values (p_tenant, p_candidate, p_app, p_template, p_idem,
          case when private.rec_consented(p_tenant, p_candidate, 'communication') then 'pending' else 'suppressed' end,
          case when private.rec_consented(p_tenant, p_candidate, 'communication') then null else 'no communication consent' end)
  on conflict (tenant_id, idempotency_key) do nothing;
end $$;
revoke all on function private.rec_enqueue(uuid, uuid, uuid, text, text) from public, anon, authenticated;

-- A worker claims due messages with a lease. The payload carries ids only: the sender resolves contact details through read_rec_candidate (logged).
create function public.claim_rec_outbox(p_tenant_id uuid, p_worker text, p_limit integer, p_lease_seconds integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_rows jsonb;
begin
  if p_limit not between 1 and 100 or p_lease_seconds not between 10 and 3600 then raise exception 'limit 1-100, lease 10-3600 seconds' using errcode = '22023'; end if;
  if not private.rec_adapter_available(p_tenant_id, 'comms.m18') then return jsonb_build_object('adapter', 'unavailable', 'messages', '[]'::jsonb); end if;
  with due as (
    select id from public.rec_outbox where tenant_id = p_tenant_id and ((status in ('pending','failed') and next_attempt_at <= now()) or (status = 'sending' and lease_expires_at < now()))
     order by next_attempt_at, created_at limit p_limit for update skip locked),
  upd as (update public.rec_outbox o set status = 'sending', attempts = attempts + 1, lease_expires_at = now() + make_interval(secs => p_lease_seconds) from due where o.id = due.id returning o.*)
  select coalesce(jsonb_agg(jsonb_build_object('message_id', id, 'candidate_id', candidate_id, 'application_id', application_id, 'template_key', template_key, 'idempotency_key', idempotency_key, 'attempt', attempts)), '[]'::jsonb) into v_rows from upd;
  return jsonb_build_object('adapter', 'available', 'messages', v_rows);
end $$;
revoke all on function public.claim_rec_outbox(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_rec_outbox(uuid, text, integer, integer) to service_role;

create function public.complete_rec_outbox(p_tenant_id uuid, p_message_id uuid, p_ok boolean, p_error text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare m public.rec_outbox%rowtype;
begin
  select * into m from public.rec_outbox where tenant_id = p_tenant_id and id = p_message_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if m.status = 'sent' then return jsonb_build_object('status', 'sent', 'replayed', true); end if;
  if m.status <> 'sending' then raise exception 'the message is %', m.status using errcode = 'P0409'; end if;
  if p_ok then update public.rec_outbox set status = 'sent', sent_at = now(), lease_expires_at = null, last_error = null where id = m.id; return jsonb_build_object('status', 'sent', 'replayed', false); end if;
  update public.rec_outbox set status = case when m.attempts >= 5 then 'dead' else 'failed' end, lease_expires_at = null, last_error = left(coalesce(p_error, 'delivery failed'), 300),
         next_attempt_at = now() + make_interval(mins => least(power(2, m.attempts)::integer, 240)) where id = m.id;
  return jsonb_build_object('status', case when m.attempts >= 5 then 'dead' else 'failed' end, 'replayed', false);
end $$;
revoke all on function public.complete_rec_outbox(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.complete_rec_outbox(uuid, uuid, boolean, text) to service_role;

create function public.enqueue_rec_message(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_template_key text, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; v_status text;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 8 then raise exception 'idempotency key must be at least 8 characters' using errcode = '22023'; end if;
  perform private.rec_enqueue(p_tenant_id, a.candidate_id, a.id, p_template_key, p_idempotency_key);
  select status into v_status from public.rec_outbox where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  return jsonb_build_object('status', v_status);
end $$;
revoke all on function public.enqueue_rec_message(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.enqueue_rec_message(uuid, uuid, uuid, text, text) to service_role;

-- ===========================================================================
-- C. Offers
-- ===========================================================================
create table public.rec_offers (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  code            text not null,
  application_id  uuid not null,
  components      jsonb not null check (jsonb_typeof(components) = 'array' and jsonb_array_length(components) between 1 and 20),
  ctc_paise       bigint not null check (ctc_paise > 0),
  designation     text not null check (length(btrim(designation)) between 1 and 80),
  joining_date    date not null,
  valid_until     timestamptz,
  status          text not null default 'pending_approval' check (status in ('pending_approval','approved','rejected','released','accepted','declined','withdrawn','expired')),
  requested_by    uuid not null,
  letter_ref      text check (letter_ref is null or private.rec_private_key_ok(letter_ref)),          -- Module 25 issues the official letter
  released_at     timestamptz,
  responded_at    timestamptz,
  response_note   text check (response_note is null or length(response_note) <= 500),
  responded_via   text check (responded_via in ('candidate_token','staff_recorded')),
  withdrawn_reason text check (withdrawn_reason is null or length(withdrawn_reason) <= 500),
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  constraint rec_offers_code_unique unique (tenant_id, code),
  constraint rec_offers_tenant_id_id unique (tenant_id, id),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict
);
create unique index rec_offers_one_live on public.rec_offers (tenant_id, application_id) where status in ('pending_approval','approved','released','accepted');
create index rec_offers_idx on public.rec_offers (tenant_id, status, created_at desc);

create function private.rec_offer_chain(p_tenant uuid, p_ctc bigint) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_cfg jsonb := private.rec_cfg(p_tenant); v_chain jsonb := v_cfg -> 'offer_chain'; v_thr jsonb := v_cfg -> 'offer_extra_level_above_paise';
begin
  if private.rec_jt(v_thr) = 'number' and p_ctc > (v_thr #>> '{}')::numeric and jsonb_array_length(v_chain) < 4 then v_chain := v_chain || jsonb_build_array(jsonb_build_array('principal','super_admin')); end if;
  return v_chain;
end $$;
revoke all on function private.rec_offer_chain(uuid, bigint) from public, anon, authenticated;

create function private.rec_components_ok(p jsonb) returns text language plpgsql immutable set search_path = ''
as $$
declare c jsonb; v_codes text[] := '{}';
begin
  if private.rec_jt(p) <> 'array' or jsonb_array_length(p) not between 1 and 20 then return 'salary components must be 1 to 20 items'; end if;
  for c in select * from jsonb_array_elements(p) loop
    if private.rec_jt(c) <> 'object' or coalesce(c->>'code', '') !~ '^[a-z][a-z0-9_]{1,30}$' or (c->>'code') = any (v_codes) then return 'component codes must be unique snake_case'; end if;
    v_codes := v_codes || (c->>'code');
    if private.rec_jt(c->'annual_paise') <> 'number' or (c->>'annual_paise')::numeric <> trunc((c->>'annual_paise')::numeric) or (c->>'annual_paise')::numeric <= 0 then return 'component ' || (c->>'code') || ' needs a positive whole annual_paise'; end if;
  end loop;
  return null;
end $$;
revoke all on function private.rec_components_ok(jsonb) from public, anon, authenticated;

create function private.rec_offer_capacity(p_tenant uuid, p_req uuid) returns integer language sql stable security definer set search_path = ''
as $$ select r.headcount - r.filled_count - (select count(*) from public.rec_offers o join public.rec_applications a on a.tenant_id = o.tenant_id and a.id = o.application_id
     where o.tenant_id = p_tenant and a.requisition_id = r.id and o.status in ('pending_approval','approved','released','accepted'))::integer
   from public.rec_requisitions r where r.tenant_id = p_tenant and r.id = p_req $$;
revoke all on function private.rec_offer_capacity(uuid, uuid) from public, anon, authenticated;

create function public.create_rec_offer(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_components jsonb, p_designation text, p_joining_date date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; r public.rec_requisitions%rowtype; v_cfg jsonb := private.rec_cfg(p_tenant_id); v_err text := private.rec_components_ok(p_components); v_ctc bigint; v_code text; v_id uuid;
begin
  if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
  if not private.rec_safe_text(p_designation, 1, 80) then raise exception 'invalid designation' using errcode = '22023'; end if;
  if p_joining_date is null or p_joining_date <= current_date then raise exception 'the joining date must be in the future' using errcode = '22023'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.stage <> 'interview' then raise exception 'an offer needs an application at the interview stage (stage is %)', a.stage using errcode = 'P0422'; end if;
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = a.requisition_id for update;
  if r.status <> 'approved' then raise exception 'the requisition is %', r.status using errcode = 'P0422'; end if;
  if private.rec_offer_capacity(p_tenant_id, r.id) < 1 then raise exception 'no vacancy is left on the requisition' using errcode = 'P0422'; end if;
  if (v_cfg->>'require_interview_before_offer')::boolean and not exists (select 1 from public.rec_interviews where tenant_id = p_tenant_id and application_id = a.id and status = 'completed') then raise exception 'a completed interview with scorecards is required before an offer' using errcode = 'P0422'; end if;
  if exists (select 1 from public.rec_interviews where tenant_id = p_tenant_id and application_id = a.id and status = 'scheduled') then raise exception 'an interview is still scheduled' using errcode = 'P0422'; end if;
  if (v_cfg->>'require_assessment')::boolean and not exists (select 1 from public.rec_assessments s where s.tenant_id = p_tenant_id and s.application_id = a.id and (s.passed or s.status = 'waived')) then raise exception 'a passed or waived assessment is required before an offer' using errcode = 'P0422'; end if;
  if not private.rec_consented(p_tenant_id, a.candidate_id, 'processing') then raise exception 'the candidate has not consented to processing' using errcode = 'P0422'; end if;
  select sum((c->>'annual_paise')::bigint) into v_ctc from jsonb_array_elements(p_components) c;
  if (r.salary_min_paise is not null and v_ctc < r.salary_min_paise) or (r.salary_max_paise is not null and v_ctc > r.salary_max_paise) then raise exception 'the proposed total is outside the requisition salary band' using errcode = 'P0422'; end if;
  v_code := private.rec_next_code(p_tenant_id, 'OFR', 'rec_offers');
  insert into public.rec_offers (tenant_id, code, application_id, components, ctc_paise, designation, joining_date, requested_by) values (p_tenant_id, v_code, a.id, p_components, v_ctc, btrim(p_designation), p_joining_date, p_actor_user_id) returning id into v_id;
  update public.rec_applications set stage = 'offer', stage_changed_at = now(), version = version + 1 where id = a.id;
  perform private.rec_event(p_tenant_id, a.id, 'stage_changed', 'interview', 'offer', null, jsonb_build_object('offer', v_code), p_actor_user_id);
  perform private.audit(p_tenant_id, 'recruitment.offer.created', 'rec_offer', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'pending_approval', 'offer_id', v_id, 'code', v_code, 'ctc_paise', v_ctc, 'levels', jsonb_array_length(private.rec_offer_chain(p_tenant_id, v_ctc)));
end $$;
revoke all on function public.create_rec_offer(uuid, uuid, uuid, jsonb, text, date) from public, anon, authenticated;
grant execute on function public.create_rec_offer(uuid, uuid, uuid, jsonb, text, date) to service_role;

create function private.rec_end_application(p_tenant uuid, p_app uuid, p_stage text, p_code text, p_reason text, p_actor uuid) returns void language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant and id = p_app for update;
  if a.stage in ('rejected','withdrawn','hired') then return; end if;
  update public.rec_applications set stage = p_stage, stage_changed_at = now(), version = version + 1, rejection_reason_code = case when p_stage = 'rejected' then p_code else rejection_reason_code end,
         withdrawn_reason = case when p_stage = 'withdrawn' then p_reason else withdrawn_reason end where id = a.id;
  update public.rec_interviews set status = 'cancelled', cancel_reason = 'application ended' where tenant_id = p_tenant and application_id = a.id and status = 'scheduled';
  update public.rec_onboarding_handoffs set status = 'cancelled', cancel_reason = 'application ended' where tenant_id = p_tenant and application_id = a.id and status in ('pending_approval','approved','failed');
  update public.rec_verification_checks set status = 'waived', waiver_reason = 'application ended', waived_by = p_actor where tenant_id = p_tenant and application_id = a.id and status in ('pending','in_progress');
  perform private.rec_event(p_tenant, a.id, 'stage_changed', a.stage, p_stage, p_reason, jsonb_build_object('reason_code', p_code), p_actor);
end $$;
revoke all on function private.rec_end_application(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;

create function public.decide_rec_offer(p_tenant_id uuid, p_actor_user_id uuid, p_offer_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.rec_offers%rowtype; v_res text;
begin
  select * into o from public.rec_offers where tenant_id = p_tenant_id and id = p_offer_id for update;
  if not found then raise exception 'offer not found' using errcode = 'P0404'; end if;
  if o.status <> 'pending_approval' then raise exception 'the offer is %', o.status using errcode = 'P0409'; end if;
  v_res := private.rec_approve_step(p_tenant_id, 'offer', o.id, o.requested_by, p_actor_user_id, p_decision, p_note, private.rec_offer_chain(p_tenant_id, o.ctc_paise));
  if v_res = 'approved' then update public.rec_offers set status = 'approved', version = version + 1 where id = o.id;
  elsif v_res = 'rejected' then
    update public.rec_offers set status = 'rejected', version = version + 1 where id = o.id;
    update public.rec_applications set stage = 'interview', stage_changed_at = now(), version = version + 1 where tenant_id = p_tenant_id and id = o.application_id and stage = 'offer';
    perform private.rec_event(p_tenant_id, o.application_id, 'offer_rejected', 'offer', 'interview', btrim(p_note), '{}'::jsonb, p_actor_user_id);
  end if;
  perform private.audit(p_tenant_id, 'recruitment.offer.' || p_decision, 'rec_offer', o.id::text, jsonb_build_object('result', v_res), p_actor_user_id, 'staff');
  return jsonb_build_object('status', case v_res when 'pending' then 'pending_approval' else v_res end, 'result', v_res);
end $$;
revoke all on function public.decide_rec_offer(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_rec_offer(uuid, uuid, uuid, text, text) to service_role;

-- Release freezes the terms, starts the validity clock and queues the candidate message. The response token's hash is supplied by the caller (plain token never stored).
create function public.release_rec_offer(p_tenant_id uuid, p_actor_user_id uuid, p_offer_id uuid, p_token_sha256 text, p_letter_ref text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.rec_offers%rowtype; a public.rec_applications%rowtype; v_days integer := (private.rec_cfg(p_tenant_id)->>'offer_valid_days')::integer; v_until timestamptz;
begin
  select * into o from public.rec_offers where tenant_id = p_tenant_id and id = p_offer_id for update;
  if not found then raise exception 'offer not found' using errcode = 'P0404'; end if;
  if o.status = 'released' then return jsonb_build_object('status', 'released', 'replayed', true, 'valid_until', o.valid_until); end if;
  if o.status <> 'approved' then raise exception 'only an approved offer can be released (status is %)', o.status using errcode = 'P0409'; end if;
  if p_letter_ref is not null and not private.rec_private_key_ok(p_letter_ref) then raise exception 'letter reference must be a private object key' using errcode = '22023'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = o.application_id;
  if a.stage <> 'offer' then raise exception 'the application is no longer at the offer stage' using errcode = 'P0422'; end if;
  if o.joining_date <= current_date then raise exception 'the joining date has passed; withdraw and re-issue' using errcode = 'P0422'; end if;
  v_until := now() + make_interval(days => v_days);
  update public.rec_offers set status = 'released', released_at = now(), valid_until = v_until, letter_ref = p_letter_ref, version = version + 1 where id = o.id;
  perform public.issue_rec_candidate_token(p_tenant_id, p_actor_user_id, a.candidate_id, a.id, 'offer_response', p_token_sha256, v_days * 24);
  perform private.rec_enqueue(p_tenant_id, a.candidate_id, a.id, 'offer_released', 'offer_released:' || o.id::text);
  perform private.audit(p_tenant_id, 'recruitment.offer.released', 'rec_offer', o.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  perform public.emit_domain_event(p_tenant_id, 'recruitment.offer.released', jsonb_build_object('schema_version', 1, 'offer_id', o.id, 'application_id', a.id), 'recruitment.offer.released:' || o.id::text);
  return jsonb_build_object('status', 'released', 'replayed', false, 'valid_until', v_until);
end $$;
revoke all on function public.release_rec_offer(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.release_rec_offer(uuid, uuid, uuid, text, text) to service_role;

create function private.rec_apply_offer_response(p_tenant uuid, p_offer public.rec_offers, p_decision text, p_note text, p_via text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.rec_offers := p_offer; a public.rec_applications%rowtype; r public.rec_requisitions%rowtype; k text;
begin
  if o.status = 'accepted' and p_decision = 'accept' then return jsonb_build_object('status', 'accepted', 'replayed', true); end if;
  if o.status = 'declined' and p_decision = 'decline' then return jsonb_build_object('status', 'declined', 'replayed', true); end if;
  if o.status <> 'released' then raise exception 'the offer is %', o.status using errcode = 'P0409'; end if;
  if o.valid_until < now() then
    update public.rec_offers set status = 'expired', version = version + 1 where id = o.id;
    perform private.rec_end_application(p_tenant, o.application_id, 'rejected', 'offer_expired', 'the offer expired before a response', p_actor);
    return jsonb_build_object('status', 'expired', 'replayed', false);
  end if;
  select * into a from public.rec_applications where tenant_id = p_tenant and id = o.application_id for update;
  if p_decision = 'accept' then
    select * into r from public.rec_requisitions where tenant_id = p_tenant and id = a.requisition_id;
    if r.status <> 'approved' then raise exception 'the requisition is no longer open' using errcode = 'P0422'; end if;
    update public.rec_offers set status = 'accepted', responded_at = now(), response_note = left(p_note, 500), responded_via = p_via, version = version + 1 where id = o.id;
    update public.rec_applications set stage = 'verification', stage_changed_at = now(), version = version + 1 where id = a.id;
    for k in select jsonb_array_elements_text(private.rec_cfg(p_tenant) -> 'verification_required_kinds') loop
      insert into public.rec_verification_checks (tenant_id, code, application_id, kind, required) values (p_tenant, private.rec_next_code(p_tenant, 'VER', 'rec_verification_checks'), a.id, k, true) on conflict do nothing;
    end loop;
    perform private.rec_event(p_tenant, a.id, 'offer_accepted', 'offer', 'verification', null, jsonb_build_object('offer', o.code, 'via', p_via), p_actor);
    perform public.emit_domain_event(p_tenant, 'recruitment.offer.accepted', jsonb_build_object('schema_version', 1, 'offer_id', o.id, 'application_id', a.id), 'recruitment.offer.accepted:' || o.id::text);
    return jsonb_build_object('status', 'accepted', 'replayed', false);
  end if;
  update public.rec_offers set status = 'declined', responded_at = now(), response_note = left(p_note, 500), responded_via = p_via, version = version + 1 where id = o.id;
  perform private.rec_end_application(p_tenant, a.id, 'rejected', 'offer_declined', 'the candidate declined the offer', p_actor);
  return jsonb_build_object('status', 'declined', 'replayed', false);
end $$;
revoke all on function private.rec_apply_offer_response(uuid, public.rec_offers, text, text, text, uuid) from public, anon, authenticated;

create function public.record_rec_offer_response(p_tenant_id uuid, p_actor_user_id uuid, p_offer_id uuid, p_decision text, p_evidence text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.rec_offers%rowtype; v jsonb;
begin
  if p_decision not in ('accept','decline') then raise exception 'decision must be accept or decline' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_evidence, 5, 500) then raise exception 'evidence of the candidate''s response is required' using errcode = '22023'; end if;
  select * into o from public.rec_offers where tenant_id = p_tenant_id and id = p_offer_id for update;
  if not found then raise exception 'offer not found' using errcode = 'P0404'; end if;
  if o.requested_by = p_actor_user_id then raise exception 'the offer''s author cannot record the candidate''s response' using errcode = '42501'; end if;
  v := private.rec_apply_offer_response(p_tenant_id, o, p_decision, p_evidence, 'staff_recorded', p_actor_user_id);
  perform private.audit(p_tenant_id, 'recruitment.offer.response_recorded', 'rec_offer', o.id::text, jsonb_build_object('decision', p_decision), p_actor_user_id, 'staff');
  return v;
end $$;
revoke all on function public.record_rec_offer_response(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_rec_offer_response(uuid, uuid, uuid, text, text) to service_role;

-- Candidate-facing: the token is the only credential. Single use, expiring; a wrong token reveals nothing.
create function public.respond_rec_offer_by_token(p_token_sha256 text, p_decision text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.rec_candidate_tokens%rowtype; o public.rec_offers%rowtype; v jsonb;
begin
  if p_decision not in ('accept','decline') then raise exception 'decision must be accept or decline' using errcode = '22023'; end if;
  if p_note is not null and not private.rec_safe_text(p_note, 1, 500) then raise exception 'invalid note' using errcode = '22023'; end if;
  select * into t from public.rec_candidate_tokens where token_sha256 = p_token_sha256 and purpose = 'offer_response' for update;
  if not found or t.expires_at < now() then raise exception 'this link is not valid' using errcode = 'P0404'; end if;
  select * into o from public.rec_offers where tenant_id = t.tenant_id and application_id = t.application_id and status in ('released','accepted','declined','expired') order by created_at desc limit 1 for update;
  if not found then raise exception 'this link is not valid' using errcode = 'P0404'; end if;
  if t.used_at is not null then
    if (o.status = 'accepted' and p_decision = 'accept') or (o.status = 'declined' and p_decision = 'decline') then return jsonb_build_object('status', o.status, 'replayed', true); end if;
    raise exception 'this link has already been used' using errcode = 'P0409';
  end if;
  v := private.rec_apply_offer_response(t.tenant_id, o, p_decision, p_note, 'candidate_token', null);
  if v->>'status' in ('accepted','declined','expired') then update public.rec_candidate_tokens set used_at = now() where id = t.id; end if;
  return v;
end $$;
revoke all on function public.respond_rec_offer_by_token(text, text, text) from public, anon, authenticated;
grant execute on function public.respond_rec_offer_by_token(text, text, text) to service_role;

create function public.withdraw_rec_offer(p_tenant_id uuid, p_actor_user_id uuid, p_offer_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.rec_offers%rowtype;
begin
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into o from public.rec_offers where tenant_id = p_tenant_id and id = p_offer_id for update;
  if not found then raise exception 'offer not found' using errcode = 'P0404'; end if;
  if o.status = 'withdrawn' then return jsonb_build_object('status', 'withdrawn', 'replayed', true); end if;
  if o.status not in ('pending_approval','approved','released','accepted') then raise exception 'the offer is %', o.status using errcode = 'P0409'; end if;
  if exists (select 1 from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and application_id = o.application_id and status in ('delivered','acknowledged')) then raise exception 'the handoff has already been delivered to Module 13; end the employment there' using errcode = 'P0422'; end if;
  update public.rec_offers set status = 'withdrawn', withdrawn_reason = btrim(p_reason), version = version + 1 where id = o.id;
  perform private.rec_end_application(p_tenant_id, o.application_id, 'rejected', 'offer_withdrawn', btrim(p_reason), p_actor_user_id);
  perform private.audit(p_tenant_id, 'recruitment.offer.withdrawn', 'rec_offer', o.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'withdrawn', 'replayed', false);
end $$;
revoke all on function public.withdraw_rec_offer(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_rec_offer(uuid, uuid, uuid, text) to service_role;

-- Idempotent sweep: released offers past their validity expire and release the vacancy.
create function public.expire_rec_offers(p_tenant_id uuid, p_actor_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o record; v_n integer := 0;
begin
  for o in select id, application_id from public.rec_offers where tenant_id = p_tenant_id and status = 'released' and valid_until < now() for update skip locked loop
    update public.rec_offers set status = 'expired', version = version + 1 where id = o.id;
    perform private.rec_end_application(p_tenant_id, o.application_id, 'rejected', 'offer_expired', 'the offer expired before a response', p_actor_user_id);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('expired', v_n);
end $$;
revoke all on function public.expire_rec_offers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.expire_rec_offers(uuid, uuid) to service_role;

-- ===========================================================================
-- D. Verification (background, reference, education ...) and references
-- ===========================================================================
create table public.rec_verification_checks (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  code           text not null,
  application_id uuid not null,
  kind           text not null check (kind in ('identity','education','employment','reference','criminal','address')),
  required       boolean not null default true,
  status         text not null default 'pending' check (status in ('pending','in_progress','clear','adverse','waived')),
  vendor_ref     text check (vendor_ref is null or length(vendor_ref) <= 100),
  summary        text check (summary is null or length(summary) <= 1000),
  recorded_by    uuid,
  recorded_at    timestamptz,
  adverse_decision text check (adverse_decision in ('proceed','reject')),
  adverse_decided_by uuid,
  adverse_note   text check (adverse_note is null or length(adverse_note) <= 500),
  waiver_reason  text check (waiver_reason is null or length(waiver_reason) <= 500),
  waived_by      uuid,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  constraint rec_checks_code_unique unique (tenant_id, code),
  constraint rec_checks_one_kind unique (tenant_id, application_id, kind),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict,
  constraint rec_checks_adverse_reviewer check (adverse_decided_by is null or adverse_decided_by is distinct from recorded_by)
);
create index rec_checks_idx on public.rec_verification_checks (tenant_id, application_id, status);

create function public.add_rec_verification_check(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_kind text, p_required boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; v_id uuid;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.stage <> 'verification' then raise exception 'checks are added during the verification stage (stage is %)', a.stage using errcode = 'P0422'; end if;
  insert into public.rec_verification_checks (tenant_id, code, application_id, kind, required) values (p_tenant_id, private.rec_next_code(p_tenant_id, 'VER', 'rec_verification_checks'), a.id, p_kind, coalesce(p_required, true))
  on conflict (tenant_id, application_id, kind) do nothing returning id into v_id;
  if v_id is null then return jsonb_build_object('status', 'applied', 'replayed', true); end if;
  return jsonb_build_object('status', 'applied', 'replayed', false, 'check_id', v_id);
end $$;
revoke all on function public.add_rec_verification_check(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.add_rec_verification_check(uuid, uuid, uuid, text, boolean) to service_role;

create function public.record_rec_verification(p_tenant_id uuid, p_actor_user_id uuid, p_check_id uuid, p_result text, p_summary text, p_vendor_ref text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_verification_checks%rowtype; a public.rec_applications%rowtype;
begin
  if p_result not in ('in_progress','clear','adverse') then raise exception 'result must be in_progress, clear or adverse' using errcode = '22023'; end if;
  if p_summary is not null and not private.rec_safe_text(p_summary, 1, 1000) then raise exception 'invalid summary' using errcode = '22023'; end if;
  select * into c from public.rec_verification_checks where tenant_id = p_tenant_id and id = p_check_id for update;
  if not found then raise exception 'check not found' using errcode = 'P0404'; end if;
  if c.status in ('clear','waived') or (c.status = 'adverse' and c.adverse_decision is not null) then raise exception 'the check is already final (%)', c.status using errcode = 'P0414'; end if;
  if c.status = 'adverse' and p_result <> 'adverse' then raise exception 'an adverse result is reviewed, not overwritten' using errcode = 'P0414'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = c.application_id;
  if not private.rec_consented(p_tenant_id, a.candidate_id, 'background_check') then raise exception 'the candidate has not consented to background checks' using errcode = 'P0422'; end if;
  update public.rec_verification_checks set status = p_result, summary = nullif(btrim(coalesce(p_summary, '')), ''), vendor_ref = p_vendor_ref, recorded_by = p_actor_user_id, recorded_at = now(), version = version + 1 where id = c.id;
  perform private.rec_event(p_tenant_id, a.id, 'verification_' || p_result, null, null, null, jsonb_build_object('kind', c.kind, 'check', c.code), p_actor_user_id);
  perform private.audit(p_tenant_id, 'recruitment.verification.' || p_result, 'rec_verification_check', c.id::text, jsonb_build_object('kind', c.kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', p_result);
end $$;
revoke all on function public.record_rec_verification(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_rec_verification(uuid, uuid, uuid, text, text, text) to service_role;

-- An adverse finding needs a different person to decide: proceed (with a note) or reject, which ends the hire and releases the vacancy.
create function public.review_rec_adverse_verification(p_tenant_id uuid, p_actor_user_id uuid, p_check_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_verification_checks%rowtype;
begin
  if p_decision not in ('proceed','reject') then raise exception 'decision must be proceed or reject' using errcode = '22023'; end if;
  if not private.rec_safe_text(p_note, 5, 500) then raise exception 'a note is required' using errcode = '22023'; end if;
  select * into c from public.rec_verification_checks where tenant_id = p_tenant_id and id = p_check_id for update;
  if not found then raise exception 'check not found' using errcode = 'P0404'; end if;
  if c.status <> 'adverse' then raise exception 'the check is %, not adverse', c.status using errcode = 'P0409'; end if;
  if c.adverse_decision = p_decision then return jsonb_build_object('status', 'reviewed', 'decision', p_decision, 'replayed', true); end if;
  if c.adverse_decision is not null then raise exception 'the adverse finding has already been decided' using errcode = 'P0414'; end if;
  if c.recorded_by = p_actor_user_id then raise exception 'the person who recorded the finding cannot review it' using errcode = '42501'; end if;
  update public.rec_verification_checks set adverse_decision = p_decision, adverse_decided_by = p_actor_user_id, adverse_note = btrim(p_note), version = version + 1 where id = c.id;
  if p_decision = 'reject' then
    update public.rec_offers set status = 'withdrawn', withdrawn_reason = 'adverse verification', version = version + 1 where tenant_id = p_tenant_id and application_id = c.application_id and status = 'accepted';
    perform private.rec_end_application(p_tenant_id, c.application_id, 'rejected', 'verification_failed', 'adverse verification finding', p_actor_user_id);
  end if;
  perform private.audit(p_tenant_id, 'recruitment.verification.adverse_' || p_decision, 'rec_verification_check', c.id::text, jsonb_build_object('kind', c.kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'reviewed', 'decision', p_decision, 'replayed', false);
end $$;
revoke all on function public.review_rec_adverse_verification(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_rec_adverse_verification(uuid, uuid, uuid, text, text) to service_role;

create function public.waive_rec_verification(p_tenant_id uuid, p_actor_user_id uuid, p_check_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_verification_checks%rowtype;
begin
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into c from public.rec_verification_checks where tenant_id = p_tenant_id and id = p_check_id for update;
  if not found then raise exception 'check not found' using errcode = 'P0404'; end if;
  if c.status = 'waived' then return jsonb_build_object('status', 'waived', 'replayed', true); end if;
  if c.status in ('clear','adverse') then raise exception 'a recorded result cannot be waived' using errcode = 'P0414'; end if;
  update public.rec_verification_checks set status = 'waived', waiver_reason = btrim(p_reason), waived_by = p_actor_user_id, version = version + 1 where id = c.id;
  perform private.audit(p_tenant_id, 'recruitment.verification.waived', 'rec_verification_check', c.id::text, jsonb_build_object('kind', c.kind), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'waived', 'replayed', false);
end $$;
revoke all on function public.waive_rec_verification(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.waive_rec_verification(uuid, uuid, uuid, text) to service_role;

create table public.rec_references (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  referee_name   text check (referee_name is null or length(btrim(referee_name)) between 2 and 120),
  referee_contact text check (referee_contact is null or length(referee_contact) <= 254),
  relationship   text not null check (length(btrim(relationship)) between 2 and 80),
  status         text not null default 'requested' check (status in ('requested','received','unreachable')),
  rating         integer check (rating between 1 and 5),
  comments       text check (comments is null or length(comments) <= 1000),
  recorded_by    uuid,
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict,
  constraint rec_references_received check (status <> 'received' or (rating is not null and recorded_by is not null))
);
create index rec_references_idx on public.rec_references (tenant_id, application_id);

create function public.add_rec_reference(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_referee_name text, p_referee_contact text, p_relationship text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id) then raise exception 'application not found' using errcode = 'P0404'; end if;
  if not private.rec_safe_text(p_referee_name, 2, 120) or not private.rec_safe_text(p_relationship, 2, 80) or (p_referee_contact is not null and not private.rec_safe_text(p_referee_contact, 3, 254)) then raise exception 'invalid reference details' using errcode = '22023'; end if;
  insert into public.rec_references (tenant_id, application_id, referee_name, referee_contact, relationship) values (p_tenant_id, p_application_id, btrim(p_referee_name), btrim(p_referee_contact), btrim(p_relationship)) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.reference.added', 'rec_reference', v_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'reference_id', v_id);
end $$;
revoke all on function public.add_rec_reference(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.add_rec_reference(uuid, uuid, uuid, text, text, text) to service_role;

create function public.record_rec_reference(p_tenant_id uuid, p_actor_user_id uuid, p_reference_id uuid, p_outcome text, p_rating integer, p_comments text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare rf public.rec_references%rowtype;
begin
  if p_outcome not in ('received','unreachable') then raise exception 'outcome must be received or unreachable' using errcode = '22023'; end if;
  if p_outcome = 'received' and (p_rating is null or p_rating not between 1 and 5) then raise exception 'a rating from 1 to 5 is required' using errcode = '22023'; end if;
  if p_comments is not null and not private.rec_safe_text(p_comments, 1, 1000) then raise exception 'invalid comments' using errcode = '22023'; end if;
  select * into rf from public.rec_references where tenant_id = p_tenant_id and id = p_reference_id for update;
  if not found then raise exception 'reference not found' using errcode = 'P0404'; end if;
  if rf.status <> 'requested' then raise exception 'the reference is already %', rf.status using errcode = 'P0414'; end if;
  update public.rec_references set status = p_outcome, rating = case when p_outcome = 'received' then p_rating end, comments = nullif(btrim(coalesce(p_comments, '')), ''), recorded_by = p_actor_user_id where id = rf.id;
  perform private.rec_event(p_tenant_id, rf.application_id, 'reference_' || p_outcome, null, null, null, '{}'::jsonb, p_actor_user_id);
  return jsonb_build_object('status', p_outcome);
end $$;
revoke all on function public.record_rec_reference(uuid, uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_rec_reference(uuid, uuid, uuid, text, integer, text) to service_role;

-- ===========================================================================
-- E. Joining checklist
-- ===========================================================================
create table public.rec_joinings (
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  status         text not null default 'open' check (status in ('open','ready')),
  ready_at       timestamptz,
  created_at     timestamptz not null default now(),
  primary key (tenant_id, application_id),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict
);
create table public.rec_joining_items (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  application_id uuid not null,
  item_code      text not null check (item_code ~ '^[a-z][a-z0-9_]{1,40}$'),
  status         text not null default 'pending' check (status in ('pending','received','verified','waived','rejected')),
  document_id    uuid,
  note           text check (note is null or length(note) <= 500),
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  constraint rec_joining_items_unique unique (tenant_id, application_id, item_code),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict,
  foreign key (tenant_id, document_id) references public.rec_candidate_documents (tenant_id, id) on delete restrict
);
create index rec_joining_items_idx on public.rec_joining_items (tenant_id, application_id);

-- Verification is complete when every required check is clear, waived or an adverse finding decided "proceed". Moves the application to joining and builds the checklist.
create function public.complete_rec_verification(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; v_open integer; k text;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.stage = 'joining' then return jsonb_build_object('status', 'joining', 'replayed', true); end if;
  if a.stage <> 'verification' then raise exception 'the application is at % (not verification)', a.stage using errcode = 'P0422'; end if;
  if not exists (select 1 from public.rec_verification_checks where tenant_id = p_tenant_id and application_id = a.id and required) then raise exception 'no required verification checks exist' using errcode = 'P0422'; end if;
  select count(*) into v_open from public.rec_verification_checks where tenant_id = p_tenant_id and application_id = a.id and required and not (status in ('clear','waived') or (status = 'adverse' and coalesce(adverse_decision, '') = 'proceed'));
  if v_open > 0 then raise exception '% required check(s) are not complete', v_open using errcode = 'P0422'; end if;
  update public.rec_applications set stage = 'joining', stage_changed_at = now(), version = version + 1 where id = a.id;
  insert into public.rec_joinings (tenant_id, application_id) values (p_tenant_id, a.id) on conflict do nothing;
  for k in select jsonb_array_elements_text(private.rec_cfg(p_tenant_id) -> 'joining_checklist') loop
    insert into public.rec_joining_items (tenant_id, application_id, item_code) values (p_tenant_id, a.id, k) on conflict do nothing;
  end loop;
  perform private.rec_event(p_tenant_id, a.id, 'stage_changed', 'verification', 'joining', null, '{}'::jsonb, p_actor_user_id);
  perform private.rec_enqueue(p_tenant_id, a.candidate_id, a.id, 'joining_instructions', 'joining_instructions:' || a.id::text);
  return jsonb_build_object('status', 'joining', 'replayed', false);
end $$;
revoke all on function public.complete_rec_verification(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_rec_verification(uuid, uuid, uuid) to service_role;

create function public.update_rec_joining_item(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_item_code text, p_status text, p_document_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare it public.rec_joining_items%rowtype; d public.rec_candidate_documents%rowtype; a public.rec_applications%rowtype;
begin
  if p_status not in ('received','verified','waived','rejected') then raise exception 'invalid status' using errcode = '22023'; end if;
  if p_note is not null and not private.rec_safe_text(p_note, 1, 500) then raise exception 'invalid note' using errcode = '22023'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id;
  if not found or a.stage <> 'joining' then raise exception 'the application is not at the joining stage' using errcode = 'P0422'; end if;
  select * into it from public.rec_joining_items where tenant_id = p_tenant_id and application_id = p_application_id and item_code = p_item_code for update;
  if not found then raise exception 'checklist item not found' using errcode = 'P0404'; end if;
  if it.status = p_status then return jsonb_build_object('status', it.status, 'replayed', true); end if;
  if p_status in ('received','verified') then
    if p_document_id is null and it.document_id is null then raise exception 'a document is required' using errcode = '22023'; end if;
    select * into d from public.rec_candidate_documents where tenant_id = p_tenant_id and id = coalesce(p_document_id, it.document_id) and candidate_id = a.candidate_id and status <> 'removed';
    if not found then raise exception 'document not found for this candidate' using errcode = 'P0404'; end if;
    if p_status = 'verified' and d.status <> 'accepted' then raise exception 'the document must be reviewed and accepted first' using errcode = 'P0422'; end if;
  end if;
  if p_status = 'waived' and not private.rec_safe_text(p_note, 5, 500) then raise exception 'a reason is required to waive' using errcode = '22023'; end if;
  update public.rec_joining_items set status = p_status, document_id = coalesce(p_document_id, document_id), note = nullif(btrim(coalesce(p_note, '')), ''), updated_by = p_actor_user_id, updated_at = now() where id = it.id;
  update public.rec_joinings set status = 'open', ready_at = null where tenant_id = p_tenant_id and application_id = p_application_id and status = 'ready';
  return jsonb_build_object('status', p_status, 'replayed', false);
end $$;
revoke all on function public.update_rec_joining_item(uuid, uuid, uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.update_rec_joining_item(uuid, uuid, uuid, text, text, uuid, text) to service_role;

create function public.mark_rec_joining_ready(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare j public.rec_joinings%rowtype; v_open integer;
begin
  select * into j from public.rec_joinings where tenant_id = p_tenant_id and application_id = p_application_id for update;
  if not found then raise exception 'joining not found' using errcode = 'P0404'; end if;
  if j.status = 'ready' then return jsonb_build_object('status', 'ready', 'replayed', true); end if;
  select count(*) into v_open from public.rec_joining_items where tenant_id = p_tenant_id and application_id = p_application_id and status not in ('verified','waived');
  if v_open > 0 then raise exception '% checklist item(s) are not verified or waived', v_open using errcode = 'P0422'; end if;
  update public.rec_joinings set status = 'ready', ready_at = now() where tenant_id = p_tenant_id and application_id = p_application_id;
  perform private.audit(p_tenant_id, 'recruitment.joining.ready', 'rec_application', p_application_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'ready', 'replayed', false);
end $$;
revoke all on function public.mark_rec_joining_ready(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_rec_joining_ready(uuid, uuid, uuid) to service_role;

-- ===========================================================================
-- F. Module 13 onboarding handoff, contract recruitment-onboarding-handoff.v1
-- ===========================================================================
create table public.rec_onboarding_handoffs (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  code            text not null,
  application_id  uuid not null,
  contract        text not null default 'recruitment-onboarding-handoff.v1' check (contract = 'recruitment-onboarding-handoff.v1'),
  idempotency_key text not null,
  payload         jsonb not null,                                -- contains personal data: never exposed through a select grant
  payload_sha256  text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  status          text not null default 'pending_approval' check (status in ('pending_approval','approved','rejected','delivered','acknowledged','failed','dead','cancelled')),
  requested_by    uuid not null,
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  claimed_by      text check (claimed_by is null or length(claimed_by) <= 80),
  last_error      text check (last_error is null or length(last_error) <= 300),
  m13_employee_ref text check (m13_employee_ref is null or length(m13_employee_ref) between 3 and 80),
  acknowledged_at timestamptz,
  cancel_reason   text check (cancel_reason is null or length(cancel_reason) <= 300),
  created_at      timestamptz not null default now(),
  constraint rec_handoffs_code_unique unique (tenant_id, code),
  constraint rec_handoffs_idem unique (tenant_id, idempotency_key),
  constraint rec_handoffs_tenant_id_id unique (tenant_id, id),
  constraint rec_handoffs_ack check (status <> 'acknowledged' or (m13_employee_ref is not null and acknowledged_at is not null)),
  foreign key (tenant_id, application_id) references public.rec_applications (tenant_id, id) on delete restrict
);
create unique index rec_handoffs_one_live on public.rec_onboarding_handoffs (tenant_id, application_id) where status not in ('rejected','cancelled','dead');
create unique index rec_handoffs_employee_unique on public.rec_onboarding_handoffs (tenant_id, m13_employee_ref) where m13_employee_ref is not null;
create index rec_handoffs_due_idx on public.rec_onboarding_handoffs (tenant_id, status, next_attempt_at);

create function private.rec_handoff_payload(p_tenant uuid, p_app uuid) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; c public.rec_candidates%rowtype; r public.rec_requisitions%rowtype; o public.rec_offers%rowtype;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant and id = p_app;
  select * into c from public.rec_candidates where tenant_id = p_tenant and id = a.candidate_id;
  select * into r from public.rec_requisitions where tenant_id = p_tenant and id = a.requisition_id;
  select * into o from public.rec_offers where tenant_id = p_tenant and application_id = p_app and status = 'accepted';
  return jsonb_build_object(
    'contract', 'recruitment-onboarding-handoff.v1',
    'tenant_id', p_tenant,
    'candidate', jsonb_build_object('candidate_id', c.id, 'candidate_code', c.code, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone, 'qualification', c.qualification, 'experience_years', c.experience_years),
    'position', jsonb_build_object('requisition_id', r.id, 'requisition_code', r.code, 'department', r.department, 'designation', o.designation, 'staff_category', r.staff_category, 'employment_type', r.employment_type, 'campus_ref', r.campus_ref),
    'offer', jsonb_build_object('offer_id', o.id, 'offer_code', o.code, 'joining_date', o.joining_date, 'ctc_paise', o.ctc_paise, 'components', o.components, 'accepted_at', o.responded_at),
    'verification', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'status', status) order by kind), '[]'::jsonb) from public.rec_verification_checks where tenant_id = p_tenant and application_id = p_app),
    'joining_documents', (select coalesce(jsonb_agg(jsonb_build_object('item', i.item_code, 'status', i.status, 'document_m25_ref', d.m25_ref, 'document_id', d.id) order by i.item_code), '[]'::jsonb)
                            from public.rec_joining_items i left join public.rec_candidate_documents d on d.tenant_id = i.tenant_id and d.id = i.document_id where i.tenant_id = p_tenant and i.application_id = p_app));
end $$;
revoke all on function private.rec_handoff_payload(uuid, uuid) from public, anon, authenticated;

create function public.request_rec_onboarding_handoff(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype; h public.rec_onboarding_handoffs%rowtype; r public.rec_requisitions%rowtype; v_payload jsonb; v_seq integer; v_id uuid; v_code text;
begin
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  select * into h from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and application_id = p_application_id and status not in ('rejected','cancelled','dead');
  if found then return jsonb_build_object('status', h.status, 'replayed', true, 'handoff_id', h.id, 'code', h.code, 'idempotency_key', h.idempotency_key); end if;
  if a.stage <> 'joining' then raise exception 'the application is at % (not joining)', a.stage using errcode = 'P0422'; end if;
  if not exists (select 1 from public.rec_joinings where tenant_id = p_tenant_id and application_id = a.id and status = 'ready') then raise exception 'the joining checklist is not complete' using errcode = 'P0422'; end if;
  if not exists (select 1 from public.rec_offers where tenant_id = p_tenant_id and application_id = a.id and status = 'accepted') then raise exception 'there is no accepted offer' using errcode = 'P0422'; end if;
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = a.requisition_id for update;
  if r.status <> 'approved' then raise exception 'the requisition is %', r.status using errcode = 'P0422'; end if;
  if r.filled_count >= r.headcount then raise exception 'the requisition is fully filled' using errcode = 'P0422'; end if;
  v_payload := private.rec_handoff_payload(p_tenant_id, a.id);
  select count(*) + 1 into v_seq from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and application_id = a.id;
  v_code := private.rec_next_code(p_tenant_id, 'HOF', 'rec_onboarding_handoffs');
  insert into public.rec_onboarding_handoffs (tenant_id, code, application_id, idempotency_key, payload, payload_sha256, requested_by)
  values (p_tenant_id, v_code, a.id, 'rec-handoff:' || a.id::text || ':' || v_seq::text, v_payload, encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex'), p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.handoff.requested', 'rec_handoff', v_id::text, jsonb_build_object('code', v_code), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'pending_approval', 'replayed', false, 'handoff_id', v_id, 'code', v_code, 'idempotency_key', 'rec-handoff:' || a.id::text || ':' || v_seq::text);
end $$;
revoke all on function public.request_rec_onboarding_handoff(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_rec_onboarding_handoff(uuid, uuid, uuid) to service_role;

create function public.decide_rec_handoff(p_tenant_id uuid, p_actor_user_id uuid, p_handoff_id uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.rec_onboarding_handoffs%rowtype; v_res text; v_payload jsonb;
begin
  select * into h from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and id = p_handoff_id for update;
  if not found then raise exception 'handoff not found' using errcode = 'P0404'; end if;
  if h.status <> 'pending_approval' then raise exception 'the handoff is %', h.status using errcode = 'P0409'; end if;
  v_res := private.rec_approve_step(p_tenant_id, 'handoff', h.id, h.requested_by, p_actor_user_id, p_decision, p_note, private.rec_cfg(p_tenant_id) -> 'handoff_chain');
  if v_res = 'approved' then
    -- the payload is rebuilt at approval so it reflects the final verified state, then frozen by its hash
    v_payload := private.rec_handoff_payload(p_tenant_id, h.application_id);
    update public.rec_onboarding_handoffs set status = 'approved', payload = v_payload, payload_sha256 = encode(sha256(convert_to(v_payload::text, 'utf8')), 'hex'), next_attempt_at = now() where id = h.id;
    perform public.emit_domain_event(p_tenant_id, 'recruitment.handoff.approved', jsonb_build_object('schema_version', 1, 'handoff_id', h.id, 'idempotency_key', h.idempotency_key), 'recruitment.handoff.approved:' || h.id::text);
  elsif v_res = 'rejected' then update public.rec_onboarding_handoffs set status = 'rejected' where id = h.id; end if;
  perform private.audit(p_tenant_id, 'recruitment.handoff.' || p_decision, 'rec_handoff', h.id::text, jsonb_build_object('result', v_res), p_actor_user_id, 'staff');
  return jsonb_build_object('status', case v_res when 'pending' then 'pending_approval' else v_res end, 'result', v_res);
end $$;
revoke all on function public.decide_rec_handoff(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.decide_rec_handoff(uuid, uuid, uuid, text, text) to service_role;

-- Delivery worker: claim with a lease (SKIP LOCKED so parallel workers never take the same handoff). Nothing is claimed unless the Module 13 adapter is registered available.
create function public.claim_rec_handoffs(p_tenant_id uuid, p_worker text, p_limit integer, p_lease_seconds integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_rows jsonb;
begin
  if p_worker is null or length(p_worker) not between 1 and 80 or p_limit not between 1 and 50 or p_lease_seconds not between 10 and 3600 then raise exception 'invalid claim arguments' using errcode = '22023'; end if;
  if not private.rec_adapter_available(p_tenant_id, 'employees.m13') then return jsonb_build_object('adapter', 'unavailable', 'handoffs', '[]'::jsonb); end if;
  with due as (
    select id from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and ((status in ('approved','failed') and next_attempt_at <= now()) or (status = 'delivered' and lease_expires_at < now()))
     order by next_attempt_at, created_at limit p_limit for update skip locked),
  upd as (update public.rec_onboarding_handoffs h set status = 'delivered', attempts = attempts + 1, claimed_by = p_worker, lease_expires_at = now() + make_interval(secs => p_lease_seconds) from due where h.id = due.id returning h.*)
  select coalesce(jsonb_agg(jsonb_build_object('handoff_id', id, 'contract', contract, 'idempotency_key', idempotency_key, 'payload_sha256', payload_sha256, 'attempt', attempts, 'payload', payload)), '[]'::jsonb) into v_rows from upd;
  return jsonb_build_object('adapter', 'available', 'handoffs', v_rows);
end $$;
revoke all on function public.claim_rec_handoffs(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_rec_handoffs(uuid, text, integer, integer) to service_role;

-- Module 13 acknowledges with the employee reference it created. Exactly-once: replays with the same reference succeed; a different reference is refused.
create function public.ack_rec_handoff(p_tenant_id uuid, p_handoff_id uuid, p_m13_employee_ref text, p_payload_sha256 text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.rec_onboarding_handoffs%rowtype; a public.rec_applications%rowtype; r public.rec_requisitions%rowtype;
begin
  if p_m13_employee_ref is null or length(btrim(p_m13_employee_ref)) not between 3 and 80 then raise exception 'an employee reference from Module 13 is required' using errcode = '22023'; end if;
  select * into h from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and id = p_handoff_id for update;
  if not found then raise exception 'handoff not found' using errcode = 'P0404'; end if;
  if h.status = 'acknowledged' then
    if h.m13_employee_ref = btrim(p_m13_employee_ref) then return jsonb_build_object('status', 'acknowledged', 'replayed', true); end if;
    raise exception 'the handoff was acknowledged with a different employee reference' using errcode = 'P0409';
  end if;
  if h.status <> 'delivered' then raise exception 'the handoff is % (it must be delivered first)', h.status using errcode = 'P0409'; end if;
  if h.payload_sha256 <> p_payload_sha256 then raise exception 'the acknowledgement does not match the delivered payload' using errcode = 'P0409'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = h.application_id for update;
  select * into r from public.rec_requisitions where tenant_id = p_tenant_id and id = a.requisition_id for update;
  update public.rec_onboarding_handoffs set status = 'acknowledged', m13_employee_ref = btrim(p_m13_employee_ref), acknowledged_at = now(), lease_expires_at = null, last_error = null where id = h.id;
  update public.rec_applications set stage = 'hired', stage_changed_at = now(), version = version + 1 where id = a.id and stage = 'joining';
  update public.rec_candidates set retention_until = null where tenant_id = p_tenant_id and id = a.candidate_id;
  update public.rec_requisitions set filled_count = least(filled_count + 1, headcount), status = case when filled_count + 1 >= headcount then 'closed' else status end,
         closed_at = case when filled_count + 1 >= headcount then now() else closed_at end, closed_reason = case when filled_count + 1 >= headcount then 'all vacancies filled' else closed_reason end, version = version + 1 where id = r.id;
  if r.filled_count + 1 >= r.headcount then update public.rec_postings set status = 'closed', closed_at = now() where tenant_id = p_tenant_id and requisition_id = r.id and status <> 'closed'; end if;
  perform private.rec_event(p_tenant_id, a.id, 'hired', 'joining', 'hired', null, jsonb_build_object('handoff', h.code), null);
  perform public.emit_domain_event(p_tenant_id, 'recruitment.candidate.hired', jsonb_build_object('schema_version', 1, 'application_id', a.id, 'handoff_id', h.id), 'recruitment.candidate.hired:' || h.id::text);
  return jsonb_build_object('status', 'acknowledged', 'replayed', false);
end $$;
revoke all on function public.ack_rec_handoff(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ack_rec_handoff(uuid, uuid, text, text) to service_role;

create function public.fail_rec_handoff(p_tenant_id uuid, p_handoff_id uuid, p_error text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.rec_onboarding_handoffs%rowtype; v_dead boolean;
begin
  select * into h from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and id = p_handoff_id for update;
  if not found then raise exception 'handoff not found' using errcode = 'P0404'; end if;
  if h.status <> 'delivered' then raise exception 'the handoff is %', h.status using errcode = 'P0409'; end if;
  v_dead := h.attempts >= 6;
  update public.rec_onboarding_handoffs set status = case when v_dead then 'dead' else 'failed' end, lease_expires_at = null, last_error = left(coalesce(p_error, 'delivery failed'), 300),
         next_attempt_at = now() + make_interval(mins => least(power(2, h.attempts)::integer, 360)) where id = h.id;
  return jsonb_build_object('status', case when v_dead then 'dead' else 'failed' end);
end $$;
revoke all on function public.fail_rec_handoff(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fail_rec_handoff(uuid, uuid, text) to service_role;

create function public.requeue_rec_handoff(p_tenant_id uuid, p_actor_user_id uuid, p_handoff_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare h public.rec_onboarding_handoffs%rowtype;
begin
  if not private.rec_safe_text(p_note, 5, 300) then raise exception 'a note is required' using errcode = '22023'; end if;
  select * into h from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and id = p_handoff_id for update;
  if not found then raise exception 'handoff not found' using errcode = 'P0404'; end if;
  if h.status not in ('dead','failed') then raise exception 'the handoff is %', h.status using errcode = 'P0409'; end if;
  update public.rec_onboarding_handoffs set status = 'approved', attempts = 0, next_attempt_at = now(), last_error = null where id = h.id;
  perform private.audit(p_tenant_id, 'recruitment.handoff.requeued', 'rec_handoff', h.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'approved');
end $$;
revoke all on function public.requeue_rec_handoff(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.requeue_rec_handoff(uuid, uuid, uuid, text) to service_role;

create function public.list_rec_handoffs(p_tenant_id uuid, p_status text default null) returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(jsonb_build_object('handoff_id', id, 'code', code, 'application_id', application_id, 'status', status, 'attempts', attempts, 'idempotency_key', idempotency_key, 'contract', contract,
  'm13_employee_ref', m13_employee_ref, 'last_error', last_error) order by created_at desc), '[]'::jsonb) from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and (p_status is null or status = p_status) $$;
revoke all on function public.list_rec_handoffs(uuid, text) from public, anon, authenticated;
grant execute on function public.list_rec_handoffs(uuid, text) to service_role;

-- Candidate withdrawal at any stage before hired, ending offers and handoffs cleanly.
create function public.withdraw_rec_application(p_tenant_id uuid, p_actor_user_id uuid, p_application_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.rec_applications%rowtype;
begin
  if not private.rec_safe_text(p_reason, 5, 500) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into a from public.rec_applications where tenant_id = p_tenant_id and id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0404'; end if;
  if a.stage = 'withdrawn' then return jsonb_build_object('status', 'withdrawn', 'replayed', true); end if;
  if a.stage in ('hired','rejected') then raise exception 'the application is %', a.stage using errcode = 'P0409'; end if;
  if exists (select 1 from public.rec_onboarding_handoffs where tenant_id = p_tenant_id and application_id = a.id and status in ('delivered','acknowledged')) then raise exception 'the handoff has been delivered to Module 13' using errcode = 'P0422'; end if;
  update public.rec_offers set status = 'withdrawn', withdrawn_reason = 'candidate withdrew', version = version + 1 where tenant_id = p_tenant_id and application_id = a.id and status in ('pending_approval','approved','released','accepted');
  perform private.rec_end_application(p_tenant_id, a.id, 'withdrawn', null, btrim(p_reason), p_actor_user_id);
  perform private.audit(p_tenant_id, 'recruitment.application.withdrawn', 'rec_application', a.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'withdrawn', 'replayed', false);
end $$;
revoke all on function public.withdraw_rec_application(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.withdraw_rec_application(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- G. Talent pool and hiring cost
-- ===========================================================================
create table public.rec_talent_pool (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  candidate_id uuid not null,
  source_application_id uuid,
  tags         text[] not null default '{}' check (cardinality(tags) <= 10),
  note         text check (note is null or length(note) <= 500),
  status       text not null default 'active' check (status in ('active','removed')),
  added_by     uuid not null,
  added_at     timestamptz not null default now(),
  expires_at   timestamptz not null,
  removed_at   timestamptz,
  removed_reason text check (removed_reason is null or length(removed_reason) <= 300),
  foreign key (tenant_id, candidate_id) references public.rec_candidates (tenant_id, id) on delete restrict
);
create unique index rec_talent_pool_one_active on public.rec_talent_pool (tenant_id, candidate_id) where status = 'active';
create index rec_talent_pool_idx on public.rec_talent_pool (tenant_id, status, expires_at);

create function public.add_rec_talent_pool(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_application_id uuid, p_tags text[], p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_days integer := (private.rec_cfg(p_tenant_id)->>'talent_pool_days')::integer; v_id uuid; t text;
begin
  if not exists (select 1 from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id and status = 'active') then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if not private.rec_consented(p_tenant_id, p_candidate_id, 'talent_pool') then raise exception 'the candidate has not consented to the talent pool' using errcode = 'P0422'; end if;
  if p_note is not null and not private.rec_safe_text(p_note, 1, 500) then raise exception 'invalid note' using errcode = '22023'; end if;
  foreach t in array coalesce(p_tags, '{}'::text[]) loop if t !~ '^[a-z][a-z0-9_]{1,30}$' then raise exception 'tags must be snake_case' using errcode = '22023'; end if; end loop;
  select id into v_id from public.rec_talent_pool where tenant_id = p_tenant_id and candidate_id = p_candidate_id and status = 'active';
  if v_id is not null then return jsonb_build_object('status', 'active', 'replayed', true, 'entry_id', v_id); end if;
  insert into public.rec_talent_pool (tenant_id, candidate_id, source_application_id, tags, note, added_by, expires_at) values (p_tenant_id, p_candidate_id, p_application_id, coalesce(p_tags, '{}'), nullif(btrim(coalesce(p_note, '')), ''), p_actor_user_id, now() + make_interval(days => v_days)) returning id into v_id;
  update public.rec_candidates set retention_until = greatest(coalesce(retention_until, current_date), current_date + v_days) where tenant_id = p_tenant_id and id = p_candidate_id;
  perform private.audit(p_tenant_id, 'recruitment.talent_pool.added', 'rec_candidate', p_candidate_id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'active', 'replayed', false, 'entry_id', v_id);
end $$;
revoke all on function public.add_rec_talent_pool(uuid, uuid, uuid, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.add_rec_talent_pool(uuid, uuid, uuid, uuid, text[], text) to service_role;

create function public.remove_rec_talent_pool(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  if not private.rec_safe_text(p_reason, 5, 300) then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.rec_talent_pool set status = 'removed', removed_at = now(), removed_reason = btrim(p_reason) where tenant_id = p_tenant_id and candidate_id = p_candidate_id and status = 'active';
  get diagnostics n = row_count;
  return jsonb_build_object('status', case when n = 0 then 'not_in_pool' else 'removed' end, 'replayed', n = 0);
end $$;
revoke all on function public.remove_rec_talent_pool(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.remove_rec_talent_pool(uuid, uuid, uuid, text) to service_role;

-- Pool search returns candidate codes and professional facts only (no contact details).
create function public.search_rec_talent_pool(p_tenant_id uuid, p_tag text default null, p_min_experience numeric default null) returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(jsonb_build_object('candidate_id', c.id, 'candidate_code', c.code, 'qualification', c.qualification, 'experience_years', c.experience_years, 'tags', p.tags, 'expires_at', p.expires_at) order by p.added_at desc), '[]'::jsonb)
  from public.rec_talent_pool p join public.rec_candidates c on c.tenant_id = p.tenant_id and c.id = p.candidate_id
  where p.tenant_id = p_tenant_id and p.status = 'active' and p.expires_at > now() and c.status = 'active' and (p_tag is null or p_tag = any (p.tags)) and (p_min_experience is null or coalesce(c.experience_years, 0) >= p_min_experience) $$;
revoke all on function public.search_rec_talent_pool(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.search_rec_talent_pool(uuid, text, numeric) to service_role;

create table public.rec_costs (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  requisition_id uuid not null,
  category       text not null check (category in ('advertising','agency_fee','assessment','background_check','travel','referral_bonus','other')),
  amount_paise   bigint not null check (amount_paise > 0),
  incurred_on    date not null,
  note           text check (note is null or length(note) <= 300),
  recorded_by    uuid not null,
  voided         boolean not null default false,
  void_reason    text check (void_reason is null or length(void_reason) <= 300),
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, requisition_id) references public.rec_requisitions (tenant_id, id) on delete restrict
);
create index rec_costs_idx on public.rec_costs (tenant_id, requisition_id) where not voided;

create function public.record_rec_cost(p_tenant_id uuid, p_actor_user_id uuid, p_requisition_id uuid, p_category text, p_amount_paise bigint, p_incurred_on date, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.rec_requisitions where tenant_id = p_tenant_id and id = p_requisition_id) then raise exception 'requisition not found' using errcode = 'P0404'; end if;
  if p_note is not null and not private.rec_safe_text(p_note, 1, 300) then raise exception 'invalid note' using errcode = '22023'; end if;
  insert into public.rec_costs (tenant_id, requisition_id, category, amount_paise, incurred_on, note, recorded_by) values (p_tenant_id, p_requisition_id, p_category, p_amount_paise, p_incurred_on, p_note, p_actor_user_id) returning id into v_id;
  perform private.audit(p_tenant_id, 'recruitment.cost.recorded', 'rec_cost', v_id::text, jsonb_build_object('category', p_category, 'amount_paise', p_amount_paise), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'cost_id', v_id);
end $$;
revoke all on function public.record_rec_cost(uuid, uuid, uuid, text, bigint, date, text) from public, anon, authenticated;
grant execute on function public.record_rec_cost(uuid, uuid, uuid, text, bigint, date, text) to service_role;

create function public.void_rec_cost(p_tenant_id uuid, p_actor_user_id uuid, p_cost_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_costs%rowtype;
begin
  if not private.rec_safe_text(p_reason, 5, 300) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into c from public.rec_costs where tenant_id = p_tenant_id and id = p_cost_id for update;
  if not found then raise exception 'cost not found' using errcode = 'P0404'; end if;
  if c.voided then return jsonb_build_object('status', 'voided', 'replayed', true); end if;
  if c.recorded_by = p_actor_user_id then raise exception 'the person who recorded a cost cannot void it' using errcode = '42501'; end if;
  update public.rec_costs set voided = true, void_reason = btrim(p_reason) where id = c.id;
  perform private.audit(p_tenant_id, 'recruitment.cost.voided', 'rec_cost', c.id::text, '{}'::jsonb, p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'voided', 'replayed', false);
end $$;
revoke all on function public.void_rec_cost(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.void_rec_cost(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- H. Analytics and reports (aggregate only, no personal data)
-- ===========================================================================
create function public.rec_vacancy_status(p_tenant_id uuid) returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(jsonb_build_object('requisition_id', r.id, 'code', r.code, 'department', r.department, 'designation', r.designation, 'status', r.status, 'headcount', r.headcount, 'filled', r.filled_count,
    'open_vacancies', greatest(r.headcount - r.filled_count, 0), 'live_offers', (select count(*) from public.rec_offers o join public.rec_applications a on a.tenant_id = o.tenant_id and a.id = o.application_id where o.tenant_id = r.tenant_id and a.requisition_id = r.id and o.status in ('pending_approval','approved','released','accepted')),
    'active_applications', (select count(*) from public.rec_applications a where a.tenant_id = r.tenant_id and a.requisition_id = r.id and a.stage not in ('rejected','withdrawn','hired','talent_pool')),
    'age_days', (current_date - r.created_at::date)) order by r.created_at desc), '[]'::jsonb)
  from public.rec_requisitions r where r.tenant_id = p_tenant_id $$;
revoke all on function public.rec_vacancy_status(uuid) from public, anon, authenticated;
grant execute on function public.rec_vacancy_status(uuid) to service_role;

create function public.rec_funnel(p_tenant_id uuid, p_requisition_id uuid default null) returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) from (select stage, count(*) n from public.rec_applications where tenant_id = p_tenant_id and (p_requisition_id is null or requisition_id = p_requisition_id) group by stage) q $$;
revoke all on function public.rec_funnel(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rec_funnel(uuid, uuid) to service_role;

-- Time-to-hire: calendar days from application to the hired event; time-to-offer from application to offer creation.
create function public.rec_time_to_hire(p_tenant_id uuid, p_from date default null, p_to date default null) returns jsonb language sql stable security definer set search_path = ''
as $$ with h as (
    select a.id, a.requisition_id, extract(epoch from (a.stage_changed_at - a.applied_at)) / 86400.0 as days from public.rec_applications a
     where a.tenant_id = p_tenant_id and a.stage = 'hired' and (p_from is null or a.stage_changed_at::date >= p_from) and (p_to is null or a.stage_changed_at::date <= p_to))
  select jsonb_build_object('hires', (select count(*) from h), 'avg_days', (select round(avg(days)::numeric, 1) from h), 'median_days', (select round((percentile_cont(0.5) within group (order by days))::numeric, 1) from h),
    'max_days', (select round(max(days)::numeric, 1) from h), 'avg_days_to_offer', (select round(avg(extract(epoch from (o.created_at - a.applied_at)) / 86400.0)::numeric, 1) from public.rec_offers o join public.rec_applications a on a.tenant_id = o.tenant_id and a.id = o.application_id join h on h.id = a.id where o.tenant_id = p_tenant_id)) $$;
revoke all on function public.rec_time_to_hire(uuid, date, date) from public, anon, authenticated;
grant execute on function public.rec_time_to_hire(uuid, date, date) to service_role;

create function public.rec_hiring_cost(p_tenant_id uuid, p_requisition_id uuid default null) returns jsonb language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('total_paise', coalesce((select sum(amount_paise) from public.rec_costs where tenant_id = p_tenant_id and not voided and (p_requisition_id is null or requisition_id = p_requisition_id)), 0),
    'hires', (select count(*) from public.rec_applications where tenant_id = p_tenant_id and stage = 'hired' and (p_requisition_id is null or requisition_id = p_requisition_id)),
    'cost_per_hire_paise', (select case when h.n = 0 then null else round(c.total::numeric / h.n) end from (select coalesce(sum(amount_paise), 0) total from public.rec_costs where tenant_id = p_tenant_id and not voided and (p_requisition_id is null or requisition_id = p_requisition_id)) c,
        (select count(*) n from public.rec_applications where tenant_id = p_tenant_id and stage = 'hired' and (p_requisition_id is null or requisition_id = p_requisition_id)) h),
    'by_category', (select coalesce(jsonb_object_agg(category, s), '{}'::jsonb) from (select category, sum(amount_paise) s from public.rec_costs where tenant_id = p_tenant_id and not voided and (p_requisition_id is null or requisition_id = p_requisition_id) group by category) q)) $$;
revoke all on function public.rec_hiring_cost(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rec_hiring_cost(uuid, uuid) to service_role;

create function public.rec_source_report(p_tenant_id uuid) returns jsonb language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(jsonb_build_object('source', q.source, 'candidates', q.cands, 'applications', q.apps, 'hired', q.hired) order by q.apps desc), '[]'::jsonb)
  from (select c.source, count(distinct c.id) cands, count(a.id) apps, count(a.id) filter (where a.stage = 'hired') hired
          from public.rec_candidates c left join public.rec_applications a on a.tenant_id = c.tenant_id and a.candidate_id = c.id where c.tenant_id = p_tenant_id and c.status <> 'anonymised' group by c.source) q $$;
revoke all on function public.rec_source_report(uuid) from public, anon, authenticated;
grant execute on function public.rec_source_report(uuid) to service_role;

-- ===========================================================================
-- I. Retention, anonymisation and erasure
-- ===========================================================================
create function private.rec_anonymise(p_tenant uuid, p_candidate uuid, p_actor uuid, p_why text) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_keys jsonb;
begin
  select coalesce(jsonb_agg(storage_key), '[]'::jsonb) into v_keys from public.rec_candidate_documents where tenant_id = p_tenant and candidate_id = p_candidate and status <> 'removed';
  update public.rec_candidate_documents set status = 'removed' where tenant_id = p_tenant and candidate_id = p_candidate and status <> 'removed';
  update public.rec_candidate_tokens set expires_at = now() where tenant_id = p_tenant and candidate_id = p_candidate and used_at is null and expires_at > now();
  update public.rec_applications set answers = '{}'::jsonb where tenant_id = p_tenant and candidate_id = p_candidate;
  update public.rec_references set referee_name = null, referee_contact = null, comments = null where tenant_id = p_tenant and application_id in (select id from public.rec_applications where tenant_id = p_tenant and candidate_id = p_candidate);
  update public.rec_talent_pool set status = 'removed', removed_at = now(), removed_reason = 'anonymised' where tenant_id = p_tenant and candidate_id = p_candidate and status = 'active';
  update public.rec_onboarding_handoffs set payload = jsonb_build_object('contract', 'recruitment-onboarding-handoff.v1', 'redacted', true) where tenant_id = p_tenant and application_id in (select id from public.rec_applications where tenant_id = p_tenant and candidate_id = p_candidate) and status in ('rejected','cancelled','dead');
  update public.rec_outbox set status = 'suppressed', last_error = 'candidate anonymised' where tenant_id = p_tenant and candidate_id = p_candidate and status in ('pending','failed','sending');
  update public.rec_candidates set full_name = 'Anonymised candidate', email = null, phone = null, qualification = null, experience_years = null, referrer_user_id = null, status = 'anonymised', anonymised_at = now(), retention_until = null where tenant_id = p_tenant and id = p_candidate;
  perform private.audit(p_tenant, 'recruitment.candidate.anonymised', 'rec_candidate', p_candidate::text, jsonb_build_object('why', p_why), p_actor, 'staff');
  return v_keys;
end $$;
revoke all on function private.rec_anonymise(uuid, uuid, uuid, text) from public, anon, authenticated;

-- A candidate is eligible when retention has lapsed and nothing is in flight. Hired candidates are never touched here (their record belongs to Module 13).
create function private.rec_anonymisable(p_tenant uuid, p_candidate uuid) returns boolean language sql stable security definer set search_path = ''
as $$ select not exists (select 1 from public.rec_applications where tenant_id = p_tenant and candidate_id = p_candidate and stage in ('applied','screening','shortlisted','assessment','interview','offer','verification','joining','hired'))
  and not exists (select 1 from public.rec_talent_pool where tenant_id = p_tenant and candidate_id = p_candidate and status = 'active' and expires_at > now()) $$;
revoke all on function private.rec_anonymisable(uuid, uuid) from public, anon, authenticated;

create function public.run_rec_retention(p_tenant_id uuid, p_actor_user_id uuid, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c record; v_ids jsonb := '[]'::jsonb; v_keys jsonb := '[]'::jsonb; v_n integer := 0; v_pool integer;
begin
  if not p_dry_run then
    update public.rec_talent_pool set status = 'removed', removed_at = now(), removed_reason = 'retention period ended' where tenant_id = p_tenant_id and status = 'active' and expires_at <= now();
    get diagnostics v_pool = row_count;
  end if;
  for c in select id from public.rec_candidates where tenant_id = p_tenant_id and status = 'active' and retention_until is not null and retention_until < current_date order by retention_until limit 500 for update skip locked loop
    if private.rec_anonymisable(p_tenant_id, c.id) then
      v_n := v_n + 1; v_ids := v_ids || to_jsonb(c.id);
      if not p_dry_run then v_keys := v_keys || private.rec_anonymise(p_tenant_id, c.id, p_actor_user_id, 'retention'); end if;
    end if;
  end loop;
  return jsonb_build_object('dry_run', p_dry_run, 'eligible', v_n, 'candidate_ids', v_ids, 'storage_keys_to_delete', v_keys, 'pool_entries_expired', coalesce(v_pool, 0));
end $$;
revoke all on function public.run_rec_retention(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.run_rec_retention(uuid, uuid, boolean) to service_role;

-- Data-subject erasure on request: refused while the candidate is in flight or hired (employment data is Module 13's).
create function public.erase_rec_candidate(p_tenant_id uuid, p_actor_user_id uuid, p_candidate_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.rec_candidates%rowtype; v_keys jsonb;
begin
  if not private.rec_safe_text(p_reason, 5, 300) then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into c from public.rec_candidates where tenant_id = p_tenant_id and id = p_candidate_id for update;
  if not found then raise exception 'candidate not found' using errcode = 'P0404'; end if;
  if c.status = 'anonymised' then return jsonb_build_object('status', 'anonymised', 'replayed', true, 'storage_keys_to_delete', '[]'::jsonb); end if;
  if exists (select 1 from public.rec_applications where tenant_id = p_tenant_id and candidate_id = c.id and stage in ('offer','verification','joining','hired')) then raise exception 'the candidate has an offer, verification, joining or employment in progress' using errcode = 'P0422'; end if;
  update public.rec_applications set stage = 'withdrawn', stage_changed_at = now(), withdrawn_reason = 'erasure request', version = version + 1 where tenant_id = p_tenant_id and candidate_id = c.id and stage in ('applied','screening','shortlisted','assessment','interview','talent_pool');
  v_keys := private.rec_anonymise(p_tenant_id, c.id, p_actor_user_id, left(btrim(p_reason), 100));
  return jsonb_build_object('status', 'anonymised', 'replayed', false, 'storage_keys_to_delete', v_keys);
end $$;
revoke all on function public.erase_rec_candidate(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.erase_rec_candidate(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- J. RLS and grants
-- ===========================================================================
alter table public.rec_external_adapters enable row level security;  alter table public.rec_external_adapters force row level security;
alter table public.rec_outbox enable row level security;             alter table public.rec_outbox force row level security;
alter table public.rec_offers enable row level security;             alter table public.rec_offers force row level security;
alter table public.rec_verification_checks enable row level security; alter table public.rec_verification_checks force row level security;
alter table public.rec_references enable row level security;         alter table public.rec_references force row level security;
alter table public.rec_joinings enable row level security;           alter table public.rec_joinings force row level security;
alter table public.rec_joining_items enable row level security;      alter table public.rec_joining_items force row level security;
alter table public.rec_onboarding_handoffs enable row level security; alter table public.rec_onboarding_handoffs force row level security;
alter table public.rec_talent_pool enable row level security;        alter table public.rec_talent_pool force row level security;
alter table public.rec_costs enable row level security;              alter table public.rec_costs force row level security;

revoke all on public.rec_external_adapters, public.rec_outbox, public.rec_offers, public.rec_verification_checks, public.rec_references, public.rec_joinings, public.rec_joining_items,
  public.rec_onboarding_handoffs, public.rec_talent_pool, public.rec_costs from public, anon, authenticated, service_role;
-- No select grant at all on rec_references and rec_onboarding_handoffs (they hold personal data); reached only through RPCs.
grant select on public.rec_external_adapters, public.rec_outbox, public.rec_offers, public.rec_verification_checks, public.rec_joinings, public.rec_joining_items, public.rec_talent_pool, public.rec_costs to authenticated;
grant select on public.rec_external_adapters, public.rec_outbox, public.rec_offers, public.rec_verification_checks, public.rec_joinings, public.rec_joining_items, public.rec_talent_pool, public.rec_costs to service_role;

create policy rec_adapters_select on public.rec_external_adapters for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy rec_outbox_select on public.rec_outbox for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_offers_select on public.rec_offers for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
create policy rec_checks_select on public.rec_verification_checks for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_joinings_select on public.rec_joinings for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_joining_items_select on public.rec_joining_items for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_talent_pool_select on public.rec_talent_pool for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal','admin_staff']));
create policy rec_costs_select on public.rec_costs for select to authenticated using (private.member_role_in(tenant_id, array['super_admin','principal']));
