-- Module 28 / 1 — Multi-campus foundation (campuses inside ONE school).
--
-- The school (public.tenants) stays the ownership and isolation boundary. A campus is a branch of one school: it never
-- replaces the tenant, and no row here ever lets one school see another. Nothing in this migration changes an existing
-- table's data or an existing policy; it only ADDS.
--
-- Reused, not duplicated:
--   * tenant_memberships     = who is in the school and their base role (RBAC v2 designations stay as they are)
--   * membership_scopes      = what a membership is tied to. kind='campus' rows now carry the campus (ref_id) and an
--                              optional campus-specific designation. One new column, one guard trigger.
--
-- Scope semantics (private.campus_scope_state), least privilege first:
--   '*' row (ref_label)      -> school_wide : every campus of the school (explicit)
--   campus rows with ref_id  -> scoped      : only those campuses
--   only legacy label rows   -> unresolved  : NOTHING until an admin maps the label to a campus (fail closed)
--   no campus rows           -> school_wide, exactly as every membership behaves today, UNLESS the school switched on
--                               strict_scope, when it is 'none'
-- Parents and students are not campus-scoped staff: they get mode 'self_only' and are always allowed nothing here.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.campuses (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  code             text not null,
  name             text not null,
  status           text not null default 'draft',
  is_primary       boolean not null default false,
  address_line     text,
  city             text,
  state            text,
  pincode          text,
  timezone         text not null default 'Asia/Kolkata',
  student_capacity integer,
  opened_on        date,
  closed_on        date,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint campuses_code_shape check (code ~ '^[a-z0-9][a-z0-9_-]{1,29}$'),
  constraint campuses_name_len check (length(btrim(name)) between 2 and 120),
  constraint campuses_status check (status in ('draft', 'active', 'suspended', 'closed')),
  constraint campuses_capacity check (student_capacity is null or student_capacity between 1 and 100000),
  constraint campuses_pincode check (pincode is null or pincode ~ '^[0-9]{6}$'),
  constraint campuses_primary_is_open check (not is_primary or status in ('draft', 'active')),
  constraint campuses_closed_dates check (closed_on is null or opened_on is null or closed_on >= opened_on),
  constraint campuses_code_unique unique (tenant_id, code),
  constraint campuses_tenant_id_id unique (tenant_id, id)
);

-- authz-v2 (migration 061, applied earlier) already created a smaller public.campuses (is_main, status active/archived), so the
-- statement above did nothing. Widen it into the Module 28 shape; nothing of 061's data or foreign keys is lost.
do $campus_bridge$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'campuses' and column_name = 'is_main') then
    alter table public.campuses drop constraint if exists campuses_status_check, drop constraint if exists campuses_code_check, drop constraint if exists campuses_name_check;
    alter table public.campuses
      add column if not exists is_primary boolean not null default false,
      add column if not exists address_line text, add column if not exists city text, add column if not exists state text,
      add column if not exists pincode text, add column if not exists timezone text not null default 'Asia/Kolkata',
      add column if not exists student_capacity integer, add column if not exists opened_on date, add column if not exists closed_on date,
      add column if not exists created_by uuid, add column if not exists updated_at timestamptz not null default now();
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name='campuses' and column_name='is_main') then
      execute 'update public.campuses set is_primary = is_main';
      drop index if exists public.campuses_one_main;
      alter table public.campuses drop column is_main;
    end if;
    update public.campuses set status = 'closed' where status = 'archived';
    alter table public.campuses alter column status set default 'draft';
    alter table public.campuses
      add constraint campuses_code_shape check (code ~ '^[a-z0-9][a-z0-9_-]{1,29}$'),
      add constraint campuses_name_len check (length(btrim(name)) between 2 and 120),
      add constraint campuses_status check (status in ('draft', 'active', 'suspended', 'closed')),
      add constraint campuses_capacity check (student_capacity is null or student_capacity between 1 and 100000),
      add constraint campuses_pincode check (pincode is null or pincode ~ '^[0-9]{6}$'),
      add constraint campuses_primary_is_open check (not is_primary or status in ('draft', 'active')),
      add constraint campuses_closed_dates check (closed_on is null or opened_on is null or closed_on >= opened_on),
      add constraint campuses_code_unique unique (tenant_id, code);
  end if;
end
$campus_bridge$;
create unique index campuses_one_primary on public.campuses (tenant_id) where is_primary;
create index campuses_tenant_status_idx on public.campuses (tenant_id, status);

-- Maps the free-text campus_code values other modules already store (M10, M11, M12, M13, M15, M25...) to a campus.
-- '' (the legacy default) is resolved to the primary campus and needs no row.
create table public.campus_code_aliases (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  alias      text not null,
  campus_id  uuid not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint campus_code_aliases_shape check (alias = lower(btrim(alias)) and length(alias) between 1 and 60),
  constraint campus_code_aliases_unique unique (tenant_id, alias),
  foreign key (tenant_id, campus_id) references public.campuses (tenant_id, id) on delete cascade
);

create table public.tenant_campus_settings (
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  strict_scope boolean not null default false,
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  primary key (tenant_id)
);

-- Where a student studies. The student record itself (and every fee, mark and attendance row) stays owned by the school.
create table public.student_campus_placements (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  student_id uuid not null,
  campus_id  uuid not null,
  valid_from date not null,
  valid_to   date,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint student_campus_placements_range check (valid_to is null or valid_to >= valid_from),
  foreign key (tenant_id, student_id) references public.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, campus_id)  references public.campuses (tenant_id, id)
);
create unique index student_campus_placements_current on public.student_campus_placements (tenant_id, student_id) where valid_to is null;
create index student_campus_placements_campus_idx on public.student_campus_placements (tenant_id, campus_id) where valid_to is null;

-- Maker-checker for sensitive campus changes. The checker must be a different person, enforced by the table itself.
create table public.campus_change_requests (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  kind         text not null,
  target_key   text not null,
  payload      jsonb not null,
  reason       text,
  status       text not null default 'pending',
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  decided_by   uuid,
  decided_at   timestamptz,
  decision_note text,
  constraint campus_change_requests_kind check (kind in ('staff_reassign', 'student_transfer', 'campus_close', 'strict_scope')),
  constraint campus_change_requests_status check (status in ('pending', 'applied', 'rejected', 'cancelled')),
  constraint campus_change_requests_payload check (jsonb_typeof(payload) = 'object'),
  constraint campus_change_requests_reason_len check (reason is null or length(reason) <= 500),
  constraint campus_change_requests_four_eyes check (decided_by is null or decided_by <> requested_by),
  constraint campus_change_requests_decided check ((status = 'pending') = (decided_at is null) or status = 'cancelled')
);
create unique index campus_change_requests_one_pending on public.campus_change_requests (tenant_id, kind, target_key) where status = 'pending';
create index campus_change_requests_tenant_idx on public.campus_change_requests (tenant_id, status, requested_at desc);

-- Append-only history of campus and trust administration (campus rows carry a tenant, trust rows carry a trust).
create table public.multicampus_audit_events (
  id            bigint generated always as identity primary key,
  trust_id      uuid,
  tenant_id     uuid,
  actor_user_id uuid,
  action        text not null,
  resource_type text not null,
  resource_id   text,
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  constraint multicampus_audit_scope check (trust_id is not null or tenant_id is not null),
  constraint multicampus_audit_details check (jsonb_typeof(details) = 'object')
);
create index multicampus_audit_tenant_idx on public.multicampus_audit_events (tenant_id, created_at desc) where tenant_id is not null;
create index multicampus_audit_trust_idx on public.multicampus_audit_events (trust_id, created_at desc) where trust_id is not null;

create or replace function private.multicampus_audit_immutable() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'multicampus_audit_events is append-only' using errcode = '42501';
end $$;
revoke all on function private.multicampus_audit_immutable() from public, anon, authenticated;
create trigger multicampus_audit_no_update before update or delete on public.multicampus_audit_events
  for each row execute function private.multicampus_audit_immutable();
create trigger multicampus_audit_no_truncate before truncate on public.multicampus_audit_events
  for each statement execute function private.multicampus_audit_immutable();

-- ---------------------------------------------------------------------------
-- Row level security. Server-only except two read paths that obey campus scope.
-- ---------------------------------------------------------------------------
alter table public.campuses enable row level security;
alter table public.campuses force row level security;
revoke all on public.campuses from public, anon, authenticated, service_role;
grant select on public.campuses to authenticated;
grant select, insert, update, delete on public.campuses to service_role;

alter table public.campus_code_aliases enable row level security;
alter table public.campus_code_aliases force row level security;
revoke all on public.campus_code_aliases from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.campus_code_aliases to service_role;

alter table public.tenant_campus_settings enable row level security;
alter table public.tenant_campus_settings force row level security;
revoke all on public.tenant_campus_settings from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.tenant_campus_settings to service_role;

alter table public.student_campus_placements enable row level security;
alter table public.student_campus_placements force row level security;
revoke all on public.student_campus_placements from public, anon, authenticated, service_role;
grant select on public.student_campus_placements to authenticated;
grant select, insert, update, delete on public.student_campus_placements to service_role;

alter table public.campus_change_requests enable row level security;
alter table public.campus_change_requests force row level security;
revoke all on public.campus_change_requests from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.campus_change_requests to service_role;

alter table public.multicampus_audit_events enable row level security;
alter table public.multicampus_audit_events force row level security;
revoke all on public.multicampus_audit_events from public, anon, authenticated, service_role;
grant select, insert on public.multicampus_audit_events to service_role;

-- membership_scopes (migration 055): a campus-specific designation, and a guard on campus rows.
alter table public.membership_scopes add column if not exists designation text;
alter table public.membership_scopes add constraint membership_scopes_designation_shape
  check (designation is null or (kind = 'campus' and designation ~ '^[a-z][a-z_]{1,39}$'));

-- ---------------------------------------------------------------------------
-- Scope resolution (the reusable authorization primitive other modules call)
-- ---------------------------------------------------------------------------
create function private.campus_scope_state(p_tenant uuid, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m record; v_strict boolean; v_wild boolean; v_legacy boolean; v_ids uuid[]; v_susp uuid[]; v_des jsonb;
begin
  select m.id, m.role::text as role into v_m
    from public.tenant_memberships m where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active';
  if not found then return jsonb_build_object('mode', 'none', 'reason', 'no_active_membership', 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb); end if;
  if v_m.role in ('parent', 'student') then
    return jsonb_build_object('mode', 'self_only', 'role', v_m.role, 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb);
  end if;
  select coalesce(s.strict_scope, false) into v_strict from (select 1) x left join public.tenant_campus_settings s on s.tenant_id = p_tenant;
  select exists (select 1 from public.membership_scopes s where s.membership_id = v_m.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*') into v_wild;
  select coalesce(array_agg(c.id order by c.code), '{}'), coalesce(array_agg(c.id order by c.code) filter (where c.status = 'suspended'), '{}'),
           coalesce(jsonb_object_agg(c.id::text, s.designation) filter (where s.designation is not null), '{}'::jsonb)
    into v_ids, v_susp, v_des
    from public.membership_scopes s join public.campuses c on c.id = s.ref_id and c.tenant_id = s.tenant_id and c.status <> 'closed'
   where s.membership_id = v_m.id and s.kind = 'campus' and s.ref_id is not null;
  select exists (select 1 from public.membership_scopes s where s.membership_id = v_m.id and s.kind = 'campus' and s.ref_id is null and s.ref_label <> '*') into v_legacy;
  if v_wild then
    return jsonb_build_object('mode', 'school_wide', 'role', v_m.role, 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb);
  elsif cardinality(v_ids) > 0 then
    return jsonb_build_object('mode', 'scoped', 'role', v_m.role, 'campus_ids', to_jsonb(v_ids), 'suspended_ids', to_jsonb(v_susp), 'designations', v_des);
  elsif v_legacy then
    return jsonb_build_object('mode', 'unresolved', 'role', v_m.role, 'reason', 'legacy_campus_label_not_mapped', 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb);
  elsif v_strict then
    return jsonb_build_object('mode', 'none', 'role', v_m.role, 'reason', 'strict_scope_requires_explicit_campus', 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb);
  end if;
  return jsonb_build_object('mode', 'school_wide', 'role', v_m.role, 'campus_ids', '[]'::jsonb, 'suspended_ids', '[]'::jsonb);
end $$;
revoke all on function private.campus_scope_state(uuid, uuid) from public, anon, authenticated;
grant execute on function private.campus_scope_state(uuid, uuid) to service_role;

-- May this user act on this campus of this school? p_campus null = data with no campus (unattributed), school-wide only.
create function private.campus_allows_user(p_tenant uuid, p_user uuid, p_campus uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'mode' = 'school_wide' then
    return p_campus is null or exists (select 1 from public.campuses c where c.id = p_campus and c.tenant_id = p_tenant);
  elsif v->>'mode' = 'scoped' then
    return p_campus is not null and (v->'campus_ids') ? p_campus::text;
  end if;
  return false;
end $$;
revoke all on function private.campus_allows_user(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.campus_allows_user(uuid, uuid, uuid) to service_role;

-- For other modules' RLS policies: `using (private.is_tenant_member(tenant_id) and private.campus_scope_allows(tenant_id, campus_id))`.
create function private.campus_scope_allows(p_tenant uuid, p_campus uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.campus_allows_user(p_tenant, (select auth.uid()), p_campus);
$$;
revoke all on function private.campus_scope_allows(uuid, uuid) from public, anon;
grant execute on function private.campus_scope_allows(uuid, uuid) to authenticated, service_role;

-- School managers (principal, super_admin) who may administer a campus. p_campus null = school-level, needs school-wide scope.
create function private.mc_can_admin(p_tenant uuid, p_user uuid, p_campus uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user);
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal') then return false; end if;
  return private.campus_allows_user(p_tenant, p_user, p_campus) and (p_campus is not null or v->>'mode' = 'school_wide');
end $$;
revoke all on function private.mc_can_admin(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.mc_can_admin(uuid, uuid, uuid) to service_role;

create function private.mc_audit(p_trust uuid, p_tenant uuid, p_actor uuid, p_action text, p_type text, p_id text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.multicampus_audit_events (trust_id, tenant_id, actor_user_id, action, resource_type, resource_id, details)
  values (p_trust, p_tenant, p_actor, p_action, p_type, p_id, coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function private.mc_audit(uuid, uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function private.mc_audit(uuid, uuid, uuid, text, text, text, jsonb) to service_role;

-- Is this campus open (or, with p_active_only, active)? Takes a SHARE lock on the campus row for the rest of the transaction, so a
-- concurrent close (which needs the row exclusively and then re-checks staff and students) cannot slip between this check and the write.
create function private.mc_campus_open_locked(p_tenant uuid, p_campus uuid, p_active_only boolean) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_s text;
begin
  select c.status into v_s from public.campuses c where c.id = p_campus and c.tenant_id = p_tenant for share;
  if not found then return false; end if;
  return case when p_active_only then v_s = 'active' else v_s <> 'closed' end;
end $$;
revoke all on function private.mc_campus_open_locked(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function private.mc_campus_open_locked(uuid, uuid, boolean) to service_role;

-- Campus rows of membership_scopes: the target must be a live campus of the same school, '*' and campus rows never mix, and
-- all changes to one membership are serialised on its row so concurrent edits cannot leave a mixed state.
create function private.membership_scope_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'campus' then return new; end if;
  perform 1 from public.tenant_memberships m where m.id = new.membership_id and m.tenant_id = new.tenant_id for update;
  if new.ref_id is not null then
    if not private.mc_campus_open_locked(new.tenant_id, new.ref_id, false) then
      raise exception 'campus_not_found' using errcode = 'P0404';
    end if;
    if exists (select 1 from public.membership_scopes s where s.membership_id = new.membership_id and s.kind = 'campus' and s.id <> new.id and s.ref_id is null and s.ref_label = '*') then
      raise exception 'school_wide_scope_is_exclusive' using errcode = 'P0409';
    end if;
  elsif new.ref_label = '*' then
    if exists (select 1 from public.membership_scopes s where s.membership_id = new.membership_id and s.kind = 'campus' and s.id <> new.id and s.ref_id is not null) then
      raise exception 'school_wide_scope_is_exclusive' using errcode = 'P0409';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.membership_scope_guard() from public, anon, authenticated;
create trigger membership_scopes_campus_guard before insert or update on public.membership_scopes
  for each row execute function private.membership_scope_guard();

-- Read paths for signed-in staff, narrowed by campus scope (everything else is server-only).
create policy campuses_select_scoped on public.campuses
  for select to authenticated
  using (private.is_tenant_member(tenant_id) and private.campus_scope_allows(tenant_id, id));
create policy student_campus_placements_select_scoped on public.student_campus_placements
  for select to authenticated
  using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff','teacher','accountant']::public.membership_role[])
         and private.campus_scope_allows(tenant_id, campus_id));

-- ---------------------------------------------------------------------------
-- Campus lifecycle
-- ---------------------------------------------------------------------------
create function private.mc_make_primary(p_tenant uuid, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.campuses set is_primary = false, updated_at = now() where tenant_id = p_tenant and is_primary and id <> p_campus;
  update public.campuses set is_primary = true, updated_at = now() where tenant_id = p_tenant and id = p_campus;
end $$;
revoke all on function private.mc_make_primary(uuid, uuid) from public, anon, authenticated;
grant execute on function private.mc_make_primary(uuid, uuid) to service_role;

create function public.campus_create_v1(p_tenant uuid, p_actor uuid, p_code text, p_name text, p_attrs jsonb default '{}'::jsonb,
                                        p_make_primary boolean default false, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_first boolean; v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  if v_code !~ '^[a-z0-9][a-z0-9_-]{1,29}$' then raise exception 'invalid_campus_code' using errcode = '22023'; end if;
  v_first := not exists (select 1 from public.campuses where tenant_id = p_tenant and status <> 'closed');
  insert into public.campuses (tenant_id, code, name, status, address_line, city, state, pincode, timezone, student_capacity, created_by, created_at, updated_at)
  values (p_tenant, v_code, btrim(coalesce(p_name, '')), 'draft', p_attrs->>'address_line', p_attrs->>'city', p_attrs->>'state', p_attrs->>'pincode',
          coalesce(p_attrs->>'timezone', 'Asia/Kolkata'), nullif(p_attrs->>'student_capacity', '')::integer, p_actor, p_now, p_now)
  returning id into v_id;
  if v_first or p_make_primary then perform private.mc_make_primary(p_tenant, v_id); end if;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.created', 'campus', v_id::text, jsonb_build_object('code', v_code, 'primary', v_first or p_make_primary));
  perform public.emit_domain_event(p_tenant, 'campus.created', jsonb_build_object('campus_id', v_id, 'code', v_code, 'contract', '1.0.0'), 'campus:created:' || v_id::text);
  return v_id;
end $$;
revoke all on function public.campus_create_v1(uuid, uuid, text, text, jsonb, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_create_v1(uuid, uuid, text, text, jsonb, boolean, timestamptz) to service_role;

create function public.campus_update_v1(p_tenant uuid, p_actor uuid, p_campus uuid, p_attrs jsonb, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare v_c public.campuses;
begin
  if not private.mc_can_admin(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_c from public.campuses where id = p_campus and tenant_id = p_tenant for update;
  if not found then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
  if v_c.status = 'closed' then raise exception 'campus_closed' using errcode = 'P0409'; end if;
  update public.campuses set
    name = coalesce(nullif(btrim(p_attrs->>'name'), ''), name),
    address_line = case when p_attrs ? 'address_line' then p_attrs->>'address_line' else address_line end,
    city = case when p_attrs ? 'city' then p_attrs->>'city' else city end,
    state = case when p_attrs ? 'state' then p_attrs->>'state' else state end,
    pincode = case when p_attrs ? 'pincode' then p_attrs->>'pincode' else pincode end,
    timezone = coalesce(p_attrs->>'timezone', timezone),
    student_capacity = case when p_attrs ? 'student_capacity' then nullif(p_attrs->>'student_capacity', '')::integer else student_capacity end,
    updated_at = p_now
  where id = p_campus;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.updated', 'campus', p_campus::text, jsonb_build_object('fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p_attrs) k)));
end $$;
revoke all on function public.campus_update_v1(uuid, uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_update_v1(uuid, uuid, uuid, jsonb, timestamptz) to service_role;

-- draft -> active, active <-> suspended, draft -> closed. Closing a campus that ever ran needs a maker-checker request.
create function public.campus_set_status_v1(p_tenant uuid, p_actor uuid, p_campus uuid, p_to text, p_reason text default null, p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare v_c public.campuses;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  select * into v_c from public.campuses where id = p_campus and tenant_id = p_tenant for update;
  if not found then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
  if not ((v_c.status = 'draft' and p_to in ('active', 'closed')) or (v_c.status = 'active' and p_to = 'suspended') or (v_c.status = 'suspended' and p_to = 'active')) then
    raise exception 'invalid_campus_transition' using errcode = 'P0409', detail = v_c.status || '->' || coalesce(p_to, 'null');
  end if;
  if p_to = 'suspended' and v_c.is_primary then raise exception 'primary_campus_cannot_be_suspended' using errcode = 'P0409'; end if;
  if p_to = 'closed' and v_c.is_primary then raise exception 'primary_campus_cannot_be_closed' using errcode = 'P0409'; end if;
  update public.campuses set status = p_to, updated_at = p_now,
         opened_on = case when p_to = 'active' and opened_on is null then p_now::date else opened_on end,
         closed_on = case when p_to = 'closed' then p_now::date else closed_on end
   where id = p_campus;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.status_changed', 'campus', p_campus::text, jsonb_build_object('from', v_c.status, 'to', p_to, 'reason', p_reason));
  perform public.emit_domain_event(p_tenant, 'campus.status_changed', jsonb_build_object('campus_id', p_campus, 'from', v_c.status, 'to', p_to, 'contract', '1.0.0'),
                                   'campus:status:' || gen_random_uuid()::text);
end $$;
revoke all on function public.campus_set_status_v1(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_set_status_v1(uuid, uuid, uuid, text, text, timestamptz) to service_role;

create function public.campus_set_primary_v1(p_tenant uuid, p_actor uuid, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_c public.campuses;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  select * into v_c from public.campuses where id = p_campus and tenant_id = p_tenant for update;
  if not found then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
  if v_c.status not in ('draft', 'active') then raise exception 'campus_not_open' using errcode = 'P0409'; end if;
  perform private.mc_make_primary(p_tenant, p_campus);
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.primary_changed', 'campus', p_campus::text, '{}'::jsonb);
end $$;
revoke all on function public.campus_set_primary_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_set_primary_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Legacy campus_code compatibility
-- ---------------------------------------------------------------------------
create function public.campus_alias_set_v1(p_tenant uuid, p_actor uuid, p_alias text, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_a text := lower(btrim(coalesce(p_alias, '')));
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_a = '' then raise exception 'empty_alias_is_the_primary_campus' using errcode = '22023'; end if;
  if not exists (select 1 from public.campuses where id = p_campus and tenant_id = p_tenant and status <> 'closed') then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
  insert into public.campus_code_aliases (tenant_id, alias, campus_id, created_by) values (p_tenant, v_a, p_campus, p_actor)
  on conflict (tenant_id, alias) do update set campus_id = excluded.campus_id, created_by = excluded.created_by;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.alias_set', 'campus', p_campus::text, jsonb_build_object('alias', v_a));
end $$;
revoke all on function public.campus_alias_set_v1(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.campus_alias_set_v1(uuid, uuid, text, uuid) to service_role;

-- A legacy free-text campus_code (as M10-M13, M15 and M25 store) -> campus id. Never guesses: unknown text returns null.
create function public.campus_resolve_code_v1(p_tenant uuid, p_code text) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.id from public.campuses c where c.tenant_id = p_tenant and c.status <> 'closed' and c.code = lower(btrim(coalesce(p_code, '')))),
    (select a.campus_id from public.campus_code_aliases a where a.tenant_id = p_tenant and a.alias = lower(btrim(coalesce(p_code, '')))),
    (select c.id from public.campuses c where c.tenant_id = p_tenant and c.is_primary and btrim(coalesce(p_code, '')) = '')
  );
$$;
revoke all on function public.campus_resolve_code_v1(uuid, text) from public, anon, authenticated;
grant execute on function public.campus_resolve_code_v1(uuid, text) to service_role;

-- Every public table that has BOTH tenant_id and campus_code, whatever modules are installed: which codes are used and which still
-- do not resolve. Read-only; this is the migration worklist for the central integration phase.
create function public.campus_legacy_code_audit_v1(p_tenant uuid)
returns table (table_name text, campus_code text, row_count bigint, campus_id uuid, resolved boolean)
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select c.table_name::text as t from information_schema.columns c
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'campus_code'
       and exists (select 1 from information_schema.columns x where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'tenant_id')
     order by 1
  loop
    return query execute format(
      'select %L::text, d.campus_code::text, d.n, public.campus_resolve_code_v1($1, d.campus_code::text), public.campus_resolve_code_v1($1, d.campus_code::text) is not null
         from (select campus_code, count(*) as n from public.%I where tenant_id = $1 group by campus_code) d', r.t, r.t) using p_tenant;
  end loop;
end $$;
revoke all on function public.campus_legacy_code_audit_v1(uuid) from public, anon, authenticated;
grant execute on function public.campus_legacy_code_audit_v1(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Campus-level role assignments (membership_scopes)
-- ---------------------------------------------------------------------------
create function public.campus_access_v1(p_tenant uuid, p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select private.campus_scope_state(p_tenant, p_user);
$$;
revoke all on function public.campus_access_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_access_v1(uuid, uuid) to service_role;

-- p_campus null = the explicit school-wide marker. Replaces the membership's previous campus rows of the other shape.
create function public.campus_scope_set_v1(p_tenant uuid, p_actor uuid, p_membership uuid, p_campus uuid, p_designation text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m record; v_id uuid;
begin
  select m.id, m.user_id, m.role::text as role, m.status::text as status into v_m from public.tenant_memberships m where m.id = p_membership and m.tenant_id = p_tenant for update;
  if not found then raise exception 'membership_not_found' using errcode = 'P0404'; end if;
  if not private.mc_can_admin(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_m.user_id = p_actor then raise exception 'cannot_change_own_scope' using errcode = '42501'; end if;
  if v_m.status <> 'active' then raise exception 'membership_not_active' using errcode = 'P0409'; end if;
  if v_m.role in ('parent', 'student') then raise exception 'campus_scope_is_for_staff' using errcode = '22023'; end if;
  if p_campus is null then
    if p_designation is not null then raise exception 'designation_needs_a_campus' using errcode = '22023'; end if;
    delete from public.membership_scopes where membership_id = p_membership and kind = 'campus' and ref_id is not null;
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label, created_by) values (p_tenant, p_membership, 'campus', null, '*', p_actor)
    on conflict (membership_id, kind, (coalesce(ref_id::text, ref_label))) do update set created_by = excluded.created_by returning id into v_id;
  else
    delete from public.membership_scopes where membership_id = p_membership and kind = 'campus' and ref_id is null and ref_label = '*';
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, designation, created_by) values (p_tenant, p_membership, 'campus', p_campus, p_designation, p_actor)
    on conflict (membership_id, kind, (coalesce(ref_id::text, ref_label))) do update set designation = excluded.designation, created_by = excluded.created_by returning id into v_id;
  end if;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.scope_set', 'membership', p_membership::text, jsonb_build_object('campus_id', p_campus, 'school_wide', p_campus is null, 'designation', p_designation));
  return v_id;
end $$;
revoke all on function public.campus_scope_set_v1(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.campus_scope_set_v1(uuid, uuid, uuid, uuid, text) to service_role;

-- Removing the LAST campus row of a membership would turn "this campus only" into "whole school" unless the school is strict.
create function public.campus_scope_clear_v1(p_tenant uuid, p_actor uuid, p_membership uuid, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_m record; v_left integer; v_strict boolean; v_n integer;
begin
  select m.id, m.user_id into v_m from public.tenant_memberships m where m.id = p_membership and m.tenant_id = p_tenant for update;
  if not found then raise exception 'membership_not_found' using errcode = 'P0404'; end if;
  if not private.mc_can_admin(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_m.user_id = p_actor then raise exception 'cannot_change_own_scope' using errcode = '42501'; end if;
  select coalesce(strict_scope, false) into v_strict from (select 1) x left join public.tenant_campus_settings s on s.tenant_id = p_tenant;
  select count(*) into v_left from public.membership_scopes where membership_id = p_membership and kind = 'campus'
     and not (p_campus is not null and ref_id = p_campus) and not (p_campus is null and ref_id is null and ref_label = '*');
  if v_left = 0 and not v_strict and p_campus is not null then
    raise exception 'last_campus_scope_would_widen_access' using errcode = 'P0409';
  end if;
  delete from public.membership_scopes where membership_id = p_membership and kind = 'campus'
     and ((p_campus is not null and ref_id = p_campus) or (p_campus is null and ref_id is null and ref_label = '*'));
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform private.mc_audit(null, p_tenant, p_actor, 'campus.scope_cleared', 'membership', p_membership::text, jsonb_build_object('campus_id', p_campus, 'school_wide', p_campus is null));
  end if;
end $$;
revoke all on function public.campus_scope_clear_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_scope_clear_v1(uuid, uuid, uuid, uuid) to service_role;

-- Turns a legacy free-text campus scope row (kind='campus', label only) into a real campus scope.
create function public.campus_scope_map_legacy_v1(p_tenant uuid, p_actor uuid, p_scope uuid, p_campus uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_s public.membership_scopes;
begin
  select * into v_s from public.membership_scopes where id = p_scope and tenant_id = p_tenant and kind = 'campus' and ref_id is null and ref_label <> '*';
  if not found then raise exception 'scope_not_found' using errcode = 'P0404'; end if;
  perform public.campus_scope_set_v1(p_tenant, p_actor, v_s.membership_id, p_campus, v_s.designation);
  delete from public.membership_scopes where id = p_scope;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.legacy_scope_mapped', 'membership_scope', p_scope::text, jsonb_build_object('label', v_s.ref_label, 'campus_id', p_campus));
end $$;
revoke all on function public.campus_scope_map_legacy_v1(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_scope_map_legacy_v1(uuid, uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Student placement and maker-checker change requests
-- ---------------------------------------------------------------------------
create function public.student_placement_assign_v1(p_tenant uuid, p_actor uuid, p_student uuid, p_campus uuid, p_effective date default current_date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_role text := private.campus_scope_state(p_tenant, p_actor)->>'role';
begin
  if v_role is null or v_role not in ('super_admin', 'principal', 'admin_staff') or not private.campus_allows_user(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mc-placement:' || p_tenant::text || ':' || p_student::text, 28));
  if not exists (select 1 from public.students where id = p_student and tenant_id = p_tenant and status = 'active') then raise exception 'student_not_found' using errcode = 'P0404'; end if;
  if not private.mc_campus_open_locked(p_tenant, p_campus, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
  if exists (select 1 from public.student_campus_placements where tenant_id = p_tenant and student_id = p_student and valid_to is null) then raise exception 'student_already_placed_use_transfer' using errcode = 'P0409'; end if;
  insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from, created_by) values (p_tenant, p_student, p_campus, p_effective, p_actor) returning id into v_id;
  perform private.mc_audit(null, p_tenant, p_actor, 'student.campus_placed', 'student', p_student::text, jsonb_build_object('campus_id', p_campus, 'valid_from', p_effective));
  return v_id;
end $$;
revoke all on function public.student_placement_assign_v1(uuid, uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.student_placement_assign_v1(uuid, uuid, uuid, uuid, date) to service_role;

create function public.campus_request_v1(p_tenant uuid, p_actor uuid, p_kind text, p_payload jsonb, p_reason text default null, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_key text; v_id uuid; v_from uuid; v_to uuid; v_cur uuid; v_role text := private.campus_scope_state(p_tenant, p_actor)->>'role';
begin
  if p_kind = 'staff_reassign' then
    v_from := (p_payload->>'from_campus_id')::uuid; v_to := (p_payload->>'to_campus_id')::uuid;
    if v_from is null or v_to is null or v_from = v_to or (p_payload->>'membership_id') is null then raise exception 'invalid_request_payload' using errcode = '22023'; end if;
    if not (private.mc_can_admin(p_tenant, p_actor, v_from) and private.mc_can_admin(p_tenant, p_actor, v_to)) then raise exception 'forbidden' using errcode = '42501'; end if;
    v_key := (p_payload->>'membership_id') || ':' || v_from::text || ':' || v_to::text;
  elsif p_kind = 'student_transfer' then
    v_to := (p_payload->>'to_campus_id')::uuid;
    if v_to is null or (p_payload->>'student_id') is null then raise exception 'invalid_request_payload' using errcode = '22023'; end if;
    select campus_id into v_cur from public.student_campus_placements where tenant_id = p_tenant and student_id = (p_payload->>'student_id')::uuid and valid_to is null;
    if v_cur is null then raise exception 'student_not_placed' using errcode = 'P0409'; end if;
    if v_cur = v_to then raise exception 'already_at_campus' using errcode = 'P0409'; end if;
    if v_role is null or v_role not in ('super_admin', 'principal', 'admin_staff') or not (private.campus_allows_user(p_tenant, p_actor, v_cur) and private.campus_allows_user(p_tenant, p_actor, v_to)) then raise exception 'forbidden' using errcode = '42501'; end if;
    v_key := p_payload->>'student_id';
  elsif p_kind = 'campus_close' then
    if (p_payload->>'campus_id') is null or not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
    v_key := p_payload->>'campus_id';
  elsif p_kind = 'strict_scope' then
    if (p_payload->>'enabled') is null or not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
    v_key := 'strict_scope';
  else
    raise exception 'invalid_request_kind' using errcode = '22023';
  end if;
  insert into public.campus_change_requests (tenant_id, kind, target_key, payload, reason, requested_by, requested_at, expires_at)
  values (p_tenant, p_kind, v_key, p_payload, p_reason, p_actor, p_now, p_now + interval '14 days') returning id into v_id;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_created', 'campus_change_request', v_id::text, jsonb_build_object('kind', p_kind, 'target', v_key));
  return v_id;
end $$;
revoke all on function public.campus_request_v1(uuid, uuid, text, jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_request_v1(uuid, uuid, text, jsonb, text, timestamptz) to service_role;

create function public.campus_request_cancel_v1(p_tenant uuid, p_actor uuid, p_request uuid, p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare v_r public.campus_change_requests;
begin
  select * into v_r from public.campus_change_requests where id = p_request and tenant_id = p_tenant for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0404'; end if;
  if v_r.requested_by <> p_actor then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_r.status <> 'pending' then raise exception 'request_not_pending' using errcode = 'P0409'; end if;
  update public.campus_change_requests set status = 'cancelled', decided_at = p_now where id = p_request;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_cancelled', 'campus_change_request', p_request::text, '{}'::jsonb);
end $$;
revoke all on function public.campus_request_cancel_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_request_cancel_v1(uuid, uuid, uuid, timestamptz) to service_role;

-- Approve (and apply, in the same transaction) or reject. Needs a school-wide principal who is not the requester.
create function public.campus_request_decide_v1(p_tenant uuid, p_actor uuid, p_request uuid, p_approve boolean, p_note text default null, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_r public.campus_change_requests; v_p jsonb; v_mem record; v_cur record; v_c public.campuses; v_n integer; v_eff date; v_from uuid; v_to uuid;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_r from public.campus_change_requests where id = p_request and tenant_id = p_tenant for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0404'; end if;
  if v_r.status <> 'pending' then raise exception 'request_not_pending' using errcode = 'P0409'; end if;
  if v_r.requested_by = p_actor then raise exception 'four_eyes_required' using errcode = '42501'; end if;
  if not p_approve then
    update public.campus_change_requests set status = 'rejected', decided_by = p_actor, decided_at = p_now, decision_note = p_note where id = p_request;
    perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_rejected', 'campus_change_request', p_request::text, jsonb_build_object('kind', v_r.kind, 'note', p_note));
    return jsonb_build_object('status', 'rejected');
  end if;
  if p_now > v_r.expires_at then raise exception 'request_expired' using errcode = 'P0410'; end if;
  v_p := v_r.payload;
  perform pg_advisory_xact_lock(hashtextextended('mc-campus:' || p_tenant::text, 28));
  if v_r.kind = 'staff_reassign' then
    v_from := (v_p->>'from_campus_id')::uuid; v_to := (v_p->>'to_campus_id')::uuid;
    select m.id, m.status::text as status, m.role::text as role into v_mem from public.tenant_memberships m where m.id = (v_p->>'membership_id')::uuid and m.tenant_id = p_tenant for update;
    if not found or v_mem.status <> 'active' then raise exception 'membership_not_active' using errcode = 'P0409'; end if;
    if not private.mc_campus_open_locked(p_tenant, v_to, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
    delete from public.membership_scopes where membership_id = v_mem.id and kind = 'campus' and ref_id = v_from returning designation into v_cur;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'staff_not_scoped_to_source_campus' using errcode = 'P0409'; end if;
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, designation, created_by) values (p_tenant, v_mem.id, 'campus', v_to, v_cur.designation, p_actor)
    on conflict (membership_id, kind, (coalesce(ref_id::text, ref_label))) do nothing;
    perform public.emit_domain_event(p_tenant, 'campus.staff_reassigned', jsonb_build_object('membership_id', v_mem.id, 'from_campus_id', v_from, 'to_campus_id', v_to, 'contract', '1.0.0'), 'campus:staff:' || p_request::text);
  elsif v_r.kind = 'student_transfer' then
    v_to := (v_p->>'to_campus_id')::uuid; v_eff := coalesce((v_p->>'effective_on')::date, p_now::date);
    select * into v_cur from public.student_campus_placements where tenant_id = p_tenant and student_id = (v_p->>'student_id')::uuid and valid_to is null for update;
    if not found then raise exception 'student_not_placed' using errcode = 'P0409'; end if;
    if not private.mc_campus_open_locked(p_tenant, v_to, true) then raise exception 'campus_not_active' using errcode = 'P0409'; end if;
    if v_eff < v_cur.valid_from then raise exception 'effective_date_before_current_placement' using errcode = '22023'; end if;
    update public.student_campus_placements set valid_to = v_eff where id = v_cur.id;
    insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from, created_by) values (p_tenant, v_cur.student_id, v_to, v_eff, p_actor);
    perform public.emit_domain_event(p_tenant, 'campus.student_transferred', jsonb_build_object('student_id', v_cur.student_id, 'from_campus_id', v_cur.campus_id, 'to_campus_id', v_to, 'effective_on', v_eff, 'contract', '1.0.0'), 'campus:student:' || p_request::text);
  elsif v_r.kind = 'campus_close' then
    select * into v_c from public.campuses where id = (v_p->>'campus_id')::uuid and tenant_id = p_tenant for update;
    if not found then raise exception 'campus_not_found' using errcode = 'P0404'; end if;
    if v_c.is_primary then raise exception 'primary_campus_cannot_be_closed' using errcode = 'P0409'; end if;
    if v_c.status = 'closed' then raise exception 'campus_closed' using errcode = 'P0409'; end if;
    if exists (select 1 from public.student_campus_placements where tenant_id = p_tenant and campus_id = v_c.id and valid_to is null) then raise exception 'campus_still_has_students' using errcode = 'P0409'; end if;
    if exists (select 1 from public.membership_scopes where tenant_id = p_tenant and kind = 'campus' and ref_id = v_c.id) then raise exception 'campus_still_has_staff' using errcode = 'P0409'; end if;
    update public.campuses set status = 'closed', closed_on = p_now::date, updated_at = p_now where id = v_c.id;
    perform public.emit_domain_event(p_tenant, 'campus.status_changed', jsonb_build_object('campus_id', v_c.id, 'from', v_c.status, 'to', 'closed', 'contract', '1.0.0'), 'campus:closed:' || v_c.id::text);
  elsif v_r.kind = 'strict_scope' then
    if (v_p->>'enabled')::boolean and not exists (
         select 1 from public.tenant_memberships m join public.membership_scopes s on s.membership_id = m.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*'
          where m.tenant_id = p_tenant and m.status = 'active' and m.role in ('principal', 'super_admin')) then
      raise exception 'strict_scope_would_lock_everyone_out' using errcode = 'P0409';
    end if;
    insert into public.tenant_campus_settings (tenant_id, strict_scope, updated_by, updated_at) values (p_tenant, (v_p->>'enabled')::boolean, p_actor, p_now)
    on conflict (tenant_id) do update set strict_scope = excluded.strict_scope, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;
  update public.campus_change_requests set status = 'applied', decided_by = p_actor, decided_at = p_now, decision_note = p_note where id = p_request;
  perform private.mc_audit(null, p_tenant, p_actor, 'campus.request_applied', 'campus_change_request', p_request::text, jsonb_build_object('kind', v_r.kind, 'requested_by', v_r.requested_by, 'payload', v_p));
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.campus_request_decide_v1(uuid, uuid, uuid, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_request_decide_v1(uuid, uuid, uuid, boolean, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Read APIs (already narrowed to what the caller may see)
-- ---------------------------------------------------------------------------
create function public.campus_list_v1(p_tenant uuid, p_user uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[];
begin
  if v->>'role' is null or v->>'role' in ('parent', 'student') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'status', c.status, 'is_primary', c.is_primary, 'city', c.city, 'state', c.state,
            'student_capacity', c.student_capacity, 'opened_on', c.opened_on, 'closed_on', c.closed_on) order by c.is_primary desc, c.code), '[]'::jsonb)
            from public.campuses c where c.tenant_id = p_tenant and (v_ids is null or c.id = any (v_ids)));
end $$;
revoke all on function public.campus_list_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_list_v1(uuid, uuid) to service_role;

-- Who is tied to which campus (managers only; a campus principal sees their own campuses).
create function public.campus_scopes_list_v1(p_tenant uuid, p_actor uuid, p_campus uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor); v_ids uuid[];
begin
  if not private.mc_can_admin(p_tenant, p_actor, p_campus) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('scope_id', s.id, 'membership_id', s.membership_id, 'user_id', m.user_id, 'role', m.role::text, 'status', m.status::text,
            'campus_id', s.ref_id, 'label', s.ref_label, 'school_wide', s.ref_id is null and s.ref_label = '*', 'legacy_unmapped', s.ref_id is null and s.ref_label <> '*', 'designation', s.designation)
            order by m.user_id), '[]'::jsonb)
            from public.membership_scopes s join public.tenant_memberships m on m.id = s.membership_id
           where s.tenant_id = p_tenant and s.kind = 'campus'
             and (p_campus is null or s.ref_id = p_campus)
             and (v_ids is null or s.ref_id = any (v_ids)));
end $$;
revoke all on function public.campus_scopes_list_v1(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.campus_scopes_list_v1(uuid, uuid, uuid) to service_role;

create function public.campus_requests_list_v1(p_tenant uuid, p_actor uuid, p_status text default 'pending') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_actor); v_wide boolean;
begin
  if v->>'role' is null or v->>'role' in ('parent', 'student', 'teacher') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_wide := private.mc_can_admin(p_tenant, p_actor, null);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'payload', r.payload, 'reason', r.reason, 'status', r.status, 'requested_by', r.requested_by,
            'requested_at', r.requested_at, 'expires_at', r.expires_at, 'decided_by', r.decided_by, 'decided_at', r.decided_at) order by r.requested_at desc), '[]'::jsonb)
            from (select * from public.campus_change_requests where tenant_id = p_tenant and (p_status is null or status = p_status) and (v_wide or requested_by = p_actor)
                   order by requested_at desc limit 200) r);
end $$;
revoke all on function public.campus_requests_list_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.campus_requests_list_v1(uuid, uuid, text) to service_role;

create function public.campus_audit_list_v1(p_tenant uuid, p_actor uuid, p_limit integer default 100) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'action', e.action, 'resource_type', e.resource_type, 'resource_id', e.resource_id, 'actor_user_id', e.actor_user_id, 'details', e.details, 'created_at', e.created_at) order by e.id desc), '[]'::jsonb)
            from (select * from public.multicampus_audit_events where tenant_id = p_tenant order by id desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) e);
end $$;
revoke all on function public.campus_audit_list_v1(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.campus_audit_list_v1(uuid, uuid, integer) to service_role;
