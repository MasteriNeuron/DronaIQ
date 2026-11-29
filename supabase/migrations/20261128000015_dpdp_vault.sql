-- DronaIQ Phase 4 / 015 — DPDP May 2027 Consent & Compliance Vault (bundled in the base plan).
-- Rule 10 verifiable parental consent ledger, age-18 alerts, alumni erasure workflow, APAAR refusal archive, 72-hour breach log.

create type public.consent_purpose as enum ('educational_safety', 'website_media', 'promotional_comms');
create type public.consent_action  as enum ('grant', 'revoke');
create type public.verification_method as enum ('otp_phone', 'digilocker_token', 'school_record', 'in_person');
create type public.erasure_reason  as enum ('alumni_retention_expired', 'parent_request', 'consent_withdrawn');
create type public.erasure_status  as enum ('scheduled', 'notified', 'completed', 'held', 'cancelled');
create type public.apaar_flag      as enum ('GENERATED', 'REFUSED', 'NOGEN', 'PENDING');
create type public.breach_status   as enum ('open', 'board_notified', 'closed');

-- Versioned notices: a consent always points at the exact notice text the parent saw.
create table public.consent_notice_versions (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  purpose      public.consent_purpose not null,
  version      integer not null,
  summary      text not null,
  text_sha256  text not null,
  published_at timestamptz not null default now(),
  constraint consent_notice_versions_unique unique (tenant_id, purpose, version),
  constraint consent_notice_versions_hash check (text_sha256 ~ '^[0-9a-f]{64}$'),
  constraint consent_notice_versions_positive check (version > 0)
);

-- Append-only ledger. Current state is derived (consent_current); revocation is a new row, never an edit.
create table public.consent_events (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  student_id          uuid not null,
  purpose             public.consent_purpose not null,
  action              public.consent_action not null,
  notice_version_id   uuid references public.consent_notice_versions(id),
  guardian_name       text,
  guardian_relation   text,
  verification_method public.verification_method,
  verification_ref    text,
  reason              text,
  actor_id            uuid,
  created_at          timestamptz not null default now(),
  constraint consent_events_grant_verified check (action <> 'grant' or (notice_version_id is not null and verification_method is not null and guardian_name is not null)),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);
create index consent_events_tenant_student_idx on public.consent_events (tenant_id, student_id, purpose, created_at desc);
create trigger consent_events_append_only before update or delete on public.consent_events
  for each row execute function private.append_only();

create view public.consent_current with (security_invoker = true) as
  select distinct on (e.tenant_id, e.student_id, e.purpose)
         e.tenant_id, e.student_id, e.purpose, (e.action = 'grant') as granted, e.notice_version_id, e.created_at as decided_at
  from public.consent_events e
  order by e.tenant_id, e.student_id, e.purpose, e.created_at desc, e.id desc;

create table public.erasure_requests (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  student_id     uuid not null,
  reason         public.erasure_reason not null,
  due_on         date not null,
  notice_sent_at timestamptz,
  legal_hold     boolean not null default false,
  status         public.erasure_status not null default 'scheduled',
  completed_at   timestamptz,
  created_at     timestamptz not null default now(),
  constraint erasure_requests_unique unique (tenant_id, student_id, reason),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);

-- APAAR: when a parent refuses (or no ID can be generated) the refusal itself is archived, so the school can prove it.
create table public.apaar_records (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  student_id           uuid not null,
  flag                 public.apaar_flag not null default 'PENDING',
  apaar_id             text,
  refusal_archive_ref  text,
  recorded_by          uuid,
  recorded_at          timestamptz not null default now(),
  constraint apaar_records_student_unique unique (tenant_id, student_id),
  constraint apaar_records_id_rules check (
    (flag = 'GENERATED' and apaar_id ~ '^[0-9]{12}$') or (flag <> 'GENERATED' and apaar_id is null)),
  constraint apaar_records_refusal_archived check (
    flag <> 'REFUSED' or (refusal_archive_ref is not null and starts_with(refusal_archive_ref, 'tenants/' || tenant_id::text || '/'))),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id)
);

create table public.breach_incidents (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  detected_at           timestamptz not null,
  summary               text not null,
  data_categories       text[] not null default '{}',
  affected_count        integer,
  status                public.breach_status not null default 'open',
  -- Rule 7: detailed report to the Data Protection Board within 72 hours of becoming aware.
  board_deadline_at     timestamptz not null,
  board_notified_at     timestamptz,
  principals_notified_at timestamptz,
  closed_at             timestamptz,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  constraint breach_incidents_summary_not_blank check (length(btrim(summary)) > 0),
  constraint breach_incidents_deadline_after check (board_deadline_at > detected_at)
);
create index breach_incidents_tenant_status_idx on public.breach_incidents (tenant_id, status, detected_at desc);

alter table public.consent_notice_versions enable row level security;
alter table public.consent_notice_versions force  row level security;
alter table public.consent_events enable row level security;
alter table public.consent_events force  row level security;
alter table public.erasure_requests enable row level security;
alter table public.erasure_requests force  row level security;
alter table public.apaar_records enable row level security;
alter table public.apaar_records force  row level security;
alter table public.breach_incidents enable row level security;
alter table public.breach_incidents force  row level security;
revoke all on public.consent_notice_versions from public, anon, authenticated;
revoke all on public.consent_events from public, anon, authenticated;
revoke all on public.erasure_requests from public, anon, authenticated;
revoke all on public.apaar_records from public, anon, authenticated;
revoke all on public.breach_incidents from public, anon, authenticated;
revoke all on public.consent_current from public, anon, authenticated;
grant select on public.consent_notice_versions, public.consent_events, public.erasure_requests, public.apaar_records, public.breach_incidents to authenticated;
grant select on public.consent_current to authenticated;
grant select, insert, update, delete on public.consent_notice_versions, public.erasure_requests, public.apaar_records, public.breach_incidents to service_role;
grant select, insert on public.consent_events to service_role;
grant select on public.consent_current to service_role;

create policy consent_notice_versions_select on public.consent_notice_versions for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy consent_events_select on public.consent_events for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy erasure_requests_select on public.erasure_requests for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal']::public.membership_role[]));
create policy apaar_records_select on public.apaar_records for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy breach_incidents_select on public.breach_incidents for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal']::public.membership_role[]));

create function public.dpdp_has_consent(p_tenant_id uuid, p_student_id uuid, p_purpose public.consent_purpose)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select c.granted from public.consent_current c
                    where c.tenant_id = p_tenant_id and c.student_id = p_student_id and c.purpose = p_purpose), false);
$$;

create function public.dpdp_publish_notice(p_tenant_id uuid, p_purpose public.consent_purpose, p_summary text, p_text_sha256 text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  insert into public.consent_notice_versions (tenant_id, purpose, version, summary, text_sha256)
  values (p_tenant_id, p_purpose,
          coalesce((select max(n.version) from public.consent_notice_versions n where n.tenant_id = p_tenant_id and n.purpose = p_purpose), 0) + 1,
          p_summary, p_text_sha256)
  returning id into v_id;
  perform private.audit(p_tenant_id, 'dpdp.notice.published', 'consent_notice', v_id::text, jsonb_build_object('purpose', p_purpose));
  return v_id;
end $$;

-- Grant is purpose-scoped and must cite the CURRENT notice version for that purpose.
create function public.dpdp_record_consent(
  p_tenant_id uuid, p_student_id uuid, p_purpose public.consent_purpose, p_notice_version_id uuid,
  p_guardian_name text, p_guardian_relation text, p_method public.verification_method, p_verification_ref text, p_actor uuid default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_current uuid;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  select n.id into v_current from public.consent_notice_versions n
   where n.tenant_id = p_tenant_id and n.purpose = p_purpose order by n.version desc limit 1;
  if v_current is null or v_current <> p_notice_version_id then
    raise exception 'consent must reference the current notice version' using errcode = '22023';
  end if;
  insert into public.consent_events (tenant_id, student_id, purpose, action, notice_version_id, guardian_name, guardian_relation,
                                     verification_method, verification_ref, actor_id)
  values (p_tenant_id, p_student_id, p_purpose, 'grant', p_notice_version_id, p_guardian_name, p_guardian_relation, p_method, p_verification_ref, p_actor)
  returning id into v_id;
  perform private.audit(p_tenant_id, 'dpdp.consent.granted', 'consent_event', v_id::text, jsonb_build_object('student_id', p_student_id, 'purpose', p_purpose, 'method', p_method), p_actor, 'staff');
  return v_id;
end $$;

-- One-click revocation. Always allowed (no entitlement needed to WITHDRAW consent), idempotent, and announced on the event bus.
create function public.dpdp_revoke_consent(p_tenant_id uuid, p_student_id uuid, p_purpose public.consent_purpose, p_reason text default null, p_actor uuid default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not public.dpdp_has_consent(p_tenant_id, p_student_id, p_purpose) then return false; end if;
  insert into public.consent_events (tenant_id, student_id, purpose, action, reason, actor_id)
  values (p_tenant_id, p_student_id, p_purpose, 'revoke', left(p_reason, 200), p_actor) returning id into v_id;
  perform public.emit_domain_event(p_tenant_id, 'consent.revoked', jsonb_build_object('student_id', p_student_id, 'purpose', p_purpose), 'consent.revoked:' || v_id::text);
  perform private.audit(p_tenant_id, 'dpdp.consent.revoked', 'consent_event', v_id::text, jsonb_build_object('student_id', p_student_id, 'purpose', p_purpose), p_actor, 'staff');
  return true;
end $$;

-- Class 12 students turning 18 within the window need their own consent from that date.
create function public.dpdp_emit_age18_alerts(p_tenant_id uuid, p_as_of date default current_date, p_window_days integer default 60)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  with ins as (
    insert into public.domain_events (tenant_id, event_type, payload, idempotency_key)
    select s.tenant_id, 'dpdp.student.turning_eighteen',
           jsonb_build_object('student_id', s.id, 'turns_18_on', (s.dob + interval '18 years')::date, 'class_label', s.class_label),
           'dpdp.student.turning_eighteen:' || s.id::text
    from public.students s
    where s.tenant_id = p_tenant_id and s.status = 'active' and s.dob is not null
      and s.class_label in ('12', 'XII', '12th')
      and (s.dob + interval '18 years')::date between p_as_of and p_as_of + p_window_days
    on conflict (tenant_id, idempotency_key) do nothing
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

create function public.dpdp_mark_alumni(p_tenant_id uuid, p_student_id uuid, p_left_on date, p_retention_years integer default 1, p_actor uuid default null)
returns date
language plpgsql security definer set search_path = ''
as $$
declare v_until date;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  if p_retention_years is null or p_retention_years < 1 or p_retention_years > 10 then raise exception 'invalid retention' using errcode = '22023'; end if;
  v_until := (p_left_on + make_interval(years => p_retention_years))::date;
  update public.students s set status = 'alumni', left_on = p_left_on, retention_until = v_until
   where s.id = p_student_id and s.tenant_id = p_tenant_id and s.erased_at is null;
  if not found then raise exception 'student not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'dpdp.alumni.marked', 'student', p_student_id::text, jsonb_build_object('retention_until', v_until), p_actor, 'staff');
  return v_until;
end $$;

-- Retention expired -> schedule erasure with a 48-hour notice window, and tell the guardian via the event bus.
create function public.dpdp_schedule_erasures(p_tenant_id uuid, p_as_of date default current_date)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  with ins as (
    insert into public.erasure_requests (tenant_id, student_id, reason, due_on)
    select s.tenant_id, s.id, 'alumni_retention_expired', p_as_of + 2
    from public.students s
    where s.tenant_id = p_tenant_id and s.status = 'alumni' and s.erased_at is null and s.retention_until is not null and s.retention_until <= p_as_of
    on conflict (tenant_id, student_id, reason) do nothing
    returning id, student_id, due_on)
  select count(*) into n from ins;
  perform public.emit_domain_event(r.tenant_id, 'dpdp.erasure.notice', jsonb_build_object('erasure_id', r.id, 'student_id', r.student_id, 'due_on', r.due_on,
    'guardian_phone', (select st.guardian_phone from public.students st where st.id = r.student_id and st.tenant_id = r.tenant_id)), 'dpdp.erasure.notice:' || r.id::text)
    from public.erasure_requests r where r.tenant_id = p_tenant_id and r.status = 'scheduled' and r.notice_sent_at is null;
  return n;
end $$;

create function public.dpdp_mark_erasure_notified(p_tenant_id uuid, p_erasure_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  update public.erasure_requests r set notice_sent_at = coalesce(r.notice_sent_at, now()), status = 'notified'
   where r.id = p_erasure_id and r.tenant_id = p_tenant_id and r.status = 'scheduled';
end $$;

-- Erasure anonymises the student row only. Invoices/payments are kept (tax and audit retention) and carry no direct identifiers.
create function public.dpdp_complete_erasure(p_tenant_id uuid, p_erasure_id uuid, p_actor uuid default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare r public.erasure_requests%rowtype;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  select * into r from public.erasure_requests x where x.id = p_erasure_id and x.tenant_id = p_tenant_id for update;
  if not found then raise exception 'erasure request not found' using errcode = 'P0404'; end if;
  if r.status = 'completed' then return false; end if;
  if r.legal_hold or r.status = 'held' then raise exception 'erasure is on legal hold' using errcode = 'P0423'; end if;
  if r.notice_sent_at is null or r.notice_sent_at > now() - interval '48 hours' then
    raise exception 'the 48-hour erasure notice has not elapsed' using errcode = 'P0425';
  end if;
  update public.students s set full_name = 'Erased student', guardian_name = null, guardian_phone = null, dob = null, section = null, erased_at = now()
   where s.id = r.student_id and s.tenant_id = p_tenant_id;
  delete from public.attendance_daily a where a.tenant_id = p_tenant_id and a.student_id = r.student_id;
  update public.erasure_requests x set status = 'completed', completed_at = now() where x.id = r.id;
  perform private.audit(p_tenant_id, 'dpdp.erasure.completed', 'student', r.student_id::text, jsonb_build_object('erasure_id', r.id, 'reason', r.reason), p_actor, 'staff');
  return true;
end $$;

create function public.dpdp_record_apaar(p_tenant_id uuid, p_student_id uuid, p_flag public.apaar_flag, p_apaar_id text default null, p_refusal_ref text default null, p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  insert into public.apaar_records (tenant_id, student_id, flag, apaar_id, refusal_archive_ref, recorded_by)
  values (p_tenant_id, p_student_id, p_flag, p_apaar_id, p_refusal_ref, p_actor)
  on conflict (tenant_id, student_id) do update
     set flag = excluded.flag, apaar_id = excluded.apaar_id, refusal_archive_ref = excluded.refusal_archive_ref,
         recorded_by = excluded.recorded_by, recorded_at = now()
  returning id into v_id;
  perform private.audit(p_tenant_id, 'dpdp.apaar.recorded', 'apaar_record', v_id::text, jsonb_build_object('student_id', p_student_id, 'flag', p_flag), p_actor, 'staff');
  return v_id;
end $$;

create function public.dpdp_open_breach(p_tenant_id uuid, p_summary text, p_categories text[], p_affected integer, p_detected_at timestamptz default now(), p_actor uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  insert into public.breach_incidents (tenant_id, detected_at, summary, data_categories, affected_count, board_deadline_at, created_by)
  values (p_tenant_id, p_detected_at, p_summary, coalesce(p_categories, '{}'), p_affected, p_detected_at + interval '72 hours', p_actor)
  returning id into v_id;
  perform public.emit_domain_event(p_tenant_id, 'dpdp.breach.opened', jsonb_build_object('breach_id', v_id), 'dpdp.breach.opened:' || v_id::text);
  perform private.audit(p_tenant_id, 'dpdp.breach.opened', 'breach_incident', v_id::text, jsonb_build_object('affected', p_affected), p_actor, 'staff');
  return v_id;
end $$;

-- Returns whether the Board notification met the 72-hour deadline.
create function public.dpdp_breach_notify_board(p_tenant_id uuid, p_breach_id uuid, p_actor uuid default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare b public.breach_incidents%rowtype;
begin
  perform private.require_plugin(p_tenant_id, 'dpdp_vault');
  select * into b from public.breach_incidents x where x.id = p_breach_id and x.tenant_id = p_tenant_id for update;
  if not found then raise exception 'breach not found' using errcode = 'P0404'; end if;
  update public.breach_incidents x set board_notified_at = coalesce(x.board_notified_at, now()), status = 'board_notified'
   where x.id = b.id and x.status = 'open';
  perform private.audit(p_tenant_id, 'dpdp.breach.board_notified', 'breach_incident', b.id::text, jsonb_build_object('deadline', b.board_deadline_at), p_actor, 'staff');
  return coalesce(b.board_notified_at, now()) <= b.board_deadline_at;
end $$;

-- Privileges: service_role only.
revoke all on function public.dpdp_has_consent(uuid, uuid, public.consent_purpose) from public, anon, authenticated;
grant execute on function public.dpdp_has_consent(uuid, uuid, public.consent_purpose) to service_role;
revoke all on function public.dpdp_publish_notice(uuid, public.consent_purpose, text, text) from public, anon, authenticated;
grant execute on function public.dpdp_publish_notice(uuid, public.consent_purpose, text, text) to service_role;
revoke all on function public.dpdp_record_consent(uuid, uuid, public.consent_purpose, uuid, text, text, public.verification_method, text, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_record_consent(uuid, uuid, public.consent_purpose, uuid, text, text, public.verification_method, text, uuid) to service_role;
revoke all on function public.dpdp_revoke_consent(uuid, uuid, public.consent_purpose, text, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_revoke_consent(uuid, uuid, public.consent_purpose, text, uuid) to service_role;
revoke all on function public.dpdp_emit_age18_alerts(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.dpdp_emit_age18_alerts(uuid, date, integer) to service_role;
revoke all on function public.dpdp_mark_alumni(uuid, uuid, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_mark_alumni(uuid, uuid, date, integer, uuid) to service_role;
revoke all on function public.dpdp_schedule_erasures(uuid, date) from public, anon, authenticated;
grant execute on function public.dpdp_schedule_erasures(uuid, date) to service_role;
revoke all on function public.dpdp_mark_erasure_notified(uuid, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_mark_erasure_notified(uuid, uuid) to service_role;
revoke all on function public.dpdp_complete_erasure(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_complete_erasure(uuid, uuid, uuid) to service_role;
revoke all on function public.dpdp_record_apaar(uuid, uuid, public.apaar_flag, text, text, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_record_apaar(uuid, uuid, public.apaar_flag, text, text, uuid) to service_role;
revoke all on function public.dpdp_open_breach(uuid, text, text[], integer, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_open_breach(uuid, text, text[], integer, timestamptz, uuid) to service_role;
revoke all on function public.dpdp_breach_notify_board(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.dpdp_breach_notify_board(uuid, uuid, uuid) to service_role;
