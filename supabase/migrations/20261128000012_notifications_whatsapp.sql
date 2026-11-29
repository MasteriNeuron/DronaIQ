-- DronaIQ Phase 4 / 012 — Core notifications + optional WhatsApp integration (WABA per school) + event-bus consumer RPCs.
-- Activation lives in tenant_entitlements ('whatsapp_hub'); there is deliberately no school_integrations table.

create type public.notification_channel as enum ('whatsapp', 'sms', 'email', 'in_app');
create type public.message_category      as enum ('utility', 'marketing', 'authentication', 'service');
create type public.message_status        as enum ('queued', 'blocked_low_balance', 'sent', 'delivered', 'read', 'failed');
create type public.whatsapp_account_status as enum ('pending', 'verified', 'disabled');
create type public.template_status       as enum ('draft', 'pending', 'approved', 'rejected');
create type public.webhook_status        as enum ('received', 'processed', 'ignored', 'failed');

-- Event Notification Preferences: which event goes to whom on which channel. Opt-in (enabled defaults to false).
create table public.notification_preferences (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  event_type      text not null,
  audience        text not null,
  channel         public.notification_channel not null,
  enabled         boolean not null default false,
  template_key    text,
  -- Fixed recipient for principal/staff audiences. Parent recipients come from the event payload.
  recipient_phone text,
  updated_at      timestamptz not null default now(),
  constraint notification_preferences_unique unique (tenant_id, event_type, audience, channel),
  constraint notification_preferences_event_format check (event_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  constraint notification_preferences_audience check (audience in ('parent', 'principal', 'staff')),
  constraint notification_preferences_phone check (recipient_phone is null or recipient_phone ~ '^\+91[6-9][0-9]{9}$')
);

-- School Activation: one WABA per school. The access token is AES-256-GCM ciphertext (bound to the tenant id as AAD);
-- the CHECK makes it impossible to store a plaintext token.
create table public.whatsapp_accounts (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  waba_id                 text not null,
  phone_number_id         text not null,
  display_phone           text,
  access_token_ciphertext text not null,
  token_key_version       integer not null default 1,
  status                  public.whatsapp_account_status not null default 'pending',
  verified_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint whatsapp_accounts_one_per_tenant unique (tenant_id),
  constraint whatsapp_accounts_phone_number_unique unique (phone_number_id),
  constraint whatsapp_accounts_ids_format check (waba_id ~ '^[0-9]{5,24}$' and phone_number_id ~ '^[0-9]{5,24}$'),
  constraint whatsapp_accounts_token_encrypted check (access_token_ciphertext ~ '^v1:[0-9]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$')
);

create table public.whatsapp_templates (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  name       text not null,
  language   text not null default 'en',
  category   public.message_category not null,
  meta_status public.template_status not null default 'draft',
  event_type text,
  body       text not null,
  created_at timestamptz not null default now(),
  constraint whatsapp_templates_unique unique (tenant_id, name, language),
  constraint whatsapp_templates_name_format check (name ~ '^[a-z][a-z0-9_]{2,63}$')
);

-- One row per message. Recipient numbers are stored only as a keyed hash + last 4 digits (DPDP data minimisation).
create table public.message_logs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  channel             public.notification_channel not null,
  category            public.message_category not null,
  event_type          text,
  template_name       text,
  recipient_hash      text not null,
  recipient_last4     text,
  status              public.message_status not null default 'queued',
  cost_paise          bigint not null default 0,
  provider_cost_paise bigint not null default 0,
  charged             boolean not null default false,
  refunded            boolean not null default false,
  wallet_ledger_id    uuid,
  provider_message_id text,
  error_code          text,
  idempotency_key     text not null,
  created_at          timestamptz not null default now(),
  sent_at             timestamptz,
  constraint message_logs_idem_unique unique (tenant_id, idempotency_key),
  constraint message_logs_cost_nonneg check (cost_paise >= 0 and provider_cost_paise >= 0),
  -- Margin protection in the schema itself: we can never charge a school less than Meta charged us.
  constraint message_logs_no_negative_margin check (cost_paise >= provider_cost_paise)
);
create index message_logs_tenant_created_idx on public.message_logs (tenant_id, created_at desc);
create index message_logs_tenant_provider_idx on public.message_logs (tenant_id, provider_message_id) where provider_message_id is not null;

-- Idempotent inbox for provider callbacks (WhatsApp status/inbound, UPI gateways). Only signature-verified events are stored.
create table public.webhook_events (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  provider     text not null,
  external_id  text not null,
  payload      jsonb not null,
  status       public.webhook_status not null default 'received',
  error        text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  constraint webhook_events_unique unique (tenant_id, provider, external_id),
  constraint webhook_events_payload_object check (jsonb_typeof(payload) = 'object')
);

alter table public.notification_preferences enable row level security;
alter table public.notification_preferences force  row level security;
alter table public.whatsapp_accounts        enable row level security;
alter table public.whatsapp_accounts        force  row level security;
alter table public.whatsapp_templates       enable row level security;
alter table public.whatsapp_templates       force  row level security;
alter table public.message_logs             enable row level security;
alter table public.message_logs             force  row level security;
alter table public.webhook_events           enable row level security;
alter table public.webhook_events           force  row level security;

revoke all on public.notification_preferences from public, anon, authenticated;
revoke all on public.whatsapp_accounts        from public, anon, authenticated;
revoke all on public.whatsapp_templates       from public, anon, authenticated;
revoke all on public.message_logs             from public, anon, authenticated;
revoke all on public.webhook_events           from public, anon, authenticated;

grant select on public.notification_preferences, public.whatsapp_templates, public.message_logs, public.webhook_events to authenticated;
-- Column-level grant: the ciphertext column is NOT readable by any client role.
grant select (id, tenant_id, waba_id, phone_number_id, display_phone, token_key_version, status, verified_at, created_at, updated_at)
  on public.whatsapp_accounts to authenticated;
grant select, insert, update, delete on public.notification_preferences, public.whatsapp_accounts, public.whatsapp_templates, public.webhook_events to service_role;
grant select, insert, update on public.message_logs to service_role;

create policy notification_preferences_select_admin on public.notification_preferences
  for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy whatsapp_accounts_select_admin on public.whatsapp_accounts
  for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal']::public.membership_role[]));
create policy whatsapp_templates_select_admin on public.whatsapp_templates
  for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy message_logs_select_admin on public.message_logs
  for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin','principal','admin_staff']::public.membership_role[]));
create policy webhook_events_select_owner on public.webhook_events
  for select to authenticated using (private.is_tenant_member(tenant_id, array['super_admin']::public.membership_role[]));

-- ---------------------------------------------------------------------------
-- Reserve a send: idempotent log row + ATOMIC prepaid debit for charged categories.
-- Low balance is a normal outcome (status blocked_low_balance), never an exception and never a negative balance.
-- ---------------------------------------------------------------------------
create function public.notification_reserve(
  p_tenant_id uuid, p_channel public.notification_channel, p_category public.message_category,
  p_event_type text, p_template_name text, p_recipient_hash text, p_recipient_last4 text,
  p_idempotency_key text, p_cost_paise bigint, p_provider_cost_paise bigint, p_student_id uuid default null
) returns table (log_id uuid, status public.message_status, replayed boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_status public.message_status;
  v_charged boolean := p_channel = 'whatsapp'; -- every WhatsApp category is billed from the prepaid wallet, service included (post-allowance)
  v_ledger uuid;
begin
  if p_channel = 'whatsapp' then
    perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
    if not exists (select 1 from public.whatsapp_accounts a where a.tenant_id = p_tenant_id and a.status = 'verified') then
      raise exception 'whatsapp account not verified' using errcode = 'P0412';
    end if;
  end if;
  -- Marketing messages need a recorded, un-revoked promotional-communications consent for the student (DPDP).
  if p_category = 'marketing' and (p_student_id is null or not public.dpdp_has_consent(p_tenant_id, p_student_id, 'promotional_comms')) then
    raise exception 'promotional consent missing' using errcode = 'P0451';
  end if;
  if v_charged and (p_cost_paise is null or p_cost_paise <= 0 or p_cost_paise < coalesce(p_provider_cost_paise, 0)) then
    raise exception 'invalid cost' using errcode = '22023';
  end if;

  insert into public.message_logs (tenant_id, channel, category, event_type, template_name, recipient_hash, recipient_last4,
                                   idempotency_key, cost_paise, provider_cost_paise, charged)
  values (p_tenant_id, p_channel, p_category, p_event_type, p_template_name, p_recipient_hash, p_recipient_last4,
          p_idempotency_key, case when v_charged then p_cost_paise else 0 end,
          case when v_charged then coalesce(p_provider_cost_paise, 0) else 0 end, false)
  on conflict (tenant_id, idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select l.id, l.status into v_id, v_status from public.message_logs l
     where l.tenant_id = p_tenant_id and l.idempotency_key = p_idempotency_key;
    return query select v_id, v_status, true;
    return;
  end if;

  if v_charged then
    begin
      select d.ledger_id into v_ledger
        from public.wallet_debit(p_tenant_id, 'whatsapp_credits', p_cost_paise, 'message:' || p_category::text,
                                 'msg:' || v_id::text, v_id::text) d;
      update public.message_logs l set charged = true, wallet_ledger_id = v_ledger where l.id = v_id;
    exception when sqlstate 'P0402' or sqlstate 'P0404' then
      update public.message_logs l set status = 'blocked_low_balance' where l.id = v_id;
      return query select v_id, 'blocked_low_balance'::public.message_status, false;
      return;
    end;
  end if;
  return query select v_id, 'queued'::public.message_status, false;
end $$;

-- Settle after the provider call. A failed send refunds the debit exactly once.
create function public.notification_settle(
  p_tenant_id uuid, p_log_id uuid, p_ok boolean, p_provider_message_id text, p_error_code text
) returns public.message_status
language plpgsql security definer set search_path = ''
as $$
declare
  v public.message_logs%rowtype;
begin
  select * into v from public.message_logs l where l.id = p_log_id and l.tenant_id = p_tenant_id for update;
  if not found then raise exception 'message not found' using errcode = 'P0404'; end if;
  if v.status <> 'queued' then return v.status; end if;
  if p_ok then
    update public.message_logs l set status = 'sent', provider_message_id = p_provider_message_id, sent_at = now() where l.id = v.id;
    return 'sent';
  end if;
  if v.charged and not v.refunded then
    perform public.wallet_credit(p_tenant_id, 'whatsapp_credits', v.cost_paise, 'refund:send_failed', 'refund:' || v.id::text, v.id::text);
  end if;
  update public.message_logs l set status = 'failed', error_code = left(coalesce(p_error_code, 'unknown'), 64),
         refunded = v.charged where l.id = v.id;
  return 'failed';
end $$;

-- Delivery receipts only ever move a message forward (sent -> delivered -> read), never backwards.
create function public.notification_delivery_update(p_tenant_id uuid, p_provider_message_id text, p_status public.message_status)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_rank_new int := case p_status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 0 end;
  n int;
begin
  if v_rank_new = 0 then return false; end if;
  update public.message_logs l set status = p_status
   where l.tenant_id = p_tenant_id and l.provider_message_id = p_provider_message_id
     and v_rank_new > case l.status when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 else 99 end;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Idempotent webhook inbox. is_new = false means "already seen: acknowledge and do nothing".
create function public.webhook_record(p_tenant_id uuid, p_provider text, p_external_id text, p_payload jsonb)
returns table (event_id uuid, is_new boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.webhook_events (tenant_id, provider, external_id, payload)
  values (p_tenant_id, p_provider, p_external_id, p_payload)
  on conflict (tenant_id, provider, external_id) do nothing
  returning id into v_id;
  if v_id is null then
    select w.id into v_id from public.webhook_events w
     where w.tenant_id = p_tenant_id and w.provider = p_provider and w.external_id = p_external_id;
    return query select v_id, false;
  else
    return query select v_id, true;
  end if;
end $$;

create function public.webhook_mark(p_tenant_id uuid, p_event_id uuid, p_status public.webhook_status, p_error text default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.webhook_events w set status = p_status, error = left(p_error, 200), processed_at = now()
   where w.id = p_event_id and w.tenant_id = p_tenant_id;
$$;

-- ---------------------------------------------------------------------------
-- Event-bus consumer: claim pending events (skip locked, bounded retries) and acknowledge them.
-- ---------------------------------------------------------------------------
create function public.events_claim(p_limit integer default 50, p_types text[] default null)
returns setof public.domain_events
language sql security definer set search_path = ''
as $$
  update public.domain_events e
     set attempts = e.attempts + 1
   where e.id in (
     select d.id from public.domain_events d
      where d.status = 'pending' and d.attempts < 5 and (p_types is null or d.event_type = any (p_types))
      order by d.created_at
      limit greatest(1, least(coalesce(p_limit, 50), 200))
      for update skip locked)
  returning e.*;
$$;

create function public.events_mark(p_event_id uuid, p_ok boolean, p_error text default null)
returns void
language sql security definer set search_path = ''
as $$
  update public.domain_events e
     set status = case when p_ok then 'processed'::public.domain_event_status
                       when e.attempts >= 5 then 'dead_letter'::public.domain_event_status
                       else 'pending'::public.domain_event_status end,
         processed_at = case when p_ok then now() else e.processed_at end,
         last_error = case when p_ok then null else left(p_error, 200) end
   where e.id = p_event_id;
$$;

revoke all on function public.notification_reserve(uuid, public.notification_channel, public.message_category, text, text, text, text, text, bigint, bigint, uuid) from public, anon, authenticated;
revoke all on function public.notification_settle(uuid, uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.notification_delivery_update(uuid, text, public.message_status) from public, anon, authenticated;
revoke all on function public.webhook_record(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.webhook_mark(uuid, uuid, public.webhook_status, text) from public, anon, authenticated;
revoke all on function public.events_claim(integer, text[]) from public, anon, authenticated;
revoke all on function public.events_mark(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.notification_reserve(uuid, public.notification_channel, public.message_category, text, text, text, text, text, bigint, bigint, uuid) to service_role;
grant execute on function public.notification_settle(uuid, uuid, boolean, text, text) to service_role;
grant execute on function public.notification_delivery_update(uuid, text, public.message_status) to service_role;
grant execute on function public.webhook_record(uuid, text, text, jsonb) to service_role;
grant execute on function public.webhook_mark(uuid, uuid, public.webhook_status, text) to service_role;
grant execute on function public.events_claim(integer, text[]) to service_role;
grant execute on function public.events_mark(uuid, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- Routing + WhatsApp account RPCs (service-role only). The ciphertext is only ever returned by whatsapp_account_for_send.
-- ---------------------------------------------------------------------------
create function public.notification_routes(p_tenant_id uuid, p_event_type text, p_audience text)
returns table (channel public.notification_channel, template_key text, recipient_phone text,
               category public.message_category, template_status public.template_status, language text)
language sql stable security definer set search_path = ''
as $$
  select np.channel, np.template_key, np.recipient_phone, t.category, t.meta_status, t.language
  from public.notification_preferences np
  left join public.whatsapp_templates t on t.tenant_id = np.tenant_id and t.name = np.template_key
  where np.tenant_id = p_tenant_id and np.event_type = p_event_type and np.audience = p_audience and np.enabled
  order by np.channel, t.language;
$$;

create function public.whatsapp_save_account(
  p_tenant_id uuid, p_waba_id text, p_phone_number_id text, p_display_phone text, p_ciphertext text, p_key_version integer
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
  insert into public.whatsapp_accounts (tenant_id, waba_id, phone_number_id, display_phone, access_token_ciphertext, token_key_version)
  values (p_tenant_id, p_waba_id, p_phone_number_id, p_display_phone, p_ciphertext, p_key_version)
  on conflict (tenant_id) do update
    set waba_id = excluded.waba_id, phone_number_id = excluded.phone_number_id, display_phone = excluded.display_phone,
        access_token_ciphertext = excluded.access_token_ciphertext, token_key_version = excluded.token_key_version,
        status = 'pending', verified_at = null, updated_at = now()
  returning id into v_id;
  perform private.audit(p_tenant_id, 'whatsapp.account.saved', 'whatsapp_account', v_id::text, jsonb_build_object('key_version', p_key_version));
  return v_id;
end $$;

create function public.whatsapp_set_status(p_tenant_id uuid, p_status public.whatsapp_account_status)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
  update public.whatsapp_accounts a set status = p_status, verified_at = case when p_status = 'verified' then now() else null end, updated_at = now()
   where a.tenant_id = p_tenant_id;
  perform private.audit(p_tenant_id, 'whatsapp.account.' || p_status::text, 'whatsapp_account', p_tenant_id::text, '{}'::jsonb);
end $$;

create function public.whatsapp_account_for_send(p_tenant_id uuid)
returns table (phone_number_id text, access_token_ciphertext text, token_key_version integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_plugin(p_tenant_id, 'whatsapp_hub');
  return query select a.phone_number_id, a.access_token_ciphertext, a.token_key_version
                 from public.whatsapp_accounts a where a.tenant_id = p_tenant_id and a.status = 'verified';
end $$;

-- Webhook routing: Meta tells us which phone number id an event is for; we answer with the tenant (or nothing).
create function public.whatsapp_tenant_for_phone_number(p_phone_number_id text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select a.tenant_id from public.whatsapp_accounts a where a.phone_number_id = p_phone_number_id and a.status <> 'disabled';
$$;

revoke all on function public.notification_routes(uuid, text, text) from public, anon, authenticated;
revoke all on function public.whatsapp_save_account(uuid, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.whatsapp_set_status(uuid, public.whatsapp_account_status) from public, anon, authenticated;
revoke all on function public.whatsapp_account_for_send(uuid) from public, anon, authenticated;
revoke all on function public.whatsapp_tenant_for_phone_number(text) from public, anon, authenticated;
grant execute on function public.notification_routes(uuid, text, text) to service_role;
grant execute on function public.whatsapp_save_account(uuid, text, text, text, text, integer) to service_role;
grant execute on function public.whatsapp_set_status(uuid, public.whatsapp_account_status) to service_role;
grant execute on function public.whatsapp_account_for_send(uuid) to service_role;
grant execute on function public.whatsapp_tenant_for_phone_number(text) to service_role;
