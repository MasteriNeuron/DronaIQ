-- Module 28 / 2 — Trust (group) hierarchy, explicit school grants, and privacy-safe group reporting.
--
-- A trust sits ABOVE schools and owns nothing of theirs. Being a trust member grants no data access at all. A trust member
-- sees a school's figures only through a grant that the SCHOOL's own principal created, scoped to a level (school or campus
-- summary), optionally to chosen campuses, and always with an expiry. Reports are aggregates computed inside the database:
-- no student, guardian or staff identity ever leaves a school through this layer, and small groups are suppressed.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.trusts (
  id                      uuid primary key default gen_random_uuid(),
  slug                    text not null,
  name                    text not null,
  status                  text not null default 'active',
  min_cell_size           integer not null default 10,
  peer_benchmark_visible  boolean not null default false,
  created_by              uuid,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint trusts_slug_shape check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  constraint trusts_name_len check (length(btrim(name)) between 2 and 160),
  constraint trusts_status check (status in ('active', 'suspended', 'closed')),
  constraint trusts_min_cell check (min_cell_size between 5 and 1000),
  constraint trusts_slug_unique unique (slug)
);

create table public.trust_memberships (
  id         uuid primary key default gen_random_uuid(),
  trust_id   uuid not null references public.trusts(id) on delete cascade,
  user_id    uuid not null,
  role       text not null,
  status     text not null default 'active',
  granted_by uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint trust_memberships_role check (role in ('trust_owner', 'trust_admin', 'trust_analyst')),
  constraint trust_memberships_status check (status in ('active', 'suspended', 'revoked')),
  constraint trust_memberships_unique unique (trust_id, user_id),
  constraint trust_memberships_id_trust unique (id, trust_id)
);
create index trust_memberships_user_idx on public.trust_memberships (user_id, status);

-- A school belongs to at most one trust (or one open proposal) at a time. Linking needs both sides.
create table public.trust_schools (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  trust_id    uuid not null references public.trusts(id) on delete cascade,
  status      text not null default 'proposed',
  proposed_by uuid not null,
  proposed_at timestamptz not null default now(),
  decided_by  uuid,
  decided_at  timestamptz,
  unlinked_by uuid,
  unlinked_at timestamptz,
  constraint trust_schools_status check (status in ('proposed', 'active', 'rejected', 'unlinked')),
  constraint trust_schools_four_eyes check (decided_by is null or decided_by <> proposed_by),
  constraint trust_schools_active_needs_decision check (status <> 'active' or decided_by is not null)
);
create unique index trust_schools_one_open on public.trust_schools (tenant_id) where status in ('proposed', 'active');
create index trust_schools_trust_idx on public.trust_schools (trust_id, status);

-- The school's explicit authorisation of one trust member to read its summary figures.
create table public.trust_access_grants (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  trust_id            uuid not null,
  trust_membership_id uuid not null,
  level               text not null,
  campus_ids          uuid[],
  status              text not null default 'active',
  granted_by          uuid not null,
  created_at          timestamptz not null default now(),
  expires_at          timestamptz not null,
  revoked_by          uuid,
  revoked_at          timestamptz,
  constraint trust_access_grants_level check (level in ('school_summary', 'campus_summary')),
  constraint trust_access_grants_status check (status in ('active', 'revoked')),
  constraint trust_access_grants_expiry check (expires_at > created_at and expires_at <= created_at + interval '366 days'),
  constraint trust_access_grants_campus_list check (campus_ids is null or cardinality(campus_ids) between 1 and 200),
  foreign key (trust_membership_id, trust_id) references public.trust_memberships (id, trust_id) on delete cascade
);
create unique index trust_access_grants_one_active on public.trust_access_grants (tenant_id, trust_membership_id) where status = 'active';
create index trust_access_grants_trust_idx on public.trust_access_grants (trust_id, status);

-- Maker-checker for the trust's own sensitive changes: owners and the privacy policy.
create table public.trust_change_requests (
  id            uuid primary key default gen_random_uuid(),
  trust_id      uuid not null references public.trusts(id) on delete cascade,
  kind          text not null,
  target_key    text not null,
  payload       jsonb not null,
  status        text not null default 'pending',
  requested_by  uuid not null,
  requested_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  decided_by    uuid,
  decided_at    timestamptz,
  constraint trust_change_requests_kind check (kind in ('owner_add', 'owner_remove', 'privacy_policy')),
  constraint trust_change_requests_status check (status in ('pending', 'applied', 'rejected', 'cancelled')),
  constraint trust_change_requests_payload check (jsonb_typeof(payload) = 'object'),
  constraint trust_change_requests_four_eyes check (decided_by is null or decided_by <> requested_by)
);
create unique index trust_change_requests_one_pending on public.trust_change_requests (trust_id, kind, target_key) where status = 'pending';

alter table public.trusts enable row level security;
alter table public.trusts force row level security;
revoke all on public.trusts from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.trusts to service_role;

alter table public.trust_memberships enable row level security;
alter table public.trust_memberships force row level security;
revoke all on public.trust_memberships from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.trust_memberships to service_role;

alter table public.trust_schools enable row level security;
alter table public.trust_schools force row level security;
revoke all on public.trust_schools from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.trust_schools to service_role;

alter table public.trust_access_grants enable row level security;
alter table public.trust_access_grants force row level security;
revoke all on public.trust_access_grants from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.trust_access_grants to service_role;

alter table public.trust_change_requests enable row level security;
alter table public.trust_change_requests force row level security;
revoke all on public.trust_change_requests from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.trust_change_requests to service_role;

-- ---------------------------------------------------------------------------
-- Trust administration
-- ---------------------------------------------------------------------------
create function private.trust_role(p_trust uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role from public.trust_memberships m join public.trusts t on t.id = m.trust_id
   where m.trust_id = p_trust and m.user_id = p_user and m.status = 'active' and t.status = 'active';
$$;
revoke all on function private.trust_role(uuid, uuid) from public, anon, authenticated;
grant execute on function private.trust_role(uuid, uuid) to service_role;

create function public.trust_create_v1(p_actor uuid, p_slug text, p_name text, p_owners uuid[], p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_o uuid;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_owners is null or cardinality(p_owners) < 1 then raise exception 'a_trust_needs_an_owner' using errcode = '22023'; end if;
  insert into public.trusts (slug, name, created_by, created_at, updated_at) values (lower(btrim(p_slug)), btrim(p_name), p_actor, p_now, p_now) returning id into v_id;
  foreach v_o in array p_owners loop
    insert into public.trust_memberships (trust_id, user_id, role, granted_by, created_at) values (v_id, v_o, 'trust_owner', p_actor, p_now) on conflict (trust_id, user_id) do nothing;
  end loop;
  perform private.mc_audit(v_id, null, p_actor, 'trust.created', 'trust', v_id::text, jsonb_build_object('slug', lower(btrim(p_slug)), 'owners', cardinality(p_owners)));
  return v_id;
end $$;
revoke all on function public.trust_create_v1(uuid, text, text, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.trust_create_v1(uuid, text, text, uuid[], timestamptz) to service_role;

-- Platform support can add a further owner directly (so a one-owner trust can reach four eyes). Audited.
create function public.trust_platform_add_owner_v1(p_actor uuid, p_trust uuid, p_user uuid, p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.trusts where id = p_trust) then raise exception 'trust_not_found' using errcode = 'P0404'; end if;
  insert into public.trust_memberships (trust_id, user_id, role, status, granted_by, created_at) values (p_trust, p_user, 'trust_owner', 'active', p_actor, p_now)
  on conflict (trust_id, user_id) do update set role = 'trust_owner', status = 'active', revoked_at = null;
  perform private.mc_audit(p_trust, null, p_actor, 'trust.owner_added_by_platform', 'trust_member', p_user::text, '{}'::jsonb);
end $$;
revoke all on function public.trust_platform_add_owner_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_platform_add_owner_v1(uuid, uuid, uuid, timestamptz) to service_role;

-- Admins and analysts are managed by an owner directly. Owners only through a request.
create function public.trust_member_set_v1(p_trust uuid, p_actor uuid, p_user uuid, p_role text, p_status text default 'active', p_now timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
declare v_cur public.trust_memberships;
begin
  if private.trust_role(p_trust, p_actor) is distinct from 'trust_owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role not in ('trust_admin', 'trust_analyst') or p_status not in ('active', 'suspended', 'revoked') then raise exception 'invalid_member_change' using errcode = '22023'; end if;
  select * into v_cur from public.trust_memberships where trust_id = p_trust and user_id = p_user for update;
  if found and v_cur.role = 'trust_owner' then raise exception 'owners_change_by_request' using errcode = 'P0409'; end if;
  insert into public.trust_memberships (trust_id, user_id, role, status, granted_by, revoked_at) values (p_trust, p_user, p_role, p_status, p_actor, case when p_status = 'revoked' then p_now end)
  on conflict (trust_id, user_id) do update set role = excluded.role, status = excluded.status, granted_by = excluded.granted_by, revoked_at = excluded.revoked_at;
  if p_status <> 'active' then
    update public.trust_access_grants g set status = 'revoked', revoked_by = p_actor, revoked_at = p_now
     where g.status = 'active' and g.trust_membership_id = (select id from public.trust_memberships where trust_id = p_trust and user_id = p_user);
  end if;
  perform private.mc_audit(p_trust, null, p_actor, 'trust.member_set', 'trust_member', p_user::text, jsonb_build_object('role', p_role, 'status', p_status));
end $$;
revoke all on function public.trust_member_set_v1(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_member_set_v1(uuid, uuid, uuid, text, text, timestamptz) to service_role;

create function public.trust_request_v1(p_trust uuid, p_actor uuid, p_kind text, p_payload jsonb, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_key text; v_id uuid;
begin
  if private.trust_role(p_trust, p_actor) is distinct from 'trust_owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_kind in ('owner_add', 'owner_remove') then
    if (p_payload->>'user_id') is null then raise exception 'invalid_request_payload' using errcode = '22023'; end if;
    v_key := p_payload->>'user_id';
    if p_kind = 'owner_remove' and not exists (select 1 from public.trust_memberships where trust_id = p_trust and user_id = (p_payload->>'user_id')::uuid and role = 'trust_owner' and status = 'active') then
      raise exception 'not_an_owner' using errcode = 'P0409';
    end if;
  elsif p_kind = 'privacy_policy' then
    if coalesce((p_payload->>'min_cell_size')::integer, 0) not between 5 and 1000 or (p_payload->>'peer_benchmark_visible') is null then raise exception 'invalid_request_payload' using errcode = '22023'; end if;
    v_key := 'privacy_policy';
  else
    raise exception 'invalid_request_kind' using errcode = '22023';
  end if;
  insert into public.trust_change_requests (trust_id, kind, target_key, payload, requested_by, requested_at, expires_at) values (p_trust, p_kind, v_key, p_payload, p_actor, p_now, p_now + interval '14 days') returning id into v_id;
  perform private.mc_audit(p_trust, null, p_actor, 'trust.request_created', 'trust_change_request', v_id::text, jsonb_build_object('kind', p_kind));
  return v_id;
end $$;
revoke all on function public.trust_request_v1(uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_request_v1(uuid, uuid, text, jsonb, timestamptz) to service_role;

create function public.trust_request_decide_v1(p_trust uuid, p_actor uuid, p_request uuid, p_approve boolean, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_r public.trust_change_requests; v_u uuid; v_left integer;
begin
  if private.trust_role(p_trust, p_actor) is distinct from 'trust_owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_r from public.trust_change_requests where id = p_request and trust_id = p_trust for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0404'; end if;
  if v_r.status <> 'pending' then raise exception 'request_not_pending' using errcode = 'P0409'; end if;
  if v_r.requested_by = p_actor then raise exception 'four_eyes_required' using errcode = '42501'; end if;
  if not p_approve then
    update public.trust_change_requests set status = 'rejected', decided_by = p_actor, decided_at = p_now where id = p_request;
    perform private.mc_audit(p_trust, null, p_actor, 'trust.request_rejected', 'trust_change_request', p_request::text, jsonb_build_object('kind', v_r.kind));
    return jsonb_build_object('status', 'rejected');
  end if;
  if p_now > v_r.expires_at then raise exception 'request_expired' using errcode = 'P0410'; end if;
  if v_r.kind = 'owner_add' then
    v_u := (v_r.payload->>'user_id')::uuid;
    insert into public.trust_memberships (trust_id, user_id, role, status, granted_by, created_at) values (p_trust, v_u, 'trust_owner', 'active', p_actor, p_now)
    on conflict (trust_id, user_id) do update set role = 'trust_owner', status = 'active', revoked_at = null, granted_by = excluded.granted_by;
  elsif v_r.kind = 'owner_remove' then
    v_u := (v_r.payload->>'user_id')::uuid;
    select count(*) into v_left from public.trust_memberships where trust_id = p_trust and role = 'trust_owner' and status = 'active' and user_id <> v_u;
    if v_left < 1 then raise exception 'a_trust_needs_an_owner' using errcode = 'P0409'; end if;
    update public.trust_memberships set status = 'revoked', revoked_at = p_now where trust_id = p_trust and user_id = v_u;
    update public.trust_access_grants set status = 'revoked', revoked_by = p_actor, revoked_at = p_now
     where status = 'active' and trust_membership_id = (select id from public.trust_memberships where trust_id = p_trust and user_id = v_u);
  else
    update public.trusts set min_cell_size = (v_r.payload->>'min_cell_size')::integer, peer_benchmark_visible = (v_r.payload->>'peer_benchmark_visible')::boolean, updated_at = p_now where id = p_trust;
  end if;
  update public.trust_change_requests set status = 'applied', decided_by = p_actor, decided_at = p_now where id = p_request;
  perform private.mc_audit(p_trust, null, p_actor, 'trust.request_applied', 'trust_change_request', p_request::text, jsonb_build_object('kind', v_r.kind, 'requested_by', v_r.requested_by));
  return jsonb_build_object('status', 'applied');
end $$;
revoke all on function public.trust_request_decide_v1(uuid, uuid, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_request_decide_v1(uuid, uuid, uuid, boolean, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- School <-> trust link (two parties) and school-issued grants
-- ---------------------------------------------------------------------------
create function public.trust_school_propose_v1(p_trust uuid, p_actor uuid, p_tenant uuid, p_now timestamptz default now()) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if coalesce(private.trust_role(p_trust, p_actor), '') not in ('trust_owner', 'trust_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.tenants where id = p_tenant) then raise exception 'school_not_found' using errcode = 'P0404'; end if;
  insert into public.trust_schools (tenant_id, trust_id, proposed_by, proposed_at) values (p_tenant, p_trust, p_actor, p_now) returning id into v_id;
  perform private.mc_audit(p_trust, p_tenant, p_actor, 'trust.school_proposed', 'trust_school', v_id::text, '{}'::jsonb);
  return v_id;
end $$;
revoke all on function public.trust_school_propose_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_school_propose_v1(uuid, uuid, uuid, timestamptz) to service_role;

create function public.trust_school_decide_v1(p_tenant uuid, p_actor uuid, p_accept boolean, p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare v_l public.trust_schools;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_l from public.trust_schools where tenant_id = p_tenant and status = 'proposed' for update;
  if not found then raise exception 'no_open_proposal' using errcode = 'P0404'; end if;
  if v_l.proposed_by = p_actor then raise exception 'four_eyes_required' using errcode = '42501'; end if;
  update public.trust_schools set status = case when p_accept then 'active' else 'rejected' end, decided_by = p_actor, decided_at = p_now where id = v_l.id;
  perform private.mc_audit(v_l.trust_id, p_tenant, p_actor, case when p_accept then 'trust.school_linked' else 'trust.school_rejected' end, 'trust_school', v_l.id::text, '{}'::jsonb);
end $$;
revoke all on function public.trust_school_decide_v1(uuid, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_school_decide_v1(uuid, uuid, boolean, timestamptz) to service_role;

-- Either side can end the link at once; every grant for that school ends with it. The school keeps all of its data.
create function public.trust_school_unlink_v1(p_tenant uuid, p_actor uuid, p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare v_l public.trust_schools;
begin
  select * into v_l from public.trust_schools where tenant_id = p_tenant and status = 'active' for update;
  if not found then raise exception 'no_active_link' using errcode = 'P0404'; end if;
  if not (private.mc_can_admin(p_tenant, p_actor, null) or coalesce(private.trust_role(v_l.trust_id, p_actor) = 'trust_owner', false)) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.trust_schools set status = 'unlinked', unlinked_by = p_actor, unlinked_at = p_now where id = v_l.id;
  update public.trust_access_grants set status = 'revoked', revoked_by = p_actor, revoked_at = p_now where tenant_id = p_tenant and status = 'active';
  perform private.mc_audit(v_l.trust_id, p_tenant, p_actor, 'trust.school_unlinked', 'trust_school', v_l.id::text, '{}'::jsonb);
end $$;
revoke all on function public.trust_school_unlink_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_school_unlink_v1(uuid, uuid, timestamptz) to service_role;

create function public.trust_grant_create_v1(p_tenant uuid, p_actor uuid, p_trust_membership uuid, p_level text, p_campus_ids uuid[], p_expires_at timestamptz, p_now timestamptz default now())
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_l public.trust_schools; v_m public.trust_memberships; v_id uuid;
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_l from public.trust_schools where tenant_id = p_tenant and status = 'active' for update;
  if not found then raise exception 'school_not_linked_to_a_trust' using errcode = 'P0409'; end if;
  select * into v_m from public.trust_memberships where id = p_trust_membership and trust_id = v_l.trust_id and status = 'active';
  if not found then raise exception 'trust_member_not_found' using errcode = 'P0404'; end if;
  if p_expires_at is null or p_expires_at <= p_now or p_expires_at > p_now + interval '365 days' then raise exception 'grant_expiry_out_of_range' using errcode = '22023'; end if;
  if p_campus_ids is not null and exists (select 1 from unnest(p_campus_ids) c where not exists (select 1 from public.campuses x where x.id = c and x.tenant_id = p_tenant and x.status <> 'closed')) then
    raise exception 'campus_not_found' using errcode = 'P0404';
  end if;
  update public.trust_access_grants set status = 'revoked', revoked_by = p_actor, revoked_at = p_now where tenant_id = p_tenant and trust_membership_id = p_trust_membership and status = 'active';
  insert into public.trust_access_grants (tenant_id, trust_id, trust_membership_id, level, campus_ids, granted_by, created_at, expires_at)
  values (p_tenant, v_l.trust_id, p_trust_membership, p_level, p_campus_ids, p_actor, p_now, p_expires_at) returning id into v_id;
  perform private.mc_audit(v_l.trust_id, p_tenant, p_actor, 'trust.grant_created', 'trust_access_grant', v_id::text, jsonb_build_object('level', p_level, 'campuses', p_campus_ids, 'expires_at', p_expires_at, 'member', p_trust_membership));
  return v_id;
end $$;
revoke all on function public.trust_grant_create_v1(uuid, uuid, uuid, text, uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_grant_create_v1(uuid, uuid, uuid, text, uuid[], timestamptz, timestamptz) to service_role;

create function public.trust_grant_revoke_v1(p_tenant uuid, p_actor uuid, p_grant uuid, p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare v_g public.trust_access_grants;
begin
  select * into v_g from public.trust_access_grants where id = p_grant and tenant_id = p_tenant for update;
  if not found then raise exception 'grant_not_found' using errcode = 'P0404'; end if;
  if not (private.mc_can_admin(p_tenant, p_actor, null) or coalesce(private.trust_role(v_g.trust_id, p_actor) = 'trust_owner', false)) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.trust_access_grants set status = 'revoked', revoked_by = p_actor, revoked_at = p_now where id = p_grant and status = 'active';
  perform private.mc_audit(v_g.trust_id, p_tenant, p_actor, 'trust.grant_revoked', 'trust_access_grant', p_grant::text, '{}'::jsonb);
end $$;
revoke all on function public.trust_grant_revoke_v1(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_grant_revoke_v1(uuid, uuid, uuid, timestamptz) to service_role;

-- The schools a trust member may read right now, and at what level. Everything that reads a school for a trust goes through this.
create function public.trust_access_v1(p_user uuid, p_trust uuid, p_now timestamptz default now())
returns table (tenant_id uuid, level text, campus_ids uuid[]) language sql stable security definer set search_path = '' as $$
  select g.tenant_id, g.level, g.campus_ids
    from public.trust_access_grants g
    join public.trust_memberships m on m.id = g.trust_membership_id and m.trust_id = g.trust_id and m.status = 'active' and m.user_id = p_user
    join public.trusts t on t.id = g.trust_id and t.status = 'active'
    join public.trust_schools l on l.tenant_id = g.tenant_id and l.trust_id = g.trust_id and l.status = 'active'
    join public.tenants tn on tn.id = g.tenant_id and tn.status <> 'suspended'
   where g.trust_id = p_trust and g.status = 'active' and g.expires_at > p_now;
$$;
revoke all on function public.trust_access_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_access_v1(uuid, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Metrics (aggregates only)
-- ---------------------------------------------------------------------------
-- One row per open campus of a school. Students are attributed by their CURRENT placement (an approximation for the 30-day
-- attendance window: a transferred student's recent days count at the new campus). Staff = memberships scoped to the campus.
create function private.campus_metrics(p_tenant uuid, p_now timestamptz)
returns table (campus_id uuid, code text, name text, status text, capacity integer, students bigint, att_days bigint, att_present bigint, billed_paise bigint, collected_paise bigint, outstanding_paise bigint, staff bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.name, c.status, c.student_capacity,
         coalesce(st.n, 0), coalesce(att.total, 0), coalesce(att.present, 0),
         coalesce(fee.billed, 0), coalesce(fee.collected, 0), coalesce(fee.outstanding, 0), coalesce(sf.n, 0)
    from public.campuses c
    left join lateral (select count(*) as n from public.student_campus_placements p join public.students s on s.tenant_id = p.tenant_id and s.id = p.student_id and s.status = 'active'
                        where p.tenant_id = c.tenant_id and p.campus_id = c.id and p.valid_to is null) st on true
    left join lateral (select count(*) filter (where a.status::text <> 'leave') as total, count(*) filter (where a.status::text in ('present', 'late')) as present
                         from public.attendance_daily a join public.student_campus_placements p on p.tenant_id = a.tenant_id and p.student_id = a.student_id and p.valid_to is null and p.campus_id = c.id
                        where a.tenant_id = c.tenant_id and a.day > (p_now::date - 30) and a.day <= p_now::date) att on true
    left join lateral (select coalesce(sum(i.gross_paise - i.sibling_discount_paise + i.late_fee_paise) filter (where i.status::text <> 'void'), 0)::bigint as billed,
                              coalesce(sum(i.paid_paise) filter (where i.status::text <> 'void'), 0)::bigint as collected,
                              coalesce(sum(i.balance_paise) filter (where i.status::text in ('open', 'partial')), 0)::bigint as outstanding
                         from public.student_invoices i join public.student_campus_placements p on p.tenant_id = i.tenant_id and p.student_id = i.student_id and p.valid_to is null and p.campus_id = c.id
                        where i.tenant_id = c.tenant_id) fee on true
    left join lateral (select count(distinct s.membership_id) as n from public.membership_scopes s join public.tenant_memberships m on m.id = s.membership_id and m.status = 'active'
                        where s.tenant_id = c.tenant_id and s.kind = 'campus' and s.ref_id = c.id) sf on true
   where c.tenant_id = p_tenant and c.status <> 'closed';
$$;
revoke all on function private.campus_metrics(uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.campus_metrics(uuid, timestamptz) to service_role;

create function private.metric_json(p_students bigint, p_capacity bigint, p_days bigint, p_present bigint, p_billed bigint, p_collected bigint, p_outstanding bigint, p_staff bigint) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('students', p_students, 'capacity', p_capacity, 'staff', p_staff,
    'seat_utilization_pct', case when p_capacity > 0 then round(p_students * 100.0 / p_capacity, 1) end,
    'attendance_rate_pct', case when p_days > 0 then round(p_present * 100.0 / p_days, 1) end,
    'billed_paise', p_billed, 'collected_paise', p_collected, 'outstanding_paise', p_outstanding,
    'collection_rate_pct', case when p_billed > 0 then round(p_collected * 100.0 / p_billed, 1) end,
    'students_per_staff', case when p_staff > 0 then round(p_students * 1.0 / p_staff, 1) end);
$$;
revoke all on function private.metric_json(bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;
grant execute on function private.metric_json(bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint) to service_role;

-- A school's roll-up over the chosen campuses (null = all open campuses).
create function private.school_rollup(p_tenant uuid, p_campus_ids uuid[], p_now timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  select private.metric_json(coalesce(sum(students), 0)::bigint, case when bool_or(capacity is null) then 0 else coalesce(sum(capacity), 0) end::bigint, coalesce(sum(att_days), 0)::bigint, coalesce(sum(att_present), 0)::bigint,
                             coalesce(sum(billed_paise), 0)::bigint, coalesce(sum(collected_paise), 0)::bigint, coalesce(sum(outstanding_paise), 0)::bigint, coalesce(sum(staff), 0)::bigint)
    from private.campus_metrics(p_tenant, p_now) m where m.status in ('active', 'suspended') and (p_campus_ids is null or m.campus_id = any (p_campus_ids));
$$;
revoke all on function private.school_rollup(uuid, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function private.school_rollup(uuid, uuid[], timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- School-side reporting (what the school's own staff see, narrowed to their campuses)
-- ---------------------------------------------------------------------------
create function public.campus_report_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_rows jsonb; v_unplaced bigint;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select coalesce(jsonb_agg(jsonb_build_object('campus_id', m.campus_id, 'code', m.code, 'name', m.name, 'status', m.status) || private.metric_json(m.students, m.capacity, m.att_days, m.att_present, m.billed_paise, m.collected_paise, m.outstanding_paise, m.staff) order by m.code), '[]'::jsonb)
    into v_rows from private.campus_metrics(p_tenant, p_now) m where v_ids is null or m.campus_id = any (v_ids);
  if v->>'mode' = 'school_wide' then
    select count(*) into v_unplaced from public.students s where s.tenant_id = p_tenant and s.status = 'active'
       and not exists (select 1 from public.student_campus_placements p where p.tenant_id = s.tenant_id and p.student_id = s.id and p.valid_to is null);
  end if;
  return jsonb_build_object('as_of', p_now, 'mode', v->>'mode', 'campuses', v_rows, 'unplaced_students', v_unplaced,
                            'totals', private.school_rollup(p_tenant, v_ids, p_now));
end $$;
revoke all on function public.campus_report_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_report_v1(uuid, uuid, timestamptz) to service_role;

-- Campus-wise comparison. A school-wide viewer sees every campus. A campus-scoped viewer sees ONLY their own campuses, plus the
-- school median when the school has at least three campuses (so a peer's own figure can never be recovered from it).
create function public.campus_comparison_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_all jsonb; v_own jsonb; v_med jsonb := null; v_n integer;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'accountant', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  if v->>'mode' = 'scoped' then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select coalesce(jsonb_agg(jsonb_build_object('campus_id', m.campus_id, 'code', m.code, 'name', m.name) || private.metric_json(m.students, m.capacity, m.att_days, m.att_present, m.billed_paise, m.collected_paise, m.outstanding_paise, m.staff) order by m.code), '[]'::jsonb), count(*)::integer
    into v_all, v_n from private.campus_metrics(p_tenant, p_now) m where m.status = 'active';
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_own from jsonb_array_elements(v_all) e where v_ids is null or (e->>'campus_id')::uuid = any (v_ids);
  if v_n >= 3 then
    select jsonb_object_agg(k2, (select to_jsonb(percentile_cont(0.5) within group (order by (e->>k2)::numeric)) from jsonb_array_elements(v_all) e where e->>k2 is not null))
      into v_med from unnest(array['seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff']) k2;
  end if;
  return jsonb_build_object('as_of', p_now, 'mode', v->>'mode', 'campuses', v_own, 'school_median', v_med, 'active_campuses_compared', case when v->>'mode' = 'school_wide' then v_n end);
end $$;
revoke all on function public.campus_comparison_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_comparison_v1(uuid, uuid, timestamptz) to service_role;

-- Data-quality and compliance alerts per campus (school-level alerts only for school-wide viewers).
create function public.campus_quality_alerts_v1(p_tenant uuid, p_user uuid, p_now timestamptz default now())
returns table (code text, severity text, campus_id uuid, affected bigint, detail text) language plpgsql security definer set search_path = '' as $$
declare v jsonb := private.campus_scope_state(p_tenant, p_user); v_ids uuid[]; v_wide boolean; v_active integer; v_strict boolean;
begin
  if v->>'role' is null or v->>'role' not in ('super_admin', 'principal', 'admin_staff', 'trustee') or v->>'mode' not in ('school_wide', 'scoped') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_wide := v->>'mode' = 'school_wide';
  if not v_wide then select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v->'campus_ids') x; end if;
  select count(*) into v_active from public.campuses where tenant_id = p_tenant and status = 'active';
  select coalesce(s.strict_scope, false) into v_strict from (select 1) x left join public.tenant_campus_settings s on s.tenant_id = p_tenant;
  return query
  with m as (select * from private.campus_metrics(p_tenant, p_now)),
  alerts as (
    select 'NO_PRIMARY_CAMPUS'::text as code, 'high'::text as severity, null::uuid as campus_id, 0::bigint as affected, 'The school has campuses but none is marked primary; legacy empty campus codes cannot resolve.'::text as detail
      where exists (select 1 from public.campuses where tenant_id = p_tenant and status <> 'closed') and not exists (select 1 from public.campuses where tenant_id = p_tenant and is_primary)
    union all
    select 'CAMPUS_HAS_NO_LEAD', 'medium', c.id, 0, 'Active campus with no principal assigned to it.' from public.campuses c
      where c.tenant_id = p_tenant and c.status = 'active' and not exists (
        select 1 from public.membership_scopes s join public.tenant_memberships tm on tm.id = s.membership_id and tm.status = 'active' and tm.role::text in ('principal', 'super_admin')
         where s.tenant_id = c.tenant_id and s.kind = 'campus' and s.ref_id = c.id)
    union all
    select 'UNPLACED_STUDENTS', 'medium', null, count(*), 'Active students with no campus placement.' from public.students s
      where s.tenant_id = p_tenant and s.status = 'active' and v_active > 0
        and not exists (select 1 from public.student_campus_placements p where p.tenant_id = s.tenant_id and p.student_id = s.id and p.valid_to is null)
      having count(*) > 0
    union all
    select 'PLACEMENT_ON_INACTIVE_CAMPUS', 'medium', m.campus_id, m.students, 'Students are still placed on a campus that is not active.' from m where m.status <> 'active' and m.students > 0
    union all
    select 'OVER_CAPACITY', 'low', m.campus_id, m.students - m.capacity, 'Enrolled students exceed the campus capacity.' from m where m.capacity is not null and m.students > m.capacity
    union all
    select 'LEGACY_CAMPUS_SCOPE_UNMAPPED', 'high', null, count(*), 'Staff scoped by free-text campus label are locked out of campus data until the label is mapped to a campus.'
      from public.membership_scopes s where s.tenant_id = p_tenant and s.kind = 'campus' and s.ref_id is null and s.ref_label <> '*' having count(*) > 0
    union all
    select 'UNMAPPED_LEGACY_CAMPUS_CODE', 'medium', null, coalesce(sum(a.row_count), 0)::bigint, 'Rows in other modules carry a campus_code that matches no campus or alias.'
      from public.campus_legacy_code_audit_v1(p_tenant) a where not a.resolved having count(*) > 0
    union all
    select 'TRUST_GRANT_EXPIRING', 'low', null, count(*), 'Trust access grants end within 14 days.' from public.trust_access_grants g
      where g.tenant_id = p_tenant and g.status = 'active' and g.expires_at > p_now and g.expires_at <= p_now + interval '14 days' having count(*) > 0
    union all
    select 'STRICT_SCOPE_WITHOUT_SCHOOL_WIDE_PRINCIPAL', 'high', null, 0, 'Strict scope is on and no principal holds the school-wide marker.'
      where v_strict and not exists (select 1 from public.tenant_memberships tm join public.membership_scopes s on s.membership_id = tm.id and s.kind = 'campus' and s.ref_id is null and s.ref_label = '*'
                                      where tm.tenant_id = p_tenant and tm.status = 'active' and tm.role::text in ('principal', 'super_admin'))
    union all
    select 'REQUEST_PENDING_TOO_LONG', 'low', null, count(*), 'Campus change requests waiting for approval for more than 7 days.' from public.campus_change_requests r
      where r.tenant_id = p_tenant and r.status = 'pending' and r.requested_at < p_now - interval '7 days' having count(*) > 0
  )
  select a.* from alerts a where v_wide or (a.campus_id is not null and a.campus_id = any (v_ids));
end $$;
revoke all on function public.campus_quality_alerts_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.campus_quality_alerts_v1(uuid, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Trust-side reporting (grant-gated, aggregate-only, small groups suppressed, every read audited)
-- ---------------------------------------------------------------------------
create function public.trust_report_v1(p_user uuid, p_trust uuid, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.trusts; g record; v_rows jsonb := '[]'::jsonb; v_row jsonb; c record; v_campuses jsonb; v_sup integer := 0; v_students bigint := 0; v_billed bigint := 0; v_coll bigint := 0; v_out bigint := 0; v_cap bigint := 0;
  v_name text; v_roll jsonb;
begin
  if private.trust_role(p_trust, p_user) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_t from public.trusts where id = p_trust;
  for g in select * from public.trust_access_v1(p_user, p_trust, p_now) loop
    select tn.name into v_name from public.tenants tn where tn.id = g.tenant_id;
    v_roll := private.school_rollup(g.tenant_id, g.campus_ids, p_now);
    v_campuses := '[]'::jsonb;
    if g.level = 'campus_summary' then
      for c in select * from private.campus_metrics(g.tenant_id, p_now) m where m.status in ('active', 'suspended') and (g.campus_ids is null or m.campus_id = any (g.campus_ids)) order by m.code loop
        if c.students < v_t.min_cell_size then
          v_campuses := v_campuses || jsonb_build_array(jsonb_build_object('campus_id', c.campus_id, 'code', c.code, 'suppressed', true, 'reason', 'below_minimum_group_size'));
        else
          v_campuses := v_campuses || jsonb_build_array(jsonb_build_object('campus_id', c.campus_id, 'code', c.code, 'name', c.name, 'suppressed', false)
                                      || private.metric_json(c.students, c.capacity, c.att_days, c.att_present, c.billed_paise, c.collected_paise, c.outstanding_paise, c.staff));
        end if;
      end loop;
    end if;
    if (v_roll->>'students')::bigint < v_t.min_cell_size then
      v_sup := v_sup + 1;
      v_row := jsonb_build_object('tenant_id', g.tenant_id, 'school', v_name, 'level', g.level, 'suppressed', true, 'reason', 'below_minimum_group_size', 'campuses', v_campuses);
    else
      v_students := v_students + (v_roll->>'students')::bigint; v_cap := v_cap + (v_roll->>'capacity')::bigint;
      v_billed := v_billed + (v_roll->>'billed_paise')::bigint; v_coll := v_coll + (v_roll->>'collected_paise')::bigint; v_out := v_out + (v_roll->>'outstanding_paise')::bigint;
      v_row := jsonb_build_object('tenant_id', g.tenant_id, 'school', v_name, 'level', g.level, 'suppressed', false, 'campuses', v_campuses) || v_roll;
    end if;
    v_rows := v_rows || jsonb_build_array(v_row);
  end loop;
  perform private.mc_audit(p_trust, null, p_user, 'trust.report_read', 'trust', p_trust::text, jsonb_build_object('schools', jsonb_array_length(v_rows), 'suppressed', v_sup));
  return jsonb_build_object('as_of', p_now, 'min_group_size', v_t.min_cell_size, 'schools', v_rows, 'suppressed_schools', v_sup,
    'totals', jsonb_build_object('students', v_students, 'capacity', v_cap, 'billed_paise', v_billed, 'collected_paise', v_coll, 'outstanding_paise', v_out,
      'collection_rate_pct', case when v_billed > 0 then round(v_coll * 100.0 / v_billed, 1) end, 'note', 'Totals exclude suppressed schools.'));
end $$;
revoke all on function public.trust_report_v1(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_report_v1(uuid, uuid, timestamptz) to service_role;

-- Benchmarks across the schools a trust member may read (needs the same grants). Peer figures are only visible to trust members,
-- never to another school.
create function public.trust_benchmark_v1(p_user uuid, p_trust uuid, p_metric text, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_t public.trusts; g record; v_rows jsonb := '[]'::jsonb; v_val numeric; v_roll jsonb;
begin
  if p_metric not in ('seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff') then raise exception 'unknown_metric' using errcode = '22023'; end if;
  if private.trust_role(p_trust, p_user) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_t from public.trusts where id = p_trust;
  for g in select * from public.trust_access_v1(p_user, p_trust, p_now) loop
    v_roll := private.school_rollup(g.tenant_id, g.campus_ids, p_now);
    if (v_roll->>'students')::bigint >= v_t.min_cell_size and v_roll->>p_metric is not null then
      v_rows := v_rows || jsonb_build_array(jsonb_build_object('tenant_id', g.tenant_id, 'value', (v_roll->>p_metric)::numeric));
    end if;
  end loop;
  select to_jsonb(percentile_cont(0.5) within group (order by (e->>'value')::numeric)) into v_roll from jsonb_array_elements(v_rows) e;
  perform private.mc_audit(p_trust, null, p_user, 'trust.benchmark_read', 'trust', p_trust::text, jsonb_build_object('metric', p_metric));
  return jsonb_build_object('metric', p_metric, 'schools', v_rows, 'median', v_roll, 'count', jsonb_array_length(v_rows));
end $$;
revoke all on function public.trust_benchmark_v1(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.trust_benchmark_v1(uuid, uuid, text, timestamptz) to service_role;

-- A school principal's view of where the school stands among the trust's other schools. Own figure, the trust median and the
-- number of peers, and nothing else: no peer name, no peer value. Needs the trust's opt-in, and at least five other schools.
create function public.school_benchmark_v1(p_tenant uuid, p_actor uuid, p_metric text, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_l public.trust_schools; v_t public.trusts; o record; v_vals numeric[] := '{}'; v_own jsonb; v_roll jsonb; v_n integer;
begin
  if p_metric not in ('seat_utilization_pct', 'attendance_rate_pct', 'collection_rate_pct', 'students_per_staff') then raise exception 'unknown_metric' using errcode = '22023'; end if;
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_l from public.trust_schools where tenant_id = p_tenant and status = 'active';
  if not found then raise exception 'school_not_linked_to_a_trust' using errcode = 'P0409'; end if;
  select * into v_t from public.trusts where id = v_l.trust_id and status = 'active';
  if not found or not v_t.peer_benchmark_visible then raise exception 'peer_benchmarking_not_enabled' using errcode = 'P0409'; end if;
  v_own := private.school_rollup(p_tenant, null, p_now);
  for o in select l.tenant_id from public.trust_schools l join public.tenants tn on tn.id = l.tenant_id and tn.status <> 'suspended' where l.trust_id = v_l.trust_id and l.status = 'active' and l.tenant_id <> p_tenant loop
    v_roll := private.school_rollup(o.tenant_id, null, p_now);
    if (v_roll->>'students')::bigint >= v_t.min_cell_size and v_roll->>p_metric is not null then v_vals := v_vals || (v_roll->>p_metric)::numeric; end if;
  end loop;
  v_n := cardinality(v_vals);
  perform private.mc_audit(v_l.trust_id, p_tenant, p_actor, 'school.benchmark_read', 'tenant', p_tenant::text, jsonb_build_object('metric', p_metric, 'peers', v_n));
  if v_n < 5 then return jsonb_build_object('metric', p_metric, 'own', v_own->p_metric, 'peers_considered', v_n, 'suppressed', true, 'reason', 'fewer_than_five_peer_schools'); end if;
  return jsonb_build_object('metric', p_metric, 'own', v_own->p_metric, 'peers_considered', v_n, 'suppressed', false,
    'peer_median', (select percentile_cont(0.5) within group (order by x) from unnest(v_vals) x));
end $$;
revoke all on function public.school_benchmark_v1(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.school_benchmark_v1(uuid, uuid, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Read APIs for the two sides of the link
-- ---------------------------------------------------------------------------
-- The school principal: the trust it is linked to (or proposed to) and the grants it has issued.
create function public.trust_link_status_v1(p_tenant uuid, p_actor uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mc_can_admin(p_tenant, p_actor, null) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'link', (select jsonb_build_object('id', l.id, 'status', l.status, 'trust_id', l.trust_id, 'trust_name', t.name, 'proposed_at', l.proposed_at, 'decided_at', l.decided_at)
               from public.trust_schools l join public.trusts t on t.id = l.trust_id where l.tenant_id = p_tenant and l.status in ('proposed', 'active') limit 1),
    'grants', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'trust_membership_id', g.trust_membership_id, 'trust_user_id', m.user_id, 'trust_role', m.role, 'level', g.level, 'campus_ids', g.campus_ids,
               'status', g.status, 'expires_at', g.expires_at, 'created_at', g.created_at) order by g.created_at desc), '[]'::jsonb)
               from public.trust_access_grants g join public.trust_memberships m on m.id = g.trust_membership_id where g.tenant_id = p_tenant),
    'trust_members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'user_id', m.user_id, 'role', m.role) order by m.created_at), '[]'::jsonb)
               from public.trust_schools l join public.trust_memberships m on m.trust_id = l.trust_id and m.status = 'active' where l.tenant_id = p_tenant and l.status = 'active'));
end $$;
revoke all on function public.trust_link_status_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.trust_link_status_v1(uuid, uuid) to service_role;

-- A trust member: their trust and linked schools. Names and link state only, never figures.
create function public.trust_overview_v1(p_user uuid, p_trust uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.trust_role(p_trust, p_user);
begin
  if v_role is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('role', v_role,
    'trust', (select jsonb_build_object('id', t.id, 'slug', t.slug, 'name', t.name, 'min_cell_size', t.min_cell_size, 'peer_benchmark_visible', t.peer_benchmark_visible) from public.trusts t where t.id = p_trust),
    'schools', (select coalesce(jsonb_agg(jsonb_build_object('tenant_id', l.tenant_id, 'name', tn.name, 'status', l.status) order by tn.name), '[]'::jsonb)
                  from public.trust_schools l join public.tenants tn on tn.id = l.tenant_id where l.trust_id = p_trust and l.status in ('proposed', 'active')),
    'members', case when v_role in ('trust_owner', 'trust_admin') then (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'user_id', m.user_id, 'role', m.role, 'status', m.status) order by m.created_at), '[]'::jsonb) from public.trust_memberships m where m.trust_id = p_trust) end,
    'pending_requests', case when v_role = 'trust_owner' then (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'payload', r.payload, 'requested_by', r.requested_by, 'expires_at', r.expires_at) order by r.requested_at), '[]'::jsonb) from public.trust_change_requests r where r.trust_id = p_trust and r.status = 'pending') end);
end $$;
revoke all on function public.trust_overview_v1(uuid, uuid) from public, anon, authenticated;
grant execute on function public.trust_overview_v1(uuid, uuid) to service_role;

-- The trusts a user belongs to (ids and roles only).
create function public.trust_memberships_of_v1(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('trust_id', t.id, 'name', t.name, 'role', m.role) order by t.name), '[]'::jsonb)
    from public.trust_memberships m join public.trusts t on t.id = m.trust_id and t.status = 'active' where m.user_id = p_user and m.status = 'active';
$$;
revoke all on function public.trust_memberships_of_v1(uuid) from public, anon, authenticated;
grant execute on function public.trust_memberships_of_v1(uuid) to service_role;
