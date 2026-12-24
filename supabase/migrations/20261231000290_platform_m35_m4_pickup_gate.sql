-- Platform hardening: M35 (extended day and clubs) <-> M4 (guardians, custody and access). Safety critical.
--
-- Found: M35's check-out looked only at its own authorisation rows and at student_guardians.can_pickup. M4's custody orders (a no-pickup restriction), a disputed or suspended
-- guardian link, an inactive guardian and a protective hold on the child were never consulted, so a guardian M4 would stop at the gate could collect a child from extended day.
--
-- Change: ext_checkout_v1 now asks M4 (private.fam_access_reason in 'pickup' mode) for the guardian who is collecting, whether named directly or through a pickup authorisation,
-- and refuses (audited, HTTP 403) on any answer other than 'allowed'. A protective hold on the child that names no guardian stops every release, including delegates.
-- Where M4 is not installed the gate is a no-op and M35's own checks stand, as before.
-- Recovery: re-create ext_checkout_v1 from 20261230000220_extended_day_clubs_m35.sql and drop private.ext_m4_pickup_block.

create function private.ext_m4_pickup_block(p_tenant uuid, p_student uuid, p_guardian uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_r text;
begin
  if to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is null then return null; end if;
  if to_regclass('public.fam_cases') is not null then
    execute 'select exists (select 1 from public.fam_cases c where c.tenant_id = $1 and c.student_id = $2 and c.protective_hold and c.status <> ''resolved'' and c.guardian_id is null)' into v_r using p_tenant, p_student;
    if v_r::boolean then return 'protective_hold'; end if;
  end if;
  if p_guardian is null then return null; end if;
  execute 'select private.fam_access_reason($1, $2, $3, ''pickup'', ''pickup'')' into v_r using p_tenant, p_student, p_guardian;
  return case when v_r = 'allowed' then null else coalesce(v_r, 'unknown') end;
end $$;
revoke all on function private.ext_m4_pickup_block(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.ext_checkout_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sess public.ext_sessions;
  v_student uuid := (p->>'student_id')::uuid;
  v_key text := p->>'idempotency_key';
  v_auth_id uuid := nullif(p->>'authorisation_id', '')::uuid;
  v_guard_id uuid := nullif(p->>'guardian_id', '')::uuid;
  v_existing public.ext_attendance;
  v_att public.ext_attendance;
  v_auth public.ext_pickup_authorisations;
  v_guard_name text;
  v_picked_name text;
  v_early boolean := coalesce((p->>'early_departure')::boolean, false);
  v_ev public.ext_pickup_events;
  v_gid uuid;
  v_why text;
begin
  if v_key is null or char_length(v_key) < 8 or char_length(v_key) > 100 then
    raise exception 'idempotency_key required' using errcode = '22023';
  end if;
  select * into v_existing from public.ext_attendance where tenant_id = p_tenant_id and checkout_idempotency_key = v_key;
  if v_existing.id is not null then return to_jsonb(v_existing); end if;

  select * into v_sess from public.ext_sessions where tenant_id = p_tenant_id and id = (p->>'session_id')::uuid;
  if v_sess.id is null then raise exception 'session not found' using errcode = 'P0404'; end if;
  if not private.ext_has_duty(p_tenant_id, p_actor_id, array['coordinator', 'programme_manager', 'instructor', 'supervisor', 'reception_pickup'], v_sess.campus_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_att from public.ext_attendance
  where tenant_id = p_tenant_id and session_id = v_sess.id and student_id = v_student for update;
  if v_att.id is null or v_att.checked_in_at is null then
    raise exception 'student must be checked in before check-out' using errcode = 'P0409';
  end if;
  if v_att.checked_out_at is not null then
    return to_jsonb(v_att);
  end if;

  -- STRICT PICKUP AUTHORISATION CHECK: never accept arbitrary client-entered pickup person
  if v_auth_id is null and v_guard_id is null then
    return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'unauthorised_pickup_person');
  end if;

  if v_auth_id is not null then
    select * into v_auth from public.ext_pickup_authorisations
    where tenant_id = p_tenant_id and id = v_auth_id and student_id = v_student;
    if v_auth.id is null or v_auth.status <> 'active' or v_auth.valid_from > now() or (v_auth.valid_until is not null and v_auth.valid_until < now()) then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_pickup_auth', v_auth_id, 'pickup_authorisation_invalid_or_expired');
    end if;
    if v_auth.restricted then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_pickup_auth', v_auth_id, 'restricted_pickup_blocked');
    end if;
    v_picked_name := v_auth.person_name;
  else
    -- Verify M4 guardian can_pickup = true and no active restriction exists for this guardian
    select g.full_name into v_guard_name
    from public.student_guardians sg
    join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guard_id and sg.can_pickup = true;
    if v_guard_name is null then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'guardian_not_authorised_for_pickup');
    end if;
    if exists (
      select 1 from public.ext_pickup_authorisations r
      where r.tenant_id = p_tenant_id and r.student_id = v_student and r.guardian_id = v_guard_id and r.restricted = true and r.status = 'active'
    ) then
      return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'restricted_pickup_blocked');
    end if;
    v_picked_name := v_guard_name;
  end if;

  -- M4 gate (safety critical). M35 keeps its own authorisations, but M4 owns custody orders, disputes, suspended links and protective holds: a release that M4 would refuse is refused here too.
  v_gid := coalesce(v_guard_id, v_auth.guardian_id);
  v_why := private.ext_m4_pickup_block(p_tenant_id, v_student, v_gid);
  if v_why is not null then
    return private.ext_denied(p_tenant_id, p_actor_id, v_sess.campus_id, 'ext_attendance', v_att.id, 'm4_' || v_why);
  end if;

  update public.ext_attendance set
    status = case when v_early then 'early_departure' else 'checked_out' end,
    checked_out_at = now(),
    checked_out_by = p_actor_id,
    checkout_idempotency_key = v_key,
    updated_at = now()
  where tenant_id = p_tenant_id and id = v_att.id returning * into v_att;

  insert into public.ext_pickup_events (
    tenant_id, attendance_id, session_id, student_id, campus_id,
    authorisation_id, guardian_id, picked_up_by_name, verification_method,
    id_last4, reception_handover_id, early_departure, verified_by, notes
  ) values (
    p_tenant_id, v_att.id, v_sess.id, v_student, v_sess.campus_id,
    v_auth_id, v_guard_id, v_picked_name, coalesce(p->>'verification_method', 'guardian_id_check'),
    nullif(p->>'id_last4', ''), nullif(p->>'reception_handover_id', '')::uuid,
    v_early, p_actor_id, p->>'notes'
  ) returning * into v_ev;

  perform private.ext_notify_guardians(p_tenant_id, v_student, 'Extended-Day Pickup Confirmed', 'Your child was checked out safely from extended day.');
  perform private.ext_log(p_tenant_id, p_actor_id, 'attendance.checked_out', v_sess.campus_id, v_student, 'ext_pickup_event', v_ev.id, jsonb_build_object('early_departure', v_early, 'verification_method', v_ev.verification_method));
  return jsonb_build_object('attendance', to_jsonb(v_att), 'pickup_event', to_jsonb(v_ev));
end $$;
