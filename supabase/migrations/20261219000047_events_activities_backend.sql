-- DronaIQ Module 24 — transactional events, activities, registration and attendance.
-- Existing calendar, event and participation tables remain the canonical records.

alter table public.school_events
  add column calendar_type text not null default 'cultural',
  add column category text not null default 'other',
  add column description text,
  add column eligibility_json jsonb not null default '{}'::jsonb,
  add column max_participants integer,
  add column waitlist_enabled boolean not null default true,
  add column registration_opens_at timestamptz,
  add column registration_closes_at timestamptz,
  add column starts_at time,
  add column ends_at time,
  add column fee_amount_paise bigint not null default 0,
  add column requires_guardian_consent boolean not null default true,
  add column organizer_staff_id uuid,
  add column approval_status text not null default 'approved',
  add column approved_by uuid,
  add column approved_at timestamptz,
  add column updated_by uuid,
  add column cancellation_reason text;

update public.school_events
   set approved_by = coalesce(created_by, gen_random_uuid()),
       approved_at = created_at
 where approval_status = 'approved';

alter table public.school_events
  drop constraint if exists school_events_event_type_check,
  drop constraint if exists school_events_status_check;

alter table public.school_events
  add constraint school_events_event_type_check check (event_type in (
    'sports_day', 'annual_function', 'competition', 'exhibition', 'club_activity',
    'inter_school', 'academic', 'cultural', 'ceremony', 'field_trip', 'workshop', 'other'
  )),
  add constraint school_events_status_check check (status in (
    'draft', 'planned', 'registration_open', 'completed', 'cancelled'
  )),
  add constraint school_events_calendar_type_check check (calendar_type in ('academic', 'cultural')),
  add constraint school_events_category_check check (category in (
    'academic', 'cultural', 'sports', 'arts', 'competition', 'ceremony',
    'field_trip', 'workshop', 'community', 'other'
  )),
  add constraint school_events_eligibility_object check (jsonb_typeof(eligibility_json) = 'object'),
  add constraint school_events_eligibility_arrays check (
    (not (eligibility_json ? 'student_ids') or jsonb_typeof(eligibility_json->'student_ids') = 'array')
    and (not (eligibility_json ? 'class_ids') or jsonb_typeof(eligibility_json->'class_ids') = 'array')
    and (not (eligibility_json ? 'section_ids') or jsonb_typeof(eligibility_json->'section_ids') = 'array')
    and (not (eligibility_json ? 'staff_ids') or jsonb_typeof(eligibility_json->'staff_ids') = 'array')
  ),
  add constraint school_events_capacity_positive check (max_participants is null or max_participants > 0),
  add constraint school_events_fee_nonnegative check (fee_amount_paise >= 0),
  add constraint school_events_registration_window check (
    registration_opens_at is null or registration_closes_at is null or registration_closes_at >= registration_opens_at
  ),
  add constraint school_events_approval_status_check check (approval_status in ('pending', 'approved', 'rejected')),
  add constraint school_events_approved_has_actor check (
    (approval_status <> 'approved') or (approved_by is not null and approved_at is not null)
  ),
  add constraint school_events_time_order check (starts_at is null or ends_at is null or ends_at > starts_at),
  add foreign key (tenant_id, organizer_staff_id)
    references public.staff_profiles (tenant_id, id) on delete set null (organizer_staff_id);

create index school_events_tenant_calendar_idx
  on public.school_events (tenant_id, calendar_type, starts_on, ends_on);
create index school_events_tenant_approval_idx
  on public.school_events (tenant_id, approval_status, starts_on);

alter table public.event_participations
  alter column student_id drop not null,
  add column staff_id uuid,
  add column participant_type text not null default 'student',
  add column status text not null default 'registered',
  add column waitlist_position integer,
  add column idempotency_key text not null default gen_random_uuid()::text,
  add column checked_in_at timestamptz,
  add column checked_in_by uuid,
  add column updated_by uuid,
  add column updated_at timestamptz not null default now(),
  add column fee_collect_request_id uuid;

alter table public.event_participations
  add constraint event_participations_participant_type_check check (participant_type in ('student', 'staff')),
  add constraint event_participations_exactly_one_person check (
    (participant_type = 'student' and student_id is not null and staff_id is null)
    or (participant_type = 'staff' and student_id is null and staff_id is not null)
  ),
  add constraint event_participations_status_check check (status in (
    'pending_payment', 'registered', 'waitlisted', 'checked_in', 'cancelled', 'no_show'
  )),
  add constraint event_participations_waitlist_position_check check (
    (status = 'waitlisted' and waitlist_position is not null and waitlist_position > 0)
    or (status <> 'waitlisted' and waitlist_position is null)
  ),
  add constraint event_participations_idempotency_not_blank check (length(btrim(idempotency_key)) > 0),
  add foreign key (tenant_id, staff_id)
    references public.staff_profiles (tenant_id, id) on delete cascade;

create unique index event_participations_staff_unique
  on public.event_participations (tenant_id, event_id, staff_id) where staff_id is not null;
create unique index event_participations_idempotency_unique
  on public.event_participations (tenant_id, event_id, idempotency_key);
create index event_participations_capacity_idx
  on public.event_participations (tenant_id, event_id, status, created_at);

create table public.event_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  decision text not null check (decision in ('approved', 'rejected')),
  actor_id uuid not null references auth.users(id),
  actor_role text not null,
  comments text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade
);
create index event_approvals_tenant_event_idx
  on public.event_approvals (tenant_id, event_id, created_at desc);

create table public.event_activity_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  participant_id uuid,
  action text not null,
  actor_id uuid,
  actor_role text,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade,
  constraint event_activity_history_before_object check (before_json is null or jsonb_typeof(before_json) = 'object'),
  constraint event_activity_history_after_object check (after_json is null or jsonb_typeof(after_json) = 'object')
);
create index event_activity_history_tenant_event_idx
  on public.event_activity_history (tenant_id, event_id, created_at desc);

create table public.event_guardian_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  student_id uuid not null,
  guardian_id uuid not null,
  action text not null check (action in ('granted', 'revoked')),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id) on delete cascade
);
create index event_guardian_consents_latest_idx
  on public.event_guardian_consents (tenant_id, event_id, student_id, guardian_id, created_at desc);

create table public.event_certificate_issuances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  participation_id uuid not null references public.event_participations(id) on delete cascade,
  certificate_id uuid,
  status text not null default 'pending' check (status in ('pending', 'requested', 'failed')),
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint event_certificate_issuances_participation_unique unique (tenant_id, participation_id),
  foreign key (tenant_id, event_id) references public.school_events (tenant_id, id) on delete cascade,
  foreign key (tenant_id, certificate_id) references public.issued_certificates (tenant_id, id) on delete set null (certificate_id)
);
create index event_certificate_issuances_event_idx
  on public.event_certificate_issuances (tenant_id, event_id, status);

drop policy if exists school_events_select_member on public.school_events;
create policy school_events_select_approved_or_staff on public.school_events
  for select to authenticated
  using (
    private.is_tenant_member(tenant_id, array['super_admin','trustee','principal','admin_staff','teacher','accountant']::public.membership_role[])
    or (private.is_tenant_member(tenant_id) and approval_status = 'approved' and status <> 'cancelled')
  );

drop policy if exists event_participations_select_member on public.event_participations;
create policy event_participations_select_related on public.event_participations
  for select to authenticated
  using (
    private.is_tenant_member(tenant_id, array['super_admin','trustee','principal','admin_staff','teacher','accountant']::public.membership_role[])
    or (
      student_id is not null and (
        private.is_guardian_of(tenant_id, student_id)
        or exists (
          select 1 from public.students s
           where s.tenant_id = event_participations.tenant_id
             and s.id = event_participations.student_id and s.user_id = (select auth.uid())
        )
      )
    )
    or (
      staff_id is not null
      and private.member_role_in(tenant_id, array['teacher'])
      and exists (
        select 1 from public.staff_profiles s
         where s.tenant_id = event_participations.tenant_id
           and s.id = event_participations.staff_id and s.user_id = (select auth.uid())
      )
    )
  );

alter table public.event_approvals enable row level security;
alter table public.event_approvals force row level security;
alter table public.event_activity_history enable row level security;
alter table public.event_activity_history force row level security;
alter table public.event_guardian_consents enable row level security;
alter table public.event_guardian_consents force row level security;
alter table public.event_certificate_issuances enable row level security;
alter table public.event_certificate_issuances force row level security;

revoke all on public.event_approvals from public, anon, authenticated, service_role;
revoke all on public.event_activity_history from public, anon, authenticated, service_role;
revoke all on public.event_guardian_consents from public, anon, authenticated, service_role;
revoke all on public.event_certificate_issuances from public, anon, authenticated, service_role;
grant select, insert on public.event_approvals, public.event_activity_history, public.event_guardian_consents to service_role;
grant select, insert, update, delete on public.event_certificate_issuances to service_role;

grant select on public.event_approvals, public.event_activity_history, public.event_guardian_consents,
  public.event_certificate_issuances to authenticated;

create policy event_approvals_select_staff on public.event_approvals
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','trustee','principal','admin_staff','teacher']::public.membership_role[]));
create policy event_activity_history_select_staff on public.event_activity_history
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','trustee','principal','admin_staff','teacher']::public.membership_role[]));
create policy event_guardian_consents_select_related on public.event_guardian_consents
  for select to authenticated
  using (
    private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[])
    or private.is_guardian_of(tenant_id, student_id)
  );
create policy event_certificate_issuances_select_staff on public.event_certificate_issuances
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));

create function private.m24_append_only_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Module 24 history and consent ledgers are append-only' using errcode = '42501';
end $$;
revoke all on function private.m24_append_only_guard() from public, anon, authenticated;
create trigger event_approvals_append_only before update or delete on public.event_approvals
  for each row execute function private.m24_append_only_guard();
create trigger event_activity_history_append_only before update or delete on public.event_activity_history
  for each row execute function private.m24_append_only_guard();
create trigger event_guardian_consents_append_only before update or delete on public.event_guardian_consents
  for each row execute function private.m24_append_only_guard();

create function private.m24_require_actor(p_tenant_id uuid, p_actor_id uuid, p_allowed_roles text[])
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_role text;
begin
  select m.role::text into v_role
    from public.tenant_memberships m
   where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active';
  if v_role is null then raise exception 'active tenant membership required' using errcode = '42501'; end if;
  if p_allowed_roles is not null and not (v_role = any (p_allowed_roles)) then
    raise exception 'role is not allowed for this event action' using errcode = '42501';
  end if;
  return v_role;
end $$;
revoke all on function private.m24_require_actor(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function private.m24_require_actor(uuid, uuid, text[]) to service_role;

create function private.m24_notify_v1(p_tenant_id uuid, p_event_type text, p_payload jsonb, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.to_regprocedure('public.emit_domain_event(uuid,text,jsonb,text)') is null then
    raise exception 'Module 18 notification adapter v1 unavailable' using errcode = 'P0503';
  end if;
  execute 'select public.emit_domain_event($1, $2, $3, $4)'
    using p_tenant_id, p_event_type, p_payload, p_key;
end $$;
revoke all on function private.m24_notify_v1(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function private.m24_notify_v1(uuid, text, jsonb, text) to service_role;

create function public.activities_event_notification_v1(
  p_tenant_id uuid, p_event_id uuid, p_participation_id uuid, p_event_type text
) returns table (audience text, recipient_phone text, student_id uuid, target_key text, variables text[])
language plpgsql
security definer
set search_path = ''
as $$
declare v_event public.school_events%rowtype;
begin
  if p_event_type not in (
    'activities.event.created', 'activities.event.updated', 'activities.event.approved',
    'activities.event.rejected', 'activities.event.registration_open', 'activities.event.completed',
    'activities.event.cancelled', 'activities.event.participation_registered',
    'activities.event.participation_cancelled', 'activities.event.participation_event_cancelled',
    'activities.event.attendance_recorded', 'activities.event.award_recorded',
    'activities.event.fee_paid', 'activities.event.waitlist_promoted',
    'activities.event.guardian_consent', 'activities.event.guardian_consent.granted',
    'activities.event.guardian_consent.revoked', 'activities.event.guardian_consent_revoked',
    'activities.event.certificate_requested', 'activities.event.certificate_failed'
  ) then
    raise exception 'unsupported event notification type' using errcode = '22023';
  end if;

  select e.* into v_event
    from public.school_events e
   where e.tenant_id = p_tenant_id and e.id = p_event_id;
  if not found then return; end if;

  if p_participation_id is null then
    return query
      select 'principal'::text, null::text, null::uuid, 'principal'::text,
        array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type]
      union all
      select 'staff'::text, null::text, null::uuid, 'staff'::text,
        array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type];
    return;
  end if;

  return query
    select 'staff'::text, null::text, null::uuid, 'staff'::text,
      array[v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type];

  return query
    select 'parent'::text, g.phone, s.id, p.id::text || ':' || g.id::text,
      array[s.full_name, v_event.title, v_event.starts_on::text, coalesce(v_event.venue, ''), p_event_type]
    from public.event_participations p
    join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id
    join public.student_guardians sg on sg.tenant_id = s.tenant_id and sg.student_id = s.id and sg.receives_alerts
    join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where p.tenant_id = p_tenant_id and p.event_id = p_event_id
      and p.id = p_participation_id and g.phone is not null;
end $$;
revoke all on function public.activities_event_notification_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.activities_event_notification_v1(uuid, uuid, uuid, text) to service_role;

create function private.m24_event_history_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_tenant uuid;
  v_event uuid;
  v_participant uuid;
  v_actor uuid;
  v_role text;
  v_action text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;

  if tg_table_name = 'school_events' then
    v_tenant := coalesce((v_new->>'tenant_id')::uuid, (v_old->>'tenant_id')::uuid);
    v_event := coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid);
    v_actor := coalesce(nullif(v_new->>'updated_by','')::uuid, nullif(v_new->>'created_by','')::uuid);
    v_action := 'event.' || lower(tg_op);
  else
    v_tenant := coalesce((v_new->>'tenant_id')::uuid, (v_old->>'tenant_id')::uuid);
    v_event := coalesce((v_new->>'event_id')::uuid, (v_old->>'event_id')::uuid);
    v_participant := coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid);
    v_actor := coalesce(nullif(v_new->>'updated_by','')::uuid, nullif(v_new->>'checked_in_by','')::uuid, nullif(v_new->>'recorded_by','')::uuid);
    v_action := 'participation.' || lower(tg_op);
  end if;

  select m.role::text into v_role from public.tenant_memberships m
   where m.tenant_id = v_tenant and m.user_id = v_actor and m.status = 'active';
  insert into public.event_activity_history
    (tenant_id, event_id, participant_id, action, actor_id, actor_role, before_json, after_json)
  values (v_tenant, v_event, v_participant, v_action, v_actor, v_role, v_old, v_new);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.m24_event_history_trigger() from public, anon, authenticated;

create trigger school_events_activity_history
  after insert or update or delete on public.school_events
  for each row execute function private.m24_event_history_trigger();
create trigger event_participations_activity_history
  after insert or update or delete on public.event_participations
  for each row execute function private.m24_event_history_trigger();

create function private.m24_fee_request_v1(p_tenant_id uuid, p_student_id uuid, p_amount_paise bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_request uuid; v_reference text; v_payable bigint;
begin
  if pg_catalog.to_regprocedure('public.fee_create_collect_request(uuid,uuid,bigint,public.convenience_fee_bearer,bigint,integer)') is null then
    raise exception 'Module 11 event fee adapter v1 unavailable' using errcode = 'P0503';
  end if;
  execute 'select request_id, reference, payable_paise from public.fee_create_collect_request($1, $2, $3, ''school''::public.convenience_fee_bearer, 0, 60)'
    into v_request, v_reference, v_payable using p_tenant_id, p_student_id, p_amount_paise;
  return jsonb_build_object('request_id', v_request, 'reference', v_reference, 'payable_paise', v_payable);
end $$;
revoke all on function private.m24_fee_request_v1(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function private.m24_fee_request_v1(uuid, uuid, bigint) to service_role;

create function private.m24_promote_waitlist_v1(p_tenant_id uuid, p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.school_events%rowtype;
  v_row public.event_participations%rowtype;
  v_active integer;
begin
  select * into v_event from public.school_events
   where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found or v_event.status <> 'registration_open' or v_event.approval_status <> 'approved' then return; end if;

  select count(*) into v_active from public.event_participations
   where tenant_id = p_tenant_id and event_id = p_event_id
     and status in ('registered', 'pending_payment', 'checked_in');

  loop
    if v_event.max_participants is not null and v_active >= v_event.max_participants then exit; end if;
    select * into v_row from public.event_participations
     where tenant_id = p_tenant_id and event_id = p_event_id and status = 'waitlisted'
     order by waitlist_position, created_at, id limit 1 for update;
    if not found then exit; end if;

    if v_row.participant_type = 'student' and v_event.fee_amount_paise > 0 then
      update public.event_participations
         set status = 'pending_payment', waitlist_position = null, updated_at = now()
       where id = v_row.id;
      update public.event_participations set fee_collect_request_id = (private.m24_fee_request_v1(
        p_tenant_id, v_row.student_id, v_event.fee_amount_paise)->>'request_id')::uuid
       where id = v_row.id;
    else
      update public.event_participations
         set status = 'registered', waitlist_position = null, updated_at = now()
       where id = v_row.id;
    end if;
    v_active := v_active + 1;
    perform private.m24_notify_v1(p_tenant_id, 'activities.event.waitlist_promoted',
      jsonb_build_object('event_id', p_event_id, 'participation_id', v_row.id),
      'm24-promoted:' || v_row.id::text);
  end loop;
end $$;
revoke all on function private.m24_promote_waitlist_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function private.m24_promote_waitlist_v1(uuid, uuid) to service_role;

create function public.activities_event_create_v1(p_tenant_id uuid, p_actor_id uuid, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if jsonb_typeof(p_input) <> 'object' then raise exception 'event input must be an object' using errcode = '22023'; end if;

  insert into public.school_events (
    tenant_id, academic_session_id, title, event_type, starts_on, ends_on, venue,
    status, coordinator_staff_id, created_by, calendar_type, category, description,
    eligibility_json, max_participants, waitlist_enabled, registration_opens_at,
    registration_closes_at, starts_at, ends_at, fee_amount_paise,
    requires_guardian_consent, organizer_staff_id, approval_status, updated_by
  ) values (
    p_tenant_id, (p_input->>'academic_session_id')::uuid, p_input->>'title',
    p_input->>'event_type', (p_input->>'starts_on')::date, (p_input->>'ends_on')::date,
    p_input->>'venue', 'planned', nullif(p_input->>'coordinator_staff_id','')::uuid,
    p_actor_id, coalesce(p_input->>'calendar_type','cultural'), coalesce(p_input->>'category','other'),
    p_input->>'description', coalesce(p_input->'eligibility_json','{}'::jsonb),
    nullif(p_input->>'max_participants','')::integer,
    coalesce((p_input->>'waitlist_enabled')::boolean,true),
    nullif(p_input->>'registration_opens_at','')::timestamptz,
    nullif(p_input->>'registration_closes_at','')::timestamptz,
    nullif(p_input->>'starts_at','')::time, nullif(p_input->>'ends_at','')::time,
    coalesce(nullif(p_input->>'fee_amount_paise','')::bigint,0),
    coalesce((p_input->>'requires_guardian_consent')::boolean,true),
    nullif(p_input->>'organizer_staff_id','')::uuid, 'pending', p_actor_id
  ) returning * into v_event;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.created', 'school_events', v_event.id::text,
          jsonb_build_object('calendar_type', v_event.calendar_type, 'category', v_event.category));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.created',
    jsonb_build_object('event_id', v_event.id, 'approval_status', v_event.approval_status),
    'm24-created:' || v_event.id::text);
  return to_jsonb(v_event);
end $$;

create function public.activities_event_update_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype; v_active integer;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'event update must contain fields' using errcode = '22023';
  end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status in ('cancelled','completed') then raise exception 'event is not editable' using errcode = 'P0409'; end if;
  if p_patch ? 'max_participants' and nullif(p_patch->>'max_participants','') is not null then
    select count(*) into v_active from public.event_participations
     where tenant_id = p_tenant_id and event_id = p_event_id
       and status in ('pending_payment','registered','checked_in');
    if (p_patch->>'max_participants')::integer < v_active then
      raise exception 'capacity cannot be less than active registrations' using errcode = 'P0413';
    end if;
  end if;

  update public.school_events set
    title = case when p_patch ? 'title' then p_patch->>'title' else title end,
    event_type = case when p_patch ? 'event_type' then p_patch->>'event_type' else event_type end,
    calendar_type = case when p_patch ? 'calendar_type' then p_patch->>'calendar_type' else calendar_type end,
    category = case when p_patch ? 'category' then p_patch->>'category' else category end,
    starts_on = case when p_patch ? 'starts_on' then (p_patch->>'starts_on')::date else starts_on end,
    ends_on = case when p_patch ? 'ends_on' then (p_patch->>'ends_on')::date else ends_on end,
    starts_at = case when p_patch ? 'starts_at' then nullif(p_patch->>'starts_at','')::time else starts_at end,
    ends_at = case when p_patch ? 'ends_at' then nullif(p_patch->>'ends_at','')::time else ends_at end,
    venue = case when p_patch ? 'venue' then p_patch->>'venue' else venue end,
    description = case when p_patch ? 'description' then p_patch->>'description' else description end,
    eligibility_json = case when p_patch ? 'eligibility_json' then p_patch->'eligibility_json' else eligibility_json end,
    max_participants = case when p_patch ? 'max_participants' then nullif(p_patch->>'max_participants','')::integer else max_participants end,
    waitlist_enabled = case when p_patch ? 'waitlist_enabled' then (p_patch->>'waitlist_enabled')::boolean else waitlist_enabled end,
    registration_opens_at = case when p_patch ? 'registration_opens_at' then nullif(p_patch->>'registration_opens_at','')::timestamptz else registration_opens_at end,
    registration_closes_at = case when p_patch ? 'registration_closes_at' then nullif(p_patch->>'registration_closes_at','')::timestamptz else registration_closes_at end,
    fee_amount_paise = case when p_patch ? 'fee_amount_paise' then (p_patch->>'fee_amount_paise')::bigint else fee_amount_paise end,
    requires_guardian_consent = case when p_patch ? 'requires_guardian_consent' then (p_patch->>'requires_guardian_consent')::boolean else requires_guardian_consent end,
    coordinator_staff_id = case when p_patch ? 'coordinator_staff_id' then nullif(p_patch->>'coordinator_staff_id','')::uuid else coordinator_staff_id end,
    organizer_staff_id = case when p_patch ? 'organizer_staff_id' then nullif(p_patch->>'organizer_staff_id','')::uuid else organizer_staff_id end,
    approval_status = 'pending', approved_by = null, approved_at = null,
    status = 'planned'     , updated_by = p_actor_id, updated_at = now()
  where tenant_id = p_tenant_id and id = p_event_id
  returning * into v_event;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.updated', 'school_events', p_event_id::text);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.updated',
    jsonb_build_object('event_id', p_event_id, 'approval_status', 'pending'),
    'm24-updated:' || p_event_id::text || ':' || v_event.updated_at::text);
  return to_jsonb(v_event);
end $$;

create function public.activities_event_decide_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_decision text, p_comments text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal']);
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'invalid approval decision' using errcode = '22023'; end if;
  if p_decision = 'rejected' and nullif(btrim(p_comments),'') is null then
    raise exception 'rejection comments are required' using errcode = '22023';
  end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status in ('cancelled','completed') then raise exception 'event cannot be approved in its current state' using errcode = 'P0409'; end if;
  if v_event.approval_status <> 'pending' then raise exception 'event is not awaiting approval' using errcode = 'P0409'; end if;

  update public.school_events set
    approval_status = p_decision, approved_by = case when p_decision = 'approved' then p_actor_id else null end,
    approved_at = case when p_decision = 'approved' then now() else null end,
    status = case when p_decision = 'approved' then 'planned' else 'draft' end,
    updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  insert into public.event_approvals (tenant_id, event_id, decision, actor_id, actor_role, comments)
  values (p_tenant_id, p_event_id, p_decision, p_actor_id, v_role, left(p_comments, 1000));
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.' || p_decision, 'school_events', p_event_id::text,
          jsonb_build_object('comments', p_comments));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.' || p_decision,
    jsonb_build_object('event_id', p_event_id, 'decision', p_decision),
    'm24-approval:' || p_event_id::text || ':' || v_event.updated_at::text);
  return to_jsonb(v_event);
end $$;

create function public.activities_event_status_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if p_status is null or p_status not in ('registration_open','completed') then raise exception 'invalid event status transition' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.approval_status <> 'approved' or v_event.status in ('cancelled','completed') then
    raise exception 'approved event required' using errcode = 'P0409';
  end if;
  if p_status = 'completed' and v_event.ends_on > current_date then
    raise exception 'event cannot be completed before its end date' using errcode = 'P0409';
  end if;
  update public.school_events set status = p_status, updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  if p_status = 'registration_open' then
    perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id);
  end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.' || p_status, 'school_events', p_event_id::text);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.' || p_status,
    jsonb_build_object('event_id', p_event_id, 'status', p_status),
    'm24-status:' || p_event_id::text || ':' || p_status || ':' || v_event.updated_at::text);
  return to_jsonb(v_event);
end $$;

create function public.activities_event_cancel_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  if nullif(btrim(p_reason),'') is null then raise exception 'cancellation reason is required' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status = 'completed' then raise exception 'completed event cannot be cancelled' using errcode = 'P0409'; end if;
  if v_event.status = 'cancelled' then return to_jsonb(v_event); end if;
  update public.school_events set status = 'cancelled', cancellation_reason = left(btrim(p_reason),500),
    updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_event_id returning * into v_event;
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.cancelled',
    jsonb_build_object('event_id', p_event_id),
    'm24-cancelled:' || p_event_id::text);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.participation_event_cancelled',
    jsonb_build_object('event_id', p_event_id, 'participation_id', p.id),
    'm24-event-cancelled-participation:' || p.id::text)
    from public.event_participations p
   where p.tenant_id = p_tenant_id and p.event_id = p_event_id
     and p.status in ('pending_payment','registered','waitlisted');
  update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now()
   where tenant_id = p_tenant_id and event_id = p_event_id and status in ('pending_payment','registered','waitlisted');
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.cancelled', 'school_events', p_event_id::text,
          jsonb_build_object('reason', left(btrim(p_reason),500)));
  return to_jsonb(v_event);
end $$;

create function public.activities_event_register_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_student_id uuid, p_staff_id uuid,
  p_idempotency_key text, p_house_id uuid default null, p_club_id uuid default null,
  p_role_or_category text default null, p_remarks text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_event public.school_events%rowtype;
  v_participation public.event_participations%rowtype;
  v_status text;
  v_waitlist integer;
  v_active integer;
  v_fee jsonb;
  v_guardian_ok boolean;
  v_student_class uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, null);
  if nullif(btrim(p_idempotency_key),'') is null then raise exception 'idempotency key required' using errcode = '22023'; end if;
  if (p_student_id is null) = (p_staff_id is null) then raise exception 'exactly one participant is required' using errcode = '22023'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status <> 'registration_open' or v_event.approval_status <> 'approved' then
    raise exception 'event registration is not open' using errcode = 'P0409';
  end if;
  if v_event.registration_opens_at is not null and v_event.registration_opens_at > now() then
    raise exception 'registration has not opened' using errcode = 'P0409';
  end if;
  if v_event.registration_closes_at is not null and v_event.registration_closes_at < now() then
    raise exception 'registration has closed' using errcode = 'P0409';
  end if;

  if p_student_id is not null then
    if v_role = 'student' and not exists (
      select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id and s.user_id = p_actor_id
    ) then raise exception 'student may only register self' using errcode = '42501'; end if;
    if v_role = 'parent' and not exists (
      select 1 from public.student_guardians sg join public.guardians g
        on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
       where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor_id
    ) then raise exception 'guardian may only register linked child' using errcode = '42501'; end if;
    if v_role in ('teacher','admin_staff','principal','super_admin','trustee','accountant') and not exists (
      select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id
    ) then raise exception 'student not found' using errcode = 'P0404'; end if;

    select * into v_participation from public.event_participations p
      where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.student_id = p_student_id
      for update;
    if found and v_participation.status <> 'cancelled' then
      if v_participation.fee_collect_request_id is not null then
        select jsonb_build_object('request_id', r.id, 'reference', r.reference, 'payable_paise', r.payable_paise)
          into v_fee from public.fee_collect_requests r
         where r.tenant_id = p_tenant_id and r.id = v_participation.fee_collect_request_id;
      end if;
      return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', true, 'fee', v_fee);
    end if;

    if v_event.requires_guardian_consent then
      select exists (
        select 1 from public.event_guardian_consents c
        join public.consent_current cc on cc.tenant_id = c.tenant_id and cc.student_id = c.student_id
          and cc.purpose = 'educational_safety' and cc.granted
        where c.tenant_id = p_tenant_id and c.event_id = p_event_id and c.student_id = p_student_id
          and c.action = 'granted'
          and c.created_at = (select max(c2.created_at) from public.event_guardian_consents c2
            where c2.tenant_id = c.tenant_id and c2.event_id = c.event_id
              and c2.student_id = c.student_id and c2.guardian_id = c.guardian_id)
      ) into v_guardian_ok;
      if not coalesce(v_guardian_ok,false) then raise exception 'current guardian consent required' using errcode = 'P0451'; end if;
    end if;
    if v_event.eligibility_json ? 'student_ids' and not exists (
      select 1 from jsonb_array_elements_text(v_event.eligibility_json->'student_ids') x where x = p_student_id::text
    ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
    if v_event.eligibility_json ? 'class_ids' then
      select e.class_id into v_student_class from public.student_enrollments e
       where e.tenant_id = p_tenant_id and e.student_id = p_student_id
         and e.academic_session_id = v_event.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')
       limit 1;
      if v_student_class is null or not exists (
        select 1 from jsonb_array_elements_text(v_event.eligibility_json->'class_ids') x where x = v_student_class::text
      ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
    end if;
    if v_event.eligibility_json ? 'section_ids' and not exists (
      select 1 from public.student_enrollments e
      join jsonb_array_elements_text(v_event.eligibility_json->'section_ids') allowed on allowed = e.section_id::text
      where e.tenant_id = p_tenant_id and e.student_id = p_student_id
        and e.academic_session_id = v_event.academic_session_id and e.enrollment_status not in ('transferred','withdrawn')
    ) then raise exception 'student is not eligible' using errcode = 'P0415'; end if;
  else
    if v_role = 'teacher' and not exists (
      select 1 from public.staff_profiles s where s.tenant_id = p_tenant_id and s.id = p_staff_id and s.user_id = p_actor_id
    ) then raise exception 'staff member may only register self' using errcode = '42501'; end if;
    if v_role in ('parent','student') then raise exception 'role cannot register staff' using errcode = '42501'; end if;
    if v_event.eligibility_json ? 'staff_ids' and not exists (
      select 1 from jsonb_array_elements_text(v_event.eligibility_json->'staff_ids') x where x = p_staff_id::text
    ) then raise exception 'staff member is not eligible' using errcode = 'P0415'; end if;
    select * into v_participation from public.event_participations p
      where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.staff_id = p_staff_id
      for update;
    if found and v_participation.status <> 'cancelled' then
      return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', true, 'fee', null);
    end if;
  end if;

  select count(*) into v_active from public.event_participations p
   where p.tenant_id = p_tenant_id and p.event_id = p_event_id
     and p.status in ('pending_payment','registered','checked_in');
  if v_event.max_participants is not null and v_active >= v_event.max_participants then
    if not v_event.waitlist_enabled then raise exception 'event capacity reached' using errcode = 'P0413'; end if;
    select coalesce(max(p.waitlist_position),0) + 1 into v_waitlist
      from public.event_participations p where p.tenant_id = p_tenant_id and p.event_id = p_event_id and p.status = 'waitlisted';
    v_status := 'waitlisted';
  else
    v_status := case when p_student_id is not null and v_event.fee_amount_paise > 0 then 'pending_payment' else 'registered' end;
    v_waitlist := null;
  end if;

  if v_participation.id is not null then
    update public.event_participations set
      status = v_status, waitlist_position = v_waitlist, idempotency_key = p_idempotency_key,
      house_id = p_house_id, club_id = p_club_id, role_or_category = p_role_or_category,
      remarks = p_remarks, recorded_by = p_actor_id, updated_by = p_actor_id, updated_at = now(),
      fee_collect_request_id = null
     where id = v_participation.id returning * into v_participation;
  else
    insert into public.event_participations (
      tenant_id, event_id, student_id, staff_id, participant_type, house_id, club_id,
      role_or_category, position_awarded, remarks, recorded_by, status, waitlist_position,
      idempotency_key, updated_by
    ) values (
      p_tenant_id, p_event_id, p_student_id, p_staff_id,
      case when p_student_id is null then 'staff' else 'student' end,
      p_house_id, p_club_id, p_role_or_category, 'participant', p_remarks, p_actor_id,
      v_status, v_waitlist, p_idempotency_key, p_actor_id
    ) returning * into v_participation;
  end if;

  if v_status = 'pending_payment' then
    v_fee := private.m24_fee_request_v1(p_tenant_id, p_student_id, v_event.fee_amount_paise);
    update public.event_participations set fee_collect_request_id = (v_fee->>'request_id')::uuid, updated_by = p_actor_id
     where id = v_participation.id returning * into v_participation;
  end if;

  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event_participation.registered', 'event_participations',
    v_participation.id::text, jsonb_build_object('event_id', p_event_id, 'status', v_status));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.participation_registered',
    jsonb_build_object('event_id', p_event_id, 'participation_id', v_participation.id, 'status', v_status),
    'm24-registration:' || v_participation.id::text || ':' || p_idempotency_key);
  return jsonb_build_object('participation', to_jsonb(v_participation), 'replayed', false, 'fee', v_fee);
end $$;

create function public.activities_event_consent_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_student_id uuid, p_action text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_guardian uuid; v_event public.school_events%rowtype; v_id uuid;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['parent']);
  if p_action is null or p_action not in ('granted','revoked') then raise exception 'invalid consent action' using errcode = '22023'; end if;
  select g.id into v_guardian from public.student_guardians sg
  join public.guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
  where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id and g.user_id = p_actor_id
  limit 1;
  if v_guardian is null then raise exception 'guardian relationship required' using errcode = '42501'; end if;
  if p_action = 'granted' and not exists (
    select 1 from public.consent_current cc where cc.tenant_id = p_tenant_id
      and cc.student_id = p_student_id and cc.purpose = 'educational_safety' and cc.granted
  ) then raise exception 'Module 4 educational-safety consent required' using errcode = 'P0451'; end if;
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  insert into public.event_guardian_consents (tenant_id, event_id, student_id, guardian_id, action, actor_id)
  values (p_tenant_id, p_event_id, p_student_id, v_guardian, p_action, p_actor_id)
  returning id into v_id;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.guardian_consent.' || p_action,
    'event_guardian_consents', v_id::text, jsonb_build_object('event_id', p_event_id, 'student_id', p_student_id));
  if p_action = 'revoked' then
    update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now(), updated_by = p_actor_id
     where tenant_id = p_tenant_id and event_id = p_event_id and student_id = p_student_id
       and status in ('pending_payment','registered','waitlisted');
    perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id);
  end if;
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.guardian_consent',
    jsonb_build_object('event_id', p_event_id, 'student_id', p_student_id, 'action', p_action),
    'm24-consent:' || v_id::text);
  return jsonb_build_object('id', v_id, 'event_id', p_event_id, 'student_id', p_student_id, 'action', p_action);
end $$;

create function public.activities_event_checkin_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_participation_id uuid, p_present boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_participation public.event_participations%rowtype; v_event public.school_events%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher']);
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  select * into v_participation from public.event_participations
   where tenant_id = p_tenant_id and event_id = p_event_id and id = p_participation_id for update;
  if not found then raise exception 'participant not found' using errcode = 'P0404'; end if;
  if v_participation.status not in ('registered','checked_in','no_show') then
    raise exception 'participant is not registered or fee-cleared' using errcode = 'P0409';
  end if;
  update public.event_participations set
    status = case when p_present then 'checked_in' else 'no_show' end,
    checked_in_at = case when p_present then coalesce(checked_in_at,now()) else null end,
    checked_in_by = p_actor_id, updated_by = p_actor_id, updated_at = now()
   where id = p_participation_id returning * into v_participation;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, case when p_present then 'activities.event.checked_in' else 'activities.event.no_show' end,
    'event_participations', p_participation_id::text, jsonb_build_object('event_id', p_event_id));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.attendance_recorded',
    jsonb_build_object('event_id', p_event_id, 'participation_id', p_participation_id, 'present', p_present),
    'm24-attendance:' || p_participation_id::text || ':' || v_participation.updated_at::text);
  return to_jsonb(v_participation);
end $$;

create function public.activities_event_award_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_student_id uuid,
  p_position text, p_remarks text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype; v_participation public.event_participations%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','teacher','accountant']);
  if p_position is null or p_position not in ('first','second','third','special_mention') then
    raise exception 'invalid event award' using errcode = '22023';
  end if;
  select * into v_event from public.school_events
   where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status <> 'completed' then raise exception 'event must be completed before awarding places' using errcode = 'P0409'; end if;
  update public.event_participations set position_awarded = p_position,
    remarks = coalesce(p_remarks, remarks), updated_by = p_actor_id, updated_at = now()
   where tenant_id = p_tenant_id and event_id = p_event_id and student_id = p_student_id
     and status in ('registered','checked_in','no_show')
   returning * into v_participation;
  if not found then raise exception 'attended student participant not found' using errcode = 'P0404'; end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event.award_recorded', 'event_participations',
    v_participation.id::text, jsonb_build_object('event_id', p_event_id, 'position_awarded', p_position));
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.award_recorded',
    jsonb_build_object('event_id', p_event_id, 'participation_id', v_participation.id, 'position_awarded', p_position),
    'm24-award:' || v_participation.id::text || ':' || p_position);
  return to_jsonb(v_participation);
end $$;

create function public.activities_event_participation_cancel_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_participation_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_participation public.event_participations%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, null);
  perform 1 from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  select * into v_participation from public.event_participations
   where tenant_id = p_tenant_id and event_id = p_event_id and id = p_participation_id for update;
  if not found then raise exception 'participant not found' using errcode = 'P0404'; end if;
  if v_role = 'student' and not exists (
    select 1 from public.students s where s.tenant_id = p_tenant_id and s.id = v_participation.student_id and s.user_id = p_actor_id
  ) then raise exception 'participant may only cancel self' using errcode = '42501'; end if;
  if v_role = 'parent' and not exists (
    select 1 from public.student_guardians sg join public.guardians g
      on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
    where sg.tenant_id = p_tenant_id and sg.student_id = v_participation.student_id and g.user_id = p_actor_id
  ) then raise exception 'guardian may only cancel linked child' using errcode = '42501'; end if;
  if v_participation.status not in ('registered','pending_payment','waitlisted') then
    raise exception 'participation cannot be cancelled' using errcode = 'P0409';
  end if;
  update public.event_participations set status = 'cancelled', waitlist_position = null, updated_at = now(), updated_by = p_actor_id
   where id = p_participation_id returning * into v_participation;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id)
  values (p_tenant_id, p_actor_id, v_role, 'activities.event_participation.cancelled', 'event_participations', p_participation_id::text);
  perform private.m24_promote_waitlist_v1(p_tenant_id, p_event_id);
  perform private.m24_notify_v1(p_tenant_id, 'activities.event.participation_cancelled',
    jsonb_build_object('event_id', p_event_id, 'participation_id', p_participation_id),
    'm24-participation-cancelled:' || p_participation_id::text);
  return to_jsonb(v_participation);
end $$;

create function private.m24_fee_settled_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare p public.event_participations%rowtype;
begin
  if new.status = 'paid' and old.status <> 'paid' then
    for p in select * from public.event_participations
      where tenant_id = new.tenant_id and fee_collect_request_id = new.id and status = 'pending_payment'
      for update
    loop
      update public.event_participations set status = 'registered', updated_at = now() where id = p.id;
      perform private.m24_notify_v1(new.tenant_id, 'activities.event.fee_paid',
        jsonb_build_object('event_id', p.event_id, 'participation_id', p.id),
        'm24-fee-paid:' || p.id::text);
    end loop;
  end if;
  return new;
end $$;
revoke all on function private.m24_fee_settled_trigger() from public, anon, authenticated;
create trigger m24_event_fee_paid
  after update of status on public.fee_collect_requests
  for each row execute function private.m24_fee_settled_trigger();

create function private.m24_dpdp_consent_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_event_id uuid; v_role text; v_changed integer;
begin
  if new.purpose <> 'educational_safety' or new.action <> 'revoke' then return new; end if;
  select m.role::text into v_role from public.tenant_memberships m
   where m.tenant_id = new.tenant_id and m.user_id = new.actor_id and m.status = 'active';
  for v_event_id in
    select e.id from public.school_events e
     where e.tenant_id = new.tenant_id and e.status not in ('cancelled','completed')
       and e.requires_guardian_consent and e.ends_on >= current_date
       and exists (
         select 1 from public.event_participations p
          where p.tenant_id = e.tenant_id and p.event_id = e.id and p.student_id = new.student_id
            and p.status in ('pending_payment','registered','waitlisted')
       )
     order by e.id
  loop
    perform 1 from public.school_events where tenant_id = new.tenant_id and id = v_event_id for update;
    update public.event_participations set status = 'cancelled', waitlist_position = null,
      updated_by = new.actor_id, updated_at = now()
     where tenant_id = new.tenant_id and event_id = v_event_id and student_id = new.student_id
       and status in ('pending_payment','registered','waitlisted');
    get diagnostics v_changed = row_count;
    if v_changed > 0 then
      insert into public.dpdp_audit_logs
        (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, metadata)
      values (new.tenant_id, new.actor_id, v_role, 'activities.event.guardian_consent.revoked',
        'event_participations', v_event_id::text, jsonb_build_object('student_id', new.student_id));
      perform private.m24_promote_waitlist_v1(new.tenant_id, v_event_id);
      perform private.m24_notify_v1(new.tenant_id, 'activities.event.guardian_consent_revoked',
        jsonb_build_object('event_id', v_event_id, 'student_id', new.student_id),
        'm24-dpdp-consent-revoked:' || new.id::text || ':' || v_event_id::text);
    end if;
  end loop;
  return new;
end $$;
revoke all on function private.m24_dpdp_consent_trigger() from public, anon, authenticated;
create trigger m24_dpdp_educational_consent_revoked
  after insert on public.consent_events
  for each row execute function private.m24_dpdp_consent_trigger();

create function public.activities_event_certificate_reserve_v1(
  p_tenant_id uuid, p_actor_id uuid, p_event_id uuid, p_participation_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype; v_participation public.event_participations%rowtype;
  v_issue public.event_certificate_issuances%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  if v_event.status <> 'completed' then raise exception 'event must be completed before certificates are requested' using errcode = 'P0409'; end if;
  select * into v_participation from public.event_participations where tenant_id = p_tenant_id
    and event_id = p_event_id and id = p_participation_id and participant_type = 'student' and status = 'checked_in';
  if not found then raise exception 'attended student participant not found' using errcode = 'P0404'; end if;
  select * into v_issue from public.event_certificate_issuances
   where tenant_id = p_tenant_id and participation_id = p_participation_id for update;
  if found then
    if v_issue.status = 'requested' then
      return jsonb_build_object('issuance', to_jsonb(v_issue), 'replayed', true);
    end if;
    if v_issue.status = 'pending' and v_issue.created_at > now() - interval '10 minutes' then
      return jsonb_build_object('issuance', to_jsonb(v_issue), 'replayed', true);
    end if;
    update public.event_certificate_issuances set status = 'pending', certificate_id = null,
      requested_by = p_actor_id, created_at = now(), updated_at = now()
     where id = v_issue.id returning * into v_issue;
  else
    insert into public.event_certificate_issuances (tenant_id, event_id, participation_id, requested_by)
    values (p_tenant_id, p_event_id, p_participation_id, p_actor_id)
    returning * into v_issue;
  end if;
  if v_issue.status = 'requested' then return jsonb_build_object('issuance', to_jsonb(v_issue), 'replayed', true); end if;
  if v_issue.certificate_id is not null then return jsonb_build_object('issuance', to_jsonb(v_issue), 'replayed', true); end if;
  return jsonb_build_object('issuance', to_jsonb(v_issue), 'replayed', false);
end $$;

create function public.activities_event_certificate_finish_v1(
  p_tenant_id uuid, p_actor_id uuid, p_issuance_id uuid, p_certificate_id uuid, p_failed boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_issue public.event_certificate_issuances%rowtype;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff']);
  update public.event_certificate_issuances set
    certificate_id = case when p_failed then null else p_certificate_id end,
    status = case when p_failed then 'failed' else 'requested' end, updated_at = now()
   where tenant_id = p_tenant_id and id = p_issuance_id returning * into v_issue;
  if not found then raise exception 'certificate issuance not found' using errcode = 'P0404'; end if;
  insert into public.dpdp_audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id)
  values (p_tenant_id, p_actor_id, v_role, case when p_failed then 'activities.event.certificate_failed' else 'activities.event.certificate_requested' end,
    'event_certificate_issuances', p_issuance_id::text);
  return to_jsonb(v_issue);
end $$;

create function public.activities_event_report_v1(p_tenant_id uuid, p_actor_id uuid, p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_event public.school_events%rowtype; v_total integer; v_registered integer;
  v_checked_in integer; v_waitlisted integer; v_no_show integer; v_pending_payment integer;
  v_by_position jsonb; v_by_house jsonb;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  select * into v_event from public.school_events where tenant_id = p_tenant_id and id = p_event_id;
  if not found then raise exception 'event not found' using errcode = 'P0404'; end if;
  select count(*)::integer,
    count(*) filter (where status in ('registered','pending_payment','checked_in'))::integer,
    count(*) filter (where status = 'checked_in')::integer,
    count(*) filter (where status = 'waitlisted')::integer,
    count(*) filter (where status = 'no_show')::integer,
    count(*) filter (where status = 'pending_payment')::integer
    into v_total, v_registered, v_checked_in, v_waitlisted, v_no_show, v_pending_payment
    from public.event_participations where tenant_id = p_tenant_id and event_id = p_event_id;
  select coalesce(jsonb_object_agg(position, total), '{}'::jsonb) into v_by_position
    from (
      select coalesce(position_awarded,'participant') as position, count(*)::integer as total
        from public.event_participations where tenant_id = p_tenant_id and event_id = p_event_id
       group by coalesce(position_awarded,'participant')
    ) positions;
  select coalesce(jsonb_object_agg(house_id::text, total), '{}'::jsonb) into v_by_house
    from (
      select house_id, count(*)::integer as total
        from public.event_participations
       where tenant_id = p_tenant_id and event_id = p_event_id and house_id is not null
       group by house_id
    ) houses;
  return jsonb_build_object(
    'event', to_jsonb(v_event),
    'summary', jsonb_build_object(
      'total_participants', v_total, 'registered', v_registered, 'checked_in', v_checked_in,
      'waitlisted', v_waitlisted, 'no_show', v_no_show, 'pending_payment', v_pending_payment,
      'by_position', v_by_position, 'by_house', v_by_house, 'capacity', v_event.max_participants,
      'capacity_utilization', case when v_event.max_participants is null then null
        else least(1::numeric, v_registered::numeric / v_event.max_participants) end,
      'attendance_rate', case when v_registered = 0 then 0 else v_checked_in::numeric / v_registered end,
      'engagement_rate', case when v_total = 0 then 0 else v_checked_in::numeric / v_total end
    )
  );
end $$;

create function public.activities_event_analytics_v1(
  p_tenant_id uuid, p_actor_id uuid, p_from date default null, p_to date default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_role text; v_result jsonb;
begin
  v_role := private.m24_require_actor(p_tenant_id, p_actor_id, array['super_admin','principal','admin_staff','accountant']);
  with selected_events as (
    select e.id, e.calendar_type, e.category, e.starts_on, e.max_participants
      from public.school_events e
     where e.tenant_id = p_tenant_id and e.approval_status = 'approved' and e.status <> 'cancelled'
       and (p_from is null or e.starts_on >= p_from)
       and (p_to is null or e.starts_on <= p_to)
  ), per_event as (
    select e.id, e.calendar_type, e.category, e.starts_on, e.max_participants,
      count(p.id) filter (where p.status in ('registered','pending_payment','checked_in'))::integer as registered,
      count(p.id) filter (where p.status = 'checked_in')::integer as checked_in
      from selected_events e
      left join public.event_participations p on p.tenant_id = p_tenant_id and p.event_id = e.id
     group by e.id, e.calendar_type, e.category, e.starts_on, e.max_participants
  )
  select jsonb_build_object(
    'total_events', count(*)::integer,
    'total_participants', coalesce(sum(registered),0)::integer,
    'checked_in', coalesce(sum(checked_in),0)::integer,
    'capacity_utilization', case when coalesce(sum(max_participants),0) = 0 then null
      else least(1::numeric,
        coalesce(sum(registered) filter (where max_participants is not null),0)::numeric
        / sum(max_participants) filter (where max_participants is not null)) end,
    'attendance_rate', case when coalesce(sum(registered),0) = 0 then 0
      else sum(checked_in)::numeric / sum(registered) end,
    'trends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', month, 'events', event_count, 'registrations', registrations, 'checked_in', checkins
      ) order by month)
      from (
        select to_char(starts_on,'YYYY-MM') as month, count(*)::integer as event_count,
          sum(registered)::integer as registrations, sum(checked_in)::integer as checkins
          from per_event group by to_char(starts_on,'YYYY-MM')
      ) monthly
    ), '[]'::jsonb),
    'by_calendar', coalesce((
      select jsonb_object_agg(calendar_type, total)
        from (select calendar_type, count(*)::integer as total from per_event group by calendar_type) calendars
    ), '{}'::jsonb),
    'by_category', coalesce((
      select jsonb_object_agg(category, total)
        from (select category, count(*)::integer as total from per_event group by category) categories
    ), '{}'::jsonb)
  ) into v_result
  from per_event;
  return v_result;
end $$;

revoke all on function public.activities_event_create_v1(uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.activities_event_update_v1(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.activities_event_decide_v1(uuid,uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.activities_event_status_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.activities_event_cancel_v1(uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.activities_event_register_v1(uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.activities_event_consent_v1(uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.activities_event_checkin_v1(uuid,uuid,uuid,uuid,boolean) from public, anon, authenticated;
revoke all on function public.activities_event_award_v1(uuid,uuid,uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.activities_event_participation_cancel_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.activities_event_certificate_reserve_v1(uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.activities_event_certificate_finish_v1(uuid,uuid,uuid,uuid,boolean) from public, anon, authenticated;
revoke all on function public.activities_event_report_v1(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.activities_event_analytics_v1(uuid,uuid,date,date) from public, anon, authenticated;
grant execute on function public.activities_event_create_v1(uuid,uuid,jsonb) to service_role;
grant execute on function public.activities_event_update_v1(uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.activities_event_decide_v1(uuid,uuid,uuid,text,text) to service_role;
grant execute on function public.activities_event_status_v1(uuid,uuid,uuid,text) to service_role;
grant execute on function public.activities_event_cancel_v1(uuid,uuid,uuid,text) to service_role;
grant execute on function public.activities_event_register_v1(uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text) to service_role;
grant execute on function public.activities_event_consent_v1(uuid,uuid,uuid,uuid,text) to service_role;
grant execute on function public.activities_event_checkin_v1(uuid,uuid,uuid,uuid,boolean) to service_role;
grant execute on function public.activities_event_award_v1(uuid,uuid,uuid,uuid,text,text) to service_role;
grant execute on function public.activities_event_participation_cancel_v1(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.activities_event_certificate_reserve_v1(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.activities_event_certificate_finish_v1(uuid,uuid,uuid,uuid,boolean) to service_role;
grant execute on function public.activities_event_report_v1(uuid,uuid,uuid) to service_role;
grant execute on function public.activities_event_analytics_v1(uuid,uuid,date,date) to service_role;
