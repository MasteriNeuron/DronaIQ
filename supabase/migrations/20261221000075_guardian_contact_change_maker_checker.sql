-- Module 4: maker-checker for changing the phone or email of a guardian who has an active login.
-- Flow: a principal requests -> the old contact is told -> a DIFFERENT principal approves -> a code goes to the NEW contact -> the guardian enters it -> only then is the new contact activated.
-- Until activation the existing contact stays exactly as it is. Only guardians.phone / guardians.email are ever written; the login binding, status, links, verification, custody and consent are never touched here.
-- Every step is an append-only event. Delivery to the contacts goes through an outbox that the communication worker claims (fail-closed while the adapter is unavailable).

-- ===========================================================================
-- A. Tables
-- ===========================================================================
create table public.fam_contact_changes (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  guardian_id   uuid not null,
  field         text not null check (field in ('phone','email')),
  old_value     text,
  new_value     text not null,
  reason        text not null check (private.fam_safe_text(reason, 5, 300)),
  status        text not null default 'pending_approval' check (status in ('pending_approval','awaiting_verification','activated','rejected','cancelled','expired')),
  requested_by  uuid not null,
  requested_at  timestamptz not null default now(),
  base_updated_at timestamptz not null,
  expires_at    timestamptz not null default (now() + interval '7 days'),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or private.fam_safe_text(decision_note, 3, 300)),
  code_hash     text,
  code_expires_at timestamptz,
  verify_attempts integer not null default 0 check (verify_attempts between 0 and 10),
  verified_at   timestamptz,
  activated_at  timestamptz,
  version       integer not null default 1,
  updated_at    timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, guardian_id) references public.guardians (tenant_id, id),
  check ((field = 'phone' and new_value ~ '^\+91[6-9][0-9]{9}$') or (field = 'email' and new_value ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(new_value) <= 254)),
  check (decided_by is null or decided_by <> requested_by),          -- the maker can never be the checker, enforced by the database too
  check (new_value is distinct from old_value)
);
create unique index fam_contact_changes_open_uq on public.fam_contact_changes (tenant_id, guardian_id, field) where status in ('pending_approval','awaiting_verification');
create index fam_contact_changes_guardian_idx on public.fam_contact_changes (tenant_id, guardian_id, requested_at desc);

create function private.fam_contact_change_guard() returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  if new.tenant_id <> old.tenant_id or new.guardian_id <> old.guardian_id or new.field <> old.field or new.old_value is distinct from old.old_value or new.new_value <> old.new_value
     or new.requested_by <> old.requested_by or new.requested_at <> old.requested_at or new.base_updated_at <> old.base_updated_at or new.reason <> old.reason then
    raise exception 'the request itself cannot be changed' using errcode = 'P0414';
  end if;
  if old.status in ('activated','rejected','cancelled','expired') and new.status <> old.status then raise exception 'the request is closed' using errcode = 'P0414'; end if;
  return new;
end $$;
revoke all on function private.fam_contact_change_guard() from public, anon, authenticated;
create trigger fam_contact_changes_guard before update on public.fam_contact_changes for each row execute function private.fam_contact_change_guard();

create table public.fam_contact_change_events (
  id            uuid primary key default gen_random_uuid(),
  seq           bigint generated always as identity,
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  change_id     uuid not null,
  guardian_id   uuid not null,
  kind          text not null check (kind in ('requested','old_contact_notified','approved','rejected','cancelled','verification_sent','verification_failed','verified','activated','expired')),
  actor_user_id uuid,
  detail        jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and length(detail::text) <= 1000),
  created_at    timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, change_id) references public.fam_contact_changes (tenant_id, id)
);
create index fam_contact_change_events_idx on public.fam_contact_change_events (tenant_id, change_id, created_at);
-- append-only: no update and no delete, not even by the service role or the function owner
create trigger fam_contact_change_events_immutable before update or delete on public.fam_contact_change_events for each row execute function private.fam_immutable_row();
create function private.fam_no_truncate() returns trigger language plpgsql security definer set search_path = '' as $$ begin raise exception 'family records of this kind are append-only' using errcode = 'P0414'; end $$;
revoke all on function private.fam_no_truncate() from public, anon, authenticated;
create trigger fam_contact_change_events_no_truncate before truncate on public.fam_contact_change_events for each statement execute function private.fam_no_truncate();

create table public.fam_contact_outbox (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  change_id   uuid not null,
  guardian_id uuid not null,
  purpose     text not null check (purpose in ('old_contact_notice','new_contact_code','activation_notice')),
  channel     text not null check (channel in ('sms','email')),
  recipient   text not null,
  payload     jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and length(payload::text) <= 1000),
  status      text not null default 'pending' check (status in ('pending','claimed','sent','failed')),
  attempts    integer not null default 0,
  lease_until timestamptz,
  provider_ref text check (provider_ref is null or provider_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:/=-]{0,150}$'),
  last_error  text check (last_error is null or length(last_error) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, change_id) references public.fam_contact_changes (tenant_id, id)
);
create index fam_contact_outbox_queue_idx on public.fam_contact_outbox (tenant_id, status, created_at) where status in ('pending','claimed');

alter table public.fam_contact_changes       enable row level security; alter table public.fam_contact_changes       force row level security;
alter table public.fam_contact_change_events enable row level security; alter table public.fam_contact_change_events force row level security;
alter table public.fam_contact_outbox        enable row level security; alter table public.fam_contact_outbox        force row level security;
-- No direct reads for the browser at all (they hold contact details and a code hash); everything goes through the functions below.
revoke all on public.fam_contact_changes, public.fam_contact_change_events, public.fam_contact_outbox from public, anon, authenticated;
grant select on public.fam_contact_changes, public.fam_contact_change_events, public.fam_contact_outbox to service_role;

-- ===========================================================================
-- B. Helpers
-- ===========================================================================
create function private.fam_mask_contact(p text) returns text language sql immutable set search_path = ''
as $$ select case when p is null then null when position('@' in p) > 0 then left(p, 1) || '***' || substr(p, position('@' in p)) else left(p, 3) || '******' || right(p, 2) end $$;
revoke all on function private.fam_mask_contact(text) from public, anon, authenticated;

create function private.fam_contact_event(p_tenant uuid, p_change uuid, p_guardian uuid, p_kind text, p_actor uuid, p_detail jsonb) returns void language sql security definer set search_path = ''
as $$ insert into public.fam_contact_change_events (tenant_id, change_id, guardian_id, kind, actor_user_id, detail) values (p_tenant, p_change, p_guardian, p_kind, p_actor, coalesce(p_detail, '{}'::jsonb)) $$;
revoke all on function private.fam_contact_event(uuid, uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;

create function private.fam_contact_outbox_add(p_tenant uuid, p_change uuid, p_guardian uuid, p_purpose text, p_value text, p_is_email boolean, p_payload jsonb) returns void language sql security definer set search_path = ''
as $$ insert into public.fam_contact_outbox (tenant_id, change_id, guardian_id, purpose, channel, recipient, payload) select p_tenant, p_change, p_guardian, p_purpose, case when p_is_email then 'email' else 'sms' end, p_value, p_payload where p_value is not null $$;
revoke all on function private.fam_contact_outbox_add(uuid, uuid, uuid, text, text, boolean, jsonb) from public, anon, authenticated;

-- A guardian has an "active login" when the account is bound and still holds an active parent membership in this school.
create function private.fam_has_active_login(p_tenant uuid, p_guardian public.guardians) returns boolean language sql stable security definer set search_path = ''
as $$ select p_guardian.user_id is not null and private.fam_has_role(p_tenant, p_guardian.user_id, array['parent']) $$;
revoke all on function private.fam_has_active_login(uuid, public.guardians) from public, anon, authenticated;

-- ===========================================================================
-- C. The ordinary profile edit no longer changes contact details of a guardian with an active login (everything else about it is unchanged).
-- ===========================================================================
create or replace function public.update_fam_guardian(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_patch jsonb, p_expected_updated_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; k text; v_name text; v_phone text; v_email text; v_occ text; v_changed text[] := '{}'; v_contact boolean := false;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal','admin_staff']);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then raise exception 'nothing to change' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('full_name','phone','email','occupation') then raise exception 'field % cannot be changed here', k using errcode = '22023'; end if;
  end loop;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id for update;
  if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if g.status <> 'active' then raise exception 'the guardian record is %, not active', g.status using errcode = 'P0409'; end if;
  if g.user_id is not null and g.user_id = p_actor_user_id then raise exception 'not permitted' using errcode = '42501'; end if;
  if p_expected_updated_at is not null and g.updated_at is distinct from p_expected_updated_at then raise exception 'the guardian was changed by someone else; reload and try again' using errcode = 'P0409'; end if;

  v_name := g.full_name; v_phone := g.phone; v_email := g.email; v_occ := g.occupation;
  if p_patch ? 'full_name' then
    if jsonb_typeof(p_patch->'full_name') <> 'string' or not private.fam_safe_text(p_patch->>'full_name', 2, 120) then raise exception 'invalid name' using errcode = '22023'; end if;
    v_name := btrim(p_patch->>'full_name');
  end if;
  if p_patch ? 'occupation' then
    if jsonb_typeof(p_patch->'occupation') = 'null' then v_occ := null;
    elsif jsonb_typeof(p_patch->'occupation') <> 'string' or not private.fam_safe_text(p_patch->>'occupation', 2, 80) then raise exception 'invalid occupation' using errcode = '22023';
    else v_occ := btrim(p_patch->>'occupation'); end if;
  end if;
  if p_patch ? 'phone' then
    if jsonb_typeof(p_patch->'phone') = 'null' then v_phone := null;
    elsif jsonb_typeof(p_patch->'phone') <> 'string' or (p_patch->>'phone') !~ '^\+91[6-9][0-9]{9}$' then raise exception 'invalid phone' using errcode = '22023';
    else v_phone := p_patch->>'phone'; end if;
  end if;
  if p_patch ? 'email' then
    if jsonb_typeof(p_patch->'email') = 'null' then v_email := null;
    elsif jsonb_typeof(p_patch->'email') <> 'string' or length(p_patch->>'email') > 254 or (p_patch->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023';
    else v_email := lower(btrim(p_patch->>'email')); end if;
  end if;
  if v_phone is null and v_email is null then raise exception 'a phone or an email is required' using errcode = '22023'; end if;

  if v_name is distinct from g.full_name then v_changed := array_append(v_changed, 'full_name'::text); end if;
  if v_occ is distinct from g.occupation then v_changed := array_append(v_changed, 'occupation'::text); end if;
  if v_phone is distinct from g.phone then v_changed := array_append(v_changed, 'phone'::text); v_contact := true; end if;
  if v_email is distinct from g.email then v_changed := array_append(v_changed, 'email'::text); v_contact := true; end if;
  if cardinality(v_changed) = 0 then return jsonb_build_object('status', 'unchanged', 'guardian_id', g.id, 'changed', '[]'::jsonb); end if;

  if v_contact then
    if exists (select 1 from public.fam_cases c where c.tenant_id = p_tenant_id and c.guardian_id = g.id and c.protective_hold and c.status <> 'resolved') then
      raise exception 'contact details are frozen while a protective hold is open' using errcode = 'P0414';
    end if;
    if private.fam_has_active_login(p_tenant_id, g) then
      raise exception 'this guardian has an active login: request a contact change, which a second principal must approve' using errcode = 'P0409';
    end if;
    if v_phone is not null and v_phone is distinct from g.phone and exists (select 1 from public.guardians o where o.tenant_id = p_tenant_id and o.phone = v_phone and o.id <> g.id) then
      raise exception 'another guardian already has this phone number' using errcode = 'P0409';
    end if;
  end if;

  update public.guardians set full_name = v_name, phone = v_phone, email = v_email, occupation = v_occ, updated_at = now() where id = g.id;
  perform private.audit(p_tenant_id, 'family.guardian.updated', 'guardian', g.id::text, jsonb_build_object('fields', to_jsonb(v_changed)), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'applied', 'guardian_id', g.id, 'changed', to_jsonb(v_changed));
end $$;

-- ===========================================================================
-- D. Request (maker)
-- ===========================================================================
create function public.request_fam_contact_change(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_field text, p_new_value text, p_reason text, p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare g public.guardians%rowtype; v_new text; v_old text; v_id uuid; v_exp timestamptz; v_notified text[] := '{}'; v_title text := 'A change to your contact details was requested';
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_field is null or p_field not in ('phone','email') then raise exception 'field must be phone or email' using errcode = '22023'; end if;
  if p_expected_updated_at is null then raise exception 'expected_updated_at is required' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_reason, 5, 300) then raise exception 'a reason of 5-300 characters is required' using errcode = '22023'; end if;
  if p_new_value is null or length(p_new_value) > 254 then raise exception 'invalid new value' using errcode = '22023'; end if;
  v_new := case when p_field = 'email' then lower(btrim(p_new_value)) else btrim(p_new_value) end;
  if p_field = 'phone' and v_new !~ '^\+91[6-9][0-9]{9}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
  if p_field = 'email' and v_new !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;

  select * into g from public.guardians where tenant_id = p_tenant_id and id = p_guardian_id for update;
  if not found then raise exception 'guardian not found' using errcode = 'P0404'; end if;
  if g.status <> 'active' then raise exception 'the guardian record is %, not active', g.status using errcode = 'P0409'; end if;
  if not private.fam_has_active_login(p_tenant_id, g) then raise exception 'this guardian has no active login: edit the contact directly' using errcode = 'P0409'; end if;
  if g.user_id = p_actor_user_id then raise exception 'not permitted' using errcode = '42501'; end if;
  if g.updated_at is distinct from p_expected_updated_at then raise exception 'the guardian was changed by someone else; reload and try again' using errcode = 'P0409'; end if;
  if exists (select 1 from public.fam_cases c where c.tenant_id = p_tenant_id and c.guardian_id = g.id and c.protective_hold and c.status <> 'resolved') then
    raise exception 'contact details are frozen while a protective hold is open' using errcode = 'P0414';
  end if;
  v_old := case when p_field = 'phone' then g.phone else g.email end;
  if v_new is not distinct from v_old then raise exception 'the new value is the same as the current one' using errcode = '22023'; end if;
  if p_field = 'phone' and exists (select 1 from public.guardians o where o.tenant_id = p_tenant_id and o.phone = v_new and o.id <> g.id) then raise exception 'another guardian already has this phone number' using errcode = 'P0409'; end if;

  -- an open request that has run out of time is closed first, so it cannot block a new one
  for v_id in select id from public.fam_contact_changes where tenant_id = p_tenant_id and guardian_id = g.id and field = p_field and status in ('pending_approval','awaiting_verification') and expires_at < now() for update loop
    update public.fam_contact_changes set status = 'expired', code_hash = null, version = version + 1, updated_at = now() where id = v_id;
    perform private.fam_contact_event(p_tenant_id, v_id, g.id, 'expired', null, '{}'::jsonb);
  end loop;
  begin
    insert into public.fam_contact_changes (tenant_id, guardian_id, field, old_value, new_value, reason, requested_by, base_updated_at)
    values (p_tenant_id, g.id, p_field, v_old, v_new, btrim(p_reason), p_actor_user_id, g.updated_at) returning id, expires_at into v_id, v_exp;
  exception when unique_violation then raise exception 'a change to this contact is already open' using errcode = 'P0409';
  end;
  perform private.fam_contact_event(p_tenant_id, v_id, g.id, 'requested', p_actor_user_id, jsonb_build_object('field', p_field, 'old', private.fam_mask_contact(v_old), 'new', private.fam_mask_contact(v_new)));

  -- tell the OLD verified contact (and the other channel on file, and the guardian's login) before anything is decided
  if v_old is not null then perform private.fam_contact_outbox_add(p_tenant_id, v_id, g.id, 'old_contact_notice', v_old, p_field = 'email', jsonb_build_object('template', 'family.contact_change_requested', 'field', p_field, 'masked_new', private.fam_mask_contact(v_new), 'request', v_id::text)); v_notified := array_append(v_notified, p_field); end if;
  if p_field = 'phone' and g.email is not null then perform private.fam_contact_outbox_add(p_tenant_id, v_id, g.id, 'old_contact_notice', g.email, true, jsonb_build_object('template', 'family.contact_change_requested', 'field', p_field, 'masked_new', private.fam_mask_contact(v_new), 'request', v_id::text)); v_notified := array_append(v_notified, 'email'); end if;
  if p_field = 'email' and g.phone is not null then perform private.fam_contact_outbox_add(p_tenant_id, v_id, g.id, 'old_contact_notice', g.phone, false, jsonb_build_object('template', 'family.contact_change_requested', 'field', p_field, 'masked_new', private.fam_mask_contact(v_new), 'request', v_id::text)); v_notified := array_append(v_notified, 'phone'); end if;
  perform private.notify(p_tenant_id, g.user_id, 'system', v_title, 'A school principal asked to change the ' || p_field || ' on your guardian record. Nothing changes until a second principal approves and you confirm the new ' || p_field || '. If you did not expect this, contact the school.', null);
  perform private.fam_contact_event(p_tenant_id, v_id, g.id, 'old_contact_notified', p_actor_user_id, jsonb_build_object('channels', to_jsonb(v_notified), 'in_app', true));
  perform private.audit(p_tenant_id, 'family.contact_change.requested', 'guardian', g.id::text, jsonb_build_object('change', v_id, 'field', p_field), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'pending_approval', 'change_id', v_id, 'expires_at', v_exp);
end $$;
revoke all on function public.request_fam_contact_change(uuid, uuid, uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.request_fam_contact_change(uuid, uuid, uuid, text, text, text, timestamptz) to service_role;

-- ===========================================================================
-- E. Decision (checker)
-- ===========================================================================
create function public.decide_fam_contact_change(p_tenant_id uuid, p_actor_user_id uuid, p_change_id uuid, p_decision text, p_note text, p_expected_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_contact_changes%rowtype; g public.guardians%rowtype; v_cur text; v_code text; v_exp timestamptz;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_decision not in ('approve','reject') then raise exception 'decision must be approve or reject' using errcode = '22023'; end if;
  if not private.fam_safe_text(p_note, 3, 300) then raise exception 'a short note is required' using errcode = '22023'; end if;
  if p_expected_updated_at is null then raise exception 'expected_updated_at is required' using errcode = '22023'; end if;
  select * into c from public.fam_contact_changes where tenant_id = p_tenant_id and id = p_change_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if c.requested_by = p_actor_user_id then raise exception 'a different principal must decide this request' using errcode = '42501'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = c.guardian_id for update;
  if g.user_id is not null and g.user_id = p_actor_user_id then raise exception 'not permitted' using errcode = '42501'; end if;
  if c.status <> 'pending_approval' then raise exception 'the request is %', c.status using errcode = 'P0409'; end if;
  if c.expires_at < now() then
    update public.fam_contact_changes set status = 'expired', code_hash = null, version = version + 1, updated_at = now() where id = c.id;
    perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'expired', null, '{}'::jsonb);
    return jsonb_build_object('status', 'expired', 'change_id', c.id);
  end if;
  if g.updated_at is distinct from p_expected_updated_at then raise exception 'the guardian was changed by someone else; reload and review again' using errcode = 'P0409'; end if;

  if p_decision = 'reject' then
    update public.fam_contact_changes set status = 'rejected', decided_by = p_actor_user_id, decided_at = now(), decision_note = btrim(p_note), version = version + 1, updated_at = now() where id = c.id;
    perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'rejected', p_actor_user_id, '{}'::jsonb);
    perform private.notify(p_tenant_id, c.requested_by, 'system', 'Contact change rejected', 'The change to a guardian ' || c.field || ' was rejected by another principal.', null);
    perform private.audit(p_tenant_id, 'family.contact_change.rejected', 'guardian', c.guardian_id::text, jsonb_build_object('change', c.id), p_actor_user_id, 'staff');
    return jsonb_build_object('status', 'rejected', 'change_id', c.id);
  end if;

  -- approve: the request must still describe reality (the current contact is what it was, the guardian is active and not under a hold)
  if g.status <> 'active' or not private.fam_has_active_login(p_tenant_id, g) then raise exception 'the guardian no longer has an active login' using errcode = 'P0409'; end if;
  if exists (select 1 from public.fam_cases k where k.tenant_id = p_tenant_id and k.guardian_id = g.id and k.protective_hold and k.status <> 'resolved') then raise exception 'contact details are frozen while a protective hold is open' using errcode = 'P0414'; end if;
  v_cur := case when c.field = 'phone' then g.phone else g.email end;
  if v_cur is distinct from c.old_value then raise exception 'the current contact has changed since the request was made' using errcode = 'P0409'; end if;
  v_code := lpad((((('x' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 7))::bit(28)::bigint) % 1000000))::text, 6, '0');
  v_exp := now() + interval '24 hours';
  update public.fam_contact_changes set status = 'awaiting_verification', decided_by = p_actor_user_id, decided_at = now(), decision_note = btrim(p_note), code_hash = encode(sha256(convert_to(p_tenant_id::text || ':' || c.id::text || ':' || v_code, 'utf8')), 'hex'),
    code_expires_at = v_exp, verify_attempts = 0, version = version + 1, updated_at = now() where id = c.id;
  perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'approved', p_actor_user_id, '{}'::jsonb);
  perform private.fam_contact_outbox_add(p_tenant_id, c.id, c.guardian_id, 'new_contact_code', c.new_value, c.field = 'email', jsonb_build_object('template', 'family.contact_verification', 'field', c.field, 'code', v_code, 'request', c.id::text));
  perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'verification_sent', p_actor_user_id, jsonb_build_object('to', private.fam_mask_contact(c.new_value), 'valid_hours', 24));
  perform private.notify(p_tenant_id, g.user_id, 'system', 'Confirm your new ' || c.field, 'A code was sent to your new ' || c.field || '. Enter it in your guardian profile to finish the change. The old ' || c.field || ' stays active until then.', null);
  perform private.audit(p_tenant_id, 'family.contact_change.approved', 'guardian', c.guardian_id::text, jsonb_build_object('change', c.id), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'awaiting_verification', 'change_id', c.id, 'code_expires_at', v_exp);   -- the code itself is never returned
end $$;
revoke all on function public.decide_fam_contact_change(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.decide_fam_contact_change(uuid, uuid, uuid, text, text, timestamptz) to service_role;

-- ===========================================================================
-- F. Verification and activation (the guardian, with the code sent to the NEW contact)
-- ===========================================================================
create function public.verify_fam_contact_change(p_tenant_id uuid, p_actor_user_id uuid, p_change_id uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_contact_changes%rowtype; g public.guardians%rowtype; v_cur text;
begin
  select * into c from public.fam_contact_changes where tenant_id = p_tenant_id and id = p_change_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = c.guardian_id for update;
  if g.user_id is null or g.user_id <> p_actor_user_id or not private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then raise exception 'request not found' using errcode = 'P0404'; end if;
  if p_code is null or p_code !~ '^[0-9]{6}$' then raise exception 'the code is 6 digits' using errcode = '22023'; end if;
  if c.status <> 'awaiting_verification' then raise exception 'the request is %', c.status using errcode = 'P0409'; end if;
  if c.code_expires_at < now() or c.expires_at < now() then
    update public.fam_contact_changes set status = 'expired', code_hash = null, version = version + 1, updated_at = now() where id = c.id;
    perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'expired', null, '{}'::jsonb);
    return jsonb_build_object('verified', false, 'reason', 'expired');
  end if;
  if c.verify_attempts >= 5 then return jsonb_build_object('verified', false, 'reason', 'too_many_attempts'); end if;
  if encode(sha256(convert_to(p_tenant_id::text || ':' || c.id::text || ':' || p_code, 'utf8')), 'hex') is distinct from c.code_hash then
    update public.fam_contact_changes set verify_attempts = verify_attempts + 1, updated_at = now() where id = c.id;
    perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'verification_failed', p_actor_user_id, jsonb_build_object('attempt', c.verify_attempts + 1));
    return jsonb_build_object('verified', false, 'reason', 'mismatch', 'attempts_left', 4 - c.verify_attempts);
  end if;

  -- the code was right: re-check that activation is still safe, then switch the one column
  if g.status <> 'active' then raise exception 'the guardian record is %, not active', g.status using errcode = 'P0409'; end if;
  if exists (select 1 from public.fam_cases k where k.tenant_id = p_tenant_id and k.guardian_id = g.id and k.protective_hold and k.status <> 'resolved') then raise exception 'contact details are frozen while a protective hold is open' using errcode = 'P0414'; end if;
  v_cur := case when c.field = 'phone' then g.phone else g.email end;
  if v_cur is distinct from c.old_value then raise exception 'the current contact has changed since the request was approved' using errcode = 'P0409'; end if;
  if c.field = 'phone' and exists (select 1 from public.guardians o where o.tenant_id = p_tenant_id and o.phone = c.new_value and o.id <> g.id) then raise exception 'another guardian already has this phone number' using errcode = 'P0409'; end if;
  perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'verified', p_actor_user_id, '{}'::jsonb);
  if c.field = 'phone' then update public.guardians set phone = c.new_value, updated_at = now() where id = g.id;
  else update public.guardians set email = c.new_value, updated_at = now() where id = g.id; end if;
  update public.fam_contact_changes set status = 'activated', verified_at = now(), activated_at = now(), code_hash = null, version = version + 1, updated_at = now() where id = c.id;
  perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'activated', p_actor_user_id, jsonb_build_object('field', c.field, 'new', private.fam_mask_contact(c.new_value)));
  if c.old_value is not null then perform private.fam_contact_outbox_add(p_tenant_id, c.id, c.guardian_id, 'activation_notice', c.old_value, c.field = 'email', jsonb_build_object('template', 'family.contact_changed', 'field', c.field, 'masked_new', private.fam_mask_contact(c.new_value), 'request', c.id::text)); end if;
  perform private.audit(p_tenant_id, 'family.contact_change.activated', 'guardian', c.guardian_id::text, jsonb_build_object('change', c.id, 'field', c.field), p_actor_user_id, 'guardian_self');
  return jsonb_build_object('verified', true, 'status', 'activated', 'change_id', c.id);
end $$;
revoke all on function public.verify_fam_contact_change(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.verify_fam_contact_change(uuid, uuid, uuid, text) to service_role;

-- ===========================================================================
-- G. Cancel, read, and the outbox the communication worker drains
-- ===========================================================================
create function public.cancel_fam_contact_change(p_tenant_id uuid, p_actor_user_id uuid, p_change_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.fam_contact_changes%rowtype;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if not private.fam_safe_text(p_reason, 3, 300) then raise exception 'a short reason is required' using errcode = '22023'; end if;
  select * into c from public.fam_contact_changes where tenant_id = p_tenant_id and id = p_change_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  if c.status not in ('pending_approval','awaiting_verification') then raise exception 'the request is %', c.status using errcode = 'P0409'; end if;
  update public.fam_contact_changes set status = 'cancelled', code_hash = null, version = version + 1, updated_at = now() where id = c.id;
  update public.fam_contact_outbox set status = 'failed', payload = payload - 'code', last_error = 'cancelled', updated_at = now() where tenant_id = p_tenant_id and change_id = c.id and purpose = 'new_contact_code' and status in ('pending','claimed');
  perform private.fam_contact_event(p_tenant_id, c.id, c.guardian_id, 'cancelled', p_actor_user_id, '{}'::jsonb);
  perform private.audit(p_tenant_id, 'family.contact_change.cancelled', 'guardian', c.guardian_id::text, jsonb_build_object('change', c.id), p_actor_user_id, 'staff');
  return jsonb_build_object('status', 'cancelled', 'change_id', c.id);
end $$;
revoke all on function public.cancel_fam_contact_change(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_fam_contact_change(uuid, uuid, uuid, text) to service_role;

create function public.list_fam_contact_changes(p_tenant_id uuid, p_actor_user_id uuid, p_guardian_id uuid, p_status text, p_limit integer, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_total integer; v_rows jsonb;
begin
  perform private.fam_require(p_tenant_id, p_actor_user_id, array['super_admin','principal']);
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'offset out of range' using errcode = '22003'; end if;
  if p_status is not null and p_status not in ('pending_approval','awaiting_verification','activated','rejected','cancelled','expired') then raise exception 'invalid status' using errcode = '22023'; end if;
  select count(*)::integer into v_total from public.fam_contact_changes c where c.tenant_id = p_tenant_id and (p_guardian_id is null or c.guardian_id = p_guardian_id) and (p_status is null or c.status = p_status);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.requested_at desc, x.id), '[]'::jsonb) into v_rows from (
    select c.id, c.guardian_id, c.field, c.old_value, c.new_value, c.reason, c.status, c.requested_by, c.requested_at, c.expires_at, c.decided_by, c.decided_at, c.decision_note, c.verify_attempts, c.activated_at, c.base_updated_at,
           (select g.updated_at from public.guardians g where g.tenant_id = c.tenant_id and g.id = c.guardian_id) as guardian_updated_at
      from public.fam_contact_changes c where c.tenant_id = p_tenant_id and (p_guardian_id is null or c.guardian_id = p_guardian_id) and (p_status is null or c.status = p_status)
      order by c.requested_at desc, c.id limit p_limit offset p_offset) x;
  return jsonb_build_object('items', v_rows, 'total', v_total, 'limit', p_limit, 'offset', p_offset);
end $$;
revoke all on function public.list_fam_contact_changes(uuid, uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_fam_contact_changes(uuid, uuid, uuid, text, integer, integer) to service_role;

create function public.get_fam_contact_change(p_tenant_id uuid, p_actor_user_id uuid, p_change_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare c public.fam_contact_changes%rowtype; g public.guardians%rowtype; v_events jsonb; v_kind text;
begin
  select * into c from public.fam_contact_changes where tenant_id = p_tenant_id and id = p_change_id;
  if not found then raise exception 'request not found' using errcode = 'P0404'; end if;
  select * into g from public.guardians where tenant_id = p_tenant_id and id = c.guardian_id;
  v_kind := case when private.fam_has_role(p_tenant_id, p_actor_user_id, array['super_admin','principal']) and p_actor_user_id is distinct from g.user_id then 'principal'
                 when g.user_id is not null and g.user_id = p_actor_user_id and private.fam_has_role(p_tenant_id, p_actor_user_id, array['parent']) then 'self' end;
  if v_kind is null then raise exception 'request not found' using errcode = 'P0404'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'actor_user_id', e.actor_user_id, 'detail', e.detail, 'created_at', e.created_at) order by e.seq), '[]'::jsonb) into v_events
    from public.fam_contact_change_events e where e.tenant_id = p_tenant_id and e.change_id = c.id;
  -- the guardian sees masked values only; leadership sees what it needs to decide
  return jsonb_build_object('id', c.id, 'guardian_id', c.guardian_id, 'field', c.field, 'status', c.status, 'reason', case when v_kind = 'principal' then c.reason end,
    'old_value', case when v_kind = 'principal' then c.old_value else private.fam_mask_contact(c.old_value) end, 'new_value', case when v_kind = 'principal' then c.new_value else private.fam_mask_contact(c.new_value) end,
    'requested_by', case when v_kind = 'principal' then c.requested_by end, 'requested_at', c.requested_at, 'expires_at', c.expires_at, 'decided_by', case when v_kind = 'principal' then c.decided_by end, 'decided_at', c.decided_at,
    'code_expires_at', c.code_expires_at, 'verify_attempts', c.verify_attempts, 'activated_at', c.activated_at, 'guardian_updated_at', g.updated_at, 'events', v_events);
end $$;
revoke all on function public.get_fam_contact_change(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_fam_contact_change(uuid, uuid, uuid) to service_role;

create function public.claim_fam_contact_outbox(p_tenant_id uuid, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_items jsonb := '[]'::jsonb; r record;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'limit must be 1-100' using errcode = '22003'; end if;
  if not private.fam_adapter_up(p_tenant_id, 'communication') then return jsonb_build_object('adapter', 'unavailable', 'items', '[]'::jsonb); end if;
  for r in select * from public.fam_contact_outbox where tenant_id = p_tenant_id and (status = 'pending' or (status = 'claimed' and lease_until < now())) order by created_at limit p_limit for update skip locked loop
    update public.fam_contact_outbox set status = 'claimed', attempts = attempts + 1, lease_until = now() + interval '10 minutes', updated_at = now() where id = r.id;
    v_items := v_items || jsonb_build_object('outbox_id', r.id, 'purpose', r.purpose, 'channel', r.channel, 'recipient', r.recipient, 'payload', r.payload, 'guardian_id', r.guardian_id);
  end loop;
  return jsonb_build_object('adapter', 'available', 'contract', 'family-contact-outbox.v1', 'items', v_items);
end $$;
revoke all on function public.claim_fam_contact_outbox(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_fam_contact_outbox(uuid, integer) to service_role;

create function public.complete_fam_contact_outbox(p_tenant_id uuid, p_outbox_id uuid, p_outcome text, p_provider_ref text, p_error text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.fam_contact_outbox%rowtype;
begin
  if p_outcome not in ('sent','failed') then raise exception 'invalid outcome' using errcode = '22023'; end if;
  select * into o from public.fam_contact_outbox where tenant_id = p_tenant_id and id = p_outbox_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if o.status = p_outcome then return jsonb_build_object('status', o.status, 'replayed', true); end if;
  if o.status <> 'claimed' then raise exception 'the message is %', o.status using errcode = 'P0409'; end if;
  -- once handed over, the verification code is not kept in the outbox
  update public.fam_contact_outbox set status = p_outcome, provider_ref = p_provider_ref, last_error = left(p_error, 300), lease_until = null, payload = payload - 'code', updated_at = now() where id = o.id;
  return jsonb_build_object('status', p_outcome, 'replayed', false);
end $$;
revoke all on function public.complete_fam_contact_outbox(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_fam_contact_outbox(uuid, uuid, text, text, text) to service_role;
