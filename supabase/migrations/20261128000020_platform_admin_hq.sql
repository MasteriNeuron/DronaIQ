-- Phase 8: founder HQ (platform_admins), HQ operations RPCs and atomic self-serve onboarding.
-- Platform admins are NOT tenant members: this table has no tenant_id and is reachable by service_role only.

create table public.platform_admins (
  user_id    uuid primary key,
  email      text not null,
  created_at timestamptz not null default now(),
  constraint platform_admins_email_lower check (email = lower(email))
);
create unique index platform_admins_email_idx on public.platform_admins (email);
alter table public.platform_admins enable row level security;
alter table public.platform_admins force  row level security;
revoke all on public.platform_admins from public, anon, authenticated;
grant select, insert, update, delete on public.platform_admins to service_role;

create function public.is_platform_admin(p_user_id uuid) returns boolean
language sql security definer set search_path = '' stable
as $$ select exists (select 1 from public.platform_admins where user_id = p_user_id) $$;

create function public.hq_overview() returns jsonb
language sql security definer set search_path = '' stable
as $$
  select jsonb_build_object(
    'trial',     (select count(*) from public.tenants where status = 'trial'),
    'active',    (select count(*) from public.tenants where status = 'active'),
    'suspended', (select count(*) from public.tenants where status = 'suspended'),
    'students',  (select count(*) from public.students where status = 'active'),
    'active_school_students', (select count(*) from public.students s join public.tenants t on t.id = s.tenant_id
                               where t.status = 'active' and s.status = 'active')
  )
$$;

create function public.hq_schools(p_search text default null) returns jsonb
language sql security definer set search_path = '' stable
as $$
  select coalesce(jsonb_agg(x order by x ->> 'created_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'name', t.name, 'city', t.city, 'state', t.state, 'board', t.board,
      'status', t.status, 'created_at', t.created_at,
      'students', (select count(*) from public.students s where s.tenant_id = t.id and s.status = 'active'),
      'trial_ends', (select max(e.valid_until) from public.tenant_entitlements e where e.tenant_id = t.id),
      'plugins', coalesce((select jsonb_agg(e.plugin_key order by e.plugin_key) from public.tenant_entitlements e
                           where e.tenant_id = t.id and e.enabled), '[]'::jsonb),
      'wa_balance', coalesce((select w.balance from public.tenant_wallets w
                              where w.tenant_id = t.id and w.wallet_type = 'whatsapp_credits'), 0)
    ) as x
    from public.tenants t
    where p_search is null or p_search = ''
       or t.name ilike '%' || replace(replace(p_search, '%', ''), '_', '') || '%'
       or t.slug ilike '%' || replace(replace(p_search, '%', ''), '_', '') || '%'
    order by t.created_at desc limit 200
  ) q
$$;

create function public.hq_set_tenant_status(p_actor uuid, p_tenant_id uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('trial', 'active', 'suspended') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.tenants set status = p_status::public.tenant_status where id = p_tenant_id;
  if not found then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  perform private.audit(p_tenant_id, 'hq.status_set', 'tenant', p_tenant_id::text, jsonb_build_object('status', p_status), p_actor, 'platform_admin');
end $$;

create function public.hq_extend_trial(p_actor uuid, p_tenant_id uuid, p_days int) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare v_until timestamptz;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 365 then raise exception 'days must be 1-365' using errcode = '22023'; end if;
  v_until := greatest(now(), coalesce((select max(valid_until) from public.tenant_entitlements where tenant_id = p_tenant_id), now())) + make_interval(days => p_days);
  update public.tenant_entitlements set valid_until = v_until where tenant_id = p_tenant_id and valid_until is not null;
  perform private.audit(p_tenant_id, 'hq.trial_extended', 'tenant', p_tenant_id::text, jsonb_build_object('days', p_days, 'until', v_until), p_actor, 'platform_admin');
  return v_until;
end $$;

create function public.hq_set_plugin(p_actor uuid, p_tenant_id uuid, p_plugin text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_plugin not in ('fee_recovery', 'principal_pulse', 'admission_crm', 'parent_ai', 'whatsapp_hub') then
    raise exception 'not a toggleable paid plugin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then raise exception 'tenant not found' using errcode = 'P0404'; end if;
  insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier)
  values (p_tenant_id, p_plugin, p_enabled, 'pro')
  on conflict (tenant_id, plugin_key) do update set enabled = excluded.enabled, valid_until = case when excluded.enabled then null else public.tenant_entitlements.valid_until end;
  perform private.audit(p_tenant_id, 'hq.plugin_set', 'plugin', p_plugin, jsonb_build_object('enabled', p_enabled), p_actor, 'platform_admin');
end $$;

create function public.hq_credit_wallet(p_actor uuid, p_tenant_id uuid, p_amount bigint, p_utr text, p_note text)
returns table (balance_after bigint, replayed boolean)
language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  if not public.is_platform_admin(p_actor) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000000 then raise exception 'invalid amount' using errcode = '22023'; end if;
  if p_utr is null or length(btrim(p_utr)) < 6 then raise exception 'UTR reference is required' using errcode = '22023'; end if;
  select * into r from public.wallet_credit(p_tenant_id, 'whatsapp_credits', p_amount,
    'Manual credit by HQ: ' || left(coalesce(p_note, ''), 200), 'hq-credit:' || lower(btrim(p_utr)), btrim(p_utr));
  perform private.audit(p_tenant_id, 'hq.wallet_credited', 'wallet', 'whatsapp_credits',
    jsonb_build_object('amount', p_amount, 'utr', btrim(p_utr), 'note', left(coalesce(p_note, ''), 200), 'replayed', r.replayed), p_actor, 'platform_admin');
  return query select r.balance_after, r.replayed;
end $$;

-- One school per self-serve account; the tenant and the principal membership commit together.
create function public.onboard_school(p_user_id uuid, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if p_user_id is null then raise exception 'user required' using errcode = '22023'; end if;
  if exists (select 1 from public.tenant_memberships where user_id = p_user_id and role = 'principal' and status = 'active') then
    raise exception 'account already has a school' using errcode = 'P0409';
  end if;
  v_id := public.provision_tenant(jsonb_set(p_payload, '{actor}', jsonb_build_object('user_id', p_user_id, 'role', 'principal')));
  insert into public.tenant_memberships (tenant_id, user_id, role, status) values (v_id, p_user_id, 'principal', 'active');
  return v_id;
end $$;

revoke all on function public.is_platform_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_platform_admin(uuid) to service_role;
revoke all on function public.hq_overview() from public, anon, authenticated;
grant execute on function public.hq_overview() to service_role;
revoke all on function public.hq_schools(text) from public, anon, authenticated;
grant execute on function public.hq_schools(text) to service_role;
revoke all on function public.hq_set_tenant_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.hq_set_tenant_status(uuid, uuid, text) to service_role;
revoke all on function public.hq_extend_trial(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.hq_extend_trial(uuid, uuid, int) to service_role;
revoke all on function public.hq_set_plugin(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.hq_set_plugin(uuid, uuid, text, boolean) to service_role;
revoke all on function public.hq_credit_wallet(uuid, uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.hq_credit_wallet(uuid, uuid, bigint, text, text) to service_role;
revoke all on function public.onboard_school(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.onboard_school(uuid, jsonb) to service_role;

-- Event-trigger helper must never be callable by API roles (PUBLIC grant was the advisor finding).
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
