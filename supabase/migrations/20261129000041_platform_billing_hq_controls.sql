-- Platform billing controls: atomic, audited HQ changes and trial provisioning.
-- This does not read or write school fee/payment ledgers.

create table if not exists public.platform_billing_audit (
  id              uuid primary key default gen_random_uuid(),
  actor_user_id   uuid not null,
  action          text not null,
  resource_type   text not null,
  resource_id     text,
  before_json     jsonb not null default '{}'::jsonb,
  after_json      jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  constraint platform_billing_audit_before_object check (jsonb_typeof(before_json) = 'object'),
  constraint platform_billing_audit_after_object check (jsonb_typeof(after_json) = 'object')
);

create index if not exists idx_platform_billing_audit_resource
  on public.platform_billing_audit (resource_type, resource_id, created_at desc);

alter table public.platform_billing_audit enable row level security;
alter table public.platform_billing_audit force row level security;
revoke all on public.platform_billing_audit from public, anon, authenticated, service_role;
grant select on public.platform_billing_audit to service_role;

create or replace function private.billing_audit_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'platform_billing_audit is append-only' using errcode = '42501';
end $$;

drop trigger if exists trg_platform_billing_audit_immutable on public.platform_billing_audit;
create trigger trg_platform_billing_audit_immutable
  before update or delete on public.platform_billing_audit
  for each row execute function private.billing_audit_immutable();

create or replace function public.billing_hq_config_set(p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  old_row public.platform_billing_config%rowtype;
  new_row public.platform_billing_config%rowtype;
  v_name text;
  v_address text;
  v_gstin text;
  v_gst integer;
  v_before jsonb;
  v_after jsonb;
begin
  if not public.is_platform_admin(p_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if jsonb_typeof(p_data) <> 'object'
     or not (p_data ?& array['supplier_legal_name','supplier_address','supplier_gstin','gst_bps'])
     or p_data - array['supplier_legal_name','supplier_address','supplier_gstin','gst_bps'] <> '{}'::jsonb
     or coalesce(jsonb_typeof(p_data->'supplier_legal_name') not in ('string','null'), true)
     or coalesce(jsonb_typeof(p_data->'supplier_address') not in ('string','null'), true)
     or coalesce(jsonb_typeof(p_data->'supplier_gstin') not in ('string','null'), true) then
    raise exception 'invalid billing configuration fields' using errcode = '22023';
  end if;

  if jsonb_typeof(p_data->'gst_bps') <> 'number' or (p_data->>'gst_bps') !~ '^[0-9]+$' then
    raise exception 'gst_bps must be an integer' using errcode = '22023';
  end if;

  v_gst := (p_data->>'gst_bps')::integer;
  if v_gst < 0 or v_gst > 5000 then
    raise exception 'gst_bps must be between 0 and 5000' using errcode = '22023';
  end if;

  v_name := nullif(btrim(p_data->>'supplier_legal_name'), '');
  v_address := nullif(btrim(p_data->>'supplier_address'), '');
  v_gstin := nullif(upper(btrim(p_data->>'supplier_gstin')), '');

  if v_name is not null and length(v_name) > 200 then
    raise exception 'supplier name is too long' using errcode = '22023';
  end if;
  if v_address is not null and length(v_address) > 1000 then
    raise exception 'supplier address is too long' using errcode = '22023';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'GSTIN is not valid' using errcode = '22023';
  end if;

  select * into old_row from public.platform_billing_config where id = true for update;
  if not found then
    raise exception 'billing config row missing' using errcode = 'P0404';
  end if;

  v_before := jsonb_build_object(
    'supplier_legal_name', old_row.supplier_legal_name,
    'supplier_address', old_row.supplier_address,
    'supplier_gstin', old_row.supplier_gstin,
    'gst_bps', old_row.gst_bps
  );

  update public.platform_billing_config
     set supplier_legal_name = v_name,
         supplier_address = v_address,
         supplier_gstin = v_gstin,
         gst_bps = v_gst,
         updated_at = now()
   where id = true
   returning * into new_row;

  v_after := jsonb_build_object(
    'supplier_legal_name', new_row.supplier_legal_name,
    'supplier_address', new_row.supplier_address,
    'supplier_gstin', new_row.supplier_gstin,
    'gst_bps', new_row.gst_bps
  );

  if v_before is distinct from v_after then
    insert into public.platform_billing_audit (actor_user_id, action, resource_type, resource_id, before_json, after_json)
    values (p_actor, 'billing.config.updated', 'platform_billing_config', 'true', v_before, v_after);
  end if;

  return to_jsonb(new_row);
end $$;

create or replace function public.billing_hq_plan_set(p_actor uuid, p_plan_key text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.platform_plans%rowtype;
  v_plan_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_interval text;
  v_key text;
  v_amount bigint;
  v_price jsonb;
begin
  if not public.is_platform_admin(p_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if jsonb_typeof(p_data) <> 'object'
     or p_data = '{}'::jsonb
     or p_data - array['is_active','monthly_price_paise','annual_price_paise'] <> '{}'::jsonb then
    raise exception 'invalid plan fields' using errcode = '22023';
  end if;

  select * into p from public.platform_plans where plan_key = p_plan_key for update;
  if p.id is null then
    raise exception 'plan not found' using errcode = 'P0404';
  end if;

  v_plan_id := p.id;
  v_before := jsonb_build_object(
    'is_active', p.is_active,
    'prices', coalesce((
      select jsonb_object_agg(billing_interval, amount_paise)
      from public.platform_plan_prices
      where plan_id = v_plan_id
    ), '{}'::jsonb)
  );

  -- Apply explicit price updates first (null deletes only that interval's price)
  foreach v_key in array array['monthly_price_paise','annual_price_paise'] loop
    if p_data ? v_key then
      v_interval := case v_key when 'monthly_price_paise' then 'monthly' else 'annual' end;
      v_price := p_data->v_key;

      if jsonb_typeof(v_price) = 'null' then
        delete from public.platform_plan_prices
        where plan_id = v_plan_id and billing_interval = v_interval;
      else
        if jsonb_typeof(v_price) <> 'number' or (v_price #>> '{}') !~ '^[0-9]+$' then
          raise exception 'prices must be integer paise or null' using errcode = '22023';
        end if;
        v_amount := (v_price #>> '{}')::bigint;
        if v_amount < 1 or v_amount > 9000000000000000 then
          raise exception 'price is outside the supported range' using errcode = '22023';
        end if;
        insert into public.platform_plan_prices (plan_id, billing_interval, amount_paise, is_active)
        values (v_plan_id, v_interval, v_amount, true)
        on conflict (plan_id, billing_interval)
        do update set amount_paise = excluded.amount_paise, is_active = true;
      end if;
    end if;
  end loop;

  -- Toggle active status without wiping existing prices
  if p_data ? 'is_active' then
    if jsonb_typeof(p_data->'is_active') <> 'boolean' then
      raise exception 'is_active must be boolean' using errcode = '22023';
    end if;
    update public.platform_plans
       set is_active = (p_data->>'is_active')::boolean,
           updated_at = now()
     where id = v_plan_id;
  end if;

  select * into p from public.platform_plans where id = v_plan_id;

  -- Block leaving a self-serve plan active with zero prices (Enterprise stays contact-sales)
  if p.is_active
     and p.plan_key <> 'enterprise'
     and not exists (
       select 1 from public.platform_plan_prices
       where plan_id = v_plan_id and is_active = true
     ) then
    raise exception 'cannot activate a self-serve plan with no prices' using errcode = '22023';
  end if;

  v_after := jsonb_build_object(
    'is_active', p.is_active,
    'prices', coalesce((
      select jsonb_object_agg(billing_interval, amount_paise)
      from public.platform_plan_prices
      where plan_id = v_plan_id
    ), '{}'::jsonb)
  );

  if v_before is distinct from v_after then
    insert into public.platform_billing_audit (actor_user_id, action, resource_type, resource_id, before_json, after_json)
    values (p_actor, 'billing.plan.updated', 'platform_plan', p_plan_key, v_before, v_after);
  end if;

  return jsonb_build_object(
    'plan_key', p.plan_key,
    'is_active', p.is_active,
    'prices', coalesce((
      select jsonb_object_agg(billing_interval, amount_paise)
      from public.platform_plan_prices
      where plan_id = v_plan_id
    ), '{}'::jsonb)
  );
end $$;

create or replace function public.billing_create_trial(
  p_actor uuid,
  p_tenant_id uuid,
  p_plan_key text,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.platform_plans%rowtype;
  c public.platform_billing_config%rowtype;
  s public.tenant_subscriptions%rowtype;
  v_now timestamptz;
  v_end timestamptz;
begin
  if not public.is_platform_admin(p_actor) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into c from public.platform_billing_config where id = true;
  if coalesce(c.trial_days, 0) < 1 then
    raise exception 'trial provisioning is disabled' using errcode = '22023';
  end if;

  v_now := coalesce(p_now, now());
  v_end := v_now + make_interval(days => c.trial_days);

  select * into p from public.platform_plans where plan_key = p_plan_key;
  if p.id is null then
    raise exception 'plan not found' using errcode = 'P0404';
  end if;

  perform 1 from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0404';
  end if;

  if exists (select 1 from public.tenant_subscriptions where tenant_id = p_tenant_id)
     or exists (select 1 from public.platform_subscription_orders where tenant_id = p_tenant_id) then
    raise exception 'tenant already has subscription billing history' using errcode = 'P0409';
  end if;

  insert into public.tenant_subscriptions (tenant_id, plan_id, billing_interval, status, trial_ends_at)
  values (p_tenant_id, p.id, 'monthly', 'trial', v_end)
  returning * into s;

  perform private.billing_sync_entitlements(p_tenant_id, p.id, v_end, true);
  update public.tenants set status = 'trial' where id = p_tenant_id;

  insert into public.platform_billing_audit (actor_user_id, action, resource_type, resource_id, before_json, after_json)
  values (
    p_actor,
    'billing.trial.created',
    'tenant_subscription',
    s.id::text,
    '{}'::jsonb,
    jsonb_build_object('tenant_id', p_tenant_id, 'plan_key', p.plan_key, 'trial_ends_at', v_end)
  );

  return to_jsonb(s) || jsonb_build_object('plan_key', p.plan_key, 'trial_ends_at', v_end);
end $$;

create or replace function public.billing_invoice_get(p_tenant_id uuid, p_actor uuid, p_invoice_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  i public.platform_subscription_invoices%rowtype;
begin
  if not public.is_platform_admin(p_actor) then
    perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  end if;

  select * into i
  from public.platform_subscription_invoices
  where tenant_id = p_tenant_id and id = p_invoice_id;

  if i.id is null then
    raise exception 'invoice not found' using errcode = 'P0404';
  end if;

  return to_jsonb(i);
end $$;

revoke all on function public.billing_hq_config_set(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.billing_hq_plan_set(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.billing_create_trial(uuid, uuid, text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_invoice_get(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.billing_hq_config_set(uuid, jsonb) to service_role;
grant execute on function public.billing_hq_plan_set(uuid, text, jsonb) to service_role;
grant execute on function public.billing_create_trial(uuid, uuid, text, timestamptz) to service_role;
grant execute on function public.billing_invoice_get(uuid, uuid, uuid) to service_role;