-- M35: legal holds and second-person approval.
-- Export (the school's whole data leaving the platform), reinstatement and any erasure request need a second HQ person.
-- A legal hold is released by someone other than the person who placed it. Nothing here deletes data: an erasure
-- request can be recorded and refused, and cannot be approved until retention periods exist (retention_policies).

create table public.school_offboarding_holds (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id),
  reason         text not null check (length(btrim(reason)) > 0),
  reference      text not null check (length(btrim(reference)) > 0),
  placed_by      uuid not null,
  placed_at      timestamptz not null default now(),
  released_by    uuid,
  released_at    timestamptz,
  release_reason text,
  check ((released_at is null) = (released_by is null) and released_by is distinct from placed_by)
);
create index school_offboarding_holds_tenant_idx on public.school_offboarding_holds (tenant_id);

create table public.school_offboarding_approvals (
  id             uuid primary key default gen_random_uuid(),
  offboarding_id uuid not null references public.school_offboarding(id),
  tenant_id      uuid not null references public.tenants(id),
  action         text not null check (action in ('export', 'reinstate', 'erase')),
  reason         text not null check (length(btrim(reason)) > 0),
  requested_by   uuid not null,
  requested_at   timestamptz not null default now(),
  decision       text check (decision in ('approved', 'rejected')),
  decided_by     uuid,
  decided_at     timestamptz,
  used_at        timestamptz,
  check ((decision is null) = (decided_by is null) and decided_by is distinct from requested_by)
);
create index school_offboarding_approvals_tenant_idx on public.school_offboarding_approvals (tenant_id, offboarding_id);

-- A hold or approval can be completed once (released, decided, used). It cannot be rewritten or removed.
create function private.offboarding_controls_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'school_offboarding_holds' then
      if old.released_at is null and (to_jsonb(new) - array['released_by', 'released_at', 'release_reason']) = (to_jsonb(old) - array['released_by', 'released_at', 'release_reason']) then return new; end if;
    elsif old.used_at is null and (old.decision is null or (new.decision = old.decision and new.decided_by = old.decided_by and new.decided_at = old.decided_at))
      and (to_jsonb(new) - array['decision', 'decided_by', 'decided_at', 'used_at']) = (to_jsonb(old) - array['decision', 'decided_by', 'decided_at', 'used_at']) then return new;
    end if;
  end if;
  raise exception 'offboarding holds and approvals cannot be changed or removed' using errcode = '55000';
end $$;
create trigger school_offboarding_holds_guard before update or delete on public.school_offboarding_holds for each row execute function private.offboarding_controls_guard();
create trigger school_offboarding_holds_no_truncate before truncate on public.school_offboarding_holds for each statement execute function private.offboarding_controls_guard();
create trigger school_offboarding_approvals_guard before update or delete on public.school_offboarding_approvals for each row execute function private.offboarding_controls_guard();
create trigger school_offboarding_approvals_no_truncate before truncate on public.school_offboarding_approvals for each statement execute function private.offboarding_controls_guard();

alter table public.school_offboarding_holds enable row level security;
alter table public.school_offboarding_holds force row level security;
revoke all on public.school_offboarding_holds from public, anon, authenticated, service_role;
grant select on public.school_offboarding_holds to service_role;
alter table public.school_offboarding_approvals enable row level security;
alter table public.school_offboarding_approvals force row level security;
revoke all on public.school_offboarding_approvals from public, anon, authenticated, service_role;
grant select on public.school_offboarding_approvals to service_role;

create function public.hq_place_legal_hold(p_actor uuid, p_tenant_id uuid, p_reason text, p_reference text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.may_offboard_schools(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.school_offboarding_holds (tenant_id, reason, reference, placed_by) values (p_tenant_id, p_reason, p_reference, p_actor) returning id into v_id;
  perform private.audit(p_tenant_id, 'hq.legal_hold_placed', 'tenant', p_tenant_id::text, jsonb_build_object('hold', v_id, 'reference', p_reference), p_actor, 'platform_admin');
  return v_id;
end $$;

create function public.hq_release_legal_hold(p_actor uuid, p_tenant_id uuid, p_hold_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.school_offboarding_holds;
begin
  if not private.may_offboard_schools(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into h from public.school_offboarding_holds where id = p_hold_id and tenant_id = p_tenant_id and released_at is null for update;
  if not found then raise exception 'hold not found' using errcode = 'P0404'; end if;
  if h.placed_by = p_actor then raise exception 'a different person must release this hold' using errcode = 'P0409'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'a reason is required' using errcode = '22023'; end if;
  update public.school_offboarding_holds set released_by = p_actor, released_at = now(), release_reason = p_reason where id = h.id;
  perform private.audit(p_tenant_id, 'hq.legal_hold_released', 'tenant', p_tenant_id::text, jsonb_build_object('hold', h.id, 'reason', p_reason), p_actor, 'platform_admin');
end $$;

create function public.hq_request_offboarding_action(p_actor uuid, p_tenant_id uuid, p_action text, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding; v_id uuid;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  insert into public.school_offboarding_approvals (offboarding_id, tenant_id, action, reason, requested_by)
  values (v.id, v.tenant_id, p_action, p_reason, p_actor) returning id into v_id;
  perform private.offboarding_log(v, p_action || '_requested', p_actor, jsonb_build_object('request', v_id, 'reason', p_reason));
  return v_id;
end $$;

create function public.hq_decide_offboarding_action(p_actor uuid, p_tenant_id uuid, p_request_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.school_offboarding; r public.school_offboarding_approvals;
begin
  v := private.open_offboarding(p_actor, p_tenant_id);
  select * into r from public.school_offboarding_approvals where id = p_request_id and offboarding_id = v.id and decision is null for update;
  if not found then raise exception 'request not found or already decided' using errcode = 'P0404'; end if;
  if r.requested_by = p_actor then raise exception 'a different person must approve this request' using errcode = 'P0409'; end if;
  if p_approve and r.action = 'erase' then
    if exists (select 1 from public.school_offboarding_holds h where h.tenant_id = v.tenant_id and h.released_at is null) then
      raise exception 'this school is under a legal hold' using errcode = 'P0409';
    end if;
    if exists (select 1 from public.retention_policies p where p.period_months is null) then
      raise exception 'no approved retention schedule: erasure cannot be approved' using errcode = 'P0409';
    end if;
  end if;
  update public.school_offboarding_approvals set decision = case when p_approve then 'approved' else 'rejected' end, decided_by = p_actor, decided_at = now() where id = r.id;
  perform private.offboarding_log(v, r.action || case when p_approve then '_approved' else '_rejected' end, p_actor, jsonb_build_object('request', r.id));
end $$;

-- The requester carries out an approved action within 72 hours of the approval.
create function private.require_offboarding_approval(p_actor uuid, p_tenant_id uuid, p_action text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select a.id into v_id from public.school_offboarding_approvals a join public.school_offboarding o on o.id = a.offboarding_id and o.closed_at is null
    where a.tenant_id = p_tenant_id and a.action = p_action and a.decision = 'approved' and a.used_at is null
      and a.requested_by = p_actor and a.decided_at > now() - interval '72 hours'
    order by a.decided_at desc limit 1;
  if v_id is null then raise exception 'this needs approval from a second person first' using errcode = 'P0409'; end if;
  return v_id;
end $$;

-- Single use. (A separate function: the check must run even when no approval row exists.)
create function private.consume_offboarding_approval(p_actor uuid, p_tenant_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.require_offboarding_approval(p_actor, p_tenant_id, p_action);
begin
  update public.school_offboarding_approvals set used_at = now() where id = v_id;
end $$;

-- Add the check to the existing operations; stop if one of them no longer has the expected line.
do $mig$
declare r record; v_old text; v_new text;
begin
  for r in select * from (values
      ('public.hq_school_export_tables(uuid,uuid)', 'perform private.open_offboarding(p_actor, p_tenant_id);',
        'perform private.require_offboarding_approval(p_actor, p_tenant_id, ''export'');'),
      ('public.hq_school_export_rows(uuid,uuid,text,integer,bigint)', 'v := private.open_offboarding(p_actor, p_tenant_id);',
        'perform private.require_offboarding_approval(p_actor, p_tenant_id, ''export'');'),
      ('public.hq_record_school_export(uuid,uuid,text,integer,bigint)', 'v := private.open_offboarding(p_actor, p_tenant_id);',
        'perform private.consume_offboarding_approval(p_actor, p_tenant_id, ''export'');'),
      ('public.hq_reinstate_school(uuid,uuid,text)', 'v := private.open_offboarding(p_actor, p_tenant_id);',
        'perform private.consume_offboarding_approval(p_actor, p_tenant_id, ''reinstate'');')
    ) as t(fn, anchor, added)
  loop
    v_old := pg_get_functiondef(r.fn::regprocedure);
    v_new := replace(v_old, r.anchor, r.anchor || E'\n  ' || r.added);
    if v_new = v_old then raise exception 'cannot add the approval check to %', r.fn; end if;
    execute v_new;
  end loop;
end
$mig$;

revoke all on function private.offboarding_controls_guard() from public, anon, authenticated;
grant execute on function private.offboarding_controls_guard() to service_role;
revoke all on function private.require_offboarding_approval(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.require_offboarding_approval(uuid, uuid, text) to service_role;
revoke all on function private.consume_offboarding_approval(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.consume_offboarding_approval(uuid, uuid, text) to service_role;
revoke all on function public.hq_place_legal_hold(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.hq_place_legal_hold(uuid, uuid, text, text) to service_role;
revoke all on function public.hq_release_legal_hold(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.hq_release_legal_hold(uuid, uuid, uuid, text) to service_role;
revoke all on function public.hq_request_offboarding_action(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.hq_request_offboarding_action(uuid, uuid, text, text) to service_role;
revoke all on function public.hq_decide_offboarding_action(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.hq_decide_offboarding_action(uuid, uuid, uuid, boolean) to service_role;
