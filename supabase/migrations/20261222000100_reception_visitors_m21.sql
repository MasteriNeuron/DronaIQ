-- Module 21: Reception & visitor management.
-- Builds on the existing campus gate (gate_visitors, student_gate_passes from migration 031) instead of replacing it:
-- the same tables gain campus scope (M28), appointments, guardian visits, restrictions and a verified-pickup rule.
-- Identity comes from tenant_memberships / staff_profiles (M27), children and guardians from students / student_guardians
-- (M3, and the M4 verdict when M4 is installed), notifications from in_app_notifications (M18), documents from documents (M25).
-- No student, guardian, staff or identity record is copied or created here.

-- ---------------------------------------------------------------------------
-- 1. Existing tables, extended
-- ---------------------------------------------------------------------------
alter table public.gate_visitors drop constraint gate_visitors_status_check;
alter table public.gate_visitors drop constraint gate_visitors_visitor_type_check;
alter table public.gate_visitors alter column id_proof_type drop not null;

alter table public.gate_visitors
  add column campus_id uuid,
  add column visit_kind text not null default 'walk_in',
  add column company_name text,
  add column item_description text,
  add column access_zone text,
  add column expected_start timestamptz,
  add column expected_end timestamptz,
  add column valid_until date,
  add column student_id uuid,
  add column guardian_id uuid,
  add column pass_code text,
  add column phone_norm text,
  add column requires_principal boolean not null default false,
  add column restriction_flag text,
  add column arrived_at timestamptz,
  add column decided_by uuid,
  add column decided_at timestamptz,
  add column checked_in_by uuid,
  add column checked_out_by uuid,
  add column cancelled_at timestamptz,
  add column cancel_reason text,
  add column evacuation_state text,
  add column evacuation_at timestamptz;

alter table public.gate_visitors
  add constraint gate_visitors_status_check check (status in ('expected', 'pending_host_approval', 'checked_in', 'checked_out', 'denied', 'cancelled')),
  add constraint gate_visitors_type_check check (visitor_type in ('parent', 'vendor', 'guest', 'interview_candidate', 'government_official', 'maintenance', 'contractor', 'delivery')),
  add constraint gate_visitors_kind_check check (visit_kind in ('appointment', 'walk_in', 'guardian', 'contractor', 'delivery', 'vendor', 'interview', 'official')),
  add constraint gate_visitors_restriction_check check (restriction_flag is null or restriction_flag in ('restricted', 'watch')),
  add constraint gate_visitors_evac_check check (evacuation_state is null or evacuation_state in ('accounted', 'missing')),
  add constraint gate_visitors_window_check check (expected_end is null or expected_start is null or expected_end > expected_start),
  add constraint gate_visitors_guardian_pair check ((student_id is null) = (guardian_id is null)),
  add constraint gate_visitors_text_len check (char_length(coalesce(company_name, '')) <= 160 and char_length(coalesce(item_description, '')) <= 300 and char_length(coalesce(access_zone, '')) <= 80),
  add constraint gate_visitors_campus_fk foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id),
  add constraint gate_visitors_student_fk foreign key (tenant_id, student_id) references public.students (tenant_id, id),
  add constraint gate_visitors_guardian_fk foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id);

create index gate_visitors_campus_status_idx on public.gate_visitors (tenant_id, campus_id, status);
create index gate_visitors_host_status_idx on public.gate_visitors (tenant_id, host_staff_id, status);
create index gate_visitors_phone_idx on public.gate_visitors (tenant_id, phone_norm);
create unique index gate_visitors_pass_code_uq on public.gate_visitors (tenant_id, pass_code) where pass_code is not null;
-- One person is registered or on campus once per campus at a time: two simultaneous walk-ins or two gates cannot both win.
create unique index gate_visitors_open_phone_uq on public.gate_visitors (tenant_id, phone_norm, coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('pending_host_approval', 'checked_in') and phone_norm is not null;

alter table public.student_gate_passes
  add column campus_id uuid,
  add column authorization_id uuid,
  add column verified_basis text,
  add column verified_at timestamptz,
  add column otp_expires_at timestamptz,
  add column otp_attempts integer not null default 0,
  add constraint student_gate_passes_basis_check check (verified_basis is null or verified_basis in ('guardian_link', 'guardian_verified', 'authorized_person')),
  add constraint student_gate_passes_campus_fk foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id);
create index student_gate_passes_campus_idx on public.student_gate_passes (tenant_id, campus_id, status);
-- One open early-pickup pass per child, so two requests cannot both release the same child.
create unique index student_gate_passes_open_uq on public.student_gate_passes (tenant_id, student_id) where status in ('pending_approval', 'approved');

-- The old policy showed every campus to every office role; the reception screens now respect the campus scope there too.
drop policy gate_visitors_select_admin on public.gate_visitors;
create policy gate_visitors_select_admin on public.gate_visitors for select to authenticated
  using (private.member_role_in(tenant_id, array['super_admin', 'principal', 'admin_staff']) and private.campus_scope_allows(tenant_id, campus_id));

-- ---------------------------------------------------------------------------
-- 2. New tables
-- ---------------------------------------------------------------------------
create table public.reception_blocklist (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  campus_id     uuid,
  person_name   text not null,
  phone_norm    text,
  id_proof_last4 text,
  level         text not null,
  reason        text not null,
  valid_until   date,
  status        text not null default 'active',
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  lifted_by     uuid,
  lifted_at     timestamptz,
  lift_note     text,
  constraint reception_blocklist_level check (level in ('blocked', 'restricted', 'watch')),
  constraint reception_blocklist_status check (status in ('active', 'lifted')),
  constraint reception_blocklist_name check (char_length(btrim(person_name)) between 2 and 160),
  constraint reception_blocklist_reason check (char_length(btrim(reason)) between 3 and 500),
  constraint reception_blocklist_last4 check (id_proof_last4 is null or id_proof_last4 ~ '^[A-Za-z0-9]{1,4}$'),
  constraint reception_blocklist_identity check (phone_norm is not null or id_proof_last4 is not null),
  constraint reception_blocklist_lifted check ((status = 'lifted') = (lifted_at is not null)),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create index reception_blocklist_lookup_idx on public.reception_blocklist (tenant_id, status, phone_norm);
create unique index reception_blocklist_active_uq on public.reception_blocklist (tenant_id, coalesce(phone_norm, id_proof_last4 || ':' || lower(btrim(person_name))), coalesce(campus_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'active';

create table public.reception_pickup_handovers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  campus_id        uuid,
  pass_id          uuid not null references public.student_gate_passes(id),
  student_id       uuid not null,
  guardian_id      uuid,
  authorization_id uuid,
  person_name      text not null,
  relationship     text,
  verification_method text not null,
  verified_basis   text not null,
  id_checked       boolean not null default false,
  released_by      uuid not null,
  released_at      timestamptz not null default now(),
  constraint reception_pickup_handovers_pass_uq unique (tenant_id, pass_id),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create index reception_pickup_handovers_student_idx on public.reception_pickup_handovers (tenant_id, student_id, released_at desc);

create table public.reception_visit_documents (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  campus_id    uuid,
  visit_id     uuid not null references public.gate_visitors(id) on delete cascade,
  doc_kind     text not null,
  label        text not null,
  document_ref text not null,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  removed_at   timestamptz,
  removed_by   uuid,
  constraint reception_visit_documents_kind check (doc_kind in ('id_proof', 'work_permit', 'insurance', 'delivery_challan', 'appointment_letter', 'other')),
  constraint reception_visit_documents_label check (char_length(btrim(label)) between 1 and 160),
  constraint reception_visit_documents_ref check (document_ref ~ '^m25:doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  constraint reception_visit_documents_removed check ((removed_at is null) = (removed_by is null)),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id)
);
create index reception_visit_documents_visit_idx on public.reception_visit_documents (tenant_id, visit_id);
create unique index reception_visit_documents_uq on public.reception_visit_documents (tenant_id, visit_id, document_ref) where removed_at is null;

alter table public.reception_blocklist enable row level security;
alter table public.reception_blocklist force row level security;
alter table public.reception_pickup_handovers enable row level security;
alter table public.reception_pickup_handovers force row level security;
alter table public.reception_visit_documents enable row level security;
alter table public.reception_visit_documents force row level security;
revoke all on public.reception_blocklist from public, anon, authenticated, service_role;
revoke all on public.reception_pickup_handovers from public, anon, authenticated, service_role;
revoke all on public.reception_visit_documents from public, anon, authenticated, service_role;
grant select, insert, update on public.reception_blocklist to service_role;
grant select, insert on public.reception_pickup_handovers to service_role;
grant select, insert, update on public.reception_visit_documents to service_role;

-- ---------------------------------------------------------------------------
-- 3. The rules
-- ---------------------------------------------------------------------------
create function private.recv_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

create function private.recv_norm_phone(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '')
$$;

create function private.recv_mask(p text) returns text language sql immutable set search_path = '' as $$
  select case when private.recv_norm_phone(p) is null then null else '******' || right(private.recv_norm_phone(p), 4) end
$$;

-- The caller's role in this school, only while the membership is active; anything else is a 403.
create function private.recv_require(p_tenant uuid, p_user uuid, p_roles text[]) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  select m.role::text into v from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active' limit 1;
  if v is null or not (v = any (p_roles)) then raise exception 'reception_access: role' using errcode = '42501'; end if;
  return v;
end $$;

-- The campus a new record belongs to: the one asked for, else the only one this person works at, else the school's only open campus.
-- The campus must be inside the caller's scope (M28) and open.
create function private.recv_campus_for(p_tenant uuid, p_user uuid, p_campus uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_c uuid := p_campus; v_n integer; v_status text;
begin
  if v_c is null then
    if v->>'mode' = 'scoped' and jsonb_array_length(v->'campus_ids') = 1 then
      v_c := (v->'campus_ids'->>0)::uuid;
    else
      select count(*) into v_n from public.campuses where tenant_id = p_tenant and status = 'active';
      if v_n = 1 then select id into v_c from public.campuses where tenant_id = p_tenant and status = 'active';
      elsif exists (select 1 from public.campuses where tenant_id = p_tenant) then raise exception 'a campus is required' using errcode = '22023';
      end if;
    end if;
  end if;
  if not private.campus_allows_user(p_tenant, p_user, v_c) then raise exception 'reception_access: campus' using errcode = '42501'; end if;
  if v_c is not null then
    select c.status into v_status from public.campuses c where c.id = v_c and c.tenant_id = p_tenant;
    if v_status is distinct from 'active' then raise exception 'campus is not open' using errcode = 'P0409'; end if;
  end if;
  return v_c;
end $$;

create function private.recv_student_campus(p_tenant uuid, p_student uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.campus_id from public.student_campus_placements p
   where p.tenant_id = p_tenant and p.student_id = p_student and p.valid_from <= private.recv_today() and (p.valid_to is null or p.valid_to >= private.recv_today())
   order by p.valid_from desc limit 1
$$;

-- A current student this caller may see at the gate: enrolled, not erased, and at a campus inside the caller's scope.
create function private.recv_student_ok(p_tenant uuid, p_user uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.students s where s.tenant_id = p_tenant and s.id = p_student and s.status::text = 'active' and s.erased_at is null)
     and private.campus_allows_user(p_tenant, p_user, private.recv_student_campus(p_tenant, p_student))
$$;

-- Is this the guardian of this child? M4 verdict when M4 is installed (verified, undisputed, no restriction); otherwise the M3 link.
create function private.recv_relation_verdict(p_tenant uuid, p_student uuid, p_guardian uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_r text;
begin
  if not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.guardian_id = p_guardian) then return 'no_link'; end if;
  if to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null then
    execute 'select private.fam_access_reason($1, $2, $3, ''basic'', ''access'')' into v_r using p_tenant, p_student, p_guardian;
    return coalesce(v_r, 'unknown');
  end if;
  return 'allowed';
end $$;

-- May this person take this child home? Decided here from the family records, never from anything typed at the desk.
-- A guardian needs a link with pickup allowed (and, with M4, a verified undisputed link with no pickup restriction or protective hold);
-- anyone else needs an active M4 pickup authorisation for this child. Without M4 only the guardian link can be used.
create function private.recv_pickup_verdict(p_tenant uuid, p_student uuid, p_guardian uuid, p_auth uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_r text; v_m4 boolean := to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null; v_today date := private.recv_today();
begin
  if p_guardian is not null and p_auth is not null then return 'ambiguous'; end if;
  if p_guardian is not null then
    if not exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.guardian_id = p_guardian) then return 'no_link'; end if;
    if v_m4 then
      execute 'select private.fam_access_reason($1, $2, $3, ''basic'', ''pickup'')' into v_r using p_tenant, p_student, p_guardian;
      return coalesce(v_r, 'unknown');
    end if;
    if exists (select 1 from public.student_guardians sg where sg.tenant_id = p_tenant and sg.student_id = p_student and sg.guardian_id = p_guardian and sg.can_pickup) then return 'allowed'; end if;
    return 'pickup_not_allowed';
  elsif p_auth is not null then
    if to_regclass('public.fam_pickup_authorizations') is null then return 'authorization_unavailable'; end if;
    if to_regclass('public.fam_cases') is not null then
      execute 'select exists (select 1 from public.fam_cases c where c.tenant_id = $1 and c.student_id = $2 and c.protective_hold and c.status <> ''resolved'')' into v_r using p_tenant, p_student;
      if v_r = 'true' then return 'protective_hold'; end if;
    end if;
    execute 'select case when exists (select 1 from public.fam_pickup_authorizations a where a.tenant_id = $1 and a.id = $3 and a.student_id = $2 and a.status = ''active'' and $4 between a.valid_from and a.valid_to) then ''allowed'' else ''authorization_invalid'' end'
      into v_r using p_tenant, p_student, p_auth, v_today;
    return v_r;
  end if;
  return 'no_person';
end $$;

-- The strongest active restriction matching this person at this campus (by phone, or by name plus the last four of an ID).
create function private.recv_block_match(p_tenant uuid, p_campus uuid, p_name text, p_phone text, p_last4 text) returns table (id uuid, level text)
language sql stable security definer set search_path = '' as $$
  select b.id, b.level from public.reception_blocklist b
   where b.tenant_id = p_tenant and b.status = 'active' and (b.valid_until is null or b.valid_until >= private.recv_today())
     and (b.campus_id is null or b.campus_id = p_campus)
     and ((b.phone_norm is not null and b.phone_norm = private.recv_norm_phone(p_phone))
       or (b.id_proof_last4 is not null and p_last4 is not null and lower(b.id_proof_last4) = lower(p_last4) and lower(btrim(b.person_name)) = lower(btrim(coalesce(p_name, '')))))
   order by case b.level when 'blocked' then 0 when 'restricted' then 1 else 2 end limit 1
$$;

-- Numbering is per school per day, taken under a lock so two desks never issue the same number.
create function private.recv_pass_no(p_tenant uuid, p_prefix text, p_table text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_day text := to_char(private.recv_today(), 'YYYY-MM-DD'); v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('recv-no:' || p_tenant::text || p_prefix || v_day, 21));
  if p_table = 'visit' then
    select coalesce(max(substring(g.pass_no from '/([0-9]+)$')::integer), 0) + 1 into v_n from public.gate_visitors g where g.tenant_id = p_tenant and g.pass_no like p_prefix || '/' || v_day || '/%';
  else
    select coalesce(max(substring(g.pass_no from '/([0-9]+)$')::integer), 0) + 1 into v_n from public.student_gate_passes g where g.tenant_id = p_tenant and g.pass_no like p_prefix || '/' || v_day || '/%';
  end if;
  return p_prefix || '/' || v_day || '/' || lpad(v_n::text, 3, '0');
end $$;

create function private.recv_new_code() returns text language sql volatile set search_path = '' as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
$$;

create function private.recv_audit(p_tenant uuid, p_actor uuid, p_role text, p_action text, p_type text, p_id uuid, p_campus uuid, p_meta jsonb default '{}'::jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  select private.library_audit(p_tenant, p_actor, p_role, p_action, p_type, p_id::text, coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('campus_id', p_campus))
$$;

-- Office people who can decide a restricted visitor at a campus.
create function private.recv_notify_principals(p_tenant uuid, p_campus uuid, p_title text, p_body text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in select m.user_id from public.tenant_memberships m where m.tenant_id = p_tenant and m.status = 'active' and m.role::text in ('principal', 'super_admin') limit 20 loop
    if private.campus_allows_user(p_tenant, r.user_id, p_campus) then perform private.notify(p_tenant, r.user_id, 'system', p_title, p_body, '/portal/reception/approvals'); end if;
  end loop;
end $$;

-- A visit as the screens see it. Gate staff see the whole phone only on the detail view; lists are masked.
create function private.recv_visit_json(p_visit uuid, p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', v.id, 'pass_no', v.pass_no, 'pass_code', v.pass_code, 'visit_kind', v.visit_kind, 'visitor_type', v.visitor_type,
    'visitor_name', v.visitor_name, 'phone', case when p_full then v.phone else private.recv_mask(v.phone) end,
    'status', v.status, 'purpose', v.purpose, 'campus_id', v.campus_id,
    'campus_name', (select c.name from public.campuses c where c.id = v.campus_id and c.tenant_id = v.tenant_id),
    'host_staff_id', v.host_staff_id,
    'host_name', (select sp.full_name from public.staff_profiles sp where sp.id = v.host_staff_id and sp.tenant_id = v.tenant_id),
    'company_name', v.company_name, 'item_description', v.item_description, 'access_zone', v.access_zone,
    'expected_start', v.expected_start, 'expected_end', v.expected_end, 'valid_until', v.valid_until,
    'vehicle_no', v.vehicle_no, 'badge_no', v.badge_no, 'id_proof_type', v.id_proof_type,
    'student_linked', v.student_id is not null,
    'student', case when p_full and v.student_id is not null then (select jsonb_build_object('id', s.id, 'name', s.full_name, 'class_label', s.class_label, 'section', s.section) from public.students s where s.id = v.student_id and s.tenant_id = v.tenant_id) else null end,
    'requires_principal', v.requires_principal, 'restricted', v.restriction_flag is not null,
    'arrived_at', v.arrived_at, 'checked_in_at', v.checked_in_at, 'checked_out_at', v.checked_out_at,
    'denial_reason', v.denial_reason, 'cancel_reason', v.cancel_reason, 'evacuation_state', v.evacuation_state, 'created_at', v.created_at)
  from public.gate_visitors v where v.id = p_visit
$$;

create function private.recv_pass_json(p_pass uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'pass_no', g.pass_no, 'status', g.status, 'campus_id', g.campus_id, 'reason', g.reason,
    'student', (select jsonb_build_object('id', s.id, 'name', s.full_name, 'class_label', s.class_label, 'section', s.section) from public.students s where s.id = g.student_id and s.tenant_id = g.tenant_id),
    'guardian_id', g.guardian_id, 'authorization_id', g.authorization_id, 'person_name', g.pickup_person_name, 'relationship', g.relationship,
    'verification_method', g.verification_method, 'verified_basis', g.verified_basis, 'approved_at', g.approved_at, 'exited_at', g.exited_at, 'created_at', g.created_at,
    'handover', (select jsonb_build_object('released_at', h.released_at, 'person_name', h.person_name, 'id_checked', h.id_checked) from public.reception_pickup_handovers h where h.pass_id = g.id and h.tenant_id = g.tenant_id))
  from public.student_gate_passes g where g.id = p_pass
$$;

-- Even a caller that skips the reception functions (the older gate routes, a direct insert) hits these two rules.
create function private.recv_visitor_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_m record;
begin
  new.phone_norm := private.recv_norm_phone(new.phone);
  if tg_op = 'INSERT' then
    select * into v_m from private.recv_block_match(new.tenant_id, new.campus_id, new.visitor_name, new.phone, new.id_proof_last4);
    if v_m.level = 'blocked' then raise exception 'visitor_not_permitted' using errcode = 'P0409'; end if;
  elsif new.status = 'checked_in' and old.status <> 'checked_in' and new.requires_principal and new.decided_by is null then
    raise exception 'reception_access: restricted visitor needs a principal' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger gate_visitors_reception_guard before insert or update on public.gate_visitors for each row execute function private.recv_visitor_guard();

create function private.recv_pass_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.verified_basis is null or (new.guardian_id is null and new.authorization_id is null) then
      raise exception 'reception_access: pickup needs a verified person' using errcode = '42501';
    end if;
  elsif new.status = 'exited' and old.status <> 'exited' then
    if not exists (select 1 from public.reception_pickup_handovers h where h.tenant_id = new.tenant_id and h.pass_id = new.id) then
      raise exception 'reception_access: no handover record' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger student_gate_passes_reception_guard before insert or update on public.student_gate_passes for each row execute function private.recv_pass_guard();

revoke all on function private.recv_today() from public, anon, authenticated;
revoke all on function private.recv_norm_phone(text) from public, anon, authenticated;
revoke all on function private.recv_mask(text) from public, anon, authenticated;
revoke all on function private.recv_require(uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function private.recv_campus_for(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.recv_student_campus(uuid, uuid) from public, anon, authenticated;
revoke all on function private.recv_student_ok(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.recv_relation_verdict(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.recv_pickup_verdict(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.recv_block_match(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.recv_pass_no(uuid, text, text) from public, anon, authenticated;
revoke all on function private.recv_new_code() from public, anon, authenticated;
revoke all on function private.recv_audit(uuid, uuid, text, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.recv_notify_principals(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function private.recv_visit_json(uuid, boolean) from public, anon, authenticated;
revoke all on function private.recv_pass_json(uuid) from public, anon, authenticated;
revoke all on function private.recv_visitor_guard() from public, anon, authenticated;
revoke all on function private.recv_pass_guard() from public, anon, authenticated;
grant execute on function private.recv_today() to service_role;
grant execute on function private.recv_norm_phone(text) to service_role;
grant execute on function private.recv_mask(text) to service_role;
grant execute on function private.recv_require(uuid, uuid, text[]) to service_role;
grant execute on function private.recv_campus_for(uuid, uuid, uuid) to service_role;
grant execute on function private.recv_student_campus(uuid, uuid) to service_role;
grant execute on function private.recv_student_ok(uuid, uuid, uuid) to service_role;
grant execute on function private.recv_relation_verdict(uuid, uuid, uuid) to service_role;
grant execute on function private.recv_pickup_verdict(uuid, uuid, uuid, uuid) to service_role;
grant execute on function private.recv_block_match(uuid, uuid, text, text, text) to service_role;
grant execute on function private.recv_pass_no(uuid, text, text) to service_role;
grant execute on function private.recv_new_code() to service_role;
grant execute on function private.recv_audit(uuid, uuid, text, text, text, uuid, uuid, jsonb) to service_role;
grant execute on function private.recv_notify_principals(uuid, uuid, text, text) to service_role;
grant execute on function private.recv_visit_json(uuid, boolean) to service_role;
grant execute on function private.recv_pass_json(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Visitors: hosts, registration, appointments, check-in / out, approvals
-- ---------------------------------------------------------------------------
-- Staff a visitor can be sent to: names and roles only, and only people who work at the campus (M28).
create function public.reception_hosts_v1(p_tenant_id uuid, p_actor_id uuid, p_q text default null, p_campus_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := lower(btrim(coalesce(p_q, '')));
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if p_campus_id is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not found' using errcode = 'P0404'; end if;
  return coalesce((select jsonb_agg(h order by h->>'full_name') from (
    select jsonb_build_object('id', sp.id, 'full_name', sp.full_name, 'designation', sp.designation, 'department', sp.department, 'reachable', sp.user_id is not null) as h
      from public.staff_profiles sp
     where sp.tenant_id = p_tenant_id and sp.status <> 'exited'
       and (v_q = '' or position(v_q in lower(sp.full_name)) > 0 or position(v_q in lower(coalesce(sp.department, ''))) > 0)
       and (p_campus_id is null or sp.user_id is null or private.campus_allows_user(p_tenant_id, sp.user_id, p_campus_id))
     order by sp.full_name limit 25) x), '[]'::jsonb);
end $$;

create function public.reception_student_search_v1(p_tenant_id uuid, p_actor_id uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := lower(btrim(coalesce(p_q, '')));
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if char_length(v_q) < 2 then raise exception 'type at least 2 characters' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(r) from (
    select jsonb_build_object('id', s.id, 'full_name', s.full_name, 'admission_no', s.admission_no, 'class_label', s.class_label, 'section', s.section, 'campus_id', private.recv_student_campus(p_tenant_id, s.id)) as r
      from public.students s
     where s.tenant_id = p_tenant_id and s.status::text = 'active' and s.erased_at is null
       and (position(v_q in lower(s.full_name)) > 0 or position(v_q in lower(s.admission_no)) > 0)
       and private.campus_allows_user(p_tenant_id, p_actor_id, private.recv_student_campus(p_tenant_id, s.id))
     order by s.full_name limit 15) x), '[]'::jsonb);
end $$;

-- Pre-registration (an expected time), walk-in, guardian visit, contractor, delivery, vendor, interview, official.
-- Returns {blocked:true} (and records the attempt) rather than raising, so the audit row survives.
create function public.reception_visit_create_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  v_kind text := coalesce(nullif(btrim(p->>'visit_kind'), ''), 'walk_in');
  v_type text; v_campus uuid; v_name text := nullif(btrim(p->>'visitor_name'), ''); v_phone text := nullif(btrim(p->>'phone'), '');
  v_purpose text := nullif(btrim(p->>'purpose'), ''); v_host uuid := nullif(p->>'host_staff_id', '')::uuid;
  v_student uuid := nullif(p->>'student_id', '')::uuid; v_guardian uuid := nullif(p->>'guardian_id', '')::uuid;
  v_start timestamptz := nullif(p->>'expected_start', '')::timestamptz; v_end timestamptz := nullif(p->>'expected_end', '')::timestamptz;
  v_valid date := nullif(p->>'valid_until', '')::date; v_last4 text := nullif(btrim(p->>'id_proof_last4'), '');
  v_status text; v_req boolean := false; v_flag text; v_blk record; v_id uuid; v_hostuser uuid; v_scampus uuid; v_g record; v_arrived timestamptz;
begin
  if v_kind not in ('appointment', 'walk_in', 'guardian', 'contractor', 'delivery', 'vendor', 'interview', 'official') then raise exception 'unknown visit kind' using errcode = '22023'; end if;
  v_type := case v_kind when 'guardian' then 'parent' when 'contractor' then 'contractor' when 'delivery' then 'delivery' when 'vendor' then 'vendor'
                        when 'interview' then 'interview_candidate' when 'official' then 'government_official' else coalesce(nullif(p->>'visitor_type', ''), 'guest') end;
  if v_type not in ('parent', 'vendor', 'guest', 'interview_candidate', 'government_official', 'maintenance', 'contractor', 'delivery') then raise exception 'unknown visitor type' using errcode = '22023'; end if;

  if v_kind = 'guardian' then
    if v_student is null or v_guardian is null then raise exception 'a guardian visit needs the child and the guardian' using errcode = '22023'; end if;
    if not private.recv_student_ok(p_tenant_id, p_actor_id, v_student) then raise exception 'student not found' using errcode = 'P0404'; end if;
    if private.recv_relation_verdict(p_tenant_id, v_student, v_guardian) <> 'allowed' then raise exception 'reception_access: guardian not verified' using errcode = '42501'; end if;
    select g.full_name, g.phone into v_g from public.guardians g where g.tenant_id = p_tenant_id and g.id = v_guardian;
    v_name := v_g.full_name; v_phone := coalesce(v_g.phone, v_phone);
    v_scampus := private.recv_student_campus(p_tenant_id, v_student);
    if nullif(p->>'campus_id', '') is not null and (p->>'campus_id')::uuid is distinct from v_scampus then raise exception 'the child is not at this campus' using errcode = '22023'; end if;
    v_campus := private.recv_campus_for(p_tenant_id, p_actor_id, v_scampus);
  else
    if v_student is not null or v_guardian is not null then raise exception 'only a guardian visit links a child' using errcode = '22023'; end if;
    v_campus := private.recv_campus_for(p_tenant_id, p_actor_id, nullif(p->>'campus_id', '')::uuid);
  end if;

  if v_name is null or char_length(v_name) not between 2 and 160 then raise exception 'visitor name is required' using errcode = '22023'; end if;
  if private.recv_norm_phone(v_phone) is null or char_length(private.recv_norm_phone(v_phone)) < 7 then raise exception 'a phone number is required' using errcode = '22023'; end if;
  if v_purpose is null or char_length(v_purpose) not between 2 and 500 then raise exception 'purpose is required' using errcode = '22023'; end if;
  if v_last4 is not null and v_last4 !~ '^[A-Za-z0-9]{1,4}$' then raise exception 'id_proof_last4 must be at most 4 characters' using errcode = '22023'; end if;

  if v_host is not null then
    select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v_host and sp.status <> 'exited';
    if not found then raise exception 'host not found' using errcode = 'P0404'; end if;
    if v_hostuser is not null and not private.campus_allows_user(p_tenant_id, v_hostuser, v_campus) then raise exception 'the host does not work at this campus' using errcode = '22023'; end if;
  end if;
  if v_kind in ('appointment', 'interview', 'official') and v_host is null then raise exception 'choose who the visitor is meeting' using errcode = '22023'; end if;
  if v_start is not null then
    if v_start < now() - interval '12 hours' then raise exception 'the appointment time is in the past' using errcode = '22023'; end if;
    v_end := coalesce(v_end, v_start + interval '30 minutes');
    if v_end <= v_start then raise exception 'the appointment must end after it starts' using errcode = '22023'; end if;
    if v_valid is not null and v_valid < (v_start at time zone 'Asia/Kolkata')::date then raise exception 'valid_until is before the visit' using errcode = '22023'; end if;
    if v_valid is not null and v_valid > (v_start at time zone 'Asia/Kolkata')::date + 180 then raise exception 'valid_until is too far ahead' using errcode = '22023'; end if;
  elsif v_end is not null or v_valid is not null then raise exception 'set the start time first' using errcode = '22023';
  end if;
  if v_kind in ('appointment', 'interview', 'official') and v_start is null then raise exception 'an appointment needs a date and time' using errcode = '22023'; end if;

  select * into v_blk from private.recv_block_match(p_tenant_id, v_campus, v_name, v_phone, v_last4);
  if v_blk.level = 'blocked' then
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.blocked', 'gate_visitors', coalesce(v_blk.id, gen_random_uuid()), v_campus, jsonb_build_object('stage', 'register', 'kind', v_kind));
    return jsonb_build_object('blocked', true);
  end if;
  if v_blk.level = 'restricted' then v_req := true; v_flag := 'restricted';
  elsif v_blk.level = 'watch' then v_flag := 'watch'; end if;

  v_arrived := case when v_start is null and v_kind not in ('delivery') and not (v_kind = 'guardian' and v_host is null) then now() else null end;
  v_status := case
    when v_req then 'pending_host_approval'
    when v_start is not null then 'expected'
    when v_kind = 'delivery' then 'expected'
    when v_kind = 'guardian' and v_host is null then 'expected'
    else 'pending_host_approval' end;
  if v_req and v_start is null then v_arrived := now(); end if;

  if v_host is not null and v_start is not null then
    perform pg_advisory_xact_lock(hashtextextended('recv-host:' || p_tenant_id::text || v_host::text, 22));
    if exists (select 1 from public.gate_visitors g where g.tenant_id = p_tenant_id and g.host_staff_id = v_host and g.status in ('expected', 'checked_in')
                and g.expected_start is not null and tstzrange(g.expected_start, g.expected_end) && tstzrange(v_start, v_end)) then
      raise exception 'the host already has a visitor at that time' using errcode = 'P0409';
    end if;
  end if;

  begin
    insert into public.gate_visitors (tenant_id, pass_no, visitor_name, phone, visitor_type, id_proof_type, id_proof_last4, purpose, host_staff_id, vehicle_no, status, logged_by,
      campus_id, visit_kind, company_name, item_description, access_zone, expected_start, expected_end, valid_until, student_id, guardian_id, pass_code, requires_principal, restriction_flag, arrived_at)
    values (p_tenant_id, private.recv_pass_no(p_tenant_id, 'VIS', 'visit'), v_name, v_phone, v_type, nullif(p->>'id_proof_type', ''), v_last4, v_purpose, v_host, nullif(btrim(p->>'vehicle_no'), ''), v_status, p_actor_id,
      v_campus, v_kind, nullif(btrim(p->>'company_name'), ''), nullif(btrim(p->>'item_description'), ''), nullif(btrim(p->>'access_zone'), ''), v_start, v_end, v_valid, v_student, v_guardian, private.recv_new_code(), v_req, v_flag, v_arrived)
    returning id into v_id;
  exception when unique_violation then raise exception 'this visitor is already registered' using errcode = 'P0409';
  end;

  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.created', 'gate_visitors', v_id, v_campus,
    jsonb_build_object('kind', v_kind, 'status', v_status, 'restricted', v_flag is not null, 'guardian_visit', v_student is not null, 'appointment', v_start is not null));
  if v_host is not null then
    perform private.notify(p_tenant_id, v_hostuser, 'system', case when v_start is not null then 'Visitor scheduled' else 'A visitor is waiting for you' end,
      v_name || case when v_start is not null then ' is expected on ' || to_char(v_start at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI') || '.' else ' is at reception and needs your approval.' end, '/portal/reception/my-visitors');
  end if;
  if v_req then perform private.recv_notify_principals(p_tenant_id, v_campus, 'Restricted visitor needs approval', 'A restricted visitor was registered at reception. Open the approval queue to decide.'); end if;
  return jsonb_build_object('blocked', false, 'visit', private.recv_visit_json(v_id, true));
end $$;

create function public.reception_visit_checkin_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  v public.gate_visitors%rowtype; v_blk record; v_today date := private.recv_today(); v_from date; v_to date; v_proof text; v_hostuser uuid;
begin
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status = 'checked_in' then raise exception 'the visitor is already checked in' using errcode = 'P0409'; end if;
  if v.status <> 'expected' then raise exception 'the visit is %, not expected', v.status using errcode = 'P0409'; end if;
  v_from := coalesce((v.expected_start at time zone 'Asia/Kolkata')::date, (v.created_at at time zone 'Asia/Kolkata')::date);
  v_to := coalesce(v.valid_until, (v.expected_end at time zone 'Asia/Kolkata')::date, v_from);
  if v_today < v_from or v_today > v_to then raise exception 'the visit is not valid today' using errcode = '22023'; end if;
  v_proof := coalesce(nullif(p->>'id_proof_type', ''), v.id_proof_type);
  if v_proof is null then raise exception 'check an ID before check-in' using errcode = '22023'; end if;

  select * into v_blk from private.recv_block_match(p_tenant_id, v.campus_id, v.visitor_name, v.phone, coalesce(nullif(btrim(p->>'id_proof_last4'), ''), v.id_proof_last4));
  if v_blk.level = 'blocked' then
    update public.gate_visitors set status = 'denied', denial_reason = 'Not permitted on campus', decided_by = p_actor_id, decided_at = now(), updated_at = now() where id = v.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.blocked', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('stage', 'check_in'));
    return jsonb_build_object('blocked', true);
  end if;
  if v.student_id is not null and private.recv_relation_verdict(p_tenant_id, v.student_id, v.guardian_id) <> 'allowed' then
    update public.gate_visitors set status = 'denied', denial_reason = 'Guardian could not be verified', decided_by = p_actor_id, decided_at = now(), updated_at = now() where id = v.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.denied', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('stage', 'check_in', 'why', 'guardian_not_verified'));
    return jsonb_build_object('blocked', true);
  end if;
  if v_blk.level = 'restricted' and not v.requires_principal then
    update public.gate_visitors set status = 'pending_host_approval', requires_principal = true, restriction_flag = 'restricted', arrived_at = now(), updated_at = now() where id = v.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.held', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('why', 'restricted'));
    perform private.recv_notify_principals(p_tenant_id, v.campus_id, 'Restricted visitor needs approval', 'An expected visitor is restricted and is waiting at reception.');
    return jsonb_build_object('blocked', false, 'needs_approval', true, 'visit', private.recv_visit_json(v.id, true));
  end if;

  begin
    update public.gate_visitors set status = 'checked_in', checked_in_at = now(), checked_in_by = p_actor_id, arrived_at = coalesce(arrived_at, now()), id_proof_type = v_proof,
      id_proof_last4 = coalesce(nullif(btrim(p->>'id_proof_last4'), ''), id_proof_last4), badge_no = coalesce(nullif(btrim(p->>'badge_no'), ''), badge_no),
      vehicle_no = coalesce(nullif(btrim(p->>'vehicle_no'), ''), vehicle_no), updated_at = now() where id = v.id;
  exception when unique_violation then raise exception 'this visitor is already on campus' using errcode = 'P0409';
  end;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.checked_in', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('kind', v.visit_kind));
  select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v.host_staff_id;
  perform private.notify(p_tenant_id, v_hostuser, 'system', 'Your visitor has arrived', v.visitor_name || ' has checked in at reception.', '/portal/reception/my-visitors');
  return jsonb_build_object('blocked', false, 'needs_approval', false, 'visit', private.recv_visit_json(v.id, true));
end $$;

-- The host, or the gate office, approves or turns away a visitor who is waiting. A restricted visitor needs a principal.
create function public.reception_visit_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_decision text, p_note text default null, p_badge_no text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v public.gate_visitors%rowtype; v_role text; v_hostuser uuid; v_gate boolean; v_note text := nullif(btrim(p_note), '');
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' limit 1;
  if v_role is null then raise exception 'reception_access: role' using errcode = '42501'; end if;
  if p_decision not in ('approve', 'deny') then raise exception 'decision must be approve or deny' using errcode = '22023'; end if;
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v.host_staff_id;
  v_gate := v_role in ('super_admin', 'principal', 'admin_staff');
  if not (v_gate or (v_hostuser is not null and v_hostuser = p_actor_id)) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.requires_principal and v_role not in ('principal', 'super_admin') then raise exception 'reception_access: needs a principal' using errcode = '42501'; end if;
  if v.status <> 'pending_host_approval' then raise exception 'the visit is %, not waiting for approval', v.status using errcode = 'P0409'; end if;
  if p_decision = 'deny' then
    if v_note is null or char_length(v_note) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
    update public.gate_visitors set status = 'denied', denial_reason = v_note, decided_by = p_actor_id, decided_at = now(), updated_at = now() where id = v.id;
  else
    begin
      if v.arrived_at is not null then
        update public.gate_visitors set status = 'checked_in', checked_in_at = now(), checked_in_by = p_actor_id, decided_by = p_actor_id, decided_at = now(), approved_by = p_actor_id,
          badge_no = coalesce(nullif(btrim(p_badge_no), ''), badge_no), updated_at = now() where id = v.id;
      else
        update public.gate_visitors set status = 'expected', decided_by = p_actor_id, decided_at = now(), approved_by = p_actor_id, updated_at = now() where id = v.id;
      end if;
    exception when unique_violation then raise exception 'this visitor is already on campus' using errcode = 'P0409';
    end;
  end if;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.' || case p_decision when 'approve' then 'approved' else 'denied' end, 'gate_visitors', v.id, v.campus_id,
    jsonb_build_object('by_host', v_hostuser is not null and v_hostuser = p_actor_id, 'restricted', v.requires_principal));
  if v.logged_by is distinct from p_actor_id then
    perform private.notify(p_tenant_id, v.logged_by, 'system', case p_decision when 'approve' then 'Visitor approved' else 'Visitor declined' end, v.visitor_name || ' was ' || case p_decision when 'approve' then 'approved.' else 'declined.' end, '/portal/reception/visitors');
  end if;
  return jsonb_build_object('visit', private.recv_visit_json(v.id, true));
end $$;

create function public.reception_visit_checkout_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v public.gate_visitors%rowtype;
begin
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status <> 'checked_in' then raise exception 'the visitor is not checked in' using errcode = 'P0409'; end if;
  update public.gate_visitors set status = 'checked_out', checked_out_at = now(), checked_out_by = p_actor_id, evacuation_state = null, evacuation_at = null, updated_at = now() where id = v.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.checked_out', 'gate_visitors', v.id, v.campus_id, '{}'::jsonb);
  return jsonb_build_object('visit', private.recv_visit_json(v.id, true));
end $$;

create function public.reception_visit_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v public.gate_visitors%rowtype; v_role text; v_hostuser uuid; v_reason text := nullif(btrim(p_reason), '');
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' limit 1;
  if v_role is null then raise exception 'reception_access: role' using errcode = '42501'; end if;
  if v_reason is null or char_length(v_reason) < 3 then raise exception 'a reason is required' using errcode = '22023'; end if;
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v.host_staff_id;
  if not (v_role in ('super_admin', 'principal', 'admin_staff') or v_hostuser = p_actor_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status not in ('expected', 'pending_host_approval') then raise exception 'only a visit that has not started can be cancelled' using errcode = 'P0409'; end if;
  update public.gate_visitors set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason, updated_at = now() where id = v.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.cancelled', 'gate_visitors', v.id, v.campus_id, '{}'::jsonb);
  if v_hostuser is not null and v_hostuser is distinct from p_actor_id then perform private.notify(p_tenant_id, v_hostuser, 'system', 'Visit cancelled', v.visitor_name || ': ' || v_reason, '/portal/reception/my-visitors'); end if;
  return jsonb_build_object('visit', private.recv_visit_json(v.id, true));
end $$;

create function public.reception_visit_reschedule_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_start timestamptz, p_end timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v public.gate_visitors%rowtype; v_end timestamptz; v_hostuser uuid;
begin
  if p_start is null or p_start < now() - interval '12 hours' then raise exception 'choose a time that has not passed' using errcode = '22023'; end if;
  v_end := coalesce(p_end, p_start + interval '30 minutes');
  if v_end <= p_start then raise exception 'the appointment must end after it starts' using errcode = '22023'; end if;
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status <> 'expected' then raise exception 'only an expected visit can be moved' using errcode = 'P0409'; end if;
  if v.host_staff_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('recv-host:' || p_tenant_id::text || v.host_staff_id::text, 22));
    if exists (select 1 from public.gate_visitors g where g.tenant_id = p_tenant_id and g.host_staff_id = v.host_staff_id and g.id <> v.id and g.status in ('expected', 'checked_in')
                and g.expected_start is not null and tstzrange(g.expected_start, g.expected_end) && tstzrange(p_start, v_end)) then
      raise exception 'the host already has a visitor at that time' using errcode = 'P0409';
    end if;
  end if;
  update public.gate_visitors set expected_start = p_start, expected_end = v_end, valid_until = case when valid_until is not null and valid_until < (p_start at time zone 'Asia/Kolkata')::date then null else valid_until end, updated_at = now() where id = v.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.rescheduled', 'gate_visitors', v.id, v.campus_id, '{}'::jsonb);
  select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v.host_staff_id;
  perform private.notify(p_tenant_id, v_hostuser, 'system', 'Visit rescheduled', v.visitor_name || ' is now expected on ' || to_char(p_start at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI') || '.', '/portal/reception/my-visitors');
  return jsonb_build_object('visit', private.recv_visit_json(v.id, true));
end $$;

create function public.reception_visit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := greatest(least(coalesce(nullif(p_filters->>'limit', '')::integer, 50), 200), 1); v_off integer := greatest(coalesce(nullif(p_filters->>'offset', '')::integer, 0), 0);
  v_q text := lower(btrim(coalesce(p_filters->>'q', ''))); v_digits text := private.recv_norm_phone(p_filters->>'q'); v_status text := nullif(p_filters->>'status', ''); v_kind text := nullif(p_filters->>'visit_kind', '');
  v_campus uuid := nullif(p_filters->>'campus_id', '')::uuid; v_host uuid := nullif(p_filters->>'host_staff_id', '')::uuid; v_from date := nullif(p_filters->>'from', '')::date; v_to date := nullif(p_filters->>'to', '')::date;
  v_total integer; v_rows jsonb;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if v_campus is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, v_campus) then raise exception 'not found' using errcode = 'P0404'; end if;
  select count(*) into v_total from public.gate_visitors g where g.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id)
       and (v_campus is null or g.campus_id = v_campus) and (v_status is null or g.status = v_status) and (v_kind is null or g.visit_kind = v_kind) and (v_host is null or g.host_staff_id = v_host)
       and (v_from is null or (coalesce(g.expected_start, g.created_at) at time zone 'Asia/Kolkata')::date >= v_from) and (v_to is null or (coalesce(g.expected_start, g.created_at) at time zone 'Asia/Kolkata')::date <= v_to)
       and (v_q = '' or position(v_q in lower(g.visitor_name)) > 0 or position(v_q in lower(g.pass_no)) > 0 or position(v_q in lower(coalesce(g.company_name, ''))) > 0 or (v_digits is not null and char_length(v_digits) >= 4 and g.phone_norm like '%' || v_digits || '%'));
  select coalesce(jsonb_agg(private.recv_visit_json(t.id, false) order by t.sort_at desc, t.id), '[]'::jsonb) into v_rows
    from (select g.id, coalesce(g.expected_start, g.created_at) as sort_at from public.gate_visitors g where g.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id)
       and (v_campus is null or g.campus_id = v_campus) and (v_status is null or g.status = v_status) and (v_kind is null or g.visit_kind = v_kind) and (v_host is null or g.host_staff_id = v_host)
       and (v_from is null or (coalesce(g.expected_start, g.created_at) at time zone 'Asia/Kolkata')::date >= v_from) and (v_to is null or (coalesce(g.expected_start, g.created_at) at time zone 'Asia/Kolkata')::date <= v_to)
       and (v_q = '' or position(v_q in lower(g.visitor_name)) > 0 or position(v_q in lower(g.pass_no)) > 0 or position(v_q in lower(coalesce(g.company_name, ''))) > 0 or (v_digits is not null and char_length(v_digits) >= 4 and g.phone_norm like '%' || v_digits || '%')) order by 2 desc, 1 limit v_limit offset v_off) t;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

create function public.reception_visit_get_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.gate_visitors%rowtype; v_role text; v_hostuser uuid; v_gate boolean;
begin
  select m.role::text into v_role from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active' limit 1;
  if v_role is null then raise exception 'reception_access: role' using errcode = '42501'; end if;
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  select sp.user_id into v_hostuser from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.id = v.host_staff_id;
  v_gate := v_role in ('super_admin', 'principal', 'admin_staff');
  if not (v_gate or v_hostuser = p_actor_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('visit', private.recv_visit_json(v.id, v_gate),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'doc_kind', d.doc_kind, 'label', d.label, 'document_ref', d.document_ref, 'created_at', d.created_at) order by d.created_at)
                            from public.reception_visit_documents d where d.tenant_id = p_tenant_id and d.visit_id = v.id and d.removed_at is null), '[]'::jsonb),
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'actor_role', a.actor_role, 'at', a.created_at) order by a.created_at)
                           from public.dpdp_audit_logs a where a.tenant_id = p_tenant_id and a.resource_type = 'gate_visitors' and a.resource_id = v.id::text and a.action like 'reception.%'), '[]'::jsonb));
end $$;

-- The host's own view: visitors waiting for, expected by, or with this person.
create function public.reception_my_visitors_v1(p_tenant_id uuid, p_actor_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff uuid;
begin
  if not exists (select 1 from public.tenant_memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor_id and m.status = 'active') then raise exception 'reception_access: role' using errcode = '42501'; end if;
  select sp.id into v_staff from public.staff_profiles sp where sp.tenant_id = p_tenant_id and sp.user_id = p_actor_id and sp.status <> 'exited' limit 1;
  if v_staff is null then return jsonb_build_object('rows', '[]'::jsonb); end if;
  return jsonb_build_object('rows', coalesce((select jsonb_agg(private.recv_visit_json(g.id, false) order by coalesce(g.expected_start, g.created_at)) from public.gate_visitors g
    where g.tenant_id = p_tenant_id and g.host_staff_id = v_staff and private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id)
      and (g.status in ('pending_host_approval', 'expected', 'checked_in') or (g.status = 'checked_out' and g.checked_out_at > now() - interval '1 day'))), '[]'::jsonb));
end $$;

create function public.reception_pass_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.gate_visitors%rowtype;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status not in ('expected', 'checked_in') then raise exception 'there is no active pass for this visit' using errcode = 'P0409'; end if;
  return jsonb_build_object('pass', private.recv_visit_json(v.id, false) - 'student' - 'student_linked', 'qr_payload', 'DRQ-VISIT:' || v.pass_code || ':' || v.pass_no);
end $$;

create function public.reception_pass_verify_v1(p_tenant_id uuid, p_actor_id uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.gate_visitors%rowtype;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.pass_code = upper(btrim(coalesce(p_code, '')));
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then return jsonb_build_object('valid', false, 'reason', 'unknown_pass'); end if;
  return jsonb_build_object('valid', v.status = 'checked_in' and (v.valid_until is null or v.valid_until >= private.recv_today()), 'status', v.status, 'visitor_name', v.visitor_name, 'pass_no', v.pass_no,
    'visit_kind', v.visit_kind, 'campus_id', v.campus_id, 'visit_id', v.id);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Restricted and blocked visitors (principal and above)
-- ---------------------------------------------------------------------------
create function public.reception_block_save_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal']); v_campus uuid := nullif(p->>'campus_id', '')::uuid; v_id uuid;
  v_phone text := private.recv_norm_phone(p->>'phone'); v_last4 text := nullif(btrim(p->>'id_proof_last4'), '');
begin
  if v_campus is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, v_campus) then raise exception 'campus not found' using errcode = 'P0404'; end if;
  if v_campus is null and not private.campus_allows_user(p_tenant_id, p_actor_id, null) then raise exception 'reception_access: school-wide scope' using errcode = '42501'; end if;
  if v_phone is not null and char_length(v_phone) < 7 then raise exception 'phone number is too short' using errcode = '22023'; end if;
  if v_phone is null and v_last4 is null then raise exception 'give a phone number or the last four characters of an ID' using errcode = '22023'; end if;
  if coalesce(p->>'level', '') not in ('blocked', 'restricted', 'watch') then raise exception 'unknown level' using errcode = '22023'; end if;
  begin
    insert into public.reception_blocklist (tenant_id, campus_id, person_name, phone_norm, id_proof_last4, level, reason, valid_until, created_by)
    values (p_tenant_id, v_campus, btrim(coalesce(p->>'person_name', '')), v_phone, v_last4, p->>'level', btrim(coalesce(p->>'reason', '')), nullif(p->>'valid_until', '')::date, p_actor_id) returning id into v_id;
  exception
    when unique_violation then raise exception 'this person is already listed' using errcode = 'P0409';
    when check_violation then raise exception 'invalid restriction details' using errcode = '22023';
  end;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.block.created', 'reception_blocklist', v_id, v_campus, jsonb_build_object('level', p->>'level'));
  return jsonb_build_object('id', v_id);
end $$;

create function public.reception_block_list_v1(p_tenant_id uuid, p_actor_id uuid, p_status text default 'active') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'campus_id', b.campus_id, 'person_name', b.person_name, 'phone', private.recv_mask(b.phone_norm), 'id_proof_last4', b.id_proof_last4,
      'level', b.level, 'reason', b.reason, 'valid_until', b.valid_until, 'status', b.status, 'created_at', b.created_at, 'lifted_at', b.lifted_at, 'lift_note', b.lift_note) order by b.created_at desc)
    from public.reception_blocklist b where b.tenant_id = p_tenant_id and (p_status is null or b.status = p_status) and private.campus_allows_user(p_tenant_id, p_actor_id, b.campus_id)), '[]'::jsonb);
end $$;

create function public.reception_block_lift_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal']); b public.reception_blocklist%rowtype;
begin
  select * into b from public.reception_blocklist x where x.tenant_id = p_tenant_id and x.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, b.campus_id) then raise exception 'not found' using errcode = 'P0404'; end if;
  if b.status <> 'active' then raise exception 'already lifted' using errcode = 'P0409'; end if;
  update public.reception_blocklist set status = 'lifted', lifted_by = p_actor_id, lifted_at = now(), lift_note = nullif(btrim(p_note), '') where id = b.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.block.lifted', 'reception_blocklist', b.id, b.campus_id, jsonb_build_object('level', b.level));
  return jsonb_build_object('id', b.id, 'status', 'lifted');
end $$;

-- ---------------------------------------------------------------------------
-- 6. Student pickup: who may take the child is decided from the family records
-- ---------------------------------------------------------------------------
-- The people who could collect this child, each with a yes/no already decided by the server. Phones are shown only for people who may collect.
create function public.reception_pickup_candidates_v1(p_tenant_id uuid, p_actor_id uuid, p_student_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_auth jsonb := '[]'::jsonb; v_m4 boolean := to_regclass('public.fam_pickup_authorizations') is not null;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if not private.recv_student_ok(p_tenant_id, p_actor_id, p_student_id) then raise exception 'student not found' using errcode = 'P0404'; end if;
  if v_m4 then
    execute 'select coalesce(jsonb_agg(jsonb_build_object(''id'', a.id, ''person_name'', a.person_name, ''relationship'', a.relationship, ''valid_to'', a.valid_to,
        ''authorized'', private.recv_pickup_verdict($1, $2, null, a.id) = ''allowed'') order by a.person_name), ''[]''::jsonb)
      from public.fam_pickup_authorizations a where a.tenant_id = $1 and a.student_id = $2 and a.status = ''active'' and $3 between a.valid_from and a.valid_to'
      into v_auth using p_tenant_id, p_student_id, private.recv_today();
  end if;
  return jsonb_build_object(
    'student', (select jsonb_build_object('id', s.id, 'name', s.full_name, 'class_label', s.class_label, 'section', s.section, 'campus_id', private.recv_student_campus(p_tenant_id, s.id)) from public.students s where s.tenant_id = p_tenant_id and s.id = p_student_id),
    'guardians', coalesce((select jsonb_agg(jsonb_build_object('guardian_id', g.id, 'name', g.full_name, 'relationship', sg.relationship, 'has_app_account', g.user_id is not null,
        'authorized', private.recv_pickup_verdict(p_tenant_id, p_student_id, g.id, null) = 'allowed',
        'phone', case when private.recv_pickup_verdict(p_tenant_id, p_student_id, g.id, null) = 'allowed' then g.phone else null end) order by sg.is_primary desc, g.full_name)
      from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id and g.tenant_id = sg.tenant_id where sg.tenant_id = p_tenant_id and sg.student_id = p_student_id), '[]'::jsonb),
    'authorizations', v_auth, 'third_party_supported', v_m4);
end $$;

-- Opens an early-pickup pass for a verified person. A refusal is recorded and returned (not raised) so the attempt stays on the audit trail.
create function public.reception_pickup_request_v1(p_tenant_id uuid, p_actor_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  v_student uuid := nullif(p->>'student_id', '')::uuid; v_guardian uuid := nullif(p->>'guardian_id', '')::uuid; v_auth uuid := nullif(p->>'authorization_id', '')::uuid;
  v_method text := coalesce(p->>'verification_method', 'otp_verified'); v_reason text := nullif(btrim(p->>'reason'), ''); v_campus uuid; v_verdict text; v_id uuid; v_pass text;
  v_name text; v_phone text; v_rel text; v_basis text; v_user uuid; v_otp text; v_hash text; v_sent boolean := false;
begin
  if v_student is null or (v_guardian is null) = (v_auth is null) then raise exception 'choose the student and exactly one person to collect' using errcode = '22023'; end if;
  if v_method not in ('parent_phone_confirmed', 'otp_verified', 'guardian_in_person', 'written_note_verified') then raise exception 'unknown verification method' using errcode = '22023'; end if;
  if v_reason is null or char_length(v_reason) not between 2 and 500 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if not private.recv_student_ok(p_tenant_id, p_actor_id, v_student) then raise exception 'student not found' using errcode = 'P0404'; end if;
  v_campus := private.recv_student_campus(p_tenant_id, v_student);
  v_verdict := private.recv_pickup_verdict(p_tenant_id, v_student, v_guardian, v_auth);
  if v_verdict <> 'allowed' then
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.refused', 'students', v_student, v_campus, jsonb_build_object('reason', v_verdict, 'guardian', v_guardian is not null));
    perform private.recv_notify_principals(p_tenant_id, v_campus, 'Pickup refused at the gate', 'A person who is not authorised to collect a student was turned away. See the reception audit trail.');
    return jsonb_build_object('authorized', false);
  end if;

  if v_guardian is not null then
    select g.full_name, coalesce(g.phone, 'not recorded'), g.user_id into v_name, v_phone, v_user from public.guardians g where g.tenant_id = p_tenant_id and g.id = v_guardian;
    select sg.relationship into v_rel from public.student_guardians sg where sg.tenant_id = p_tenant_id and sg.student_id = v_student and sg.guardian_id = v_guardian;
    v_basis := case when to_regprocedure('private.fam_access_reason(uuid,uuid,uuid,text,text)') is not null then 'guardian_verified' else 'guardian_link' end;
  else
    execute 'select a.person_name, a.phone, a.relationship from public.fam_pickup_authorizations a where a.tenant_id = $1 and a.id = $2' into v_name, v_phone, v_rel using p_tenant_id, v_auth;
    v_basis := 'authorized_person';
    if v_method = 'otp_verified' then raise exception 'an authorised person has no app account for a code; verify their ID in person' using errcode = '22023'; end if;
  end if;
  if v_method = 'otp_verified' then
    if v_user is null then raise exception 'this guardian has no app account to receive a code; use another method' using errcode = '22023'; end if;
  end if;

  v_pass := private.recv_pass_no(p_tenant_id, 'SGP', 'pass');
  begin
    insert into public.student_gate_passes (tenant_id, pass_no, student_id, guardian_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, status, created_by,
      campus_id, authorization_id, verified_basis, verified_at)
    values (p_tenant_id, v_pass, v_student, v_guardian, v_name, v_phone, coalesce(v_rel, 'other'), v_reason, v_method, 'pending_approval', p_actor_id, v_campus, v_auth, v_basis, now())
    returning id into v_id;
  exception when unique_violation then raise exception 'this student already has an open pickup' using errcode = 'P0409';
  end;

  if v_method = 'otp_verified' then
    v_otp := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::integer % 1000000)::text, 6, '0');
    v_hash := encode(sha256(convert_to(p_tenant_id::text || ':' || v_id::text || ':' || v_otp, 'utf8')), 'hex');
    update public.student_gate_passes set otp_hash = v_hash, otp_expires_at = now() + interval '30 minutes', otp_attempts = 0 where id = v_id;
    perform private.notify(p_tenant_id, v_user, 'system', 'Pickup code', 'Your pickup code is ' || v_otp || '. Give it only to the gate officer when you collect your child. It is valid for 30 minutes.', null);
    v_sent := true;
  elsif v_user is not null then
    perform private.notify(p_tenant_id, v_user, 'system', 'Pickup requested', 'A pickup was requested at the school gate for your child. If you did not expect this, call the school now.', null);
  end if;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.requested', 'student_gate_passes', v_id, v_campus, jsonb_build_object('method', v_method, 'basis', v_basis));
  return jsonb_build_object('authorized', true, 'otp_sent', v_sent, 'pass', private.recv_pass_json(v_id));
end $$;

-- A person with a plain OTP can be approved by the gate office; any other method needs a principal.
create function public.reception_pickup_decide_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_decision text, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); g public.student_gate_passes%rowtype; v_verdict text;
begin
  if p_decision not in ('approve', 'deny') then raise exception 'decision must be approve or deny' using errcode = '22023'; end if;
  select * into g from public.student_gate_passes x where x.tenant_id = p_tenant_id and x.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id) then raise exception 'pass not found' using errcode = 'P0404'; end if;
  if g.status <> 'pending_approval' then raise exception 'the pass is %, not waiting for approval', g.status using errcode = 'P0409'; end if;
  if p_decision = 'deny' then
    update public.student_gate_passes set status = 'denied', otp_hash = null, updated_at = now() where id = g.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.denied', 'student_gate_passes', g.id, g.campus_id, '{}'::jsonb);
    return jsonb_build_object('approved', false, 'pass', private.recv_pass_json(g.id));
  end if;
  if v_role = 'admin_staff' and (g.verification_method <> 'otp_verified' or g.authorization_id is not null) then raise exception 'reception_access: needs a principal' using errcode = '42501'; end if;
  v_verdict := private.recv_pickup_verdict(p_tenant_id, g.student_id, g.guardian_id, g.authorization_id);
  if v_verdict <> 'allowed' then
    update public.student_gate_passes set status = 'denied', otp_hash = null, updated_at = now() where id = g.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.refused', 'student_gate_passes', g.id, g.campus_id, jsonb_build_object('reason', v_verdict, 'stage', 'approve'));
    return jsonb_build_object('approved', false, 'pass', private.recv_pass_json(g.id));
  end if;
  update public.student_gate_passes set status = 'approved', approved_by = p_actor_id, approved_at = now(), updated_at = now() where id = g.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.approved', 'student_gate_passes', g.id, g.campus_id, '{}'::jsonb);
  return jsonb_build_object('approved', true, 'pass', private.recv_pass_json(g.id));
end $$;

create function public.reception_pickup_cancel_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); g public.student_gate_passes%rowtype;
begin
  select * into g from public.student_gate_passes x where x.tenant_id = p_tenant_id and x.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id) then raise exception 'pass not found' using errcode = 'P0404'; end if;
  if g.status not in ('pending_approval', 'approved') then raise exception 'the pass is %, so it cannot be cancelled', g.status using errcode = 'P0409'; end if;
  update public.student_gate_passes set status = 'cancelled', otp_hash = null, updated_at = now() where id = g.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.cancelled', 'student_gate_passes', g.id, g.campus_id, '{}'::jsonb);
  return jsonb_build_object('pass', private.recv_pass_json(g.id));
end $$;

-- The handover: the person is checked again right now, the code (when used) must match, and one handover record is written with the release.
create function public.reception_pickup_handover_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_otp text default null, p_id_checked boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); g public.student_gate_passes%rowtype; v_verdict text; v_user uuid;
begin
  select * into g from public.student_gate_passes x where x.tenant_id = p_tenant_id and x.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id) then raise exception 'pass not found' using errcode = 'P0404'; end if;
  if g.status = 'exited' then raise exception 'the student has already been released' using errcode = 'P0409'; end if;
  if g.status <> 'approved' then raise exception 'the pass is %, not approved', g.status using errcode = 'P0409'; end if;
  if (g.approved_at at time zone 'Asia/Kolkata')::date <> private.recv_today() then raise exception 'the pass was approved on another day' using errcode = 'P0409'; end if;

  v_verdict := private.recv_pickup_verdict(p_tenant_id, g.student_id, g.guardian_id, g.authorization_id);
  if v_verdict <> 'allowed' then
    update public.student_gate_passes set status = 'denied', otp_hash = null, updated_at = now() where id = g.id;
    perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.refused', 'student_gate_passes', g.id, g.campus_id, jsonb_build_object('reason', v_verdict, 'stage', 'handover'));
    return jsonb_build_object('released', false, 'reason', 'authorization_changed');
  end if;
  if g.verification_method = 'otp_verified' then
    if g.otp_attempts >= 5 or g.otp_expires_at is null or g.otp_expires_at < now() then
      return jsonb_build_object('released', false, 'reason', 'otp_expired');
    end if;
    if p_otp is null or encode(sha256(convert_to(p_tenant_id::text || ':' || g.id::text || ':' || btrim(p_otp), 'utf8')), 'hex') is distinct from g.otp_hash then
      update public.student_gate_passes set otp_attempts = otp_attempts + 1, updated_at = now() where id = g.id;
      perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.otp_failed', 'student_gate_passes', g.id, g.campus_id, jsonb_build_object('attempt', g.otp_attempts + 1));
      return jsonb_build_object('released', false, 'reason', 'otp_mismatch');
    end if;
  elsif g.verification_method = 'guardian_in_person' and not coalesce(p_id_checked, false) then
    raise exception 'check the photo ID before releasing the student' using errcode = '22023';
  end if;

  insert into public.reception_pickup_handovers (tenant_id, campus_id, pass_id, student_id, guardian_id, authorization_id, person_name, relationship, verification_method, verified_basis, id_checked, released_by)
  values (p_tenant_id, g.campus_id, g.id, g.student_id, g.guardian_id, g.authorization_id, g.pickup_person_name, g.relationship, g.verification_method, g.verified_basis, coalesce(p_id_checked, false), p_actor_id);
  update public.student_gate_passes set status = 'exited', exited_at = now(), gate_officer_id = p_actor_id, otp_hash = null, updated_at = now() where id = g.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.pickup.handover', 'student_gate_passes', g.id, g.campus_id, jsonb_build_object('method', g.verification_method, 'basis', g.verified_basis));
  select gd.user_id into v_user from public.guardians gd where gd.tenant_id = p_tenant_id and gd.id = g.guardian_id;
  perform private.notify(p_tenant_id, v_user, 'system', 'Your child has left school', 'Your child was handed over at the gate to ' || g.pickup_person_name || '.', null);
  return jsonb_build_object('released', true, 'pass', private.recv_pass_json(g.id));
end $$;

create function public.reception_pickup_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_status text := nullif(p_filters->>'status', ''); v_day date := coalesce(nullif(p_filters->>'day', '')::date, private.recv_today()); v_campus uuid := nullif(p_filters->>'campus_id', '')::uuid;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if v_campus is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, v_campus) then raise exception 'not found' using errcode = 'P0404'; end if;
  return jsonb_build_object('rows', coalesce((select jsonb_agg(private.recv_pass_json(x.id) order by x.created_at desc) from (
    select g.id, g.created_at from public.student_gate_passes g
     where g.tenant_id = p_tenant_id and (g.created_at at time zone 'Asia/Kolkata')::date = v_day and (v_status is null or g.status = v_status)
       and private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id) and (v_campus is null or g.campus_id = v_campus)
     order by g.created_at desc limit 100) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- 7. Dashboard, emergency roll-call, analytics, documents, audit
-- ---------------------------------------------------------------------------
create function public.reception_dashboard_v1(p_tenant_id uuid, p_actor_id uuid, p_campus_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := private.recv_today(); v_out jsonb;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if p_campus_id is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not found' using errcode = 'P0404'; end if;
  with g as (
    select * from public.gate_visitors x where x.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, x.campus_id) and (p_campus_id is null or x.campus_id = p_campus_id)
       and (x.status in ('expected', 'pending_host_approval', 'checked_in') or x.created_at > now() - interval '2 days')
  )
  select jsonb_build_object(
    'today', v_today,
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.is_primary desc, c.name) from public.campuses c where c.tenant_id = p_tenant_id and c.status = 'active' and private.campus_allows_user(p_tenant_id, p_actor_id, c.id)), '[]'::jsonb),
    'counts', jsonb_build_object(
      'on_campus', (select count(*) from g where status = 'checked_in'),
      'expected_today', (select count(*) from g where status = 'expected' and coalesce((expected_start at time zone 'Asia/Kolkata')::date, (created_at at time zone 'Asia/Kolkata')::date) <= v_today and coalesce(valid_until, (expected_end at time zone 'Asia/Kolkata')::date, (created_at at time zone 'Asia/Kolkata')::date) >= v_today),
      'pending_approvals', (select count(*) from g where status = 'pending_host_approval'),
      'checked_in_today', (select count(*) from g where (checked_in_at at time zone 'Asia/Kolkata')::date = v_today),
      'checked_out_today', (select count(*) from g where (checked_out_at at time zone 'Asia/Kolkata')::date = v_today),
      'overstay', (select count(*) from g where status = 'checked_in' and checked_in_at < now() - interval '4 hours'),
      'overdue_expected', (select count(*) from g where status = 'expected' and expected_end is not null and expected_end < now() - interval '30 minutes' and coalesce(valid_until, (expected_end at time zone 'Asia/Kolkata')::date) <= v_today),
      'restricted_open', (select count(*) from g where restriction_flag is not null and status in ('expected', 'pending_host_approval', 'checked_in')),
      'pickups_open', (select count(*) from public.student_gate_passes p where p.tenant_id = p_tenant_id and p.status in ('pending_approval', 'approved') and private.campus_allows_user(p_tenant_id, p_actor_id, p.campus_id) and (p_campus_id is null or p.campus_id = p_campus_id)),
      'pickups_released_today', (select count(*) from public.student_gate_passes p where p.tenant_id = p_tenant_id and p.status = 'exited' and (p.exited_at at time zone 'Asia/Kolkata')::date = v_today and private.campus_allows_user(p_tenant_id, p_actor_id, p.campus_id) and (p_campus_id is null or p.campus_id = p_campus_id))),
    'on_campus', coalesce((select jsonb_agg(private.recv_visit_json(id, false) order by checked_in_at) from (select id, checked_in_at from g where status = 'checked_in' order by checked_in_at limit 50) q), '[]'::jsonb),
    'expected', coalesce((select jsonb_agg(private.recv_visit_json(id, false) order by sort_at) from (select id, coalesce(expected_start, created_at) as sort_at from g where status = 'expected' order by 2 limit 50) q), '[]'::jsonb),
    'pending', coalesce((select jsonb_agg(private.recv_visit_json(id, false) order by created_at) from (select id, created_at from g where status = 'pending_host_approval' order by created_at limit 50) q), '[]'::jsonb),
    'pickups', coalesce((select jsonb_agg(private.recv_pass_json(id) order by created_at desc) from (select p.id, p.created_at from public.student_gate_passes p where p.tenant_id = p_tenant_id and p.status in ('pending_approval', 'approved')
        and private.campus_allows_user(p_tenant_id, p_actor_id, p.campus_id) and (p_campus_id is null or p.campus_id = p_campus_id) order by p.created_at desc limit 20) q), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

-- Everyone on campus right now, for a roll-call. Opening it is written to the audit trail.
create function public.reception_emergency_v1(p_tenant_id uuid, p_actor_id uuid, p_campus_id uuid default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v_rows jsonb; v_total integer; v_acc integer; v_miss integer;
begin
  if p_campus_id is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not found' using errcode = 'P0404'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'pass_no', g.pass_no, 'visitor_name', g.visitor_name, 'phone', g.phone, 'visit_kind', g.visit_kind, 'campus_id', g.campus_id,
      'host_name', sp.full_name, 'host_phone', sp.phone, 'badge_no', g.badge_no, 'company_name', g.company_name, 'checked_in_at', g.checked_in_at, 'evacuation_state', g.evacuation_state, 'with_student', g.student_id is not null)
      order by g.checked_in_at), '[]'::jsonb), count(*), count(*) filter (where g.evacuation_state = 'accounted'), count(*) filter (where g.evacuation_state = 'missing')
    into v_rows, v_total, v_acc, v_miss
    from public.gate_visitors g left join public.staff_profiles sp on sp.id = g.host_staff_id and sp.tenant_id = g.tenant_id
   where g.tenant_id = p_tenant_id and g.status = 'checked_in' and private.campus_allows_user(p_tenant_id, p_actor_id, g.campus_id) and (p_campus_id is null or g.campus_id = p_campus_id);
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.emergency.report', 'gate_visitors', gen_random_uuid(), p_campus_id, jsonb_build_object('on_campus', v_total));
  return jsonb_build_object('generated_at', now(), 'campus_id', p_campus_id, 'totals', jsonb_build_object('on_campus', v_total, 'accounted', v_acc, 'missing', v_miss, 'unaccounted', v_total - v_acc - v_miss),
    'visitors', v_rows,
    'pickups_in_progress', coalesce((select jsonb_agg(private.recv_pass_json(p.id)) from public.student_gate_passes p where p.tenant_id = p_tenant_id and p.status in ('pending_approval', 'approved')
        and private.campus_allows_user(p_tenant_id, p_actor_id, p.campus_id) and (p_campus_id is null or p.campus_id = p_campus_id)), '[]'::jsonb));
end $$;

create function public.reception_emergency_mark_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid, p_state text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v public.gate_visitors%rowtype;
begin
  if p_state not in ('accounted', 'missing', 'clear') then raise exception 'unknown state' using errcode = '22023'; end if;
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_id for update;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if v.status <> 'checked_in' then raise exception 'the visitor is not on campus' using errcode = 'P0409'; end if;
  update public.gate_visitors set evacuation_state = case when p_state = 'clear' then null else p_state end, evacuation_at = case when p_state = 'clear' then null else now() end, updated_at = now() where id = v.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.emergency.marked', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('state', p_state));
  return jsonb_build_object('visit', private.recv_visit_json(v.id, false));
end $$;

create function public.reception_analytics_v1(p_tenant_id uuid, p_actor_id uuid, p_from date default null, p_to date default null, p_campus_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_to date := coalesce(p_to, private.recv_today()); v_from date := coalesce(p_from, coalesce(p_to, private.recv_today()) - 29); v_out jsonb;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']);
  if v_from > v_to or v_to - v_from > 366 then raise exception 'choose a range of up to a year' using errcode = '22023'; end if;
  if p_campus_id is not null and not private.campus_allows_user(p_tenant_id, p_actor_id, p_campus_id) then raise exception 'not found' using errcode = 'P0404'; end if;
  with g as (
    select x.*, (coalesce(x.expected_start, x.created_at) at time zone 'Asia/Kolkata')::date as day from public.gate_visitors x
     where x.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, x.campus_id) and (p_campus_id is null or x.campus_id = p_campus_id)
       and (coalesce(x.expected_start, x.created_at) at time zone 'Asia/Kolkata')::date between v_from and v_to
  ), p as (
    select x.* from public.student_gate_passes x where x.tenant_id = p_tenant_id and private.campus_allows_user(p_tenant_id, p_actor_id, x.campus_id) and (p_campus_id is null or x.campus_id = p_campus_id)
       and (x.created_at at time zone 'Asia/Kolkata')::date between v_from and v_to
  )
  select jsonb_build_object('from', v_from, 'to', v_to,
    'totals', jsonb_build_object('visits', (select count(*) from g), 'arrived', (select count(*) from g where checked_in_at is not null), 'denied', (select count(*) from g where status = 'denied'),
      'cancelled', (select count(*) from g where status = 'cancelled'), 'walk_ins', (select count(*) from g where visit_kind = 'walk_in'), 'appointments', (select count(*) from g where expected_start is not null),
      'restricted', (select count(*) from g where restriction_flag is not null), 'on_campus_now', (select count(*) from g where status = 'checked_in')),
    'avg_stay_minutes', (select round(avg(extract(epoch from (checked_out_at - checked_in_at)) / 60)::numeric, 1) from g where checked_out_at is not null),
    'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', visit_kind, 'count', n) order by n desc) from (select visit_kind, count(*) as n from g group by 1) t), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'count', n) order by day) from (select day, count(*) as n from g group by 1) t), '[]'::jsonb),
    'peak_hours', coalesce((select jsonb_agg(jsonb_build_object('hour', h, 'count', n) order by h) from (select extract(hour from checked_in_at at time zone 'Asia/Kolkata')::integer as h, count(*) as n from g where checked_in_at is not null group by 1) t), '[]'::jsonb),
    'top_hosts', coalesce((select jsonb_agg(jsonb_build_object('host', name, 'count', n) order by n desc) from (select sp.full_name as name, count(*) as n from g join public.staff_profiles sp on sp.id = g.host_staff_id and sp.tenant_id = g.tenant_id group by 1 order by 2 desc limit 5) t), '[]'::jsonb),
    'pickups', jsonb_build_object('requested', (select count(*) from p), 'released', (select count(*) from p where status = 'exited'), 'denied', (select count(*) from p where status = 'denied'), 'cancelled', (select count(*) from p where status = 'cancelled')),
    'refused_attempts', (select count(*) from public.dpdp_audit_logs a where a.tenant_id = p_tenant_id and a.action in ('reception.pickup.refused', 'reception.visit.blocked') and (a.created_at at time zone 'Asia/Kolkata')::date between v_from and v_to
        and private.campus_allows_user(p_tenant_id, p_actor_id, nullif(a.metadata->>'campus_id', '')::uuid)))
  into v_out;
  return v_out;
end $$;

-- M25: a visit's supporting documents are links to documents the vault already holds; this module stores no file.
create function public.reception_doc_link_v1(p_tenant_id uuid, p_actor_id uuid, p_visit_id uuid, p_document_id uuid, p_doc_kind text, p_label text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); v public.gate_visitors%rowtype; v_id uuid;
begin
  select * into v from public.gate_visitors g where g.tenant_id = p_tenant_id and g.id = p_visit_id;
  if not found or not private.campus_allows_user(p_tenant_id, p_actor_id, v.campus_id) then raise exception 'visit not found' using errcode = 'P0404'; end if;
  if not exists (select 1 from public.documents d where d.tenant_id = p_tenant_id and d.id = p_document_id and d.status = 'active') then raise exception 'document not found' using errcode = 'P0404'; end if;
  begin
    insert into public.reception_visit_documents (tenant_id, campus_id, visit_id, doc_kind, label, document_ref, created_by)
    values (p_tenant_id, v.campus_id, v.id, p_doc_kind, btrim(coalesce(p_label, '')), 'm25:doc:' || p_document_id::text, p_actor_id) returning id into v_id;
  exception
    when unique_violation then raise exception 'this document is already attached' using errcode = 'P0409';
    when check_violation then raise exception 'invalid document details' using errcode = '22023';
  end;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.document_linked', 'gate_visitors', v.id, v.campus_id, jsonb_build_object('doc_kind', p_doc_kind));
  return jsonb_build_object('id', v_id, 'document_ref', 'm25:doc:' || p_document_id::text);
end $$;

create function public.reception_doc_remove_v1(p_tenant_id uuid, p_actor_id uuid, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_role text := private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal', 'admin_staff']); d public.reception_visit_documents%rowtype;
begin
  select * into d from public.reception_visit_documents x where x.tenant_id = p_tenant_id and x.id = p_id for update;
  if not found or d.removed_at is not null or not private.campus_allows_user(p_tenant_id, p_actor_id, d.campus_id) then raise exception 'document not found' using errcode = 'P0404'; end if;
  update public.reception_visit_documents set removed_at = now(), removed_by = p_actor_id where id = d.id;
  perform private.recv_audit(p_tenant_id, p_actor_id, v_role, 'reception.visit.document_removed', 'gate_visitors', d.visit_id, d.campus_id, '{}'::jsonb);
  return jsonb_build_object('id', d.id);
end $$;

create function public.reception_audit_list_v1(p_tenant_id uuid, p_actor_id uuid, p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := greatest(least(coalesce(nullif(p_filters->>'limit', '')::integer, 50), 200), 1); v_off integer := greatest(coalesce(nullif(p_filters->>'offset', '')::integer, 0), 0);
  v_action text := nullif(btrim(p_filters->>'action'), ''); v_from date := nullif(p_filters->>'from', '')::date; v_to date := nullif(p_filters->>'to', '')::date; v_total integer;
begin
  perform private.recv_require(p_tenant_id, p_actor_id, array['super_admin', 'principal']);
  select count(*) into v_total from public.dpdp_audit_logs a where a.tenant_id = p_tenant_id and a.action like 'reception.%' and (v_action is null or position(v_action in a.action) > 0)
     and (v_from is null or (a.created_at at time zone 'Asia/Kolkata')::date >= v_from) and (v_to is null or (a.created_at at time zone 'Asia/Kolkata')::date <= v_to)
     and private.campus_allows_user(p_tenant_id, p_actor_id, nullif(a.metadata->>'campus_id', '')::uuid);
  return jsonb_build_object('total', v_total, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'action', t.action, 'actor_role', t.actor_role, 'resource_type', t.resource_type, 'resource_id', t.resource_id,
      'campus_id', t.metadata->>'campus_id', 'detail', t.metadata - 'campus_id', 'at', t.created_at) order by t.created_at desc)
    from (select a.* from public.dpdp_audit_logs a where a.tenant_id = p_tenant_id and a.action like 'reception.%' and (v_action is null or position(v_action in a.action) > 0)
       and (v_from is null or (a.created_at at time zone 'Asia/Kolkata')::date >= v_from) and (v_to is null or (a.created_at at time zone 'Asia/Kolkata')::date <= v_to)
       and private.campus_allows_user(p_tenant_id, p_actor_id, nullif(a.metadata->>'campus_id', '')::uuid) order by a.created_at desc limit v_limit offset v_off) t), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- 8. Only the API (service role) may call these
-- ---------------------------------------------------------------------------
revoke all on function public.reception_hosts_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.reception_hosts_v1(uuid, uuid, text, uuid) to service_role;
revoke all on function public.reception_student_search_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_student_search_v1(uuid, uuid, text) to service_role;
revoke all on function public.reception_visit_create_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_visit_create_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_visit_checkin_v1(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_visit_checkin_v1(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_visit_decide_v1(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.reception_visit_decide_v1(uuid, uuid, uuid, text, text, text) to service_role;
revoke all on function public.reception_visit_checkout_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_visit_checkout_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_visit_cancel_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_visit_cancel_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.reception_visit_reschedule_v1(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.reception_visit_reschedule_v1(uuid, uuid, uuid, timestamptz, timestamptz) to service_role;
revoke all on function public.reception_visit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_visit_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_visit_get_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_visit_get_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_my_visitors_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_my_visitors_v1(uuid, uuid) to service_role;
revoke all on function public.reception_pass_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_pass_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_pass_verify_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_pass_verify_v1(uuid, uuid, text) to service_role;
revoke all on function public.reception_block_save_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_block_save_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_block_list_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_block_list_v1(uuid, uuid, text) to service_role;
revoke all on function public.reception_block_lift_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_block_lift_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.reception_pickup_candidates_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_pickup_candidates_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_pickup_request_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_pickup_request_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_pickup_decide_v1(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.reception_pickup_decide_v1(uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.reception_pickup_cancel_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_pickup_cancel_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_pickup_handover_v1(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.reception_pickup_handover_v1(uuid, uuid, uuid, text, boolean) to service_role;
revoke all on function public.reception_pickup_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_pickup_list_v1(uuid, uuid, jsonb) to service_role;
revoke all on function public.reception_dashboard_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_dashboard_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_emergency_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_emergency_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_emergency_mark_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reception_emergency_mark_v1(uuid, uuid, uuid, text) to service_role;
revoke all on function public.reception_analytics_v1(uuid, uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function public.reception_analytics_v1(uuid, uuid, date, date, uuid) to service_role;
revoke all on function public.reception_doc_link_v1(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.reception_doc_link_v1(uuid, uuid, uuid, uuid, text, text) to service_role;
revoke all on function public.reception_doc_remove_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reception_doc_remove_v1(uuid, uuid, uuid) to service_role;
revoke all on function public.reception_audit_list_v1(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reception_audit_list_v1(uuid, uuid, jsonb) to service_role;
