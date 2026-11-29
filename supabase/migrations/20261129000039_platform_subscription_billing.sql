-- DronaIQ Platform Subscription Billing / 039 — what a school pays DronaIQ for the software.
--
-- Additive only, and deliberately separate from school fee collection: nothing here references student_invoices, fee_payments or any
-- school ledger, and a DronaIQ payment is told apart from a parent's fee payment by its own order table (and a Razorpay order note).
-- Invariants:
--  * Clients are SELECT-only; every write is a SECURITY DEFINER RPC (search_path pinned) executable by service_role only.
--  * Amounts are whole paise, computed here from the plan catalogue. A client never supplies a price.
--  * A plan is never activated by a checkout return; only a captured payment (verified webhook) does that, once.
--  * Supplier and tax details come from platform_billing_config. Nothing is invented: until the supplier name and address are set,
--    checkout refuses (P0418). GST is charged only when a rate is configured.
--  * Plans are seeded as DRAFT (inactive). The prices are illustrative placeholders for the business to confirm before switching on.
-- SQLSTATEs: P0404 not found, P0409 conflict or stale price, P0418 billing not configured, 22023 invalid, 42501 not allowed.

create sequence public.platform_invoice_seq;
create sequence public.platform_credit_note_seq;

create table public.platform_billing_config (
  id                      boolean primary key default true check (id),
  supplier_legal_name     text,
  supplier_address        text,
  supplier_gstin          text,
  gst_bps                 integer not null default 0,
  invoice_prefix          text not null default 'DQ',
  trial_days              integer not null default 14,
  grace_days              integer not null default 7,
  expiry_days_after_suspend integer not null default 60,
  recurring_enabled       boolean not null default false,
  updated_at              timestamptz not null default now(),
  constraint platform_billing_config_gst check (gst_bps between 0 and 10000),
  constraint platform_billing_config_gstin check (supplier_gstin is null or supplier_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  constraint platform_billing_config_days check (trial_days between 0 and 365 and grace_days between 0 and 90 and expiry_days_after_suspend between 0 and 730)
);
insert into public.platform_billing_config (id) values (true);

create table public.platform_plans (
  id                      uuid primary key default gen_random_uuid(),
  plan_key                text not null unique,
  name                    text not null,
  description             text not null default '',
  tier                    public.plan_tier not null,
  entitlement_plugin_keys text[] not null default '{}',
  features_json           jsonb not null default '[]'::jsonb,
  is_active               boolean not null default false,
  sort_order              integer not null default 100,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint platform_plans_key check (plan_key ~ '^[a-z0-9_]{2,40}$'),
  constraint platform_plans_features check (jsonb_typeof(features_json) = 'array')
);

create table public.platform_plan_prices (
  id             uuid primary key default gen_random_uuid(),
  plan_id        uuid not null references public.platform_plans(id) on delete cascade,
  billing_interval text not null,
  amount_paise   bigint not null,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  constraint platform_plan_prices_interval check (billing_interval in ('monthly', 'annual')),
  constraint platform_plan_prices_amount check (amount_paise > 0),
  constraint platform_plan_prices_one unique (plan_id, billing_interval)
);

create table public.tenant_subscriptions (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants(id) on delete cascade,
  plan_id              uuid not null references public.platform_plans(id),
  billing_interval     text not null,
  status               text not null default 'pending_payment',
  trial_ends_at        timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  grace_ends_at        timestamptz,
  suspended_at         timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at         timestamptz,
  cancel_reason        text,
  renewal_count        integer not null default 0,
  last_order_id        uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint tenant_subscriptions_one_per_tenant unique (tenant_id),
  constraint tenant_subscriptions_tenant_id_id unique (tenant_id, id),
  constraint tenant_subscriptions_status check (status in ('trial', 'pending_payment', 'active', 'past_due', 'grace_period', 'suspended', 'cancelled', 'expired')),
  constraint tenant_subscriptions_interval check (billing_interval in ('monthly', 'annual')),
  constraint tenant_subscriptions_period check (current_period_end is null or current_period_start is null or current_period_end > current_period_start)
);
create index tenant_subscriptions_status_idx on public.tenant_subscriptions (tenant_id, status);

create table public.platform_subscription_orders (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  purpose             text not null default 'dronaiq_subscription',
  plan_id             uuid not null references public.platform_plans(id),
  billing_interval    text not null,
  provider            text not null default 'razorpay',
  provider_order_id   text not null,
  provider_payment_id text,
  idempotency_key     text not null,
  amount_taxable_paise bigint not null,
  gst_bps             integer not null default 0,
  gst_paise           bigint not null default 0,
  total_paise         bigint not null,
  currency            text not null default 'INR',
  status              text not null default 'created',
  refunded_paise      bigint not null default 0,
  billing_json        jsonb not null,
  failure_reason      text,
  captured_at         timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint platform_orders_purpose check (purpose = 'dronaiq_subscription'),
  constraint platform_orders_provider check (provider = 'razorpay'),
  constraint platform_orders_status check (status in ('created', 'attempted', 'paid', 'failed', 'partially_refunded', 'refunded')),
  constraint platform_orders_interval check (billing_interval in ('monthly', 'annual')),
  constraint platform_orders_money check (amount_taxable_paise > 0 and gst_paise >= 0 and total_paise = amount_taxable_paise + gst_paise and refunded_paise >= 0 and refunded_paise <= total_paise),
  constraint platform_orders_currency check (currency = 'INR'),
  constraint platform_orders_billing check (jsonb_typeof(billing_json) = 'object'),
  constraint platform_orders_provider_order unique (provider, provider_order_id),
  constraint platform_orders_idem unique (tenant_id, idempotency_key),
  constraint platform_orders_tenant_id_id unique (tenant_id, id)
);
create index platform_orders_tenant_time_idx on public.platform_subscription_orders (tenant_id, created_at desc);
create index platform_orders_payment_idx on public.platform_subscription_orders (provider, provider_payment_id) where provider_payment_id is not null;

create table public.platform_subscription_invoices (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  order_id            uuid not null,
  invoice_no          text not null,
  issue_date          date not null,
  plan_name           text not null,
  billing_interval    text not null,
  period_start        timestamptz not null,
  period_end          timestamptz not null,
  taxable_paise       bigint not null,
  gst_bps             integer not null default 0,
  gst_paise           bigint not null default 0,
  total_paise         bigint not null,
  supplier_json       jsonb not null,
  customer_legal_name text not null,
  customer_address    text not null,
  customer_gstin      text,
  payment_reference   text,
  status              text not null default 'issued',
  credit_note_no      text,
  credit_note_paise   bigint not null default 0,
  credit_note_ref     text,
  created_at          timestamptz not null default now(),
  constraint platform_invoices_money check (taxable_paise > 0 and gst_paise >= 0 and total_paise = taxable_paise + gst_paise and credit_note_paise >= 0 and credit_note_paise <= total_paise),
  constraint platform_invoices_status check (status in ('issued', 'credited')),
  constraint platform_invoices_no unique (invoice_no),
  constraint platform_invoices_one_per_order unique (tenant_id, order_id),
  constraint platform_invoices_supplier check (jsonb_typeof(supplier_json) = 'object'),
  foreign key (tenant_id, order_id) references public.platform_subscription_orders (tenant_id, id) on delete cascade
);
create index platform_invoices_tenant_time_idx on public.platform_subscription_invoices (tenant_id, created_at desc);

create table public.platform_webhook_events (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null,
  event_id     text not null,
  tenant_id    uuid references public.tenants(id) on delete cascade,
  order_id     uuid,
  kind         text not null,
  outcome      text not null,
  received_at  timestamptz not null default now(),
  constraint platform_webhook_events_unique unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- RLS: select only
-- ---------------------------------------------------------------------------
alter table public.platform_billing_config       enable row level security;
alter table public.platform_billing_config       force  row level security;
alter table public.platform_plans                enable row level security;
alter table public.platform_plans                force  row level security;
alter table public.platform_plan_prices          enable row level security;
alter table public.platform_plan_prices          force  row level security;
alter table public.tenant_subscriptions          enable row level security;
alter table public.tenant_subscriptions          force  row level security;
alter table public.platform_subscription_orders  enable row level security;
alter table public.platform_subscription_orders  force  row level security;
alter table public.platform_subscription_invoices enable row level security;
alter table public.platform_subscription_invoices force  row level security;
alter table public.platform_webhook_events       enable row level security;
alter table public.platform_webhook_events       force  row level security;

revoke all on public.platform_billing_config, public.platform_plans, public.platform_plan_prices, public.tenant_subscriptions, public.platform_subscription_orders, public.platform_subscription_invoices, public.platform_webhook_events from public, anon, authenticated;
grant select on public.platform_plans, public.platform_plan_prices, public.tenant_subscriptions, public.platform_subscription_orders, public.platform_subscription_invoices to authenticated;
grant select on public.platform_billing_config, public.platform_webhook_events to authenticated;
grant select, insert, update, delete on public.platform_billing_config, public.platform_plans, public.platform_plan_prices, public.tenant_subscriptions, public.platform_subscription_orders, public.platform_subscription_invoices, public.platform_webhook_events to service_role;
grant usage on sequence public.platform_invoice_seq, public.platform_credit_note_seq to service_role;

-- supplier details and webhook bookkeeping are never readable by a signed-in client; the policy exists so that is explicit
create policy platform_billing_config_none on public.platform_billing_config for select to authenticated using (false);
create policy platform_webhook_events_none on public.platform_webhook_events for select to authenticated using (false);
create policy platform_plans_select on public.platform_plans for select to authenticated using (is_active);
create policy platform_plan_prices_select on public.platform_plan_prices for select to authenticated using (is_active and exists (select 1 from public.platform_plans p where p.id = plan_id and p.is_active));
create policy tenant_subscriptions_select on public.tenant_subscriptions for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal']));
create policy platform_orders_select on public.platform_subscription_orders for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal']));
create policy platform_invoices_select on public.platform_subscription_invoices for select to authenticated using (private.member_role_in(tenant_id, array['super_admin', 'principal']));

-- Draft catalogue. Inactive until the business confirms names, entitlements and prices; amounts below are placeholders in paise.
insert into public.platform_plans (plan_key, name, description, tier, entitlement_plugin_keys, features_json, sort_order) values
  ('base_os', 'Base OS', 'Core school operating system with the public website and compliance.', 'starter', array['website_core', 'cbse_disclosure', 'dpdp_vault'], '["School website","CBSE mandatory disclosure","DPDP consent vault"]'::jsonb, 10),
  ('growth', 'Growth', 'Adds fee recovery, admissions and the principal dashboard.', 'pro', array['website_core', 'cbse_disclosure', 'dpdp_vault', 'fee_recovery', 'admission_crm', 'principal_pulse', 'attendance_adms'], '["Everything in Base OS","Fee recovery","Admission CRM","Principal Pulse","Biometric attendance"]'::jsonb, 20),
  ('operations', 'Operations', 'Adds metered messaging and the parent assistant.', 'pro', array['website_core', 'cbse_disclosure', 'dpdp_vault', 'fee_recovery', 'admission_crm', 'principal_pulse', 'attendance_adms', 'whatsapp_hub', 'parent_ai'], '["Everything in Growth","WhatsApp hub","Parent AI assistant"]'::jsonb, 30),
  ('enterprise', 'Enterprise / Trust', 'Multi-campus and trust-level deployments. Priced by agreement.', 'enterprise', array['website_core', 'cbse_disclosure', 'dpdp_vault', 'fee_recovery', 'admission_crm', 'principal_pulse', 'attendance_adms', 'whatsapp_hub', 'parent_ai'], '["Everything in Operations","Multi-campus","Dedicated support"]'::jsonb, 40);
insert into public.platform_plan_prices (plan_id, billing_interval, amount_paise)
  select p.id, v.i, v.a from public.platform_plans p join (values ('base_os', 'monthly', 499900::bigint), ('base_os', 'annual', 4999000::bigint), ('growth', 'monthly', 999900::bigint), ('growth', 'annual', 9999000::bigint),
    ('operations', 'monthly', 1999900::bigint), ('operations', 'annual', 19999000::bigint)) v(k, i, a) on v.k = p.plan_key;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.billing_fy(p_at timestamptz) returns text language sql immutable set search_path = ''
as $$ select lpad((case when extract(month from p_at at time zone 'Asia/Kolkata') >= 4 then extract(year from p_at at time zone 'Asia/Kolkata') else extract(year from p_at at time zone 'Asia/Kolkata') - 1 end)::int % 100 || '', 2, '0')
          || '-' || lpad(((case when extract(month from p_at at time zone 'Asia/Kolkata') >= 4 then extract(year from p_at at time zone 'Asia/Kolkata') else extract(year from p_at at time zone 'Asia/Kolkata') - 1 end)::int + 1) % 100 || '', 2, '0'); $$;

-- Switches a plan's plugins on (or off) for a school. Only entitlements this subscription granted are ever switched off by it.
create function private.billing_sync_entitlements(p_tenant_id uuid, p_plan_id uuid, p_valid_until timestamptz, p_enable boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare p public.platform_plans%rowtype;
begin
  select * into p from public.platform_plans where id = p_plan_id;
  update public.tenant_entitlements set enabled = false
   where tenant_id = p_tenant_id and config->>'granted_by' = 'dronaiq_subscription' and plugin_key <> all (coalesce(case when p_enable then p.entitlement_plugin_keys end, '{}'));
  if p_enable then
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled, plan_tier, config, valid_until)
    select p_tenant_id, k, true, p.tier, jsonb_build_object('granted_by', 'dronaiq_subscription', 'plan_key', p.plan_key), p_valid_until
      from unnest(p.entitlement_plugin_keys) k where exists (select 1 from public.plugin_catalog c where c.key = k)
    on conflict (tenant_id, plugin_key) do update set enabled = true, plan_tier = excluded.plan_tier, valid_until = excluded.valid_until,
      config = public.tenant_entitlements.config || jsonb_build_object('granted_by', 'dronaiq_subscription', 'plan_key', p.plan_key);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Catalogue and quote
-- ---------------------------------------------------------------------------
create function public.billing_plans_list()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'gst_bps', (select gst_bps from public.platform_billing_config),
    'billing_ready', (select supplier_legal_name is not null and supplier_address is not null from public.platform_billing_config),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('plan_key', p.plan_key, 'name', p.name, 'description', p.description, 'tier', p.tier, 'features', p.features_json, 'sort_order', p.sort_order,
        'prices', coalesce((select jsonb_agg(jsonb_build_object('interval', x.billing_interval, 'taxable_paise', x.amount_paise) order by x.billing_interval) from public.platform_plan_prices x where x.plan_id = p.id and x.is_active), '[]'::jsonb)) order by p.sort_order)
      from public.platform_plans p where p.is_active), '[]'::jsonb));
$$;

-- The one place a price is worked out. Orders re-run this and must agree with what the caller was shown.
create function public.billing_quote(p_plan_key text, p_interval text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare p public.platform_plans%rowtype; x public.platform_plan_prices%rowtype; c public.platform_billing_config%rowtype; v_gst bigint;
begin
  if p_interval not in ('monthly', 'annual') then raise exception 'interval must be monthly or annual' using errcode = '22023'; end if;
  select * into p from public.platform_plans where plan_key = p_plan_key and is_active;
  if p.id is null then raise exception 'plan not found' using errcode = 'P0404'; end if;
  select * into x from public.platform_plan_prices where plan_id = p.id and billing_interval = p_interval and is_active;
  if x.id is null then raise exception 'this plan is not sold online; please contact sales' using errcode = '22023'; end if;
  select * into c from public.platform_billing_config;
  v_gst := (x.amount_paise * c.gst_bps + 5000) / 10000;
  return jsonb_build_object('plan_id', p.id, 'plan_key', p.plan_key, 'plan_name', p.name, 'interval', p_interval, 'taxable_paise', x.amount_paise, 'gst_bps', c.gst_bps, 'gst_paise', v_gst, 'total_paise', x.amount_paise + v_gst);
end $$;

-- ---------------------------------------------------------------------------
-- Checkout
-- ---------------------------------------------------------------------------
create function public.billing_create_order(p_tenant_id uuid, p_actor uuid, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare q jsonb; c public.platform_billing_config%rowtype; o public.platform_subscription_orders%rowtype; b jsonb := p_data->'billing'; v_sub public.tenant_subscriptions%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into c from public.platform_billing_config;
  if c.supplier_legal_name is null or c.supplier_address is null then raise exception 'billing is not configured yet' using errcode = 'P0418'; end if;
  q := public.billing_quote(p_data->>'plan_key', p_data->>'interval');
  if (p_data->>'expected_total_paise')::bigint is distinct from (q->>'total_paise')::bigint then raise exception 'the price changed; reload the plans' using errcode = 'P0409'; end if;
  if length(btrim(coalesce(b->>'legal_name', ''))) < 2 or length(btrim(coalesce(b->>'address', ''))) < 5 then raise exception 'legal name and billing address are required' using errcode = '22023'; end if;
  if nullif(b->>'gstin', '') is not null and (b->>'gstin') !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then raise exception 'GSTIN is not valid' using errcode = '22023'; end if;

  select * into o from public.platform_subscription_orders where tenant_id = p_tenant_id and idempotency_key = p_data->>'idempotency_key';
  if o.id is not null then
    if o.plan_id <> (q->>'plan_id')::uuid or o.billing_interval <> q->>'interval' or o.total_paise <> (q->>'total_paise')::bigint then raise exception 'that request key was used for a different order' using errcode = 'P0409'; end if;
    return to_jsonb(o) || jsonb_build_object('replayed', true);
  end if;
  insert into public.platform_subscription_orders (tenant_id, plan_id, billing_interval, provider_order_id, idempotency_key, amount_taxable_paise, gst_bps, gst_paise, total_paise, billing_json, created_by)
  values (p_tenant_id, (q->>'plan_id')::uuid, q->>'interval', p_data->>'provider_order_id', p_data->>'idempotency_key', (q->>'taxable_paise')::bigint, (q->>'gst_bps')::integer, (q->>'gst_paise')::bigint, (q->>'total_paise')::bigint,
          jsonb_build_object('legal_name', btrim(b->>'legal_name'), 'address', btrim(b->>'address'), 'gstin', nullif(b->>'gstin', '')), p_actor) returning * into o;
  select * into v_sub from public.tenant_subscriptions where tenant_id = p_tenant_id;
  if v_sub.id is null then
    insert into public.tenant_subscriptions (tenant_id, plan_id, billing_interval, status) values (p_tenant_id, o.plan_id, o.billing_interval, 'pending_payment');
  end if;
  perform private.audit(p_tenant_id, 'billing.order_created', 'platform_subscription_order', o.id::text, jsonb_build_object('plan_key', q->>'plan_key', 'interval', q->>'interval', 'total_paise', o.total_paise), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return to_jsonb(o) || jsonb_build_object('replayed', false);
end $$;

create function public.billing_order_get(p_tenant_id uuid, p_actor uuid, p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into o from public.platform_subscription_orders where tenant_id = p_tenant_id and id = p_order_id;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  return to_jsonb(o);
end $$;

create function public.billing_order_by_provider(p_tenant_id uuid, p_actor uuid, p_provider_order_id text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into o from public.platform_subscription_orders where tenant_id = p_tenant_id and provider = 'razorpay' and provider_order_id = p_provider_order_id;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  return to_jsonb(o);
end $$;

create function public.billing_order_by_key(p_tenant_id uuid, p_actor uuid, p_idempotency_key text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into o from public.platform_subscription_orders where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
  return case when o.id is null then null else to_jsonb(o) end;
end $$;

-- Checkout return (signature already verified by the caller): remember the payment id, nothing more. This never activates a plan.
create function public.billing_order_attempt(p_tenant_id uuid, p_order_id uuid, p_provider_payment_id text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype;
begin
  update public.platform_subscription_orders set status = 'attempted', provider_payment_id = p_provider_payment_id, updated_at = now()
   where tenant_id = p_tenant_id and id = p_order_id and status = 'created' and provider_payment_id is null returning * into o;
  if o.id is null then select * into o from public.platform_subscription_orders where tenant_id = p_tenant_id and id = p_order_id; end if;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  return to_jsonb(o);
end $$;

-- ---------------------------------------------------------------------------
-- Webhook outcomes
-- ---------------------------------------------------------------------------
create function public.billing_owns_order(p_provider_order_id text, p_provider_payment_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.platform_subscription_orders where provider = 'razorpay' and (provider_order_id = p_provider_order_id or (p_provider_payment_id is not null and provider_payment_id = p_provider_payment_id)));
$$;

create function public.billing_record_capture(p_provider_order_id text, p_provider_payment_id text, p_amount_paise bigint, p_event_id text, p_now timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype; p public.platform_plans%rowtype; c public.platform_billing_config%rowtype; s public.tenant_subscriptions%rowtype;
        v_start timestamptz; v_end timestamptz; v_inv text;
begin
  select * into o from public.platform_subscription_orders where provider = 'razorpay' and provider_order_id = p_provider_order_id for update;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  insert into public.platform_webhook_events (provider, event_id, tenant_id, order_id, kind, outcome) values ('razorpay', p_event_id, o.tenant_id, o.id, 'capture', 'received') on conflict do nothing;
  if o.status in ('paid', 'partially_refunded', 'refunded') then return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', o.status, 'replayed', true, 'activated', false); end if;
  if p_amount_paise is distinct from o.total_paise then
    update public.platform_subscription_orders set status = 'failed', failure_reason = 'amount_mismatch', provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id), updated_at = p_now where id = o.id;
    perform private.audit(o.tenant_id, 'billing.capture_amount_mismatch', 'platform_subscription_order', o.id::text, jsonb_build_object('expected_paise', o.total_paise, 'received_paise', p_amount_paise, 'event_id', p_event_id), null, 'system');
    return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'failed', 'replayed', false, 'activated', false, 'mismatch', true);
  end if;

  select * into p from public.platform_plans where id = o.plan_id;
  select * into c from public.platform_billing_config;
  select * into s from public.tenant_subscriptions where tenant_id = o.tenant_id for update;
  -- a renewal of the same plan before it ends extends it; anything else starts now (no proration)
  v_start := case when s.id is not null and s.status = 'active' and s.plan_id = o.plan_id and s.current_period_end > p_now then s.current_period_end else p_now end;
  v_end := v_start + case o.billing_interval when 'monthly' then interval '1 month' else interval '1 year' end;
  if s.id is null then
    insert into public.tenant_subscriptions (tenant_id, plan_id, billing_interval, status, current_period_start, current_period_end, renewal_count, last_order_id)
    values (o.tenant_id, o.plan_id, o.billing_interval, 'active', v_start, v_end, 0, o.id);
  else
    update public.tenant_subscriptions set plan_id = o.plan_id, billing_interval = o.billing_interval, status = 'active', current_period_start = v_start, current_period_end = v_end, grace_ends_at = null, suspended_at = null,
           cancel_at_period_end = false, cancelled_at = null, cancel_reason = null, renewal_count = case when s.status = 'pending_payment' then s.renewal_count else s.renewal_count + 1 end, last_order_id = o.id, updated_at = p_now
     where id = s.id;
  end if;
  perform private.billing_sync_entitlements(o.tenant_id, o.plan_id, v_end, true);
  update public.tenants set status = 'active' where id = o.tenant_id and status = 'trial';
  update public.platform_subscription_orders set status = 'paid', provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id), captured_at = p_now, updated_at = p_now where id = o.id;

  v_inv := c.invoice_prefix || '/' || private.billing_fy(p_now) || '/' || lpad(nextval('public.platform_invoice_seq')::text, 6, '0');
  insert into public.platform_subscription_invoices (tenant_id, order_id, invoice_no, issue_date, plan_name, billing_interval, period_start, period_end, taxable_paise, gst_bps, gst_paise, total_paise, supplier_json,
                                                      customer_legal_name, customer_address, customer_gstin, payment_reference)
  values (o.tenant_id, o.id, v_inv, (p_now at time zone 'Asia/Kolkata')::date, p.name, o.billing_interval, v_start, v_end, o.amount_taxable_paise, o.gst_bps, o.gst_paise, o.total_paise,
          jsonb_build_object('legal_name', c.supplier_legal_name, 'address', c.supplier_address, 'gstin', c.supplier_gstin),
          o.billing_json->>'legal_name', o.billing_json->>'address', o.billing_json->>'gstin', coalesce(p_provider_payment_id, o.provider_payment_id));
  update public.platform_webhook_events set outcome = 'activated' where provider = 'razorpay' and event_id = p_event_id;
  perform private.audit(o.tenant_id, 'billing.subscription_activated', 'platform_subscription_order', o.id::text, jsonb_build_object('plan_key', p.plan_key, 'interval', o.billing_interval, 'period_end', v_end, 'invoice_no', v_inv, 'event_id', p_event_id), null, 'system');
  return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', 'paid', 'replayed', false, 'activated', true, 'invoice_no', v_inv, 'period_end', v_end);
end $$;

create function public.billing_record_failure(p_provider_order_id text, p_provider_payment_id text, p_reason text, p_event_id text, p_now timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype; v_changed boolean := false;
begin
  select * into o from public.platform_subscription_orders where provider = 'razorpay' and provider_order_id = p_provider_order_id for update;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  insert into public.platform_webhook_events (provider, event_id, tenant_id, order_id, kind, outcome) values ('razorpay', p_event_id, o.tenant_id, o.id, 'failure', 'received') on conflict do nothing;
  -- an order that is already paid (or refunded) is never moved back: Razorpay lets a customer retry on the same order
  if o.status in ('created', 'attempted') then
    update public.platform_subscription_orders set status = 'failed', failure_reason = left(coalesce(p_reason, 'payment_failed'), 60), provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id), updated_at = p_now where id = o.id;
    v_changed := true;
    perform private.audit(o.tenant_id, 'billing.payment_failed', 'platform_subscription_order', o.id::text, jsonb_build_object('reason', left(coalesce(p_reason, 'payment_failed'), 60), 'event_id', p_event_id), null, 'system');
  end if;
  return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', case when v_changed then 'failed' else o.status end, 'changed', v_changed);
end $$;

create function public.billing_record_refund(p_provider_payment_id text, p_provider_refund_id text, p_amount_paise bigint, p_event_id text, p_now timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare o public.platform_subscription_orders%rowtype; c public.platform_billing_config%rowtype; v_n integer; v_total bigint; v_cn text; s public.tenant_subscriptions%rowtype;
begin
  select * into o from public.platform_subscription_orders where provider = 'razorpay' and provider_payment_id = p_provider_payment_id for update;
  if o.id is null then raise exception 'order not found' using errcode = 'P0404'; end if;
  insert into public.platform_webhook_events (provider, event_id, tenant_id, order_id, kind, outcome) values ('razorpay', p_event_id, o.tenant_id, o.id, 'refund', 'received') on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', o.status, 'replayed', true); end if;
  if o.status not in ('paid', 'partially_refunded') then raise exception 'only a paid order can be refunded' using errcode = 'P0409'; end if;
  v_total := o.refunded_paise + p_amount_paise;
  if p_amount_paise <= 0 or v_total > o.total_paise then raise exception 'refund exceeds what was paid' using errcode = '22023'; end if;
  select * into c from public.platform_billing_config;
  update public.platform_subscription_orders set refunded_paise = v_total, status = case when v_total = total_paise then 'refunded' else 'partially_refunded' end, updated_at = p_now where id = o.id;
  v_cn := c.invoice_prefix || '/CN/' || private.billing_fy(p_now) || '/' || lpad(nextval('public.platform_credit_note_seq')::text, 6, '0');
  update public.platform_subscription_invoices set credit_note_no = coalesce(credit_note_no, v_cn), credit_note_paise = v_total, credit_note_ref = p_provider_refund_id, status = 'credited' where tenant_id = o.tenant_id and order_id = o.id;
  select * into s from public.tenant_subscriptions where tenant_id = o.tenant_id for update;
  -- a full refund of the order that paid for the current period ends that access (data is kept)
  if v_total = o.total_paise and s.id is not null and s.last_order_id = o.id and s.status in ('active', 'past_due', 'grace_period') then
    update public.tenant_subscriptions set status = 'cancelled', cancelled_at = p_now, cancel_reason = 'refunded', updated_at = p_now where id = s.id;
    perform private.billing_sync_entitlements(o.tenant_id, s.plan_id, null, false);
  end if;
  update public.platform_webhook_events set outcome = 'refunded' where provider = 'razorpay' and event_id = p_event_id;
  perform private.audit(o.tenant_id, 'billing.refund_recorded', 'platform_subscription_order', o.id::text, jsonb_build_object('amount_paise', p_amount_paise, 'refund_id', p_provider_refund_id, 'refunded_total_paise', v_total), null, 'system');
  return jsonb_build_object('order_id', o.id, 'tenant_id', o.tenant_id, 'status', case when v_total = o.total_paise then 'refunded' else 'partially_refunded' end, 'replayed', false);
end $$;

-- ---------------------------------------------------------------------------
-- Reading, cancelling, lifecycle
-- ---------------------------------------------------------------------------
create function public.billing_subscription_get(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare s public.tenant_subscriptions%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into s from public.tenant_subscriptions where tenant_id = p_tenant_id;
  return jsonb_build_object(
    'subscription', case when s.id is null then null else to_jsonb(s) || jsonb_build_object('plan_key', (select plan_key from public.platform_plans where id = s.plan_id), 'plan_name', (select name from public.platform_plans where id = s.plan_id)) end,
    'orders', coalesce((select jsonb_agg(to_jsonb(x) - 'billing_json' order by x.created_at desc) from (select * from public.platform_subscription_orders where tenant_id = p_tenant_id order by created_at desc limit 20) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from (select * from public.platform_subscription_invoices where tenant_id = p_tenant_id order by created_at desc limit 20) i), '[]'::jsonb));
end $$;

create function public.billing_cancel(p_tenant_id uuid, p_actor uuid, p_now timestamptz, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare s public.tenant_subscriptions%rowtype;
begin
  perform private.fin_require_role(p_tenant_id, p_actor, array['super_admin', 'principal']);
  select * into s from public.tenant_subscriptions where tenant_id = p_tenant_id for update;
  if s.id is null or s.status in ('cancelled', 'expired') then raise exception 'there is no subscription to cancel' using errcode = 'P0409'; end if;
  if s.status in ('trial', 'pending_payment') then
    update public.tenant_subscriptions set status = 'cancelled', cancelled_at = p_now, cancel_reason = left(p_reason, 300), updated_at = p_now where id = s.id returning * into s;
  else
    -- paid access runs to the end of the period it was paid for; nothing is deleted and no money is returned automatically
    update public.tenant_subscriptions set cancel_at_period_end = true, cancelled_at = coalesce(cancelled_at, p_now), cancel_reason = left(p_reason, 300), updated_at = p_now where id = s.id returning * into s;
  end if;
  perform private.audit(p_tenant_id, 'billing.cancellation_recorded', 'tenant_subscription', s.id::text, jsonb_build_object('status', s.status, 'ends', s.current_period_end), p_actor, private.fin_actor_role(p_tenant_id, p_actor));
  return to_jsonb(s);
end $$;

-- Daily sweep. Every change is a function of the dates and the settings, so running it twice in a row changes nothing the second time.
create function public.billing_lifecycle_run(p_now timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.platform_billing_config%rowtype; s record; n_cancel integer := 0; n_due integer := 0; n_susp integer := 0; n_exp integer := 0; n_trial integer := 0;
begin
  select * into c from public.platform_billing_config;
  for s in select * from public.tenant_subscriptions where status = 'active' and current_period_end <= p_now for update loop
    if s.cancel_at_period_end then
      update public.tenant_subscriptions set status = 'cancelled', updated_at = p_now where id = s.id; perform private.billing_sync_entitlements(s.tenant_id, s.plan_id, null, false); n_cancel := n_cancel + 1;
    else
      update public.tenant_subscriptions set status = 'past_due', grace_ends_at = s.current_period_end + make_interval(days => c.grace_days), updated_at = p_now where id = s.id;
      perform private.billing_sync_entitlements(s.tenant_id, s.plan_id, s.current_period_end + make_interval(days => c.grace_days), true); n_due := n_due + 1;
    end if;
  end loop;
  for s in select * from public.tenant_subscriptions where status = 'trial' and trial_ends_at <= p_now for update loop
    update public.tenant_subscriptions set status = 'grace_period', grace_ends_at = s.trial_ends_at + make_interval(days => c.grace_days), updated_at = p_now where id = s.id; n_trial := n_trial + 1;
  end loop;
  for s in select * from public.tenant_subscriptions where status in ('past_due', 'grace_period') and grace_ends_at <= p_now for update loop
    update public.tenant_subscriptions set status = 'suspended', suspended_at = p_now, updated_at = p_now where id = s.id; perform private.billing_sync_entitlements(s.tenant_id, s.plan_id, null, false); n_susp := n_susp + 1;
  end loop;
  for s in select * from public.tenant_subscriptions where status = 'suspended' and suspended_at + make_interval(days => c.expiry_days_after_suspend) <= p_now for update loop
    update public.tenant_subscriptions set status = 'expired', updated_at = p_now where id = s.id; n_exp := n_exp + 1;
  end loop;
  return jsonb_build_object('cancelled', n_cancel, 'past_due', n_due, 'trial_lapsed', n_trial, 'suspended', n_susp, 'expired', n_exp);
end $$;

-- Platform HQ numbers, straight from the records. The caller (an HQ-only route) has already proved the user is a platform admin.
create function public.billing_hq_overview(p_now timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'as_of', p_now,
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.tenant_subscriptions group by status) x), '{}'::jsonb),
    'paying_schools', (select count(*) from public.tenant_subscriptions s where s.status in ('active', 'past_due', 'grace_period')
        and exists (select 1 from public.platform_subscription_orders o where o.tenant_id = s.tenant_id and o.status in ('paid', 'partially_refunded') and o.total_paise > o.refunded_paise)),
    'revenue_paise', coalesce((select sum(total_paise - refunded_paise) from public.platform_subscription_orders where status in ('paid', 'partially_refunded', 'refunded')), 0),
    'taxable_revenue_paise', coalesce((select sum(amount_taxable_paise) from public.platform_subscription_orders where status in ('paid', 'partially_refunded')), 0),
    'refunded_paise', coalesce((select sum(refunded_paise) from public.platform_subscription_orders), 0),
    'failed_payments_30d', (select count(*) from public.platform_subscription_orders where status = 'failed' and updated_at >= p_now - interval '30 days'),
    'upcoming_renewals', coalesce((select jsonb_agg(jsonb_build_object('tenant_id', y.tenant_id, 'school', y.name, 'plan', y.plan_name, 'renews_on', y.current_period_end, 'cancels', y.cancel_at_period_end) order by y.current_period_end)
        from (select s.tenant_id, t.name, p.name plan_name, s.current_period_end, s.cancel_at_period_end from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id join public.platform_plans p on p.id = s.plan_id
               where s.status = 'active' and s.current_period_end between p_now and p_now + interval '30 days' order by s.current_period_end limit 25) y), '[]'::jsonb),
    'plan_distribution', coalesce((select jsonb_agg(jsonb_build_object('plan_key', plan_key, 'name', name, 'schools', n) order by n desc) from (select p.plan_key, p.name, count(*) n from public.tenant_subscriptions s join public.platform_plans p on p.id = s.plan_id
               where s.status in ('active', 'past_due', 'grace_period') group by p.plan_key, p.name) z), '[]'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- Privileges: service_role only
-- ---------------------------------------------------------------------------
revoke all on function private.billing_fy(timestamptz) from public, anon, authenticated;
revoke all on function private.billing_sync_entitlements(uuid, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.billing_plans_list() from public, anon, authenticated;
revoke all on function public.billing_quote(text, text) from public, anon, authenticated;
revoke all on function public.billing_create_order(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.billing_order_get(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_order_by_key(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.billing_order_by_provider(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.billing_order_attempt(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.billing_owns_order(text, text) from public, anon, authenticated;
revoke all on function public.billing_record_capture(text, text, bigint, text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_record_failure(text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_record_refund(text, text, bigint, text, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_subscription_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_cancel(uuid, uuid, timestamptz, text) from public, anon, authenticated;
revoke all on function public.billing_lifecycle_run(timestamptz) from public, anon, authenticated;
revoke all on function public.billing_hq_overview(timestamptz) from public, anon, authenticated;
grant execute on function private.billing_fy(timestamptz) to service_role;
grant execute on function private.billing_sync_entitlements(uuid, uuid, timestamptz, boolean) to service_role;
grant execute on function public.billing_plans_list() to service_role;
grant execute on function public.billing_quote(text, text) to service_role;
grant execute on function public.billing_create_order(uuid, uuid, jsonb) to service_role;
grant execute on function public.billing_order_get(uuid, uuid, uuid) to service_role;
grant execute on function public.billing_order_by_key(uuid, uuid, text) to service_role;
grant execute on function public.billing_order_by_provider(uuid, uuid, text) to service_role;
grant execute on function public.billing_order_attempt(uuid, uuid, text) to service_role;
grant execute on function public.billing_owns_order(text, text) to service_role;
grant execute on function public.billing_record_capture(text, text, bigint, text, timestamptz) to service_role;
grant execute on function public.billing_record_failure(text, text, text, text, timestamptz) to service_role;
grant execute on function public.billing_record_refund(text, text, bigint, text, timestamptz) to service_role;
grant execute on function public.billing_subscription_get(uuid, uuid) to service_role;
grant execute on function public.billing_cancel(uuid, uuid, timestamptz, text) to service_role;
grant execute on function public.billing_lifecycle_run(timestamptz) to service_role;
grant execute on function public.billing_hq_overview(timestamptz) to service_role;
